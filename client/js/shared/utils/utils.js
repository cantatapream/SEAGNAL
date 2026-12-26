/**
 * ============================================================================
 * 파일명: js/utils.js
 * 역할: 전역 상태(appState), 유틸리티 함수, 날짜/시간 포맷팅
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/core/config.js (CONFIG, ZONE_CLASSIFICATION)
 *  - 서버 API      : POST /api/usage (사용량 통계) · /api/visit 에 붙일 머리글을 만든다(seagnalClientHeaders — 부르는 곳은 core/app_init.js)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : 다수 feature 공용 — appState 와 날짜/포맷 유틸을
 *                    대부분의 프론트엔드 파일이 사용
 * ============================================================================
 *
 * [설명]
 * - appState: 앱의 중앙 상태 객체 (특보, 부이, API 상태 등)
 * - getSeaArea(): 구역명 → 대분류(동해/서해/남해/제주) 변환
 * - formatDate(), formatWarningTime(): 날짜/시간 포맷팅
 * - getKfTime(): 한국 시간 계산
 * - getProxiedUrl(): CORS 프록시 URL 생성
 * - decodeHtmlEntities(): HTML 엔티티 디코딩
 *
 * [로딩 순서] 3번째 (config.js, mappings.js 이후)
 * ============================================================================
 */

// Global State
let appState = {
    alerts: [],
    coastalAlerts: {}, // 연안바다 특보 저장
    buoyData: {},      // 부이 데이터 저장
    alertStateHistory: {}, // [New] 구역별 특보 히스토리 (alert_state.json)
    lastUpdated: null,
    isLoading: false,
    apiStatus: { hub: 'pending', buoy: 'pending', coastal: 'pending' },
    hasApiError: false // API 호출 실패 여부
};
window.appState = appState; // Expose to global window object


// ----------------------------------------------------------------------------
// Utilities
// ----------------------------------------------------------------------------

function getSeaArea(zoneName) {
    if (!zoneName) return '기타';
    for (const [sea, keywords] of Object.entries(ZONE_CLASSIFICATION)) {
        if (keywords.some(k => zoneName.includes(k))) return sea;
    }
    return '기타';
}

/**
 * KMA 형식 또는 ISO 일자 문자열을 한국어 표기로 변환 ("YYYY년 MM월 DD일 HH시 mm분").
 * 빈 값/잘못된 값은 '정보 없음' 반환. 화면 표시용 일관 포맷팅.
 *
 * @param {string} dateStr - "YYYYMMDDHHmm" 또는 "YYYY-MM-DD HH:mm" 등
 * @returns {string}
 */
