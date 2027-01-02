/**
 * ============================================================================
 * 파일명: scheduler.js
 * 역할 : 서버 측 데이터 수집 스케줄러 — KMA·KHOA 등 외부 데이터 소스를 주기적으로
 *        fetch 하여 로컬 JSON 캐시에 저장하고, 관리자 알림·DuckDNS 갱신 등
 *        백그라운드 작업을 수행.
 * ============================================================================
 *
 * [주요 작업]
 *   - 일반 기상예보 (3시간 간격)
 *   - 해상 기상예보 / 해상 특보 (1시간 간격)
 *   - 부이 관측 데이터 (10분 간격)
 *   - 중기 해상예보 (하루 2회)
 *   - DuckDNS 동적 IP 갱신 (5분 간격)
 *   - 관리자 알림 (오류/실패 누적 시)
 *   - 항로 데이터 월간 신선도 점검 (매월 말일 04:00 KST)
 *
 * [연계 모듈]
 *   - services/tide_collector.js : TideBED 조석 데이터 수집 (별도 스케줄)
 *   - services/zone_forecast_guard.js : 해구별 예보 판 비교(옛 판으로 덮어쓰기 방지)·결과 기록
 *   - services/firebase_admin_lazy.js : push 알림용 Firebase Admin (lazy init)
 *   - routes/admin.js : 작업 모드(점검 모드) 설정 — loadWorkModeConfig
 *
 * [환경변수]
 *   - DUCKDNS_TOKEN, DUCKDNS_DOMAIN : DDNS 갱신용
 *   - KMA_API_KEY, KHOA_API_KEY     : 외부 API 키
 *   - WORK_MODE                     : 'on' 이면 자동 수집 정지 (점검용)
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
// 이안류·MMIS 관측 수집이 실패하면 관리자 푸시(첫 실패·복구 1번씩) — 사용자 확정 2026-10-15. require 부작용 없음.
const collectFailAlert = require('./services/collect_fail_alert');

// [Push] Firebase Admin 초기화는 services/firebase_admin_lazy.js 로 이동.
//   - 본 파일에서는 admin 자체를 사용하지 않으므로 require 자체를 제거하여
//     서버 startup 의 require 체인에서 ~3초 분량을 절약한다.
//   - 실제 admin 인스턴스가 필요한 routes/push.js, routes/push_test.js,
//     services/admin_push.js, routes/report.js 가 getAdmin() 을 호출할 때
//     처음으로 SDK 가 로딩되고 initializeApp 이 수행된다 (lazy).

// [Time Correction] 서버 시각 오차 보정용
let timeDriftOffset = 0;

async function syncTime() {
    return new Promise((resolve) => {
        const start = Date.now();
        const req = https.request('https://www.google.com', { method: 'HEAD', timeout: 5000 }, (res) => {
            // 응답을 끝까지 흘려 보내 연결을 놓아준다(2026-12-14). 없으면: 동기화는 성공했는데 읽지 않은 응답이 연결을 붙들고,
            //   5초 뒤 아래 'timeout' 이 그 남은 연결을 끊으며 매분 「🕒 시각 동기화 실패: timeout」을 잘못 찍는다(운영 로그에서 확인).
            res.resume();
            const end = Date.now();
            const dateStr = res.headers.date;
            if (dateStr) {
                const globalTime = new Date(dateStr).getTime();
                const latency = (end - start) / 2;
                const trueTime = globalTime + latency;
                timeDriftOffset = trueTime - Date.now();
                if (Math.abs(timeDriftOffset) > 1000) {
                    log(`🕒 서버 시각 오차 감지 및 보정 (Offset: ${Math.round(timeDriftOffset / 1000)}초)`);
                }
            }
            resolve();
        });
        // timeout 옵션만으로는 요청이 끊기지 않는다 — 응답 없는 소켓이면 이 약속이 영영 안 끝나 1분 주기 전체(특보 수집 포함)가 멈춘다(독립 검토 2, 2026-10-17).
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', (e) => {
            log(`🕒 시각 동기화 실패: ${e.message}`);
            resolve();
        });
        req.end();
    });
}

/**
 * 시스템 시계 오차(timeDriftOffset) 를 보정한 현재 Date 반환.
 * 컨테이너 환경에서 시계가 약간 어긋날 수 있어 NTP 동기 결과를 offset 으로 적용.
 */
function getCorrectedDate() {
    return new Date(Date.now() + timeDriftOffset);
}

/** 현재 KST 시각을 사람이 읽기 좋은 한국어 포맷 문자열로 반환. log() 가 사용. */
function getNowStr() {
    return getCorrectedDate().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
}

/** 시각 prefix 가 붙은 콘솔 로그 — 모든 스케줄 작업이 이 함수로 출력. */
function log(msg) {
    console.log(`[${getNowStr()}] ${msg}`);
}

// [Admin] 크롤링 일시정지 플래그 (메모리 기반, 서버 재시작 시 자동 해제)
let crawlPaused = false;

// [Progress] 수집 진행 상황 이벤트 시스템
const EventEmitter = require('events');
const collectProgress = new EventEmitter();
collectProgress.setMaxListeners(20);

const lastRunStatus = {
    buoys: { lastRun: null, status: '대기 중', message: '' },
    general: { lastRun: null, status: '대기 중', message: '' },
    zone: { lastRun: null, status: '대기 중', message: '' },
    fishing: { lastRun: null, status: '대기 중', message: '' },  // 해양생활기상 (바다낚시 지수)
    seaSplit: { lastRun: null, status: '대기 중', message: '' }, // 바다갈라짐 체험지수
    surfing: { lastRun: null, status: '대기 중', message: '' },  // 서핑지수
    mudflat: { lastRun: null, status: '대기 중', message: '' },  // 갯벌체험 지수
    scuba: { lastRun: null, status: '대기 중', message: '' },    // 스킨스쿠버 지수
    ripcurrent: { lastRun: null, status: '대기 중', message: '' }, // 이안류 지수 (실시간)
    swimming: { lastRun: null, status: '대기 중', message: '' }, // 해수욕 지수
    smallZone: { lastRun: null, status: '대기 중', message: '' }, // 소해구 예보(브리핑용 미리 받기, §11.10.18)
};

const CONFIG_FILE = path.join(__dirname, 'data/api_config.json');

const CONFIG = {
    KMA_HUB_KEY: 'ZKEQU5ukRvGhEFObpBbxVw', // 기본값
    DATA_DIR: path.join(__dirname, 'data'),
    URLS: {
        BUOY: 'https://apihub.kma.go.kr/api/typ01/url/sea_obs.php',
        KMA_BUOY: 'https://apihub.kma.go.kr/api/typ01/url/kma_buoy.php',
        // [신규 2026-04-25] marine.kma.go.kr 내부 JSON API
        //   - 인증키 불필요, 응답 구조 풍부 (B타입 풍속/파주기/파향/시정 + C/L 모두 커버)
        //   - 부이 종류별 분리:
        //       buoy/list    → B타입(해양기상부이) ~43개
        //       wh-buoy/list → C타입(파고부이)     ~51개  (한산도 포함)
        //       lh/list      → L타입(등표)         ~9개
        //       vs/list      → 시정계 station       ~181개  (UI 표시는 후속, 캐싱만)
        MARINE_BUOY:    'https://marine.kma.go.kr/mmis_marine_api/v1/kma/obs/buoy/list',
        MARINE_WH_BUOY: 'https://marine.kma.go.kr/mmis_marine_api/v1/kma/obs/wh-buoy/list',
        MARINE_LH:      'https://marine.kma.go.kr/mmis_marine_api/v1/kma/obs/lh/list',
        MARINE_VS:      'https://marine.kma.go.kr/mmis_marine_api/v1/kma/obs/vs/list',
        SEA_FORECAST: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_dl.php',
        SEA_ZONE_LARGE: 'https://apihub.kma.go.kr/api/typ06/url/marine_large_zone.php'
    }
};

// [Config Management] 인증키 동적 로드
function loadApiConfig() {
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            const fileData = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
            if (fileData.KMA_HUB_KEY) CONFIG.KMA_HUB_KEY = fileData.KMA_HUB_KEY;
        }
    } catch (e) {
        log(`⚠️ API 설정 로드 실패: ${e.message}`);
    }
}
loadApiConfig();

const marineForecastProcessor = require('./marine_forecast_processor');
const regionalForecastCollector = require('./regional_forecast_collector');
// [지방청 단기 전망] list.do 통보문 기반 — PDF 수집기와 같은 regional_forecast.json 을
// partial-merge 로 공유. summary / temperature / bulletin* 필드만 이 모듈이 채운다.
const regionalBulletinCollector = require('./regional_bulletin_collector');
// [KHOA 정기 수집 — 2026-05]
//   국립해양조사원 유향유속 격자 데이터(73시간 슬롯)를 30분 주기로 미리 캐시.
//   사용자 첫 요청 시점에 외부 호출이 발생하지 않도록 사전 적재 + gzip 디스크 백업.
//   변경 사유 및 동작은 services/khoa_stream_cache.js 모듈 헤더 참고.
const khoaStreamCache = require('./services/khoa_stream_cache');
// [해구 예보 판 비교 — 2026-10-15] 찾은 판이 가진 판보다 오래되면 덮어쓰지 않고, 결과를 data/zone_forecasts_status.json 에 남긴다.
const zoneGuard = require('./services/zone_forecast_guard');
// [소해구 예보 — 2026-10-17 §11.10.18] 대해구 예보가 판을 저장한 직후 브리핑용 대해구의 소해구 예보를 같은 판으로 미리 받는다.
//   키는 여기서 넘긴다(모듈은 키를 저장·로그하지 않는다). 창 클릭용 조회는 routes/weather.js 가 같은 모듈의 get 을 부른다.
const smallZoneForecast = require('./services/smallzone_forecast');
smallZoneForecast.configure({ getKey: () => CONFIG.KMA_HUB_KEY });

// [물빠짐 예측 — Phase 1] 서해·남해 앵커 1분 조위곡선 배치 수집기.
//   anchors.json(build_tide_field.js 산출) 을 순회하며 오늘~+2일(KST) TideBED
//   곡선을 동시성 풀로 수집해 data/tide_field/curves/ 에 영속 저장.
//   롤링 윈도우 + 부족분만 재호출 (다운타임 self-heal). KST 02:00 1일 1회.
const tideFieldCollector = require('./services/tide_field_collector');
// [간출암 잠김경고] 제주 앵커 1분 조위곡선 배치 수집기. 물빠짐과 TideBED 키를
//   공유하므로 물빠짐 수집이 끝난 직후 이어서(순차) 호출한다 — 동시 발사 금지.
const hazardRocksTideCollector = require('./services/hazard_rocks_tide_collector');
// [간출암 잠김경고] 조위와 VALSOU 비교해 잠김 교차시각 산출 — 곡선 수집 직후 재계산.
const hazardRocksSubmersion = require('./services/hazard_rocks_submersion');
// [노출암 고립판정] 제주 촘촘 격자(anchors_jeju.json) 앵커 1분 조위곡선 배치
//   수집기. 위 제주 간출암(17개) 수집과는 다른 용도(고립판정 플러드필용, 서해·
//   남해 물빠짐과 동일 밀도). 같은 TideBED 키를 쓰므로 순차로 이어서 호출한다.
const jejuIsolationTideCollector = require('./services/jeju_isolation_tide_collector');


const DUCKDNS_CONFIG = {
    ENABLED: !process.env.FLY_ALLOC_ID,
    DOMAIN: 'seagnal',
    TOKEN: '481d08d8-641b-4ff3-8217-314fe1cbbaeb'
};

if (!fs.existsSync(CONFIG.DATA_DIR)) {
    fs.mkdirSync(CONFIG.DATA_DIR);
}

/**
 * DuckDNS 동적 DNS IP 갱신 — 5분 간격 호출.
 * DUCKDNS_CONFIG.ENABLED 가 false 면 no-op. 환경변수 DUCKDNS_TOKEN/DOMAIN 으로 설정.
 */
async function updateDuckDNS() {
    if (!DUCKDNS_CONFIG.ENABLED) return;
    try {
        const url = `https://www.duckdns.org/update?domains=${DUCKDNS_CONFIG.DOMAIN}&token=${DUCKDNS_CONFIG.TOKEN}&ip=`;
        await fetch(url);
    } catch (e) {
        console.error('DuckDNS Update Error:', e.message);
    }
}

const PROD_DATA_DIR = path.join(__dirname, '../../Production/local_server/data');
const IS_FLY_IO = !!process.env.FLY_ALLOC_ID;
const PROD_API_BASE = 'https://seagnal-server.fly.dev';

/**
 * 수집한 데이터를 DATA_DIR 하위 파일에 동기 저장. indent 2.
 * 모든 collect* 함수의 출력 단계에서 호출.
 */
function saveData(filename, data) {
    const jsonStr = JSON.stringify(data, null, 2);
    try {
        fs.writeFileSync(path.join(CONFIG.DATA_DIR, filename), jsonStr);
        if (!IS_FLY_IO && fs.existsSync(PROD_DATA_DIR)) {
            fs.writeFileSync(path.join(PROD_DATA_DIR, filename), jsonStr);
        }
    } catch (e) { }
}

/**
 * Date → "YYYYMMDDHHmm" UTC 12자리 문자열.
 * KMA API 의 tm 파라미터(UTC 기반) 에 사용.
 */
function getUtcTm(date) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    const h = String(date.getUTCHours()).padStart(2, '0');
    return `${y}${m}${d}${h}`;
}

/**
 * AbortController 를 이용한 타임아웃 지원 fetch 래퍼.
 * 외부 API 응답 지연 시 무한 대기 방지 — 기본 10초.
 *
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} timeout - ms
 * @returns {Promise<Response>}
 */
async function fetchWithTimeout(url, options = {}, timeout = 10000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(id);
        return response;
    } catch (e) {
        clearTimeout(id);
        throw e;
    }
}

// 1. 부이 수집
async function collectBuoys() {
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 1, total: 2, detail: '관측 부이' });
        const url = `${CONFIG.URLS.BUOY}?stn=0&help=0&authKey=${CONFIG.KMA_HUB_KEY}`;
        const response = await fetchWithTimeout(url, {}, 8000);
        const buffer = await response.arrayBuffer();
        const text = new TextDecoder('euc-kr').decode(buffer);
        // 관측 표가 아니면(호출 한도 초과 403 안내문 등) 저장하지 않는다 — 직전 정상 자료를 지우지 않게 (2026-12-27)
        //   관측 줄 꼴: 「C 202612271500 22469, 우도 …」(종류 · 시각 12자리)
        if (!response.ok || !/^\s*\S+\s+\d{12}\b/m.test(text)) throw new Error(`관측 표가 아닌 응답 (HTTP ${response.status})`);
        saveData('buoys.json', { updatedAt: getNowStr(), raw: text });
        // [부이 누적 2026-12-09] 지난 72시간 관측을 쌓는다 — PC 화면 「지난 3일 관측」 그래프(GET /api/buoy-history)
        try { require('./services/buoy_history').recordSeaObsText(text); } catch (_) { /* 이력 쌓기는 덤이다 — 실패해도 수집(위 saveData)은 이미 끝났다 */ }
        lastRunStatus.buoys = { lastRun: getNowStr(), status: '성공', message: '데이터 저장 완료' };
    } catch (e) {
        // 운영 서버는 프록시가 자기 자신이다 — 받아 봐야 가진 자료라 「성공」으로 잘못 적힐 뿐이다. 직전 자료를 그대로 둔다.
        if (IS_FLY_IO) {
            log(`⚠️ KMA 부이 수집 실패 — 직전 자료 유지: ${e.message}`);
            lastRunStatus.buoys = { lastRun: getNowStr(), status: '실패', message: `직전 자료 유지 — ${e.message}` };
            return;
        }
        log(`⚠️ KMA 직접 수집 실패, 프로덕션 프록시 시도: ${e.message}`);
        try {
            const res = await fetchWithTimeout(`${PROD_API_BASE}/api/buoys`, {}, 8000);
            const data = await res.json();
            saveData('buoys.json', data);
            lastRunStatus.buoys = { lastRun: getNowStr(), status: '성공', message: '프로덕션 프록시' };
        } catch (e2) {
            lastRunStatus.buoys = { lastRun: getNowStr(), status: '실패', message: e2.message };
        }
    }
}

// 1-2. 해양기상부이 상세 데이터 수집 (최대/유의/평균 파고)
//
// [DEPRECATED 2026-04-25] ─────────────────────────────────────────────────────
//   기존: KMA API hub 의 kma_buoy.php (EUC-KR 공백구분 텍스트, B타입만 커버,
//         파주기 WP / 파향 WO 가 응답에 있어도 클라이언트 파서에서 추출 안 함)
//   비활성 사유:
//     - marine.kma.go.kr 의 buoy/wh-buoy/lh JSON endpoint 가
//       B + C + L 모든 타입을 더 풍부한 필드(WP, WO, 시정 vs 등)로 제공
//     - 한산도(C타입 22467) 등 파고부이가 kma_buoy.php 응답에 미등재되어
//       단일 wh 만 표시되던 문제 해결
//     - 응답이 JSON 이라 파싱·머지 단순
//   재활성화 방법:
//     1) 아래 함수 본문의 early-return 주석 해제
//     2) init() 의 Promise.all 에서 호출 라인 주석 해제 (line ~1216)
//     3) 1분 마스터 setInterval 의 호출 라인 주석 해제 (line ~1252)
//     4) 클라이언트 js/data.js 의 fetchKmaBuoyData() 호출 주석 해제
//   호환:
//     - module.exports.collectKmaBuoys 는 그대로 유지 (외부 호출 호환)
//     - /api/kma-buoys 라우트와 dataCache.kmaBuoys 도 유지 (마지막 성공 캐시
//       파일을 그대로 응답)
// ─────────────────────────────────────────────────────────────────────────────
async function collectKmaBuoys() {
    // [DEPRECATED] 호출되더라도 외부 API 를 때리지 않고 즉시 종료.
    return;
    /* ─── 이전 구현 (보존, 재활성화 시 복원) ───────────────────────────────
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 2, total: 2, detail: '해양기상부이' });
        const url = `${CONFIG.URLS.KMA_BUOY}?stn=0&help=0&authKey=${CONFIG.KMA_HUB_KEY}`;
        const response = await fetchWithTimeout(url, {}, 8000);
        const buffer = await response.arrayBuffer();
        const text = new TextDecoder('euc-kr').decode(buffer);
        saveData('kma_buoys.json', { updatedAt: getNowStr(), raw: text });
    } catch (e) {
        log(`⚠️ KMA 부이 상세 직접 수집 실패: ${e.message}`);
        // 프로덕션에 kma-buoys API가 있으면 프록시, 없으면 무시
        try {
            const res = await fetchWithTimeout(`${PROD_API_BASE}/api/kma-buoys`, {}, 8000);
            if (res.ok) {
                const data = await res.json();
                saveData('kma_buoys.json', data);
            }
        } catch (e2) {
            log(`⚠️ KMA 부이 상세 프록시 수집도 실패: ${e2.message}`);
        }
    }
    ─────────────────────────────────────────────────────────────────────────*/
}

// ─────────────────────────────────────────────────────────────────────────────
// 1-3. marine.kma.go.kr JSON endpoint 4종 수집 (신규 2026-04-25)
//
//   [무엇을 하는 함수들?]
//   기상청의 해양기상정보포털(marine.kma.go.kr) 이 내부적으로 사용하는 JSON
//   API 4종에서 부이 관측 데이터와 시정 관측 데이터를 받아 파일로 저장합니다.
//   각 함수는 종류만 다를 뿐 동작 방식은 똑같습니다.
//
//   [언제 실행되나?]
//     1) 서버 부팅 시 init() 의 Promise.all 안에서 1회 (최초 캐시 워밍업)
//     2) 그 이후 매시 +3분, +13분 KST 마다 1분 master setInterval 분기에서 호출
//        (+3분 시점 KMA 미발표 케이스를 대비해 10분 뒤 1회 더 재시도)
//
//   [데이터를 어디에 저장하나?]
//     local_server/data/marine_*.json (Fly.io persistent volume 안)
//     → 컨테이너 재부팅에도 유실되지 않음
//
//   [실패 시 동작?]
//     try/catch 로 감싸 외부 API 가 다운돼도 다른 수집 작업에 영향이 없음.
//     실패한 경우 직전 성공한 파일이 그대로 남아 사용자에게 stale 한 데이터가
//     서빙됨 (graceful degradation).
//
//   [연계 흐름]
//     1) 이 함수가 saveData() 로 marine_*.json 작성
//     2) services/cache_manager.js 가 5초마다 파일을 읽어 dataCache 갱신
//     3) routes/weather.js 의 /api/marine-* 라우트가 dataCache 를 응답
//     4) 클라이언트 js/data.js fetchMarineBuoyData() 가 라우트에서 받아옴
//     5) 우리 앱 schema 로 매핑 후 화면(부이 모달, 연안 부이 박스)에 표시
//
//   [공통 구조 — 4 함수 모두]
//     1) collectProgress.emit('progress',...) → 관리자 페이지 진행률 표시 호환
//     2) fetchWithTimeout(url, opts, 8000) → 8초 타임아웃 GET
//     3) 응답 OK & 응답 JSON code === '0000' 일 때만 파일 저장
//     4) 실패 시 log 만 남기고 종료 (직전 캐시 유지)
//     5) 성공·실패를 services/collect_fail_alert 에 알린다 — 첫 실패·복구 때 관리자 푸시 1번씩,
//        실패 기록은 data/collect_fail_alert.json(데이터 수집현황 카드에 「마지막 수집 실패」로 보임, 2026-10-15)
// ─────────────────────────────────────────────────────────────────────────────

