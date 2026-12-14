/**
 * ============================================================================
 * 파일명: js/app_init.js
 * 역할: 앱 초기화, 시간 표시, 폰트 크기, 헤더 새로고침, 방문자 카운터
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/shared/utils/utils.js (appState)
 *  - 서버 API      : GET /api/visit (방문자 카운터), GET /api/app-version (시작 화면 버전 줄), GET /api/admin/collect-failures ·
 *                    /api/admin/review-needed (관리자 알림 배지)
 *  - 마크업        : index2.html #current-time, #current-date, #today-count,
 *                    #total-count, .header-content, .splash-version(시작 화면 버전 줄)
 *  - 나를 쓰는 곳  : DOMContentLoaded 자가 실행 + 다수 feature 공용 —
 *                    FontSizeManager 는 settings.js·ocean_timeline.js 가,
 *                    updateVisitorStats()·updateTimeDisplay() 등은 data.js·marine.js 등이 호출
 * ============================================================================
 *
 * [설명]
 * - FontSizeManager: 글꼴 크기 설정 (localStorage)
 * - updateTimeDisplay(): 실시간 시간 표시 업데이트 (1초 간격)
 * - handleHeaderRefresh(): 헤더 클릭 시 기상정보 탭 전환 + 데이터 새로고침
 * - updateVisitorStats(): 방문자 카운터 UI 업데이트
 * - DOMContentLoaded: 헤더 좀비 리스너 제거
 * - fillSplashVersion(): 시작 화면 맨 아래 버전 줄을 관리자 센터 버전 값(GET /api/app-version)으로 채운다(2026-11-20)
 *
 * [로딩 순서] history.js 대체 (마지막)
 * ============================================================================
 */

// ============================================================================
// 폰트 크기 설정 기능
// ============================================================================
const FontSizeManager = {
    STORAGE_KEY: 'user_font_size',

    // 폰트 크기 오프셋 (기존 반응형 크기에 더함)
    OFFSETS: {
        small: 0,    // 기존 반응형 그대로
        medium: 2,   // +2px
        large: 4     // +4px
    },

    // 현재 설정 가져오기
    get() {
        return localStorage.getItem(this.STORAGE_KEY) || 'medium';
    },

    // 설정 저장
    set(size) {
        if (!this.OFFSETS.hasOwnProperty(size)) size = 'medium';
        localStorage.setItem(this.STORAGE_KEY, size);
        this.apply(size);
    },

    // CSS 적용
    apply(size) {
        if (!size) size = this.get();
        const offset = this.OFFSETS[size] || 0;

        // 현재 뷰포트 기반 기본 폰트 크기 계산
        const viewportWidth = window.innerWidth;
        let baseFontSize;

        if (viewportWidth < 360) {
            baseFontSize = 13;
        } else if (viewportWidth < 400) {
            baseFontSize = 14;
        } else if (viewportWidth < 431) {
            baseFontSize = 15;
        } else {
            baseFontSize = 16;
        }

        // 오프셋 적용
        const finalFontSize = baseFontSize + offset;
        document.documentElement.style.fontSize = finalFontSize + 'px';

        // data 속성 추가 (디버깅용)
        document.documentElement.setAttribute('data-font-size', size);

        // [2026-12-11] 지도 위에 직접 그리는 글자(말풍선·구역 이름 등)는 px 가 박혀 있어 위 font-size 를 따라오지 못한다.
        //   「작게」를 1로 본 배율을 지도 쪽에 넘긴다(사용자 「2안이 좋겠어.」 — 지금 지도 글자 = 「작게」).
        //   [연계] js/shared/ui/map_font.js MapFont.set → 'fontsizechange' 신호 → ocean-map 모듈이 다시 그린다
        if (window.MapFont) window.MapFont.set(finalFontSize / baseFontSize);

        console.log(`[FontSize] 적용: ${size} (base: ${baseFontSize}px + offset: ${offset}px = ${finalFontSize}px)`);
    },

    // 설정 모달 UI 초기화
    initUI() {
        const radios = document.querySelectorAll('input[name="font-size"]');
        const current = this.get();

        radios.forEach(radio => {
            const content = radio.nextElementSibling;

            // 현재 값 반영
            if (radio.value === current) {
                radio.checked = true;
                if (content) {
                    content.style.background = 'var(--accent-blue)';
                    content.style.color = 'white';
                    content.classList.add('active');
                }
            } else {
                radio.checked = false;
                if (content) {
                    content.style.background = '';
                    content.style.color = '#ccc';
                    content.classList.remove('active');
                }
            }

            // 클릭 이벤트
            radio.addEventListener('change', () => {
                // 모든 라디오 스타일 초기화
                radios.forEach(r => {
                    const c = r.nextElementSibling;
                    if (c) {
                        c.style.background = '';
                        c.style.color = '#ccc';
                        c.classList.remove('active');
                    }
                });

                // 선택된 라디오 스타일 적용
                if (content) {
                    content.style.background = 'var(--accent-blue)';
                    content.style.color = 'white';
                    content.classList.add('active');
                }

                // 저장 버튼을 눌러야 적용됨 (즉시 미리보기 제거)
            });
        });
    },

    // 저장 (saveSettingsAndClose에서 호출)
    save() {
        const selected = document.querySelector('input[name="font-size"]:checked');
        if (selected) {
            this.set(selected.value);
        }
    }
};