function formatDate(dateStr) {
    if (!dateStr || dateStr.trim() === '') return '정보 없음';

    let decoded = String(dateStr)
        .replace(/&#40;/g, '(')
        .replace(/&#41;/g, ')')
        .replace(/&amp;/g, '&')
        .replace(/&nbsp;/g, ' ')
        .trim();

    // [수정] '일' 또는 숫자가 전혀 포함되지 않은 완전한 텍스트 쓰레기값만 필터링
    // 단, '오전', '오후', '~' 등이 포함된 유효한 기간 텍스트는 허용
    if (decoded === '일' || (!/\d/.test(decoded) && !decoded.includes('오전') && !decoded.includes('오후'))) {
        return '정보 없음';
    }

    // [추가] '00일'로 시작하거나 포함된 무효한 날짜 처리
    if (decoded.includes('00일') || decoded.startsWith('00')) {
        // 단, '00시' 같은 경우는 제외해야 하므로 더 정밀하게 체크
        if (decoded.includes('00일') || decoded === '00') {
            return '정보 없음';
        }
    }

    // 시간을 오전/오후 형식으로 변환하는 헬퍼 함수
    const formatHourToAmPm = (hourStr, minStr = '00') => {
        const hour = parseInt(hourStr, 10);
        let text = '';
        if (hour === 0) text = '오전 12시';
        else if (hour < 12) text = `오전 ${hour}시`;
        else if (hour === 12) text = '오후 12시';
        else text = `오후 ${hour - 12}시`;

        if (minStr !== '00') text += ` ${parseInt(minStr, 10)}분`;
        return text;
    };

    // YYYY.MM.DD.HH:MM 형식 처리 (예: 2025.12.24.04:00) - AFSO 형식
    const dotMatch = decoded.match(/^(\d{4})\.(\d{2})\.(\d{2})\.(\d{2}):(\d{2})$/);
    if (dotMatch) {
        const [, , month, date, hour, min] = dotMatch;
        return `${month}/${date} ${formatHourToAmPm(hour, min)}`;
    }

    // YYYY.MM.DD. 텍스트 형식 처리 (예: 2025.12.12. 새벽(00시~06시))
    const textMatch = decoded.match(/^(\d{4})\.(\d{2})\.(\d{2})\.\s*(.+)$/);
    if (textMatch) {
        const [, , month, date, text] = textMatch;
        return `${month}/${date} ${text}`;
    }

    // 기존 MM/DD HH:MM 형식이면 그대로
    if (decoded.includes('/')) return decoded;

    // 이미 한글 시간대가 포함되어 있으면 그대로
    if (decoded.includes('새벽') || decoded.includes('아침') || decoded.includes('오전') ||
        decoded.includes('낮') || decoded.includes('오후') || decoded.includes('저녁') || decoded.includes('밤')) {
        return decoded;
    }

    // YYYYMMDDHHMM 형식 처리 (KMA Hub 형식)
    return formatWarningTime(dateStr, false);
}

// 시간 포맷 변환 (발효/해제 시간대 처리)
// 시간 포맷 변환 (발효/해제 시간대 처리)
function formatWarningTime(tmEf, isEndTime = false) {
    if (!tmEf || String(tmEf).trim() === '' || tmEf === '0' || tmEf === '000000000000') {
        return '정보 없음';
    }

    let s = String(tmEf)
        .replace(/&#40;/g, '(').replace(/&#41;/g, ')')
        .replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
        .trim();

    // ── 상대 일자 라벨 (KST 기준, 미래만): 오늘/내일/모레/글피/그글피, 그 이후 없음 ──
    const relLabel = (y, mo, d) => {
        if (!y || !mo || !d) return '';
        const now = new Date(Date.now() + 9 * 3600000); // KST 달력일 (기기 TZ 무관)
        const diff = Math.round(
            (Date.UTC(y, mo - 1, d) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86400000
        );
        if (diff < 0) return '';
        return ['오늘', '내일', '모레', '글피', '그글피'][diff] || '';
    };
    const dateLabel = (y, mo, d) => {
        const l = relLabel(y, mo, d);
        return `${mo}월 ${d}일${l ? '(' + l + ')' : ''}`;
    };
    // 범위: 끝 0시→24시. degenerate(시작==끝, 예비 6시간 단위)면 6시간 블록 스냅.
    // 명시적 3h/6h 범위(시작≠끝)는 그대로 보존(해제예고 등).
    const fmtRange = (sh, eh) => {
        sh = ((sh % 24) + 24) % 24;
        eh = (eh === 0 || eh === 24) ? 24 : ((eh % 24) + 24) % 24;
        if (sh === eh) { const bs = Math.floor(sh / 6) * 6; sh = bs; eh = bs + 6; }
        return `${String(sh).padStart(2, '0')}시~${String(eh).padStart(2, '0')}시`;
    };
    const fmtExact = (hh, mm) => `${String(hh).padStart(2, '0')}시` + (mm ? ` ${String(mm).padStart(2, '0')}분` : ''); // 시·분 2자리, 분0이면 시만

    // ── 날짜 + 시간부 분리 ──
    let Y = null, Mo = null, D = null, rest = null, m;
    if (m = s.match(/^(\d{4})\s*[-.\/년]\s*(\d{1,2})\s*[-.\/월]\s*(\d{1,2})\s*일?\s*(.*)$/)) {
        Y = +m[1]; Mo = +m[2]; D = +m[3]; rest = m[4].trim();
    } else if (/^\d{12}$/.test(s)) {
        Y = +s.slice(0, 4); Mo = +s.slice(4, 6); D = +s.slice(6, 8);
        const hh = +s.slice(8, 10), mm = +s.slice(10, 12);
        // [레거시] 58/59분 = KMA 범위코드 → 해당 시간대 범위로 복원
        if (mm === 58 || mm === 59) {
            rest = (hh >= 18) ? '18~24시' : (hh >= 12) ? '12~18시'
                 : (hh >= 9) ? '09~12시' : (hh >= 6) ? '06~09시' : '00~06시';
        } else {
            rest = `${s.slice(8, 10)}:${s.slice(10, 12)}`;
        }
    } else if (m = s.match(/^(\d{1,2})\s*일\s*(.*)$/)) {
        D = +m[1]; rest = m[2].trim();
        // [해제예고 등 '일'만 있는 값] 오늘과 **가장 가까운** 그 날(지난달·이번 달·다음 달 가운데)로 연/월 추론 → 월+상대일자 라벨 부여
        //   [2026-12-26] 종전에는 「가장 가까운 미래」였다 — 해제 예고 날이 지났는데 기상청이 해제·연장 통보문을 아직 안 낸 자정 직후 몇 분 동안
        //   「18일 밤(21시~24시)」이 **다음 달 18일**로 보였다(3월 19일 00:05 → 「4월 18일 21시~24시」). 1일에 남은 「31일 밤」도 이번 달 31일로 읽혔다.
        //   실제 통보문(2022~2026, 해제 예고 6,137개)에서 예고는 발표일로부터 길어야 8일 뒤라, 가까운 쪽을 고르면 앞날도 지난 날도 맞는다.
        //   사용자 2026-12-26 「9번 관련하여 바다와 육상 모두 그런문제가 발생한다는거지? 해결방안은 간단하니?」
        //   ⚠푸시 글(local_server/services/push_helpers.js)에는 같은 옛 계산이 따로 있다 — 푸시는 통보문이 들어온 순간에 나가므로 그대로 뒀다.
        const _n = new Date(Date.now() + 9 * 3600000);
        const _t = Date.UTC(_n.getUTCFullYear(), _n.getUTCMonth(), _n.getUTCDate());
        let _best = null;
        for (let k = -1; k <= 1; k++) {
            const c = new Date(Date.UTC(_n.getUTCFullYear(), _n.getUTCMonth() + k, D));
            if (c.getUTCDate() !== D) continue;                                         // 그 달에 없는 날(2월 31일)
            if (!_best || Math.abs(c - _t) <= Math.abs(_best - _t)) _best = c;          // 같은 거리면 앞날
        }
        Y = _best ? _best.getUTCFullYear() : _n.getUTCFullYear(); Mo = _best ? _best.getUTCMonth() + 1 : _n.getUTCMonth() + 1;
    } else {
        rest = s;
    }

    // ── 시간부 파싱 ──
    let timeStr = '';
    if (rest) {
        let rm;
        if (rm = rest.match(/(\d{1,2})\s*시?\s*[~∼]\s*(\d{1,2})\s*시/)) {
            timeStr = fmtRange(parseInt(rm[1], 10), parseInt(rm[2], 10));   // 범위 (3h/6h 보존, degenerate만 스냅)
        } else if (rm = rest.match(/(\d{1,2}):(\d{2})/)) {
            const _hh = parseInt(rm[1], 10), _mm = parseInt(rm[2], 10);
            // [레거시] 58/59분 = KMA 범위코드 → 해당 6시간 블록 범위로 복원 (점·대시 형식 보강)
            if (_mm === 58 || _mm === 59) {
                timeStr = (_hh >= 18) ? '18시~24시' : (_hh >= 12) ? '12시~18시'
                        : (_hh >= 9) ? '09시~12시' : (_hh >= 6) ? '06시~09시' : '00시~06시';
            } else {
                timeStr = fmtExact(_hh, _mm);    // HH:MM[:SS]
            }
        } else if (rm = rest.match(/(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/)) {
            const _hh = parseInt(rm[1], 10), _mm = rm[2] ? parseInt(rm[2], 10) : 0;
            // [레거시] 58/59분 = KMA 범위코드 → 해당 6시간 블록 범위로 복원 (한글 형식 보강)
            if (_mm === 58 || _mm === 59) {
                timeStr = (_hh >= 18) ? '18시~24시' : (_hh >= 12) ? '12시~18시'
                        : (_hh >= 9) ? '09시~12시' : (_hh >= 6) ? '06시~09시' : '00시~06시';
            } else {
                timeStr = fmtExact(_hh, _mm); // H시 [M분]
            }
        } else {
            timeStr = rest;
        }
    }

    // ── 조립 ──
    if (Mo && D) {
        if (D === 0 || Mo === 0) return '정보 없음';
        return `${dateLabel(Y, Mo, D)}${timeStr ? ' ' + timeStr : ''}`.trim();
    }
    if (D) return `${D}일${timeStr ? ' ' + timeStr : ''}`.trim();
    return timeStr || s;
}


/**
 * 현재 KST 시각을 KMA 형식 "YYYYMMDDHHmm" 12자리 문자열로 반환.
 * tmEf/tmFc 등 KMA 시간 필드와 직접 비교하여 미래/과거 판정에 사용.
 *
 * @returns {string} 예: "202604301530"
 */
function getKfTime() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const h = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return `${y}${m}${d}${h}${min}`;
}

/**
 * 외부 URL 을 CORS 프록시(CONFIG.CORS_PROXY) 로 감싸 반환.
 * CONFIG.USE_CORS_PROXY 가 false 면 원본 URL 그대로.
 *
 * [용도] 브라우저 CORS 제약을 회피해야 하는 외부 KMA/KHOA API 호출 시 사용.
 *
 * @param {string} url
 * @returns {string}
 */
function getProxiedUrl(url) {
    if (CONFIG.USE_CORS_PROXY) {
        return CONFIG.CORS_PROXY + encodeURIComponent(url);
    }
    return url;
}

// ----------------------------------------------------------------------------
// API Fetching
// ----------------------------------------------------------------------------

/**
 * HTML 엔티티를 디코딩하는 유틸리티 함수
 * &#40; -> (, &#41; -> ) 등
 */
function decodeHtmlEntities(text) {
    if (!text) return '';
    const textarea = document.createElement('textarea');
    textarea.innerHTML = text;
    return textarea.value;
}

// ----------------------------------------------------------------------------
// 사용량 통계(Usage Analytics) — fire-and-forget 카운트 전송
// ----------------------------------------------------------------------------
// 프로그램이 대신 버튼을 누르는 동안(화면 전환 복원·묶음 버튼) 집계를 잠시 끄는 깊이 카운터.
//   0 이면 정상 집계. withUsageSuppressed() 안에서만 1 이상이 된다.
var _usageSuppressDepth = 0;

/**
 * fn 을 실행하는 동안 trackUsage/trackUsageMany 를 세지 않게 한다.
 * 예: window.withUsageSuppressed(function () { hiddenBtn.click(); })  → 그 클릭의 집계는 0건
 * @param {Function} fn - 이 안에서 일어나는 프로그램 클릭은 집계되지 않는다
 * @returns {*} fn 의 반환값
 * [연계] ← marine-life/safety/life_safety.js _silently() (오버레이 복원) ·
 *          marine-life/safety/hazard_rocks.js bindTerrainToggle() · ban_zone.js (묶음 버튼)
 *          — 사람이 직접 누른 것만 세기 위해(사용자 확정 2026-09-10)
 */
window.withUsageSuppressed = function withUsageSuppressed(fn) {
    _usageSuppressDepth++;
    try { return fn(); } finally { _usageSuppressDepth--; }
};

/**
 * 이 기기의 번호를 돌려준다 — 아직 없으면 만들어 저장한다(survey_user.js·report_user.js 가 만드는 것과 같은 꼴).
 * 2026-12-14: 앱을 열자마자 보내는 방문 기록(/api/visit)과 첫 기능 사용이 번호 없이('anonymous') 가던 것을 막으려고 한곳에 뒀다.
 * 예: window.seagnalDeviceId() → 'dev_1733650000000_ab12cd34' · 저장소를 못 쓰는 환경이면 'anonymous'
 * @returns {string}
 * [연계] ← trackUsage · trackUsageMany · seagnalClientHeaders / 같은 저장 칸(seagnal_device_id)을 쓰는 곳: engagement/survey_user.js 등
 */
window.seagnalDeviceId = function seagnalDeviceId() {
    try {
        var id = localStorage.getItem('seagnal_device_id');
        if (!id) {
            id = 'dev_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10);
            localStorage.setItem('seagnal_device_id', id);
        }
        return id;
    } catch (e) { return 'anonymous'; }
};

/**
 * 이 화면이 어떤 폰 종류인지 — 통계에서 안드로이드 앱 / 아이폰 홈 화면 앱 / 그 밖(브라우저 탭·PC)을 가르는 데 쓴다.
 * 예: 안드로이드 앱 안 → 'android' · 아이폰 홈 화면 아이콘으로 연 화면 → 'ios' · 사파리 탭·PC → 'web'
 * @returns {'android'|'ios'|'web'}
 * [연계] ← seagnalClientHeaders → 서버 services/device_activity.js KINDS (같은 세 값)
 */
window.seagnalClientKind = function seagnalClientKind() {
    try {
        var cap = window.Capacitor;
        if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
            return (typeof cap.getPlatform === 'function' && cap.getPlatform() === 'ios') ? 'ios' : 'android';
        }
        var ua = navigator.userAgent || '';
        var isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);   // 아이패드는 Mac 처럼 자기를 밝힌다
        var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
        return (isIos && standalone) ? 'ios' : 'web';
    } catch (e) { return 'web'; }
};

/**
 * 방문 기록(/api/visit)에 붙일 머리글을 만든다 — 기기 번호·폰 종류·앱 버전·관리자 폰 여부.
 * 기기 번호를 주소(?뒤)가 아니라 머리글로 보내는 까닭: 주소는 서버·중간 장비의 기록에 남는다.
 * 앱 버전은 안드로이드 앱 안에서만 알 수 있다(@capacitor/app). 1초 안에 답이 없으면 버전 없이 보낸다 — 방문자 숫자 표시가 늦어지면 안 된다.
 * 예: await window.seagnalClientHeaders() → { 'X-Device-Id':'dev_…', 'X-Client-Kind':'android', 'X-Client-Admin':'0', 'X-App-Version':'1.3.1' }
 * @returns {Promise<Object<string,string>>} 저장소를 못 써 번호가 없으면 빈 객체
 * [연계] ← core/app_init.js updateVisitorStats() → 서버 routes/stats.js(/api/visit) → services/device_activity.js touch()
 */
window.seagnalClientHeaders = async function seagnalClientHeaders() {
    var h = {};
    try {
        var id = window.seagnalDeviceId();
        if (id === 'anonymous') return h;
        h['X-Device-Id'] = id;
        h['X-Client-Kind'] = window.seagnalClientKind();
        h['X-Client-Admin'] = localStorage.getItem('seagnal_admin_mode') === 'true' ? '1' : '0';
        var cap = window.Capacitor;
        var App = cap && cap.Plugins && cap.Plugins.App;
        if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() && App && typeof App.getInfo === 'function') {
            var info = await Promise.race([App.getInfo(), new Promise(function (r) { setTimeout(r, 1000); })]);
            if (info && /^\d{1,4}(\.\d{1,4}){0,3}$/.test(String(info.version || ''))) h['X-App-Version'] = String(info.version);
        }
    } catch (e) {
        // 머리글 때문에 방문 기록 자체가 막히면 안 된다 — 만든 데까지만 보내되, 조용히 넘기지 않고 남긴다.
        console.warn('[방문 기록] 폰 정보 머리글을 다 만들지 못했다:', e && e.message);
    }
    return h;
};

/**
 * 특정 기능 사용을 서버에 1건 기록한다 (fire-and-forget).
 *
 * [설계 원칙]
 *   - 절대 예외를 던지지 않는다. 네트워크 실패/서버 오류 모두 조용히 무시.
 *   - 앱의 기존 동작/렌더 흐름에 0 영향. 호출 측은 await 하지 않는다.
 *   - 기기 식별자는 localStorage 'seagnal_device_id' (없으면 seagnalDeviceId() 가 만든다 · 저장소를 못 쓰면 'anonymous').
 *   - 서버(routes/usage.js)가 수신 시각으로 KST 날짜를 계산해 누적한다.
 *
 * @param {string} featureKey 예: 'buoy.info_view', 'ocean.wind', 'shrt.rain_prob'
 */
window.trackUsage = function trackUsage(featureKey) {
    try {
        if (!featureKey) return;
        if (_usageSuppressDepth > 0) return;   // 프로그램 클릭 중 — 세지 않음
        var deviceId = window.seagnalDeviceId();   // 없으면 만든다(2026-12-14) — 저장소를 못 쓰면 'anonymous'

        var base = (typeof CONFIG !== 'undefined' && CONFIG && CONFIG.API_BASE) ? CONFIG.API_BASE : '';
        // keepalive 로 페이지 전환 직전에도 전송이 끊기지 않도록 보장.
        fetch(base + '/api/usage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceId: deviceId, feature: featureKey }),
            keepalive: true
        }).catch(function () { /* fire-and-forget: 실패 무시 */ });
    } catch (e) { /* 어떤 경우에도 throw 금지 */ }
};