// extra=true(23·33·43·53분에 더 받는 회차)면 실패해도 보고하지 않는다 — 받는 횟수가 늘었다고 관리자 실패 푸시까지 잦아지지 않게.
//   성공은 늘 보고하고, 실패하면 직전 자료를 그대로 둔다.
// [C타입 = 파고부이] 한산도(22467) 등 51개. 파고/파주기/수온 위주.
// 응답 예: { code:'0000', msg:'성공', data:[{ stn_id, kor_nm, sig_wh, max_wh, ave_wh, wp, tw, ... }, ...] }
async function collectMarineWhBuoys(extra) {
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 1, total: 4, detail: 'marine wh-buoy(C타입)' });
        const response = await fetchWithTimeout(CONFIG.URLS.MARINE_WH_BUOY, { headers: { 'Accept': 'application/json' } }, 8000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const json = await response.json();
        if (json.code !== '0000') throw new Error('API code=' + json.code + ' msg=' + json.msg);
        // saveData 는 services/save_data 헬퍼 — local_server/data/ 디렉터리에 JSON 저장
        saveData('marine_wh_buoys.json', { updatedAt: getNowStr(), data: json.data || [] });
        try { require('./services/buoy_history').recordMarine(json.data, 'C'); } catch (_) { /* 이력 쌓기는 덤 — 실패해도 수집은 그대로 */ }   // [부이 누적 2026-12-09]
        collectFailAlert.report('marineWhBuoys', { ok: true });
    } catch (e) {
        log(`⚠️ marine wh-buoy 수집 실패: ${e.message}`);
        if (!extra) collectFailAlert.report('marineWhBuoys', { ok: false, error: e }); // 관리자 푸시(첫 실패·복구 1번씩) + 실패 기록
    }
}

// [B타입 = 해양기상부이] 신안·동해57 등 43개. 파고 + 파주기 + 풍향/풍속(듀얼 센서) +
// 기온/기압/습도/수온/시정 등 가장 풍부한 측정 데이터 제공.
async function collectMarineBuoys(extra) {
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 2, total: 4, detail: 'marine buoy(B타입)' });
        const response = await fetchWithTimeout(CONFIG.URLS.MARINE_BUOY, { headers: { 'Accept': 'application/json' } }, 8000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const json = await response.json();
        if (json.code !== '0000') throw new Error('API code=' + json.code + ' msg=' + json.msg);
        saveData('marine_buoys.json', { updatedAt: getNowStr(), data: json.data || [] });
        try { require('./services/buoy_history').recordMarine(json.data, 'B'); } catch (_) { /* 이력 쌓기는 덤 — 실패해도 수집은 그대로 */ }   // [부이 누적 2026-12-09]
        collectFailAlert.report('marineBuoys', { ok: true });
    } catch (e) {
        log(`⚠️ marine buoy 수집 실패: ${e.message}`);
        if (!extra) collectFailAlert.report('marineBuoys', { ok: false, error: e }); // 관리자 푸시(첫 실패·복구 1번씩) + 실패 기록
    }
}

// [L타입 = 등표] 이덕서·오륙도·서수도 등 9개. 풍향/풍속(단일 센서) + 최대순간풍속·풍향
// + 기온/기압/습도 위주. 등표는 파고 측정 안 함.
async function collectMarineLhBuoys() {
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 3, total: 4, detail: 'marine lh(등표)' });
        const response = await fetchWithTimeout(CONFIG.URLS.MARINE_LH, { headers: { 'Accept': 'application/json' } }, 8000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const json = await response.json();
        if (json.code !== '0000') throw new Error('API code=' + json.code + ' msg=' + json.msg);
        saveData('marine_lh_buoys.json', { updatedAt: getNowStr(), data: json.data || [] });
        try { require('./services/buoy_history').recordMarine(json.data, 'L'); } catch (_) { /* 이력 쌓기는 덤 — 실패해도 수집은 그대로 */ }   // [부이 누적 2026-12-09]
        collectFailAlert.report('marineLhBuoys', { ok: true });
    } catch (e) {
        log(`⚠️ marine lh 수집 실패: ${e.message}`);
        collectFailAlert.report('marineLhBuoys', { ok: false, error: e }); // 관리자 푸시(첫 실패·복구 1번씩) + 실패 기록
    }
}

// [시정계] 강진군·임자도·속초 등 181개 station. 시정(visibility, km) 단일 측정.
// 본 단계에선 캐시 파일과 라우트만 만들어두고, 화면 표시는 후속 작업으로 분리.
async function collectMarineVs() {
    try {
        collectProgress.emit('progress', { type: 'buoys', step: '부이 데이터', current: 4, total: 4, detail: 'marine vs(시정계)' });
        const response = await fetchWithTimeout(CONFIG.URLS.MARINE_VS, { headers: { 'Accept': 'application/json' } }, 8000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const json = await response.json();
        if (json.code !== '0000') throw new Error('API code=' + json.code + ' msg=' + json.msg);
        saveData('marine_vs.json', { updatedAt: getNowStr(), data: json.data || [] });
        collectFailAlert.report('marineVs', { ok: true });
    } catch (e) {
        log(`⚠️ marine vs 수집 실패: ${e.message}`);
        collectFailAlert.report('marineVs', { ok: false, error: e }); // 관리자 푸시(첫 실패·복구 1번씩) + 실패 기록
    }
}

// 2. 기상예보 수집
const SEA_FORECAST_ZONES = [
    '12B10304', '12B10302', '12B10301', '12B10303', '12B10300', '12B10400',
    '12A20101', '12A20102', '12A20103', '12A20104', '12A20100', '12A20200',
    '12A30100', '12A30200', '12A10100', '12A10200',
    '12B10101', '12B10102', '12B10100', '12B10200',
    '12B20101', '12B20102', '12B20103', '12B20104', '12B20100', '12B20200',
    '12C10101', '12C10102', '12C10103', '12C10100', '12C10200',
    '12C20101', '12C20102', '12C20103', '12C10100', '12C20200',
    '12C30100', '12C30200',
    '22A30101', '22A30102', '22A30103', '22A30104', '22A30105'
];

/**
 * 일반 기상예보 (육상 단기예보) 수집 — KMA API 호출 후 forecasts.json 갱신.
 * 3시간 간격으로 호출 — KMA 발표 주기 (02/05/08/11/14/17/20/23시) 직후.
 */
async function collectGeneralForecasts() {
    try {
        const results = {};
        const total = SEA_FORECAST_ZONES.length;
        for (let i = 0; i < total; i++) {
            const regId = SEA_FORECAST_ZONES[i];
            collectProgress.emit('progress', { type: 'general', step: '단기예보', current: i + 1, total, detail: `구역 ${regId}` });
            const url = `https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstMsgService/getSeaFcst?pageNo=1&numOfRows=30&dataType=JSON&regId=${regId}&authKey=${CONFIG.KMA_HUB_KEY}`;
            const res = await fetchWithTimeout(url, {}, 8000);
            const data = await res.json();
            if (data.response?.body?.items?.item) {
                results[regId] = Array.isArray(data.response.body.items.item) ? data.response.body.items.item : [data.response.body.items.item];
            }
            await new Promise(r => setTimeout(r, 50));
        }
        const got = Object.keys(results).length;
        // 하나도 못 받았으면(호출 한도 초과 등) 저장하지 않고, 일부만 받았으면 못 받은 구역은 직전 예보를 남긴다 (2026-12-27)
        if (got === 0) throw new Error('받은 구역 0개');
        let prev = {};
        try { prev = JSON.parse(fs.readFileSync(path.join(CONFIG.DATA_DIR, 'general_forecasts.json'), 'utf8')).data || {}; } catch (_) { /* 처음 받는 것이라 직전 자료가 없다 */ }
        const merged = { ...prev, ...results };
        saveData('general_forecasts.json', { updatedAt: getNowStr(), data: merged, count: Object.keys(merged).length });
        lastRunStatus.general = { lastRun: getNowStr(), status: '성공', message: `${got}개 구역 저장` };
    } catch (e) {
        // 운영 서버는 프록시가 자기 자신이다(collectBuoys 와 같은 까닭) — 직전 자료를 그대로 둔다.
        if (IS_FLY_IO) {
            log(`⚠️ 기상예보 수집 실패 — 직전 자료 유지: ${e.message}`);
            lastRunStatus.general = { lastRun: getNowStr(), status: '실패', message: `직전 자료 유지 — ${e.message}` };
            return;
        }
        log(`⚠️ 기상예보 직접 수집 실패, 프로덕션 프록시 시도: ${e.message}`);
        try {
            const res = await fetchWithTimeout(`${PROD_API_BASE}/api/forecasts`, {}, 8000);
            const data = await res.json();
            saveData('general_forecasts.json', data);
            lastRunStatus.general = { lastRun: getNowStr(), status: '성공', message: '프로덕션 프록시' };
        } catch (e2) {
            lastRunStatus.general = { lastRun: getNowStr(), status: '실패', message: e2.message };
        }
    }
}

// 4. 해구별 기상전망 (UTC Manual)
let isCollectingZone = false;
function parseKmaTable(text) {
    const rows = [];
    const lines = text.trim().split('\n');
    let header = [];
    for (const line of lines) {
        if (line.startsWith('#')) {
            if (line.includes('TMA_FC')) { header = line.substring(1).trim().split(/\s+/); }
            continue;
        }
        const parts = line.trim().split(/\s+/);
        if (parts.length < 10) continue;
        const row = {};
        header.forEach((h, i) => { row[h] = parts[i]; });
        if (row.LZONE) {
            rows.push({
                tm: row.TMA_FC, lzone: row.LZONE,
                wh: parseFloat(row.WH_SIG), wp: parseFloat(row.WVPRD_MAX),
                waveDir: parseFloat(row.WVDR), ws: parseFloat(row.WS), windDir: parseFloat(row.WD)
            });
        }
    }
    return rows;
}
/**
 * 해상 zone 별 단기예보(파고/바람/날씨) 수집 — zone_forecasts.json 갱신.
 * 동시 실행 방지: isCollectingZone 플래그.
 */
async function collectZoneForecasts() {
    if (isCollectingZone) return;
    isCollectingZone = true;
    try {
        const now = new Date();
        const latestUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()));
        if (latestUtc.getUTCHours() < 12) latestUtc.setUTCHours(0, 0, 0, 0);
        else latestUtc.setUTCHours(12, 0, 0, 0);

        let validBaseTm = null;
        for (let i = 0; i <= 3; i++) {
            const searchDate = new Date(latestUtc.getTime() - i * 12 * 60 * 60 * 1000);
            const tm = getUtcTm(searchDate);
            const url = `${CONFIG.URLS.SEA_ZONE_LARGE}?tma_fc=${tm}&tma_ef=${tm}&Lzone=0&disp=0&help=0&authKey=${CONFIG.KMA_HUB_KEY}`;
            try {
                const response = await fetchWithTimeout(url, {}, 5000);
                const buffer = await response.arrayBuffer();
                const text = new TextDecoder('euc-kr').decode(buffer);
                if (response.ok && text.includes('#START7777')) {
                    validBaseTm = tm;
                    break;
                }
            } catch (e) { }
        }

        // [판 비교 — 2026-10-15 사용자 지시 「새 판 없음, 기존 판 유지 기록 · 더 오래된 판으로 덮어쓰지 않기」]
        //   찾은 판이 가진 판보다 오래됐으면(예: 12UTC 판 확인이 일시 실패해 00UTC 로 내려감) 받지도 덮어쓰지도 않는다.
        //   같은 판은 종전대로 다시 받는다 — 받은 시각(updatedAt)이 갱신돼야 risk_store 의 15시간 낡음 규칙이
        //   12UTC 판이 늦는 밤마다 울리지 않는다(그 규칙을 바꾸는 것은 이번 범위가 아니다).
        const expectedBaseTm = getUtcTm(latestUtc);
        const storedBaseTm = zoneGuard.storedBase(CONFIG.DATA_DIR);
        const zoneVerdict = zoneGuard.decide(storedBaseTm, validBaseTm);
        if (zoneVerdict === 'older' || zoneVerdict === 'none') {
            const kept = zoneGuard.record(CONFIG.DATA_DIR, { result: zoneVerdict, stored: storedBaseTm, found: validBaseTm, expected: expectedBaseTm });
            lastRunStatus.zone = { lastRun: getNowStr(), status: '유지', message: kept ? kept.message : '새 판 없음, 기존 판 유지' };
            log(`ℹ️ 해구별 예보: ${lastRunStatus.zone.message}`);
            return;
        }

        if (validBaseTm) {
            const zoneDataMap = {};
            const baseDate = new Date(Date.UTC(parseInt(validBaseTm.substring(0, 4)), parseInt(validBaseTm.substring(4, 6)) - 1, parseInt(validBaseTm.substring(6, 8)), parseInt(validBaseTm.substring(8, 10))));

            const zoneSteps = Math.floor(75 / 3) + 1; // 26 steps
            for (let h = 0; h <= 75; h += 3) {
                const stepIdx = h / 3 + 1;
                collectProgress.emit('progress', { type: 'zone', step: '해구별 예보', current: stepIdx, total: zoneSteps, detail: `+${h}시간` });
                const efDate = new Date(baseDate.getTime() + h * 60 * 60 * 1000);
                const tm_ef = getUtcTm(efDate);
                const url = `${CONFIG.URLS.SEA_ZONE_LARGE}?tma_fc=${validBaseTm}&tma_ef=${tm_ef}&Lzone=0&disp=0&help=0&authKey=${CONFIG.KMA_HUB_KEY}`;
                try {
                    const response = await fetchWithTimeout(url, {}, 8000);
                    const buffer = await response.arrayBuffer();
                    const text = new TextDecoder('euc-kr').decode(buffer);
                    if (text.includes('#START7777')) {
                        const rows = parseKmaTable(text);
                        rows.forEach(row => {
                            row.tm = tm_ef;
                            if (!zoneDataMap[row.lzone]) zoneDataMap[row.lzone] = [];
                            zoneDataMap[row.lzone].push(row);
                        });
                    }
                } catch (e) { }
                await new Promise(r => setTimeout(r, 200));
            }
            if (Object.keys(zoneDataMap).length > 0) {
                saveData('zone_forecasts.json', { updatedAt: getNowStr(), baseTmUtf: validBaseTm, data: zoneDataMap, count: Object.keys(zoneDataMap).length });
                lastRunStatus.zone = { lastRun: getNowStr(), status: '성공', message: `${Object.keys(zoneDataMap).length}개 구역 저장` };
                zoneGuard.record(CONFIG.DATA_DIR, { result: zoneVerdict, stored: storedBaseTm, found: validBaseTm, expected: expectedBaseTm });
                // [소해구 예보 미리 받기 — §11.10.18] 같은 판으로 브리핑용 대해구만. 기다리지 않는다 — 실패해도 대해구 수집 결과·흐름은 그대로.
                //   같은 판을 이미 빠짐없이 받았으면 모듈이 요청 없이 돌아온다(30분마다 여기를 지나도 판당 한 번).
                //   Promise.resolve().then 안에서 부른다 — 목록 계산이 던져도 이 try 의 catch(프로덕션 프록시로 대해구를 덮어씀)로 가지 않게.
                Promise.resolve().then(() => smallZoneForecast.prefetch(smallZoneForecast.briefingLzones(), validBaseTm)).then((r) => {
                    if (r.skipped) return;
                    lastRunStatus.smallZone = { lastRun: getNowStr(), status: r.failed === 0 ? '성공' : (r.got ? '일부 실패' : '실패'),
                        message: `${r.baseTm} 판 · 대해구 ${r.lzones}개 · 요청 ${r.requests}번 중 실패 ${r.failed}` };
                }).catch((e) => {
                    lastRunStatus.smallZone = { lastRun: getNowStr(), status: '실패', message: smallZoneForecast.mask(e.message) };
                });
            } else {
                zoneGuard.record(CONFIG.DATA_DIR, { result: 'empty', stored: storedBaseTm, found: validBaseTm, expected: expectedBaseTm });
            }
        }
    } catch (e) {
        log(`⚠️ 해구별 예보 직접 수집 실패, 프로덕션 프록시 시도: ${e.message}`);
        try {
            const res = await fetchWithTimeout(`${PROD_API_BASE}/api/marine-zone-forecasts`, {}, 8000);
            const data = await res.json();
            saveData('zone_forecasts.json', data);
            lastRunStatus.zone = { lastRun: getNowStr(), status: '성공', message: '프로덕션 프록시' };
        } catch (e2) {
            lastRunStatus.zone = { lastRun: getNowStr(), status: '실패', message: e2.message };
        }
    } finally { isCollectingZone = false; }
}

// 5. 중기해상예보 수집 (getMidSeaFcst)
const MID_TERM_SEA_REG_IDS = [
    '12A10000', // 서해북부
    '12A20000', // 서해중부
    '12A30000', // 서해남부
    '12B10000', // 남해서부
    '12B20000', // 남해동부
    '12C10000', // 동해남부
    '12C20000', // 동해중부
    '12C30000', // 동해북부
];

/**
 * 중기 해상예보(3~10일 후) 수집 — mid_term_sea_forecasts.json 갱신.
 * KMA 발표 주기 06:00 / 18:00 KST 에 맞춰 그 직후 한 번씩 호출.
 */
async function collectMidTermSeaForecasts() {
    try {
        // 최근 06:00 또는 18:00 KST 발표시각 계산
        const now = getCorrectedDate();
        const kst = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000));
        const kstHour = kst.getHours();
        let tmFcDate = new Date(kst);

        if (kstHour >= 18) {
            tmFcDate.setHours(18, 0, 0, 0);
        } else if (kstHour >= 6) {
            tmFcDate.setHours(6, 0, 0, 0);
        } else {
            // 전날 18시
            tmFcDate.setDate(tmFcDate.getDate() - 1);
            tmFcDate.setHours(18, 0, 0, 0);
        }

        const tmFc = `${tmFcDate.getFullYear()}${String(tmFcDate.getMonth() + 1).padStart(2, '0')}${String(tmFcDate.getDate()).padStart(2, '0')}${String(tmFcDate.getHours()).padStart(2, '0')}00`;

        const results = {};
        const MAX_RETRIES = 3;
        const TIMEOUT_MS = 30000; // 30초 (기상청 API 응답 지연 대비)
        const midTotal = MID_TERM_SEA_REG_IDS.length;
        for (let mi = 0; mi < midTotal; mi++) {
            const regId = MID_TERM_SEA_REG_IDS[mi];
            collectProgress.emit('progress', { type: 'general', step: '중기예보', current: mi + 1, total: midTotal, detail: `구역 ${regId}` });
            const url = `https://apihub.kma.go.kr/api/typ02/openApi/MidFcstInfoService/getMidSeaFcst?pageNo=1&numOfRows=10&dataType=JSON&regId=${regId}&tmFc=${tmFc}&authKey=${CONFIG.KMA_HUB_KEY}`;
            for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
                try {
                    const res = await fetchWithTimeout(url, {}, TIMEOUT_MS);
                    const data = await res.json();
                    if (data.response?.body?.items?.item) {
                        const items = Array.isArray(data.response.body.items.item)
                            ? data.response.body.items.item
                            : [data.response.body.items.item];
                        results[regId] = items[0];
                    }
                    break; // 성공 시 재시도 루프 탈출
                } catch (e) {
                    if (attempt < MAX_RETRIES) {
                        const delay = attempt * 2000; // 2초, 4초 대기 후 재시도
                        log(`⚠️ 중기해상예보 ${regId} ${attempt}/${MAX_RETRIES}회 실패, ${delay/1000}초 후 재시도: ${e.message}`);
                        await new Promise(r => setTimeout(r, delay));
                    } else {
                        log(`⚠️ 중기해상예보 ${regId} ${MAX_RETRIES}회 모두 실패: ${e.message}`);
                    }
                }
            }
            await new Promise(r => setTimeout(r, 50));
        }

        if (Object.keys(results).length > 0) {
            // 제주도해상 — API 권역에 없어 제주청 주간예보 PDF 「제주도 해상」 줄로 채운다(2026-11-27).
            // API 결과가 하나도 없을 때는 붙이지 않는다(제주 한 줄로 다른 권역 기존 값을 덮지 않도록).
            try {
                const jeju = await regionalForecastCollector.fetchWeekSeaItem(tmFc);
                if (jeju) results.JEJU = jeju.item;
                // 그 발표분을 못 읽어 앞 발표분을 썼으면 남긴다 — 마지막 날(10일)이 「정보 없음」이 된다(2026-11-29: 28일 18시판을 못 읽고 조용히 27일 판을 썼다)
                if (!jeju) log('⚠️ 중기해상예보 제주도해상: 주간예보 PDF 를 읽지 못함');
                else if (jeju.srcTmFc !== tmFc) log(`⚠️ 중기해상예보 제주도해상: ${tmFc} 주간예보 PDF 를 못 읽어 앞 발표분(${jeju.srcTmFc})으로 채움`);
            } catch (e) { log(`⚠️ 중기해상예보 제주도해상 실패: ${e.message}`); }
            saveData('mid_term_sea_forecasts.json', {
                updatedAt: getNowStr(),
                tmFc: tmFc,
                data: results,
                count: Object.keys(results).length
            });
            log(`✅ 중기해상예보 수집 완료: ${Object.keys(results).length}개 구역`);
        } else {
            log('⚠️ 중기해상예보 데이터 없음');
            // 그 발표분이 아직 없으면(2026-11-27 06시판은 API·주간예보 PDF 둘 다 없었다) 전 묶음이 그대로 남는다.
            // 그 묶음에 제주도해상 줄이 없으면(제주 줄을 넣기 전 저장분) 그 묶음 tmFc 기준으로 제주 줄만 채운다.
            // 제주 줄이 앞 발표분으로 채워져 있어도(srcTmFc ≠ 묶음 tmFc) 다시 읽어 더 새 판이면 바꾼다
            // (2026-11-29: 28일 18시판을 못 읽어 27일 판이 남았고, 파서를 고친 뒤에도 06시판이 없어 18:15 까지 그대로였다).
            try {
                const file = path.join(CONFIG.DATA_DIR, 'mid_term_sea_forecasts.json');
                const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
                const oldSrc = prev && prev.data && prev.data.JEJU ? prev.data.JEJU.srcTmFc : null;
                if (prev && prev.data && prev.tmFc && (!prev.data.JEJU || oldSrc !== prev.tmFc)) {
                    const jeju = await regionalForecastCollector.fetchWeekSeaItem(prev.tmFc);
                    if (jeju && (!prev.data.JEJU || jeju.srcTmFc > (oldSrc || ''))) {
                        prev.data.JEJU = jeju.item;
                        prev.count = Object.keys(prev.data).length;
                        saveData('mid_term_sea_forecasts.json', prev);
                        log(`✅ 중기해상예보 제주도해상만 채움 (기존 묶음 ${prev.tmFc})`);
                    }
                }
            } catch (e) { log(`⚠️ 중기해상예보 제주도해상 실패: ${e.message}`); }
        }
    } catch (e) {
        log(`⚠️ 중기해상예보 수집 실패: ${e.message}`);
    }
}