// 페이지 로드 시 폰트 크기 적용
FontSizeManager.apply();

// 설정 모달 열릴 때 UI 초기화
const _originalOpenSettingsModal = window.openSettingsModal;
window.openSettingsModal = function () {
    if (_originalOpenSettingsModal) _originalOpenSettingsModal();
    setTimeout(() => FontSizeManager.initUI(), 100);
};

// 전역 노출
window.FontSizeManager = FontSizeManager;

// ============================================================================
// 실시간 시간 표시 업데이트
// ============================================================================

/**
 * 우측 상단 시간 표시 업데이트
 */
function updateTimeDisplay() {
    const now = new Date();
    const dateEl = document.getElementById('current-date');
    const timeEl = document.getElementById('current-time');

    if (dateEl && timeEl) {
        const options = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' };
        dateEl.textContent = now.toLocaleDateString('ko-KR', options);
        timeEl.textContent = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    }

    if (typeof ApiStatusManager !== 'undefined') {
        if (window.ApiStatusManager) ApiStatusManager.update();
    }
}

// 시간 표시 초기화 및 1초마다 업데이트
updateTimeDisplay();
setInterval(updateTimeDisplay, 1000);

// ============================================================================
// 헤더 클릭 시 기상정보 탭 전환 + 데이터 새로고침
// ============================================================================
async function handleHeaderRefresh() {
    // 기상정보 탭으로 강제 전환
    window.switchMainTab("weather-alert-section");

    // 이미 로딩 중이면 무시
    if (appState.isLoading) return;

    try {
        await fetchAllData();
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **화면이 옛 자료 그대로 남는다** —
        //   사용자는 방금 새로고침한 값이라고 믿는다(가장 위험한 꼴이다).
        console.warn('[앱] 자료 새로고침 실패 — 화면은 옛 값 그대로다:', e && e.message);
    }
}
window.handleHeaderRefresh = handleHeaderRefresh;

// ============================================================================
// 방문자 카운터 UI 업데이트
// ============================================================================
window.updateVisitorStats = async function () {
    try {
        const hasVisited = sessionStorage.getItem('v1_visited');
        // 관리자 모드 여부 확인 (localStorage는 동기 읽기이므로 즉시 판단 가능)
        const isAdmin = localStorage.getItem('seagnal_admin_mode') === 'true';

        // 방문자 카운트 API URL 결정:
        // - 이미 이 세션에서 방문한 적 있으면 → inc=false (카운트 증가 안 함, 현재 수치만 조회)
        // - 관리자 기기이면 → admin=true 추가 (서버에서 하루 1회만 카운트)
        // - 일반 사용자 첫 방문이면 → /api/visit (카운트 +1)
        let url = '/api/visit';
        if (hasVisited) {
            url = '/api/visit?inc=false';
        } else if (isAdmin) {
            url = '/api/visit?admin=true';
        }

        // [2026-12-14] 어느 폰이 왔는지 서버가 알 수 있게 머리글을 붙인다(기기 번호·폰 종류·앱 버전·관리자 폰 여부).
        //   「최근 30일 사용자」·「휴면」·시간대 통계의 바탕이다. [연계] shared/utils/utils.js seagnalClientHeaders → 서버 routes/stats.js(/api/visit)
        const headers = (typeof window.seagnalClientHeaders === 'function') ? await window.seagnalClientHeaders() : {};
        const response = await fetch(url, { headers: headers });
        if (!response.ok) throw new Error('Network response was not ok');
        const data = await response.json();

        if (!hasVisited) {
            sessionStorage.setItem('v1_visited', 'true');
        }

        const todayEl = document.getElementById('today-count');
        const totalEl = document.getElementById('total-count');

        if (todayEl) todayEl.textContent = data.today.toLocaleString();
        if (totalEl) totalEl.textContent = data.total.toLocaleString();
    } catch (e) {
        console.error('Failed to update visitor stats:', e);
    }
};