/**
 * 「누르면 1건」인 단순한 버튼들을 한곳에서 센다 — 그 버튼의 코드에 손대지 않고, 사람이 직접 누른 것(e.isTrusted)만.
 * 2026-11-23 사용자 「새로 추가된 기능 … 집계하는 기준이 생겨야」 — 뉴스·공지·어황의 안쪽 탭, AI 챗봇, 앱 설정에는 집계 기준이 없었다.
 * 예: 「어황정보」 탭을 누름 → trackUsage('hub.fishcond') · 아래 큰 탭 「해양종합정보」를 누름 → trackUsage('tab.ocean_map')
 * [연계] 이름표 shared/utils/usage_keys.js · 마크업 index2.html(#nhub-tabs .nhub-tab · .header-settings-btn · #bottom-tab-bar · #weather-sub-tabs · #ocean-safety-sub-tabs) · ai-chat/ai_chat.js(#nryaFab)
 */
var USAGE_CLICK_KEYS = [
    ['.nhub-tab[data-nhub="news"]', 'hub.news'],
    ['.nhub-tab[data-nhub="notice"]', 'hub.notice'],
    ['.nhub-tab[data-nhub="fishcond"]', 'hub.fishcond'],
    ['#nryaFab', 'chat.open'],
    ['.header-settings-btn', 'settings.open'],
    // 2026-12-14 화면 이동 — 아래 큰 탭 4개와 그 위 작은 탭(특보 및 전망·해상일기도 / 해양안전·해양생활)을 사람이 누르면 1건.
    //   해양생활의 활동별 탭(바다낚시·서핑 …)은 종전 키 life.*.tab 이 센다 — 여기서 또 세지 않는다.
    ['#bottom-tab-bar .tab-btn[data-target="weather-group"]', 'tab.weather'],
    ['#bottom-tab-bar .tab-btn[data-target="ocean-map-section"]', 'tab.ocean_map'],
    ['#bottom-tab-bar .tab-btn[data-target="ocean-life-group"]', 'tab.ocean_life'],
    ['#bottom-tab-bar .tab-btn[data-target="promo-section"]', 'tab.news_hub'],
    ['#weather-sub-tabs .sub-tab-btn[data-target="weather-alert-section"]', 'tab.sub.weather_alert'],
    ['#weather-sub-tabs .sub-tab-btn[data-target="marine-chart-section"]', 'tab.sub.marine_chart'],
    ['#ocean-safety-sub-tabs .sub-tab-btn[data-target="ocean-safety-section"]', 'tab.sub.ocean_safety'],
    ['#ls-life-sub-btn', 'tab.sub.ocean_life']
];
if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', function (e) {
        try {
            if (!e || !e.isTrusted || !e.target || !e.target.closest) return;
            for (var i = 0; i < USAGE_CLICK_KEYS.length; i++) {
                var el = e.target.closest(USAGE_CLICK_KEYS[i][0]);
                // 점검으로 막힌 버튼(.feat-blocked · 탭은 data-blocked="true")은 열리지 않았으니 세지 않는다
                if (el && !el.classList.contains('feat-blocked') && el.dataset.blocked !== 'true') { window.trackUsage(USAGE_CLICK_KEYS[i][1]); return; }
            }
        } catch (err) { /* 집계 때문에 화면이 멈추면 안 된다 */ }
    }, true);
}