// ============================================================================
// 바다낚시 지수 수집 (국립해양조사원 공공데이터포털 API)
// ============================================================================
// [설명]
// 국립해양조사원의 바다낚시지수 API(fcstFishingv2)를 호출하여
// 갯바위/선상별 전국 낚시 포인트의 예보 데이터를 수집합니다.
// 수집된 데이터는 위치별로 그룹핑되어 fishing_index.json으로 저장됩니다.
//
// [연계]
// - cache_manager.js → fishingIndex 키로 메모리 캐시
// - routes/fishing.js → GET /api/fishing-index 엔드포인트에서 클라이언트에 제공
// - js/fishing.js (프론트엔드) → 지도 마커 및 바텀시트 렌더링에 사용
//
// [API 갱신 주기] 매일 1회, 오전 09:00 KST 발표 (응답의 오전/오후는 예보 '내용' 구분이며 발표 횟수가 아님)
// [수집 스케줄] 09:10(주) + 09:40(안전망) — 발표 직후 수집, 단발 실패 자동 복구
// ============================================================================

// 바다낚시 지수 API 인증키 (공공데이터포털 발급)
const FISHING_API_KEY = 'PmxnR43icJwR7yzKjG612RncLikLD1RvZpPLgEJqUUx0vGQncdfuT9VjiqBlgiXMdcjyKopi4yvUPaPbcdIUfg==';
const FISHING_API_BASE = 'https://apis.data.go.kr/1192136/fcstFishingv2/GetFcstFishingApiServicev2';

/**
 * 바다낚시 지수 데이터 수집 메인 함수
 * - API 1회 호출로 갯바위+선상 전체 데이터를 수집
 * - 위치명 패턴("(숫자km)")으로 갯바위/선상 자동 분류
 * - 수집된 데이터를 fishing_index.json으로 저장
 * - 실패 시 lastRunStatus.fishing에 오류 정보 기록
 *
 * [연계] routes/fishing.js → /api/fishing-index, js/fishing.js → 지도 마커
 */
/**
 * [전송오류 방어 공통] 기존 저장 파일에 정상 데이터가 있으면 true.
 * API가 전송 오류로 null(빈 응답)을 줬을 때, 좋은 데이터를 0건으로 덮어쓰지 않도록
 * 보존 여부를 판단하는 데 사용. (정상 '데이터 없음'은 fetch가 []를 반환하므로 이 함수와 무관)
 * @param {string} filename data/ 하위 저장 파일명
 * @param {function} counter (obj)=>number 데이터 건수 계산 함수
 */
function _hasPreviousData(filename, counter) {
    try {
        const p = path.join(CONFIG.DATA_DIR, filename);
        if (!fs.existsSync(p)) return false;
        return counter(JSON.parse(fs.readFileSync(p, 'utf8'))) > 0;
    } catch (e) {
        return false;
    }
}

async function collectFishingIndex() {
    try {
        log('🎣 바다낚시 지수 수집 시작...');

        // 진행률 이벤트 발행 (admin 수동 호출 시 SSE 스트림으로 전달)
        // total=15: 낚시(1~3) + 바다갈라짐(4~6) + 서핑(7~9) + 갯벌체험(10~12) + 스킨스쿠버(13~15) — 해양생활기상 통합 호출
        collectProgress.emit('progress', { type: 'fishing', step: '바다낚시 지수', current: 1, total: 15, detail: 'API 호출 중' });

        // API는 gubun 파라미터와 무관하게 갯바위+선상 전체 데이터를 반환하므로
        // 1회만 호출하고 위치명 패턴으로 분류 (선상: "항구명(Xkm)" 패턴)
        const SHIP_PATTERN = /\(\d+km\)/; // 선상 위치는 "(숫자km)" 패턴 포함

        const result = {
            updatedAt: getNowStr(),
            갯바위: {},
            선상: {}
        };

        const items = await _fetchFishingData('갯바위');

        // [전송오류 방어] API 전송오류로 null이 오고 기존에 정상 데이터가 있으면 덮어쓰지 않고 보존
        if (items === null && _hasPreviousData('fishing_index.json', (o) => Object.keys(o['갯바위'] || {}).length + Object.keys(o['선상'] || {}).length)) {
            log('🎣 바다낚시: API 전송오류 → 기존 데이터 보존(덮어쓰기 방지)');
            lastRunStatus.fishing = { lastRun: getNowStr(), status: '유지', message: '일시적 API 오류로 기존 데이터 보존' };
            return;
        }

        // 진행률 이벤트: API 응답 수신 완료, 데이터 가공 시작
        collectProgress.emit('progress', { type: 'fishing', step: '바다낚시 지수', current: 2, total: 15, detail: '데이터 가공 중' });

        if (!items || items.length === 0) {
            log('⚠️ 바다낚시 데이터 없음');
        } else {
            // 응답 데이터를 위치명 패턴으로 갯바위/선상 분류 후 그룹핑
            items.forEach(item => {
                    const placeName = item.seafsPstnNm;
                    if (!placeName) return;

                    // 위치명에 "(숫자km)" 패턴 포함 → 선상, 없으면 → 갯바위
                    const gubun = SHIP_PATTERN.test(placeName) ? '선상' : '갯바위';

                    // API 응답의 날짜 형식: "YYYY-MM-DD" → "YYYYMMDD"로 변환
                    const dateStr = item.predcYmd ? item.predcYmd.replace(/-/g, '') : '';

                    // 해당 위치가 처음 등장하면 초기 객체 생성
                    if (!result[gubun][placeName]) {
                        result[gubun][placeName] = {
                            lat: parseFloat(item.lat) || 0,    // 위도
                            lot: parseFloat(item.lot) || 0,    // 경도
                            forecasts: {},                      // 날짜별 예보 데이터
                            etcFishList: ''                     // 기타어종 목록 (갯바위만)
                        };
                    }

                    const place = result[gubun][placeName];

                    // 해당 날짜의 예보 객체 초기화
                    if (!place.forecasts[dateStr]) {
                        place.forecasts[dateStr] = {};
                    }

                    // 오전/오후/일(종일) 구분하여 저장
                    const timeSlot = item.predcNoonSeCd; // '오전', '오후', 또는 '일'
                    if (!place.forecasts[dateStr][timeSlot]) {
                        place.forecasts[dateStr][timeSlot] = {
                            totalIndex: '',   // 종합 낚시 지수
                            items: [],        // 어종별 상세 (갯바위만)
                            minWvhgt: '',     // 최저 파고 (m)
                            maxWvhgt: '',     // 최고 파고 (m)
                            minWtem: '',      // 최저 수온 (°C)
                            maxWtem: '',      // 최고 수온 (°C)
                            minArtmp: '',     // 최저 기온 (°C)
                            maxArtmp: '',     // 최고 기온 (°C)
                            minCrsp: '',      // 최저 유속 (kn)
                            maxCrsp: '',      // 최고 유속 (kn)
                            minWspd: '',      // 최저 풍속 (m/s)
                            maxWspd: '',      // 최고 풍속 (m/s)
                            tdlvHrCn: ''      // 물때 정보
                        };
                    }

                    const slot = place.forecasts[dateStr][timeSlot];

                    // 공통 기상 데이터 (동일 시간대에서 첫 번째 데이터로 설정)
                    if (!slot.minWvhgt) {
                        slot.minWvhgt = item.minWvhgt || '';
                        slot.maxWvhgt = item.maxWvhgt || '';
                        slot.minWtem = item.minWtem || '';
                        slot.maxWtem = item.maxWtem || '';
                        slot.minArtmp = item.minArtmp || '';
                        slot.maxArtmp = item.maxArtmp || '';
                        slot.minCrsp = item.minCrsp || '';
                        slot.maxCrsp = item.maxCrsp || '';
                        slot.minWspd = item.minWspd || '';
                        slot.maxWspd = item.maxWspd || '';
                        slot.tdlvHrCn = item.tdlvHrCn || '';
                    }

                    // 어종별 상세 데이터 추가 (갯바위만 seafsTgfshNm 존재)
                    if (item.seafsTgfshNm) {
                        slot.items.push({
                            fishName: item.seafsTgfshNm,     // 어종명
                            totalIndex: item.totalIndex || '' // 해당 어종의 낚시 지수
                        });

                        // 기타어종 목록 추출 (첫 등장 시에만 기록)
                        if (item.seafsTgfshNm === '기타어종' && !place.etcFishList) {
                            place.etcFishList = '부시리,광어,전갱이,고등어,망상어,학공치,무늬오징어,갑오징어,갈치,도다리,가자미,숭어,꼴뚜기,붕장어,한치,보리멸,청어';
                        }
                    } else {
                        // 선상: 어종 데이터 없이 totalIndex만 존재
                        if (!slot.totalIndex && item.totalIndex) {
                            slot.totalIndex = item.totalIndex;
                        }
                    }

                });

                // 종합 지수 설정: 전체 어종의 totalIndex 중 최빈값(가장 많이 나오는 값) 사용
                // 동일 빈도일 경우 더 보수적(나쁜) 등급을 대표로 선정
                const levelOrder = { '매우나쁨': 1, '나쁨': 2, '보통': 3, '좋음': 4, '매우좋음': 5 };
                ['갯바위', '선상'].forEach(g => {
                    Object.values(result[g]).forEach(pl => {
                        Object.values(pl.forecasts).forEach(dateFc => {
                            Object.values(dateFc).forEach(slot => {
                                if (slot.items && slot.items.length > 0) {
                                    const freq = {};
                                    slot.items.forEach(si => {
                                        if (si.totalIndex) freq[si.totalIndex] = (freq[si.totalIndex] || 0) + 1;
                                    });
                                    let modeLevel = '';
                                    let modeCount = 0;
                                    Object.keys(freq).forEach(lv => {
                                        if (freq[lv] > modeCount || (freq[lv] === modeCount && (levelOrder[lv] || 0) < (levelOrder[modeLevel] || 0))) {
                                            modeLevel = lv;
                                            modeCount = freq[lv];
                                        }
                                    });
                                    if (modeLevel) slot.totalIndex = modeLevel;
                                }
                            });
                        });
                    });
                });
        }

        // 수집된 날짜 분포 분석 (디버깅용)
        const dateAnalysis = {};
        ['갯바위', '선상'].forEach(g => {
            const dateSet = new Set();
            Object.values(result[g]).forEach(pl => {
                Object.keys(pl.forecasts).forEach(d => dateSet.add(d));
            });
            dateAnalysis[g] = Array.from(dateSet).sort();
        });
        log(`🎣 바다낚시 날짜 분포 - 갯바위: ${dateAnalysis['갯바위'].join(',')} (${dateAnalysis['갯바위'].length}일), 선상: ${dateAnalysis['선상'].join(',')} (${dateAnalysis['선상'].length}일)`);

        // 진행률 이벤트: 파일 저장 단계
        collectProgress.emit('progress', { type: 'fishing', step: '바다낚시 지수', current: 3, total: 15, detail: '저장 중' });

        // JSON 파일로 저장 (data/fishing_index.json)
        saveData('fishing_index.json', result);
        lastRunStatus.fishing = {
            lastRun: getNowStr(),
            status: '성공',
            message: `갯바위 ${Object.keys(result['갯바위']).length}개소(${dateAnalysis['갯바위'].length}일), 선상 ${Object.keys(result['선상']).length}개소(${dateAnalysis['선상'].length}일)`
        };
        log(`✅ 바다낚시 지수 수집 완료 (갯바위: ${Object.keys(result['갯바위']).length}, 선상: ${Object.keys(result['선상']).length})`);

    } catch (e) {
        lastRunStatus.fishing = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 바다낚시 지수 수집 실패: ${e.message}`);
    }
}

/**
 * 바다낚시 API 호출 함수 (페이지네이션 포함)
 * @param {string} gubun 구분 ('갯바위' 또는 '선상')
 * @returns {Array} API 응답의 전체 items 배열 (실패 시 빈 배열)
 *
 * [설명]
 * 국립해양조사원 API를 호출하여 해당 구분의 전체 낚시 포인트 데이터를 가져옵니다.
 * reqDate 미지정 시 현재일 기준 7일치 데이터가 반환됩니다.
 * numOfRows 최대값이 300이므로, 전체 데이터를 가져오기 위해 페이지를 순회합니다.
 *
 * [연계] collectFishingIndex()에서 호출
 */
async function _fetchFishingData(gubun) {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY);
    let pageNo = 1;
    const numOfRows = 300; // API 최대값
    let fetchError = false; // 전송 오류(정상 '데이터 없음'과 구분)

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json',
                gubun: gubun
            });
            const url = `${FISHING_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 바다낚시 API 응답 오류 (${gubun}, p${pageNo}): HTTP ${response.status}`);
                fetchError = true;
                break;
            }

            const data = await response.json();

            // 결과코드 검증 ('03' NODATA는 정상적인 '데이터 없음')
            const rc = data?.header?.resultCode;
            if (rc !== '00') {
                if (rc !== '03') { log(`⚠️ 바다낚시 API 오류 (${gubun}): ${data?.header?.resultMsg}`); fetchError = true; }
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            // 단건 응답인 경우 배열로 감싸기
            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            // 전체 건수 대비 현재까지 수집량 확인 → 다음 페이지 필요 여부
            const totalCount = data?.body?.totalCount || 0;
            log(`🎣 바다낚시 ${gubun} p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            // 종료 조건: 반환 건수가 numOfRows 미만이면 마지막 페이지
            if (arr.length < numOfRows) break;

            pageNo++;
            // 안전장치: 최대 10페이지까지만 (3000건)
            if (pageNo > 10) break;
        }

        log(`🎣 바다낚시 ${gubun} API 수집: ${allItems.length}건 (${pageNo}페이지)`);
        // 전송 오류로 0건이면 null(전송오류 신호) — 호출측이 기존 데이터 보존
        if (fetchError && allItems.length === 0) return null;
        return allItems;
    } catch (e) {
        log(`⚠️ 바다낚시 API 호출 실패 (${gubun}): ${e.message}`);
        return allItems.length > 0 ? allItems : null;
    }
}

// ========================================================================
// 바다갈라짐 체험지수 수집
// ========================================================================

// 바다갈라짐 API 설정 (바다낚시와 동일한 인증키 사용)
const SEA_SPLIT_API_BASE = 'https://apis.data.go.kr/1192136/fcstSeaSplitv2/GetFcstSeaSplitApiServicev2';

// 14개 전체 지점 목록 (코드 순서 기준, 데이터 없는 지점 안내용)
const SEA_SPLIT_ALL_PLACES = [
    'SD1:진도', 'SD2:무창포', 'SD4:제부도', 'SD5:서건도', 'SD6:실미도',
    'SD7:하섬', 'SD8:웅도', 'SD9:소야도', 'SD10:소매물도', 'SD11:동섬',
    'SD19:우도', 'SD20:선재도', 'SD21:화도', 'SD22:대섬'
];

/**
 * 바다갈라짐 체험지수 데이터 수집 함수
 *
 * [설명]
 * 국립해양조사원 바다갈라짐 API를 호출하여 전국 지점의 7일간 예보 데이터를 수집합니다.
 * numOfRows=300으로 1회 호출 시 대부분 전체 데이터를 수신하며, 초과 시 페이지 순회합니다.
 * 수집된 데이터를 지점명 기준으로 그룹핑하고, 날짜별로 정리하여 JSON 파일로 저장합니다.
 *
 * [데이터 구조]
 * {
 *   updatedAt: '수집 시점',
 *   allPlaces: ['진도','무창포',...],  // 14개 전체 지점명 (데이터 없는 지점 안내용)
 *   places: {
 *     '실미도': {
 *       lat: 37.40252, lot: 126.39808,
 *       forecasts: {
 *         '2026-04-01': [
 *           { bgng: '09:00', end: '14:02', minArtmp: '7.9', maxArtmp: '9.0',
 *             minWspd: '0.7', maxWspd: '7.4', weather: '흐림', totalIndex: '보통' }
 *         ],
 *         '2026-04-06': [       // 같은 날 2구간 가능
 *           { bgng: '09:00', end: '09:22', ... totalIndex: '나쁨' },
 *           { bgng: '14:19', end: '18:00', ... totalIndex: '보통' }
 *         ]
 *       }
 *     }
 *   }
 * }
 *
 * [연계] routes/fishing.js → /api/sea-split-index, js/sea_parting.js → UI 렌더링
 */
