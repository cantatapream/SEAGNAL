/**
 * ============================================================================
 * 파일명: js/admin.js
 * 역할: 통합 관리자 시스템 (인증, 대시보드, 특보 관리)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin_collect.js·admin_survey.js·admin_report.js·admin_bulletin_watch.js(특보 관리 → 통보문 관찰)·admin_location_status.js·admin_data_status.js·admin_station_briefing.js(AI → AI 브리핑) (각 탭 렌더러), push/alert_push.js(특보 알림 모달), admin/pagination_helper.js
 *  - 서버 API      : /api/admin/login·maintenance*·work-mode·device-status 등 /api/admin/* 다수, /api/stats/*, /api/push-*
 *                    (fetch 래퍼가 X-Admin-Token 을 붙이는 주소 — /api/admin/* · 푸시 · 게시글 쓰기 · 신고·차단·관리자와 대화 · 댓글 /api/comments… · 설문 /api/surveys… (2026-12-08))
 *  - 마크업        : index2.html 관리자 센터 모달 (#admin-modal, #alert-admin-inner-content, #ait-* 등)
 *  - 나를 쓰는 곳  : admin_trigger.js·notice/board/promo.js(showUnifiedLoginModal 트리거), core/backbutton.js
 * ============================================================================
 *
 * [설명]
 * - adminAuthenticated: 관리자 인증 상태
 * - showUnifiedLoginModal(): 관리자 로그인 모달
 * - showAlertManagementModal(): 특보 관리 모달
 *
 * [로딩 순서] 13번째 (promo.js 이후)
 * ============================================================================
 */

// ============================================================================
// [통합 관리자 시스템] Unified Admin System
// ============================================================================

const adminAuthenticated = {
    api: false,
    notice: false,
    promo: false,
    alert: false
};

// ============================================================================
// [Phase 4-B] 관리자 토큰 기반 인증 (보안 강화)
// ============================================================================
//
// [왜 이 블록이 생겼는가]
//   기존: 비밀번호가 이 파일에 하드코딩 + 클라이언트 측에서 직접 비교.
//         소스 보기로 비번 노출 + 서버 admin API 는 누구나 호출 가능.
//   변경: 비밀번호는 서버 .env 에만 존재. 클라이언트는 서버에 비번 보내고
//         토큰을 받아 sessionStorage(또는 "비밀번호 저장" 체크 시 localStorage)
//         에 보관. 이후 모든 /api/admin/* 호출에 X-Admin-Token 헤더 자동 첨부.
//
// [핵심 헬퍼]
//   getStoredAdminToken / saveAdminToken / clearAdminToken
//   setAdminAuthState  - adminAuthenticated.* 플래그 일괄 갱신
//
// [fetch 래퍼]
//   window.fetch 를 1회 감싸서 /api/admin/* 호출에 헤더 자동 첨부 + 401 자동 정리.
//   호출처 34곳의 fetch 코드는 그대로 둠 (래퍼가 가로채므로).
//
// [예외 URL — 헤더 안 붙이는 곳]
//   /api/admin/login                   (인증을 발급하는 곳, 당연히 면제)
//   /api/admin/maintenance-bypass-verify (점검 우회 일회성 검증, 토큰 무관)

const ADMIN_TOKEN_KEY = 'seagnal_admin_token';

/**
 * 관리자 상태(로그인 토큰·관리자 모드·관리자 기기 등록)가 바뀌었다고 화면에 알린다 — document 에 'seagnal-admin-change' 사건.
 * 관리자에게만 보이는 화면(활동지점 안전 브리핑 아코디언)이 다음 정기 갱신(10분)을 기다리지 않고 노출 판정을 다시 받게 한다(2026-10-16 2단계 검토 A8).
 * 예: _notifyAdminChange('logout') → StationBriefing.refresh()
 * @param {string} reason - 'login'|'logout'|'mode'|'device' (사건 detail 에 실림) @returns {void}
 * [연계] → forecast/station-briefing/station_briefing.js init(사건을 듣는다)
 */

/**
 * 관리자 화면에 보일 구역 이름 — 기상청이 「전남…」 앞바다 5곳을 「전남광주…」로 이름만 바꿨다(2026-11-28, 코드·내부 이름 그대로).
 *   글자로 보이는 곳에만 쓴다. onclick·서버로 보내는 값은 내부 이름 그대로 둔다(특보 나무·구독 열쇠가 내부 이름이다).
 * 예: _zoneLabel('전남북부서해앞바다') → '전남광주북부서해앞바다' · _zoneLabel('부산앞바다') → '부산앞바다'
 * @param {string} z @returns {string} [연계] → js/core/zone_split.js displayName (사용자 2026-11-28 「고쳐」)
 */
function _zoneLabel(z) { return (window.ZoneSplit && window.ZoneSplit.displayName) ? window.ZoneSplit.displayName(z) : z; }

function _notifyAdminChange(reason) {
    try { document.dispatchEvent(new CustomEvent('seagnal-admin-change', { detail: { reason: reason } })); }
    catch (e) { console.warn('[admin] 관리자 상태 변경 알림 실패:', e && e.message); }
}

/** localStorage(영구) > sessionStorage(세션) 순으로 토큰 조회. 없으면 null. */
function getStoredAdminToken() {
    try {
        return localStorage.getItem(ADMIN_TOKEN_KEY) ||
               sessionStorage.getItem(ADMIN_TOKEN_KEY) || null;
    } catch (_) { return null; }
}

/**
 * 토큰 저장.
 * @param {string}  token   서버에서 받은 토큰
 * @param {boolean} persist true 면 localStorage(영구), false 면 sessionStorage(탭 단위)
 *
 * 양쪽 저장소를 먼저 비우고 한 쪽에만 저장 → 중복으로 옛 토큰이 남는 사고 방지.
 */
function saveAdminToken(token, persist) {
    try {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        if (persist) {
            localStorage.setItem(ADMIN_TOKEN_KEY, token);
        } else {
            sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
        }
    } catch (_) { /* private mode 등 — 조용히 무시 */ }
    _notifyAdminChange('login');
}