/**
 * 여러 기능 사용을 한 번에 기록한다 (바텀시트처럼 다건이 동시 발생할 때).
 *
 * @param {string[]} keys 예: ['ocean.wind','ocean.wave','sheet.tide']
 */
window.trackUsageMany = function trackUsageMany(keys) {
    try {
        if (!keys || !keys.length) return;
        if (_usageSuppressDepth > 0) return;   // 프로그램 클릭 중 — 세지 않음
        // 중복 제거 (같은 key 가 여러 번 들어와도 서버는 각 건을 +1 하므로,
        //  "표출된 종류마다 1건" 규칙에 맞춰 여기서 한 번만 세도록 dedup)
        var seen = {};
        var uniq = [];
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            if (k && !seen[k]) { seen[k] = true; uniq.push(k); }
        }
        if (!uniq.length) return;

        var deviceId = window.seagnalDeviceId();   // 없으면 만든다(2026-12-14) — 저장소를 못 쓰면 'anonymous'

        var base = (typeof CONFIG !== 'undefined' && CONFIG && CONFIG.API_BASE) ? CONFIG.API_BASE : '';
        fetch(base + '/api/usage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceId: deviceId, features: uniq }),
            keepalive: true
        }).catch(function () { /* fire-and-forget */ });
    } catch (e) { /* throw 금지 */ }
};