// [제거됨] markVisitorCounterError: 방문자 카운터 빨간색 경고 표시 기능 삭제
// 관리자 알림은 이제 FCM 푸시로 대체됨(관리자 띠는 2026-12-07 삭제)
// 호환성을 위해 빈 함수로 유지 (외부 호출 시 오류 방지)
window.markVisitorCounterError = function () { };
window.checkCollectFailures = function () { };

// [삭제 2026-12-07] 관리자 알림 띠(showAdminAlertBanner — 시작 화면 맨 위 주황 줄 「관리자 확인 필요: 검토 필요 N건, 수집 실패 N건」).
//   사용자 결정. 띠가 세던 목록 화면은 2026-11-15 부터 어느 메뉴에서도 열리지 않아, 눌러도 그 건을 보거나 지울 곳이 없었다.
//   수집 문제는 관리자 센터 → 점검 → 데이터 수집현황과 관리자 기기 푸시가 알린다.

// ============================================================================
// DOMContentLoaded: 헤더 좀비 리스너 제거
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
    const headerContent = document.querySelector('.header-content');
    if (headerContent) {
        const newHeader = headerContent.cloneNode(true);
        headerContent.parentNode.replaceChild(newHeader, headerContent);
        newHeader.setAttribute('title', '전체 데이터 새로고침');
    }
});

// ============================================================================
// [시작 화면 버전 줄] 관리자 센터 버전 탭의 값을 그대로 보여 준다 (2026-11-20, 사용자 요청)
// ============================================================================
//   사용자 원문: 「이미지 2에서 내가 버전을 바꾸면 자동으로 반영되도록 해줄래 ? 그 첫 화면 업데이트 내용에 말이야.」
//   - 시작 화면 맨 아래 「Ver 1.3.0(17) · Updated 2026.11.20」(index2.html .splash-version)을
//     GET /api/app-version 의 latestVersion · latestVersionCode · updatedAt(관리자가 [적용]한 날, 한국 시각)으로 채운다.
//   - ★이 줄은 "지금 스토어에 올라간 최신판"이다 — 이 휴대폰에 깔린 판이 아니다(옛 앱에서도 최신판 번호가 보인다).
//   - 시작 화면은 몇 초만 보이므로: 지난번 받은 값을 휴대폰에 남겨 두고 먼저 보여 준 뒤, 서버 답이 오면 바꾼다.
//     서버를 못 부르면 남겨 둔 값 → 그것도 없으면 index2.html 에 적힌 글자를 그대로 둔다(빈칸이 되지 않게).
//   [연계] ← index2.html .splash-version · local_server/routes/version.js · services/app_version_store.js(updatedAt)
//          · scripts/test_app_version_store.js [8]
const SPLASH_VERSION_CACHE_KEY = 'seagnal_splash_version_v1';

/**
 * 버전 정보로 시작 화면 문구를 만든다.
 * 예: formatSplashVersion({ latestVersion:'1.3.0', latestVersionCode:17, updatedAt:'2026-11-20T12:40:00Z' }) → 'Ver 1.3.0(17) · Updated 2026.11.20'
 *     updatedAt 이 없으면 'Ver 1.3.0(17)' · 버전이 없으면 null
 * @param {{latestVersion?:string, latestVersionCode?:number, updatedAt?:string}} v @returns {string|null}
 */
function formatSplashVersion(v) {
    if (!v || !v.latestVersion) return null;
    let s = 'Ver ' + v.latestVersion + (v.latestVersionCode !== undefined && v.latestVersionCode !== null && v.latestVersionCode !== '' ? '(' + v.latestVersionCode + ')' : '');
    const t = v.updatedAt ? Date.parse(v.updatedAt) : NaN;
    if (!isNaN(t)) s += ' · Updated ' + new Date(t + 9 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, '.'); // 한국 시각 날짜
    return s;
}

(function fillSplashVersion() {
    const el = document.querySelector('.splash-version');
    if (!el) return;
    try {
        const cached = localStorage.getItem(SPLASH_VERSION_CACHE_KEY);
        if (cached) el.textContent = cached;
    } catch (_) { /* 저장소를 못 쓰면 index2.html 의 글자가 그대로 보인다 */ }
    fetch('/api/app-version?_t=' + Date.now(), { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => {
            const text = formatSplashVersion(v);
            if (!text) return;
            el.textContent = text;
            try { localStorage.setItem(SPLASH_VERSION_CACHE_KEY, text); } catch (_) { /* 다음 실행 때 다시 받는다 */ }
        })
        .catch((e) => console.warn('[앱] 시작 화면 버전 줄을 서버에서 못 받아 지난 값으로 둔다:', e && e.message));
})();