async function collectSeaSplitIndex() {
    try {
        log('🛤️ 바다갈라짐 체험지수 수집 시작...');

        // 진행률 이벤트 발행 (관리자 수동 수집 시 SSE 스트림으로 전달)
        // type을 'fishing'으로 통일 — 해양생활기상 통합 호출 시 같은 SSE 스트림으로 전달되도록
        collectProgress.emit('progress', { type: 'fishing', step: '바다갈라짐 지수', current: 4, total: 15, detail: 'API 호출 중' });

        const items = await _fetchSeaSplitData();

        collectProgress.emit('progress', { type: 'fishing', step: '바다갈라짐 지수', current: 5, total: 15, detail: '데이터 가공 중' });

        // ── 발표시각 판단을 위해 기존 저장 데이터를 읽어옴 ──
        // 이전에 저장된 sea_split_index.json을 읽어서 예보 데이터(places)가 바뀌었는지 비교
        // 바뀌었으면 "데이터가 갱신된 시점"의 정시를, 안 바뀌었으면 기존 발표시각을 유지
        let previousData = null;
        try {
            const prevPath = path.join(CONFIG.DATA_DIR, 'sea_split_index.json');
            if (fs.existsSync(prevPath)) {
                previousData = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
            }
        } catch (readErr) {
            // 파일 읽기 실패 시 previousData = null → "변경됨"으로 처리 (안전하게)
            log(`⚠️ 기존 바다갈라짐 데이터 읽기 실패 (최초 실행 또는 파일 손상): ${readErr.message}`);
        }

        // [전송오류 방어] API 전송오류로 null이 오고 기존에 정상 데이터가 있으면 덮어쓰지 않고 보존.
        //   (정상 '전 지점 갈라짐 없음'은 fetch가 []를 반환하므로 정상적으로 빈 저장됨)
        if (items === null) {
            if (previousData && previousData.places && Object.keys(previousData.places).length > 0) {
                log('🛤️ 바다갈라짐: API 전송오류 → 기존 데이터 보존(덮어쓰기 방지)');
                lastRunStatus.seaSplit = { lastRun: getNowStr(), status: '유지', message: '일시적 API 오류로 기존 데이터 보존' };
                return;
            }
        }

        // 결과 객체 초기화 (updatedAt은 아래에서 데이터 비교 후 결정)
        const result = {
            updatedAt: '', // 데이터 비교 후 설정됨
            allPlaces: SEA_SPLIT_ALL_PLACES.map(s => s.split(':')[1]), // ['진도','무창포',...]
            places: {}
        };

        if (!items || items.length === 0) {
            log('⚠️ 바다갈라짐 데이터 없음 (전 지점 갈라짐 없음)');
        } else {
            // API 응답을 지점명 기준으로 그룹핑
            items.forEach(item => {
                const placeName = item.splocPstnNm;
                if (!placeName) return;

                // 해당 지점이 처음 등장하면 초기 객체 생성
                if (!result.places[placeName]) {
                    result.places[placeName] = {
                        lat: parseFloat(item.lat) || 0,
                        lot: parseFloat(item.lot) || 0,
                        forecasts: {}
                    };
                }

                const place = result.places[placeName];
                const dateStr = item.predcYmd || ''; // 'YYYY-MM-DD' 형식

                // 해당 날짜의 예보 배열 초기화 (같은 날 2구간 가능하므로 배열)
                if (!place.forecasts[dateStr]) {
                    place.forecasts[dateStr] = [];
                }

                // 시간 구간별 데이터 추가
                place.forecasts[dateStr].push({
                    bgng: item.splocBgngDt || '',       // 체험 시작 시간 (HH:MM)
                    end: item.splocEndDt || '',          // 체험 종료 시간 (HH:MM)
                    minArtmp: item.minArtmp || '',       // 최저기온 (°C)
                    maxArtmp: item.maxArtmp || '',       // 최고기온 (°C)
                    minWspd: item.minWspd || '',         // 최저풍속 (m/s)
                    maxWspd: item.maxWspd || '',         // 최고풍속 (m/s)
                    weather: item.weather || '',         // 날씨 (맑음, 흐림, 구름많음 등)
                    totalIndex: item.totalIndex || ''    // 바다갈라짐 체험지수 (5단계)
                });
            });
        }

        // 수집 결과 로그
        const placeNames = Object.keys(result.places);
        log(`🛤️ 바다갈라짐 수집 완료: ${placeNames.length}개 지점 (${placeNames.join(', ')})`);

        // 데이터 없는 지점 목록 로그
        const missingPlaces = result.allPlaces.filter(n => !result.places[n]);
        if (missingPlaces.length > 0) {
            log(`🛤️ 바다갈라짐 미발생 지점: ${missingPlaces.join(', ')}`);
        }

        collectProgress.emit('progress', { type: 'fishing', step: '바다갈라짐 지수', current: 6, total: 15, detail: '저장 중' });

        // ── 발표시각 결정: 이전 데이터와 비교하여 변경 여부 판단 ──
        // places 객체(예보 데이터 본체)만 비교 — updatedAt/allPlaces는 비교 대상이 아님
        // JSON 문자열로 변환하여 비교 (객체 구조가 동일해도 참조가 다르므로)
        const newPlacesStr = JSON.stringify(result.places);
        const oldPlacesStr = previousData ? JSON.stringify(previousData.places) : null;
        const isDataChanged = (oldPlacesStr === null) || (newPlacesStr !== oldPlacesStr);

        if (isDataChanged) {
            // 데이터가 바뀌었으므로 현재 시각의 "정시"를 발표시각으로 기록
            // 예: 13:35에 변경 감지 → "2026. 4. 2. PM 01:00:00"
            const now = getCorrectedDate();
            const kstMs = now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000);
            const kstDate = new Date(kstMs);
            // 분/초/밀리초를 0으로 만들어 정시로 변환
            kstDate.setMinutes(0, 0, 0);
            const yyyy = kstDate.getFullYear();
            const mm = kstDate.getMonth() + 1;
            const dd = kstDate.getDate();
            const hh = kstDate.getHours();
            const ampm = hh < 12 ? 'AM' : 'PM';
            const hh12 = hh === 0 ? 12 : (hh > 12 ? hh - 12 : hh);
            // "2026. 4. 2. AM 09:00:00" 형식으로 포맷
            result.updatedAt = `${yyyy}. ${mm}. ${dd}. ${ampm} ${String(hh12).padStart(2, '0')}:00:00`;
            log(`🛤️ 바다갈라짐 데이터 변경 감지 → 발표시각 갱신: ${result.updatedAt}`);
        } else {
            // 데이터가 동일하므로 기존 발표시각을 그대로 유지
            result.updatedAt = previousData.updatedAt;
            log(`🛤️ 바다갈라짐 데이터 변경 없음 → 기존 발표시각 유지: ${result.updatedAt}`);
        }

        // JSON 파일로 저장
        saveData('sea_split_index.json', result);
        lastRunStatus.seaSplit = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${placeNames.length}개 지점, 미발생 ${missingPlaces.length}개`
        };

    } catch (e) {
        lastRunStatus.seaSplit = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 바다갈라짐 체험지수 수집 실패: ${e.message}`);
    }
}

/**
 * 바다갈라짐 API 호출 함수 (페이지네이션 포함)
 * @returns {Array} API 응답의 전체 items 배열 (실패 시 빈 배열)
 *
 * [설명]
 * numOfRows=300(최대값)으로 호출하며, totalCount가 300을 초과하면 다음 페이지를 순회합니다.
 * 현재 7일간 예보 × 14지점이므로 약 70~100건이 일반적이며 1회 호출로 충분합니다.
 *
 * [연계] collectSeaSplitIndex()에서 호출
 */
async function _fetchSeaSplitData() {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY); // 낚시와 동일한 API 키 사용
    let pageNo = 1;
    const numOfRows = 300;
    let fetchError = false; // 전송 오류(정상 '전 지점 갈라짐 없음'과 구분)

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json'
            });
            const url = `${SEA_SPLIT_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 바다갈라짐 API 응답 오류 (p${pageNo}): HTTP ${response.status}`);
                fetchError = true;
                break;
            }

            const data = await response.json();

            const rc = data?.header?.resultCode;
            if (rc !== '00') {
                if (rc !== '03') { log(`⚠️ 바다갈라짐 API 오류: ${data?.header?.resultMsg}`); fetchError = true; }
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            const totalCount = data?.body?.totalCount || 0;
            log(`🛤️ 바다갈라짐 p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            if (arr.length < numOfRows) break;
            pageNo++;
            if (pageNo > 10) break; // 안전장치
        }

        // 전송 오류로 0건이면 null(전송오류 신호). 정상 '갈라짐 없음'은 []를 반환해 빈 저장 허용.
        if (fetchError && allItems.length === 0) return null;
        return allItems;
    } catch (e) {
        log(`⚠️ 바다갈라짐 API 호출 실패: ${e.message}`);
        return allItems.length > 0 ? allItems : null;
    }
}

// ========================================================================
// 갯벌체험 지수 수집
// ========================================================================

// 갯벌체험 API 설정 (바다낚시·바다갈라짐과 동일한 인증키 사용)
const MUDFLAT_API_BASE = 'https://apis.data.go.kr/1192136/fcstMudflatv2/GetFcstMudflatApiServicev2';

// 37개 전체 갯벌체험장 목록 (코드 TL1~TL37 순서, 데이터 없는 지점 안내용)
const MUDFLAT_ALL_PLACES = [
    'TL1:우전마을', 'TL2:백미리마을', 'TL3:문항마을', 'TL4:전곡리마을', 'TL5:만돌마을',
    'TL6:하전마을', 'TL7:궁평마을', 'TL8:신리마을', 'TL9:월하성마을', 'TL10:선감마을',
    'TL11:선유도마을', 'TL12:무창포마을', 'TL13:돌머리마을', 'TL14:모항마을', 'TL15:종현마을',
    'TL16:수문마을', 'TL17:신시도마을', 'TL18:대야도마을', 'TL19:장자도마을', 'TL20:다대마을',
    'TL21:냉천마을', 'TL22:사금마을', 'TL23:서중마을', 'TL24:제부마을', 'TL25:병술만마을',
    'TL26:송계마을', 'TL27:국화리마을', 'TL28:유포마을', 'TL29:대포마을', 'TL30:청용마을',
    'TL31:백사마을', 'TL32:장양마을', 'TL33:거차마을', 'TL34:죽림마을', 'TL35:둔장마을',
    'TL36:마시안마을', 'TL37:만대마을'
];

/**
 * 갯벌체험 지수 데이터 수집 함수
 *
 * [설명]
 * 국립해양조사원 갯벌체험지수 API를 호출하여 전국 갯벌체험장의 7일간 예보 데이터를 수집합니다.
 * 데이터 구조가 바다갈라짐과 거의 동일하므로 동일한 수집·가공·발표시각 판단 패턴을 사용합니다.
 * 운영기간(5월~10월)에만 데이터가 제공되며, 운영기간 외에는 빈 places로 저장됩니다.
 *
 * [데이터 구조]
 * {
 *   updatedAt: '수집 시점',
 *   allPlaces: ['우전마을','백미리마을',...],  // 37개 전체 지점명 (데이터 없는 지점 안내용)
 *   places: {
 *     '신리마을': {
 *       lat: 37.14491, lot: 128.61360,
 *       forecasts: {
 *         '2026-06-07': [
 *           { bgng: '10:50', end: '12:50', minArtmp: '14.9', maxArtmp: '19.6',
 *             minWspd: '2.9', maxWspd: '6', weather: '구름많음', totalIndex: '좋음' }
 *         ]
 *       }
 *     }
 *   }
 * }
 *
 * [연계] routes/fishing.js → /api/mudflat-index, js/mudflat.js → UI 렌더링
 */
async function collectMudflatIndex() {
    try {
        log('🦪 갯벌체험 지수 수집 시작...');

        // 진행률 이벤트 발행 (관리자 수동 수집 시 SSE 스트림으로 전달)
        // type을 'fishing'으로 통일 — 해양생활기상 통합 호출 시 같은 SSE 스트림으로 전달되도록
        collectProgress.emit('progress', { type: 'fishing', step: '갯벌체험 지수', current: 10, total: 15, detail: 'API 호출 중' });

        const items = await _fetchMudflatData();

        collectProgress.emit('progress', { type: 'fishing', step: '갯벌체험 지수', current: 11, total: 15, detail: '데이터 가공 중' });

        // ── 발표시각 판단을 위해 기존 저장 데이터를 읽어옴 ──
        // 이전에 저장된 mudflat_index.json을 읽어서 예보 데이터(places)가 바뀌었는지 비교
        let previousData = null;
        try {
            const prevPath = path.join(CONFIG.DATA_DIR, 'mudflat_index.json');
            if (fs.existsSync(prevPath)) {
                previousData = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
            }
        } catch (readErr) {
            log(`⚠️ 기존 갯벌체험 데이터 읽기 실패 (최초 실행 또는 파일 손상): ${readErr.message}`);
        }

        // [전송오류 방어] API 전송 오류로 빈 응답(null)이 왔는데 기존에 정상 데이터가 있으면,
        //   일시적 장애로 보고 기존 데이터를 덮어쓰지 않고 그대로 보존한다.
        //   (운영기간 중 빈 응답은 거의 항상 일시적 API 오류 — 좋은 데이터가 0건으로 지워지는 사고 방지)
        if (items === null) {
            if (previousData && previousData.places && Object.keys(previousData.places).length > 0) {
                log('🦪 갯벌체험: API 전송오류(빈 응답) → 기존 데이터 보존(덮어쓰기 방지)');
                lastRunStatus.mudflat = { lastRun: getNowStr(), status: '유지', message: '일시적 API 오류로 기존 데이터 보존' };
                return;
            }
            // 기존 데이터도 없으면(최초 실행 등) 빈 상태로 진행
        }

        // 결과 객체 초기화 (updatedAt은 아래에서 데이터 비교 후 결정)
        const result = {
            updatedAt: '', // 데이터 비교 후 설정됨
            allPlaces: MUDFLAT_ALL_PLACES.map(s => s.split(':')[1]), // ['우전마을','백미리마을',...]
            places: {}
        };

        if (!items || items.length === 0) {
            log('⚠️ 갯벌체험 데이터 없음 (운영기간 외 또는 전 지점 미발생)');
        } else {
            // API 응답을 지점명 기준으로 그룹핑
            items.forEach(item => {
                const placeName = item.mdftExpcnVlgNm;
                if (!placeName) return;

                // 해당 지점이 처음 등장하면 초기 객체 생성
                if (!result.places[placeName]) {
                    result.places[placeName] = {
                        lat: parseFloat(item.lat) || 0,
                        lot: parseFloat(item.lot) || 0,
                        forecasts: {}
                    };
                }

                const place = result.places[placeName];
                const dateStr = item.predcYmd || ''; // 'YYYY-MM-DD' 형식

                // 해당 날짜의 예보 배열 초기화 (같은 날 여러 구간 가능하므로 배열)
                if (!place.forecasts[dateStr]) {
                    place.forecasts[dateStr] = [];
                }

                // 시간 구간별 데이터 추가
                place.forecasts[dateStr].push({
                    bgng: item.mdftExprnBgngTm || '',    // 체험 시작 시간 (HH:MM)
                    end: item.mdftExprnEndTm || '',       // 체험 종료 시간 (HH:MM)
                    minArtmp: item.minArtmp || '',        // 최저기온 (°C)
                    maxArtmp: item.maxArtmp || '',        // 최고기온 (°C)
                    minWspd: item.minWspd || '',          // 최저풍속 (m/s)
                    maxWspd: item.maxWspd || '',          // 최고풍속 (m/s)
                    weather: item.weather || '',          // 날씨 (맑음, 흐림, 구름많음 등)
                    totalIndex: item.totalIndex || ''     // 갯벌체험 지수 (5단계 + '체험불가')
                });
            });
        }

        // 수집 결과 로그
        const placeNames = Object.keys(result.places);
        log(`🦪 갯벌체험 수집 완료: ${placeNames.length}개 지점 (${placeNames.join(', ')})`);

        // 데이터 없는 지점 목록 로그
        const missingPlaces = result.allPlaces.filter(n => !result.places[n]);
        if (missingPlaces.length > 0) {
            log(`🦪 갯벌체험 미발생 지점: ${missingPlaces.length}개`);
        }

        collectProgress.emit('progress', { type: 'fishing', step: '갯벌체험 지수', current: 12, total: 15, detail: '저장 중' });

        // ── 발표시각 결정: 이전 데이터와 비교하여 변경 여부 판단 ──
        // places 객체(예보 데이터 본체)만 비교 — updatedAt/allPlaces는 비교 대상이 아님
        const newPlacesStr = JSON.stringify(result.places);
        const oldPlacesStr = previousData ? JSON.stringify(previousData.places) : null;
        const isDataChanged = (oldPlacesStr === null) || (newPlacesStr !== oldPlacesStr);

        if (isDataChanged) {
            // 데이터가 바뀌었으므로 현재 시각의 "정시"를 발표시각으로 기록
            const now = getCorrectedDate();
            const kstMs = now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000);
            const kstDate = new Date(kstMs);
            kstDate.setMinutes(0, 0, 0);
            const yyyy = kstDate.getFullYear();
            const mm = kstDate.getMonth() + 1;
            const dd = kstDate.getDate();
            const hh = kstDate.getHours();
            const ampm = hh < 12 ? 'AM' : 'PM';
            const hh12 = hh === 0 ? 12 : (hh > 12 ? hh - 12 : hh);
            result.updatedAt = `${yyyy}. ${mm}. ${dd}. ${ampm} ${String(hh12).padStart(2, '0')}:00:00`;
            log(`🦪 갯벌체험 데이터 변경 감지 → 발표시각 갱신: ${result.updatedAt}`);
        } else {
            // 데이터가 동일하므로 기존 발표시각을 그대로 유지
            result.updatedAt = previousData.updatedAt;
            log(`🦪 갯벌체험 데이터 변경 없음 → 기존 발표시각 유지: ${result.updatedAt}`);
        }

        // JSON 파일로 저장
        saveData('mudflat_index.json', result);
        lastRunStatus.mudflat = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${placeNames.length}개 지점, 미발생 ${missingPlaces.length}개`
        };

    } catch (e) {
        lastRunStatus.mudflat = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 갯벌체험 지수 수집 실패: ${e.message}`);
    }
}

/**
 * 갯벌체험 API 호출 함수 (페이지네이션 포함)
 * @returns {Array} API 응답의 전체 items 배열 (실패 시 빈 배열)
 *
 * [설명]
 * numOfRows=300(최대값)으로 호출하며, totalCount가 300을 초과하면 다음 페이지를 순회합니다.
 * 현재 7일간 예보 × 약 18지점이므로 보통 1~2회 호출로 충분합니다.
 *
 * [연계] collectMudflatIndex()에서 호출
 */
async function _fetchMudflatData() {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY); // 낚시와 동일한 API 키 사용
    let pageNo = 1;
    const numOfRows = 300;
    let fetchError = false; // HTTP/네트워크/서버 오류 발생 여부 (정상 '데이터 없음'과 구분)

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json'
            });
            const url = `${MUDFLAT_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 갯벌체험 API 응답 오류 (p${pageNo}): HTTP ${response.status}`);
                fetchError = true;
                break;
            }

            const data = await response.json();
            const rc = data?.header?.resultCode;
            if (rc !== '00') {
                // '03'(NODATA)는 정상적인 '데이터 없음'이므로 오류가 아님
                if (rc !== '03') { log(`⚠️ 갯벌체험 API 오류: ${data?.header?.resultMsg}`); fetchError = true; }
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            const totalCount = data?.body?.totalCount || 0;
            log(`🦪 갯벌체험 p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            if (arr.length < numOfRows) break;
            pageNo++;
            if (pageNo > 10) break; // 안전장치
        }

        // 전송 오류로 단 한 건도 못 받았으면 null(전송오류 신호) — 호출측이 기존 데이터 보존
        if (fetchError && allItems.length === 0) return null;
        return allItems;
    } catch (e) {
        log(`⚠️ 갯벌체험 API 호출 실패: ${e.message}`);
        return allItems.length > 0 ? allItems : null;
    }
}

// ========================================================================
// 스킨스쿠버 지수 수집
// ========================================================================

// 스킨스쿠버 API 설정 (바다낚시 등과 동일한 인증키 사용)
const SCUBA_API_BASE = 'https://apis.data.go.kr/1192136/fcstSkinScubav2/GetFcstSkinScubaApiServicev2';

// 18개 전체 스킨스쿠버 체험장 목록 (코드 SS1~SS18 순서, 데이터 없는 지점 안내용)
const SCUBA_ALL_PLACES = [
    'SS1:동명항', 'SS2:남애항', 'SS3:강문해변', 'SS4:오산항', 'SS5:월포해수욕장',
    'SS6:구조라해수욕장', 'SS7:미조도', 'SS8:거문도', 'SS9:성산일출봉', 'SS10:문섬',
    'SS11:홍도', 'SS12:울릉도', 'SS13:어영', 'SS14:태종대', 'SS15:격렬비열도',
    'SS16:추자도', 'SS17:욕지도', 'SS18:추암'
];

/**
 * 스킨스쿠버 지수 데이터 수집 함수
 *
 * [설명]
 * 국립해양조사원 스킨스쿠버지수 API를 호출하여 전국 체험장의 7일간 예보를 수집합니다.
 * 데이터 구조가 바다낚시와 동일(지점 → 날짜 → 오전/오후/일 슬롯)하므로, 프론트엔드도
 * 바다낚시와 같은 지도형(마커+바텀시트) UI를 재사용합니다.
 * 단, 갯바위/선상 구분과 어종 데이터가 없는 단일 카테고리입니다.
 * 운영기간(6월~10월)에만 데이터가 제공됩니다.
 *
 * [데이터 구조]
 * {
 *   updatedAt: "2026.06.07 09:10",
 *   places: {
 *     "동명항": {
 *       lat, lot,
 *       forecasts: {
 *         "20260607": {
 *           "오전": { totalIndex, minWvhgt, maxWvhgt, minCrsp, maxCrsp, minWtem, maxWtem, tdlvHrCn },
 *           "오후": {...}
 *         },
 *         "20260610": { "일": {...} }   // D+3 이후는 종일('일') 슬롯
 *       }
 *     }
 *   }
 * }
 *
 * [연계] routes/fishing.js → /api/scuba-index, js/scuba.js → 지도 마커/바텀시트
 */