/** 양쪽 저장소에서 토큰 모두 제거 (만료/로그아웃) */
function clearAdminToken() {
    try {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch (_) { /* 무시 */ }
    _notifyAdminChange('logout');
}

/** adminAuthenticated 플래그 4개를 한꺼번에 설정. UI 가드용 */
function setAdminAuthState(authed) {
    adminAuthenticated.api = !!authed;
    adminAuthenticated.notice = !!authed;
    adminAuthenticated.promo = !!authed;
    adminAuthenticated.alert = !!authed;
}

// 원본 fetch 보존 (래퍼 안에서 호출 + 외부에서 비-admin 호출에 활용)
const _origFetch = window.fetch.bind(window);

/**
 * window.fetch 글로벌 래퍼.
 *
 * [동작]
 *   - URL 이 /api/admin/* 이고 예외(login, bypass-verify)가 아닐 때만 처리
 *     1) 저장된 토큰이 있으면 X-Admin-Token 헤더 첨부
 *     2) 응답이 401 이면 토큰을 즉시 무효화 + 인증 상태 해제
 *        → 다음 admin 작업 시 로그인 모달이 다시 뜸
 *   - 그 외 URL 은 손대지 않고 원본 fetch 그대로 호출 (회귀 위험 최소화)
 *
 * [멱등성]
 *   이 파일이 두 번 로드되어도(이론상) 같은 함수로 다시 감싸지 않도록
 *   _origFetch 는 모듈 스코프에 한 번만 캡처됨.
 */
window.fetch = function adminAwareFetch(input, init) {
    let url = '';
    try {
        if (typeof input === 'string') url = input;
        else if (input && typeof input.url === 'string') url = input.url;
    } catch (_) { /* 무시 */ }

    // /api/admin/* 외에, 관리자 전용으로 보호된 설문 백업/복구 라우트도 토큰 자동 첨부 대상.
    // ★2026-11-20 푸시 발송·발송 기록 주소도 관리자 확인을 받게 됐다(routes/push.js requireAdminOrInternal) —
    //   이름이 /api/admin/ 으로 시작하지 않아 여기서 따로 고른다. 조회(GET /api/push-history)에 붙어도 해가 없다.
    const isPushAdminApi = url.indexOf('/api/push-custom') !== -1 || url.indexOf('/api/push-typhoon') !== -1 || url.indexOf('/api/push-history') !== -1;
    // ★2026-12-06 routes/content.js 의 쓰기 주소가 전부 관리자 확인을 받게 됐다(requireContentAdmin):
    //   게시글 /api/promo · 팝업 공지 /api/notice(s) · 게시판 종류 /api/boards · 파일 올리기 /api/upload(-file).
    //   읽기(GET — 목록·글·사진·공지 확인)는 누구나 보는 길이라 붙이지 않는다: POST·DELETE 이고, 주소가 정확히
    //   그 이름이거나 그 아래 한 칸(/api/promo/<글 id> · /api/notice/<id> · /api/boards/reorder)일 때만.
    //   공지 옛 주소는 CONFIG.NOTICE_API_URL = 'api/notice'(앞 빗금 없음)라 앞 빗금 없이 시작하는 것도 받는다.
    //   [연계] notice/board/promo.js savePromoPost·deletePromoPost·handleFileUpload · admin/admin_collect.js · admin/admin_trigger.js
    const method = String((init && init.method) || (input && typeof input === 'object' && input.method) || 'GET').toUpperCase();
    //   열쇠가 밖으로 새지 않게: 우리 서버로 가는 요청일 때만(상대 주소이거나 지금 화면과 같은 출처), 그리고 ?뒤·#뒤가 아니라
    //   주소의 경로만 보고 고른다(예: 남의 서버 https://x/api/upload · /api/other?next=/api/upload 에는 안 붙음) — 독립 검토 지적.
    const sameOrigin = !/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(url) || url.indexOf(window.location.origin + '/') === 0;
    const isContentWriteApi = (method === 'POST' || method === 'DELETE') && sameOrigin && /(?:^|\/)api\/(?:promo|notices?|boards|upload|upload-file)(?:\/[^\/]+)?$/.test(url.split(/[?#]/)[0]);
    // ★2026-12-07 제보·댓글 신고·차단 주소 중 관리자만 쓰는 것이 관리자 확인을 받게 됐다(routes/report.js · comment_report.js).
    //   사용자가 쓰는 길(제보 접수·내 제보·차단 여부 확인·건수)에도 붙지만, 그 길은 열쇠를 보지 않아 해가 없다.
    // ★2026-12-08 「관리자와 대화」(/api/admin-chat/…) 도 같은 줄에 넣었다 — 대화 목록·대화방·답장·종료·건수는 관리자 열쇠가 있어야 한다(routes/admin_chat.js).
    const isReportAdminApi = sameOrigin && /(?:^|\/)api\/(?:reports|comment-reports|blocks|admin-chat)(?:\/|$)/.test(url.split(/[?#]/)[0]);
    // ★2026-12-08 댓글(/api/comments · /api/comments/…)도 관리자 열쇠로 관리자를 가린다(routes/comment.js isAdminRequest) —
    //   지운 댓글 원문 보기(?admin=true)·남의 댓글 고치기·지우기·영구 삭제·「관리자」 배지 글쓰기는 열쇠가 맞을 때만 된다.
    //   열쇠는 관리자 기기에만 저장돼 있으므로 모든 댓글 요청에 붙여도 사용자에게는 해가 없다(서버는 열쇠가 없으면 일반 사용자로 처리).
    //   경로가 정확히 /api/comments 이거나 그 아래일 때만(예: /api/comments-x · /api/other?next=/api/comments · 남의 서버에는 안 붙음).
    //   [연계] notice/comments/promo_comment3.js(등록·수정·삭제·영구 삭제) · promo_comment4.js(답글·원문 보기) · promo_comment5.js(목록) · admin_report.js(신고 처리 댓글 삭제)
    const isCommentApi = sameOrigin && /(?:^|\/)api\/comments(?:\/|$)/.test(url.split(/[?#]/)[0]);
    // ★2026-12-08 설문 관리 주소(만들기·고치기·지우기·마감·복제·응답 보기·CSV — routes/survey.js)도 관리자 열쇠를 받게 됐다 —
    //   응답 보기에 응답자마다의 기기 번호가 들어 있어 누구나 모을 수 있었기 때문이다(기기 번호는 「관리자와 대화」 방을 여는 데 쓰인다).
    //   사용자가 쓰는 길(GET /api/surveys/active · POST /api/surveys/<id>/respond · 목록)에도 붙지만, 열쇠는 관리자 기기에만 있고
    //   그 길은 열쇠를 보지 않아 401 을 돌려주지 않는다 — 그래서 아래 「401 이면 로그아웃」이 사용자 설문 때문에 일어나지 않는다.
    //   경로가 정확히 /api/surveys 이거나 그 아래일 때만(예: /api/surveysx · /api/other?next=/api/surveys · 남의 서버에는 안 붙음).
    //   [연계] admin/admin_survey.js(설문 관리 탭 전부 · CSV 받기) · engagement/survey_user.js(사용자 팝업)
    const isSurveyApi = sameOrigin && /(?:^|\/)api\/surveys(?:\/|$)/.test(url.split(/[?#]/)[0]);
    // ★2026-12-14 통계 조회 주소도 관리자 열쇠를 받게 됐다 — 방문자·기능 사용·직군(routes/stats.js · usage.js /api/stats/…),
    //   푸시 누적·구독자 통계·구독자 추이·구독 사건(routes/push.js /api/push-counter · /api/push-subscriber-stats · /api/subscriber-history · /api/subscriber-events).
    //   누구나 읽을 수 있던 것을 막았다. 부르는 곳은 전부 관리자 화면이다(admin.js · admin_collect.js · push/alert_push.js).
    //   경로가 정확히 그 이름이거나 그 아래일 때만(예: /api/statsx · /api/other?next=/api/stats · 남의 서버에는 안 붙음).
    //   사용자가 쓰는 /api/visit · /api/usage 는 이 줄에 걸리지 않는다(열쇠를 보지 않는 길이다).
    const isStatsAdminApi = sameOrigin && /(?:^|\/)api\/(?:stats|push-counter|push-subscriber-stats|subscriber-history|subscriber-events)(?:\/|$)/.test(url.split(/[?#]/)[0]);
    const isAdminApi = url.indexOf('/api/admin/') !== -1 || url.indexOf('/api/surveys/backup/') !== -1 || isPushAdminApi || isContentWriteApi || isReportAdminApi || isCommentApi || isSurveyApi || isStatsAdminApi;
    const isExempt = isAdminApi && (
        url.indexOf('/api/admin/login') !== -1 ||
        url.indexOf('/api/admin/maintenance-bypass-verify') !== -1
    );
    const shouldAttachToken = isAdminApi && !isExempt;

    if (shouldAttachToken) {
        const token = getStoredAdminToken();
        if (token) {
            init = init || {};
            // Headers 객체로 변환 (init.headers 가 plain object/Headers/배열 모두 가능)
            const headers = new Headers(init.headers || {});
            headers.set('X-Admin-Token', token);
            init.headers = headers;
        }
    }

    const promise = _origFetch(input, init);

    if (shouldAttachToken) {
        return promise.then(function (res) {
            if (res && res.status === 401) {
                // 토큰 만료 또는 무효 — 정리. 다음 admin 작업 시 로그인 모달 표시됨.
                clearAdminToken();
                setAdminAuthState(false);
                console.warn('[admin] 인증 만료/무효 — 다시 로그인이 필요합니다.');
            }
            return res;
        });
    }
    return promise;
};

// ============================================================================
// [Phase 4-B] 페이지 로드 시 저장된 토큰 복원
// ============================================================================
//   토큰 자체의 유효성은 첫 API 호출에서 확인됨 (401 받으면 fetch 래퍼가 정리).
//   네트워크 없이 즉시 UI 상태 복원 → 자동 로그인 UX.
(function _restoreAdminAuthOnLoad() {
    if (getStoredAdminToken()) {
        setAdminAuthState(true);
    }
})();

// 1. 통합 로그인 모달 (Mode: 'api' | 'notice' | 'promo')
window.showUnifiedLoginModal = function (mode, title, icon) {
    const existing = document.getElementById('unified-admin-login-modal');
    if (existing) existing.remove();

    const iconColor = mode === 'api' ? '#4fc3f7' : (mode === 'notice' ? '#ffd54f' : (mode === 'promo' ? '#ff7043' : '#ef5350'));

    const modal = document.createElement('div');
    modal.id = 'unified-admin-login-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,0.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;animation:fadeIn 0.2s ease-out;';

    modal.innerHTML = `
        <div style="background:#1e2435;border-radius:12px;padding:20px;max-width:320px;width:90%;text-align:center;box-shadow:0 10px 25px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.08);">
            <h3 style="color:#fff;margin:0 0 15px;font-size:1.1rem;display:flex;align-items:center;justify-content:center;gap:8px;">
                <i class="fa-solid ${icon}" style="color:${iconColor};"></i>${title}
            </h3>
            <input type="password" id="unified-admin-password" placeholder="관리자 비밀번호"
                   style="width:100%;padding:12px;border:1px solid rgba(255,255,255,0.1);border-radius:8px;background:rgba(0,0,0,0.3);color:#fff;font-size:1rem;box-sizing:border-box;margin-bottom:10px;outline:none;text-align:center;">
            <div style="font-size:0.78rem;color:#788;margin:0 0 15px;">로그인하면 이 기기에 30일간 유지됩니다.</div>
            <div style="display:flex;gap:10px;">
                <button onclick="document.getElementById('unified-admin-login-modal').remove();"
                        style="flex:1;padding:10px;background:rgba(255,255,255,0.05);border:none;border-radius:6px;color:#aaa;cursor:pointer;transition:background 0.2s;">취소</button>
                <button onclick="verifyUnifiedAdminPassword('${mode}');"
                        style="flex:1;padding:10px;background:linear-gradient(135deg,${iconColor},${iconColor}cc);border:none;border-radius:6px;color:#1a1f2e;font-weight:600;cursor:pointer;box-shadow:0 4px 12px ${iconColor}33;">확인</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // 엔터키 지원
    setTimeout(() => {
        const input = document.getElementById('unified-admin-password');
        if (input) {
            input.focus();
            input.onkeydown = (e) => {
                if (e.key === 'Enter') verifyUnifiedAdminPassword(mode);
            };
        }
    }, 100);
};

/**
 * [Phase 4-B] 관리자 비밀번호 검증 — 서버에 위임 (보안 강화)
 *
 * 기존: 클라이언트에서 if (password === '하드코딩') 직접 비교
 *        → 소스 보기로 비번 노출, 서버 admin API 도 무방비
 * 변경: 비밀번호를 서버 POST /api/admin/login 에 보내 검증
 *        → 서버는 .env 의 ADMIN_PASSWORD 와 timingSafeEqual 비교
 *        → 성공 시 토큰 발급 → 클라이언트 저장 → 이후 모든 admin API 호출에 첨부
 *
 * 체크박스 "비밀번호 저장" 켜져 있으면:
 *   - 서버에 longTerm=true 로 요청 → 30일 만료 토큰
 *   - localStorage 에 저장 (브라우저 닫아도 유지)
 * 체크 꺼져 있으면:
 *   - longTerm=false → 24시간 만료 토큰
 *   - sessionStorage 에 저장 (탭 닫으면 사라짐)
 */
window.verifyUnifiedAdminPassword = async function (mode) {
    const input = document.getElementById('unified-admin-password');
    if (!input) return;

    const password = input.value;
    // 항상 30일 지속 토큰으로 발급(체크박스와 무관) — 관리자 검토센터를 매번
    // 재로그인 없이 쓰기 위함(사용자 확정 2026-07-20). 비밀번호 자체는 여전히 필요.
    const longTerm = true;

    try {
        // [중요] 원본 fetch 사용 — fetch 래퍼는 login URL 예외 처리하지만
        //        명시적으로 _origFetch 를 써서 어떤 환경에서도 헤더 첨부 시도 0 보장.
        const res = await _origFetch('/api/admin/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password, longTerm })
        });

        if (!res.ok) {
            // 서버가 401 또는 기타 에러 — 사용자에겐 동일 메시지 (정보 누출 방지)
            alert('비밀번호가 일치하지 않습니다.');
            input.value = '';
            input.focus();
            return;
        }

        const data = await res.json();
        if (!data || !data.token) {
            alert('서버 응답이 올바르지 않습니다. 잠시 후 다시 시도하세요.');
            return;
        }

        // 토큰 저장 + 인증 상태 표시
        saveAdminToken(data.token, longTerm);
        setAdminAuthState(true);

        document.getElementById('unified-admin-login-modal').remove();

        // 통합 관리자 모달 호출 (인증된 모드로 시작)
        showUnifiedAdminModal(mode);
    } catch (e) {
        // 네트워크 오류 등 — 사용자에게 친근한 메시지
        alert('서버와 통신할 수 없습니다. 인터넷 연결을 확인하세요.');
        console.error('[admin] 로그인 실패:', e && e.message);
        input.value = '';
        input.focus();
    }
};

// 1-1. 관리자 모드 토글 (localStorage 영구 저장)
window._toggleAdminMode = function (checked) {
    if (checked) {
        localStorage.setItem('seagnal_admin_mode', 'true');
        // 제보 뱃지 즉시 업데이트
        if (typeof updateReportBadge === 'function') updateReportBadge();
    } else {
        localStorage.removeItem('seagnal_admin_mode');
        // 뱃지 숨기기
        const badge = document.getElementById('report-badge');
        if (badge) badge.style.display = 'none';
        // 테스트 모드 상태 초기화 및 장부 정리
        window._atmTestMode = false;
        fetch('/api/admin/test-cleanup', { method: 'POST' }).catch(() => {});
    }
    _notifyAdminChange('mode');
};

// ============================================================================
// 1-2. 관리자 기기 등록/해제 (관리자 전용 푸시 알림 수신 기기 관리)
// ============================================================================
// 기존 subscriptions.json(일반 사용자 구독)과 완전 별도로 admin_devices.json 사용.
// 등록하면: 수집 오류, 검토 필요 통보문 발생 시 이 기기로 푸시 알림을 받음.
// 해제하면: 더 이상 관리자 푸시 알림을 받지 않음.

/** 현재 기기의 FCM 토큰 가져오기 (localStorage에 저장되어 있음) */
function _getDeviceToken() {
    return localStorage.getItem('push_token') || null;
}

/** 관리자 기기 등록 상태를 서버에서 조회하여 버튼 UI 갱신 */
window._checkAdminDeviceStatus = async function () {
    const token = _getDeviceToken();
    const registerBtn = document.getElementById('btn-admin-register');
    const unregisterBtn = document.getElementById('btn-admin-unregister');
    if (!registerBtn || !unregisterBtn) return;

    if (!token) {
        // 토큰이 없으면 등록 불가 (앱이 아닌 PC 브라우저 등)
        registerBtn.style.display = 'none';
        unregisterBtn.style.display = 'none';
        return;
    }

    try {
        const res = await fetch(`/api/admin/device-status?token=${encodeURIComponent(token)}`);
        const data = await res.json();
        if (data.registered) {
            // 이미 등록됨 → 등록 버튼 비활성화, 해제 버튼 활성화
            registerBtn.style.background = '#334155';
            registerBtn.style.color = '#64748b';
            registerBtn.innerHTML = '<i class="fa-solid fa-check"></i> 등록됨';
            registerBtn.disabled = true;
            unregisterBtn.style.background = '#ef4444';
            unregisterBtn.disabled = false;
        } else {
            // 미등록 → 등록 버튼 활성화, 해제 버튼 비활성화
            registerBtn.style.background = '#3b82f6';
            registerBtn.style.color = '#fff';
            registerBtn.innerHTML = '<i class="fa-solid fa-mobile-screen"></i> 등록';
            registerBtn.disabled = false;
            unregisterBtn.style.background = '#334155';
            unregisterBtn.style.color = '#64748b';
            unregisterBtn.disabled = true;
        }
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). 단추가 **직전 상태 그대로** 남는다 —
        //   「등록됨/해제됨」 표시가 **실제와 다를 수 있다.**
        console.warn('[관리자] 기기 등록 상태 조회 실패 — 단추 표시가 실제와 다를 수 있다:', e && e.message);
        // 네트워크 오류 시 기본 상태 유지
    }
};

/** [등록] 버튼 클릭 → 현재 기기를 관리자 푸시 대상으로 등록 */
window._registerAdminDevice = async function () {
    const token = _getDeviceToken();
    if (!token) {
        alert('푸시 토큰을 찾을 수 없습니다.\n앱에서 알림 권한을 허용한 후 다시 시도해주세요.');
        return;
    }
    try {
        const res = await fetch('/api/admin/register-device', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });
        const data = await res.json();
        if (data.success) {
            alert(data.alreadyRegistered ? '이미 등록된 기기입니다.' : '관리자 기기 등록 완료!\n수집 오류 발생 시 이 기기로 푸시 알림을 받습니다.');
            _checkAdminDeviceStatus(); // 버튼 상태 갱신
            _notifyAdminChange('device');
        } else {
            alert('등록 실패: ' + (data.error || '알 수 없는 오류'));
        }
    } catch (e) {
        alert('등록 요청 실패: ' + e.message);
    }
};

/** [해제] 버튼 클릭 → 현재 기기를 관리자 푸시 대상에서 제거 */
window._unregisterAdminDevice = async function () {
    const token = _getDeviceToken();
    if (!token) return;
    if (!confirm('관리자 알림 수신을 해제하시겠습니까?')) return;
    try {
        const res = await fetch('/api/admin/unregister-device', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });
        const data = await res.json();
        if (data.success) {
            alert('관리자 기기 해제 완료');
            _checkAdminDeviceStatus(); // 버튼 상태 갱신
            _notifyAdminChange('device');
        }
    } catch (e) {
        alert('해제 요청 실패: ' + e.message);
    }
};

// 2-0. 관리자 접속 시 알림 팝업 (검토 필요 + 수집 실패 통합)
window.showCollectFailureAlert = async function () {
    try {
        // 검토 필요 + 수집 실패 병렬 조회
        const [failRes, reviewRes] = await Promise.all([
            fetch('/api/admin/collect-failures'),
            fetch('/api/admin/review-needed')
        ]);
        let failures = [];
        let reviews = [];
        if (failRes.ok) failures = await failRes.json();
        if (reviewRes.ok) reviews = await reviewRes.json();

        // 미확인 검토 필요 항목만 필터
        const pendingReviews = (reviews || []).filter(r => !r.acknowledged);
        // 둘 다 없으면 팝업 표시하지 않음
        if ((!failures || failures.length === 0) && pendingReviews.length === 0) return;

        const old = document.getElementById('collect-failure-popup');
        if (old) old.remove();

        const popup = document.createElement('div');
        popup.id = 'collect-failure-popup';
        popup.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10002;display:flex;align-items:center;justify-content:center;animation:fadeIn 0.2s;';
        popup.onclick = (e) => { if (e.target === popup) popup.remove(); };

        let contentHtml = '';
        const totalCount = pendingReviews.length + (failures ? failures.length : 0);

        // ── 검토 필요 섹션 (오렌지) ──
        if (pendingReviews.length > 0) {
            const reviewRows = pendingReviews.map(r => {
                const time = r.detectedAt ? new Date(r.detectedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '';
                const preview = (r.referenceText || '').substring(0, 60) + ((r.referenceText || '').length > 60 ? '...' : '');
                return `<div style="display:flex;align-items:flex-start;gap:8px;padding:10px 14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:8px;margin-bottom:6px;">
                    <i class="fa-solid fa-magnifying-glass" style="color:#f59e0b;flex-shrink:0;margin-top:2px;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="color:#fcd34d;font-size:0.85rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.title || r.reportId}</div>
                        <div style="color:#d4a276;font-size:0.72rem;margin-top:2px;">${preview}</div>
                        <div style="color:#94a3b8;font-size:0.68rem;margin-top:2px;">${time}</div>
                    </div>
                </div>`;
            }).join('');
            contentHtml += `
                <div style="margin-bottom:10px;color:#fcd34d;font-size:0.85rem;font-weight:600;">
                    <i class="fa-solid fa-magnifying-glass"></i> 검토 필요 ${pendingReviews.length}건
                </div>
                ${reviewRows}`;
        }

        // ── 수집 실패 섹션 (빨간) ──
        if (failures && failures.length > 0) {
            const failRows = failures.map(f => {
                const time = f.failedAt ? new Date(f.failedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '';
                return `<div style="display:flex;align-items:center;gap:8px;padding:10px 14px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.2);border-radius:8px;margin-bottom:6px;">
                    <i class="fa-solid fa-circle-xmark" style="color:#ef4444;flex-shrink:0;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="color:#fca5a5;font-size:0.85rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${f.title || f.reportId}</div>
                        <div style="color:#94a3b8;font-size:0.7rem;margin-top:2px;">${f.reportId} · ${f.retriesUsed || 5}회 시도 · ${time}</div>
                        <div style="color:#f87171;font-size:0.72rem;margin-top:2px;">${f.error || ''}</div>
                    </div>
                </div>`;
            }).join('');
            if (pendingReviews.length > 0) contentHtml += '<div style="border-top:1px solid rgba(255,255,255,0.08);margin:10px 0;"></div>';
            contentHtml += `
                <div style="margin-bottom:10px;color:#fca5a5;font-size:0.85rem;font-weight:600;">
                    <i class="fa-solid fa-triangle-exclamation"></i> 수집 실패 ${failures.length}건
                </div>
                ${failRows}`;
        }

        // 팝업 테두리 색상: 검토 필요만 있으면 오렌지, 수집 실패 포함 시 빨강
        const borderColor = failures && failures.length > 0 ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.3)';
        const shadowColor = failures && failures.length > 0 ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)';
        const headerIcon = failures && failures.length > 0 ? 'fa-triangle-exclamation' : 'fa-magnifying-glass';
        const headerColor = failures && failures.length > 0 ? '#ef4444' : '#f59e0b';

        popup.innerHTML = `
            <div style="background:#1e293b;border-radius:14px;width:90%;max-width:500px;max-height:80vh;overflow:hidden;display:flex;flex-direction:column;border:1px solid ${borderColor};box-shadow:0 0 30px ${shadowColor};">
                <div style="padding:16px 20px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;gap:10px;">
                    <i class="fa-solid ${headerIcon}" style="color:${headerColor};font-size:1.2rem;"></i>
                    <div style="flex:1;">
                        <h4 style="margin:0;color:#fff;font-size:1rem;">관리자 확인 필요 ${totalCount}건</h4>
                        <div style="color:#94a3b8;font-size:0.75rem;margin-top:2px;">관리자 센터 → 특보 알림 → 특보 수집 오류 탭에서 상세 확인</div>
                    </div>
                    <button onclick="document.getElementById('collect-failure-popup').remove()" style="background:none;border:none;color:#94a3b8;font-size:1.3rem;cursor:pointer;">&times;</button>
                </div>
                <div style="padding:14px 18px;overflow-y:auto;flex:1;">${contentHtml}</div>
                <div style="padding:12px 18px;border-top:1px solid rgba(255,255,255,0.1);display:flex;gap:10px;justify-content:flex-end;">
                    <button onclick="clearCollectFailures()" style="padding:8px 16px;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600;">
                        <i class="fa-solid fa-check"></i> 전체 확인
                    </button>
                    <button onclick="document.getElementById('collect-failure-popup').remove()" style="padding:8px 16px;background:rgba(255,255,255,0.1);color:#e2e8f0;border:none;border-radius:8px;cursor:pointer;font-size:0.85rem;">닫기</button>
                </div>
            </div>`;
        document.body.appendChild(popup);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **수집 실패 목록 창이 아예 안 뜬다** —
        //   「실패한 것이 없다」와 겉으로 똑같다.
        console.warn('[관리자] 수집 실패 목록 창을 못 띄웠다 — 「실패 없음」과 구분이 안 된다:', e && e.message);
    }
};

// 실패 기록 삭제 + 검토 항목 전체 확인완료 및 팝업 닫기
window.clearCollectFailures = async function () {
    try {
        // 수집 실패 삭제 + 검토 필요 전체 확인완료 병렬 처리
        await Promise.all([
            fetch('/api/admin/collect-failures', { method: 'DELETE' }),
            fetch('/api/admin/review-needed/acknowledge-all', { method: 'POST' })
        ]);
        const popup = document.getElementById('collect-failure-popup');
        if (popup) popup.remove();
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **창은 닫히는데 서버에는 안 지워졌을 수 있다** —
        //   운영자는 지운 줄 알고, 다음에 그대로 다시 뜬다.
        console.warn('[관리자] 수집 실패 기록 비우기 실패 — 창만 닫히고 서버엔 남는다:', e && e.message);
    }
};

// 2. 통합 관리자 모달 메인
window.showUnifiedAdminModal = function (initialTab = 'alert') {
    const existing = document.getElementById('unified-admin-modal');
    if (existing) existing.remove();

    // 관리자 센터 상단 메인 탭 목록 (탭 클릭 시 switchUnifiedAdminTab()에서 분기)
    const tabs = [
        // [종합 통계] 기존 '이용자 현황' 탭을 대체. 내부에 [이용자 현황][사용량 통계] 하위탭.
        { id: 'stats', name: '종합 통계', icon: 'fa-chart-line' },
        { id: 'alert', name: '특보 관리', icon: 'fa-tower-broadcast' },
        { id: 'api', name: 'API 설정', icon: 'fa-server' },
        { id: 'notice', name: '공지 팝업', icon: 'fa-bell' },
        { id: 'promo', name: '게시판 관리', icon: 'fa-bullhorn' },
        { id: 'survey', name: '설문조사', icon: 'fa-clipboard-list' },
        { id: 'report', name: '대화·신고', icon: 'fa-envelope' },
        { id: 'block', name: '차단 관리', icon: 'fa-ban' },
        { id: 'maintenance', name: '점검', icon: 'fa-wrench' },
        { id: 'version', name: '버전 관리', icon: 'fa-code-branch' },
        // [저장소] 서버 디스크(Fly 볼륨)·Cloudinary·Google Cloud Storage — 2026-11-15 「외부 저장소」에서 이름 바꿈(서버 디스크 80% 이상이면 N 뱃지)
        { id: 'storage', name: '저장소', icon: 'fa-database' },
        { id: 'ai', name: 'AI', icon: 'fa-robot' },
        { id: 'locstatus', name: '위치 기반', icon: 'fa-location-dot' },
        { id: 'zone-editor', name: '구역 편집', icon: 'fa-draw-polygon' },
        // [조석] 다음 해 조석 1년치 수집·검토 세션(2026-11-29 사용자 시안 — admin_tide_year.js · 서버 routes/tide_year.js)
        { id: 'tide', name: '조석', icon: 'fa-water' }
    ];

    const modal = document.createElement('div');
    modal.id = 'unified-admin-modal';

    const isAdminMode = localStorage.getItem('seagnal_admin_mode') === 'true';

    modal.innerHTML = `
        <div class="unified-admin-wrapper">
            <div class="unified-admin-header">
                <h3><i class="fa-solid fa-user-shield"></i> SEAGNAL 통합 관리자 센터</h3>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                    <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-size:0.7rem;color:#94a3b8;" title="앱 종료 후에도 관리자 모드 유지">
                        <input type="checkbox" id="admin-mode-toggle" ${isAdminMode ? 'checked' : ''} onchange="window._toggleAdminMode(this.checked)"
                               style="width:14px;height:14px;accent-color:#3b82f6;">
                        <span>관리자 모드</span>
                    </label>
                    <!-- [관리자 기기 등록] 이 기기로 수집 오류/검토 필요 푸시 알림을 받을지 설정 -->
                    <div id="admin-device-btns" style="display:flex;gap:4px;">
                        <button id="btn-admin-register" onclick="window._registerAdminDevice()" style="padding:3px 8px;background:#3b82f6;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:0.65rem;font-weight:600;" title="이 기기를 관리자 알림 수신 기기로 등록">
                            <i class="fa-solid fa-mobile-screen"></i> 등록
                        </button>
                        <button id="btn-admin-unregister" onclick="window._unregisterAdminDevice()" style="padding:3px 8px;background:#64748b;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:0.65rem;font-weight:600;" title="이 기기의 관리자 알림 수신 해제">
                            <i class="fa-solid fa-bell-slash"></i> 해제
                        </button>
                    </div>
                    <button class="unified-admin-close" onclick="if(window.PopupStack)window.PopupStack.remove('unified-admin-modal'); if(typeof clearErrorListAutoRefresh==='function'){clearErrorListAutoRefresh();} document.getElementById('unified-admin-modal').remove();">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
            
            <div class="unified-admin-main-tabs">
                ${tabs.map(t => t.id === 'zone-editor' ? `
                    <button class="admin-main-tab" onclick="window.open('/admin_zone_editor.html', '_blank')">
                        <i class="fa-solid ${t.icon}"></i>
                        <span>${t.name}</span>
                        <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.7em;opacity:0.6;margin-left:4px;"></i>
                    </button>
                ` : `
                    <button class="admin-main-tab" data-tab="${t.id}" onclick="switchUnifiedAdminTab('${t.id}')">
                        <i class="fa-solid ${t.icon}"></i>
                        <span>${t.name}</span>
                    </button>
                `).join('')}
            </div>

            <div class="unified-admin-body" id="unified-admin-body">
                <!-- 콘텐츠가 여기에 렌더링됨 -->
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    // [뒤로가기] 통합 관리자 센터를 PopupStack 에 등록 → 휴대폰 하드웨어 뒤로가기로 닫힘(앱 종료 방지).
    if (window.PopupStack) {
        window.PopupStack.push('unified-admin-modal', function () {
            var m = document.getElementById('unified-admin-modal');
            if (m) {
                try { if (typeof clearErrorListAutoRefresh === 'function') clearErrorListAutoRefresh(); } catch (e) { /* 다른 화면의 자동 새로고침을 끄는 일이다 — 그 화면이 안 떠 있으면 끌 것도 없다 */ }
                m.remove();
            }
        });
    }

    // [관리자 기기 등록 상태 확인] 현재 기기가 관리자로 등록되어 있는지 서버에서 조회하여 버튼 상태 갱신
    _checkAdminDeviceStatus();

    // 초기 탭 활성화
    switchUnifiedAdminTab(initialTab);

    // [저장소 N 뱃지] 서버 디스크가 80% 이상이면 「저장소」 탭에 N (admin_collect.js refreshStorageBadge — 2026-11-15)
    if (typeof refreshStorageBadge === 'function') refreshStorageBadge();
    // [조석 N 뱃지] 사람이 볼 일(세션 연결 미설정·검토 실패·사용자 결정 필요·진전 없음)이 있으면 (admin_tide_year.js)
    if (typeof refreshTideYearBadge === 'function') refreshTideYearBadge();

    // [v7 정리] 수집 실패 팝업 제거 — 오류 로그 탭에서 의심 사례 결정 UI 로 대체.
    //   (의심 사례 push 가 별도로 발사되므로 별도 팝업 불필요)
};

window.switchUnifiedAdminTab = function (tabId) {
    // [하위호환] 구버전의 'users' 탭 참조 → 'stats'(종합 통계) 로 정규화.
    if (tabId === 'users') tabId = 'stats';
    // 탭 버튼 스타일 업데이트
    document.querySelectorAll('.admin-main-tab').forEach(btn => {
        if (btn.dataset.tab === tabId) {
            btn.classList.add('active');
            // 휴대폰에서는 메뉴가 한 줄이라 옆으로 밀린다 — 고른 메뉴가 화면 밖에 있으면 보이는 곳으로 당겨 온다.
            try { btn.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* 옛 브라우저는 그냥 둔다 — 손으로 밀면 된다 */ }
        }
        else btn.classList.remove('active');
    });

    const body = document.getElementById('unified-admin-body');
    if (!body) return;

    // [AI 챗봇 전체화면] 메인 탭을 옮기면 일단 해제한다 — AI 탭이면 switchAiSubTab 이 곧바로 다시 붙인다.
    const _modal = document.getElementById('unified-admin-modal');
    if (_modal) _modal.classList.remove('admin-fullscreen');

    // 기존 내용 비우기
    body.innerHTML = `
        <div style="text-align:center;padding:100px;color:#64748b;">
            <i class="fa-solid fa-circle-notch fa-spin fa-2x"></i>
            <p style="margin-top:15px;font-weight:600;">데이터를 불러오는 중...</p>
        </div>
    `;

    // 탭별 콘텐츠 렌더링
    setTimeout(async () => {
        if (tabId === 'stats' || tabId === 'users') {
            // [종합 통계] 'users'(구버전 참조) 하위호환: stats 로 위임.
            //   내부에서 [이용자 현황][사용량 통계] 하위탭을 렌더하며, 기본은 이용자 현황.
            renderUnifiedComprehensiveStats(body);
        } else if (tabId === 'alert') {
            renderUnifiedAlertContent(body);
        } else if (tabId === 'api') {
            renderUnifiedApiContent(body);
        } else if (tabId === 'notice') {
            renderUnifiedNoticeContent(body);
        } else if (tabId === 'promo') {
            renderUnifiedPromoContent(body);
        } else if (tabId === 'survey') {
            renderUnifiedSurveyContent(body);
        } else if (tabId === 'report') {
            if (typeof renderUnifiedReportContent === 'function') renderUnifiedReportContent(body);
        } else if (tabId === 'block') {
            if (typeof renderUnifiedBlockContent === 'function') renderUnifiedBlockContent(body);
        } else if (tabId === 'maintenance') {
            renderUnifiedMaintenanceContent(body);
        } else if (tabId === 'version') {
            renderUnifiedVersionContent(body);
        } else if (tabId === 'storage') {
            // 저장소 탭 (서버 디스크 · Cloudinary · Google Cloud Storage 사용량)
            // → admin_collect.js의 renderUnifiedStorageContent()에서 렌더링
            renderUnifiedStorageContent(body);
        } else if (tabId === 'tide') {
            // [조석] 다음 해 조석 1년치 수집 게이지·검토 하위 탭 (js/admin/admin_tide_year.js)
            if (typeof renderTideYearTab === 'function') renderTideYearTab(body);
            else body.innerHTML = '<div style="padding:20px;color:#fca5a5;">조석 모듈(admin_tide_year.js)이 로드되지 않았습니다.</div>';
        } else if (tabId === 'ai') {
            renderUnifiedAiTab(body);
        } else if (tabId === 'locstatus') {
            // [위치 기반] 이 기기가 수집·저장한 최신 GPS 위치 + 해상/육상 + 지도 팝업 (js/admin_location_status.js)
            if (typeof renderLocationStatusTab === 'function') renderLocationStatusTab(body);
            else body.innerHTML = '<div style="padding:20px;color:#fca5a5;">위치 기반 모듈(admin_location_status.js)이 로드되지 않았습니다.</div>';
        } else if (tabId === 'zone-editor') {
            // [구역 편집] 이제 모달 탭이 아니라 /admin_zone_editor.html 새 창 링크(위 탭 버튼에서
            // window.open 으로 처리) — 여기 도달할 일은 없지만 방어적으로 안내만 표시
            body.innerHTML = '<div style="padding:20px;color:#94a3b8;">구역 편집은 새 창(/admin_zone_editor.html)에서 엽니다.</div>';
        }
    }, 100);
};

// ============================================================================
// AI 탭 — Gemini 호출량 + AI 비서 테스트 호출 + 위치 권한
// ----------------------------------------------------------------------------
//  보안: 이 탭은 관리자만 진입 가능. AI 도구는 공개/사용자 데이터 한정이며
//        관리자 기능에는 접근하지 않는다(서버 측 도구 카탈로그에서 제외됨).
// ============================================================================
// AI 탭 호스트 — [AI 사용량] / [AI 챗봇] / [AI 브리핑] / [AI 모델 설정] 하위탭(「테스트」는 2026-11-03 삭제). 시연 탭과 동일한 하위탭 패턴.
//   「AI 비서」 하위탭은 2026-12-07 삭제(사용자 「AI 비서 안씀 없애도됌」) — 그 안에 있던 Gemini 호출량·위치 권한 상자만 「AI 사용량」으로 남겼다.
//   「AI 브리핑」(2026-10-16, 설계서 §11.6 결정 16 — U61 「사고 분석·예측」 이름 대체)은 admin_station_briefing.js 가 그린다.
//   「AI 사고예측(오류현황)」은 2026-10-15 사용자 결정으로 점검 → 데이터 수집현황 아래로 옮겼다
//   (원문 「빠져서 점검 탭 아래로 가는게 맞음」) — renderDataCollectionTab(admin_data_status.js).
async function renderUnifiedAiTab(container) {
    var saved = 'usage';
    try { saved = localStorage.getItem('seagnal_ai_subtab') || 'usage'; } catch (e) { /* noop */ }
    var mkTabBtn = function (id, label) {
        return '<button data-aisub="' + id + '" onclick="switchAiSubTab(\'' + id + '\')" '
            + 'style="padding:8px 16px;border:none;border-radius:8px;background:transparent;color:#94a3b8;'
            + 'font-weight:700;cursor:pointer;font-size:0.86rem;">' + label + '</button>';
    };
    container.innerHTML =
        '<div id="ai-subtab-bar" style="display:flex;gap:6px;margin-bottom:14px;'
        + 'border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:8px;">'
        + mkTabBtn('usage', 'AI 사용량') + mkTabBtn('chatbot', 'AI 챗봇') + mkTabBtn('briefing', 'AI 브리핑') + mkTabBtn('bulletinAi', 'AI 모델 설정')
        + '</div>'
        + '<div id="ai-subtab-body"></div>';
    // 「테스트」 하위탭은 2026-11-03 삭제(사용자 「테스트 하위 탭은 이제 더이상 쓰지 않아 삭제 필요」) — 저장값이 'test'·'assistant'(옛 AI 비서) 면 AI 사용량으로.
    switchAiSubTab(['chatbot', 'briefing', 'bulletinAi'].includes(saved) ? saved : 'usage');
}

window.switchAiSubTab = function (which) {
    try { localStorage.setItem('seagnal_ai_subtab', which); } catch (e) { /* noop */ }
    var bar = document.getElementById('ai-subtab-bar');
    if (bar) bar.querySelectorAll('button[data-aisub]').forEach(function (b) {
        var on = b.dataset.aisub === which;
        b.style.background = on ? 'rgba(34,211,238,0.18)' : 'transparent';
        b.style.color = on ? '#67e8f9' : '#94a3b8';
    });
    var sub = document.getElementById('ai-subtab-body');
    if (!sub) return;
    // [AI 챗봇 전체화면] 챗봇 콘솔만 화면 가득. 다른 하위탭으로 돌아가면 종전 크기로 되돌린다.
    //   (모달 폭은 style.css 의 `#unified-admin-modal.admin-fullscreen` 이 정한다)
    var _m = document.getElementById('unified-admin-modal');
    if (_m) _m.classList.toggle('admin-fullscreen', which === 'chatbot');
    if (which === 'briefing') {
        // [AI 브리핑] 연안 안전 브리핑(종전 「활동지점 안전 브리핑」) — 상태·오류·정시 판 기록·설정(AI 분석 켜기/끄기·노출 범위·묶음 단위·바뀐 곳만)·지금 다시 만들기·관할 미리보기
        //   (AI 모델·순서는 「AI 모델 설정」 ④ 연안 안전 브리핑 — 설계서 §11.10.50)
        //   (설계서 §11.6 결정 16·17, js/admin/admin_station_briefing.js — /api/admin/station-briefing/*)
        if (typeof window.renderStationBriefingAdmin === 'function') window.renderStationBriefingAdmin(sub);
        else sub.innerHTML = '<div style="padding:20px;color:#fca5a5;">AI 브리핑 모듈(js/admin/admin_station_briefing.js)이 로드되지 않았습니다.</div>';
    }
    else if (which === 'bulletinAi') {
        // [AI 모델 설정 · 2026-11-16 이름 바꿈(종전 「AI 특보 분석」)] AI 챗봇 모델(답변 순서·실행 위치) + 특보 읽기·참고사항 해석의 AI 우선순위 — js/admin/admin_bulletin_ai.js
        if (typeof window.renderBulletinAiAdmin === 'function') window.renderBulletinAiAdmin(sub);
        else sub.innerHTML = '<div style="padding:20px;color:#fca5a5;">AI 모델 설정 모듈(js/admin/admin_bulletin_ai.js)이 로드되지 않았습니다.</div>';
    }
    else if (which === 'chatbot') {
        // [AI 챗봇] AI 법령 챗봇 관리 콘솔 — 지식 방 브라우저 + 리뷰 검토센터(승인/교정) + 노출토글 (js/ai-chat/ai_chat.js)
        if (window.NariyaChat && window.NariyaChat.renderAdminInto) window.NariyaChat.renderAdminInto(sub);
        else sub.innerHTML = '<div style="padding:20px;color:#fca5a5;">AI 챗봇 모듈(js/ai-chat/ai_chat.js)이 로드되지 않았습니다.</div>';
    }
    else renderAiUsageSubtab(sub);
};

/** 위험예측 자료 원천의 현재 상태와 유한 오류 이력을 조회한다(오류현황).
 * 예: 점검 → 데이터 수집현황 → 「현재 원천 상태」(view:'current') · 「오류·복구 이력」(view:'history').
 *     view 를 안 주면 두 구역을 함께 그린다(종전 AI → AI 사고예측 화면과 같음 — 검사가 이 꼴을 본다).
 *     원천·상태 필터는 서버가 현재 상태와 이력 둘 다에 건다.
 * 모양은 관리자 화면의 다른 하위탭(AI 비서·서버 로그)과 같은 어두운 카드·배지·버튼 꼴을 따른다.
 * @param {HTMLElement} container @param {{view?:'current'|'history'}} [opts] @returns {void}
 * [연계] ← admin_data_status.js renderDataCollectionTab(점검 탭, 2026-10-15 이전 위치는 AI 탭)
 *        → 기존 관리자 fetch 토큰 래퍼 → /api/admin/risk-forecast/errors (routes/risk_errors.js →
 *        services/risk_error_history.list) · 검사 test_risk_errors_ui / test_risk_errors_filter_ui / test_data_collection_ui
 */
function renderAiForecastSubtab(container, opts) {
    const view = opts && (opts.view === 'current' || opts.view === 'history') ? opts.view : null;
    const names = {warnings:'특보',gale:'육상 강풍',zoneForecasts:'해구별 기상예보',swell:'너울',ripCurrent:'이안류',congestion:'선박 혼잡',accident:'공식 선박사고 예보',tourConcentration:'관광지 집중률',events:'행사',realtime:'실시간 선박 교통',visibility:'해구별 시정 예측',stationBriefing:'연안 안전 브리핑'};
    // partial(일부 실패): 자료는 저장·사용 중이지만 일부가 빠졌다 — 예: 행사 수집의 Gemini·카카오·공식 목록 중 일부 실패(2026-10-15). 분류는 원인별 이름(예: 행사 일부 실패 — 카카오).
    const statuses = {ok:'정상',offseason:'비운영 기간',partial:'일부 실패',error:'수집 실패',stale:'자료 오래됨',missing:'자료 없음'};
    // recovered 사건인데 상태가 offseason 이면 「복구」가 아니라 더 수집하지 않게 되어 닫힌 것이다(예: 지난 달 행사 — risk_error_history 3차 검토 F2).
    const phases = {opened:'문제 발생',changed:'문제 변경',recovered:'복구'},
        phaseName = r => r.phase === 'recovered' && r.status === 'offseason' ? '수집 종료' : phases[r.phase];
    // 상태 배지 색 — 관리자 화면에서 이미 쓰는 값(정상 #34d399·경고 #fbbf24·에러 #f87171·보조 #94a3b8·강조 #22d3ee) + 일부 실패 주황 #fb923c
    const tones = {ok:'52,211,153',stale:'251,191,36',partial:'251,146,60',error:'248,113,113',missing:'148,163,184',offseason:'34,211,238'};
    const esc = value => String(value == null ? '—' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const at = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('ko-KR', {timeZone:'Asia/Seoul', hour12:false}) + ' KST' : '—';
    const selectStyle = 'width:100%;padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.15);background:#0f1b33;color:#fff;font-size:0.8rem;box-sizing:border-box;';
    const labelStyle = 'display:block;color:#64748b;font-size:0.72rem;margin-bottom:3px;';
    const boxStyle = 'background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px;margin-bottom:14px;';
    const pageBtnStyle = 'padding:6px 12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-radius:7px;color:#e2e8f0;font-size:0.78rem;font-weight:600;cursor:pointer;';
    const options = (keys, labels) => '<option value="">전체</option>' + keys.map(k => '<option value="' + k + '">' + labels[k] + '</option>').join('');
    container.innerHTML =
        '<div>'
        + '<div class="admin-section-title"><span><i class="fa-solid fa-triangle-exclamation" style="color:#22d3ee;"></i> ' + (view === 'current' ? '현재 원천 상태' : view === 'history' ? '오류·복구 이력' : '오류현황') + '</span></div>'
        + '<div style="color:#94a3b8;font-size:0.8rem;margin-bottom:10px;line-height:1.5;">' + (view === 'current'
            ? '위험예측 자료 원천마다 지금 상태입니다(1분마다 확인). 원천·상태로 거를 수 있습니다.'
            : view === 'history'
            ? '위험예측 자료의 수집 실패·누락·오래됨과 복구 내역입니다. 같은 문제가 반복되면 한 건으로 유지합니다.'
            : '자료 수집·누락·오래됨과 복구 내역입니다. 같은 문제가 반복되면 한 건으로 유지합니다. 원천·상태를 고르면 <b>현재 원천 상태</b>와 <b>오류·복구 이력</b>이 함께 걸러집니다.') + '</div>'
        + '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:10px;">'
        +   '<div style="flex:1 1 140px;min-width:0;"><label style="' + labelStyle + '">원천<select data-risk-source style="' + selectStyle + 'margin-top:3px;">' + options(Object.keys(names), names) + '</select></label></div>'
        +   '<div style="flex:1 1 120px;min-width:0;"><label style="' + labelStyle + '">상태<select data-risk-status style="' + selectStyle + 'margin-top:3px;">' + options(['error','partial','stale','missing','ok','offseason'], statuses) + '</select></label></div>'
        +   '<button type="button" data-risk-refresh style="padding:8px 14px;background:#3b82f6;color:#fff;border:none;border-radius:7px;font-size:0.8rem;font-weight:700;cursor:pointer;"><i class="fa-solid fa-rotate-right"></i> 새로고침</button>'
        + '</div>'
        + '<div data-risk-history aria-live="polite"></div><div data-risk-pagination style="display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap;color:#94a3b8;font-size:0.8rem;"></div></div>';
    const host = container.firstElementChild, body = host.querySelector('[data-risk-history]'), pager = host.querySelector('[data-risk-pagination]');
    let page = 1, request = 0;
    /** 상태 한 칸 배지. 예: error → 빨간 「수집 실패」. data-risk-badge 는 검사가 색을 읽는 자리. */
    const badge = status => {
        const tone = tones[status] || tones.missing;
        return '<span data-risk-badge="' + esc(status) + '" style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:0.72rem;font-weight:700;white-space:nowrap;'
            + 'background:rgba(' + tone + ',0.15);color:rgb(' + tone + ');border:1px solid rgba(' + tone + ',0.3);">' + esc(statuses[status] || status) + '</span>';
    };
    /** 「이름 칸 · 값」 줄 모음. 값이 없는 줄은 뺀다. 분류가 상태와 같으면(stale·missing) 겹치므로 생략. */
    const lines = pairs => '<div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin-top:8px;font-size:0.78rem;line-height:1.45;">'
        + pairs.filter(p => p[1]).map(p => '<span style="color:#64748b;white-space:nowrap;">' + p[0] + '</span><span style="color:#cbd5e1;overflow-wrap:anywhere;">' + esc(p[1]) + '</span>').join('') + '</div>';
    const code = r => r.code && r.code !== r.status ? r.code : null;
    /** 카드 한 장 — 왼쪽 띠 색으로 상태를 한눈에. */
    const card = (r, chips, pairs, mark) => {
        const tone = tones[r.status] || tones.missing;
        return '<div ' + mark + ' style="background:rgba(0,0,0,.2);border:1px solid rgba(255,255,255,.06);border-left:3px solid rgb(' + tone + ');border-radius:8px;padding:10px 12px;margin-top:8px;">'
            + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">'
            + '<span style="color:#e2e8f0;font-weight:700;font-size:0.88rem;">' + esc(names[r.source]) + (r.scope !== 'global' ? ' <span style="color:#94a3b8;font-weight:600;">' + esc(r.scope) + '</span>' : '') + '</span>'
            + '<span style="display:flex;gap:6px;flex-wrap:wrap;">' + chips + '</span></div>' + lines(pairs) + '</div>';
    };
    const section = (title, count, inner) => '<div style="' + boxStyle + '"><div style="font-size:0.85rem;color:#94a3b8;">' + title + ' <span style="color:#64748b;">(' + count + ')</span></div>' + inner + '</div>';
    const empty = text => '<div style="color:#64748b;font-size:0.8rem;padding:10px 0 2px;">' + text + '</div>';
    async function load() {
        const n = ++request;
        body.innerHTML = '<div style="color:#64748b;font-size:0.8rem;padding:6px 0;">오류현황을 불러오는 중입니다.</div>';
        pager.replaceChildren();
        const params = new URLSearchParams({page: String(page), limit: '30'});
        let filtered = false;
        for (const key of ['source', 'status']) {
            const value = host.querySelector('[data-risk-' + key + ']').value;
            if (value) { params.set(key, value); filtered = true; }
        }
        try {
            const response = await fetch('/api/admin/risk-forecast/errors?' + params.toString());
            if (!response.ok) throw Error('unavailable');
            const result = await response.json();
            if (n !== request || !host.isConnected || !container.contains(host)) return;
            const current = result.current || [], rows = result.data || [], p = result.pagination;
            const currentHtml = '<div data-risk-current>' + section('<i class="fa-solid fa-signal"></i> 현재 원천 상태', current.length,
                    current.length ? current.map(r => card(r, badge(r.status), [
                        ['마지막 정상 수집', at(r.lastSuccess || r.updatedAt)],
                        ['최신화 확인', r.checkedAt && at(r.checkedAt)],
                        ['분류', code(r)],
                        ['상세', r.detail],
                    ], 'data-risk-card')).join('')
                    : empty(filtered ? '조건에 맞는 원천이 없습니다.' : '아직 기록된 원천 상태가 없습니다.')) + '</div>';
            const historyHtml = section('<i class="fa-solid fa-clock-rotate-left"></i> 오류·복구 이력', p.total,
                    rows.length ? rows.map(r => card(r,
                        '<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:0.72rem;font-weight:600;white-space:nowrap;background:rgba(255,255,255,.06);color:#cbd5e1;">' + esc(phaseName(r)) + '</span>' + badge(r.status), [
                        ['기록 시각', at(r.lastAt)],
                        ['최초 감지', at(r.firstAt)],
                        ['분류', code(r)],
                        ['상세', r.detail],
                    ], 'data-risk-row')).join('')
                    : empty('기록된 이력이 없습니다.'));
            body.innerHTML =
                '<div style="color:#64748b;font-size:0.75rem;margin-bottom:8px;">최종 상태 확인 ' + esc(at(result.observedAt)) + '</div>'
                + (view === 'history' ? '' : currentHtml) + (view === 'current' ? '' : historyHtml);
            page = p.page;
            if (view === 'current') return; // 현재 상태만 보는 화면에는 이력 쪽 넘김이 없다
            pager.innerHTML = '<button type="button" data-risk-prev style="' + pageBtnStyle + (page <= 1 ? 'opacity:.4;cursor:default;' : '') + '" ' + (page <= 1 ? 'disabled' : '') + '>이전</button>'
                + '<span>' + page + ' / ' + p.totalPages + ' · ' + p.total + '건</span>'
                + '<button type="button" data-risk-next style="' + pageBtnStyle + (page >= p.totalPages ? 'opacity:.4;cursor:default;' : '') + '" ' + (page >= p.totalPages ? 'disabled' : '') + '>다음</button>';
            pager.querySelector('[data-risk-prev]').onclick = () => { page--; load(); };
            pager.querySelector('[data-risk-next]').onclick = () => { page++; load(); };
        } catch (_) {
            console.warn('[관리자] 사고예측 오류현황 조회 실패');
            if (n === request && host.isConnected && container.contains(host))
                body.innerHTML = '<div style="padding:12px;border-radius:8px;background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.3);color:#fca5a5;font-size:0.82rem;">오류현황을 불러오지 못했습니다. 새로고침으로 다시 시도해주세요.</div>';
        }
    }
    host.querySelector('[data-risk-refresh]').onclick = load;
    for (const key of ['source', 'status']) host.querySelector('[data-risk-' + key + ']').onchange = () => { page = 1; load(); };
    load();
}

// AI 사용량 하위탭 — Gemini 호출량 + 위치 권한.
//   (종전 「AI 비서」 하위탭. 테스트 호출·대화 내역은 AI 비서 기능과 함께 2026-12-07 삭제)
async function renderAiUsageSubtab(container) {
    container.innerHTML = `
        <div class="admin-section-title">
            <span><i class="fa-solid fa-robot" style="color:#22d3ee;"></i> AI 사용량</span>
        </div>

        <div id="ai-usage-box" style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px;margin-bottom:14px;">
            <div style="font-size:0.85rem;color:#94a3b8;margin-bottom:8px;"><i class="fa-solid fa-chart-simple"></i> 오늘 Gemini 호출량 (KST)</div>
            <div id="ai-usage-content" style="color:#e2e8f0;font-size:0.9rem;">불러오는 중…</div>
        </div>

        <div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px;margin-bottom:14px;">
            <div style="font-size:0.85rem;color:#94a3b8;margin-bottom:10px;"><i class="fa-solid fa-shield-halved"></i> 권한 관리</div>

            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <i class="fa-solid fa-location-dot" style="color:#34d399;width:16px;"></i>
                <span style="font-size:0.85rem;color:#cbd5e1;">위치(GPS)</span>
                <span id="ai-perm-gps" style="font-size:0.8rem;color:#94a3b8;">확인 중…</span>
                <button id="ai-perm-gps-req" style="padding:5px 10px;background:#3b82f6;color:#fff;border:none;border-radius:6px;font-size:0.75rem;cursor:pointer;">권한 요청</button>
                <button id="ai-perm-gps-set" style="padding:5px 10px;background:#64748b;color:#fff;border:none;border-radius:6px;font-size:0.75rem;cursor:pointer;display:none;">설정 열기</button>
            </div>
            <div style="font-size:0.72rem;color:#64748b;margin-top:6px;">거부했어도 "권한 요청"을 다시 누르거나, 막혔으면 "설정 열기"로 직접 허용할 수 있습니다.</div>
        </div>

    `;

    // 1) 호출량 + 키 상태
    try {
        const r = await fetch('/api/admin/gemini-status');
        const d = await r.json();
        const u = d.usage || {};
        const keyTxt = (d.keys || []).map(k => `${k.label}${k.onCooldown ? '(쿨다운)' : ''}`).join(', ') || '없음';
        // AI 법률봇(Legal-Ask)은 모델이 gemini-2.5-flash로 고정돼 있어 실측 토큰으로
        // 오늘자 비용을 바로 환산할 수 있다(단가는 legal_retriever.js 상단 주석과 동일 출처).
        const lt = u.byCallerTokens && u.byCallerTokens['Legal-Ask'];
        const legalCostTxt = lt
            ? ` · 법률봇 오늘 비용 약 $${((lt.inputTokens * 0.30 + lt.outputTokens * 2.50) / 1e6).toFixed(3)}(입력${(lt.inputTokens || 0).toLocaleString()}/출력${(lt.outputTokens || 0).toLocaleString()}토큰)`
            : '';
        document.getElementById('ai-usage-content').innerHTML =
            `요청 <b>${u.requests || 0}</b>회 · 성공 <b>${u.success || 0}</b> · 한도초과 <b>${u.rateLimited || 0}</b><br>` +
            `<span style="color:#94a3b8;font-size:0.8rem;">키: ${keyTxt} · AI ${d.hasAnyKey ? '사용 가능' : '미설정(키 없음)'}</span><br>` +
            `<span style="color:#94a3b8;font-size:0.8rem;">전체 토큰 입력 ${(u.inputTokens || 0).toLocaleString()} · 출력 ${(u.outputTokens || 0).toLocaleString()}${legalCostTxt}</span>`;
    } catch (e) {
        document.getElementById('ai-usage-content').textContent = '호출량을 불러오지 못했습니다: ' + e.message;
    }

    // 2) 권한 관리 — 위치 권한 상태·요청·설정열기 (거부해도 재요청 가능)
    //    (마이크 권한·음성 비서 켜기는 2026-11-19 사용자 지시로 삭제 — 앱에서 마이크를 쓰지 않는다)
    (function () {
        const P = (window.Capacitor && window.Capacitor.Plugins) ? window.Capacitor.Plugins : null;
        const Geo = P && P.Geolocation ? P.Geolocation : null;               // 위치
        const Settings = P && P.NativeSettings ? P.NativeSettings : null;    // 앱 설정 열기
        const label = (s) => s === 'granted' ? '허용됨' : (s === 'denied' ? '거부됨' : '미요청');
        const color = (s) => s === 'granted' ? '#34d399' : (s === 'denied' ? '#fbbf24' : '#94a3b8');
        const openSettings = () => { if (Settings && Settings.openAndroid) Settings.openAndroid({ option: 'application_details' }).catch(() => {}); };

        // 공통 렌더러: plugin.checkPermissions/requestPermissions(권한키) 사용
        function wire(plugin, permKey, ids) {
            const stEl = document.getElementById(ids.st), reqEl = document.getElementById(ids.req), setEl = document.getElementById(ids.set);
            if (!plugin || !plugin.checkPermissions) { stEl.textContent = '앱에서만 사용 가능'; reqEl.style.display = 'none'; return; }
            const apply = (state) => {
                stEl.textContent = label(state); stEl.style.color = color(state);
                setEl.style.display = (state === 'denied') ? 'inline-block' : 'none';
                reqEl.textContent = (state === 'granted') ? '재확인' : '권한 요청';
            };
            const refresh = () => plugin.checkPermissions().then(r => apply(r && r[permKey])).catch(() => apply('prompt'));
            refresh();
            reqEl.addEventListener('click', () => {
                reqEl.disabled = true;
                plugin.requestPermissions().then(r => apply(r && r[permKey])).catch(() => apply('denied')).then(() => { reqEl.disabled = false; });
            });
            setEl.addEventListener('click', openSettings);
        }
        wire(Geo, 'location', { st: 'ai-perm-gps', req: 'ai-perm-gps-req', set: 'ai-perm-gps-set' });
    })();
}
window.renderUnifiedAiTab = renderUnifiedAiTab;


// ============================================================================
// (A-0) 오류 목록 / 수동 입력 (특보 알림 탭 내부에서 사용)
// ============================================================================

// --- 서브탭 1: 오류 목록 (검토 필요 + 수집 실패 2섹션) ---
// [상태] 수집 오류 탭의 현재 선택된 하위 탭 및 자동 갱신 타이머
let currentErrorSubTab = 'review';  // 'review' | 'retry' | 'fail' (기본: 검토 필요)
let errorListAutoRefreshTimer = null;

// [페이지네이션] 세 리스트 각각 별도 페이지 번호 보관
// - 자동 갱신(30초) 시 현재 페이지를 그대로 재요청하기 위해 모듈-로컬 상태로 유지
// - 하위 탭 전환 시에도 보존 (각 탭 자체의 페이지 컨텍스트 유지)
// - 페이지 클릭 시에만 갱신되고, 응답 totalPages 보다 크면 자동 클램프
let _collectFailuresPage = 1;
let _reviewNeededPage = 1;
let _pendingRetriesPage = 1;
const _COLLECT_FAILURES_LIMIT = 30;
const _REVIEW_NEEDED_LIMIT = 30;
const _PENDING_RETRIES_LIMIT = 30;
// fetch race 가드: 30초 자동 갱신 + 페이지 클릭 + 사용자 액션 후 reload 인터리브에서
// 가장 마지막 요청 응답만 화면에 적용.
// - _errorListSeq: 전체 탭(initial + 30s auto-refresh)용 시퀀스
// - _failSeq / _reviewSeq / _retrySeq: 부분 갱신(섹션 페이지 클릭)용 섹션별 시퀀스
let _errorListSeq = 0;
let _failSeq = 0;
let _reviewSeq = 0;
let _retrySeq = 0;
// [D-7] "원문 보기" 펼침 상태 보존용 — 자동 갱신/부분 갱신 후 다시 펼치기
const _expandedRawIds = new Set();

/**
 * 에러 리스트 탭의 자동 새로고침 타이머 정지.
 * 탭 이탈 시 또는 탭 재진입 직전(중복 방지) 에 호출.
 */
function clearErrorListAutoRefresh() {
    if (errorListAutoRefreshTimer) {
        clearInterval(errorListAutoRefreshTimer);
        errorListAutoRefreshTimer = null;
    }
}

// 경과 시간(ms)을 "X시간 Y분" 형태로 포맷팅
function formatElapsed(ms) {
    if (!ms || ms < 0) return '-';
    const totalMin = Math.floor(ms / 60000);
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    if (hours > 0) return `${hours}시간 ${mins}분`;
    return `${mins}분`;
}

/**
 * 관리자 화면의 에러 리스트 탭을 렌더 + 자동 새로고침 타이머 등록.
 * 진입 시 기존 타이머 정리 → 새 fetch → setInterval 로 주기 갱신 시작.
 *
 * [연계] /api/error-logs (GET) — 서버 에러 로그.
 *
 * @param {HTMLElement} container - 렌더 대상 컨테이너 (alert-top-content)
 * @param {number} depth - 재귀 클램프 호출 깊이 (무한 재귀 방지용 가드)
 */
async function renderErrorListTab(container, depth = 0) {
    // 재귀 가드: 서버에서 totalPages 가 NaN/0 으로 잘못 와도 무한 재귀 차단
    if (depth > 1) return;
    // 「수집 오류」 탭이 열려 있을 때만 그린다 — 단추(확인·삭제)를 누른 뒤 응답이 오기 전에 다른 탭으로 옮기면,
    //   늦게 끝난 처리가 이 함수를 다시 불러 그 탭 화면을 덮고 자동 새로고침까지 걸었다(2026-12-07 독립 검토).
    const _activeTop = document.querySelector('.alert-top-tab.active');
    if (!_activeTop || _activeTop.dataset.tab !== 'error-list') return;

    // 진입 시 자동 갱신 타이머 정리(중복 방지)
    clearErrorListAutoRefresh();

    const myReq = ++_errorListSeq;
    // 부분 갱신 시퀀스도 함께 무효화 (전체 갱신이 진행 중이면 늦은 섹션 응답이 화면을 덮어쓰지 못하도록)
    _failSeq++;
    _reviewSeq++;
    _retrySeq++;
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';

    // 다섯 가지 데이터를 병렬로 조회 (실패/검토/재시도/Gemini 키 상태/dmdw 오류).
    // 세 리스트(fail/review/retry)는 페이지네이션 모드(?page=)로 호출 → { data, pagination }.
    // - data: 현재 페이지 항목만
    // - pagination.total: 전체 항목 수 (배지/헤더 카운트용)
    // - 검토 필요는 신규 페이지네이션 전용 엔드포인트(review-needed/pending) 사용.
    // dmdw 오류는 페이지네이션 없이 raw array (main 패턴 유지).
    let failuresData = [];
    let failuresPagination = { page: 1, limit: _COLLECT_FAILURES_LIMIT, total: 0, totalPages: 1 };
    let reviewsData = [];
    let reviewsPagination = { page: 1, limit: _REVIEW_NEEDED_LIMIT, total: 0, totalPages: 1 };
    let pendingsData = [];
    let pendingsPagination = { page: 1, limit: _PENDING_RETRIES_LIMIT, total: 0, totalPages: 1 };
    let geminiStatus = { keys: [], count: 0 };
    let dmdwErrors = [];  // dmdw 자식 해역 크롤러 오류 로그
    // 섹션 단위 fetch 에러 플래그 (allSettled 결과 → 섹션별 분리)
    let failError = false;
    let reviewError = false;
    let retryError = false;

    const failUrl = `/api/admin/collect-failures?page=${_collectFailuresPage}&limit=${_COLLECT_FAILURES_LIMIT}`;
    const reviewUrl = `/api/admin/review-needed/pending?page=${_reviewNeededPage}&limit=${_REVIEW_NEEDED_LIMIT}`;
    const pendingUrl = `/api/admin/pending-retries?page=${_pendingRetriesPage}&limit=${_PENDING_RETRIES_LIMIT}`;
    // allSettled: 한 섹션 fetch 가 reject 되어도 나머지 섹션은 정상 표시
    const settled = await Promise.allSettled([
        fetch(failUrl).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))),
        fetch(reviewUrl).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))),
        fetch(pendingUrl).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))),
        fetch('/api/admin/gemini-status').then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))),
        fetch('/api/admin/dmdw-errors').then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))
    ]);
    // race: body 파싱/렌더 직전 시퀀스 토큰 재확인 — 더 최신 요청이 떴으면 폐기
    if (myReq !== _errorListSeq) return;

    const [failR, reviewR, pendingR, geminiR, dmdwR] = settled;
    if (failR.status === 'fulfilled') {
        const body = failR.value;
        if (body && Array.isArray(body.data) && body.pagination) {
            failuresData = body.data;
            failuresPagination = body.pagination;
        } else if (Array.isArray(body)) {
            failuresData = body;
            failuresPagination = { page: 1, limit: _COLLECT_FAILURES_LIMIT, total: body.length, totalPages: 1 };
        }
    } else {
        failError = true;
    }
    if (reviewR.status === 'fulfilled') {
        const body = reviewR.value;
        if (body && Array.isArray(body.data) && body.pagination) {
            reviewsData = body.data;
            reviewsPagination = body.pagination;
        } else if (Array.isArray(body)) {
            const filt = body.filter(r => !r.acknowledged);
            reviewsData = filt;
            reviewsPagination = { page: 1, limit: _REVIEW_NEEDED_LIMIT, total: filt.length, totalPages: 1 };
        }
    } else {
        reviewError = true;
    }
    if (pendingR.status === 'fulfilled') {
        const body = pendingR.value;
        if (body && Array.isArray(body.data) && body.pagination) {
            pendingsData = body.data;
            pendingsPagination = body.pagination;
        } else if (Array.isArray(body)) {
            pendingsData = body;
            pendingsPagination = { page: 1, limit: _PENDING_RETRIES_LIMIT, total: body.length, totalPages: 1 };
        }
    } else {
        retryError = true;
    }
    if (geminiR.status === 'fulfilled') {
        geminiStatus = geminiR.value || { keys: [], count: 0 };
    }
    if (dmdwR.status === 'fulfilled') {
        dmdwErrors = Array.isArray(dmdwR.value) ? dmdwR.value : [];
    }
    // dmdw 는 fetch 실패해도 그대로 빈 배열 유지 — dmdw 탭만 빈 상태로 표시.

    // [빈 결과 가드] 세 리스트 모두 0건이면 다음 진입을 위해 페이지 변수 모두 1로 리셋.
    if (!failError && failuresPagination.total === 0) _collectFailuresPage = 1;
    if (!reviewError && reviewsPagination.total === 0) _reviewNeededPage = 1;
    if (!retryError && pendingsPagination.total === 0) _pendingRetriesPage = 1;

    // 페이지 클램프: 응답 totalPages 보다 크면 1 페이지로 리셋하고 자기 자신 재호출.
    // 데이터가 줄어들어 빈 페이지가 잡힌 경우 (예: 마지막 항목 삭제) 자동 보정.
    // depth 가드: 잘못된 totalPages 응답에도 한 번만 재호출하고 중단.
    let needReload = false;
    if (!failError && Number.isFinite(failuresPagination.totalPages) && _collectFailuresPage > failuresPagination.totalPages) {
        _collectFailuresPage = 1; needReload = true;
    }
    if (!reviewError && Number.isFinite(reviewsPagination.totalPages) && _reviewNeededPage > reviewsPagination.totalPages) {
        _reviewNeededPage = 1; needReload = true;
    }
    if (!retryError && Number.isFinite(pendingsPagination.totalPages) && _pendingRetriesPage > pendingsPagination.totalPages) {
        _pendingRetriesPage = 1; needReload = true;
    }
    if (needReload) {
        return renderErrorListTab(container, depth + 1);
    }

    const reviewCount = reviewsPagination.total;
    const retryCount = pendingsPagination.total;
    const failCount = failuresPagination.total;
    // dmdw 미확인 항목 카운트 — acknowledged=false 만 셈 (확인된 이력은 회색으로 잔존).
    const dmdwUnackCount = dmdwErrors.filter(e => !e.acknowledged).length;

    // Gemini 키 상태 배지 (항상 표시)
    const geminiBadgeHtml = renderGeminiKeysBadge(geminiStatus);

    // [정책 — main 사용자 요구]
    //   네 영역(검토/재시도/수집실패/dmdw) 모두 비어있어도 탭바는 항상 표시.
    //   이전 동작: 모두 0건이면 "수집 오류 없음" 메시지만 노출하고 return → 메뉴 구조 인지 불가.
    //   변경 동작: 탭바는 항상 그리고, 모두 0건인 경우만 탭바 위에 작은 "모든 항목 정상" 배너 노출.
    //   각 탭 내용은 섹션 렌더 함수가 빈 상태 메시지를 자체 처리.
    //   에러 섹션은 allEmpty 계산에서 제외 — 에러 상태도 사용자가 인지해야 하므로.
    const allEmpty = (
        !failError && !reviewError && !retryError &&
        reviewCount === 0 && retryCount === 0 && failCount === 0 && dmdwUnackCount === 0
    );
    const allClearBannerHtml = allEmpty
        ? `<div style="display:flex;align-items:center;justify-content:center;gap:8px;padding:10px 14px;margin-bottom:12px;background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:8px;color:#86efac;font-size:0.85rem;font-weight:600;">
                <i class="fa-solid fa-circle-check"></i>
                모든 항목 정상 — 표시할 오류 없음
           </div>`
        : '';

    // 하위 탭 바 렌더링
    // [D-4] 배지 span 에 명시적 id 부여 → 부분 갱신 시 in-place 카운트 업데이트.
    //   count 0 일 때도 빈 배지 컨테이너를 유지 (display:none) 해야 in-place 업데이트가 가능.
    const tabBtn = (key, label, count, color) => {
        const active = (currentErrorSubTab === key);
        const badgeId = `err-subtab-${key}-badge`;
        const badgeStyle = count > 0
            ? `display:inline-block;min-width:18px;padding:1px 6px;margin-left:6px;background:${color};color:#fff;border-radius:10px;font-size:0.7rem;font-weight:700;text-align:center;`
            : `display:none;min-width:18px;padding:1px 6px;margin-left:6px;background:${color};color:#fff;border-radius:10px;font-size:0.7rem;font-weight:700;text-align:center;`;
        const badge = `<span id="${badgeId}" style="${badgeStyle}">${count > 0 ? count : ''}</span>`;
        const style = active
            ? `padding:8px 14px;background:rgba(59,130,246,0.15);border:1px solid rgba(59,130,246,0.4);border-radius:8px;color:#93c5fd;cursor:pointer;font-size:0.82rem;font-weight:700;`
            : `padding:8px 14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:8px;color:#94a3b8;cursor:pointer;font-size:0.82rem;font-weight:500;`;
        return `<button onclick="switchErrorSubTab('${key}')" style="${style}">${label}${badge}</button>`;
    };

    const tabBarHtml = `
        ${geminiBadgeHtml}
        ${allClearBannerHtml}
        <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
            ${tabBtn('review', '<i class="fa-solid fa-magnifying-glass"></i> 검토 필요', reviewCount, '#f59e0b')}
            ${tabBtn('retry',  '<i class="fa-solid fa-rotate"></i> 재시도 중',       retryCount,  '#3b82f6')}
            ${tabBtn('fail',   '<i class="fa-solid fa-triangle-exclamation"></i> 수집 실패', failCount, '#ef4444')}
            ${tabBtn('dmdw',   '<i class="fa-solid fa-globe"></i> dmdw 오류',         dmdwUnackCount, '#06b6d4')}
        </div>
        <div id="error-sub-tab-content"></div>
    `;
    container.innerHTML = tabBarHtml;

    const sub = document.getElementById('error-sub-tab-content');
    if (currentErrorSubTab === 'review') {
        sub.innerHTML = reviewError
            ? _renderSectionErrorHtml('review', '검토 필요')
            : renderReviewSectionHtml(reviewsData, reviewsPagination);
        _attachErrorListPagination('review', reviewsPagination);
    } else if (currentErrorSubTab === 'retry') {
        sub.innerHTML = retryError
            ? _renderSectionErrorHtml('retry', '재시도 중')
            : renderPendingRetriesHtml(pendingsData, pendingsPagination);
        _attachErrorListPagination('retry', pendingsPagination);
        // [D-7] 자동 갱신 후 펼친 원문 영역 복원 (에러 상태가 아닐 때만)
        if (!retryError) _restoreExpandedRawTexts();
    } else if (currentErrorSubTab === 'fail') {
        sub.innerHTML = failError
            ? _renderSectionErrorHtml('fail', '수집 실패')
            : renderFailureSectionHtml(failuresData, failuresPagination);
        _attachErrorListPagination('fail', failuresPagination);
    } else if (currentErrorSubTab === 'dmdw') {
        // [신규] dmdw 자식 해역 크롤러 오류 — 미확인 진하게, 확인됨 흐리게. 페이지네이션 없음.
        sub.innerHTML = renderDmdwErrorsSectionHtml(dmdwErrors);
    }

    // 자동 갱신은 서브탭 무관하게 항상 등록 (3개 서브탭 모두에서 30초 주기 동작)
    _registerErrorListAutoRefresh(container);
}

/**
 * 에러 리스트 탭 자동 갱신 타이머 등록 (모든 서브탭 공통).
 * 30초 주기로 renderErrorListTab 재호출하되, 현재 페이지/서브탭 상태는 모듈-로컬 변수로 보존.
 */
function _registerErrorListAutoRefresh(container) {
    clearErrorListAutoRefresh();
    errorListAutoRefreshTimer = setInterval(() => {
        const inner = document.getElementById('alert-top-content');
        // 컨테이너가 화면에서 사라졌으면 (탭 전환/모달 종료) 자동 정리
        if (!inner || !document.body.contains(inner)) {
            clearErrorListAutoRefresh();
            return;
        }
        renderErrorListTab(inner);
    }, 30000);
}

/**
 * 세 에러 리스트 페이지네이션 UI를 공용 helper 로 렌더 + 클릭 핸들러 부착.
 * - kind: 'review' | 'retry' | 'fail'
 * - pagination: { page, limit, total, totalPages }
 * 페이지 클릭 시 해당 섹션만 재 fetch + 그 섹션 컨테이너만 부분 갱신 (다른 섹션 보존).
 */
function _attachErrorListPagination(kind, pagination) {
    const containerId = kind === 'review' ? 'review-needed-pagination'
        : kind === 'retry' ? 'pending-retries-pagination'
            : 'collect-failures-pagination';
    const el = document.getElementById(containerId);
    if (!el || typeof window.renderStandardPagination !== 'function') return;
    const total = (pagination && pagination.totalPages) || 1;
    const cur = (pagination && pagination.page) || 1;
    window.renderStandardPagination(el, cur, total, (page) => {
        if (kind === 'review') {
            _reviewNeededPage = page;
            _fetchReviewNeededPage();
        } else if (kind === 'retry') {
            _pendingRetriesPage = page;
            _fetchPendingRetriesPage();
        } else {
            _collectFailuresPage = page;
            _fetchCollectFailuresPage();
        }
        // 페이지 전환 시 컨테이너 상단으로 부드럽게 스크롤 (다른 페이지네이션 화면과 동일 UX)
        // [H-3] inner 가 스크롤 컨테이너 자체일 경우 scrollIntoView 는 no-op →
        //   scroll({top:0}) 로 교체. scroll API 미지원 시 scrollTop fallback.
        const inner = document.getElementById('alert-top-content');
        if (inner) {
            if (typeof inner.scroll === 'function') {
                inner.scroll({ top: 0, behavior: 'smooth' });
            } else {
                inner.scrollTop = 0;
            }
        }
    });
}

/**
 * 섹션별 부분 갱신 fetch — 수집 실패.
 * 응답 도착 시 #collect-failures-section 컨테이너의 카드 + 페이지네이션만 다시 그림.
 * (다른 두 섹션의 상태/배지 카운트는 그대로 유지)
 */
async function _fetchCollectFailuresPage() {
    // [B-1] 부분 갱신 시작 시 전체용 시퀀스 토큰도 증가 →
    //   진행 중이던 30s 자동 갱신 응답이 자동 폐기되어 화면을 덮어쓰지 못함.
    //   섹션별 시퀀스(_failSeq)는 부분 갱신 간 race 가드용으로 그대로 유지.
    _errorListSeq++;
    const mySeq = ++_failSeq;
    const section = document.getElementById('collect-failures-section');
    if (!section) return;
    // [D-5] 헤더 보존: 리스트 영역(#collect-failures-list)만 스피너로 교체,
    //   섹션 헤더(수집실패 N건 + 전체삭제 버튼)는 그대로 유지.
    //   list-area id 가 현재 DOM 에 없으면(이전 렌더가 에러 메시지였던 경우 등)
    //   섹션 전체를 스피너로 교체 (fallback).
    _setSectionLoading(section, 'collect-failures-list');
    try {
        const res = await fetch(`/api/admin/collect-failures?page=${_collectFailuresPage}&limit=${_COLLECT_FAILURES_LIMIT}`);
        if (mySeq !== _failSeq) return;
        if (!res.ok) {
            // [D-6] 재시도 버튼 포함 에러 표시
            section.innerHTML = _renderSectionInnerErrorHtml('fail');
            return;
        }
        const body = await res.json();
        if (mySeq !== _failSeq) return;
        let data = [];
        let pagination = { page: 1, limit: _COLLECT_FAILURES_LIMIT, total: 0, totalPages: 1 };
        if (body && Array.isArray(body.data) && body.pagination) {
            data = body.data;
            pagination = body.pagination;
        } else if (Array.isArray(body)) {
            data = body;
            pagination = { page: 1, limit: _COLLECT_FAILURES_LIMIT, total: body.length, totalPages: 1 };
        }
        section.innerHTML = _renderFailureSectionInnerHtml(data, pagination);
        _attachErrorListPagination('fail', pagination);
        // [D-4] 다른 두 탭 배지 stale 회피 → 해당 섹션 배지만 in-place 업데이트
        _updateSubTabBadge('fail', pagination.total);
    } catch (e) {
        if (mySeq !== _failSeq) return;
        section.innerHTML = _renderSectionInnerErrorHtml('fail');
    }
}

/**
 * 섹션별 부분 갱신 fetch — 검토 필요.
 * 신규 페이지 전용 엔드포인트(/api/admin/review-needed/pending) 호출.
 */
async function _fetchReviewNeededPage() {
    // [B-1] 전체 시퀀스 토큰도 증가
    _errorListSeq++;
    const mySeq = ++_reviewSeq;
    const section = document.getElementById('review-needed-section');
    if (!section) return;
    // [D-5] 헤더 보존
    _setSectionLoading(section, 'review-needed-list');
    try {
        const res = await fetch(`/api/admin/review-needed/pending?page=${_reviewNeededPage}&limit=${_REVIEW_NEEDED_LIMIT}`);
        if (mySeq !== _reviewSeq) return;
        if (!res.ok) {
            section.innerHTML = _renderSectionInnerErrorHtml('review');
            return;
        }
        const body = await res.json();
        if (mySeq !== _reviewSeq) return;
        let data = [];
        let pagination = { page: 1, limit: _REVIEW_NEEDED_LIMIT, total: 0, totalPages: 1 };
        if (body && Array.isArray(body.data) && body.pagination) {
            data = body.data;
            pagination = body.pagination;
        } else if (Array.isArray(body)) {
            const filt = body.filter(r => !r.acknowledged);
            data = filt;
            pagination = { page: 1, limit: _REVIEW_NEEDED_LIMIT, total: filt.length, totalPages: 1 };
        }
        section.innerHTML = _renderReviewSectionInnerHtml(data, pagination);
        _attachErrorListPagination('review', pagination);
        _updateSubTabBadge('review', pagination.total);
    } catch (e) {
        if (mySeq !== _reviewSeq) return;
        section.innerHTML = _renderSectionInnerErrorHtml('review');
    }
}

/**
 * 섹션별 부분 갱신 fetch — 재시도 중.
 */
async function _fetchPendingRetriesPage() {
    // [B-1] 전체 시퀀스 토큰도 증가
    _errorListSeq++;
    const mySeq = ++_retrySeq;
    const section = document.getElementById('pending-retries-section');
    if (!section) return;
    // [D-5] 헤더 보존
    _setSectionLoading(section, 'pending-retries-list');
    try {
        const res = await fetch(`/api/admin/pending-retries?page=${_pendingRetriesPage}&limit=${_PENDING_RETRIES_LIMIT}`);
        if (mySeq !== _retrySeq) return;
        if (!res.ok) {
            section.innerHTML = _renderSectionInnerErrorHtml('retry');
            return;
        }
        const body = await res.json();
        if (mySeq !== _retrySeq) return;
        let data = [];
        let pagination = { page: 1, limit: _PENDING_RETRIES_LIMIT, total: 0, totalPages: 1 };
        if (body && Array.isArray(body.data) && body.pagination) {
            data = body.data;
            pagination = body.pagination;
        } else if (Array.isArray(body)) {
            data = body;
            pagination = { page: 1, limit: _PENDING_RETRIES_LIMIT, total: body.length, totalPages: 1 };
        }
        section.innerHTML = _renderPendingRetriesInnerHtml(data, pagination);
        _attachErrorListPagination('retry', pagination);
        _updateSubTabBadge('retry', pagination.total);
        // [D-7] 자동/부분 갱신 후 펼친 원문 영역 복원
        _restoreExpandedRawTexts();
    } catch (e) {
        if (mySeq !== _retrySeq) return;
        section.innerHTML = _renderSectionInnerErrorHtml('retry');
    }
}

// [D-5] 섹션 로딩 표시 — 리스트 영역만 스피너로 교체해 헤더 깜빡임 방지.
//   list-area id 가 현재 DOM 에 없으면 (이전 렌더가 에러 메시지였던 경우 등)
//   섹션 전체를 스피너로 교체.
function _setSectionLoading(section, listAreaId) {
    if (!section) return;
    const list = section.querySelector(`#${listAreaId}`);
    const spinner = '<div style="text-align:center;padding:20px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';
    if (list) {
        list.innerHTML = spinner;
    } else {
        section.innerHTML = spinner;
    }
}

// [D-6] 한 섹션 fetch 실패 시 [재시도] 버튼 함께 표시.
//   onclick 으로 해당 섹션의 _fetchXxxPage(현재 페이지) 를 다시 호출 →
//   자동 갱신 30초 대기 없이 사용자가 즉시 회복 가능.
// kind: 'review' | 'retry' | 'fail'
function _retryButtonHtml(kind) {
    const fnName = kind === 'review' ? '_fetchReviewNeededPage'
        : kind === 'retry' ? '_fetchPendingRetriesPage'
            : '_fetchCollectFailuresPage';
    // 최상위 function 선언이라 브라우저에서 window[fnName] 으로 접근 가능.
    return `<button onclick="${fnName}()" style="margin-top:10px;padding:6px 14px;background:rgba(59,130,246,0.15);border:1px solid rgba(59,130,246,0.4);border-radius:8px;color:#93c5fd;cursor:pointer;font-size:0.78rem;font-weight:600;">
        <i class="fa-solid fa-rotate"></i> 재시도
    </button>`;
}

// 섹션 부분 갱신 실패 메시지 (전체 갱신 시 — 섹션 외곽 컨테이너 포함).
// [D-6] 재시도 버튼 포함.
function _renderSectionErrorHtml(kind, label) {
    const containerId = kind === 'review' ? 'review-needed-section'
        : kind === 'retry' ? 'pending-retries-section'
            : 'collect-failures-section';
    return `<div id="${containerId}"><div style="text-align:center;padding:40px 20px;color:#fca5a5;font-size:0.88rem;">
        <i class="fa-solid fa-circle-exclamation"></i> ${label} 목록을 불러오지 못했습니다.
        <div>${_retryButtonHtml(kind)}</div>
    </div></div>`;
}

// 섹션 부분 갱신 실패 메시지 (innerHTML 만 — 외곽 #*-section 컨테이너 그대로 유지).
// [D-6] kind 가 주어지면 재시도 버튼 노출.
function _renderSectionInnerErrorHtml(kind) {
    const retryHtml = kind ? `<div>${_retryButtonHtml(kind)}</div>` : '';
    return `<div style="text-align:center;padding:30px 20px;color:#fca5a5;font-size:0.85rem;">
        <i class="fa-solid fa-circle-exclamation"></i> 목록을 불러오지 못했습니다.
        ${retryHtml}
    </div>`;
}

// [D-4] 한 서브탭의 배지 카운트를 in-place 로 업데이트.
//   부분 갱신 응답 도착 시 pagination.total 로 그 섹션의 탭 버튼 배지만 갱신
//   → 다른 두 탭의 stale 카운트 문제 회피.
function _updateSubTabBadge(kind, total) {
    const el = document.getElementById(`err-subtab-${kind}-badge`);
    if (!el) return;
    const n = Number.isFinite(total) ? total : 0;
    if (n > 0) {
        el.textContent = String(n);
        el.style.display = 'inline-block';
    } else {
        el.textContent = '';
        el.style.display = 'none';
    }
}

// [D-7] "원문 보기" 펼침 상태 복원.
//   _expandedRawIds 에 있는 reportId 들의 원문 영역을 다시 펼치고 내용을 채움.
//   togglePendingRawText 와 동일한 fetch 경로 사용 — 캐시 없이 재조회.
//   해당 항목이 더 이상 화면에 없으면 (페이지 이동/삭제 등) Set 에서 제거.
function _restoreExpandedRawTexts() {
    if (_expandedRawIds.size === 0) return;
    for (const reportId of Array.from(_expandedRawIds)) {
        const safeIdAttr = String(reportId).replace(/[^a-zA-Z0-9]/g, '_');
        const containerId = `raw-${safeIdAttr}`;
        const box = document.getElementById(containerId);
        if (!box) {
            _expandedRawIds.delete(reportId);
            continue;
        }
        box.style.display = 'block';
        box.textContent = '원문 불러오는 중...';
        fetch(`/api/admin/pending-retries/${encodeURIComponent(reportId)}/raw`)
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (!data) { box.textContent = '원문을 가져오지 못했습니다.'; return; }
                box.textContent = data.rawText && data.rawText.trim().length > 0
                    ? data.rawText
                    : '(원문이 비어 있습니다.)';
            })
            .catch(e => { box.textContent = '원문 조회 오류: ' + e.message; });
    }
}

// [상단 배지] Gemini 키 상태 표시
function renderGeminiKeysBadge(status) {
    const keys = (status && status.keys) || [];
    if (keys.length === 0) {
        return `
            <div style="margin-bottom:14px;padding:10px 14px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);border-radius:10px;color:#fca5a5;font-size:0.82rem;">
                <i class="fa-solid fa-key"></i> Gemini API 키가 등록되어 있지 않습니다.
            </div>`;
    }
    const items = keys.map(k => {
        if (k.onCooldown) {
            const remainMin = Math.ceil(k.remainingMs / 60000);
            return `
                <div style="flex:1;min-width:160px;padding:8px 12px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.25);border-radius:8px;display:flex;align-items:center;gap:8px;">
                    <i class="fa-solid fa-hourglass-half" style="color:#f59e0b;"></i>
                    <div style="flex:1;">
                        <div style="color:#fcd34d;font-size:0.82rem;font-weight:700;">${k.label} 키</div>
                        <div style="color:#d4a276;font-size:0.7rem;">쿨다운 ${remainMin}분 남음</div>
                    </div>
                </div>`;
        }
        return `
            <div style="flex:1;min-width:160px;padding:8px 12px;background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:8px;display:flex;align-items:center;gap:8px;">
                <i class="fa-solid fa-circle-check" style="color:#22c55e;"></i>
                <div style="flex:1;">
                    <div style="color:#86efac;font-size:0.82rem;font-weight:700;">${k.label} 키</div>
                    <div style="color:#64748b;font-size:0.7rem;">정상</div>
                </div>
            </div>`;
    }).join('');
    return `
        <div style="margin-bottom:14px;">
            <div style="color:#94a3b8;font-size:0.75rem;font-weight:600;margin-bottom:6px;">
                <i class="fa-solid fa-key"></i> Gemini API 키 상태
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">${items}</div>
        </div>`;
}

// [하위 탭] 검토 필요 섹션 HTML (외곽 #review-needed-section 래퍼 포함)
// items: 현재 페이지 항목, pagination: 전체 카운트/페이지 정보
function renderReviewSectionHtml(items, pagination) {
    return `<div id="review-needed-section">${_renderReviewSectionInnerHtml(items, pagination)}</div>`;
}

// [내부] 검토 필요 섹션의 innerHTML 만 생성 (부분 갱신에서 외곽 컨테이너 그대로 두고 내부만 교체).
// [D-5] 구조: [header 영역] + [list 영역 (#review-needed-list)]
//   부분 갱신 로딩 시 list 영역만 스피너로 교체해 헤더(전체 확인완료 버튼)를 보존.
function _renderReviewSectionInnerHtml(items, pagination) {
    const total = (pagination && pagination.total) || 0;
    return `${_renderReviewHeaderHtml(total)}
        <div id="review-needed-list">${_renderReviewListInnerHtml(items)}</div>`;
}

// [D-5] 검토 필요 섹션 헤더 (카운트 + 전체 확인완료 버튼)
function _renderReviewHeaderHtml(total) {
    return `<div style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
            <div style="color:#fcd34d;font-size:0.9rem;font-weight:600;">
                <i class="fa-solid fa-magnifying-glass"></i> 검토 필요 ${total}건
            </div>
            <button onclick="acknowledgeAllReviews()" style="padding:5px 12px;background:linear-gradient(135deg,#d97706,#b45309);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:0.78rem;font-weight:600;">
                <i class="fa-solid fa-check-double"></i> 전체 확인완료
            </button>
        </div>`;
}

// [D-5] 리스트 영역만 (rows + 페이지네이션)
function _renderReviewListInnerHtml(items) {
    if (!items || items.length === 0) {
        return `<div style="text-align:center;padding:40px 20px;color:#64748b;font-size:0.88rem;">검토 필요 항목이 없습니다.</div>
            <div id="review-needed-pagination" class="pagination"></div>`;
    }
    const rows = items.map(r => {
        const time = r.detectedAt ? new Date(r.detectedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
        const preview = (r.referenceText || '').substring(0, 80) + ((r.referenceText || '').length > 80 ? '...' : '');
        return `
            <div style="display:flex;align-items:flex-start;gap:10px;padding:12px 14px;background:rgba(245,158,11,0.06);border:1px solid rgba(245,158,11,0.2);border-radius:10px;margin-bottom:8px;">
                <i class="fa-solid fa-magnifying-glass" style="color:#f59e0b;flex-shrink:0;font-size:1.1rem;margin-top:2px;"></i>
                <div style="flex:1;min-width:0;">
                    <div style="color:#fcd34d;font-size:0.9rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.title || r.reportId}</div>
                    <div style="color:#d4a276;font-size:0.75rem;margin-top:3px;line-height:1.4;background:rgba(245,158,11,0.05);padding:6px 8px;border-radius:6px;">${preview}</div>
                    <div style="color:#94a3b8;font-size:0.68rem;margin-top:3px;">${time}</div>
                </div>
                <button onclick="acknowledgeReviewItem('${r.reportId}')" style="background:linear-gradient(135deg,#f59e0b,#d97706);border:none;border-radius:6px;color:#fff;padding:6px 10px;cursor:pointer;font-size:0.72rem;white-space:nowrap;font-weight:600;" title="확인 완료 처리">
                    <i class="fa-solid fa-check"></i> 확인완료
                </button>
            </div>`;
    }).join('');
    return `${rows}
        <div id="review-needed-pagination" class="pagination"></div>`;
}

// [하위 탭] 재시도 중 섹션 HTML (외곽 #pending-retries-section 래퍼 포함)
// items: 현재 페이지 항목, pagination: 전체 카운트/페이지 정보
function renderPendingRetriesHtml(items, pagination) {
    return `<div id="pending-retries-section">${_renderPendingRetriesInnerHtml(items, pagination)}</div>`;
}

// [내부] 재시도 중 섹션의 innerHTML 만 생성.
// [D-5] [header 영역] + [list 영역 (#pending-retries-list)] 구조
function _renderPendingRetriesInnerHtml(items, pagination) {
    const total = (pagination && pagination.total) || 0;
    return `${_renderPendingRetriesHeaderHtml(total)}
        <div id="pending-retries-list">${_renderPendingRetriesListInnerHtml(items)}</div>`;
}

// [D-5] 재시도 섹션 헤더 (카운트 + 자동 갱신 안내)
function _renderPendingRetriesHeaderHtml(total) {
    return `<div style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
            <div style="color:#93c5fd;font-size:0.9rem;font-weight:600;">
                <i class="fa-solid fa-rotate"></i> 재시도 중 ${total}건
            </div>
            <div style="color:#64748b;font-size:0.7rem;">30초마다 자동 갱신</div>
        </div>`;
}

// [D-5] 리스트 영역만
function _renderPendingRetriesListInnerHtml(items) {
    if (!items || items.length === 0) {
        return `<div style="text-align:center;padding:40px 20px;color:#64748b;font-size:0.88rem;">현재 재시도 대기 중인 통보문이 없습니다.</div>
            <div id="pending-retries-pagination" class="pagination"></div>`;
    }
    const rows = items.map(p => {
        const reasonLabel = p.reason === 'API_RATE_LIMIT'
            ? '<span style="color:#fca5a5;background:rgba(239,68,68,0.1);padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:600;"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> AI 할당량 초과</span>'
            : '<span style="color:#fcd34d;background:rgba(245,158,11,0.1);padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:600;"><i class="fa-solid fa-pen-to-square" aria-hidden="true"></i> 빈 양식 판정</span>';
        const firstSeenStr = p.firstSeen ? new Date(p.firstSeen).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
        const elapsedStr = formatElapsed(p.elapsedMs);
        const safeId = String(p.reportId).replace(/"/g, '&quot;');
        const rawContainerId = `raw-${safeId.replace(/[^a-zA-Z0-9]/g, '_')}`;
        return `
            <div style="padding:12px 14px;background:rgba(59,130,246,0.05);border:1px solid rgba(59,130,246,0.2);border-radius:10px;margin-bottom:8px;">
                <div style="display:flex;align-items:flex-start;gap:10px;">
                    <i class="fa-solid fa-rotate" style="color:#3b82f6;flex-shrink:0;font-size:1.1rem;margin-top:2px;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="color:#cbd5e1;font-size:0.9rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.title || p.reportId}</div>
                        <div style="margin-top:4px;">${reasonLabel}</div>
                        <div style="color:#94a3b8;font-size:0.72rem;margin-top:4px;">
                            최초 감지 ${firstSeenStr} · 경과 ${elapsedStr} · 재시도 ${p.retryCount || 0}회
                        </div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
                        <button onclick="togglePendingRawText('${safeId}', '${rawContainerId}')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);border-radius:6px;color:#cbd5e1;padding:6px 10px;cursor:pointer;font-size:0.72rem;white-space:nowrap;font-weight:500;" title="기상청 원문 보기">
                            <i class="fa-solid fa-file-lines"></i> 원문 보기
                        </button>
                        <button onclick="removePendingRetry('${safeId}', '${(p.title || '').replace(/'/g, "\\'")}')" style="background:linear-gradient(135deg,#ef4444,#dc2626);border:none;border-radius:6px;color:#fff;padding:6px 10px;cursor:pointer;font-size:0.72rem;white-space:nowrap;font-weight:600;" title="재시도 대기열에서 제거">
                            <i class="fa-solid fa-trash"></i> 대기열 제거
                        </button>
                    </div>
                </div>
                <div id="${rawContainerId}" style="display:none;margin-top:10px;padding:10px;background:rgba(0,0,0,0.25);border:1px solid rgba(255,255,255,0.06);border-radius:6px;color:#cbd5e1;font-size:0.78rem;line-height:1.5;white-space:pre-wrap;max-height:280px;overflow:auto;"></div>
            </div>`;
    }).join('');
    return `${rows}
        <div id="pending-retries-pagination" class="pagination"></div>`;
}

// [하위 탭] 수집 실패 섹션 HTML (외곽 #collect-failures-section 래퍼 포함)
// items: 현재 페이지 항목, pagination: 전체 카운트/페이지 정보
function renderFailureSectionHtml(items, pagination) {
    return `<div id="collect-failures-section">${_renderFailureSectionInnerHtml(items, pagination)}</div>`;
}

// [내부] 수집 실패 섹션의 innerHTML 만 생성.
// [D-5] [header 영역] + [list 영역 (#collect-failures-list)] 구조
function _renderFailureSectionInnerHtml(items, pagination) {
    const total = (pagination && pagination.total) || 0;
    return `${_renderFailureHeaderHtml(total)}
        <div id="collect-failures-list">${_renderFailureListInnerHtml(items)}</div>`;
}

// [D-5] 수집 실패 섹션 헤더 (카운트 + 전체 삭제 버튼)
function _renderFailureHeaderHtml(total) {
    return `<div style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;">
            <div style="color:#fca5a5;font-size:0.9rem;font-weight:600;">
                <i class="fa-solid fa-triangle-exclamation"></i> 수집 실패 ${total}건
            </div>
            <button onclick="clearAllCollectFailuresAndRefresh()" style="padding:5px 12px;background:linear-gradient(135deg,#16a34a,#15803d);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:0.78rem;font-weight:600;">
                <i class="fa-solid fa-check"></i> 전체 삭제
            </button>
        </div>`;
}

// [D-5] 리스트 영역만
function _renderFailureListInnerHtml(items) {
    if (!items || items.length === 0) {
        return `<div style="text-align:center;padding:40px 20px;color:#64748b;font-size:0.88rem;">수집 실패 기록이 없습니다.</div>
            <div id="collect-failures-pagination" class="pagination"></div>`;
    }
    const rows = items.map(f => {
        const time = f.failedAt ? new Date(f.failedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
        return `
            <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;background:rgba(239,68,68,0.06);border:1px solid rgba(239,68,68,0.15);border-radius:10px;margin-bottom:8px;">
                <i class="fa-solid fa-circle-xmark" style="color:#ef4444;flex-shrink:0;font-size:1.1rem;"></i>
                <div style="flex:1;min-width:0;">
                    <div style="color:#fca5a5;font-size:0.9rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${f.title || f.reportId}</div>
                    <div style="color:#94a3b8;font-size:0.75rem;margin-top:3px;">ID: ${f.reportId} | ${f.retriesUsed || 5}회 시도 | ${time}</div>
                    <div style="color:#f87171;font-size:0.75rem;margin-top:2px;">${f.error || ''}</div>
                </div>
                <button onclick="deleteOneCollectFailure('${f.reportId}')" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.1);border-radius:6px;color:#94a3b8;padding:6px 10px;cursor:pointer;font-size:0.75rem;white-space:nowrap;" title="이 항목 삭제">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>`;
    }).join('');
    return `${rows}
        <div id="collect-failures-pagination" class="pagination"></div>`;
}

// [하위 탭 전환] 하위 탭 버튼 클릭 시 호출
//  - 허용 키: review(검토 필요), retry(재시도 중), fail(수집 실패), dmdw(dmdw 오류 — 신규)
window.switchErrorSubTab = function (key) {
    if (!['review', 'retry', 'fail', 'dmdw'].includes(key)) return;
    currentErrorSubTab = key;
    const inner = document.getElementById('alert-top-content');
    if (inner) renderErrorListTab(inner);
};

// ============================================================================
// [신규] dmdw 자식 해역 크롤러 오류 섹션 렌더링 + 액션
// ----------------------------------------------------------------------------
// 데이터 소스: GET /api/admin/dmdw-errors (data/dmdw_errors.json 의 항목 배열)
// 표시 정책:
//   - 미확인(acknowledged=false): 진한 배경 + [확인] 버튼 + [삭제] 버튼
//   - 사용자 확인 (manual): 흐릿 + ✓ 표시 + [삭제] 버튼만
//   - 자동 확인 (auto-recovered): 흐릿 + "자동확인" 라벨 + [삭제] 버튼만
//   - type 'recovered': 초록 톤
//   - type 'login_fail_credential': 빨간 톤
//   - type 'login_fail_network': 노란 톤
// ============================================================================

function renderDmdwErrorsSectionHtml(items) {
    if (!items || items.length === 0) {
        return `<div style="text-align:center;padding:40px 20px;color:#64748b;font-size:0.88rem;">dmdw 오류 기록이 없습니다.</div>`;
    }

    // 타입별 색상 팔레트
    const palette = {
        'recovered':              { bg: 'rgba(34,197,94,0.08)',  bd: 'rgba(34,197,94,0.25)',  ic: '#22c55e' },
        'login_fail_credential':  { bg: 'rgba(239,68,68,0.08)',  bd: 'rgba(239,68,68,0.25)',  ic: '#ef4444' },
        'login_fail_network':     { bg: 'rgba(245,158,11,0.08)', bd: 'rgba(245,158,11,0.25)', ic: '#f59e0b' }
    };
    const defaultPal = { bg: 'rgba(100,116,139,0.08)', bd: 'rgba(100,116,139,0.25)', ic: '#94a3b8' };

    const rows = items.map(e => {
        const pal = palette[e.type] || defaultPal;
        const time = e.detectedAt ? new Date(e.detectedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
        const isAck = !!e.acknowledged;
        const ackBadge = isAck
            ? (e.acknowledgedReason === 'auto-recovered'
                ? `<span style="display:inline-block;padding:2px 8px;background:rgba(59,130,246,0.15);color:#93c5fd;border-radius:6px;font-size:0.7rem;font-weight:600;">자동확인</span>`
                : `<span style="display:inline-block;padding:2px 8px;background:rgba(34,197,94,0.15);color:#86efac;border-radius:6px;font-size:0.7rem;font-weight:600;">✓ 확인됨</span>`)
            : '';
        const ackTime = isAck && e.acknowledgedAt
            ? `<span style="font-size:0.7rem;color:#94a3b8;margin-left:6px;">${new Date(e.acknowledgedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</span>`
            : '';
        const opacity = isAck ? '0.55' : '1';
        const detailLine = e.detail
            ? `<div style="margin-top:4px;font-size:0.72rem;color:#64748b;"><i class="fa-solid fa-code" style="margin-right:4px;"></i>${escapeHtml(e.detail)}</div>`
            : '';
        const ackBtn = isAck
            ? ''
            : `<button onclick="acknowledgeDmdwError('${e.id}')" style="padding:5px 10px;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.72rem;font-weight:600;margin-right:4px;">
                    <i class="fa-solid fa-check"></i> 확인
               </button>`;
        const delBtn = `<button onclick="deleteDmdwError('${e.id}')" style="padding:5px 10px;background:rgba(239,68,68,0.15);color:#fca5a5;border:1px solid rgba(239,68,68,0.3);border-radius:6px;cursor:pointer;font-size:0.72rem;font-weight:600;">
                            <i class="fa-solid fa-trash"></i> 삭제
                        </button>`;

        return `
            <div style="display:flex;align-items:flex-start;gap:10px;padding:12px 14px;background:${pal.bg};border:1px solid ${pal.bd};border-radius:10px;margin-bottom:8px;opacity:${opacity};">
                <i class="fa-solid fa-circle-exclamation" style="color:${pal.ic};flex-shrink:0;font-size:1.1rem;margin-top:2px;"></i>
                <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                        <span style="font-size:0.88rem;font-weight:700;color:#e2e8f0;">${escapeHtml(e.title)}</span>
                        ${ackBadge}${ackTime}
                    </div>
                    <div style="font-size:0.78rem;color:#94a3b8;margin-bottom:4px;"><i class="fa-solid fa-calendar-day" aria-hidden="true"></i> ${time}</div>
                    <div style="font-size:0.8rem;color:#cbd5e1;line-height:1.5;">${escapeHtml(e.body)}</div>
                    ${detailLine}
                </div>
                <div style="display:flex;flex-direction:column;gap:4px;flex-shrink:0;">
                    ${ackBtn}
                    ${delBtn}
                </div>
            </div>`;
    }).join('');

    return `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <span style="font-size:0.85rem;color:#94a3b8;">${items.length} 건 (최신순)</span>
            <button onclick="deleteAllDmdwErrors()" style="padding:5px 12px;background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:0.78rem;font-weight:600;">
                <i class="fa-solid fa-trash"></i> 전체 삭제
            </button>
        </div>
        ${rows}`;
}

// HTML 이스케이프 헬퍼 (XSS 방지)
//  - 메시지 본문에 <, >, &, " 같은 문자가 있어도 안전하게 표시
function escapeHtml(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// [액션] 개별 확인
//  - POST /api/admin/dmdw-errors/:id/acknowledge
//  - 성공 시 해당 탭 다시 그리기
window.acknowledgeDmdwError = async function (id) {
    try {
        const r = await fetch(`/api/admin/dmdw-errors/${encodeURIComponent(id)}/acknowledge`, { method: 'POST' });
        if (!r.ok) {
            alert('확인 처리 실패');
            return;
        }
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) { alert('확인 처리 오류: ' + e.message); }
};

// [액션] 개별 삭제
//  - DELETE /api/admin/dmdw-errors/:id
window.deleteDmdwError = async function (id) {
    if (!confirm('이 dmdw 오류 기록을 영구 삭제하시겠습니까?')) return;
    try {
        const r = await fetch(`/api/admin/dmdw-errors/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!r.ok) {
            alert('삭제 실패');
            return;
        }
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) { alert('삭제 오류: ' + e.message); }
};

// [액션] 전체 삭제 (초기화)
//  - DELETE /api/admin/dmdw-errors
window.deleteAllDmdwErrors = async function () {
    if (!confirm('dmdw 오류 기록을 모두 삭제하시겠습니까? (이력 복구 불가)')) return;
    try {
        const r = await fetch(`/api/admin/dmdw-errors`, { method: 'DELETE' });
        if (!r.ok) {
            alert('전체 삭제 실패');
            return;
        }
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) { alert('전체 삭제 오류: ' + e.message); }
};

// [원문 보기] 재시도 중 항목의 원문 텍스트를 토글 표시
// [D-7] 펼침/접힘 상태를 _expandedRawIds 에 기록 →
//   자동 갱신(30초)/부분 갱신 후 _restoreExpandedRawTexts() 가 복원.
window.togglePendingRawText = async function (reportId, containerId) {
    const box = document.getElementById(containerId);
    if (!box) return;
    if (box.style.display === 'block') {
        box.style.display = 'none';
        _expandedRawIds.delete(reportId);
        return;
    }
    box.style.display = 'block';
    _expandedRawIds.add(reportId);
    box.textContent = '원문 불러오는 중...';
    try {
        const res = await fetch(`/api/admin/pending-retries/${encodeURIComponent(reportId)}/raw`);
        if (!res.ok) {
            box.textContent = '원문을 가져오지 못했습니다.';
            return;
        }
        const data = await res.json();
        box.textContent = data.rawText && data.rawText.trim().length > 0
            ? data.rawText
            : '(원문이 비어 있습니다.)';
    } catch (e) {
        box.textContent = '원문 조회 오류: ' + e.message;
    }
};

// [대기열 제거] 특정 항목을 pendingRetries에서 제거
window.removePendingRetry = async function (reportId, title) {
    const confirmMsg = `"${title || reportId}"\n\n재시도 대기열에서 제거하시겠습니까?\n\n` +
        `· AI 자동 재시도가 중단됩니다\n` +
        `· 관리자 지속 알림이 더 이상 발송되지 않습니다\n` +
        `· 이 통보문은 다시 자동 수집 대상이 되지 않습니다\n\n` +
        `이미 다른 방법으로 반영하신 경우 선택하세요.`;
    if (!confirm(confirmMsg)) return;
    try {
        const res = await fetch(`/api/admin/pending-retries/${encodeURIComponent(reportId)}`, { method: 'DELETE' });
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            alert('제거 실패: ' + (err.error || res.status));
            return;
        }
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) {
        alert('제거 오류: ' + e.message);
    }
};

// [검토 필요] 개별 확인완료 처리
window.acknowledgeReviewItem = async function (reportId) {
    try {
        await fetch('/api/admin/review-needed/acknowledge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reportId })
        });
        // UI 새로고침
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **목록만 다시 그려지고 처리는 안 됐다** —
        //   운영자는 처리된 줄 알지만 다음에 그대로 다시 뜬다.
        console.warn('[관리자] 처리 요청 실패 — 목록만 다시 그렸다(실제로는 안 지워졌다):', e && e.message);
    }
};

// [검토 필요] 전체 확인완료 처리
window.acknowledgeAllReviews = async function () {
    try {
        await fetch('/api/admin/review-needed/acknowledge-all', { method: 'POST' });
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **목록만 다시 그려지고 처리는 안 됐다** —
        //   운영자는 처리된 줄 알지만 다음에 그대로 다시 뜬다.
        console.warn('[관리자] 처리 요청 실패 — 목록만 다시 그렸다(실제로는 안 지워졌다):', e && e.message);
    }
};

// 개별 실패 기록 삭제
window.deleteOneCollectFailure = async function (reportId) {
    try {
        const res = await fetch('/api/admin/collect-failures');
        if (!res.ok) return;
        let failures = await res.json();
        failures = failures.filter(f => f.reportId !== reportId);
        // 전체 삭제 후 남은 것만 다시 저장
        await fetch('/api/admin/collect-failures', { method: 'DELETE' });
        for (const f of failures) {
            await fetch('/api/admin/collect-failures', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(f)
            });
        }
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **목록만 다시 그려지고 처리는 안 됐다** —
        //   운영자는 처리된 줄 알지만 다음에 그대로 다시 뜬다.
        console.warn('[관리자] 처리 요청 실패 — 목록만 다시 그렸다(실제로는 안 지워졌다):', e && e.message);
    }
};

// 전체 실패 기록 삭제 및 새로고침
window.clearAllCollectFailuresAndRefresh = async function () {
    try {
        await fetch('/api/admin/collect-failures', { method: 'DELETE' });
        const inner = document.getElementById('alert-top-content');
        if (inner) renderErrorListTab(inner);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **목록만 다시 그려지고 처리는 안 됐다** —
        //   운영자는 처리된 줄 알지만 다음에 그대로 다시 뜬다.
        console.warn('[관리자] 처리 요청 실패 — 목록만 다시 그렸다(실제로는 안 지워졌다):', e && e.message);
    }
};

// ============================================================================
// (종합 통계) 상단 '종합 통계' 탭 — [이용자 현황] [사용량 통계] 하위탭 컨테이너
// ============================================================================

/**
 * 종합 통계 탭을 렌더링합니다. (기존 '이용자 현황' 상단 탭을 대체)
 *
 * 2개 하위 탭으로 구성:
 *  1. [이용자 현황] 기존 renderUnifiedUsersContent() 를 그대로 호출 (구독 현황/방문자 통계 유지).
 *  2. [사용량 통계] 신규 renderUsageStatsContent() (admin_collect.js) — 기능별 사용량 분석.
 *
 * [하위호환] switchUnifiedAdminTab('users') 로 진입해도 이 함수가 호출되며, 기본 활성
 *   하위탭은 [이용자 현황] 이라 기존 동작과 동일하게 보인다.
 *
 * [연계]
 *  - admin.js → switchUnifiedAdminTab('stats'|'users') 에서 호출
 *  - admin.js → renderUnifiedUsersContent() (이용자 현황 하위탭)
 *  - admin_collect.js → renderUsageStatsContent() (사용량 통계 하위탭)
 */
function renderUnifiedComprehensiveStats(container) {
    var subTabs = [
        { id: 'users', name: '이용자 현황', icon: 'fa-chart-pie' },
        { id: 'usage', name: '사용량 통계', icon: 'fa-gauge-high' }
    ];

    container.innerHTML = '<div class="admin-section-title"><i class="fa-solid fa-chart-line" style="color:#60a5fa;"></i> 종합 통계</div>'
        + '<div class="admin-sub-tabs">'
        + subTabs.map(function (t) {
            return '<button class="comp-stats-sub-tab" data-tab="' + t.id + '" onclick="window.switchComprehensiveStatsSubTab(\'' + t.id + '\')">'
                + '<i class="fa-solid ' + t.icon + '"></i> ' + t.name
                + '</button>';
        }).join('')
        + '</div>'
        + '<div id="comp-stats-sub-content"></div>';

    /**
     * 종합 통계 하위 탭 전환
     *  - users: 기존 이용자 현황(구독 현황/방문자 통계) — renderUnifiedUsersContent 재사용 (변형 X)
     *  - usage: 신규 사용량 통계 — renderUsageStatsContent (admin_collect.js)
     */
    window.switchComprehensiveStatsSubTab = function (tabId) {
        document.querySelectorAll('.comp-stats-sub-tab').forEach(function (btn) {
            if (btn.dataset.tab === tabId) btn.classList.add('active');
            else btn.classList.remove('active');
        });
        var subContent = document.getElementById('comp-stats-sub-content');
        if (!subContent) return;

        if (tabId === 'usage') {
            if (typeof renderUsageStatsContent === 'function') {
                renderUsageStatsContent(subContent);
            } else {
                subContent.innerHTML = '<div style="color:#64748b;text-align:center;padding:40px;">사용량 통계 모듈을 불러올 수 없습니다.</div>';
            }
        } else {
            // 기존 이용자 현황 — 절대 변형하지 않고 그대로 호출
            if (typeof renderUnifiedUsersContent === 'function') {
                renderUnifiedUsersContent(subContent);
            } else {
                subContent.innerHTML = '<div style="color:#64748b;text-align:center;padding:40px;">이용자 현황 모듈을 불러올 수 없습니다.</div>';
            }
        }
    };

    // 기본 하위 탭: 이용자 현황 (기존 동작 유지)
    window.switchComprehensiveStatsSubTab('users');
}

// ============================================================================
// (이용자 현황) 앱 이용자 현황 탭 렌더링
// ============================================================================

/**
 * 앱 이용자 현황 탭을 렌더링합니다.
 *
 * 2개 하위 탭으로 구성:
 * 1. [구독 현황] 푸시 구독자 수 + 해역별 구독자 분포 트리
 * 2. [방문자 통계] 기존 방문자 통계 (그래프, 필터, 상세 테이블) 그대로 통합
 *
 * [데이터 소스]
 * - GET /api/push-subscriber-stats → 구독자 수 + 해역별 카운트
 * - GET /api/stats/visitors → 날짜별/시간대별 방문 통계 (admin_collect.js에서 렌더)
 *
 * [연계]
 * - admin.js → showUnifiedAdminModal()에서 'users' 탭으로 이 함수를 호출
 * - admin_collect.js → renderUnifiedStatsContent()를 방문자 통계 하위탭에서 호출
 * - routes/push.js → /api/push-subscriber-stats API
 */
async function renderUnifiedUsersContent(container) {
    // 하위 탭 3개: 구독 현황 / 방문자 통계 / 사용자 소속(직군) 현황
    var subTabs = [
        { id: 'subscriber', name: '구독 현황', icon: 'fa-bell' },
        { id: 'visitor', name: '방문자 통계', icon: 'fa-chart-line' },
        { id: 'affiliation', name: '사용자 소속(직군) 현황', icon: 'fa-user-tag' }
    ];

    container.innerHTML = '<div class="admin-section-title"><i class="fa-solid fa-chart-pie" style="color:#8b5cf6;"></i> 앱 이용자 현황</div>'
        + '<div class="admin-sub-tabs">'
        + subTabs.map(function(t) {
            return '<button class="users-sub-tab" data-tab="' + t.id + '" onclick="window.switchUsersSubTab(\'' + t.id + '\')">'
                + '<i class="fa-solid ' + t.icon + '"></i> ' + t.name
                + '</button>';
        }).join('')
        + '</div>'
        + '<div id="users-sub-content"></div>';

    /**
     * 이용자 현황 하위 탭 전환
     * - subscriber: 구독자 수 카드 + 해역별 구독자 분포 트리
     * - visitor: 기존 방문자 통계 (그래프, 필터, 테이블) — admin_collect.js에서 렌더
     *
     * [연계] admin_collect.js → renderUnifiedStatsContent()
     */
    window.switchUsersSubTab = function(tabId) {
        document.querySelectorAll('.users-sub-tab').forEach(function(btn) {
            if (btn.dataset.tab === tabId) btn.classList.add('active');
            else btn.classList.remove('active');
        });
        var subContent = document.getElementById('users-sub-content');
        if (!subContent) return;

        if (tabId === 'subscriber') {
            renderSubscriberTab(subContent);
        } else if (tabId === 'visitor') {
            // 기존 방문자 통계 렌더 함수 호출 (admin_collect.js에 정의)
            if (typeof renderUnifiedStatsContent === 'function') {
                renderUnifiedStatsContent(subContent);
            } else {
                subContent.innerHTML = '<div style="color:#64748b;text-align:center;padding:40px;">방문자 통계 모듈을 불러올 수 없습니다.</div>';
            }
        } else if (tabId === 'affiliation') {
            renderAffiliationTab(subContent);
        }
    };

    // 기본 하위 탭: 구독 현황
    window.switchUsersSubTab('subscriber');
}

/**
 * 사용자 소속(직군) 현황 하위 탭 렌더링
 *
 * [표시 항목]
 * 1. 총 응답자 수 요약 카드
 * 2. 직군 분포 도넛 차트 (좌) + 상세 표(직군/인원/비율) (우)
 *
 * [데이터 소스]
 * - GET /api/stats/affiliations → 설문(소속 문항) 기반 기기별 최신 소속 집계
 *
 * [연계] renderUnifiedUsersContent() → switchUsersSubTab('affiliation')
 */
let affiliationChart = null; // 직군 분포 차트 인스턴스 (재생성 시 파괴용)

async function renderAffiliationTab(container) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';
    try {
        var res = await fetch('/api/stats/affiliations');
        var data = res.ok ? await res.json() : { distribution: [], totalRespondents: 0 };
        var dist = data.distribution || [];
        var total = data.totalRespondents || 0;

        if (!dist.length) {
            container.innerHTML = '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:40px;text-align:center;color:#94a3b8;">'
                + '<i class="fa-solid fa-user-tag" style="font-size:1.6rem;color:#475569;margin-bottom:10px;display:block;"></i>'
                + '설문(소속 문항)에 응답한 사용자가 아직 없습니다.</div>';
            return;
        }

        var palette = ['#3b82f6', '#8b5cf6', '#22d3ee', '#f59e0b', '#10b981', '#ec4899', '#60a5fa', '#a3a3a3', '#64748b'];
        var colorOf = function (i) { return palette[i % palette.length]; };

        // 상세 표 행 (직군 / 인원 / 비율) — 인원 많은 순(서버 정렬)
        var rows = dist.map(function (d, i) {
            var pct = total ? (d.count / total * 100) : 0;
            return '<tr style="border-bottom:1px solid rgba(255,255,255,0.05);">'
                + '<td style="padding:9px 8px;color:#e2e8f0;font-size:0.84rem;">'
                + '<span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + colorOf(i) + ';margin-right:8px;vertical-align:middle;"></span>'
                + escapeHtmlAdminAff(d.name) + '</td>'
                + '<td style="padding:9px 8px;text-align:right;color:#fff;font-weight:700;font-size:0.84rem;">' + d.count.toLocaleString() + '명</td>'
                + '<td style="padding:9px 8px;text-align:right;color:#94a3b8;font-size:0.8rem;">' + pct.toFixed(1) + '%</td>'
                + '</tr>';
        }).join('');

        container.innerHTML =
            // 요약 카드
            '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:16px 20px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;"><i class="fa-solid fa-user-tag" style="margin-right:6px;color:#8b5cf6;"></i> 소속 설문 응답자</div>'
            + '<div style="font-size:1.6rem;font-weight:800;color:#8b5cf6;">' + total.toLocaleString() + '<span style="font-size:0.85rem;font-weight:400;color:#64748b;">명</span></div>'
            + '</div>'
            // 차트 + 표 2단
            + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:stretch;">'
            + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:16px;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;margin-bottom:10px;font-weight:600;"><i class="fa-solid fa-chart-pie" style="margin-right:4px;color:#22d3ee;"></i> 직군 분포</div>'
            + '<div style="height:240px;position:relative;"><canvas id="affiliation-chart"></canvas></div>'
            + '</div>'
            + '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:16px;overflow-x:auto;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;margin-bottom:10px;font-weight:600;"><i class="fa-solid fa-table-list" style="margin-right:4px;color:#22d3ee;"></i> 상세 (인원 많은 순)</div>'
            + '<table style="width:100%;border-collapse:collapse;">'
            + '<thead><tr style="border-bottom:1px solid rgba(255,255,255,0.12);">'
            + '<th style="padding:8px;text-align:left;color:#64748b;font-size:0.74rem;font-weight:600;">직군</th>'
            + '<th style="padding:8px;text-align:right;color:#64748b;font-size:0.74rem;font-weight:600;">인원</th>'
            + '<th style="padding:8px;text-align:right;color:#64748b;font-size:0.74rem;font-weight:600;">비율</th>'
            + '</tr></thead><tbody>' + rows + '</tbody></table>'
            + '</div>'
            + '</div>';

        // 도넛 차트 렌더
        if (affiliationChart) { try { affiliationChart.destroy(); } catch (e) { /* 이미 없어졌거나 정리된 뒤일 수 있다 — 정리는 실패해도 그대로 둔다 */ } affiliationChart = null; }
        var el = document.getElementById('affiliation-chart');
        if (el && typeof Chart !== 'undefined') {
            affiliationChart = new Chart(el, {
                type: 'doughnut',
                data: {
                    labels: dist.map(function (d) { return d.name; }),
                    datasets: [{
                        data: dist.map(function (d) { return d.count; }),
                        backgroundColor: dist.map(function (_, i) { return colorOf(i); }),
                        borderColor: '#0c1120',
                        borderWidth: 2
                    }]
                },
                options: {
                    responsive: true, maintainAspectRatio: false,
                    cutout: '58%',
                    plugins: {
                        legend: { position: 'bottom', labels: { color: '#94a3b8', boxWidth: 12, font: { size: 11 }, padding: 10 } },
                        tooltip: {
                            callbacks: {
                                label: function (ctx) {
                                    var v = ctx.parsed || 0;
                                    var pct = total ? (v / total * 100).toFixed(1) : 0;
                                    return ' ' + ctx.label + ': ' + v.toLocaleString() + '명 (' + pct + '%)';
                                }
                            }
                        }
                    }
                }
            });
        }
    } catch (e) {
        container.innerHTML = '<div style="color:#ef4444;text-align:center;padding:30px;">소속 현황 로드 실패: ' + (e && e.message) + '</div>';
    }
}

// 소속명 HTML 이스케이프(설문 자유응답 대비)
function escapeHtmlAdminAff(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
}

/**
 * 구독 현황 하위 탭 렌더링
 *
 * [표시 항목]
 * 1. 푸시 구독자 수 요약 카드 (전체/FCM)
 * 2. 해역별 구독자 분포 트리 (대분류 > 중분류 > 소분류, 접이식)
 *
 * [데이터 소스]
 * - GET /api/push-subscriber-stats → 구독자 수 + 해역별 카운트
 *
 * [연계] renderUnifiedUsersContent() → switchUsersSubTab('subscriber')에서 호출
 */
/**
 * 구독 현황 하위 탭 렌더링
 *
 * [표시 항목]
 * 1. 구독자 요약 카드 (현재 총 구독자 수 + FCM/Web 구분)
 * 2. 전일/전월/전년 대비 증감 카드
 * 3. 구독자 추이 차트 (일별/주간/월별 전환 가능)
 * 4. 상세 증감 내역 테이블
 * 5. 해역별 구독자 분포 트리 (대분류 > 중분류 > 소분류, 접이식)
 *
 * [데이터 소스]
 * - GET /api/push-subscriber-stats → 현재 구독자 수 + 해역별 카운트
 * - GET /api/subscriber-history → 일별 구독자 스냅샷 (추이 분석용)
 * - GET/POST /api/admin/subscriber-audit → 죽은 등록표 점검 기록·지금 점검 (2026-11-18)
 *
 * [기준 2026-11-18] 큰 숫자·증감·그래프 = 「실제 수신자」(알림 켬·같은 기기 1명).
 *   등록 기기 수는 작은 글씨로 따로 보인다. 일별 기록에 active 가 없는 옛 날짜는 등록 기기 수로 그린다.
 *
 * [연계]
 * - renderUnifiedUsersContent() → switchUsersSubTab('subscriber')에서 호출
 * - services/subscriber_snapshot.js → 매일 자정 스냅샷 기록
 * - routes/push.js → /api/subscriber-history API
 */
let subscriberChart = null; // 구독자 추이 차트 인스턴스 (재생성 시 파괴용)

async function renderSubscriberTab(container) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';

    try {
        // ── 1. 데이터 3개를 동시에 요청 ──
        // (현재 구독자 수 + 일별 스냅샷 이력 + 구독/해지 이벤트 로그)
        var statsRes = await fetch('/api/push-subscriber-stats');
        var historyRes = await fetch('/api/subscriber-history');
        var eventsRes = await fetch('/api/subscriber-events').catch(function() { return { ok: false }; });
        var stats = statsRes.ok ? await statsRes.json() : { totalSubscribers: 0, fcmCount: 0, webCount: 0, zoneCounts: {} };
        var history = historyRes.ok ? await historyRes.json() : {};
        var events = eventsRes.ok ? await eventsRes.json() : {};
        // 죽은 등록표 점검이 마지막으로 언제·어떻게 끝났나 (services/subscriber_audit.js)
        var auditRes = await fetch('/api/admin/subscriber-audit').catch(function() { return { ok: false }; });
        var audit = auditRes.ok ? await auditRes.json() : null;

        // [2026-11-18] 화면의 기준 숫자 = 「실제 수신자」(알림 켬·같은 기기 1명).
        //   옛 서버 응답·옛 일별 기록에는 이 값이 없어 등록 기기 수(total)로 대신한다.
        var SV = window.AdminSubView;   // 계산(합계·ANDROID·iOS 나눠 읽기·증감)은 admin_subscriber_view.js
        var nowBy = SV.now(stats);       // { all, android, ios } — 옛 서버면 android·ios = null
        // 일별 기록에 active 가 처음 생긴 날 = 기준이 바뀐 날
        var basisDate = Object.keys(history).sort().filter(function(d) { return history[d].active != null; })[0] || null;
        // 일별 기록에 iOS 칸이 처음 생긴 날 = 나눠 세기 시작한 날
        var iosSince = Object.keys(history).sort().filter(function(d) { return history[d].ios; })[0] || null;

        // ── 2. 전일/전월/전년 대비 증감 계산 ──
        // KST 기준 오늘/어제/한달전/1년전 날짜 문자열 생성
        var now = new Date();
        var kstNow = new Date(now.getTime() + (9 * 60 * 60 * 1000));
        var todayStr = kstNow.toISOString().split('T')[0];

        // 어제 날짜
        var yesterdayDate = new Date(kstNow.getTime() - 86400000);
        var yesterdayStr = yesterdayDate.toISOString().split('T')[0];

        // 한 달 전 날짜
        var lastMonthDate = new Date(kstNow);
        lastMonthDate.setMonth(lastMonthDate.getMonth() - 1);
        var lastMonthStr = lastMonthDate.toISOString().split('T')[0];

        // 1년 전 날짜
        var lastYearDate = new Date(kstNow);
        lastYearDate.setFullYear(lastYearDate.getFullYear() - 1);
        var lastYearStr = lastYearDate.toISOString().split('T')[0];

        var currentTotal = nowBy.all.active;

        var PLATS = ['all', 'android', 'ios'];
        var PLAT_NAME = { all: '합계', android: 'ANDROID', ios: 'iOS' };
        var PLAT_COLOR = { all: '#818cf8', android: '#34d399', ios: '#e2e8f0' };
        var CARD = 'background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;';
        function fmtN(n) { return (typeof n === 'number') ? n.toLocaleString() : '–'; }

        // 증감 한 칸: 양수 초록 ▲ · 음수 빨강 ▼ · 0 회색 · 기록 없음 N/A · 기준이 다른 날 「기준 변경 전」
        function diffCell(diff) {
            if (diff === null || diff === 'basis') return '<span style="color:#64748b;">' + (diff === 'basis' ? '기준 변경 전' : 'N/A') + '</span>';
            if (diff === 0) return '<span style="color:#64748b;">0 ─</span>';
            return diff > 0 ? '<span style="color:#34d399;font-weight:700;">+' + diff.toLocaleString() + ' ▲</span>'
                : '<span style="color:#f87171;font-weight:700;">' + diff.toLocaleString() + ' ▼</span>';
        }
        function diffRow(label, pastStr) {
            return '<tr><td style="padding:8px 6px;border-bottom:1px solid rgba(255,255,255,0.05);color:#94a3b8;">' + label + '</td>'
                + PLATS.map(function(p) {
                    var cur = nowBy[p] ? nowBy[p].active : null;
                    return '<td style="padding:8px 6px;border-bottom:1px solid rgba(255,255,255,0.05);text-align:right;">' + diffCell(cur == null ? null : SV.diff(history, cur, pastStr, p)) + '</td>';
                }).join('') + '</tr>';
        }
        // ANDROID · iOS 카드 한 장
        function platCard(p, badgeStyle) {
            var n = nowBy[p];
            return '<div data-sub-card="' + p + '" style="flex:1;min-width:0;' + CARD + 'padding:14px;">'
                + '<span style="display:inline-block;font-size:0.75rem;font-weight:700;padding:3px 9px;border-radius:999px;' + badgeStyle + '">' + PLAT_NAME[p] + '</span>'
                + (n ? '<div style="font-size:1.75rem;font-weight:800;line-height:1.15;margin-top:8px;color:' + PLAT_COLOR[p] + ';">' + fmtN(n.active) + '<span style="font-size:0.85rem;font-weight:400;color:#64748b;margin-left:2px;">명</span></div>'
                    + '<div style="font-size:0.72rem;color:#64748b;line-height:1.6;margin-top:6px;">등록 ' + fmtN(n.total) + '<br>알림 끔 ' + fmtN(n.masterOff) + ' · 권한 꺼짐 ' + fmtN(n.osBlocked) + '<br>최근 30일 ' + fmtN(n.recent30) + '</div>'
                    : '<div style="font-size:0.78rem;color:#f59e0b;line-height:1.6;margin-top:10px;">나눠 센 값을 받지 못했습니다.</div>')
                + '</div>';
        }

        // ── 3. HTML 조립: 총계 → ANDROID·iOS(가로 2개) → 증감 현황 → 추이·상세 (전부 세로로 쌓는다 — 휴대폰에서 좌우 2단은 카드가 눌린다) ──
        var topHtml = '<div data-sub-card="all" style="' + CARD + 'padding:18px 14px;text-align:center;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;font-weight:600;"><i class="fa-solid fa-bell" style="margin-right:4px;"></i> 푸시 알림 구독자 · 총계</div>'
            + '<div style="font-size:2.4rem;font-weight:800;color:#3b82f6;line-height:1.1;margin-top:6px;">' + fmtN(nowBy.all.active) + '<span style="font-size:0.9rem;font-weight:400;color:#64748b;margin-left:2px;">명</span></div>'
            + '<div style="font-size:0.72rem;color:#64748b;line-height:1.6;margin-top:6px;">실제 수신자 (알림 켬 · 폰 권한 허용)<br>등록 기기 ' + fmtN(nowBy.all.total) + ' · 알림 끔 ' + fmtN(nowBy.all.masterOff)
            + ' · 권한 꺼짐 ' + fmtN(nowBy.all.osBlocked) + ' · 최근 30일 접속 ' + fmtN(nowBy.all.recent30) + '</div>'
            + '</div>'
            + '<div style="display:flex;gap:10px;margin-top:10px;">'
            + platCard('android', 'background:rgba(16,185,129,0.14);color:#6ee7b7;border:1px solid rgba(16,185,129,0.4);')
            + platCard('ios', 'background:rgba(148,163,184,0.14);color:#e2e8f0;border:1px solid rgba(148,163,184,0.45);')
            + '</div>'
            // 증감 현황 — 표 하나(칸 = 합계·ANDROID·iOS)
            + '<div style="font-size:0.82rem;color:#94a3b8;font-weight:700;margin:18px 2px 8px;">증감 현황</div>'
            + '<div style="' + CARD + 'padding:6px 10px 8px;">'
            + '<table id="sub-diff-table" style="width:100%;border-collapse:collapse;font-size:0.8rem;">'
            + '<tr><th></th>' + PLATS.map(function(p) { return '<th style="color:#64748b;font-weight:600;font-size:0.72rem;padding:7px 6px;border-bottom:1px solid rgba(255,255,255,0.08);text-align:right;">' + PLAT_NAME[p] + '</th>'; }).join('') + '</tr>'
            + diffRow('전일 대비', yesterdayStr) + diffRow('전월 대비', lastMonthStr) + diffRow('전년 대비', lastYearStr)
            + '</table>'
            + '<div style="font-size:0.68rem;color:#64748b;margin-top:8px;line-height:1.5;">'
            + (basisDate ? '※ ' + basisDate + ' 부터 실제 수신자 기준. 그 전 숫자는 등록 기기 수라 서로 빼지 않습니다.<br>' : '')
            + '※ iOS = 아이폰·아이패드에서 홈 화면에 추가해 구독한 사람. ' + (iosSince ? iosSince + ' 부터 따로 기록합니다.' : '아직 따로 기록한 날이 없습니다(내일부터 쌓입니다).')
            + '</div></div>'
            // 추이 그래프 + 상세 표 — 필터 [합계·ANDROID·iOS] 가 둘을 함께 바꾼다
            + '<div style="font-size:0.82rem;color:#94a3b8;font-weight:700;margin:18px 2px 8px;">구독자 추이 · 상세 내역</div>'
            + '<div style="' + CARD + 'padding:14px;margin-bottom:20px;">'
            + '<div style="display:flex;background:rgba(255,255,255,0.05);border-radius:9px;padding:3px;gap:3px;">'
            + PLATS.map(function(p) { return '<button onclick="window.switchSubPlat(\'' + p + '\')" id="btn-sub-plat-' + p + '" style="flex:1;padding:7px 0;border:none;border-radius:7px;background:transparent;color:#94a3b8;font-size:0.8rem;font-weight:700;cursor:pointer;">' + PLAT_NAME[p] + '</button>'; }).join('')
            + '</div>'
            + '<div id="sub-chart-legend" style="display:flex;gap:14px;font-size:0.72rem;margin-top:12px;align-items:center;flex-wrap:wrap;"></div>'
            + '<div style="height:180px;margin-top:6px;"><canvas id="subscriber-trend-chart"></canvas></div>'
            + '<div id="sub-chart-note" style="font-size:0.66rem;color:#475569;margin-top:6px;line-height:1.5;"></div>'
            + '<div style="display:flex;background:rgba(255,255,255,0.05);border-radius:9px;padding:3px;gap:3px;margin-top:12px;">'
            + [['daily', '일별'], ['weekly', '주간'], ['monthly', '월별']].map(function(t) { return '<button onclick="window.switchSubHistoryType(\'' + t[0] + '\')" id="btn-sub-' + t[0] + '" style="flex:1;padding:5px 0;border:none;border-radius:7px;background:transparent;color:#94a3b8;font-size:0.72rem;font-weight:700;cursor:pointer;">' + t[1] + '</button>'; }).join('')
            + '</div>'
            + '<div style="max-height:280px;overflow-y:auto;margin-top:6px;">'
            + '<table style="width:100%;border-collapse:collapse;font-size:0.8rem;">'
            + '<thead id="sub-history-table-head" style="position:sticky;top:0;background:#1e293b;color:#64748b;"></thead>'
            + '<tbody id="sub-history-table-body" style="color:#cbd5e1;"></tbody>'
            + '</table>'
            + '</div>'
            + '</div>';

        // ── 3.5 구독 유지율(이탈률) 카드 ──
        // 이벤트 로그 데이터를 기반으로 이번 주/이번 달/전체 기간의 유지율을 계산
        // 유지율 = 1 - (해지+만료) / (기간 시작 구독자 + 신규 구독)
        // 이벤트 데이터가 없으면 "데이터 수집 중" 표시

        /**
         * 특정 기간의 구독 유지율을 계산하는 함수
         *
         * [계산 방식]
         * 유지율 = (1 - 이탈자 / (기간 시작 시 구독자 + 신규)) × 100
         * - 이탈자 = 수동 해지(unsubscribe) + 만료 자동 정리(expired)
         * - 기간 시작 시 구독자 = 현재 구독자 - 신규 + 이탈자 (역산)
         *
         * @param {string} startDate - 집계 시작 날짜 (YYYY-MM-DD)
         * @param {string} endDate - 집계 종료 날짜 (YYYY-MM-DD)
         * @returns {Object} { rate: 유지율(%), subscribed: 신규, lost: 이탈, hasData: 데이터 유무 }
         */
        function calcRetention(startDate, endDate) {
            var totalSub = 0;   // 기간 내 신규 구독 수
            var totalUnsub = 0; // 기간 내 수동 해지 수
            var totalExpired = 0; // 기간 내 만료 정리 수
            var hasData = false;
            // 기준이 바뀐 날 이전 사건은 「등록표」 기준(교체가 신규·만료로 세어짐)이라 섞지 않는다.
            if (basisDate && basisDate > startDate) startDate = basisDate;

            Object.keys(events).forEach(function(dateStr) {
                if (dateStr >= startDate && dateStr <= endDate) {
                    var dayEvent = events[dateStr];
                    totalSub += (dayEvent.subscribe || 0);
                    totalUnsub += (dayEvent.unsubscribe || 0);
                    totalExpired += (dayEvent.expired || 0);
                    hasData = true;
                }
            });

            var totalLost = totalUnsub + totalExpired;
            // 기간 시작 시점의 구독자 수를 역산
            // 현재 구독자 = 시작 시 구독자 + 신규 - 이탈
            // 시작 시 구독자 = 현재 - 신규 + 이탈
            var startCount = currentTotal - totalSub + totalLost;
            // 분모: 기간 시작 시 구독자 + 신규 (이 중 얼마나 유지되었는지)
            var base = startCount + totalSub;
            var rate = base > 0 ? ((1 - totalLost / base) * 100) : 100;
            if (rate > 100) rate = 100;
            if (rate < 0) rate = 0;

            return {
                rate: rate.toFixed(1),
                subscribed: totalSub,
                lost: totalLost,
                unsubscribed: totalUnsub,
                expired: totalExpired,
                hasData: hasData
            };
        }

        // 이번 주 시작일 (월요일)
        var weekDay = kstNow.getUTCDay() || 7;
        var thisWeekStart = new Date(kstNow);
        thisWeekStart.setUTCDate(thisWeekStart.getUTCDate() - weekDay + 1);
        var thisWeekStartStr = thisWeekStart.toISOString().split('T')[0];

        // 이번 달 시작일
        var thisMonthStartStr = todayStr.substring(0, 7) + '-01';

        // 전체 기간 (이벤트 데이터의 첫 날짜 ~ 오늘)
        var allEventDates = Object.keys(events).sort();
        var firstEventDate = allEventDates.length > 0 ? allEventDates[0] : todayStr;

        var weekRetention = calcRetention(thisWeekStartStr, todayStr);
        var monthRetention = calcRetention(thisMonthStartStr, todayStr);
        var totalRetention = calcRetention(firstEventDate, todayStr);

        /**
         * 유지율 카드 항목 HTML 생성 함수
         * 게이지 바와 함께 유지율, 신규, 이탈 수치를 표시합니다.
         *
         * @param {string} label - 카드 제목 (예: "이번 주")
         * @param {Object} ret - calcRetention() 반환값
         * @returns {string} HTML 문자열
         */
        function retentionCard(label, ret) {
            if (!ret.hasData) {
                return '<div style="flex:1;min-width:100px;background:rgba(0,0,0,0.2);border-radius:10px;padding:14px;text-align:center;">'
                    + '<div style="font-size:0.75rem;color:#64748b;margin-bottom:6px;">' + label + '</div>'
                    + '<div style="font-size:0.82rem;color:#475569;">수집 중</div>'
                    + '</div>';
            }

            // 유지율에 따른 색상: 95%↑ 초록, 90%↑ 노랑, 그 이하 빨강
            var rateNum = parseFloat(ret.rate);
            var color = rateNum >= 95 ? '#22c55e' : (rateNum >= 90 ? '#f59e0b' : '#ef4444');

            // 게이지 바 너비 (유지율 %)
            var barWidth = Math.max(rateNum, 5); // 최소 5% 너비 (비어 보이지 않도록)

            return '<div style="flex:1;min-width:100px;background:rgba(0,0,0,0.2);border-radius:10px;padding:14px;text-align:center;">'
                + '<div style="font-size:0.75rem;color:#94a3b8;margin-bottom:6px;">' + label + '</div>'
                + '<div style="font-size:1.3rem;font-weight:800;color:' + color + ';margin-bottom:6px;">' + ret.rate + '%</div>'
                // 게이지 바
                + '<div style="height:4px;background:rgba(255,255,255,0.05);border-radius:2px;overflow:hidden;margin-bottom:8px;">'
                + '<div style="height:100%;width:' + barWidth + '%;background:' + color + ';border-radius:2px;transition:width 0.5s;"></div>'
                + '</div>'
                // 상세 수치: 신규 / 이탈(해지+만료)
                + '<div style="font-size:0.7rem;color:#64748b;">'
                + '<span style="color:#22c55e;">+' + ret.subscribed + '</span>'
                + ' / '
                + '<span style="color:#ef4444;">-' + ret.lost + '</span>'
                + (ret.expired > 0 ? '<span style="color:#475569;"> (만료 ' + ret.expired + ')</span>' : '')
                + '</div>'
                + '</div>';
        }

        var retentionHtml = '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:16px;margin-bottom:20px;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;margin-bottom:12px;font-weight:600;"><i class="fa-solid fa-shield-halved" style="margin-right:4px;color:#22c55e;"></i> 구독 유지율</div>'
            + '<div style="display:flex;gap:10px;flex-wrap:wrap;">'
            + retentionCard('이번 주', weekRetention)
            + retentionCard('이번 달', monthRetention)
            + retentionCard(basisDate ? basisDate.substring(5) + ' 이후' : '전체', totalRetention)
            + '</div>'
            + '</div>';

        // ── 3.6 죽은 등록표 점검 카드 ──
        // 앱을 지운 기기의 등록표를 FCM 에 「검사만」 물어 가려낸다(실제 알림은 가지 않음). 매일 23:40 자동.
        // ★점검이 실패했거나 한 번도 안 돌았으면 그대로 보여 준다 — 조용한 것이 이상 없는 것으로 보이지 않게.
        function auditLine(r) {
            if (!r) return '<span style="color:#f59e0b;">아직 점검한 적이 없습니다.</span>';
            var when = new Date(r.at + 9 * 3600000).toISOString().replace('T', ' ').substring(0, 16) + ' KST';
            var how = (r.trigger === 'cron' ? '자동' : '수동') + (r.apply ? '·정리' : '·검사만');
            if (!r.ok) return '<span style="color:#ef4444;">' + when + ' (' + how + ') 점검 실패 — ' + escapeHtmlAdminAff(r.error || '') + '</span>';
            return when + ' (' + how + ') · ' + r.checked + '건 검사 · 죽은 등록표 ' + r.dead + '건'
                + (r.apply ? ' 정리(이탈 ' + r.expired + ' · 교체 ' + r.replaced + ' · 알림 끈 기기 ' + r.off + ')' : ' (지우지 않음)')
                + (r.unknown > 0 ? ' · <span style="color:#f59e0b;">확인 못 함 ' + r.unknown + '건</span>' : '');
        }
        var auditHtml = '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:16px;margin-bottom:20px;">'
            + '<div style="font-size:0.82rem;color:#94a3b8;margin-bottom:8px;font-weight:600;"><i class="fa-solid fa-broom" style="margin-right:4px;color:#38bdf8;"></i> 죽은 등록표 점검 <span style="font-weight:400;color:#64748b;">(매일 23:40 자동 · 알림은 가지 않음)</span></div>'
            + '<div style="font-size:0.78rem;color:#cbd5e1;line-height:1.6;margin-bottom:10px;">'
            + '<div><span style="color:#64748b;">마지막 점검</span> <span id="sub-audit-line">' + (audit ? auditLine(audit.lastRun) : '<span style="color:#ef4444;">점검 기록을 불러오지 못했습니다.</span>') + '</span></div>'
            // 「검사만」을 누르면 위 줄이 바뀌므로, 실제로 정리까지 끝난 마지막 때를 따로 둔다.
            // 26시간 넘게 정리가 없으면 빨갛게 — 밤 자동 점검이 실패했거나 아예 안 돈 것이다.
            + (audit ? '<div><span style="color:#64748b;">마지막 정리</span> ' + (function() {
                var a = audit.lastApplied;
                if (!a) return '<span style="color:#f59e0b;">아직 정리한 적이 없습니다.</span>';
                var stale = (Date.now() - a.at) > 26 * 3600000;
                return (stale ? '<span style="color:#ef4444;">' : '<span>') + auditLine(a)
                    + (stale ? ' — 26시간 넘게 정리가 돌지 않았습니다(자동 점검 실패 가능).' : '') + '</span>';
            })() + '</div>' : '')
            + '</div>'
            + '<div style="display:flex;gap:8px;">'
            + '<button onclick="window.runSubscriberAudit(false)" style="padding:7px 14px;border:1px solid rgba(255,255,255,0.15);border-radius:8px;background:transparent;color:#cbd5e1;font-size:0.78rem;font-weight:600;cursor:pointer;">검사만</button>'
            + '<button onclick="window.runSubscriberAudit(true)" style="padding:7px 14px;border:none;border-radius:8px;background:#3b82f6;color:#fff;font-size:0.78rem;font-weight:600;cursor:pointer;">검사 후 정리</button>'
            + '</div>'
            + '</div>';

        /**
         * 죽은 등록표 점검을 지금 돌린다.
         * 예: runSubscriberAudit(false) → 몇 건이 죽었는지 세기만 / (true) → 확인 창 뒤 정리하고 화면 새로 그림
         * @param {boolean} apply - true 면 죽은 등록표를 명단에서 지운다
         * [연계] → POST /api/admin/subscriber-audit (routes/admin.js → services/subscriber_audit.js runAudit)
         *          ← 위 점검 카드의 두 버튼
         */
        window.runSubscriberAudit = async function(apply) {
            if (apply && !confirm('죽은 등록표를 구독자 명단에서 지웁니다. 계속할까요?\n(지우기 전 명단 사본을 서버에 남깁니다. 알림은 발송되지 않습니다.)')) return;
            var line = document.getElementById('sub-audit-line');
            if (line) line.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> 점검 중… (1~2분 걸릴 수 있습니다)';
            try {
                var r = await (await fetch('/api/admin/subscriber-audit', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply: apply })
                })).json();
                if (apply && r.ok) { renderSubscriberTab(container); return; }
                if (line) line.innerHTML = auditLine(r);
            } catch (e) {
                if (line) line.innerHTML = '<span style="color:#ef4444;">점검 요청 실패 — ' + e.message + '</span>';
            }
        };

        // ── 4.5. 태풍 생성·소멸 알림 구독자 카드 ──
        // 태풍 알림은 해역 단위가 아니라 전국 단위 브로드캐스트(옵트인)라서
        // 해역별 분포 트리에 넣지 않고 독립 요약 카드로 표출한다.
        // typhoonOptIn = master ON + options.typhoon === true (발송 필터와 동일 기준)
        var typhoonCount = (typeof stats.typhoonOptIn === 'number') ? stats.typhoonOptIn : null;
        var typhoonHtml = '<div style="margin-bottom:20px;padding:14px 16px;background:rgba(139,92,246,0.08);border:1px solid rgba(139,92,246,0.25);border-radius:12px;display:flex;justify-content:space-between;align-items:center;">'
            + '<div style="display:flex;align-items:center;gap:10px;">'
            + '<i class="fa-solid fa-hurricane" style="color:#a78bfa;font-size:1.1rem;"></i>'
            + '<div>'
            + '<div style="font-weight:700;color:#fff;font-size:0.9rem;">태풍 생성·소멸 알림 구독자</div>'
            + '<div style="color:#94a3b8;font-size:0.72rem;margin-top:2px;">전국 단위 발송 · 설정에서 켠 사람만 수신 (옵트인)</div>'
            + '</div>'
            + '</div>'
            + '<span style="color:#a78bfa;font-weight:700;font-size:1.05rem;white-space:nowrap;">'
            + (typhoonCount !== null ? typhoonCount.toLocaleString() + '명' : 'N/A')
            + '</span>'
            + '</div>';

        // ── 5. 해역별 구독자 분포 (기존 로직 유지) ──
        var zoneHtml = '<div style="margin-bottom:12px;font-weight:700;color:#fff;font-size:0.95rem;display:flex;align-items:center;gap:8px;"><i class="fa-solid fa-map-location-dot" style="color:#3b82f6;"></i> 해역별 구독자 분포</div>';

        var zc = stats.zoneCounts || {};

        if (typeof SUB_REGION_ZONES !== 'undefined' && typeof getMainRegion === 'function') {
            var regionTree = {};
            for (var subName in SUB_REGION_ZONES) {
                var mainName = getMainRegion(subName);
                if (!regionTree[mainName]) regionTree[mainName] = {};
                regionTree[mainName][subName] = SUB_REGION_ZONES[subName];
            }

            var treeIdx = 0;
            Object.entries(regionTree).forEach(function(entry) {
                var mainRegion = entry[0], subRegions = entry[1];
                var mainMax = 0;
                Object.values(subRegions).forEach(function(szones) {
                    szones.forEach(function(z) { if ((zc[z] || 0) > mainMax) mainMax = zc[z]; });
                });

                zoneHtml += '<div style="margin-bottom:8px;border:1px solid rgba(255,255,255,0.05);border-radius:10px;overflow:hidden;">'
                    + '<div onclick="var el=document.getElementById(\'user-zone-' + treeIdx + '\');el.style.display=el.style.display===\'none\'?\'block\':\'none\';" style="padding:12px 14px;background:rgba(255,255,255,0.05);cursor:pointer;display:flex;justify-content:space-between;align-items:center;">'
                    + '<span style="font-weight:700;color:#fff;font-size:0.9rem;">' + mainRegion + '</span>'
                    + '<span style="color:#818cf8;font-weight:700;font-size:0.85rem;">' + mainMax + '명</span>'
                    + '</div>'
                    + '<div id="user-zone-' + treeIdx + '" style="display:none;padding:10px;background:rgba(0,0,0,0.2);">';

                Object.entries(subRegions).forEach(function(subEntry) {
                    var subRegion = subEntry[0], zones = subEntry[1];
                    var subMax = 0;
                    zones.forEach(function(z) { if ((zc[z] || 0) > subMax) subMax = zc[z]; });

                    zoneHtml += '<div style="margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.03);">'
                        + '<div style="display:flex;justify-content:space-between;margin-bottom:6px;padding-left:4px;">'
                        + '<span style="color:#3b82f6;font-size:0.82rem;font-weight:600;">' + subRegion + '</span>'
                        + '<span style="color:#64748b;font-size:0.78rem;">' + subMax + '명</span>'
                        + '</div>';

                    zones.forEach(function(z) {
                        var count = zc[z] || 0;
                        zoneHtml += '<div style="display:flex;justify-content:space-between;padding:3px 0 3px 16px;font-size:0.78rem;">'
                            + '<span style="color:#94a3b8;">○' + _zoneLabel(z) + '</span>'
                            + '<span style="color:#818cf8;font-weight:600;">' + count + '명</span>'
                            + '</div>';
                    });
                    zoneHtml += '</div>';
                });

                zoneHtml += '</div></div>';
                treeIdx++;
            });
        } else {
            zoneHtml += '<div style="color:#64748b;font-size:0.85rem;">해역 데이터를 불러올 수 없습니다.</div>';
        }

        // ── 6. 전체 HTML 조립 후 렌더링 ──
        container.innerHTML = topHtml + retentionHtml + auditHtml + typhoonHtml + zoneHtml;

        // ── 7. 차트 및 테이블 렌더링 ──
        // 이력 데이터를 날짜순으로 정렬
        var sortedDates = Object.keys(history).sort();
        var curType = 'daily';   // 일별·주간·월별
        var curPlat = 'all';     // 합계·ANDROID·iOS

        /**
         * 구독자 추이 그래프를 그린다(Chart.js 선 그래프).
         * 예: renderSubChart(rows, 'all') → ANDROID·iOS 두 선(왼쪽·오른쪽 눈금 따로) / (rows, 'ios') → iOS 한 선
         * @param {object[]} list - AdminSubView.rows() 결과(오래된 것 → 새 것)
         * @param {'all'|'android'|'ios'} plat
         * [연계] ← redrawSubHistory.  사용자 지시: 「총계 그래프는 모두를 의미하는 것으로 2개의 수치가 각각 한 그래프 안에서 표출되도록」
         *   눈금을 좌우로 따로 쓰는 까닭: 두 수의 크기가 크게 달라(천 명대와 0명대) 한 눈금이면 iOS 선이 바닥에 붙어 안 보인다.
         *   기록이 없는 날은 null 이라 선이 그 구간에서 끊긴다(0 으로 내려가지 않는다).
         */
        function renderSubChart(list, plat) {
            var canvas = document.getElementById('subscriber-trend-chart');
            if (!canvas) return;
            var ctx = canvas.getContext('2d');
            if (subscriberChart) subscriberChart.destroy();

            function line(p, axis) {
                return {
                    label: PLAT_NAME[p], data: list.map(function(r) { return r[p]; }), yAxisID: axis,
                    borderColor: PLAT_COLOR[p], borderWidth: 2.5, backgroundColor: 'transparent', fill: false, tension: 0.4, spanGaps: false,
                    pointBackgroundColor: PLAT_COLOR[p], pointBorderColor: PLAT_COLOR[p], pointRadius: 2.5, pointHoverRadius: 5
                };
            }
            var two = (plat === 'all');
            var tick = function(p) { return { color: two ? PLAT_COLOR[p] : '#64748b', font: { size: 10 }, precision: 0 }; };
            var scales = {
                x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 9 }, maxRotation: 45 } },
                y: { position: 'left', beginAtZero: false, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: tick(two ? 'android' : plat) }
            };
            if (two) scales.y1 = { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, ticks: tick('ios') };

            subscriberChart = new Chart(ctx, {
                type: 'line',
                data: { labels: list.map(function(r) { return r.short; }), datasets: two ? [line('android', 'y'), line('ios', 'y1')] : [line(plat, 'y')] },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: { legend: { display: false },
                        tooltip: { backgroundColor: '#1e293b', titleColor: '#fff', bodyColor: '#cbd5e1', padding: 10, cornerRadius: 8 }
                    },
                    scales: scales
                }
            });

            var legend = document.getElementById('sub-chart-legend');
            if (legend) legend.innerHTML = two
                ? '<span style="color:' + PLAT_COLOR.android + ';font-weight:700;">━ ANDROID <span style="color:#64748b;font-weight:400;">(왼쪽 눈금)</span></span>'
                  + '<span style="color:' + PLAT_COLOR.ios + ';font-weight:700;">━ iOS <span style="color:#64748b;font-weight:400;">(오른쪽 눈금)</span></span>'
                : '<span style="color:' + PLAT_COLOR[plat] + ';font-weight:700;">━ ' + PLAT_NAME[plat] + '</span>';
            var note = document.getElementById('sub-chart-note');
            if (note) note.textContent = two ? '두 수의 크기가 많이 달라 눈금을 따로 씁니다. iOS 선은 따로 기록하기 시작한 날부터 그려집니다.'
                : (plat === 'ios' && !list.some(function(r) { return r.ios != null; }) ? 'iOS 를 따로 기록한 날이 아직 없습니다.' : '');
        }

        /**
         * 상세 내역 표를 그린다(최근 것이 위).
         * 예: renderSubTable(rows, 'all') → 칸 = 기간·합계·ANDROID·iOS·증감(합계)  /  (rows, 'ios') → 기간·구독자 수·증감
         * @param {object[]} list - AdminSubView.rows() 결과  @param {'all'|'android'|'ios'} plat
         * [연계] ← redrawSubHistory.  기록이 없는 칸은 0 이 아니라 「–」.
         */
        function renderSubTable(list, plat) {
            var thead = document.getElementById('sub-history-table-head');
            var tbody = document.getElementById('sub-history-table-body');
            if (!thead || !tbody) return;
            var th = function(t, left) { return '<th style="padding:7px 6px;border-bottom:1px solid rgba(255,255,255,0.08);font-weight:600;font-size:0.72rem;text-align:' + (left ? 'left' : 'right') + ';">' + t + '</th>'; };
            var td = function(t, left, style) { return '<td style="padding:8px 6px;border-bottom:1px solid rgba(255,255,255,0.05);text-align:' + (left ? 'left' : 'right') + ';' + (style || '') + '">' + t + '</td>'; };
            var two = (plat === 'all');
            thead.innerHTML = '<tr>' + th('기간', true) + (two ? th('합계') + th('ANDROID') + th('iOS') : th('구독자 수')) + th('증감') + '</tr>';
            var data = SV.withDiff(list, plat).reverse();
            if (!data.length) { tbody.innerHTML = '<tr><td colspan="' + (two ? 5 : 3) + '" style="padding:20px;text-align:center;color:#475569;">아직 이력 데이터가 없습니다.</td></tr>'; return; }
            tbody.innerHTML = data.map(function(r) {
                var diffHtml = (r.diff === null) ? '<span style="color:#475569;">─</span>' : diffCell(r.diff);
                return '<tr>' + td(r.label, true)
                    + (two ? td(fmtN(r.all), false, 'font-weight:700;') + td(fmtN(r.android), false, 'color:#6ee7b7;') + td(fmtN(r.ios))
                        : td(r.value == null ? '–' : fmtN(r.value) + '명', false, 'font-weight:700;'))
                    + td(diffHtml) + '</tr>';
            }).join('');
        }

        // 지금 고른 [합계·ANDROID·iOS] × [일별·주간·월별] 로 그래프와 표를 함께 다시 그린다.
        function redrawSubHistory() {
            var mark = function(prefix, ids, on, onBg) {
                ids.forEach(function(k) {
                    var btn = document.getElementById(prefix + k);
                    if (btn) { btn.style.background = (k === on) ? onBg : 'transparent'; btn.style.color = (k === on) ? '#fff' : '#94a3b8'; }
                });
            };
            mark('btn-sub-plat-', PLATS, curPlat, '#3b82f6');
            mark('btn-sub-', ['daily', 'weekly', 'monthly'], curType, 'rgba(255,255,255,0.14)');
            var list = SV.rows(history, curType);
            renderSubChart(list, curPlat);
            renderSubTable(list, curPlat);
        }

        /** 조회 단위를 바꾼다. 예: switchSubHistoryType('weekly') → 주간(최근 12주)
         * @param {'daily'|'weekly'|'monthly'} type  [연계] ← 일별·주간·월별 단추 */
        window.switchSubHistoryType = function(type) { curType = type; redrawSubHistory(); };

        /** 보는 대상을 바꾼다. 예: switchSubPlat('ios') → iOS 한 선과 iOS 표
         * @param {'all'|'android'|'ios'} plat  [연계] ← 합계·ANDROID·iOS 단추(그래프와 표를 함께 바꾼다) */
        window.switchSubPlat = function(plat) { curPlat = plat; redrawSubHistory(); };

        // ── 8. 초기 렌더링: 일별 모드로 차트와 테이블 표시 ──
        // 이력 데이터가 있으면 차트를 그리고, 없으면 안내 메시지 표시
        if (sortedDates.length > 0) {
            window.switchSubHistoryType('daily');
        } else {
            // 아직 스냅샷 데이터가 없는 경우 (서비스 최초 적용 시)
            var chartArea = document.getElementById('subscriber-trend-chart');
            if (chartArea) {
                chartArea.parentElement.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#475569;font-size:0.82rem;">데이터 수집 중입니다. 내일부터 추이가 표시됩니다.</div>';
            }
            redrawSubHistory();   // 단추 표시·빈 표 안내(그래프 자리는 위 안내 글로 바뀌어 그리지 않는다)
        }

    } catch (e) {
        container.innerHTML = '<div style="text-align:center;padding:40px;color:#ef4444;">데이터 로드 실패: ' + e.message + '</div>';
    }
}

// (A) 특보 알림 섹션 렌더링 (4개 상위 하위탭)
//
// [사양] v7 최종 — 4 sub-tab 유지 (이름 변경):
//   1. 실시간 특보 알림 관리 (기존 유지 + 카운터 fix)
//   2. 오류 로그 — 이전 "특보 수집 오류" → 의심 사례 결정 UI 로 완전 교체
//   [삭제 2026-12-07] 「장부」(weather_alerts.json 원문 표출)·「특보 수정」(수동 입력/수정·수동 푸시) 탭 — 사용자 「장부, 특보수정 … 기능은 삭제」.
//     서버 GET /api/admin/weather-alerts-json · POST /api/admin/manual-alert · /manual-alert-release 도 함께 삭제(routes/admin.js).
//     특보 상태를 사람이 바꾸는 일은 「통보문 관찰 → ⚠ 관리자 확인 필요」(admin_bulletin_decide.js), 푸시는 「직접 발송」이 맡는다.
async function renderUnifiedAlertContent(container) {
    if (!adminAuthenticated.alert) return;

    const topTabs = [
        { id: 'alert-manage', name: '실시간 특보 알림 관리', icon: 'fa-tower-broadcast' },
        // 방재기상플랫폼 통보문 관찰기록(admin_bulletin_watch.js, 2026-11-15)
        { id: 'bulletin-watch', name: '통보문 관찰',          icon: 'fa-file-lines' },
        { id: 'error-log',    name: '오류 로그',              icon: 'fa-triangle-exclamation' },
        // [다시 붙임 2026-12-07] 수집 오류 목록(검토 필요·재시도 중·수집 실패·dmdw 오류) — 2026-11-15 뒤로 들어가는 길이 없었다.
        { id: 'error-list',   name: '수집 오류',              icon: 'fa-list-check' }
    ];

    container.innerHTML = `
        <div class="admin-sub-tabs">
            ${topTabs.map(t => `
                <button class="alert-top-tab" data-tab="${t.id}" onclick="switchAlertTopTab('${t.id}')">
                    <i class="fa-solid ${t.icon}"></i> ${t.name}
                </button>
            `).join('')}
        </div>
        <div id="alert-top-content"></div>
    `;

    window.switchAlertTopTab = function (topTabId) {
        // [정리] 다른 상위 탭으로 전환 시 오류 로그 탭의 자동 갱신 타이머 중단
        if (topTabId !== 'error-log' && typeof clearErrorListAutoRefresh === 'function') {
            clearErrorListAutoRefresh();
        }
        // 수집 오류 목록을 읽는 중에 다른 탭으로 옮기면, 늦게 온 응답이 새 탭 화면을 덮어쓰지 않게 한다.
        if (topTabId !== 'error-list') _errorListSeq++;
        document.querySelectorAll('.alert-top-tab').forEach(btn => {
            if (btn.dataset.tab === topTabId) btn.classList.add('active');
            else btn.classList.remove('active');
        });
        const topContent = document.getElementById('alert-top-content');
        if (!topContent) return;

        if (topTabId === 'alert-manage') {
            renderAlertManageSubTab(topContent);
        } else if (topTabId === 'bulletin-watch') {
            if (typeof window.renderBulletinWatchAdminTab === 'function') window.renderBulletinWatchAdminTab(topContent);
            else topContent.innerHTML = '<div style="padding:16px;color:#888">통보문 관찰 모듈 로드 실패(admin_bulletin_watch.js).</div>';
        } else if (topTabId === 'error-log') {
            renderErrorLogTab(topContent);
        } else if (topTabId === 'error-list') {
            renderErrorListTab(topContent);
        }
    };

    // 초기 상위 탭: 실시간 특보 알림 관리
    switchAlertTopTab('alert-manage');
}

// (A-1) 실시간 특보 알림 관리 하위탭 렌더링
function renderAlertManageSubTab(container) {
    const tabs = [
        { id: 'publish', name: '발표', icon: 'fa-bullhorn' },
        { id: 'active', name: '발효', icon: 'fa-check-circle' },
        { id: 'release', name: '해제', icon: 'fa-check' },
        { id: 'level', name: '격상/격하', icon: 'fa-arrow-up-right-dots' },
        { id: 'typhoon', name: '태풍 발생/소멸', icon: 'fa-hurricane' },
        { id: 'location', name: '위치기반', icon: 'fa-location-crosshairs' },
        { id: 'custom', name: '직접 발송', icon: 'fa-paper-plane' },
        { id: 'history', name: '발송 이력', icon: 'fa-history' }
    ];

    container.innerHTML = `
        <div class="admin-section-title" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div>
                <i class="fa-solid fa-tower-broadcast" style="color:#ef4444;"></i> 실시간 특보 알림 관리
            </div>
            <div id="alert-push-total-summary" style="font-size:0.85rem;color:#94a3b8;font-weight:500;display:flex;align-items:center;gap:6px;">
                <i class="fa-solid fa-chart-simple" style="color:#6366f1;"></i>
                <span>총 <span id="alert-push-total-sends" style="color:#e2e8f0;font-weight:700;">-</span>회 <span id="alert-push-total-count" style="color:#e2e8f0;font-weight:700;">-</span>개 푸시 발송</span>
            </div>
        </div>

        <div class="admin-sub-tabs">
            ${tabs.map(t => `
                <button class="alert-admin-tab" data-tab="${t.id}" onclick="switchAlertAdminTabInternal('${t.id}')">
                    ${t.name}
                </button>
            `).join('')}
        </div>

        <div id="alert-admin-inner-content"></div>
    `;

    window.switchAlertAdminTabInternal = function (subTabId) {
        document.querySelectorAll('.alert-admin-tab').forEach(btn => {
            if (btn.dataset.tab === subTabId) btn.classList.add('active');
            else btn.classList.remove('active');
        });

        const innerContainer = document.getElementById('alert-admin-inner-content');
        if (innerContainer) window.renderAlertAdminContent(subTabId, innerContainer);
    };

    // [push_counter] 누적 푸시 발송 요약 — /api/push-counter 사용 (500 한도 우회).
    // 기존: /api/push-history 의 length / Σh.count → push_history.json 의 500건 limit 때문에
    //       500 이상이 되면 더 이상 증가하지 않는 버그.
    // 신규: 별도 push_counter.json 에 누적 atomic write (모든 발송 경로 통합).
    window.refreshAlertPushTotalSummary = async function () {
        const sendsEl = document.getElementById('alert-push-total-sends');
        const countEl = document.getElementById('alert-push-total-count');
        if (!sendsEl || !countEl) return;
        try {
            const res = await fetch('/api/push-counter');
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const counter = await res.json();
            const totalSends = Number(counter && counter.totalSends) || 0;
            const totalCount = Number(counter && counter.totalCount) || 0;
            sendsEl.textContent = totalSends.toLocaleString();
            countEl.textContent = totalCount.toLocaleString();
        } catch (e) {
            sendsEl.textContent = '?';
            countEl.textContent = '?';
            console.warn('[Admin] 푸시 발송 요약 조회 실패:', e.message);
        }
    };
    refreshAlertPushTotalSummary();

    switchAlertAdminTabInternal('publish');
}

// ============================================================================
// (A-3) [오류 로그] 의심 사례 결정 UI — 이전 "특보 수집 오류" 의 자리.
// ============================================================================
// SPEC §"오류 로그 탭 - 의심 사례 표출 상세 사양" 구현.
//   - GET  /api/admin/marine/suspicious — currentCase + history 조회
//   - POST /api/admin/marine/suspicious/decide — 정상/비정상 결정 적용
//
// 30초 자동 갱신. 자동 처리 없음 — 관리자 수동 결정만 currentCase 를 정리.
function renderErrorLogTab(container) {
    container.innerHTML = `
        <div class="admin-section-title" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
            <div><i class="fa-solid fa-triangle-exclamation" style="color:#f59e0b;"></i> 오류 로그 (의심 사례 결정)</div>
            <div style="display:flex;gap:8px;align-items:center;">
                <span style="font-size:0.75rem;color:#64748b;" id="suspicious-updated-at">-</span>
                <button onclick="refreshErrorLog()" style="padding:6px 12px;background:rgba(245,158,11,0.15);border:1px solid rgba(245,158,11,0.4);border-radius:6px;color:#fbbf24;cursor:pointer;font-size:0.8rem;font-weight:600;">
                    <i class="fa-solid fa-rotate"></i> 새로고침
                </button>
            </div>
        </div>
        <div style="margin-bottom:12px;color:#94a3b8;font-size:0.78rem;">
            <i class="fa-solid fa-info-circle"></i> mmis 응답에서 사전 예고 없이 3개 이상 zone 이 갑자기 사라지면 의심 사례로 분류됩니다.
            관리자 결정 (정상/비정상) 전까지 자동 처리하지 않습니다. (10분마다 push 재발사)
        </div>
        <div id="suspicious-case-section">로딩 중...</div>
        <div id="suspicious-history-section" style="margin-top:18px;"></div>
    `;
    refreshErrorLog();
    if (errorListAutoRefreshTimer) clearInterval(errorListAutoRefreshTimer);
    errorListAutoRefreshTimer = setInterval(() => {
        const el = document.getElementById('suspicious-case-section');
        if (!el || !document.body.contains(el)) {
            clearErrorListAutoRefresh();
            return;
        }
        refreshErrorLog();
    }, 30000);
}

window.refreshErrorLog = async function () {
    const caseSection = document.getElementById('suspicious-case-section');
    const histSection = document.getElementById('suspicious-history-section');
    const tsEl = document.getElementById('suspicious-updated-at');
    if (!caseSection) return;
    try {
        const r = await fetch('/api/admin/marine/suspicious');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (data.currentCase) {
            caseSection.innerHTML = _renderSuspiciousCaseCard(data.currentCase);
        } else {
            caseSection.innerHTML = `
                <div style="padding:18px;background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:10px;text-align:center;">
                    <div style="font-size:1rem;color:#86efac;font-weight:700;margin-bottom:6px;">
                        <i class="fa-solid fa-circle-check"></i> 현재 의심 사례 없음
                    </div>
                    <div style="font-size:0.8rem;color:#94a3b8;">
                        marine.kma 수집 정상. 사전 예고 없이 3+ zone 이 갑자기 사라지면 자동으로 표시됩니다.
                    </div>
                </div>
            `;
        }
        if (histSection) {
            histSection.innerHTML = _renderSuspiciousHistory(data.history || []);
        }
        if (tsEl) {
            const now = new Date();
            tsEl.textContent = '갱신: ' + now.toLocaleTimeString('ko-KR', { hour12: false });
        }
    } catch (e) {
        caseSection.innerHTML = '<div style="padding:14px;color:#ef4444;font-size:0.85rem;">조회 실패: ' + (e && e.message) + '</div>';
    }
};

function _renderSuspiciousCaseCard(currentCase) {
    const firstSeenStr = currentCase.firstSeenAt
        ? new Date(currentCase.firstSeenAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
        : '-';
    const lastPushStr = currentCase.lastPushAt
        ? new Date(currentCase.lastPushAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
        : '-';
    const elapsedMs = Date.now() - (currentCase.firstSeenAt || Date.now());
    const elapsedMin = Math.floor(elapsedMs / 60000);
    const elapsedStr = elapsedMin >= 60
        ? `${Math.floor(elapsedMin / 60)}시간 ${elapsedMin % 60}분`
        : `${elapsedMin}분`;
    const nextPushIn = Math.max(0, (10 * 60 * 1000) - (Date.now() - (currentCase.lastPushAt || 0)));
    const nextPushMin = Math.ceil(nextPushIn / 60000);

    const zoneRows = (currentCase.zones || []).map(z => {
        return `
            <tr>
                <td style="padding:8px 10px;color:#fcd34d;font-weight:600;">${_escapeHtml(_zoneLabel(z.name))}</td>
                <td style="padding:8px 10px;color:#fef3c7;">${_escapeHtml(z.wrnTpNm || '-')}</td>
                <td style="padding:8px 10px;color:#fef3c7;">${_escapeHtml(z.wrnLvlNm || '-')}</td>
                <td style="padding:8px 10px;color:#d4a276;font-size:0.78rem;">${_escapeHtml(z.tmEf || '-')}</td>
            </tr>
        `;
    }).join('');

    return `
        <div style="padding:16px;background:rgba(239,68,68,0.08);border:2px solid rgba(239,68,68,0.4);border-radius:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                <div style="font-size:1.05rem;color:#fca5a5;font-weight:700;">
                    <i class="fa-solid fa-circle-exclamation"></i> 의심 사례 — 결정 필요
                </div>
                <div style="font-size:0.75rem;color:#94a3b8;">
                    ID: <span style="color:#cbd5e1;font-weight:600;">${_escapeHtml(currentCase.id || '-')}</span>
                </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:14px;font-size:0.78rem;">
                <div style="padding:8px 10px;background:rgba(0,0,0,0.25);border-radius:6px;">
                    <div style="color:#94a3b8;">최초 감지</div>
                    <div style="color:#e2e8f0;font-weight:600;margin-top:2px;">${firstSeenStr}</div>
                </div>
                <div style="padding:8px 10px;background:rgba(0,0,0,0.25);border-radius:6px;">
                    <div style="color:#94a3b8;">경과 시간</div>
                    <div style="color:#e2e8f0;font-weight:600;margin-top:2px;">${elapsedStr} (${currentCase.cycleCount || 0} cycles)</div>
                </div>
                <div style="padding:8px 10px;background:rgba(0,0,0,0.25);border-radius:6px;">
                    <div style="color:#94a3b8;">마지막 push</div>
                    <div style="color:#e2e8f0;font-weight:600;margin-top:2px;">${lastPushStr}</div>
                </div>
                <div style="padding:8px 10px;background:rgba(0,0,0,0.25);border-radius:6px;">
                    <div style="color:#94a3b8;">다음 재push</div>
                    <div style="color:#fbbf24;font-weight:600;margin-top:2px;">${nextPushMin}분 후</div>
                </div>
            </div>
            <div style="margin-bottom:10px;color:#fca5a5;font-size:0.85rem;font-weight:600;">
                갑자기 사라진 zone ${(currentCase.zones || []).length}개
            </div>
            <div style="overflow-x:auto;margin-bottom:14px;">
                <table style="width:100%;border-collapse:collapse;font-size:0.82rem;background:rgba(0,0,0,0.25);">
                    <thead>
                        <tr style="background:rgba(239,68,68,0.15);">
                            <th style="padding:8px 10px;text-align:left;color:#fef3c7;border-bottom:1px solid rgba(255,255,255,0.1);">해역</th>
                            <th style="padding:8px 10px;text-align:left;color:#fef3c7;border-bottom:1px solid rgba(255,255,255,0.1);">특보종류</th>
                            <th style="padding:8px 10px;text-align:left;color:#fef3c7;border-bottom:1px solid rgba(255,255,255,0.1);">레벨</th>
                            <th style="padding:8px 10px;text-align:left;color:#fef3c7;border-bottom:1px solid rgba(255,255,255,0.1);">발효시각(tmEf)</th>
                        </tr>
                    </thead>
                    <tbody>${zoneRows}</tbody>
                </table>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button onclick="decideSuspicious('normal')" style="flex:1;min-width:200px;padding:12px 18px;background:linear-gradient(135deg,#22c55e,#16a34a);border:none;border-radius:8px;color:#fff;cursor:pointer;font-size:0.9rem;font-weight:700;">
                    <i class="fa-solid fa-circle-check"></i> 정상 해제로 처리 (release push 발사)
                </button>
                <button onclick="decideSuspicious('invalid')" style="flex:1;min-width:200px;padding:12px 18px;background:linear-gradient(135deg,#f59e0b,#d97706);border:none;border-radius:8px;color:#fff;cursor:pointer;font-size:0.9rem;font-weight:700;">
                    <i class="fa-solid fa-triangle-exclamation"></i> 수집 오류로 유지 (10분 후 재push)
                </button>
            </div>
        </div>
    `;
}

function _renderSuspiciousHistory(history) {
    if (!Array.isArray(history) || history.length === 0) {
        return `
            <div style="padding:12px;color:#64748b;font-size:0.8rem;text-align:center;background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.05);border-radius:8px;">
                결정 이력 없음 (최근 20건까지 보관)
            </div>
        `;
    }
    const colorByDecision = {
        'normal': { bg: 'rgba(34,197,94,0.08)', border: 'rgba(34,197,94,0.25)', text: '#86efac', label: '정상 해제' },
        'invalid': { bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)', text: '#fbbf24', label: '수집 오류 유지' },
        'auto-reset': { bg: 'rgba(99,102,241,0.08)', border: 'rgba(99,102,241,0.25)', text: '#a5b4fc', label: 'mmis 자동 회복' }
    };
    const rows = history.map(h => {
        const c = colorByDecision[h.decision] || { bg: 'rgba(255,255,255,0.03)', border: 'rgba(255,255,255,0.08)', text: '#cbd5e1', label: h.decision };
        const decidedStr = h.decidedAt ? new Date(h.decidedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
        const zonesStr = Array.isArray(h.zones) ? h.zones.join(', ') : '-';
        return `
            <div style="padding:10px 12px;background:${c.bg};border:1px solid ${c.border};border-radius:8px;margin-bottom:6px;">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:4px;">
                    <span style="color:${c.text};font-weight:700;font-size:0.85rem;">${c.label}</span>
                    <span style="color:#94a3b8;font-size:0.72rem;">ID: ${_escapeHtml(h.id || '-')}</span>
                </div>
                <div style="color:#cbd5e1;font-size:0.78rem;margin-bottom:2px;">
                    <i class="fa-solid fa-clock"></i> ${decidedStr} ・ ${_escapeHtml(h.decidedBy || '-')} ・ ${h.elapsedMin || 0}분 (${h.cycleCount || 0} cycles)
                </div>
                <div style="color:#94a3b8;font-size:0.74rem;">
                    <i class="fa-solid fa-location-dot"></i> ${_escapeHtml(zonesStr)}
                </div>
            </div>
        `;
    }).join('');
    return `
        <div style="margin-bottom:8px;color:#94a3b8;font-size:0.85rem;font-weight:600;">
            <i class="fa-solid fa-clock-rotate-left"></i> 결정 이력 (최근 ${history.length}건)
        </div>
        ${rows}
    `;
}

function _escapeHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

window.decideSuspicious = async function (decision) {
    const msg = decision === 'normal'
        ? '의심 zone 을 정상 해제로 처리하시겠습니까?\n→ release push 가 즉시 발사됩니다.'
        : '수집 오류로 유지하시겠습니까?\n→ currentCase 가 유지되고 10분 뒤 재push 됩니다.';
    if (!confirm(msg)) return;
    try {
        const r = await fetch('/api/admin/marine/suspicious/decide', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ decision })
        });
        const result = await r.json();
        if (!r.ok || result.error) {
            alert('결정 실패: ' + (result.error || ('HTTP ' + r.status)));
            return;
        }
        // 성공 시 즉시 갱신
        refreshErrorLog();
    } catch (e) {
        alert('결정 요청 실패: ' + (e && e.message));
    }
};

// (A-2-legacy) 특보 수집 테스트 인라인 렌더링 (deprecated — 이름 변경 + 사양 축소로 미사용)
function renderCollectTestSubTab(container) {
    container.innerHTML = `
        <div class="admin-section-title" style="display:flex; justify-content:space-between; align-items:center;">
            <div><i class="fa-solid fa-flask" style="color:#8b5cf6;"></i> 특보 수집 테스트</div>
            <label id="atm-testmode-toggle-wrap" style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:4px 10px;background:rgba(0,0,0,0.25);border:1px solid rgba(255,255,255,0.1);border-radius:20px;user-select:none;" title="ON: 사용자 영향 없이 관리자 앱으로만 테스트">
                <span style="color:#94a3b8;font-size:0.7rem;font-weight:600;">테스트</span>
                <div style="position:relative;width:32px;height:18px;">
                    <input type="checkbox" id="atm-testmode-cb" style="opacity:0;width:0;height:0;position:absolute;" />
                    <div id="atm-testmode-track" style="position:absolute;inset:0;background:#475569;border-radius:9px;transition:background 0.2s;"></div>
                    <div id="atm-testmode-thumb" style="position:absolute;top:2px;left:2px;width:14px;height:14px;background:#fff;border-radius:50%;transition:left 0.2s;box-shadow:0 1px 3px rgba(0,0,0,0.3);"></div>
                </div>
                <span id="atm-testmode-label" style="color:#94a3b8;font-size:0.68rem;font-weight:700;min-width:22px;">OFF</span>
            </label>
        </div>
        <div style="display:flex;gap:0;border:1px solid rgba(255,255,255,0.1);border-radius:10px;overflow:hidden;margin-bottom:16px;">
            <button id="atm-tab-status" onclick="switchAlertTestTab('status')" class="atm-tab" style="flex:1;padding:12px;background:rgba(99,102,241,0.2);color:#a5b4fc;border:none;cursor:pointer;font-weight:600;font-size:0.9rem;border-bottom:2px solid #6366f1;">
                <i class="fa-solid fa-database"></i> 수집 현황
            </button>
            <button id="atm-tab-collect" onclick="switchAlertTestTab('collect')" class="atm-tab" style="flex:1;padding:12px;background:transparent;color:#94a3b8;border:none;cursor:pointer;font-weight:600;font-size:0.9rem;border-bottom:2px solid transparent;">
                <i class="fa-solid fa-download"></i> 통보문 수집
            </button>
        </div>
        <div id="atm-content"></div>
    `;

    // 테스트 모드 토글 이벤트 바인딩
    const testToggleWrap = document.getElementById('atm-testmode-toggle-wrap');
    if (testToggleWrap) {
        const cb = document.getElementById('atm-testmode-cb');
        cb.checked = window._atmTestMode;
        if (window._atmTestMode) {
            document.getElementById('atm-testmode-track').style.background = '#8b5cf6';
            document.getElementById('atm-testmode-thumb').style.left = '16px';
            document.getElementById('atm-testmode-label').textContent = 'ON';
            document.getElementById('atm-testmode-label').style.color = '#c4b5fd';
            testToggleWrap.style.borderColor = 'rgba(139,92,246,0.4)';
            testToggleWrap.style.background = 'rgba(139,92,246,0.12)';
        }

        testToggleWrap.addEventListener('click', function () {
            const cb = document.getElementById('atm-testmode-cb');
            const track = document.getElementById('atm-testmode-track');
            const thumb = document.getElementById('atm-testmode-thumb');
            const label = document.getElementById('atm-testmode-label');
            cb.checked = !cb.checked;
            window._atmTestMode = cb.checked;
            if (cb.checked) {
                track.style.background = '#8b5cf6';
                thumb.style.left = '16px';
                label.textContent = 'ON';
                label.style.color = '#c4b5fd';
                testToggleWrap.style.borderColor = 'rgba(139,92,246,0.4)';
                testToggleWrap.style.background = 'rgba(139,92,246,0.12)';
            } else {
                track.style.background = '#475569';
                thumb.style.left = '2px';
                label.textContent = 'OFF';
                label.style.color = '#94a3b8';
                testToggleWrap.style.borderColor = 'rgba(255,255,255,0.1)';
                testToggleWrap.style.background = 'rgba(0,0,0,0.25)';
                fetch('/api/admin/test-cleanup', { method: 'POST' }).catch(() => {});
            }
            switchAlertTestTab('status');
        });
    }

    switchAlertTestTab('status');
}

// ============================================================================
// (G) 점검 모드 관리 탭 렌더링 (하위 탭: 점검 모드 / 운영 병행 모드 / 서버로그 / 데이터 수집현황)
//   데이터 수집현황(2026-10-15) — 수집 목록·현재 원천 상태·오류·복구 이력. 본체는 admin_data_status.js.
// ============================================================================
async function renderUnifiedMaintenanceContent(container) {
    container.innerHTML = `
        <div class="admin-section-title">
            <i class="fa-solid fa-wrench" style="color:#f59e0b;"></i> 점검 관리
        </div>
        <!-- 하위 탭 -->
        <div style="display:flex;gap:0;margin-bottom:20px;border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,0.1);">
            <button id="maint-subtab-full" onclick="switchMaintenanceSubTab('full')" style="flex:1;padding:12px;background:rgba(255,255,255,0.1);color:#fff;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;">
                <i class="fa-solid fa-ban"></i> 점검 모드
            </button>
            <button id="maint-subtab-work" onclick="switchMaintenanceSubTab('work')" style="flex:1;padding:12px;background:rgba(255,255,255,0.03);color:#94a3b8;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;">
                <i class="fa-solid fa-helmet-safety"></i> 운영 병행 모드
            </button>
            <button id="maint-subtab-log" onclick="switchMaintenanceSubTab('log')" style="flex:1;padding:12px;background:rgba(255,255,255,0.03);color:#94a3b8;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;">
                <i class="fa-solid fa-file-lines"></i> 서버로그
            </button>
            <button id="maint-subtab-data" onclick="switchMaintenanceSubTab('data')" style="flex:1;padding:12px;background:rgba(255,255,255,0.03);color:#94a3b8;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;">
                <i class="fa-solid fa-database"></i> 데이터 수집현황
            </button>
        </div>
        <div id="maint-subtab-body"></div>
    `;
    // 기본: 점검 모드 탭
    switchMaintenanceSubTab('full');
}

window.switchMaintenanceSubTab = function (tab) {
    const fullBtn = document.getElementById('maint-subtab-full');
    const workBtn = document.getElementById('maint-subtab-work');
    const logBtn = document.getElementById('maint-subtab-log');
    const dataBtn = document.getElementById('maint-subtab-data');
    const body = document.getElementById('maint-subtab-body');
    if (!body) return;

    const activeStyle = 'flex:1;padding:12px;background:rgba(255,255,255,0.1);color:#fff;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;';
    const inactiveStyle = 'flex:1;padding:12px;background:rgba(255,255,255,0.03);color:#94a3b8;border:none;cursor:pointer;font-weight:700;font-size:0.85rem;';

    if (fullBtn) fullBtn.style.cssText = inactiveStyle;
    if (workBtn) workBtn.style.cssText = inactiveStyle;
    if (logBtn) logBtn.style.cssText = inactiveStyle;
    if (dataBtn) dataBtn.style.cssText = inactiveStyle;

    if (tab === 'full') {
        if (fullBtn) fullBtn.style.cssText = activeStyle;
        renderMaintenanceFullTab(body);
    } else if (tab === 'log') {
        if (logBtn) logBtn.style.cssText = activeStyle;
        renderServerLogTab(body);
    } else if (tab === 'data') {
        if (dataBtn) dataBtn.style.cssText = activeStyle;
        if (typeof window.renderDataCollectionTab === 'function') window.renderDataCollectionTab(body);
        else body.innerHTML = '<div style="padding:20px;color:#fca5a5;">데이터 수집현황 모듈(js/admin/admin_data_status.js)이 로드되지 않았습니다.</div>';
    } else {
        if (workBtn) workBtn.style.cssText = activeStyle;
        renderMaintenanceWorkTab(body);
    }
};

// ============================================================================
// 서버로그 하위탭 — fly.io 로그 대체. 기간(분 단위)·레벨·검색 필터 조회 + 복사.
//   서버 GET /api/admin/server-log (2일 보관, X-Admin-Token 자동 첨부).
// ============================================================================
function _slPad(n) { return String(n).padStart(2, '0'); }
// KST 기준 datetime-local 값('YYYY-MM-DDTHH:mm') 생성 (offsetMin 분 전).
function _slKstLocal(offsetMin) {
    const k = new Date(Date.now() + 9 * 60 * 60 * 1000 - (offsetMin || 0) * 60 * 1000);
    return k.getUTCFullYear() + '-' + _slPad(k.getUTCMonth() + 1) + '-' + _slPad(k.getUTCDate())
        + 'T' + _slPad(k.getUTCHours()) + ':' + _slPad(k.getUTCMinutes());
}
// datetime-local('YYYY-MM-DDTHH:mm') → 서버 쿼리 포맷('YYYY-MM-DD HH:mm')
function _slToQuery(v) { return v ? v.replace('T', ' ') : ''; }

function renderServerLogTab(container) {
    container.innerHTML = `
        <div style="color:#94a3b8;font-size:0.8rem;margin-bottom:10px;line-height:1.5;">
            <i class="fa-solid fa-circle-info"></i> 서버 로그를 기간(분 단위)으로 조회합니다. 최근 <b>2일</b>치 보관.
            <code style="color:#22d3ee;">[Push/send]</code> 로 푸시 발송 결과(messageId/실패코드)를 확인할 수 있습니다.
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:10px;">
            <div>
                <label style="display:block;color:#64748b;font-size:0.72rem;margin-bottom:3px;">시작 (KST)</label>
                <input type="datetime-local" id="sl-from" value="${_slKstLocal(30)}" style="padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.15);background:#0f1b33;color:#fff;font-size:0.8rem;">
            </div>
            <div>
                <label style="display:block;color:#64748b;font-size:0.72rem;margin-bottom:3px;">끝 (KST)</label>
                <input type="datetime-local" id="sl-to" value="${_slKstLocal(0)}" style="padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.15);background:#0f1b33;color:#fff;font-size:0.8rem;">
            </div>
            <div>
                <label style="display:block;color:#64748b;font-size:0.72rem;margin-bottom:3px;">레벨</label>
                <select id="sl-level" style="padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.15);background:#0f1b33;color:#fff;font-size:0.8rem;">
                    <option value="ALL">전체</option>
                    <option value="ERROR">ERROR</option>
                    <option value="WARN">WARN</option>
                    <option value="INFO">INFO</option>
                </select>
            </div>
            <div style="flex:1;min-width:120px;">
                <label style="display:block;color:#64748b;font-size:0.72rem;margin-bottom:3px;">검색어</label>
                <input type="text" id="sl-q" placeholder="예: Push/send, 풍랑, FAIL" style="width:100%;padding:7px;border-radius:7px;border:1px solid rgba(255,255,255,0.15);background:#0f1b33;color:#fff;font-size:0.8rem;box-sizing:border-box;">
            </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
            <button onclick="loadServerLog()" style="padding:8px 14px;background:#3b82f6;color:#fff;border:none;border-radius:7px;font-size:0.8rem;font-weight:700;cursor:pointer;"><i class="fa-solid fa-magnifying-glass"></i> 조회</button>
            <button onclick="serverLogQuick('push')" style="padding:8px 12px;background:rgba(34,211,238,0.15);color:#22d3ee;border:1px solid rgba(34,211,238,0.3);border-radius:7px;font-size:0.78rem;font-weight:700;cursor:pointer;">푸시만</button>
            <button onclick="serverLogQuick('error')" style="padding:8px 12px;background:rgba(248,113,113,0.12);color:#f87171;border:1px solid rgba(248,113,113,0.3);border-radius:7px;font-size:0.78rem;font-weight:700;cursor:pointer;">에러만</button>
            <button onclick="copyServerLog()" style="padding:8px 12px;background:#22d3ee;color:#04263b;border:none;border-radius:7px;font-size:0.78rem;font-weight:700;cursor:pointer;"><i class="fa-solid fa-copy"></i> 복사</button>
        </div>
        <div id="sl-status" style="color:#64748b;font-size:0.75rem;margin-bottom:6px;">조회 버튼을 누르세요.</div>
        <pre id="sl-output" style="margin:0;padding:12px;background:#0a1322;border:1px solid rgba(255,255,255,0.08);border-radius:8px;color:#cbd5e1;font-size:0.72rem;line-height:1.45;max-height:55vh;overflow:auto;white-space:pre-wrap;word-break:break-all;"></pre>
    `;
    loadServerLog();
}

window.serverLogQuick = function (kind) {
    const q = document.getElementById('sl-q');
    const lv = document.getElementById('sl-level');
    if (kind === 'push') { if (q) q.value = 'Push/'; if (lv) lv.value = 'ALL'; }
    else if (kind === 'error') { if (q) q.value = ''; if (lv) lv.value = 'ERROR'; }
    loadServerLog();
};

window.loadServerLog = async function () {
    const status = document.getElementById('sl-status');
    const out = document.getElementById('sl-output');
    if (!out) return;
    const from = _slToQuery((document.getElementById('sl-from') || {}).value);
    const to = _slToQuery((document.getElementById('sl-to') || {}).value);
    const level = (document.getElementById('sl-level') || {}).value || 'ALL';
    const q = (document.getElementById('sl-q') || {}).value || '';
    if (status) status.textContent = '조회 중…';
    try {
        const params = new URLSearchParams();
        if (from) params.set('from', from);
        if (to) params.set('to', to);
        if (level && level !== 'ALL') params.set('level', level);
        if (q) params.set('q', q);
        params.set('limit', '5000');
        const res = await fetch('/api/admin/server-log?' + params.toString());
        if (!res.ok) { if (status) status.textContent = '조회 실패 (HTTP ' + res.status + ')'; return; }
        const data = await res.json();
        const lines = (data && data.lines) || [];
        out.textContent = lines.length ? lines.join('\n') : '(해당 기간/조건의 로그 없음)';
        if (status) status.textContent = '총 ' + (data.total || 0) + '건 중 ' + (data.returned || 0) + '건 표시'
            + (data.total > data.returned ? ' (상한 초과 — 기간을 좁히세요)' : '');
        out.scrollTop = out.scrollHeight; // 최신(아래)로 스크롤
    } catch (e) {
        if (status) status.textContent = '오류: ' + (e && e.message);
    }
};

window.copyServerLog = function () {
    const out = document.getElementById('sl-output');
    const status = document.getElementById('sl-status');
    if (!out) return;
    const text = out.textContent || '';
    const done = function () { if (status) status.textContent = '복사됨 (' + text.split('\n').length + '줄)'; };
    const fail = function () { if (status) status.textContent = '복사 실패 — 길게 눌러 직접 선택하세요.'; };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fail);
    } else {
        try {
            const ta = document.createElement('textarea');
            ta.value = text; ta.style.position = 'fixed'; ta.style.top = '-9999px';
            document.body.appendChild(ta); ta.focus(); ta.select();
            const ok = document.execCommand('copy'); document.body.removeChild(ta);
            ok ? done() : fail();
        } catch (e) { fail(); }
    }
};

// 노드의 하위(자손) 중 차단된 항목이 하나라도 있는지 검사 (재귀)
// [용도] 저장된 차단 항목이 하위에 있으면 해당 부모 노드를 펼친 상태로 렌더
function hasBlockedDescendant(node, blocked) {
    if (!node.children || node.children.length === 0) return false;
    return node.children.some(c => blocked.includes(c.id) || hasBlockedDescendant(c, blocked));
}

// 계층형 차단 트리를 HTML 로 변환 (재귀)
// [구조] 각 노드 = [펼침화살표(자식 있을 때)] + [체크박스] + [라벨], 자식은 접힌 컨테이너
// [동작] 상위 체크 → 하위 자동 체크(onFeatureCbChange), 짝꿍(linked)도 자동 체크
// [펼침] 하위에 차단 항목이 있으면 해당 노드는 펼친 상태(▼)로 렌더
// [indeterminate] 하위 일부만 차단된 부모는 부분선택(indeterminate) 표시
function buildFeatureTreeHtml(nodes, depth, blocked) {
    const cbStyle = 'width:15px;height:15px;accent-color:#f59e0b;cursor:pointer;flex-shrink:0;';
    return nodes.map(n => {
        const hasChildren = n.children && n.children.length > 0;
        const childIds = hasChildren ? n.children.map(c => c.id).join(',') : '';
        const isChecked = blocked.includes(n.id);
        // 하위에 차단된 자손이 있으면 펼침, 부모가 미체크인데 자손만 차단되면 indeterminate
        const blockedDesc = hasChildren && hasBlockedDescendant(n, blocked);
        const expanded = blockedDesc;
        const isIndeterminate = hasChildren && !isChecked && blockedDesc;
        const arrow = hasChildren
            ? `<span id="maint-arrow-${n.id}" onclick="toggleFeatureNode('${n.id}')" style="cursor:pointer;width:14px;text-align:center;color:#94a3b8;font-size:0.7rem;flex-shrink:0;">${expanded ? '▼' : '▶'}</span>`
            : `<span style="width:14px;flex-shrink:0;"></span>`;
        const indent = depth * 14;
        const labelColor = depth === 0 ? '#fff' : (depth === 1 ? '#e2e8f0' : '#cbd5e1');
        const weight = depth === 0 ? '700' : (depth === 1 ? '600' : '400');
        return `
            <div class="maint-node" style="margin-left:${indent}px;">
                <div style="display:flex;align-items:center;gap:8px;padding:5px 0;">
                    ${arrow}
                    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1;color:${labelColor};font-size:0.85rem;font-weight:${weight};">
                        <input type="checkbox" class="maint-feature-cb" value="${n.id}" data-children="${childIds}"${isIndeterminate ? ' data-indeterminate="1"' : ''} ${isChecked ? 'checked' : ''} onchange="onFeatureCbChange(this)" style="${cbStyle}"> ${n.label}
                    </label>
                </div>
                ${hasChildren ? `<div class="maint-children" id="maint-children-${n.id}" style="display:${expanded ? 'block' : 'none'};">${buildFeatureTreeHtml(n.children, depth + 1, blocked)}</div>` : ''}
            </div>`;
    }).join('');
}

// --- 점검 모드 (전체 차단) 하위 탭 ---
async function renderMaintenanceFullTab(container) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';

    let config = { active: false, title: '', content: '', startedAt: null, blockedFeatures: [], blockPush: true };
    try {
        const res = await fetch('/api/admin/maintenance');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        config = await res.json();
    } catch (e) {
        // ★지금 상태를 못 읽었으면 「꺼짐」으로 그리지 않는다(2026-12-07 관리자 화면 검토) — 실제로 켜져 있어도
        //   꺼진 것처럼 보이고, 그 상태로 누르면 엉뚱한 쪽으로 바뀐다. 단추를 그리지 않고 다시 읽게 한다.
        console.warn('[관리자] 점검 모드 상태 조회 실패:', e && e.message);
        container.innerHTML = `<div style="text-align:center;padding:40px 16px;color:#f87171;">
                <i class="fa-solid fa-triangle-exclamation" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
                <div style="font-weight:700;">점검 모드 상태를 읽지 못했습니다.</div>
                <div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;">지금 켜져 있는지 꺼져 있는지 알 수 없어 단추를 감췄습니다 (${String((e && e.message) || '').replace(/[<>&]/g, '')})</div>
                <button onclick="renderMaintenanceFullTab(document.getElementById('maint-subtab-body'))" style="margin-top:14px;padding:10px 18px;background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.5);border-radius:8px;color:#f87171;font-weight:600;cursor:pointer;">
                    <i class="fa-solid fa-rotate-right"></i> 다시 읽기</button>
            </div>`;
        return;
    }

    const statusColor = config.active ? '#ef4444' : '#22c55e';
    const statusText = config.active ? '점검 중' : '정상 운영';
    const statusIcon = config.active ? 'fa-wrench' : 'fa-check-circle';
    const btnLabel = config.active ? '점검 해제' : '점검 시작';
    const btnColor = config.active ? 'linear-gradient(135deg,#22c55e,#16a34a)' : 'linear-gradient(135deg,#ef4444,#dc2626)';
    const btnIcon = config.active ? 'fa-play' : 'fa-stop';

    const blocked = config.blockedFeatures || [];
    const isBlockPush = config.blockPush !== false;
    // ── 선택적 차단 대상: 계층형 트리 (index2 기준) ──
    // [구조] id: 차단 식별자(클라이언트 차단 로직과 동일), label: 표시명,
    //        children: 하위 항목, linked: 함께 차단되는 짝꿍 id (양방향)
    // [연계] index2.html 차단 적용 로직 + saveBlockedFeatures()
    const featureTree = [
        { id: 'main-weather', label: '특보정보', children: [
            { id: 'weather-alert-tab', label: '특보 및 전망', children: [
                { id: 'report-btn', label: '관리자와 대화 버튼' },
                { id: 'marine-forecast', label: '기상청 해상 기상 전망' },
                { id: 'station-briefing', label: '연안 안전 브리핑' },
                { id: 'weather-alert', label: '해역별 특보현황', linked: ['ov-warn-zone'] },
                { id: 'weather-buoy', label: '해역별 기상현황', linked: ['ov-buoy'], children: [
                    { id: 'status-forecast', label: '기상예보 버튼' },
                    { id: 'status-zone', label: '해구기상 버튼' },
                    { id: 'status-windy', label: '윈디 버튼' },
                    { id: 'status-overview', label: '종합정보 버튼' },
                ]},
            ]},
            { id: 'marine-chart-tab', label: '해상일기도', children: [
                { id: 'mc-wave', label: '수치파랑' },
                { id: 'mc-surge', label: '폭풍해일' },
                { id: 'mc-current', label: '해양순환' },
                { id: 'mc-sst', label: '해수면온도' },
            ]},
        ]},
        // [2026-11-23] 새 메뉴 화면(오른쪽 사이드바)이 기본이 되면서 그 폴더 순서대로 다시 짰다.
        //   사용자 「통계나 점검의 기준이 예전에 머물러 있는 것 같아서 … 현재 상황에 맞게 수정」.
        //   · 사이드바에서 한 줄인 것은 여기서도 한 항목이다 — 특보구역·현황(특보구역+활성특보 색칠) · 천기(천기+시정) ·
        //     관제구역·항로(관제구역+항로·해역). 한 항목이 원래 버튼 두 개를 함께 막는다(index2.html applyFeatureBlocks).
        //   · 없어진 것: 진북 정렬(버튼 삭제) · 「해양안전생활」 탭(아래 탭에서 빠짐 — 두 폴더로 나뉨).
        //   · 새로 넣은 것: [전체 메뉴] 버튼 · 위험예측 · 너울.
        //   · 막힌 줄은 사이드바에서 회색 + 「점검 중」으로 보인다(js/ocean-map/menu/ocean_menu.js _blocked).
        { id: 'main-ocean', label: '해양종합정보', children: [
            { id: 'om-common', label: '지도 공통', children: [
                { id: 'om-menu', label: '[전체 메뉴] 버튼 (사이드바 열기)' },
                { id: 'basemap-rltm', label: '배경지도 · 기본맵' },
                { id: 'basemap-enc', label: '배경지도 · 전자해도' },
                { id: 'basemap-coast', label: '배경지도 · 해안도' },
                { id: 'basemap-osm', label: '배경지도 · 세계지도' },
                { id: 'basemap-vworld', label: '배경지도 · 위성지도' },
                { id: 'ov-gps', label: '내 위치' },
                { id: 'ov-info', label: '안내 ⓘ' },
                { id: 'ocean-search', label: '위치 검색창' },
                { id: 'ocean-bottomsheet', label: '해점 바텀시트 (지도를 눌렀을 때 뜨는 정보 창)' },
                { id: 'ov-fav', label: '해점 즐겨찾기 ☆ (바텀시트 안)' },
            ]},
            { id: 'om-weather', label: '해양기상정보 (사이드바 스위치)', children: [
                { id: 'ov-warn-zone', label: '특보구역·현황', linked: ['weather-alert'] },
                { id: 'ov-wave', label: '파고·파향' },
                { id: 'ov-wind', label: '풍향·풍속' },
                { id: 'ov-current', label: '유향·유속' },
                { id: 'ov-buoy', label: '기상부이', linked: ['weather-buoy'] },
                { id: 'ov-marine-zone', label: '해구기상 (해구 전망표 포함)' },
                { id: 'ov-tide-points', label: '조석 (바다타임 지점 · 월별 물때)' },
                { id: 'ov-other-wx', label: '천기 (기온·강수·적설·하늘상태·시정예측)' },
                { id: 'ov-typhoon', label: '태풍' },
            ]},
            { id: 'ocean-safety', label: '해양안전정보 (사이드바 [보기] — 묶음 전체)', children: [
                { id: 'sf-navwarn', label: '항행경보 현황' },
                { id: 'sf-risk', label: '위험예측' },
                { id: 'sf-accident', label: '사고발생 이력·분석 (사고이력 선박·인명 · 사고분석)' },
                { id: 'sf-terrain', label: '위험지형 (노출암·간출암)' },
                { id: 'ov-mudflat', label: '갯벌 수위 예측' },
                { id: 'sf-banzone', label: '출입통제·낚시금지' },
                { id: 'sf-vts', label: '관제구역·항로' },
                { id: 'ov-cctv', label: 'CCTV' },
            ]},
            { id: 'life-activities', label: '해양생활지수 (사이드바 [보기] — 묶음 전체)', children: [
                { id: 'fishing', label: '바다낚시' },
                { id: 'surfing', label: '서핑' },
                { id: 'scuba', label: '스킨스쿠버' },
                { id: 'mudflat', label: '갯벌체험' },
                { id: 'sea-parting', label: '바다갈라짐' },
                { id: 'swell', label: '너울' },
                { id: 'swimming', label: '해수욕' },
                { id: 'ls-basemap', label: '지수 화면 · 배경지도 고르기' },
                { id: 'ls-gps', label: '지수 화면 · 내 위치' },
                { id: 'ls-gubun', label: '바다낚시 · 갯바위/선상 전환' },
                { id: 'ls-info', label: '지수 화면 · 안내 ⓘ' },
            ]},
        ]},
        { id: 'main-etc', label: '탭 밖 기능', children: [
            { id: 'nariya-chat', label: 'AI 법령 챗봇 (우측 하단 버튼)' },
            { id: 'settings-btn', label: '앱 설정 (헤더 톱니바퀴)', children: [
                { id: 'settings-interest', label: '관심 해역 설정' },
                { id: 'settings-notify', label: '알림 설정' },
                { id: 'location-alert', label: '위치기반 특보 알림 동의' },
            ]},
            { id: 'survey-popup', label: '설문조사 자동 팝업' },
        ]},
        { id: 'main-promo', label: '뉴스·공지·어황' },
    ];

    // 트리 평탄화: id→label 조회 + 짝꿍(linked) 양방향 맵 구성
    // 지금 목록에는 없지만 서버에 저장돼 있을 수 있는 옛 항목 — 「차단된 서비스」에 영문 id 가 그대로 보이지 않게 이름을 준다.
    //   (2026-11-23 목록을 새 메뉴 구조로 다시 짜면서 빠졌다. 사용자 화면에서는 여전히 통한다 — index2.html buttonMap·tabMap, ocean_menu.js BLOCK_IDS.
    //    목록에 체크 상자가 없으므로 [차단 기능 저장]을 누르면 지워진다 — 새 목록의 항목으로 다시 고른다.)
    const featureFlat = {
        'main-life': '(옛 항목) 해양안전생활 탭 전체 — 지금은 「해양안전정보」+「해양생활지수」',
        'ov-warn-active': '(옛 항목) 활성특보 색칠 — 지금은 「특보구역·현황」',
        'ov-vsby': '(옛 항목) 시정 — 지금은 「천기」',
        'sf-seaway': '(옛 항목) 항로·해역 — 지금은 「관제구역·항로」',
        'ov-northup': '(옛 항목) 진북 정렬 — 버튼이 없어졌다',
    };
    const featureLinks = {};
    const featureParent = {};
    (function walk(nodes, parentId) {
        nodes.forEach(n => {
            featureFlat[n.id] = n.label;
            if (parentId) featureParent[n.id] = parentId;
            if (n.linked) {
                featureLinks[n.id] = (featureLinks[n.id] || []).concat(n.linked);
                n.linked.forEach(l => { featureLinks[l] = (featureLinks[l] || []).concat(n.id); });
            }
            if (n.children) walk(n.children, n.id);
        });
    })(featureTree, null);
    window._maintFeatureLinks = featureLinks;
    window._maintFeatureParent = featureParent;

    // 점검 중일 때 차단된 서비스 목록 HTML 생성
    let blockedListHtml = '';
    if (config.active && blocked.length > 0) {
        const blockedLabels = blocked.map(id => featureFlat[id] || id);
        blockedListHtml = `
            <div style="margin-top:10px;padding:10px 12px;background:rgba(239,68,68,0.1);border-radius:8px;border:1px solid rgba(239,68,68,0.2);">
                <div style="color:#fca5a5;font-size:0.75rem;font-weight:600;margin-bottom:6px;"><i class="fa-solid fa-list-check"></i> 차단된 서비스</div>
                ${blockedLabels.map(label => `<div style="color:#e2e8f0;font-size:0.8rem;padding:3px 0;"><i class="fa-solid fa-xmark" style="color:#ef4444;margin-right:6px;font-size:0.7rem;"></i>${label}</div>`).join('')}
            </div>
        `;
    }

    container.innerHTML = `
        <!-- 현재 상태 표시 -->
        <div style="margin-bottom:20px;padding:16px;background:rgba(0,0,0,0.2);border-radius:12px;border:1px solid ${statusColor}33;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
                <i class="fa-solid ${statusIcon}" style="color:${statusColor};font-size:1.3rem;"></i>
                <span style="color:${statusColor};font-weight:700;font-size:1.1rem;">${statusText}</span>
            </div>
            ${config.active && config.startedAt ? `<div style="color:#94a3b8;font-size:0.8rem;">시작 시각: ${config.startedAt}</div>` : ''}
            ${config.active && isBlockPush ? `<div style="color:#fca5a5;font-size:0.8rem;margin-top:4px;"><i class="fa-solid fa-bell-slash"></i> 푸시 알림 발송이 차단되어 있습니다.</div>` : ''}
            ${config.active && !isBlockPush ? `<div style="color:#86efac;font-size:0.8rem;margin-top:4px;"><i class="fa-solid fa-bell"></i> 푸시 알림은 정상 발송됩니다.</div>` : ''}
            ${blockedListHtml}
        </div>

        <!-- 차단 방식 선택 -->
        <div style="margin-bottom:16px;">
            <label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:8px;font-weight:600;">차단 방식</label>
            <div style="display:flex;gap:10px;margin-bottom:12px;">
                <label style="display:flex;align-items:center;gap:6px;color:#e2e8f0;font-size:0.85rem;cursor:pointer;">
                    <input type="radio" name="maint-block-type" value="full" ${blocked.length === 0 ? 'checked' : ''} onchange="toggleBlockType()" style="accent-color:#ef4444;cursor:pointer;"> 전체 차단
                </label>
                <label style="display:flex;align-items:center;gap:6px;color:#e2e8f0;font-size:0.85rem;cursor:pointer;">
                    <input type="radio" name="maint-block-type" value="selective" ${blocked.length > 0 ? 'checked' : ''} onchange="toggleBlockType()" style="accent-color:#f59e0b;cursor:pointer;"> 선택적 차단
                </label>
            </div>
            <!-- 선택적 차단 체크박스 (계층형 아코디언) -->
            <div id="maint-feature-list" style="display:${blocked.length > 0 && !config.active ? 'block' : 'none'};padding:14px;background:rgba(0,0,0,0.15);border-radius:10px;border:1px solid rgba(255,255,255,0.08);">
                <div style="color:#94a3b8;font-size:0.75rem;margin-bottom:10px;line-height:1.5;">차단할 기능을 선택하세요. 상위 항목을 체크하면 하위가 함께 차단됩니다.</div>
                ${buildFeatureTreeHtml(featureTree, 0, blocked)}
                <button onclick="saveBlockedFeatures()" style="margin-top:12px;width:100%;padding:10px;background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:0.85rem;">
                    <i class="fa-solid fa-save"></i> 차단 기능 저장
                </button>
            </div>
        </div>

        <!-- 푸시 알림 차단 옵션 -->
        <div style="margin-bottom:16px;">
            <label style="display:flex;align-items:center;gap:8px;color:#e2e8f0;font-size:0.85rem;cursor:pointer;padding:12px;background:rgba(0,0,0,0.15);border-radius:10px;border:1px solid rgba(255,255,255,0.08);">
                <input type="checkbox" id="maint-block-push" ${isBlockPush ? 'checked' : ''} style="width:16px;height:16px;accent-color:#ef4444;cursor:pointer;">
                <div>
                    <div style="font-weight:600;"><i class="fa-solid fa-bell-slash" style="color:#f59e0b;margin-right:4px;"></i> 푸시 알림 차단</div>
                    <div style="color:#94a3b8;font-size:0.75rem;margin-top:2px;">체크 시 점검 중 모든 푸시 알림 발송이 중지됩니다.</div>
                </div>
            </label>
        </div>

        <!-- 점검 제목 -->
        <div style="margin-bottom:14px;">
            <label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;font-weight:600;">점검 제목</label>
            <input type="text" id="maint-title" value="${(config.title || '').replace(/"/g, '&quot;')}" placeholder="예: 서버 점검 안내"
                   style="width:100%;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.95rem;box-sizing:border-box;">
        </div>

        <!-- 점검 내용 -->
        <div style="margin-bottom:20px;">
            <label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;font-weight:600;">점검 내용</label>
            <textarea id="maint-content" rows="5" placeholder="사용자에게 표시할 점검 안내 내용을 입력하세요."
                      style="width:100%;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.95rem;box-sizing:border-box;resize:vertical;line-height:1.5;">${config.content || ''}</textarea>
        </div>

        <!-- 내용 저장 버튼 -->
        <div style="margin-bottom:16px;">
            <button onclick="saveMaintenanceContent()" style="width:100%;padding:12px;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:0.9rem;">
                <i class="fa-solid fa-save"></i> 점검 내용 저장
            </button>
        </div>

        <!-- 구분선 -->
        <div style="height:1px;background:rgba(255,255,255,0.1);margin:20px 0;"></div>

        <!-- 점검 시작/해제 버튼 -->
        <div style="margin-bottom:16px;">
            <button id="maint-toggle-btn" onclick="toggleMaintenanceMode()" style="width:100%;padding:14px;background:${btnColor};color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:1rem;box-shadow:0 4px 12px rgba(0,0,0,0.3);">
                <i class="fa-solid ${btnIcon}"></i> ${btnLabel}
            </button>
        </div>

        <!-- 안내 -->
        <div style="padding:14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:10px;">
            <div style="color:#fbbf24;font-size:0.85rem;font-weight:600;margin-bottom:6px;"><i class="fa-solid fa-circle-info"></i> 안내</div>
            <ul style="color:#94a3b8;font-size:0.8rem;margin:0;padding-left:16px;line-height:1.8;">
                <li><b>전체 차단</b>: 점검 시작 시 모든 사용자에게 점검 페이지가 표시됩니다.</li>
                <li><b>선택적 차단</b>: 선택한 기능만 차단되고, 나머지 기능은 정상 이용 가능합니다.</li>
                <li><b>푸시 알림 차단</b>: 체크 해제 시 점검 중에도 푸시 알림이 정상 발송됩니다.</li>
                <li>관리자는 점검 페이지에서 로고를 10회 클릭하여 우회 접속할 수 있습니다.</li>
                <li>점검 해제 시 사용자가 정상적으로 앱에 접근할 수 있습니다.</li>
            </ul>
        </div>
    `;

    // indeterminate(부분선택) 상태는 속성으로 지정 불가 → 렌더 후 JS로 적용
    container.querySelectorAll('.maint-feature-cb[data-indeterminate="1"]').forEach(cb => {
        cb.indeterminate = true;
    });
}

window.toggleBlockType = function () {
    const featureList = document.getElementById('maint-feature-list');
    const blockType = document.querySelector('input[name="maint-block-type"]:checked').value;
    featureList.style.display = blockType === 'selective' ? 'block' : 'none';
};

// 트리 노드 펼침/접힘
window.toggleFeatureNode = function (id) {
    const el = document.getElementById('maint-children-' + id);
    const arrow = document.getElementById('maint-arrow-' + id);
    if (!el) return;
    const open = el.style.display !== 'none';
    el.style.display = open ? 'none' : 'block';
    if (arrow) arrow.textContent = open ? '▶' : '▼';
};

// 체크박스 상태를 하위·짝꿍에 전파 (재귀, 무한루프 방지용 visited)
function _setFeatureCbChecked(id, state, visited) {
    if (visited.has(id)) return;
    visited.add(id);
    const cb = document.querySelector('.maint-feature-cb[value="' + id + '"]');
    if (cb) {
        cb.checked = state;
        if (cb.dataset.children) {
            cb.dataset.children.split(',').filter(Boolean).forEach(cid => _setFeatureCbChecked(cid, state, visited));
        }
    }
    const links = (window._maintFeatureLinks && window._maintFeatureLinks[id]) || [];
    links.forEach(lid => _setFeatureCbChecked(lid, state, visited));
}

// 한 상위 체크박스의 표시 상태를 '직속 자식들'로부터 재계산 (상위 자동 체크는 하지 않음)
// [규칙] 자식이 하나라도 체크/부분선택 → indeterminate(부분선택), 전부 해제 → 해제
//   상위 ID 자체는 '탭 전체 차단'이라는 독립 차단 대상이므로, 자식이 모두 체크됐다고
//   해서 상위까지 자동 체크(=저장)하지 않는다. 상위 체크는 관리자가 직접 했을 때만 유지된다.
function _refreshParentState(parentCb) {
    if (!parentCb || !parentCb.dataset.children) return;
    const childIds = parentCb.dataset.children.split(',').filter(Boolean);
    if (childIds.length === 0) return;
    let total = 0, checked = 0, partial = 0;
    childIds.forEach(cid => {
        const c = document.querySelector('.maint-feature-cb[value="' + cid + '"]');
        if (!c) return;
        total++;
        if (c.checked) checked++;
        if (c.indeterminate) partial++;
    });
    if (total === 0) return;
    if (checked === 0 && partial === 0) {
        parentCb.checked = false;
        parentCb.indeterminate = false;
    } else {
        parentCb.checked = false;
        parentCb.indeterminate = true;
    }
}

// 영향받은 노드들의 '상위(조상)'만 깊은 곳부터 재계산.
// [의도] 관리자가 직접 토글한 노드와 그 하위(cascade 결과)는 그대로 두고,
//   그보다 위에 있는 조상들의 부분선택 표시만 갱신 → 자식 전부 체크 시에도
//   조상이 자동 체크(저장)되지 않게 한다.
function _recomputeAncestors(visited) {
    const parentMap = window._maintFeatureParent || {};
    const depthOf = id => { let d = 0, p = parentMap[id]; while (p) { d++; p = parentMap[p]; } return d; };
    const toRecompute = new Set();
    visited.forEach(id => {
        let pid = parentMap[id];
        while (pid) {
            if (!visited.has(pid)) toRecompute.add(pid);
            pid = parentMap[pid];
        }
    });
    Array.from(toRecompute)
        .sort((a, b) => depthOf(b) - depthOf(a))
        .forEach(id => {
            const cb = document.querySelector('.maint-feature-cb[value="' + id + '"]');
            if (cb) _refreshParentState(cb);
        });
}

// 상위 체크 → 하위 전체 + 짝꿍 자동 동기화
window.onFeatureCbChange = function (cb) {
    const visited = new Set();
    _setFeatureCbChecked(cb.value, cb.checked, visited);
    // 토글·cascade·짝꿍으로 직접 설정된 항목들은 명확한 상태이므로 부분선택 해제
    visited.forEach(id => {
        const c = document.querySelector('.maint-feature-cb[value="' + id + '"]');
        if (c) c.indeterminate = false;
    });
    // 영향받은 노드들의 조상만 재계산 (조상은 자동 체크되지 않음)
    _recomputeAncestors(visited);
};

window.saveBlockedFeatures = async function () {
    const blockType = document.querySelector('input[name="maint-block-type"]:checked').value;
    let blockedFeatures = [];
    if (blockType === 'selective') {
        document.querySelectorAll('.maint-feature-cb:checked').forEach(cb => blockedFeatures.push(cb.value));
        // 빈 목록은 「전체 차단」으로 읽힌다 — 점검 중에 저장하면 앱 전체가 막힌다(2026-12-07).
        if (blockedFeatures.length === 0) {
            alert('「선택적 차단」인데 고른 기능이 없습니다.\n막을 기능을 고르거나, 앱 전체를 막으려면 「전체 차단」을 고르세요.');
            return;
        }
    }
    try {
        const res = await fetch('/api/admin/maintenance-features', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blockedFeatures })
        });
        const result = await res.json();
        if (result.success) {
            alert('차단 기능이 저장되었습니다.');
        } else {
            alert('저장 실패: ' + (result.error || ''));
        }
    } catch (e) {
        alert('오류: ' + e.message);
    }
};

// --- 운영 병행 모드 하위 탭 ---
async function renderMaintenanceWorkTab(container) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';

    let config = { active: false, content: '', estimatedEnd: '', startedAt: null };
    // ★2026-12-07 상태를 못 읽으면 「미활성」으로 그리지 않는다 — 실제로 켜져 있어도 꺼진 것처럼 보이고,
    //   그 상태로 누르면 엉뚱한 쪽으로 바뀐다. 점검 모드 탭(renderMaintenanceFullTab)과 같은 처리.
    let readFail = '';
    try {
        const res = await fetch('/api/admin/work-mode');
        if (res.ok) config = await res.json();
        else readFail = '서버 응답 ' + res.status;
    } catch (e) {
        readFail = (e && e.message) || '연결 실패';
    }
    if (readFail) {
        container.innerHTML = '<div style="padding:24px;text-align:center;color:#fca5a5;line-height:1.7;">'
            + '<i class="fa-solid fa-triangle-exclamation"></i> 운영 병행 모드 상태를 읽지 못했습니다 (' + readFail + ').<br>'
            + '<span style="color:#94a3b8;font-size:0.85rem;">지금 켜져 있는지 꺼져 있는지 알 수 없습니다.</span><br>'
            + '<button onclick="renderMaintenanceWorkTab(document.getElementById(\'maint-subtab-body\'))" style="margin-top:12px;padding:10px 18px;background:#3b82f6;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;">다시 읽기</button></div>';
        return;
    }

    const statusColor = config.active ? '#f59e0b' : '#22c55e';
    const statusText = config.active ? '작업 중' : '미활성';
    const statusIcon = config.active ? 'fa-helmet-safety' : 'fa-check-circle';
    const btnLabel = config.active ? '작업 종료' : '작업 시작';
    const btnColor = config.active ? 'linear-gradient(135deg,#16a34a,#15803d)' : 'linear-gradient(135deg,#d97706,#b45309)';
    const btnIcon = config.active ? 'fa-stop' : 'fa-play';

    const defaultContent = `현재 관리자가 SEA:GNAL의 쾌적한 사용 및 운영을 위하여 기능 개선작업을 진행 중입니다.\n작업 중에는 표출 오류, 서버 멈춤 등 기타 문제가 일시적으로 발생할 수 있습니다.\n하지만 작업 소요시간은 오래 걸리지 않으니 사용 중 문제가 발생하지 않도록 신속하게 마무리하겠습니다.\n이용해주셔서 감사합니다.`;

    container.innerHTML = `
        <!-- 현재 상태 -->
        <div style="margin-bottom:20px;padding:16px;background:rgba(0,0,0,0.2);border-radius:12px;border:1px solid ${statusColor}33;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
                <i class="fa-solid ${statusIcon}" style="color:${statusColor};font-size:1.3rem;"></i>
                <span style="color:${statusColor};font-weight:700;font-size:1.1rem;">${statusText}</span>
            </div>
            ${config.active && config.startedAt ? `<div style="color:#94a3b8;font-size:0.8rem;">시작 시각: ${config.startedAt}</div>` : ''}
        </div>

        <!-- 표출 내용 -->
        <div style="margin-bottom:14px;">
            <label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;font-weight:600;">표출 내용 <span style="color:#64748b;font-size:0.75rem;">(비워두면 기본 문구 사용)</span></label>
            <textarea id="work-mode-content" rows="6" placeholder="${defaultContent}"
                      style="width:100%;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.95rem;box-sizing:border-box;resize:vertical;line-height:1.5;">${config.content || ''}</textarea>
        </div>

        <!-- 종료 예상시점 -->
        <div style="margin-bottom:20px;">
            <label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;font-weight:600;">작업 종료 예상시점</label>
            <input type="datetime-local" id="work-mode-end" value="${config.estimatedEnd || ''}"
                   style="width:100%;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.95rem;box-sizing:border-box;">
        </div>

        <!-- 내용 저장 버튼 -->
        <div style="margin-bottom:16px;">
            <button onclick="saveWorkModeContent()" style="width:100%;padding:12px;background:linear-gradient(135deg,#3b82f6,#2563eb);color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:0.9rem;">
                <i class="fa-solid fa-save"></i> 내용 저장
            </button>
        </div>

        <!-- 구분선 -->
        <div style="height:1px;background:rgba(255,255,255,0.1);margin:20px 0;"></div>

        <!-- 시작/종료 버튼 -->
        <div style="margin-bottom:16px;">
            <button onclick="toggleWorkMode()" style="width:100%;padding:14px;background:${btnColor};color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:1rem;box-shadow:0 4px 12px rgba(0,0,0,0.3);">
                <i class="fa-solid ${btnIcon}"></i> ${btnLabel}
            </button>
        </div>

        <!-- 안내 -->
        <div style="padding:14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:10px;">
            <div style="color:#fbbf24;font-size:0.85rem;font-weight:600;margin-bottom:6px;"><i class="fa-solid fa-circle-info"></i> 안내</div>
            <ul style="color:#94a3b8;font-size:0.8rem;margin:0;padding-left:16px;line-height:1.8;">
                <li>서비스는 정상 운영되며, 사용자에게 작업 중임을 안내합니다.</li>
                <li>헤더에 <span style="color:#fbbf24;">[기능개선 작업 중]</span> 뱃지가 깜빡이며 표시됩니다.</li>
                <li>뱃지를 클릭하면 안내 팝업이 표시됩니다.</li>
                <li>점검 모드와 동시에 활성화할 수 있습니다.</li>
            </ul>
        </div>
    `;
}

window.saveWorkModeContent = async function () {
    const content = document.getElementById('work-mode-content').value.trim();
    const estimatedEnd = document.getElementById('work-mode-end').value;
    try {
        const res = await fetch('/api/admin/work-mode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, estimatedEnd })
        });
        const result = await res.json();
        if (result.success) alert('내용이 저장되었습니다.');
        else alert('저장 실패: ' + (result.error || ''));
    } catch (e) {
        alert('오류: ' + e.message);
    }
};

window.toggleWorkMode = async function () {
    let config = null;
    try {
        const res = await fetch('/api/admin/work-mode');
        if (res.ok) config = await res.json();
    } catch (e) { /* 아래에서 알린다 */ }
    // ★2026-12-07 지금 상태를 모르면 켜고 끄지 않는다(모르는 채로 누르면 반대로 바뀔 수 있다).
    if (!config) { alert('운영 병행 모드 상태를 읽지 못해 바꾸지 않았습니다. 잠시 뒤 다시 눌러 주세요.'); return; }

    const newActive = !config.active;
    const content = document.getElementById('work-mode-content').value.trim();
    const estimatedEnd = document.getElementById('work-mode-end').value;

    const confirmMsg = newActive
        ? '운영 병행 모드를 시작하시겠습니까?\n\n사용자에게 [기능개선 작업 중] 뱃지가 표시됩니다.'
        : '운영 병행 모드를 종료하시겠습니까?';

    if (!confirm(confirmMsg)) return;

    try {
        const res = await fetch('/api/admin/work-mode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ active: newActive, content, estimatedEnd })
        });
        const result = await res.json();
        if (result.success) {
            alert(newActive ? '운영 병행 모드가 시작되었습니다.' : '운영 병행 모드가 종료되었습니다.');
            const body = document.getElementById('maint-subtab-body');
            if (body) renderMaintenanceWorkTab(body);
        } else {
            alert('오류: ' + (result.error || ''));
        }
    } catch (e) {
        alert('오류: ' + e.message);
    }
};

/** 점검 내용만 저장 (활성화 상태 변경 없이) */
window.saveMaintenanceContent = async function () {
    const title = document.getElementById('maint-title').value.trim();
    const content = document.getElementById('maint-content').value.trim();

    if (!title) {
        alert('점검 제목을 입력해주세요.');
        return;
    }

    try {
        const res = await fetch('/api/admin/maintenance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, content })
        });
        const result = await res.json();
        if (result.success) {
            alert('점검 내용이 저장되었습니다.');
        } else {
            alert('저장 실패: ' + (result.error || ''));
        }
    } catch (e) {
        alert('오류: ' + e.message);
    }
};

// ============================================================================
// (H) 버전 관리 탭 렌더링
// ============================================================================
async function renderUnifiedVersionContent(container) {
    container.innerHTML = '<div style="text-align:center;padding:60px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin fa-2x"></i><p style="margin-top:15px;">버전 정보 로딩 중...</p></div>';

    let versionData = {};
    try {
        const res = await fetch('/api/app-version');
        if (res.ok) versionData = await res.json();
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **앱 판번호가 빈 채로** 그려진다 — 「판번호가 없다」와 같아 보인다.
        console.warn('[관리자] 앱 판번호 조회 실패 — 판번호 없이 그린다:', e && e.message);
    }

    const fieldStyle = 'width:100%;padding:10px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;font-size:0.95rem;box-sizing:border-box;';
    const currentStyle = 'padding:10px 12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:8px;color:#94a3b8;font-size:0.95rem;font-family:monospace;';

    container.innerHTML = `
        <div class="admin-section-title">
            <i class="fa-solid fa-code-branch" style="color:#8b5cf6;"></i> 앱 버전 관리
        </div>

        <div style="padding:14px;background:rgba(139,92,246,0.08);border:1px solid rgba(139,92,246,0.2);border-radius:10px;margin-bottom:20px;">
            <div style="color:#a78bfa;font-size:0.85rem;font-weight:600;margin-bottom:4px;"><i class="fa-solid fa-circle-info"></i> 안내</div>
            <div style="color:#94a3b8;font-size:0.8rem;line-height:1.6;">
                새 버전 생성 시 <span style="color:#a78bfa;font-weight:600;">android/app/build.gradle</span>의 <span style="color:#a78bfa;font-weight:600;">versionCode</span>와 <span style="color:#a78bfa;font-weight:600;">versionName</span>을 업데이트 후 Play Store에 배포한 후, 아래에서 버전 정보를 업데이트하면<br>
                기존 사용자 앱에서 자동으로 업데이트 팝업이 표시됩니다.
            </div>
        </div>

        <!-- 테이블 형태: 기존 / 변경 -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;">
            <!-- 헤더 -->
            <div style="text-align:center;color:#64748b;font-size:0.85rem;font-weight:700;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.1);">현재 값</div>
            <div style="text-align:center;color:#a78bfa;font-size:0.85rem;font-weight:700;padding-bottom:8px;border-bottom:1px solid rgba(139,92,246,0.3);">변경할 값</div>

            <!-- latestVersion -->
            <div>
                <label style="display:block;color:#94a3b8;font-size:0.8rem;margin-bottom:6px;font-weight:600;">latestVersion</label>
                <div style="${currentStyle}">${versionData.latestVersion || '-'}</div>
            </div>
            <div>
                <label style="display:block;color:#a78bfa;font-size:0.8rem;margin-bottom:6px;font-weight:600;">latestVersion</label>
                <input type="text" id="ver-latestVersion" value="${versionData.latestVersion || ''}" placeholder="예: 1.2.0" style="${fieldStyle}">
            </div>

            <!-- latestVersionCode -->
            <div>
                <label style="display:block;color:#94a3b8;font-size:0.8rem;margin-bottom:6px;font-weight:600;">versionCode</label>
                <div style="${currentStyle}">${versionData.latestVersionCode || '-'}</div>
            </div>
            <div>
                <label style="display:block;color:#a78bfa;font-size:0.8rem;margin-bottom:6px;font-weight:600;">versionCode</label>
                <input type="number" id="ver-latestVersionCode" value="${versionData.latestVersionCode || ''}" placeholder="예: 4" style="${fieldStyle}">
            </div>

        </div>

        <!-- 업데이트 메시지 (전체 너비) -->
        <div style="margin-bottom:20px;">
            <label style="display:block;color:#94a3b8;font-size:0.8rem;margin-bottom:4px;font-weight:600;">현재 업데이트 메시지</label>
            <div style="${currentStyle}; white-space:pre-wrap; margin-bottom:10px;">${versionData.updateMessage || '-'}</div>
            <label style="display:block;color:#a78bfa;font-size:0.8rem;margin-bottom:4px;font-weight:600;">변경할 업데이트 메시지</label>
            <textarea id="ver-updateMessage" rows="5" placeholder="🔔 알림이 화면 위에 바로 떠요 | 특보·공지를 놓치지 않게, 카톡처럼 위에 표시돼요" style="${fieldStyle}; resize:vertical; line-height:1.5;">${versionData.updateMessage || ''}</textarea>
            <div style="color:#64748b;font-size:0.78rem;line-height:1.6;margin-top:6px;">
                사용자 안내 창(옛 앱 1.1.1 이하에 뜨는 「새 버전이 나왔어요」)의 <b>바뀐 점 목록</b>이 됩니다.<br>
                · 한 줄 = 목록 한 칸 · 줄 맨 앞 이모지 = 왼쪽 아이콘(없으면 •) · 「|」 뒤 = 작은 설명<br>
                · 안내 창은 위 latestVersion 이 사용자 앱 버전보다 높을 때만 뜹니다. 「나중에」를 누르면 24시간 동안 다시 뜨지 않습니다.<br>
                · [적용]하면 <b>바로</b> 반영되고 서버를 다시 배포해도 유지됩니다. 되돌릴 때도 예전 값으로 [적용]만 하면 됩니다.<br>
                · 시작 화면 맨 아래 「Ver 1.3.0(17) · Updated 날짜」도 [적용]한 버전·날짜(한국 시각)로 바뀝니다.
            </div>
            <button type="button" onclick="previewUpdatePopup()" style="margin-top:10px;padding:9px 14px;background:rgba(68,138,255,0.15);color:#93c5fd;border:1px solid rgba(68,138,255,0.4);border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600;">
                <i class="fa-solid fa-eye"></i> 이 휴대폰에서 미리 보기
            </button>
        </div>

        <!-- 이 휴대폰의 앱 안 업데이트 진단 (2026-12-14) — 사용자: 「원인진단 한줄도 작업에 반영하자.」 renderInAppUpdateDiag 가 채운다 -->
        <div style="margin-bottom:20px;padding:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:10px;">
            <div style="color:#e2e8f0;font-size:0.9rem;font-weight:700;margin-bottom:8px;"><i class="fa-solid fa-stethoscope" style="color:#8b5cf6;"></i> 이 휴대폰의 앱 안 업데이트 진단</div>
            <div id="ver-inapp-diag" style="color:#cbd5e1;font-size:0.82rem;line-height:1.7;white-space:pre-line;"></div>
            <button type="button" id="ver-inapp-diag-btn" onclick="checkInAppUpdateNow()" style="margin-top:10px;padding:9px 14px;background:rgba(139,92,246,0.15);color:#c4b5fd;border:1px solid rgba(139,92,246,0.4);border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600;">
                <i class="fa-solid fa-rotate"></i> 지금 Play 에 물어보기
            </button>
            <div id="ver-inapp-diag-now" style="color:#cbd5e1;font-size:0.82rem;line-height:1.7;margin-top:8px;white-space:pre-line;"></div>
        </div>

        <!-- 적용 버튼 -->
        <button id="ver-apply-btn" onclick="applyVersionUpdate()" style="width:100%;padding:14px;background:linear-gradient(135deg,#8b5cf6,#7c3aed);color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:700;font-size:1rem;box-shadow:0 4px 12px rgba(139,92,246,0.3);">
            <i class="fa-solid fa-check"></i> 적용
        </button>
    `;
    renderInAppUpdateDiag();
}

// [앱 안 업데이트 진단 2026-12-14]
//   사용자: 「내 주폰에서는 업데이트하라고 안나오네? 플레이스토어에는 업데이트하라고 써있는데」 · 「원인진단 한줄도 작업에 반영하자.」
//   앱은 켤 때 Play 에 "새 버전 있나"를 묻고, 그 답에 따라 창을 띄우거나 조용히 넘어간다(capacitor-plugins.js tryInAppUpdate).
//   조용히 넘어간 까닭이 화면 어디에도 없어 휴대폰마다 왜 다른지 알 수 없었다 → 그 휴대폰에서 이 탭을 열면 보인다.

/** 시각(ms)을 한국 시각 글로. 예: kstText(1765641600000) → '12. 14. 오전 01:00' */
function kstText(ms) {
    return new Date(ms).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * 앱을 켤 때 남은 진단 한 줄을 사람 말로 바꾼다.
 * 예: describeInAppUpdateStep({ step: 'not-available' }) → 'Play 가 "새 버전 없음"이라고 답했습니다 → 아무것도 띄우지 않았습니다. …'
 * @param {{step:string, detail?:string}|null} rec - window.SeagnalInAppUpdateDiag.last()
 * @returns {string}
 * [연계] step 이름은 capacitor-plugins.js noteInAppUpdate 가 적는 것과 1:1 이다(시험 test_inapp_update_flow.js 가 양쪽을 대조한다)
 */
function describeInAppUpdateStep(rec) {
    if (!rec || !rec.step) return '기록이 없습니다. 앱을 완전히 껐다 켠 뒤 다시 보세요(이 기록은 2026-12-14 이후 앱을 켤 때부터 남습니다).';
    var why = rec.detail ? '(' + rec.detail + ')' : '';
    var OLD_WAY = ' → 서버 버전(위 latestVersion)과 견주어 안내 창을 띄웁니다.';
    var T = {
        'no-plugin': '이 앱에는 앱 안 업데이트 기능이 없습니다(1.3.0 이전 앱).' + OLD_WAY,
        'check-failed': 'Play 에 물을 수 없었습니다' + why + '.' + OLD_WAY,
        'check-empty': 'Play 가 빈 답을 줬습니다.' + OLD_WAY,
        'unknown': 'Play 가 "모름"이라고 답했습니다.' + OLD_WAY,
        'downloaded': '새 버전을 이미 다 받아 뒀습니다 → 화면 아래 「다시 시작」 띠가 뜹니다.',
        'in-progress': '새 버전을 뒤에서 내려받는 중입니다 → 다 받으면 「다시 시작」 띠가 뜹니다.',
        'not-available': 'Play 가 "새 버전 없음"이라고 답했습니다 → 아무것도 띄우지 않았습니다. (플레이스토어 화면에 「업데이트」가 보여도 앱에는 이렇게 답할 수 있습니다.)',
        'not-flexible': '새 버전은 있는데 Play 가 앱 안에서 받는 방식을 허용하지 않았습니다.' + OLD_WAY,
        'gap': '새 버전이 있지만 24시간 안에 이미 한 번 물어서 이번에는 묻지 않았습니다.',
        'asking': 'Play 의 「업데이트할까요?」 창을 띄웠습니다(답하기 전에 앱이 꺼졌거나 아직 창이 떠 있습니다).',
        'asked-accepted': 'Play 의 「업데이트할까요?」 창에서 [업데이트]를 눌렀습니다 → 뒤에서 내려받습니다.',
        'asked-later': 'Play 의 「업데이트할까요?」 창을 띄웠는데 받지 않았습니다(나중에·창 닫음) → 24시간 뒤에 다시 묻습니다.',
        'start-failed': 'Play 창을 띄우지 못했습니다' + why + '.' + OLD_WAY,
    };
    return T[rec.step] || ('알 수 없는 기록입니다: ' + rec.step);
}

/**
 * 지금 Play 에 물어본 답을 사람 말로 바꾼다.
 * 예: describePlayAnswer({ info: { known: true, updateAvailable: true, flexibleAllowed: true, availableVersionCode: 18 } }) → '새 버전 있음(판 번호 18) · 앱 안에서 받을 수 있음'
 * @param {{info?:object, error?:string}} r - window.SeagnalInAppUpdateDiag.checkNow() 결과  @returns {string}
 */
function describePlayAnswer(r) {
    if (!r) return '답이 없습니다.';
    if (r.error === 'no-plugin') return '이 앱에는 앱 안 업데이트 기능이 없습니다(1.3.0 이전 앱이거나 브라우저).';
    if (r.error) return 'Play 에 물을 수 없습니다(' + r.error + ').';
    var i = r.info;
    if (!i) return 'Play 가 빈 답을 줬습니다.';
    var code = i.availableVersionCode ? '(Play 가 가진 판 번호 ' + i.availableVersionCode + ')' : '';
    if (i.known === false) return 'Play 가 "모름"이라고 답했습니다.';
    if (i.downloaded) return '새 버전을 이미 다 받아 뒀습니다' + code + '.';
    if (i.inProgress) return '새 버전을 내려받는 중입니다' + code + '.';
    if (!i.updateAvailable) return '새 버전 없음' + code + ' — Play 가 이 휴대폰에는 업데이트가 없다고 답합니다.';
    return '새 버전 있음' + code + ' · ' + (i.flexibleAllowed ? '앱 안에서 받을 수 있음' : '앱 안에서 받는 방식은 불가');
}

/**
 * 버전 탭의 「이 휴대폰의 앱 안 업데이트 진단」 칸을 채운다(앱을 켤 때의 기록 + 마지막으로 물은 때).
 * 예: 설치 앱에서 탭을 열면 → 「앱을 켤 때(12. 14. 오전 01:00): Play 가 "새 버전 없음"이라고 답했습니다 …」
 * [연계] ← renderUnifiedVersionContent / → window.SeagnalInAppUpdateDiag(capacitor-plugins.js)
 */
function renderInAppUpdateDiag() {
    var el = document.getElementById('ver-inapp-diag');
    if (!el) return;
    var D = window.SeagnalInAppUpdateDiag;
    var native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    if (!D || !native) {
        el.textContent = '설치한 앱(안드로이드)에서 이 탭을 열어야 보입니다. 브라우저·아이폰에는 앱 안 업데이트가 없습니다.';
        var btn = document.getElementById('ver-inapp-diag-btn');
        if (btn) btn.style.display = 'none';
        return;
    }
    var rec = D.last(), askedAt = D.askedAt();
    var lines = ['· 앱을 켤 때' + (rec && rec.at ? '(' + kstText(rec.at) + ')' : '') + ': ' + describeInAppUpdateStep(rec)];
    lines.push('· Play 창을 마지막으로 띄운 때: ' + (askedAt ? kstText(askedAt) + ' — 이때부터 24시간은 다시 묻지 않습니다.' : '없음'));
    el.textContent = lines.join('\n');
}

/**
 * [지금 Play 에 물어보기] — 지금 이 순간 Play 가 이 휴대폰에 뭐라고 답하는지 보여 준다(창을 띄우거나 기록을 바꾸지 않는다).
 * 예: 버튼 누름 → 「지금 Play 의 답(12. 14. 오전 01:05): 새 버전 있음(Play 가 가진 판 번호 18) · 앱 안에서 받을 수 있음」
 * [연계] ← 버전 탭 #ver-inapp-diag-btn / → window.SeagnalInAppUpdateDiag.checkNow
 */
window.checkInAppUpdateNow = async function () {
    var out = document.getElementById('ver-inapp-diag-now'), btn = document.getElementById('ver-inapp-diag-btn');
    var D = window.SeagnalInAppUpdateDiag;
    if (!out || !D) return;
    if (btn) btn.disabled = true;
    out.textContent = 'Play 에 묻는 중…';
    var r = await D.checkNow();
    out.textContent = '· 지금 Play 의 답(' + kstText(Date.now()) + '): ' + describePlayAnswer(r);
    if (btn) btn.disabled = false;
};
// [앱 안 업데이트 진단 끝]

/**
 * 입력 중인 업데이트 메시지로 사용자 안내 창을 이 화면에서만 띄워 본다(저장·발송 없음).
 * 예: 버전 탭에서 [이 휴대폰에서 미리 보기] → 「새 버전이 나왔어요」 창. [업데이트하러 가기]는 실제로 Play 스토어를 연다.
 * [연계] → capacitor-plugins.js 의 window.SeagnalUpdatePopup.preview(같은 창 코드 — 「나중에」 기록은 남기지 않는다)
 *        ← renderUnifiedVersionContent 의 미리 보기 버튼. 사용자 확정 2026-11-20(시안 C).
 */
window.previewUpdatePopup = function () {
    const P = window.SeagnalUpdatePopup;
    if (!P || typeof P.preview !== 'function') {
        alert('안내 창 코드를 아직 불러오지 못했습니다(capacitor-plugins.js). 앱을 새로 고친 뒤 다시 눌러 주세요.');
        return;
    }
    const latest = (document.getElementById('ver-latestVersion').value || '').trim() || '1.3.0';
    const msg = document.getElementById('ver-updateMessage').value || '';
    P.preview('1.1.1', latest, msg, 'https://play.google.com/store/apps/details?id=com.seagnal.app');
};

/** 버전 정보 적용 */
window.applyVersionUpdate = async function () {
    const latestVersion = document.getElementById('ver-latestVersion').value.trim();
    const latestVersionCode = parseInt(document.getElementById('ver-latestVersionCode').value, 10);
    const updateMessage = document.getElementById('ver-updateMessage').value.trim();

    if (!latestVersion || isNaN(latestVersionCode)) {
        alert('latestVersion과 versionCode는 필수 입력입니다.');
        return;
    }

    const btn = document.getElementById('ver-apply-btn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> 적용 중...';

    try {
        const res = await fetch('/api/admin/app-version', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ latestVersion, latestVersionCode, updateMessage })
        });
        const result = await res.json();
        if (result.success) {
            btn.innerHTML = '<i class="fa-solid fa-check"></i> 적용 완료!';
            btn.style.background = 'linear-gradient(135deg,#22c55e,#16a34a)';
            // UI 새로고침
            setTimeout(() => {
                const body = document.getElementById('unified-admin-body');
                if (body) renderUnifiedVersionContent(body);
            }, 1000);
        } else {
            alert('적용 실패: ' + (result.error || ''));
            btn.innerHTML = '<i class="fa-solid fa-check"></i> 적용';
            btn.disabled = false;
            btn.style.background = 'linear-gradient(135deg,#8b5cf6,#7c3aed)';
        }
    } catch (e) {
        alert('오류: ' + e.message);
        btn.innerHTML = '<i class="fa-solid fa-check"></i> 적용';
        btn.disabled = false;
        btn.style.background = 'linear-gradient(135deg,#8b5cf6,#7c3aed)';
    }
};

/** 점검 모드 시작/해제 토글 */
window.toggleMaintenanceMode = async function () {
    // 현재 상태 조회
    let config = { active: false };
    try {
        const res = await fetch('/api/admin/maintenance');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        config = await res.json();
    } catch (e) {
        // ★지금 상태를 못 읽었으면 바꾸지 않는다(2026-12-07) — 「꺼짐」으로 넘겨짚고 누르면 엉뚱한 쪽으로 바뀐다.
        console.warn('[관리자] 점검 모드 상태 조회 실패 — 바꾸지 않는다:', e && e.message);
        alert('점검 모드의 지금 상태를 읽지 못해 바꾸지 않았습니다.\n잠시 뒤 다시 눌러 주세요. (' + ((e && e.message) || '') + ')');
        return;
    }

    const newActive = !config.active;
    const title = document.getElementById('maint-title').value.trim();
    const content = document.getElementById('maint-content').value.trim();

    if (newActive && !title) {
        alert('점검을 시작하려면 제목을 입력해주세요.');
        return;
    }

    const blockType = document.querySelector('input[name="maint-block-type"]:checked');
    const isSelective = blockType && blockType.value === 'selective';
    const blockPushCb = document.getElementById('maint-block-push');
    const blockPush = blockPushCb ? blockPushCb.checked : true;

    // 「선택적 차단」인데 고른 기능이 0개면 시작하지 않는다(2026-12-07). 빈 목록은 서버·앱에서 「전체 차단」으로 읽혀,
    //   확인 창은 「선택한 기능만 차단」이라고 말하는데 실제로는 앱 전체가 막혔다.
    if (newActive && isSelective && document.querySelectorAll('.maint-feature-cb:checked').length === 0) {
        alert('「선택적 차단」인데 고른 기능이 없습니다.\n막을 기능을 고르거나, 앱 전체를 막으려면 「전체 차단」을 고르세요.');
        return;
    }

    let confirmMsg;
    if (!newActive) {
        confirmMsg = '점검 모드를 해제하시겠습니까?\n\n사용자가 정상적으로 앱에 접근할 수 있습니다.';
    } else {
        const pushMsg = blockPush ? '\n푸시 알림 발송이 차단됩니다.' : '\n푸시 알림은 정상 발송됩니다.';
        confirmMsg = isSelective
            ? '점검 모드를 시작하시겠습니까?\n\n선택한 기능만 차단되고, 나머지 기능은 정상 이용 가능합니다.' + pushMsg
            : '점검 모드를 시작하시겠습니까?\n\n모든 사용자에게 점검 페이지가 표시됩니다.' + pushMsg;
    }

    if (!confirm(confirmMsg)) return;

    // [추가] 라디오 상태에 따라 blockedFeatures 결정해 함께 전송
    //   - "전체 차단"  → 빈 배열 [] 로 PUSH (이전 선택적 차단 잔여값 초기화)
    //   - "선택적 차단" → 현재 체크된 features 수집해 PUSH
    //   서버 측 admin.js POST /api/admin/maintenance 가 blockedFeatures 도
    //   함께 받아 maintenance_config.json 에 기록.
    //   이전엔 toggleMaintenanceMode 가 active/title/content/blockPush 만
    //   보내고 blockedFeatures 를 갱신하지 않아, "전체 차단" 라디오로 바꿔도
    //   서버에 직전 선택값이 남아 사용자 측 가드(length>0 시 차단 화면 스킵)
    //   에 걸려 차단이 적용되지 않는 버그가 있었음.
    let blockedFeaturesToSend = [];
    if (isSelective) {
        document.querySelectorAll('.maint-feature-cb:checked').forEach(cb => {
            blockedFeaturesToSend.push(cb.value);
        });
    }

    try {
        const res = await fetch('/api/admin/maintenance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                active: newActive,
                title,
                content,
                blockPush,
                blockedFeatures: blockedFeaturesToSend
            })
        });
        const result = await res.json();
        if (result.success) {
            alert(newActive ? '점검 모드가 시작되었습니다.' : '점검 모드가 해제되었습니다.');
            // 하위 탭 UI 새로고침
            const subtabBody = document.getElementById('maint-subtab-body');
            if (subtabBody) renderMaintenanceFullTab(subtabBody);
        } else {
            alert('오류: ' + (result.error || ''));
        }
    } catch (e) {
        alert('오류: ' + e.message);
    }
};