async function collectScubaIndex() {
    try {
        log('🤿 스킨스쿠버 지수 수집 시작...');

        // 진행률 이벤트 (해양생활기상 통합 호출 시 같은 SSE 스트림으로 전달; type='fishing')
        collectProgress.emit('progress', { type: 'fishing', step: '스킨스쿠버 지수', current: 13, total: 15, detail: 'API 호출 중' });

        const items = await _fetchScubaData();

        // [전송오류 방어] API 전송오류로 null이 오고 기존에 정상 데이터가 있으면 덮어쓰지 않고 보존
        if (items === null && _hasPreviousData('scuba_index.json', (o) => Object.keys(o.places || {}).length)) {
            log('🤿 스킨스쿠버: API 전송오류 → 기존 데이터 보존(덮어쓰기 방지)');
            lastRunStatus.scuba = { lastRun: getNowStr(), status: '유지', message: '일시적 API 오류로 기존 데이터 보존' };
            return;
        }

        collectProgress.emit('progress', { type: 'fishing', step: '스킨스쿠버 지수', current: 14, total: 15, detail: '데이터 가공 중' });

        const result = {
            updatedAt: getNowStr(),
            places: {}
        };

        if (!items || items.length === 0) {
            log('⚠️ 스킨스쿠버 데이터 없음 (운영기간 외 또는 전 지점 미발생)');
        } else {
            items.forEach(item => {
                const placeName = item.skscExpcnRgnNm;
                if (!placeName) return;

                // API 날짜 형식 "YYYY-MM-DD" → "YYYYMMDD" (바다낚시 프론트와 동일한 키 형식)
                const dateStr = item.predcYmd ? item.predcYmd.replace(/-/g, '') : '';
                if (!dateStr) return;

                // 지점 최초 등장 시 초기화
                if (!result.places[placeName]) {
                    result.places[placeName] = {
                        lat: parseFloat(item.lat) || 0,
                        lot: parseFloat(item.lot) || 0,
                        forecasts: {}
                    };
                }
                const place = result.places[placeName];

                if (!place.forecasts[dateStr]) place.forecasts[dateStr] = {};

                // 시간대 키: '오전' / '오후' / '일'(종일)
                const slot = item.predcNoonSeCd || '일';
                if (!place.forecasts[dateStr][slot]) {
                    place.forecasts[dateStr][slot] = {
                        totalIndex: item.totalIndex || '',  // 스킨스쿠버 종합 지수 (5단계)
                        minWvhgt: item.minWvhgt || '',       // 최저 파고 (m)
                        maxWvhgt: item.maxWvhgt || '',       // 최고 파고 (m)
                        minCrsp: item.minCrsp || '',         // 최저 유속 (kn)
                        maxCrsp: item.maxCrsp || '',         // 최고 유속 (kn)
                        minWtem: item.minWtem || '',         // 최저 수온 (°C)
                        maxWtem: item.maxWtem || '',         // 최고 수온 (°C)
                        tdlvHrCn: item.tdlvHrCn || ''        // 물때
                    };
                }
            });
        }

        collectProgress.emit('progress', { type: 'fishing', step: '스킨스쿠버 지수', current: 15, total: 15, detail: '저장 중' });

        const placeNames = Object.keys(result.places);
        const dateSet = new Set();
        placeNames.forEach(n => Object.keys(result.places[n].forecasts).forEach(d => dateSet.add(d)));

        saveData('scuba_index.json', result);
        lastRunStatus.scuba = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${placeNames.length}개 지점(${dateSet.size}일)`
        };
        log(`✅ 스킨스쿠버 지수 수집 완료 (${placeNames.length}개 지점, ${dateSet.size}일)`);

    } catch (e) {
        lastRunStatus.scuba = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 스킨스쿠버 지수 수집 실패: ${e.message}`);
    }
}

/**
 * 스킨스쿠버 API 호출 함수 (페이지네이션 포함)
 * @returns {Array} API 응답의 전체 items 배열 (실패 시 빈 배열)
 *
 * [연계] collectScubaIndex()에서 호출
 */
async function _fetchScubaData() {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY); // 낚시와 동일한 API 키 사용
    let pageNo = 1;
    const numOfRows = 300;
    let fetchError = false; // 전송 오류(정상 '데이터 없음'과 구분)

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json'
            });
            const url = `${SCUBA_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 스킨스쿠버 API 응답 오류 (p${pageNo}): HTTP ${response.status}`);
                fetchError = true;
                break;
            }

            const data = await response.json();

            const rc = data?.header?.resultCode;
            if (rc !== '00') {
                if (rc !== '03') { log(`⚠️ 스킨스쿠버 API 오류: ${data?.header?.resultMsg}`); fetchError = true; }
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            const totalCount = data?.body?.totalCount || 0;
            log(`🤿 스킨스쿠버 p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            if (arr.length < numOfRows) break;
            pageNo++;
            if (pageNo > 10) break; // 안전장치
        }

        if (fetchError && allItems.length === 0) return null;
        return allItems;
    } catch (e) {
        log(`⚠️ 스킨스쿠버 API 호출 실패: ${e.message}`);
        return allItems.length > 0 ? allItems : null;
    }
}

// ========================================================================
// 해수욕 지수 수집 (스킨스쿠버와 동일한 지도형 표출)
// ========================================================================

// 해수욕 API 설정 (다른 해양생활 지수와 동일 인증키 사용)
const BEACH_API_BASE = 'https://apis.data.go.kr/1192136/fcstBeachv2/GetFcstBeachApiServicev2';

/**
 * 해수욕 지수 데이터 수집 함수
 *
 * [설명]
 * 국립해양조사원 해수욕지수 API를 호출하여 전국 해수욕장의 7일간 예보를 수집합니다.
 * 데이터 구조가 스킨스쿠버와 동일(지점 → 날짜 → 오전/오후/일 슬롯)하므로, 프론트엔드도
 * 스킨스쿠버와 같은 지도형(마커+바텀시트) UI를 재사용합니다.
 *
 * [데이터 구조]
 * {
 *   updatedAt: "2026.06.07 09:10",
 *   places: {
 *     "대천해수욕장": {
 *       lat, lot,
 *       forecasts: {
 *         "20260607": {
 *           "오전": { totalIndex, maxWvhgt, avgWtem, avgArtmp, maxWspd, opnStat },
 *           "오후": {...}
 *         },
 *         "20260610": { "일": {...} }   // D+3 이후는 종일('일') 슬롯
 *       }
 *     }
 *   }
 * }
 *
 * [연계] routes/fishing.js → /api/swimming-index, js/marine-life/swimming/swimming.js → 지도 마커/바텀시트
 */
async function collectSwimmingIndex() {
    try {
        log('🏖️ 해수욕 지수 수집 시작...');

        const items = await _fetchBeachData();

        // [전송오류 방어] API 전송오류로 null이 오고 기존에 정상 데이터가 있으면 덮어쓰지 않고 보존
        if (items === null && _hasPreviousData('swimming_index.json', (o) => Object.keys(o.places || {}).length)) {
            log('🏖️ 해수욕: API 전송오류 → 기존 데이터 보존(덮어쓰기 방지)');
            lastRunStatus.swimming = { lastRun: getNowStr(), status: '유지', message: '일시적 API 오류로 기존 데이터 보존' };
            return;
        }

        const result = {
            updatedAt: getNowStr(),
            places: {}
        };

        if (!items || items.length === 0) {
            log('⚠️ 해수욕 데이터 없음 (개장기간 외 또는 전 지점 미발생)');
        } else {
            items.forEach(item => {
                const placeName = item.bbchNm;
                if (!placeName) return;

                // API 날짜 형식 "YYYY-MM-DD" → "YYYYMMDD" (다른 해양생활 지수와 동일한 키 형식)
                const dateStr = item.predcYmd ? item.predcYmd.replace(/-/g, '') : '';
                if (!dateStr) return;

                // 지점 최초 등장 시 초기화
                if (!result.places[placeName]) {
                    result.places[placeName] = {
                        lat: parseFloat(item.lat) || 0,
                        lot: parseFloat(item.lot) || 0,
                        forecasts: {}
                    };
                }
                const place = result.places[placeName];

                if (!place.forecasts[dateStr]) place.forecasts[dateStr] = {};

                // 시간대 키: '오전' / '오후' / '일'(종일)
                const slot = item.predcNoonSeCd || '일';
                if (!place.forecasts[dateStr][slot]) {
                    place.forecasts[dateStr][slot] = {
                        totalIndex: item.totalIndex || '',  // 해수욕 종합 지수 (5단계)
                        maxWvhgt: item.maxWvhgt || '',       // 최고 파고 (m)
                        avgWtem: item.avgWtem || '',         // 평균 수온 (°C)
                        avgArtmp: item.avgArtmp || '',       // 평균 기온 (°C)
                        maxWspd: item.maxWspd || '',         // 최고 풍속 (m/s)
                        opnStat: item.opnStat || ''          // 개장상태 (개장/폐장)
                    };
                }
            });
        }

        const placeNames = Object.keys(result.places);
        const dateSet = new Set();
        placeNames.forEach(n => Object.keys(result.places[n].forecasts).forEach(d => dateSet.add(d)));

        saveData('swimming_index.json', result);
        lastRunStatus.swimming = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${placeNames.length}개 지점(${dateSet.size}일)`
        };
        log(`✅ 해수욕 지수 수집 완료 (${placeNames.length}개 지점, ${dateSet.size}일)`);

    } catch (e) {
        lastRunStatus.swimming = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 해수욕 지수 수집 실패: ${e.message}`);
    }
}

/**
 * 해수욕 API 호출 함수 (페이지네이션 포함)
 * @returns {Array} API 응답의 전체 items 배열 (실패 시 빈 배열)
 *
 * [연계] collectSwimmingIndex()에서 호출
 */
async function _fetchBeachData() {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY); // 다른 해양생활 지수와 동일 API 키 사용
    let pageNo = 1;
    const numOfRows = 300;
    let fetchError = false; // 전송 오류(정상 '데이터 없음'과 구분)

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json'
            });
            const url = `${BEACH_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 해수욕 API 응답 오류 (p${pageNo}): HTTP ${response.status}`);
                fetchError = true;
                break;
            }

            const data = await response.json();

            const rc = data?.header?.resultCode;
            if (rc !== '00') {
                if (rc !== '03') { log(`⚠️ 해수욕 API 오류: ${data?.header?.resultMsg}`); fetchError = true; }
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            const totalCount = data?.body?.totalCount || 0;
            log(`🏖️ 해수욕 p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            if (arr.length < numOfRows) break;
            pageNo++;
            if (pageNo > 10) break; // 안전장치
        }

        if (fetchError && allItems.length === 0) return null;
        return allItems;
    } catch (e) {
        log(`⚠️ 해수욕 API 호출 실패: ${e.message}`);
        return allItems.length > 0 ? allItems : null;
    }
}

// ========================================================================
// 이안류 지수 수집 (실시간 관측 — 스킨스쿠버와 동일한 지도형 표출)
// ========================================================================

// 이안류 API 설정 (다른 해양생활 지수와 동일 인증키, 단 엔드포인트는 v2 아님)
const RIP_API_BASE = 'https://apis.data.go.kr/1192136/ripCurrent/GetRipCurrentApiService';

/**
 * 이안류 관측 10개 해수욕장 (코드/이름/좌표).
 * - beachCode 가 필수라 지점별로 개별 호출한다.
 * - 좌표는 데이터가 없을 때(검정 마커)도 표시할 수 있도록 정적으로 보유.
 *   (모두 KHOA 공식 좌표 — 이안류/서핑 API에서 확인. 데이터 수신 시 API 좌표로 자동 보정)
 */
const RIP_BEACHES = [
    { code: 'SOKCHO',   name: '속초해수욕장',   lat: 38.19058, lot: 128.60135 },
    { code: 'NAKSAN',   name: '낙산해수욕장',   lat: 38.118,   lot: 128.63138 },
    { code: 'GYEONGPO', name: '경포해수욕장',   lat: 37.80088, lot: 128.90947 },
    { code: 'MANGSANG', name: '망상해수욕장',   lat: 37.59359, lot: 129.09065 },
    { code: 'GORAEBUL', name: '고래불해수욕장', lat: 36.59722, lot: 129.41111 },
    { code: 'DAECHON',  name: '대천해수욕장',   lat: 36.30559, lot: 126.50729 },
    { code: 'IMRANG',   name: '임랑해수욕장',   lat: 35.31841, lot: 129.2644  },
    { code: 'SONGJUNG', name: '송정해수욕장',   lat: 35.1785,  lot: 129.19978 },
    { code: 'HAE',      name: '해운대해수욕장', lat: 35.15867, lot: 129.16035 },
    { code: 'JUNGMUN',  name: '중문해수욕장',   lat: 33.24501, lot: 126.40944 }
];

/**
 * 이안류 지수 데이터 수집 함수
 *
 * [설명]
 * 국립해양조사원 이안류 API를 10개 해수욕장별로 호출하여 각 해수욕장의 '최신 관측'을 수집합니다.
 * 이안류는 7일 예보가 아니라 5분 간격 실시간 관측이므로, 가장 최근 관측값을 현재 상태로 사용합니다.
 * 4단계(관심/주의/경계/위험)로 표출하며, 데이터가 없는 해수욕장은 정보없음(검정 마커)으로 표시합니다.
 * 운영기간은 여름철(6~9월)이며 그 외에는 전 지점 NODATA 입니다.
 *
 * [데이터 구조]
 * {
 *   updatedAt: '수집 시점',
 *   places: {
 *     '해운대해수욕장': {
 *       code: 'HAE', lat, lot, hasData: true,
 *       level: '경계', score: 49, obsrvnDt: '2026-06-07 22:40',
 *       wvhgt, wvpd, wtem, artmp, wndrct, wspd
 *     },
 *     '대천해수욕장': { code: 'DAECHON', lat, lot, hasData: false, level: null }
 *   }
 * }
 *
 * [연계] routes/fishing.js → /api/ripcurrent-index, js/ripcurrent.js → 지도 마커/바텀시트
 */
async function collectRipCurrentIndex() {
    try {
        log('🌊 이안류 지수 수집 시작...');

        const result = { updatedAt: getNowStr(), places: {} };
        let dataCount = 0;
        // 공개 API 호출 실패(HTTP 오류·연결·시간초과·해석 실패·비정상 결과코드) — 「자료 없음(03)」과 구분한다.
        //   전 지점 호출이 다 실패해야 「이안류를 받아오지 못했다」로 보고 관리자 푸시(사용자 확정 2026-10-15).
        //   성공은 호출 오류가 0건일 때만 — 일부만 실패하면 아무것도 보고하지 않는다(검토 2: 전부 실패 뒤 1곳만
        //   살아나도 「복구」→ 다시 「실패」 2통이 나갔다).
        const callErrors = [];
        let callCount = 0;

        for (const beach of RIP_BEACHES) {
            // 망상은 공개 API에 데이터가 없어(코드에 BOM 박힘 → 데이터 미제공) 아래에서 KHOA 내부 데이터로 보강
            if (beach.code === 'MANGSANG') {
                result.places[beach.name] = { code: beach.code, lat: beach.lat, lot: beach.lot, hasData: false, level: null };
                continue;
            }
            let latest = null;
            callCount++;
            try { latest = await _fetchRipLatest(beach.code); }
            catch (e) { callErrors.push(e); }   // 로그는 _fetchRipLatest 가 남겼다 — 그 지점은 아래에서 정보없음으로
            if (latest) {
                dataCount++;
                result.places[beach.name] = {
                    code: beach.code,
                    lat: parseFloat(latest.lat) || beach.lat,   // API 좌표 우선, 없으면 정적 좌표
                    lot: parseFloat(latest.lot) || beach.lot,
                    hasData: true,
                    level: latest.lastScrCn || null,            // 관심/주의/경계/위험
                    score: (latest.lastScr != null) ? latest.lastScr : null, // 지수값(numeric)
                    obsrvnDt: latest.obsrvnDt || '',
                    wvhgt: latest.wvhgt != null ? String(latest.wvhgt) : '',
                    wvpd: latest.wvpd != null ? String(latest.wvpd) : '',
                    wtem: latest.wtem != null ? String(latest.wtem) : '',
                    artmp: latest.artmp != null ? String(latest.artmp) : '',
                    wndrct: latest.wndrct || '',
                    wspd: latest.wspd != null ? String(latest.wspd) : ''
                };
            } else {
                // 데이터 없음 → 정보없음(검정 마커)용으로 정적 좌표만 표시
                result.places[beach.name] = {
                    code: beach.code,
                    lat: beach.lat,
                    lot: beach.lot,
                    hasData: false,
                    level: null
                };
            }
        }

        // ── 망상 보강: 공개 API에 망상 데이터가 없어 KHOA 내부 RCData.do로 별도 채움 ──
        //   (비공식 엔드포인트 — 실패 시 망상은 정보없음(검정)으로 안전 강등, 나머지 9개는 영향 없음)
        try {
            const mg = await _fetchKhoaMangsang();
            if (mg) {
                result.places['망상해수욕장'] = mg;
                if (mg.hasData) dataCount++;
                log(`🌊 망상 KHOA 보강: 단계=${mg.level} 지수=${mg.score} (${mg.obsrvnDt})`);
            }
        } catch (e) {
            log(`⚠️ 망상 KHOA 보강 실패(무시): ${e.message}`);
        }

        // ── 기상청 전용 지점 보강: KHOA와 겹치지 않는 강문/안목/신지명사십리 ──
        //   (KHOA와 겹치는 해수욕장은 KHOA 데이터로 표출하고, 안 겹치는 곳만 기상청으로 표출)
        try {
            const kma = await _fetchKmaRipBeaches();
            Object.keys(kma).forEach(name => {
                result.places[name] = kma[name];
                if (kma[name].hasData) dataCount++;
            });
            log(`🌊 기상청 이안류 보강: ${Object.keys(kma).length}개 지점`);
        } catch (e) {
            log(`⚠️ 기상청 이안류 보강 실패(무시): ${e.message}`);
        }

        const totalPlaces = Object.keys(result.places).length;
        if (callCount > 0 && callErrors.length === callCount) {
            log(`⚠️ 이안류 공개 API ${callCount}개 지점 호출이 모두 실패`);
            collectFailAlert.report('ripCurrent', { ok: false, error: callErrors[0] });
        } else if (callErrors.length === 0) {
            collectFailAlert.report('ripCurrent', { ok: true });
        } else {
            log(`⚠️ 이안류 공개 API ${callErrors.length}/${callCount}개 지점 호출 실패 — 수집 실패 알림 상태는 그대로 둔다`);
        }
        saveData('ripcurrent_index.json', result);
        lastRunStatus.ripcurrent = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${dataCount}/${totalPlaces}개 관측`
        };
        log(`✅ 이안류 지수 수집 완료 (${dataCount}/${totalPlaces}개 해수욕장, KHOA+기상청 통합)`);

    } catch (e) {
        lastRunStatus.ripcurrent = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 이안류 지수 수집 실패: ${e.message}`);
    }
}

/**
 * 특정 해수욕장의 '가장 최근 관측' 1건을 반환합니다 (자료 없으면 null).
 * 호출 자체가 실패하면(HTTP 오류·연결·시간초과·JSON 해석 실패·03/10 밖의 결과코드) throw 한다 —
 * 「자료 없음」과 「받아오지 못함」을 호출자가 가르게(2026-10-15, 수집 실패 관리자 푸시).
 *
 * [설명]
 * 이안류 API는 reqDate(기본 오늘)의 5분 간격 시계열을 반환합니다.
 * obsrvnDt(관측일시) 기준 가장 최근 레코드를 현재 상태로 사용합니다.
 *
 * [연계] collectRipCurrentIndex()에서 호출
 */
async function _fetchRipLatest(beachCode) {
    const encodedKey = encodeURIComponent(FISHING_API_KEY);
    try {
        const params = new URLSearchParams({
            numOfRows: '300',
            pageNo: '1',
            type: 'json',
            beachCode: beachCode
        });
        const url = `${RIP_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
        const response = await fetchWithTimeout(url, {}, 30000);
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        // 데이터 없음(03)·파라미터 오류(10)는 정상적인 '미관측'으로 처리. 그 밖의 결과코드는 받아오지 못한 것(호출 실패)이다.
        //   머리(header)가 최상위가 아니라 response 안에 오는 꼴도 받는다(같은 1192136 계열 routes/ocean2.js·tide_collector 와 같게)
        //   — 꼴 차이로 「결과코드 없음」 실패 알림이 잘못 나가지 않게(2026-10-15).
        const header = data?.header || data?.response?.header;
        // 숫자로 오는 결과코드(3·10·0)도 문자열 '03'·'10'·'00' 과 같게(검토 7 — 비수기 03 을 실패로 세지 않게).
        const rcRaw = String(header?.resultCode ?? '').trim();
        const rc = /^\d$/.test(rcRaw) ? '0' + rcRaw : rcRaw;
        if (rc !== '00') {
            if (rc === '03' || rc === '10') return null;
            throw new Error('API 결과코드=' + (rc || '없음'));
        }

        const items = (data?.body || data?.response?.body)?.items?.item;
        if (!items) return null;
        const arr = Array.isArray(items) ? items : [items];
        if (arr.length === 0) return null;

        // obsrvnDt 기준 최신 1건 선택 (레벨이 있는 레코드 우선)
        arr.sort((a, b) => String(a.obsrvnDt || '').localeCompare(String(b.obsrvnDt || '')));
        for (let i = arr.length - 1; i >= 0; i--) {
            if (arr[i].lastScrCn) return arr[i];
        }
        return arr[arr.length - 1];
    } catch (e) {
        log(`⚠️ 이안류 API 호출 실패 (${beachCode}): ${e.message}`);
        throw e;   // 호출자(collectRipCurrentIndex)가 「자료 없음」과 「호출 실패」를 가른다
    }
}

// KHOA 내부 이안류 데이터 엔드포인트 (공개 API에 없는 망상 보강용)
//   - 전 해수욕장의 '현재 관측'을 한 번에 반환. 우리는 망상 1건만 사용.
//   - 비공식 엔드포인트라 언제든 바뀔 수 있어 try/catch 로 안전 처리.
const KHOA_RC_DATA_URL = 'https://www.khoa.go.kr/oceandata/oceaninfo/ripcurrent/RCData.do';

/**
 * KHOA 내부 RCData.do 에서 망상해수욕장의 현재 이안류 관측을 가져옵니다.
 * @returns {Object|null} 망상 place 객체 (없으면 null)
 *
 * [응답 필드(KHOA)] siteId, sfPointName, obsTime, quotient(지수값),
 *   waveHeight(파고), wavePeriod(파주기), warnStep(단계코드), warnMsg(관심/주의/경계/위험/점검)
 * [주의] 망상 siteId 에 BOM(﻿)이 박혀 있음 → 비교 시 제거.
 *        warnMsg 가 '점검' 등 4단계 외 값이면 정보없음(검정)으로 처리.
 */
async function _fetchKhoaMangsang() {
    const VALID = ['관심', '주의', '경계', '위험'];
    const response = await fetchWithTimeout(KHOA_RC_DATA_URL, {
        headers: { 'Referer': 'https://www.khoa.go.kr/oceandata/oceaninfo/map.do' }
    }, 30000);
    if (!response.ok) return null;

    // 응답 선두에 BOM 이 올 수 있어 text 로 받아 제거 후 파싱
    const text = await response.text();
    const data = JSON.parse(text.replace(/^﻿/, ''));
    const list = data && data.selectRCDataList;
    if (!Array.isArray(list)) return null;

    const row = list.find(r =>
        String(r.siteId || '').replace(/﻿/g, '').trim() === 'MANGSANG' ||
        String(r.sfPointName || '').includes('망상'));
    if (!row) return null;

    const beach = RIP_BEACHES.find(b => b.code === 'MANGSANG');
    const level = VALID.includes(row.warnMsg) ? row.warnMsg : null;
    return {
        code: 'MANGSANG',
        lat: beach ? beach.lat : (parseFloat(row.sfLat) || 0),
        lot: beach ? beach.lot : (parseFloat(row.sfLon) || 0),
        hasData: !!level,
        level: level,
        score: (row.quotient != null) ? row.quotient : null,
        obsrvnDt: String(row.obsTime || '').replace(/\//g, '-'), // '2026/06/07 23:20' → '2026-06-07 23:20'
        wvhgt: (row.waveHeight != null) ? String(row.waveHeight) : '',
        wvpd: (row.wavePeriod != null) ? String(row.wavePeriod) : '',
        wtem: '', artmp: '', wndrct: '', wspd: '',
        source: 'KHOA'  // 데이터 출처 표시 (KHOA 내부)
    };
}

// ── 기상청(KMA) 이안류 — KHOA와 겹치지 않는 지점만 보강 ─────────────────────────
//   기상청 해양기상정보(marine.kma.go.kr)는 단기예보/해구별 예측 기반 이안류 등급을 제공.
//   공개 API(인증 불필요): /mmis_marine_api/v1/kma/mdl/ripcrnt-1h/{list | {stnId}/list}
//   - list: 전 지점 현재 등급(dngr_grde_lvl)
//   - {stnId}/list: data.mdl(등급 시계열) + data.marine_zone(유의파고 wh/유의파주기 wp)
const KMA_RIP_BASE = 'https://marine.kma.go.kr/mmis_marine_api/v1/kma/mdl/ripcrnt-1h';
const KMA_LEVEL_MAP = { 1: '관심', 2: '주의', 3: '경계', 4: '위험' };

// KHOA 10개와 겹치지 않는 기상청 전용 이안류 지점 (겹치는 곳은 KHOA로 표출)
const KMA_RIP_BEACHES = [
    { stnId: 7, name: '강문해수욕장',       lat: 37.795486, lot: 128.917920 },
    { stnId: 8, name: '안목해수욕장',       lat: 37.772873, lot: 128.947624 },
    { stnId: 2, name: '신지명사십리해수욕장', lat: 34.326905, lot: 126.808856 }
];

/** "2026.06.08 00:00" → 비교용 timestamp (없으면 null) */
function _parseFctTm(s) {
    const m = String(s || '').match(/(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}

/** fct_tm 이 현재(KST)에 가장 가까운 항목 반환 (없으면 첫 항목) */
function _nearestByFctTm(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const d = getCorrectedDate();
    const kst = new Date(d.getTime() + (d.getTimezoneOffset() * 60000) + 9 * 3600000);
    const nowLocal = new Date(kst.getFullYear(), kst.getMonth(), kst.getDate(), kst.getHours(), kst.getMinutes()).getTime();
    let best = arr[0], bestDiff = Infinity;
    for (const e of arr) {
        const t = _parseFctTm(e.fct_tm);
        if (t == null) continue;
        const diff = Math.abs(t - nowLocal);
        if (diff < bestDiff) { bestDiff = diff; best = e; }
    }
    return best;
}

/**
 * 기상청 전용 이안류 지점(강문/안목/신지명사십리)의 현재 등급 + 유의파고/파주기를 수집.
 * @returns {Object} { 지점명: place객체, ... } (실패 지점은 정보없음(검정)으로 포함)
 */
async function _fetchKmaRipBeaches() {
    const out = {};

    // 1) 전 지점 현재 등급 목록 (1회 호출)
    const listMap = {};
    try {
        const r = await fetchWithTimeout(`${KMA_RIP_BASE}/list`, {}, 30000);
        if (r.ok) {
            const d = await r.json();
            (d && d.data || []).forEach(s => { listMap[String(s.stn_id)] = s; });
        }
    } catch (e) {
        log(`⚠️ 기상청 이안류 목록 호출 실패: ${e.message}`);
    }

    // 2) 지점별 유의파고/파주기 (상세 호출)
    for (const b of KMA_RIP_BEACHES) {
        const s = listMap[String(b.stnId)];
        let lvl = (s && s.dngr_grde_lvl != null) ? Number(s.dngr_grde_lvl) : null;
        let wh = '', wp = '', fctTm = (s && s.fct_tm) || '';

        try {
            const r2 = await fetchWithTimeout(`${KMA_RIP_BASE}/${b.stnId}/list`, {}, 30000);
            if (r2.ok) {
                const d2 = await r2.json();
                const data = (d2 && d2.data) || {};
                const mz = _nearestByFctTm(data.marine_zone || []);
                if (mz) {
                    if (mz.wh != null) wh = String(mz.wh);
                    if (mz.wp != null) wp = String(mz.wp);
                    if (mz.fct_tm) fctTm = mz.fct_tm;
                }
                if (lvl == null) {
                    const md = _nearestByFctTm(data.mdl || []);
                    if (md && md.dngr_grde_lvl != null) lvl = Number(md.dngr_grde_lvl);
                }
            }
        } catch (e) {
            log(`⚠️ 기상청 이안류 상세 실패(${b.name}): ${e.message}`);
        }

        const level = (lvl && KMA_LEVEL_MAP[lvl]) ? KMA_LEVEL_MAP[lvl] : null;
        out[b.name] = {
            code: 'KMA_' + b.stnId,
            lat: (s && parseFloat(s.lat)) || b.lat,
            lot: (s && parseFloat(s.lon)) || b.lot,
            hasData: !!level,
            level: level,
            score: null,
            obsrvnDt: String(fctTm || '').replace(/\./g, '-'), // "2026.06.08 00:00" → "2026-06-08 00:00"
            wvhgt: wh,
            wvpd: wp,
            wtem: '', artmp: '', wndrct: '', wspd: '',
            source: 'KMA'  // 데이터 출처 표시 (기상청)
        };
    }
    return out;
}

// ============================================================================
// 서핑지수 수집
// ============================================================================

/**
 * 서핑 API 기본 URL 및 API 키
 * - 낚시지수와 동일한 국립해양조사원 인증키 사용
 * - 서핑지수 API: fcstSurfingv2 (낚시: fcstFishingv2)
 */
const SURFING_API_BASE = 'https://apis.data.go.kr/1192136/fcstSurfingv2/GetFcstSurfingApiServicev2';

/**
 * 16개 서핑 해수욕장별 해구번호 및 특보구역 매핑 (백엔드 저장용)
 *
 * - zone: zone_forecasts.json의 해구 키 (풍향/풍속/파고 조회에 사용)
 * - alert: weather_alerts.json의 말단 구역명 (해상특보 조회에 사용)
 *
 * [해구번호 결정 근거]
 * 해수욕장 GPS 좌표 → 해구도 격자 매핑
 * 5xxx 연안 격자(파고=0)는 인접 근해 해구 번호로 대체
 * 사용자 직접 지정: 월포(816), 진하(923), 다대포(927), 남열(977), 만리포(1644), 월정리(223)
 */
const SURFING_BEACH_META = {
    '송지호해수욕장':     { zone: '55',   alert: '강원북부앞바다' },
    '죽도해수욕장':       { zone: '62',   alert: '강원북부앞바다' },
    '경포해수욕장':       { zone: '63',   alert: '강원북부앞바다' },
    '금진해수욕장':       { zone: '63',   alert: '강원중부앞바다' },
    '망상해수욕장':       { zone: '63',   alert: '강원남부앞바다' },
    '월포해수욕장':       { zone: '816',  alert: '경북남부앞바다' },
    '진하해수욕장':       { zone: '923',  alert: '울산앞바다' },
    '송정해수욕장':       { zone: '92',   alert: '부산앞바다' },
    '다대포해수욕장':     { zone: '927',  alert: '부산앞바다' },
    '송정솔바람해수욕장': { zone: '98',   alert: '경남서부남해앞바다' },
    '남열해수욕장':       { zone: '977',  alert: '전남동부남해앞바다' },
    '명사십리해수욕장':   { zone: '213',  alert: '전남서부남해앞바다' },
    '만리포해수욕장':     { zone: '1644', alert: '충남북부앞바다' },
    '곽지해수욕장':       { zone: '232',  alert: '제주도북부앞바다' },
    '월정리해수욕장':     { zone: '223',  alert: '제주도동부앞바다' },
    '중문색달해수욕장':   { zone: '232',  alert: '제주도남부앞바다' }
};

/**
 * 서핑지수를 수집하여 surfing_index.json에 저장합니다.
 *
 * [동작 흐름]
 * 1. 서핑 API를 페이지네이션으로 전체 호출 (최대 480건, 2페이지)
 * 2. 해수욕장명 기준으로 그룹핑
 *    - 날짜(predcYmd) → 시간대(predcNoonSeCd: 오전/오후/일) → 등급(grdCn)
 * 3. SURFING_BEACH_META에서 해구번호와 특보구역 매핑
 * 4. data/surfing_index.json으로 저장
 *
 * [저장 구조]
 * {
 *   updatedAt: "2026.04.02 09:00",
 *   beaches: {
 *     "경포해수욕장": {
 *       lat, lot, zone: "63", alert: "강원북부앞바다",
 *       forecasts: {
 *         "20260402": {
 *           "오전": { avgWvhgt, avgWvpd, avgWspd, avgWtem, grades: { 초급:"매우좋음", 중급:"보통", 상급:"나쁨" } },
 *           "오후": { ... }
 *         },
 *         "20260405": { "일": { ... } }   // D+3 이후 종일
 *       }
 *     }
 *   }
 * }
 *
 * [호출 시점]
 * - 서버 시작 시 init() → Promise.all 병렬 실행
 * - 매일 09:10(주) + 09:40(안전망) (낚시지수와 동일한 API 발표 주기: 09:00 KST 1회)
 *
 * [연계]
 * - cache_manager.js → surfingIndex 키로 메모리 캐시
 * - routes/fishing.js → GET /api/surfing-index 엔드포인트
 * - js/surfing1.js (프론트엔드) → _loadSurfingData()에서 fetch
 */
async function collectSurfingIndex() {
    try {
        log('🏄 서핑지수 수집 시작...');
        collectProgress.emit('progress', { type: 'fishing', step: '서핑지수', current: 7, total: 15, detail: 'API 호출 중' });

        // 페이지네이션으로 전체 데이터 수집
        const allItems = await _fetchSurfingData();
        if (allItems.length === 0) {
            log('⚠️ 서핑지수 수집: 수신 데이터 없음');
            lastRunStatus.surfing = { lastRun: getNowStr(), status: '실패', message: '수신 데이터 없음' };
            return;
        }
        collectProgress.emit('progress', { type: 'fishing', step: '서핑지수', current: 8, total: 15, detail: '데이터 가공 중' });

        // 해수욕장명 기준으로 데이터 그룹핑
        // API는 1개 해수욕장 × 1개 날짜 × 1개 시간대 × 1개 등급 = 1행으로 반환
        // 즉, 경포해수욕장 오전 초급/중급/상급 = 3행
        const beaches = {};

        allItems.forEach(item => {
            const name = item.surfPlcNm;  // 해수욕장명 (예: '경포해수욕장')
            if (!name) return;

            // 해수욕장 기본 정보 초기화 (최초 등장 시)
            if (!beaches[name]) {
                const meta = SURFING_BEACH_META[name] || {};
                beaches[name] = {
                    lat: item.lat,
                    lot: item.lot,
                    zone: meta.zone || '',
                    alert: meta.alert || '',
                    forecasts: {}
                };
            }

            // 날짜 키: "20260402" 형식
            const dateStr = item.predcYmd ? item.predcYmd.replace(/-/g, '') : null;
            if (!dateStr) return;

            if (!beaches[name].forecasts[dateStr]) {
                beaches[name].forecasts[dateStr] = {};
            }

            // 시간대 키: '오전', '오후', 또는 '일'(종일)
            // API 응답의 predcNoonSeCd: '오전', '오후', '일'
            const slot = item.predcNoonSeCd || '일';

            if (!beaches[name].forecasts[dateStr][slot]) {
                // 시간대별 기상 평균값 저장 (초급/중급/상급 공통값)
                beaches[name].forecasts[dateStr][slot] = {
                    avgWvhgt: item.avgWvhgt || '',  // 평균 파고 (m)
                    avgWvpd:  item.avgWvpd  || '',  // 평균 파주기 (sec)
                    avgWspd:  item.avgWspd  || '',  // 평균 풍속 (m/s)
                    avgWtem:  item.avgWtem  || '',  // 평균 수온 (°C)
                    grades: {}
                };
            }

            // 등급별 서핑지수 저장 (grdCn: '초급'/'중급'/'상급')
            const grade = item.grdCn;  // '초급', '중급', '상급'
            if (grade) {
                beaches[name].forecasts[dateStr][slot].grades[grade] = item.totalIndex || '';
            }
        });

        // JSON 파일로 저장 (data/surfing_index.json)
        const result = {
            updatedAt: getNowStr(),
            beaches
        };
        saveData('surfing_index.json', result);
        collectProgress.emit('progress', { type: 'fishing', step: '서핑지수', current: 9, total: 15, detail: '저장 중' });

        lastRunStatus.surfing = {
            lastRun: getNowStr(),
            status: '성공',
            message: `${Object.keys(beaches).length}개 해수욕장 저장 완료`
        };
        log(`✅ 서핑지수 수집 완료 (${Object.keys(beaches).length}개 해수욕장)`);

    } catch (e) {
        lastRunStatus.surfing = { lastRun: getNowStr(), status: '실패', message: e.message };
        log(`⚠️ 서핑지수 수집 실패: ${e.message}`);
    }
}

/**
 * 서핑지수 API를 페이지네이션으로 전체 호출합니다.
 *
 * [페이지네이션 이유]
 * API 1회 최대 응답: numOfRows=300건
 * 실제 데이터: 16해수욕장 × 3등급 × 7일 × 평균 1.5시간대 ≈ 480건
 * → 2페이지 필요 (300 + 180)
 *
 * [연계] collectSurfingIndex()에서 호출
 *
 * @returns {Array} 전체 API 응답 items 배열
 */
async function _fetchSurfingData() {
    const allItems = [];
    const encodedKey = encodeURIComponent(FISHING_API_KEY); // 낚시지수와 동일한 API 키
    let pageNo = 1;
    const numOfRows = 300;

    try {
        while (true) {
            const params = new URLSearchParams({
                numOfRows: String(numOfRows),
                pageNo: String(pageNo),
                type: 'json'
            });
            const url = `${SURFING_API_BASE}?serviceKey=${encodedKey}&${params.toString()}`;
            const response = await fetchWithTimeout(url, {}, 30000);

            if (!response.ok) {
                log(`⚠️ 서핑지수 API 응답 오류 (p${pageNo}): HTTP ${response.status}`);
                break;
            }

            const data = await response.json();

            if (data?.header?.resultCode !== '00') {
                log(`⚠️ 서핑지수 API 오류: ${data?.header?.resultMsg}`);
                break;
            }

            const items = data?.body?.items?.item;
            if (!items) break;

            const arr = Array.isArray(items) ? items : [items];
            allItems.push(...arr);

            const totalCount = data?.body?.totalCount || 0;
            log(`🏄 서핑지수 p${pageNo}: ${arr.length}건 수신 (누적 ${allItems.length}/${totalCount})`);

            // 더 이상 가져올 데이터가 없으면 종료
            if (arr.length < numOfRows) break;
            pageNo++;
            if (pageNo > 10) break; // 안전장치 (무한루프 방지)
        }

        return allItems;
    } catch (e) {
        log(`⚠️ 서핑지수 API 호출 실패: ${e.message}`);
        return allItems;
    }
}

// [Note] 기존 특보 수집(collectWarnings) 및 해구별 예보(collectZoneForecasts) 로직은 제거됨.
// 특보는 weather_alerts_crawler.js가 전담.

// ============================================================================
// [관리자 반복 푸시] 미확인 항목이 있으면 1시간마다 관리자에게 푸시 재발송
// 해경 관리자가 바다에 있어 네트워크가 간헐적인 경우를 대비
// ============================================================================
const REVIEW_NEEDED_FILE = path.join(CONFIG.DATA_DIR, 'review_needed.json');
const COLLECT_FAILURES_FILE = path.join(CONFIG.DATA_DIR, 'collect_failures.json');

/**
 * 운영자에게 처리 대기 누적 알림 발송 — 신고/검토 대기가 일정 임계 이상이면 푸시.
 * 1시간 간격 호출. 동일 운영자에게 스팸하지 않도록 마지막 알림 시각 추적.
 */
async function checkAndSendAdminReminder() {
    try {
        let pendingReviews = 0;
        let pendingFailures = 0;

        // 1) 미확인 검토 필요 통보문 수 확인
        if (fs.existsSync(REVIEW_NEEDED_FILE)) {
            try {
                const reviews = JSON.parse(fs.readFileSync(REVIEW_NEEDED_FILE, 'utf8'));
                pendingReviews = reviews.filter(r => !r.acknowledged).length;
            } catch (_) { /* 파손된 파일 무시 */ }
        }

        // 2) 미처리 수집 실패 수 확인
        if (fs.existsSync(COLLECT_FAILURES_FILE)) {
            try {
                const failures = JSON.parse(fs.readFileSync(COLLECT_FAILURES_FILE, 'utf8'));
                pendingFailures = failures.length;
            } catch (_) { /* 파손된 파일 무시 */ }
        }

        // 미확인 항목 없으면 종료
        if (pendingReviews === 0 && pendingFailures === 0) return;

        // 관리자 푸시 발송 (서비스 모듈 사용)
        const { sendAdminPush } = require('./services/admin_push');

        // 알림 메시지 구성
        const parts = [];
        if (pendingReviews > 0) parts.push(`검토 필요 ${pendingReviews}건`);
        if (pendingFailures > 0) parts.push(`수집 실패 ${pendingFailures}건`);
        const summary = parts.join(', ');

        await sendAdminPush(
            '📋 미확인 항목 알림',
            `${summary} - 관리자 확인이 필요합니다`,
            { adminScreen: 'alert.error-list' }
        );

        log(`📋 관리자 반복 푸시 발송: ${summary}`);
    } catch (err) {
        log(`⚠️ 관리자 반복 푸시 체크 오류: ${err.message}`);
    }
}

/**
 * 스케줄러 초기화 — 서버 부팅 시 1회 호출.
 *
 * [절차]
 *   1) syncTime() — NTP 기반 시계 보정
 *   2) 각 collect* 함수를 setInterval 로 등록 (주기는 함수별 상이)
 *   3) DuckDNS / 관리자 알림 / 작업 모드 감시 등 부수 작업 시작
 */
async function init() {
    // [중요] 외부 서버와 시각 동기화
    await syncTime();

    log('🚀 스케줄러 가동 (Lite Version: Buoys & Forecasts Only)');
    log('📡 부이/예보 데이터 수집 시작...');

    updateDuckDNS();

    const startTime = Date.now();

    try {
        await Promise.all([
            collectBuoys().then(() => log('✅ 부이 데이터 수집 완료')),
            // [DEPRECATED 2026-04-25] kma_buoy.php — marine.kma.go.kr endpoint 로 대체.
            //   재활성화 시 아래 라인의 주석 해제 + collectKmaBuoys() 본문 early-return 제거.
            // collectKmaBuoys().then(() => log('✅ 부이 상세(파고) 데이터 수집 완료')),
            // [신규 2026-04-25] marine.kma.go.kr JSON endpoint 4종 — B/C/L 풍부 데이터 + 시정계 캐시
            collectMarineBuoys().then(() => log('✅ marine 기상부이(B) 수집 완료')),
            collectMarineWhBuoys().then(() => log('✅ marine 파고부이(C) 수집 완료')),
            collectMarineLhBuoys().then(() => log('✅ marine 등표(L) 수집 완료')),
            collectMarineVs().then(() => log('✅ marine 시정계 수집 완료')),
            collectGeneralForecasts().then(() => log('✅ 일반예보 데이터 수집 완료')),
            collectZoneForecasts().then(() => log('✅ 해구별 예보 데이터 수집 완료')),
            collectMidTermSeaForecasts(),
            marineForecastProcessor.collectMarineForecasts().then(() => log('✅ 해상 기상 전망 수집 완료')),
            regionalForecastCollector.collectRegionalForecasts().then(() => log('✅ 지방기상청 단기예보 수집 완료')),
            // [주의] regionalBulletinCollector 는 Promise.all 안에 두지 않는다.
            //   PDF 수집기와 같은 regional_forecast.json 을 partial-merge 로 갱신하기 때문에
            //   둘이 동시에 출발하면 부팅 시 race(빈 메모리 스냅샷이 상대방 write 를 덮어씀)가
            //   발생할 수 있음. PDF 가 끝난 뒤 직렬로 실행하도록 Promise.all 외부로 분리.
            collectFishingIndex().then(() => log('✅ 바다낚시 지수 수집 완료')),
            collectSeaSplitIndex().then(() => log('✅ 바다갈라짐 체험지수 수집 완료')),
            collectSurfingIndex().then(() => log('✅ 서핑지수 수집 완료')),
            collectMudflatIndex().then(() => log('✅ 갯벌체험 지수 수집 완료')),
            collectScubaIndex().then(() => log('✅ 스킨스쿠버 지수 수집 완료')),
            collectRipCurrentIndex().then(() => log('✅ 이안류 지수 수집 완료')),
            collectSwimmingIndex().then(() => log('✅ 해수욕 지수 수집 완료'))
        ]);
    } catch (e) {
        log(`⚠️ 일부 수집 중 오류: ${e.message}`);
    }

    // [부팅 직렬화] PDF 수집(Promise.all 안)이 모두 완료된 뒤에 통보문 수집을 실행.
    //   같은 regional_forecast.json 을 partial-merge 로 공유하므로 동시 실행 시
    //   첫 read 가 빈 스냅샷을 들고 가 상대 write 를 덮어쓰는 race 가 발생.
    //   순서를 보장해 부팅 직후 단기 전망 데이터 소실을 방지.
    try {
        await regionalBulletinCollector.collectAllRegionalBulletins();
        log('✅ 지방청 단기 전망(통보문) 수집 완료');
        // 지방청 날씨해설 원문(PDF)을 받아 쪽 그림으로 — 카드 머리줄 📋 가 연다(2026-11-19). 기다리지 않는다(받기·변환이 부팅을 늦추지 않게).
        regionalBulletinCollector.syncDocs().catch(err => log(`⚠️ 지방청 날씨해설 원문 받기 오류: ${err.message}`));
    } catch (err) {
        log(`⚠️ 지방청 단기 전망 수집 오류: ${err.message}`);
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    log(`🎉 초기 데이터 수집 완료! (소요시간: ${elapsed}초)`);

    setInterval(updateDuckDNS, 30 * 60 * 1000);

    // [KHOA 정기 수집 부팅 시 1회 — 2026-05]
    //   디스크 백업 hydrate 는 server.js 가 처리. 여기서는 백그라운드로 73 슬롯
    //   재적재를 트리거 (디스크 백업이 stale 할 수 있고, 새 시각 슬롯도 채워야 함).
    //   fire-and-forget — 다른 수집 사이클을 막지 않는다. 30분 주기 갱신은
    //   아래 1분 마스터 setInterval 의 min === 0/30 분기에서 호출.
    khoaStreamCache.refreshCycle({ log }).catch(err =>
        log(`⚠️ [KHOA] 초기 정기 수집 오류: ${err.message}`)
    );

    const weatherAlertsCrawler = require('./weather_alerts_crawler'); // 크롤러 모듈 추가

    // [신규] 태풍 통보문/예보 수집기 (방재기상플랫폼 태풍정보)
    //   - 현재 태풍의 통보문 목록 + 각 통보문 예보 표를 data/typhoon.json 으로 저장.
    //   - /api/typhoon 응답 → js/ocean_typhoon.js 가 지도 오버레이/애니메이션에 사용.
    //   - 자격증명(KMA_DMDW_USER_ID/PWD) 미설정 시 enabled=false 로 silent disable.
    const typhoonCrawler = require('./typhoon_crawler');
    // [신규] 태풍 발생/소멸 푸시 알림기 (수집기와 분리). 부팅 시엔 baseline 만 설정(발송 X).
    const typhoonNotifier = require('./services/typhoon_notifier');
    // [신규] 위치기반 태풍 반경 알림 디스패치(Phase 2a). 부팅 시엔 baseline 만(발송 X) — dispatchTyphoonOnLatest 내부 처리.
    const typhoonRadiusDispatch = require('./services/typhoon_radius_dispatch');
    if (typhoonCrawler.enabled) {
        typhoonCrawler.run()
            .then(() => { if (typhoonNotifier.enabled) return typhoonNotifier.detectAndNotify({ log }); })
            .catch(err => log(`⚠️ [typhoon] 초기 수집/알림 오류: ${err.message}`));
    }

    // [신규] dmdw 방재기상플랫폼 자식 해역 크롤러
    //  - 부모 해역(앞바다) 단위 weatherAlertsCrawler 와 별도로 자식 해역
    //    (연안바다/평수구역) 단위 발효·발표·해제·격상·격하·종류전환을 추적.
    //  - data/dmdw_alerts.json 에 별도 저장. /api/weather-alerts 응답 시점에
    //    routes/weather.js 가 weather_alerts.json 과 머지하여 응답.
    //  - 자격증명(KMA_DMDW_USER_ID/PWD) 미설정 시 enabled=false 로 silent disable.
    const dmdwWarnCrawler = require('./dmdw_warn_crawler');

    // [S9-B] 서버 시작 직후 1회 백필 — 직전 24시간 자식 해역 데이터 재구성.
    //   - 백그라운드 fire-and-forget: 1분 사이클 등록을 막지 않음.
    //   - 진행 동안 dmdw_alerts.json 의 backfillReady=false 유지 → routes/weather.js 의
    //     머지 게이트가 자식 머지를 보류 (부모 데이터만 응답).
    //   - 백필 완료 후 backfillReady=true → 다음 폴링부터 자식 데이터 자연 합류.
    //   - 이미 backfillReady=true 인 상태로 디스크에 있으면 함수 내부에서 즉시 skip.
    //
    // [Followup Critical-3] marine.kma 단일 출처 전환 (v7) — legacy 백필 비활성화.
    //   rollback 시 주석 해제.
    // if (dmdwWarnCrawler.enabled && typeof dmdwWarnCrawler.runBackfill === 'function') {
    //     dmdwWarnCrawler.runBackfill().catch(err =>
    //         log(`⚠️ [dmdw] 백필 오류: ${err.message}`)
    //     );
    // }

    // ... (중략) ...

    // 1분 주기 작업 (실제로는 부이/예보 주기 체크 — 특보는 runWarningCycle)
    setInterval(async () => {
        await syncTime();
        const now = getCorrectedDate();
        // KST 기준으로 시/분 계산 (서버가 UTC여도 정상 동작하도록)
        const kstMs = now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000);
        const kstDate = new Date(kstMs);
        const hm = `${String(kstDate.getHours()).padStart(2, '0')}:${String(kstDate.getMinutes()).padStart(2, '0')}`;
        const min = kstDate.getMinutes();

        // [관리자 「조석」 탭] 다음 해 조석 1년치 — 1분마다 「지금 할 수 있는 단계」를 띄운다(TideBED 는 02:40~06:30, 한도 재시도 00:05·06:05·12:05·18:05 —
        //   services/tide_year_job.js). 시작하지 않았으면 아무것도 안 한다. 실패해도 아래 다른 일은 계속.
        try { require('./services/tide_year_job').get().tick(); } catch (e) { log(`⚠️ 조석 1년치 수집 틱 오류: ${e.message}`); }

        // 부이(sea_obs.php): 매시 5분, 35분 — J타입(기상1호 22003) baseline 유지용으로 그대로 운영
        if (min % 30 === 5) {
            collectBuoys();
            // [DEPRECATED 2026-04-25] collectKmaBuoys 는 marine.kma.go.kr endpoint 로 대체. 재활성화 시 주석 해제.
            // collectKmaBuoys();
        }

        // [신규 2026-04-25] marine.kma.go.kr JSON endpoint 4종 — 매시 +3분, +13분 KST
        //   - KMA 부이 데이터 발표(정시 갱신) 후 약 3분 여유를 두고 fetch → 가장 fresh 한 데이터
        //   - +3분 시점에 KMA 가 아직 새 obs 를 발표 안 한 케이스를 대비해 +13분에 1회 더 시도
        //     (관측 시각이 stale 한 채로 다음 시까지 1시간 stale 노출되던 문제 완화)
        //   - 4 endpoint 동시 호출 (각각 ~5~25KB JSON, 8초 타임아웃)
        // [2026-12-29] 기상부이·파고부이는 10분마다(3·13·23·33·43·53분) — 부이가 10분 또는 30분마다 재는데 13분 뒤로는
        //   다음 시까지 새 값이 안 들어와, 지도 부이 아래 파고가 최대 50분 늦었다. 사용자 「10분에 한 번씩 해도 문제는 없을 것 같고」
        if (min % 10 === 3) {
            collectMarineBuoys(min > 13);
            collectMarineWhBuoys(min > 13);
        }
        if (min === 3 || min === 13) {
            collectMarineLhBuoys();
            collectMarineVs();
        }

        // 기상예보: 하루 3회 (05:15, 11:15, 17:15) — 해상 단기 통보문 공식 발표 05·11·17시(data.go.kr 15058629),
        //   11시분을 17:15까지 못 받던 것 보완(사용자 2026-10-15 「해상단기통보문은 11시 15분 한번 더 넣고」)
        if (['05:15', '11:15', '17:15'].includes(hm)) collectGeneralForecasts();

        // 해구별 기상전망: 30분마다(매시 00·30분 KST — 종전 09:30·21:30 포함).
        //   기상청 API허브 답변(2026-10-16) 「생성하는데 6시간 이상이 소요될 수 있습니다」 — 새 판이 늦게 올라와도 30분 안에 받는다.
        //   사용자 2026-10-16: 「그냥 아무런 변화 없이 30분에 한번 점검하도록」(수집 방식은 그대로, 횟수만).
        if (min === 0 || min === 30) collectZoneForecasts();

        // 중기해상예보: 하루 2회 (06:15, 18:15)
        if (['06:15', '18:15'].includes(hm)) collectMidTermSeaForecasts();

        // ── 해양생활기상지수 (바다낚시·서핑·바다갈라짐·갯벌체험) ──────────────────
        // [발표 주기] 국립해양조사원 생활해양예보지수는 매일 오전 09:00 KST 1회 갱신.
        //   (해양수산부 보도자료 2022.10: 제공시각 11:00 → 09:00 으로 변경, '매일' 1회)
        //   → 발표 직후 09:10 에 1차 수집하고, 09:10 호출 실패/지연을 대비해 09:40 에
        //      안전망으로 한 번 더 수집한다. (하루 2회 호출이면 충분 + 단발 실패 자동 복구)
        //   부팅 시 1회 수집은 init() 의 Promise.all 에서 이미 수행됨.
        if (['09:10', '09:40'].includes(hm)) {
            collectFishingIndex();
            collectSurfingIndex();
            collectSeaSplitIndex();
            collectMudflatIndex();
            collectScubaIndex();
            collectSwimmingIndex();
        }

        // 이안류 지수: 실시간 관측(5분 간격 갱신)이므로 30분마다 수집 (매시 05분, 35분)
        //   여름철(6~9월) 외에는 전 지점 NODATA 라 가벼운 빈 수집으로 끝남.
        if (min === 5 || min === 35) collectRipCurrentIndex();

        // 지방기상청 단기예보: 발표 주기(05, 11, 17시) +10분에 수집
        if (['05:10', '11:10', '17:10'].includes(hm)) {
            regionalForecastCollector.collectRegionalForecasts()
                .then(() => log('✅ 지방기상청 단기예보 수집 완료'))
                .catch(err => log(`⚠️ 지방기상청 단기예보 수집 오류: ${err.message}`));
        }

        // 지방기상청 단기예보: 미수집 지방청 재시도 (30분 간격)
        //   regional_forecast.json 을 통보문 수집기와 공유하지만, 양측 모두 "느린 작업 후
        //   파일을 신선하게 다시 읽어 자기 필드만 동기 덮어쓰기"하는 atomic write 라
        //   read-modify-write race 가 없다(retryMissingOffices 도 동일 패턴으로 통일됨).
        //   04시/16시는 직전 PDF 발표(05/17시)가 아직 없어 의미 있는 재시도가 아니므로 생략.
        if (min % 30 === 10 && !['05:10', '11:10', '17:10'].includes(hm)
            && kstDate.getHours() !== 4 && kstDate.getHours() !== 16) {
            regionalForecastCollector.retryMissingOffices()
                .catch(err => log(`⚠️ 지방기상청 재수집 오류: ${err.message}`));
        }

        // [지방청 단기 전망 통보문] list.do?stn={지방청} 에서 [해설] 단기 전망 수집
        //   발표시각: KST 04:40~04:50 / 16:40 (지방청별 다름, 실측 2026-06) — 하루 2회
        //     ※ 과거 04:30 / 16:20~16:30 에서 10~20분 뒤로 이동했고 웹 게시는 더 늦을 수
        //       있어, 발표 시각대 한 시간만(…56까지)으론 늦게 뜨는 발표분을 놓쳐 영구 유실됨.
        //   수집 윈도우: 04:01~05:56, 16:01~17:56 KST 안에서 5분 간격으로 시도
        //                (분이 1, 6, 11, ... 56 일 때 — min % 5 === 1)
        //                → 늦게 게시되는 오전/오후 발표분을 다음 시간대(05/17시)까지 따라가 잡는다.
        //   동일 reportId 캐시 hit + 발표 사이클 일치 시 모듈 내부에서 즉시 스킵하므로 같은
        //   윈도우에서 여러 번 호출되어도 실제 fetch/AI 는 신규 발표분에 대해서만 1회 발생.
        //   PDF 수집기(05/11/17 +10분)와 시간대가 겹치지만, 세 수집기 모두 "느린 작업 후
        //   파일을 신선하게 다시 읽어 자기 필드만 동기(await 없이) 덮어쓰기"하는 atomic write
        //   라 regional_forecast.json read-modify-write race 가 발생하지 않는다.
        if ([4, 5, 16, 17].includes(kstDate.getHours()) && (min % 5 === 1)) {
            regionalBulletinCollector.collectAllRegionalBulletins()
                .then(() => log('✅ 지방청 단기 전망(통보문) 수집 사이클 완료'))
                .then(() => regionalBulletinCollector.syncDocs())   // 새 발표분의 원문(PDF)을 받아 둔다 — 아직 안 올라왔으면 다음 5분에 다시
                .catch(err => log(`⚠️ 지방청 단기 전망 수집 오류: ${err.message}`));
        }


        // 특보(MMIS 크롤러 · 통보문 묶음)는 여기서 돌지 않는다 — 첫 수집을 기다리지 않게 따로 돈다(이 파일 아래 runWarningCycle, 2026-12-27).

        // [New] 해상 기상 전망 수집 (매 10분마다)
        if (min % 10 === 3) {
            marineForecastProcessor.collectMarineForecasts()
                .catch(err => log(`⚠️ 해상 기상 전망 수집 오류: ${err.message}`));
        }

        // [신규] 태풍 통보문/예보 수집 (매 10분, +7분 슬롯 — 다른 수집과 분산)
        //   통보문 발표는 보통 수시간 간격이나, 활동기 신규 통보문을 빠르게 반영하려고
        //   10분 주기로 폴링. 모듈 내부에서 이미 캐시된 통보문은 재요청하지 않음.
        if (min % 10 === 7 && !crawlPaused && typhoonCrawler.enabled) {
            // 수집 완료 후 알림기 호출(.then) → 항상 갓 저장된 typhoon.json 을 읽어 판정(레이스 방지)
            typhoonCrawler.run()
                .then(() => { if (typhoonNotifier.enabled) return typhoonNotifier.detectAndNotify({ log }); })
                // [신규] 위치기반 태풍 반경 알림 신호 디스패치(throw 흡수 — 발생/소멸 체인에 영향 없음).
                .then(() => typhoonRadiusDispatch.dispatchTyphoonOnLatest({ log }).catch(() => {}))
                .catch(err => log(`⚠️ [typhoon] 수집/알림 오류: ${err.message}`));
        }

        // [신규] 태풍 야간 보류분 발송 — 매일 07:00 KST. (실패분은 다음 주간 감지 틱에서 재시도)
        if (kstDate.getHours() === 7 && min === 0 && typhoonNotifier.enabled) {
            typhoonNotifier.flushDeferred({ log }).catch(err => log(`⚠️ [typhoon] 보류분 발송 오류: ${err.message}`));
        }

        // [항로 월간 신선도 점검] 매월 말일 04:00 KST — 개방海 WFS 원본과 대조해
        //   고시가 바뀌었으면 data/seaway_zones.json 을 갱신한다.
        //   "말일"은 cron 문법으로 표현할 수 없으므로(달마다 28~31일로 다름) 매일
        //   04:00 에 와서 "내일이 1일인가"로 말일을 판정하는 통상 패턴을 쓴다.
        //   트래픽이 적은 새벽 시각 + 월 1회라 서버 부담이 사실상 없다.
        //   fire-and-forget — 내부에서 예외를 삼키므로 실패해도 다음 달에 재시도.
        if (hm === '04:00' && new Date(kstMs + 24 * 60 * 60 * 1000).getDate() === 1 && !crawlPaused) {
            log('🚢 항로 데이터 월간 신선도 점검 시작...');
            require('./services/seaway_refresh').checkAndRefreshSeaway();
        }


        // [관리자 반복 푸시] 매 정시(min === 0)에 미확인 항목 체크 후 관리자 푸시 재발송
        // 바다에서 네트워크가 간헐적으로만 되는 해경 관리자를 위해 1시간 간격으로 반복 발송
        if (min === 0) {
            checkAndSendAdminReminder().catch(err =>
                log(`⚠️ 관리자 반복 푸시 오류: ${err.message}`)
            );
        }

        // [KHOA 정기 수집 — 2026-05]
        //   매시 0/30분에 73 슬롯(현재 ~ +72h) 캐시 갱신. 한 사이클이 ~37초
        //   (500ms × 73) 소요되므로 fire-and-forget 으로 다른 작업을 막지 않는다.
        //   각 슬롯 사이 500ms 슬립으로 KHOA 폭주 회피.
        //   결과는 메모리 캐시 + gzip 디스크 백업(data/khoa_stream_cache.json.gz).
        if (min === 0 || min === 30) {
            khoaStreamCache.refreshCycle({ log }).catch(err =>
                log(`⚠️ [KHOA] 정기 수집 오류: ${err.message}`)
            );
        }

        // [물빠짐 예측 곡선 수집 — Phase 1] KST 02:00 1일 1회.
        //   [시각 — 2026-11-18 사용자 확정 「02시로 바꾸자.」] 종전 23:30 은 사용자가 많은 시간이라, 바텀시트 조석 요청과
        //   같은 TideBED 키 3개를 나눠 쓰는 이 수집이 겹칠 수 있었다. 03:00 AI 챗봇 새벽 점검(server.js) 앞에 둔다.
        //   ⚠어제 곡선을 읽는 쪽(파출소 브리핑·간출암 자정 근처 물때)이 있어, 세 수집기의 정리(purgeStaleCurves)는 어제도 남긴다.
        //   앵커 곡선(오늘~+2일) 중 없거나 부분수집분만 골라 동시성 풀로 수집.
        //   최초 실행=자동 3일, 이후 1일/일. anchors.json 미존재 시 모듈이 안전 skip.
        //   fire-and-forget — 다른 작업/사이클을 막지 않음. 내부 동시성 5앵커 제한.
        if (hm === '02:00') {
            // [줄세우기 — 2026-10-18] 서버 기동 보충(server.js — 물빠짐 → 제주 두 수집기)과 같은 줄에 선다
            //   (tide_field_common.runTideBatchExclusive). 기동 보충이 도는 중이면 끝난 뒤 시작한다 —
            //   예전엔 서해·남해가 「이미 진행 중」으로 건너뛰자마자 제주 수집이 시작돼 키를 동시에 썼다.
            //   순서·로그는 종전과 같다: 서해·남해 → 제주 간출암 → 제주 고립판정 격자 → 잠김 교차시각.
            require('./services/tide_field_common').runTideBatchExclusive(async () => {
                log('🌊 TideBED 앵커 곡선 수집 시작 (서해·남해, 오늘~+2일, KST)...');
                try { log(`✅ TideBED 앵커 곡선 수집 결과 (서해·남해): ${JSON.stringify(await tideFieldCollector.collectTideField({ log }))}`); }
                catch (err) { log(`⚠️ TideBED 앵커 곡선 수집 오류 (서해·남해): ${err.message}`); }
                // [간출암 잠김경고] 제주 앵커 수집 — 물빠짐과 동일 TideBED 키를 쓰므로 물빠짐 완료 직후 이어서.
                log('🌊 TideBED 앵커 곡선 수집 시작 (제주)...');
                try { log(`✅ TideBED 앵커 곡선 수집 결과 (제주): ${JSON.stringify(await hazardRocksTideCollector.collectHazardRockTides({ log }))}`); }
                catch (err) { log(`⚠️ TideBED 앵커 곡선 수집 오류 (제주): ${err.message}`); }
                // [노출암 고립판정] 제주 촘촘 격자 앵커 수집 — 같은 키, 위 제주 간출암 수집 직후 이어서.
                log('🌊 TideBED 앵커 곡선 수집 시작 (제주 고립판정 격자)...');
                try { log(`✅ TideBED 앵커 곡선 수집 결과 (제주 고립판정 격자): ${JSON.stringify(await jejuIsolationTideCollector.collectJejuIsolationTides({ log }))}`); }
                catch (err) { log(`⚠️ TideBED 앵커 곡선 수집 오류 (제주 고립판정 격자): ${err.message}`); }
                // [간출암 잠김경고] 곡선이 갱신됐으니 잠김 교차시각도 재계산(분단위×3일×전체 암초 — 배치당 1회).
                log('⏱️ 간출암 잠김 교차시각 재계산 시작...');
                try { await hazardRocksSubmersion.computeAllCrossings({ log }); }
                catch (err) { log(`⚠️ 간출암 잠김 교차시각 계산 오류: ${err.message}`); }
            });
        }

        if (process.env.FLY_ALLOC_ID) {
            fetch('https://seagnal-server.fly.dev/api/health').catch(() => { });
        }
    }, 60000);
}

/**
 * 통보문을 다 받은 회차만 다음 단계(계산·화면·푸시·비교)로 보낸다. 덜 받았으면 던져서 이 회차를 끝낸다.
 *   없으면: 목록을 몇 분 못 받는 사이 해제 시각이 지나, 기상청이 연장한 특보의 「해제」 푸시가 나갔다가 곧 「발효」가 또 나간다
 *   (2026-12-27 독립 검토 셋이 모두 재현 — 재시작 직후뿐 아니라 평소에도). 사용자 확정 2026-12-27 「잠그지 않고 안내 띠 보이기」 카드 — 다 받을 때까지 푸시를 미룬다.
 * 예: bulletinGate({ complete:true }) → 통과 · bulletinGate({ skipped:true }) → 던짐(err.skipped)
 * @param {{complete?:boolean, skipped?:boolean, lastError?:string}} got bulletin_watch.run() 결과
 * [연계] ← runWarningCycle(이 파일) / → bulletin_live.tick · bulletin_escalation_push.tick(10분 넘게 못 받은 때의 「멈춤」 표시만)
 */
function bulletinGate(got) {
    if (got.skipped) throw Object.assign(new Error('앞 회차가 아직 받는 중'), { skipped: true });
    if (got.complete) return;
    //   10분 넘게 못 받았으면 종전처럼 「멈춤」을 남긴다 — 없으면: 다시 받은 첫 회차에 격상 가능성 푸시가 기준선 없이 몰려 나간다.
    const okMs = require('./services/bulletin_watch').listsOkMs(), at = new Date();
    if (at.getTime() - okMs >= require('./services/bulletin_status').STALE_MS) {
        const st = { updatedAt: at.toISOString(), listsOkMs: okMs };   // zones 가 없으니 두 실행기 모두 「멈춤」만 적고 보내지 않는다
        require('./services/bulletin_live').tick(st).catch(err => log(`⚠️ [bulletin_live] 멈춤 표시 오류: ${err.message}`));
        require('./services/bulletin_escalation_push').tick(st, null).catch(err => log(`⚠️ [bulletin_escalation_push] 멈춤 표시 오류: ${err.message}`));
    }
    throw new Error('통보문을 다 받지 못해 이번 회차는 계산하지 않음' + (got.lastError ? ' — ' + got.lastError : ''));
}

/**
 * 통보문 기준 특보 계산이 됐는지 수집 실패 알림에 보고한다 — 10분 넘게 안 되면 관리자 푸시 1통, 다시 되면 「복구」 1통.
 *   없으면: 화면을 잠그지 않으므로(2026-12-27) 특보 푸시가 멈춘 것을 아무도 모를 수 있다.
 * @param {Error|null} err 안 된 까닭(null = 됨)
 * [연계] ← runWarningCycle(이 파일) / → services/collect_fail_alert ITEMS.bulletinLive
 */
function reportBulletin(err) {
    //   언제부터 = 마지막으로 다 받은 때 — 없으면: 회차가 길어진 날(목록마다 30초 시간초과면 한 회차 8분) 첫 보고부터 10분을 새로 재 푸시가 27분 뒤에 나간다(독립 검토 재현 2026-12-27).
    const okMs = err ? require('./services/bulletin_watch').listsOkMs() : 0, now = Date.now();
    collectFailAlert.report('bulletinLive', err ? { ok: false, error: err, since: okMs && okMs <= now ? new Date(okMs).toISOString() : undefined } : { ok: true });
}

/**
 * 통보문으로 계산한 육상 강풍특보를 위험예측이 읽는 파일로 써 둔다(services/gale_risk_feed) — 통보문을 다 받은 회차마다.
 *   **절대 던지지 않는다** — 이 걸음은 특보 계산·푸시 사슬 한가운데에 있다. 여기서 던지면 그 회차의 특보 계산이 통째로 건너뛰어진다.
 *   종전에는 MMIS 특보 수집기가 같은 파일을 썼다(2027-01-02 「더이상 mmis 수집은 하지않을거야」 — 설계 services/bulletin_live.design.md §13.3).
 * [연계] ← runWarningCycle(이 파일) / → services/gale_risk_feed.save · services/collect_fail_alert ITEMS.gale(기록만 — 푸시 없음)
 */
function feedGale() {
    try {
        let r = null, bad = null;
        try { r = require('./services/gale_risk_feed').save(); } catch (err) { bad = err; log(`⚠️ [gale_risk_feed] 강풍 → 위험예측 쓰기 오류(특보 계산에는 영향 없음): ${err.message}`); }
        if (bad) collectFailAlert.report('gale', { ok: false, error: bad });
        else if (r && !r.skipped) collectFailAlert.report('gale', { ok: true });
    } catch (err) { console.warn('[gale_risk_feed] 실패 보고 오류:', err && err.message); }
}

/**
 * 특보 한 회차 — MMIS 크롤러와 통보문 묶음(관찰 → 계산 → 화면·푸시 → 비교). 기다리지 않고 돌려보낸다.
 * [연계] ← startWarningCycle(이 파일)
 */
function runWarningCycle() {
    // [Followup Critical-1] v7 marine.kma 통합 크롤러
    //   marine.kma.go.kr MMIS endpoint 기반 부모/자식 통합 특보 크롤러.
    //   부모/자식을 한 응답으로 받아 단일 출처로 처리 (legacy weather_alerts_crawler
    //   + dmdw_warn_crawler 의 출처 이중화 종식).
    //   자격증명(MARINE_USER_ID/PWD) 미설정 시 인증 endpoint (ef/list) 만 skip 되고
    //   비로그인 endpoint (warn/list, warn-sasc/list) 는 정상 호출.
    const marineWarningCrawler = require('./marine_warning_crawler');

    // [New] 특보 정보 크롤링 (매 1분 마다 실행)
    // 사용자 요청: 실시간성 확보를 위해 1분 주기로 단축
    //
    // [Followup Critical-3] marine.kma 단일 출처 전환 (v7) — legacy 비활성화.
    //   weather_alerts_crawler + dmdw_warn_crawler 의 출처 이중화를 종식하고
    //   marine_warning_crawler 단일 출처로 통합. 본체 파일은 rollback 대비 보존.
    //   rollback: 아래 주석 해제 + marineWarningCrawler.run() 호출 제거.
    if (!crawlPaused) {
        // log('🔎 기상특보 크롤러 실행...');
        // weatherAlertsCrawler.run().catch(err => log(`⚠️ 크롤러 오류: ${err.message}`));
        log('🌊 marine.kma 통합 크롤러 실행...');
        marineWarningCrawler.run().catch(err => log(`⚠️ [marine] 크롤러 오류: ${err.message}`));
    } else {
        log('⏸️ 기상특보 크롤링 일시정지 상태');
    }

    // [신규] dmdw 자식 해역 크롤러 (매 1분, 부모 크롤러와 병행)
    //   - fire-and-forget: 부모 사이클 시간에 영향 주지 않도록 await 안 함.
    //   - 내부 runInProgress 락이 중복 실행 방지.
    //   - 자격증명 미설정 또는 KMA_DMDW_DISABLE=1 이면 enabled=false → 호출 자체 skip.
    //   - 부모 크롤러 일시정지(crawlPaused)와 동기화: 운영자가 한 번에 둘 다 정지 가능.
    //
    // [Followup Critical-3] marine.kma 단일 출처 전환 (v7) — legacy 비활성화.
    //   rollback 시 아래 주석 해제.
    // if (!crawlPaused && dmdwWarnCrawler.enabled) {
    //     dmdwWarnCrawler.run().catch(err => log(`⚠️ [dmdw] 크롤러 오류: ${err.message}`));
    // }

    // [신규 2026-11-15] 통보문 관찰기 — 방재기상플랫폼 특보·예비특보 통보문을 매분 보며 처음 모습·바뀐 모습을 기록.
    //   빈 통보문은 채워질 때까지 매분 다시 본다(사용자 확정 2026-11-15). 관찰만 — 특보현황·푸시는 안 바꾼다.
    //   fire-and-forget(내부 running 락으로 겹침 방지). 자격증명 없거나 BULLETIN_WATCH_DISABLE=1 이면 안 돈다.
    const bulletinWatch = require('./services/bulletin_watch');
    if (!crawlPaused && bulletinWatch.enabled) {
        // 관찰 → 통보문 기준 특보현황 계산(bulletin_status) → MMIS 와 비교 기록(bulletin_compare) — 셋 다 관찰·기록만(2026-11-16)
        bulletinWatch.run()
            .then(bulletinGate)   // 통보문을 다 받은 회차만 아래로 간다
            .then(feedGale)       // 육상 강풍특보 → 위험예측(던지지 않는다 · 돌려주는 값 없음)
            .then(() => {
                // 참고사항 AI 실시간 해석(2026-11-16) — 느리니 기다리지 않고 따로 돈다(내부 running 락). 결과는 다음 분 계산부터 덧씌워진다.
                const aiLive = require('./services/bulletin_ai_live');
                if (aiLive.enabled) aiLive.run().catch(err => log(`⚠️ [bulletin_ai_live] 오류: ${err.message}`));
            })
            .then(() => {
                const st = require('./services/bulletin_status').run();
                // 통보문 원문(PDF)을 우리 서버에 받아 쪽 그림으로 바꿔 둔다 — 발자취에 든 통보문만, 특보가 끝나면 지운다(2026-11-18, 📋 팝업이 구글 문서 뷰어 없이 바로 보이게).
                //   기다리지 않는다(내부 running 락) — 받기·변환이 비교 기록을 늦추지 않게.
                // 격상 가능성(2026-11-19) — 통보문 참고사항·날씨해설의 「풍랑경보·태풍특보로 변경될 가능성」을 해역별로 계산해 둔다(메인 화면 카드 🔺).
                //   여기서 실패해도 원문 보관·비교는 그대로 간다. 안내가 적힌 통보문(refs)은 그 해역 발자취에 없어도 원문을 두게 넘긴다.
                //   계산이 실패한 분에는 앞서 계산해 둔 refs 를 그대로 넘긴다 — 빈 목록을 넘기면 안내 통보문 원문이 지워졌다가 다음 분에 다시 받아진다(별도 에이전트 검토 2026-11-19).
                const esc = require('./services/bulletin_escalation');
                let escRefs = [];
                let escRes = null;
                try { escRes = esc.run({ zones: st.zones }); escRefs = escRes.refs; }
                catch (err) { log(`⚠️ [bulletin_escalation] 오류: ${err.message}`); escRefs = (esc.read() || {}).refs || []; }
                // 격상 가능성 푸시(2026-12-05) — 새로 생긴 안내·시점이 바뀐 안내를 그 해역 구독자에게(services/bulletin_escalation_push). 통보문 기준일 때만.
                //   방금 계산이 실패했으면 건너뛴다(저장된 옛 결과로 보내지 않는다). 기다리지 않는다 — 여기서 실패해도 특보 푸시·비교는 그대로 간다.
                if (escRes) require('./services/bulletin_escalation_push').tick(st, escRes).catch(err => log(`⚠️ [bulletin_escalation_push] 오류: ${err.message}`));
                require('./services/bulletin_docs').sync({ trails: st.trails, bulletins: bulletinWatch.bulletins(), extra: escRefs }).catch(err => log(`⚠️ [bulletin_docs] 오류: ${err.message}`));
                // [통보문 기준 전환 2026-11-30] 스위치(services/warning_source)가 통보문 기준이면 여기서 앱 특보현황 파일을 쓰고 실제 푸시를 보낸다.
                //   MMIS 기준이면 아무것도 하지 않는다(종전대로 marine_warning_crawler 가 한다). 실패해도 비교 기록은 그대로 간다.
                return require('./services/bulletin_live').tick(st).catch(err => log(`⚠️ [bulletin_live] 오류: ${err.message}`));
            })
            .then((r) => reportBulletin(r && !r.held && r.skipped !== 'running' ? null : new Error((r && r.why) || '특보 계산·푸시가 끝나지 않음')))
            .then(() => require('./services/bulletin_compare').run())
            // 「관리자 확인 필요」 건이 새로 생겼으면 관리자에게 푸시 한 번(2026-12-01 — services/bulletin_admin_decide). 비교 기록 뒤에 — 여기서 실패해도 계산·푸시·비교는 이미 끝났다.
            .then(() => require('./services/bulletin_admin_decide').notifyNew().catch(err => log(`⚠️ [bulletin_admin_decide] 알림 오류: ${err.message}`)))
            .catch(err => {
                if (err.skipped) return;   // 앞 회차가 아직 받는 중 — 그 회차가 끝나며 알린다
                log(`⚠️ [bulletin_watch/status/compare] 오류: ${err.message}`);
                reportBulletin(err);
            });
    }
}

/**
 * 특보 회차를 바로 한 번 돌리고 1분마다 되풀이한다. 서버가 요청을 받기 시작한 뒤(푸시는 자기 서버의 /api/push-custom 으로 보낸다) 한 번 부른다.
 *   없으면: init() 의 첫 수집이 다 끝나야 매분 작업이 걸려, 외부 자료가 느린 날 재시작하면 특보 확인이 10분 넘게 끊긴다(2026-12-27 17:06 운영).
 * [연계] ← server.js app.listen 콜백
 */
function startWarningCycle() {
    runWarningCycle();
    setInterval(runWarningCycle, 60000);
}

init();

module.exports = {
    startWarningCycle,
    collectBuoys,
    collectKmaBuoys,           // DEPRECATED 함수, export 는 호환을 위해 유지 (호출 시 즉시 return)
    collectMarineBuoys,        // [신규] B타입 marine API
    collectMarineWhBuoys,      // [신규] C타입 marine API
    collectMarineLhBuoys,      // [신규] L타입 marine API
    collectMarineVs,           // [신규] 시정계 marine API (UI 표시는 후속)
    collectGeneralForecasts,
    collectZoneForecasts,
    collectMidTermSeaForecasts,
    collectFishingIndex,
    collectSeaSplitIndex,
    collectSurfingIndex,
    collectMudflatIndex,
    collectScubaIndex,
    collectRipCurrentIndex,
    collectSwimmingIndex,
    // 관리자 페이지용 상태 반환
    // fishing 키에 낚시지수 + 바다갈라짐 통합 상태를 담아서 반환
    // (내부적으로는 fishing/seaSplit 별도 관리, 외부에는 fishing으로 통합 노출)
    getStatus: () => {
        const status = Object.assign({}, lastRunStatus);
        const f = lastRunStatus.fishing;
        const s = lastRunStatus.seaSplit;
        const m = lastRunStatus.mudflat;
        const sc = lastRunStatus.scuba;
        const rc = lastRunStatus.ripcurrent;
        const sw = lastRunStatus.swimming;

        // 해양생활기상 통합 상태(fishing 카드) = 낚시 + 바다갈라짐 + 갯벌 + 스쿠버 + 이안류 + 해수욕
        const parts = [f, s, m, sc, rc, sw];
        const anyFail = parts.some(p => p.status === '실패');
        const allSuccess = parts.every(p => p.status === '성공');
        const anySuccess = parts.some(p => p.status === '성공');
        // 가장 최근 실행 시각 (이안류는 30분마다 수집되므로 보통 가장 최신)
        const latestRun = rc.lastRun || sw.lastRun || sc.lastRun || m.lastRun || s.lastRun || f.lastRun;

        if (anyFail) {
            // 하나라도 실패면 실패 표시 (어떤 쪽이 실패했는지 메시지에 포함)
            const failMsg = [];
            if (f.status === '실패') failMsg.push('낚시: ' + f.message);
            if (s.status === '실패') failMsg.push('갈라짐: ' + s.message);
            if (m.status === '실패') failMsg.push('갯벌: ' + m.message);
            if (sc.status === '실패') failMsg.push('스쿠버: ' + sc.message);
            if (rc.status === '실패') failMsg.push('이안류: ' + rc.message);
            if (sw.status === '실패') failMsg.push('해수욕: ' + sw.message);
            status.fishing = { lastRun: latestRun, status: '실패', message: failMsg.join(' / ') };
        } else if (allSuccess) {
            // 모두 성공이면 메시지를 합치고, 가장 최근 실행 시각을 표시
            status.fishing = {
                lastRun: latestRun,
                status: '성공',
                message: f.message + ' / ' + s.message + ' / 갯벌 ' + m.message + ' / 스쿠버 ' + sc.message + ' / 이안류 ' + rc.message + ' / 해수욕 ' + sw.message
            };
        } else if (anySuccess) {
            // 일부만 성공, 나머지는 아직 대기 중 (서버 시작 직후 등)
            const done = parts.find(p => p.status === '성공');
            status.fishing = { lastRun: done.lastRun, status: done.status, message: done.message };
        }
        // else: 전부 '대기 중'이면 기본 fishing 상태 그대로 유지

        // 통합 카드(fishing)로만 노출, 개별 키는 숨김 (관리자 화면에 별도 카드 없음)
        delete status.seaSplit;
        delete status.mudflat;
        delete status.scuba;
        delete status.ripcurrent;
        delete status.swimming;
        return status;
    },
    collectProgress,
    getCrawlPaused: () => crawlPaused,
    setCrawlPaused: (val) => { crawlPaused = !!val; },
    getConfig: () => ({ KMA_HUB_KEY: CONFIG.KMA_HUB_KEY }),
    updateConfig: (newConfig) => {
        try {
            if (newConfig.KMA_HUB_KEY) {
                CONFIG.KMA_HUB_KEY = newConfig.KMA_HUB_KEY;
                fs.writeFileSync(CONFIG_FILE, JSON.stringify({ KMA_HUB_KEY: CONFIG.KMA_HUB_KEY }, null, 2), 'utf8');
                return true;
            }
        } catch (e) {
            console.error('API 설정 저장 실패:', e.message);
        }
        return false;
    }
};
