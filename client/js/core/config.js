/**
 * ============================================================================
 * 파일명: js/config.js
 * 역할: 전역 설정(CONFIG), 해역 상수, 윈디 매핑, 해역 분류 체계
 * [연계]
 *  - 사용하는 파일 : 없음 (최하위 상수 정의 — 다른 파일보다 먼저 로드)
 *  - 서버 API      : 없음
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : 다수 feature 공용 (utils·data·render·windy 등이 CONFIG 참조)
 * ============================================================================
 *
 * [설명]
 * 이 파일은 앱 전체에서 사용되는 설정값과 상수 데이터를 정의합니다.
 * - CONFIG: API 엔드포인트, CORS 설정, Mock 데이터 토글
 * - slideDown/slideUp: 아코디언 애니메이션 유틸리티
 * - BUOY_SVG_ICON: 부이 아이콘 SVG (인라인용)
 * - WINDY_URL_MAPPING: 48개 특보구역별 Windy 좌표 URL
 * - ZONE_COORDINATES: WINDY_URL_MAPPING에서 자동 추출한 위경도
 * - ZONE_CLASSIFICATION: 대분류 키워드 기반 해역 분류
 * - SEA_REGIONS: 대분류 → 중분류 2단계 해역 체계
 * - SUB_REGION_ZONES: 중분류 → 소분류(특보구역) 매핑
 * - getSubRegion(), getMainRegion(), getSeaArea(): 구역명 → 분류 변환 함수
 *
 * [로딩 순서] 1번째 (의존성 없음 - 다른 모든 모듈이 이 파일에 의존)
 * ============================================================================
 */

// Configuration
const CONFIG = {
    KMA_HUB_KEY: 'ZKEQU5ukRvGhEFObpBbxVw',

    // API 엔드포인트 (로컬 서버)
    API_BASE: '',  // 로컬 서버 기준 상대 경로 (빈 문자열)
    KMA_API_URL: 'api/warnings', // warnings.json (KMA + AFSO)
    BUOY_API_URL: 'api/buoys',   // buoys.json (sea_obs.php — J타입 baseline 등)
    KMA_BUOY_API_URL: 'api/kma-buoys', // [DEPRECATED 2026-04-25] kma_buoys.json — 갱신 중단, 호환 유지
    // [신규 2026-04-25] marine.kma.go.kr JSON endpoint 캐시 — 풍부 필드 (WP, WO, vs 포함)
    MARINE_BUOY_API_URL:    'api/marine-buoys',     // B타입(해양기상부이)
    MARINE_WH_BUOY_API_URL: 'api/marine-wh-buoys',  // C타입(파고부이) — 한산도 등
    MARINE_LH_API_URL:      'api/marine-lh-buoys',  // L타입(등표)
    MARINE_VS_API_URL:      'api/marine-vs',        // 시정계 — UI 표시 후속, 캐시만
    NOTICE_API_URL: 'api/notice', // notice.json

    // CORS 프록시 설정 - 로컬 서버 사용으로 불필요
    USE_CORS_PROXY: false,
    CORS_PROXIES: [],
    CORS_PROXY: '',
    CORS_TIMEOUT: 5000,

    // 테스트 모드 - true로 설정하면 Mock 데이터 사용
    USE_MOCK_DATA: false
};

// ============================================================================
// 슬라이드 애니메이션 함수
// ============================================================================
function slideDown(element, duration = 300) {
    if (!element || element.style.display === 'block') return;
    if (window.ScreenTransitions && window.ScreenTransitions.fold(element, true)) return;   // 화면 전환 부품이 맡는다(2026-12-26) — PC·「동작 줄이기」면 아래 원래 방식

    element.style.display = 'block';
    element.style.overflow = 'hidden';
    const height = element.scrollHeight;
    element.style.height = '0';
    element.style.opacity = '0';
    element.style.transition = `height ${duration}ms ease, opacity ${duration}ms ease`;

    requestAnimationFrame(() => {
        element.style.height = height + 'px';
        element.style.opacity = '1';
    });

    setTimeout(() => {
        element.style.height = '';
        element.style.overflow = '';
        element.style.transition = '';
    }, duration);
}

/**
 * 아코디언 등에 사용하는 슬라이드-업(접기) 애니메이션.
 * height 를 점진적으로 0 으로 줄인 뒤 display:none 으로 완전히 감춤.
 *
 * @param {HTMLElement} element
 * @param {number=} duration - ms 단위 (기본 300)
 */
function slideUp(element, duration = 300) {
    if (!element || element.style.display === 'none') return;
    if (window.ScreenTransitions && window.ScreenTransitions.fold(element, false)) return;

    element.style.overflow = 'hidden';
    element.style.height = element.scrollHeight + 'px';
    element.style.transition = `height ${duration}ms ease, opacity ${duration}ms ease`;

    requestAnimationFrame(() => {
        element.style.height = '0';
        element.style.opacity = '0';
    });

    setTimeout(() => {
        element.style.display = 'none';
        element.style.height = '';
        element.style.overflow = '';
        element.style.transition = '';
        element.style.opacity = '';
    }, duration);
}

/**
 * 부이 위치를 지도에서 표시
 *
 * [index2 전용 분기]
 *   해양종합정보 탭으로 이동 → 기본맵 강제 전환 → 기상부이 레이어 ON →
 *   부이 좌표로 지도 이동 → showBuoyModal 로 정보 팝업 표출.
 *   __SEAGNAL_PAGE 가드 안쪽이라 index1 에서는 이 블록을 타지 않고
 *   기존(해구기상 탭) 로직 그대로 수행됨.
 */
async function showBuoyLocationOnMap(buoyId) {
    // 부이 좌표 가져오기
    if (typeof BUOY_LOCATIONS === 'undefined' || !BUOY_LOCATIONS[buoyId]) {
        alert('부이 위치 정보를 찾을 수 없습니다.');
        return;
    }

    const buoyInfo = BUOY_LOCATIONS[buoyId];
    const lon = buoyInfo.lon;
    const lat = buoyInfo.lat;

    // ──────────────────────────────────────────────────────────
    // [index2] 해양종합정보 탭 경로
    // ──────────────────────────────────────────────────────────
    if (window.__SEAGNAL_PAGE === 'index2') {
        // ① 해양종합정보 탭으로 전환
        if (typeof window.switchMainTab === 'function') {
            window.switchMainTab('ocean-map-section');
        }
        await new Promise(r => setTimeout(r, 300));

        // ② 기본맵으로 강제 전환 — 피커 안의 rltm 항목 버튼을 JS 로 클릭
        //   (switchBaseLayer 가 외부 노출되지 않아 우회)
        const rltmBtn = document.querySelector('.ocean-basemap-item[data-basemap="rltm"]');
        if (rltmBtn) rltmBtn.click();

        // ③ 기상부이 레이어 ON — 토글 버튼이 비활성 상태일 때만 클릭
        const buoyBtn = document.getElementById('ocean-buoy-toggle-btn');
        if (buoyBtn && !buoyBtn.classList.contains('active')) {
            buoyBtn.click();
        }
        await new Promise(r => setTimeout(r, 150));

        // ④ 지도 이동 (애니메이션 400ms)
        const map = (typeof window.getOceanMap === 'function') ? window.getOceanMap() : null;
        if (map && window.ol) {
            map.getView().animate({
                center: ol.proj.fromLonLat([lon, lat]),
                zoom: 12,
                duration: 400
            });
            await new Promise(r => setTimeout(r, 450));
        }

        // ⑤ 부이 정보 모달 (팝업) — 바텀시트 아님
        if (typeof window.showBuoyModal === 'function') {
            window.showBuoyModal(buoyId, {
                name: buoyInfo.name,
                type: buoyInfo.type || 'B'
            });
        }
        return;
    }

    // ──────────────────────────────────────────────────────────
    // [index1] 기존 동작 — 해구기상 이미지 지도에서 부이 표시
    // ──────────────────────────────────────────────────────────

    console.log(`📍 부이 ${buoyInfo.name} 위치: 경도 ${lon}, 위도 ${lat}`);

    // GPS → 픽셀 좌표 변환
    if (typeof gpsToPixel !== 'function') {
        alert('좌표 변환 함수를 사용할 수 없습니다.');
        return;
    }

    const pixel = gpsToPixel(lon, lat);
    console.log(`📍 픽셀 좌표: X=${pixel.x}, Y=${pixel.y}`);

    // 해구별 기상 탭으로 전환
    // [수정] 서브탭 구조 변경으로 .click() 대신 switchMainTab 직접 호출
    // switchMainTab은 섹션 ID를 받으면 소속 그룹 탭 + 서브탭까지 자동 활성화
    if (typeof window.switchMainTab === 'function') {
        window.switchMainTab('sea-zone-section');
    }

    // 탭 전환 대기
    await new Promise(r => setTimeout(r, 300));

    // ⭐ 지도가 초기화되지 않았으면 초기화 후 대기
    if (typeof window.initSeaZoneMap === 'function' && !document.getElementById('map-wrapper')) {
        console.log('📍 지도 초기화 중...');
        window.initSeaZoneMap();
        // 이미지 로드 대기 (최대 2초)
        for (let i = 0; i < 20; i++) {
            await new Promise(r => setTimeout(r, 100));
            if (document.getElementById('map-wrapper')?.style.opacity === '1') break;
        }
    }

    // 추가 대기 (지도 렌더링 완료)
    await new Promise(r => setTimeout(r, 200));

    // ⭐ 부드러운 애니메이션으로 줌 및 이동
    if (typeof zoomToPixelWithMarkerAnimated === 'function') {
        zoomToPixelWithMarkerAnimated(pixel.x, pixel.y, 4.5, buoyId, buoyInfo.name);
    } else if (typeof zoomToPixelWithMarker === 'function') {
        // 기존 방식 (애니메이션 없이)
        zoomToPixelWithMarker(pixel.x, pixel.y, false, 4.5);
        // 부이 아이콘에 파란 글로우 효과 표시
        setTimeout(() => {
            showBlinkingMarker(pixel.x, pixel.y, buoyInfo.name, buoyId);
        }, 500);
    }
}

/**
 * 부이 아이콘 주변에 파란 글로우 효과 (전역 변수 상태 관리)
 */
function showBlinkingMarker(pixelX, pixelY, name, buoyId) {
    // CSS 애니메이션 스타일 추가
    if (!document.getElementById('buoy-highlight-style')) {
        const style = document.createElement('style');
        style.id = 'buoy-highlight-style';
        style.textContent = `
            .buoy-marker.highlighted {
                z-index: 2000 !important; /* 항상 맨 위 */
                animation: buoyBounce 1s ease-in-out infinite; /* 콩콩 뛰는 효과 */
            }

            @keyframes buoyBounce {
                0%, 100% { 
                    transform: translate(-50%, -100%) scale(1); 
                }
                50% { 
                    transform: translate(-50%, -100%) scale(1.6); /* 1.6배 확대 */
                }
            }
        `;
        document.head.appendChild(style);
    }

    // 전역 상태 설정
    window.highlightedBuoyId = buoyId;
    console.log(`📍 부이 하이라이트 설정: ${buoyId}`);

    // 즉시 업데이트하여 클래스 적용
    if (typeof updateBuoyVisibility === 'function') {
        updateBuoyVisibility();
    }

    // 5초 후 하이라이트 제거
    setTimeout(() => {
        if (window.highlightedBuoyId === buoyId) {
            window.highlightedBuoyId = null;
            if (typeof updateBuoyVisibility === 'function') {
                updateBuoyVisibility();
            }
        }
    }, 5000);
}

window.showBuoyLocationOnMap = showBuoyLocationOnMap;

// ============================================================================
// 특보구역별 윈디 URL 매핑
// ============================================================================
// 부이 SVG 아이콘 (seaZones.js와 동일한 디자인, 인라인용)
const BUOY_SVG_ICON = `
<svg width="18" height="22" viewBox="15 0 70 100" xmlns="http://www.w3.org/2000/svg" style="vertical-align: -6px; margin-right: -2px;">
    <g>
        <path d="M20 70 Q 50 85 80 70 L 80 60 L 20 60 Z" fill="#FDD835" stroke="#000" stroke-width="3"/>
        <ellipse cx="50" cy="60" rx="30" ry="10" fill="#FFEB3B" stroke="#000" stroke-width="2"/>
        <rect x="45" y="30" width="10" height="30" fill="#FBC02D" stroke="#000" stroke-width="2"/>
        <rect x="40" y="30" width="20" height="5" fill="#F57F17" stroke="#000" stroke-width="2"/>
        <circle cx="50" cy="25" r="5" fill="#F44336" stroke="#000" stroke-width="2"/>
        <path d="M50 25 L 60 15 M 50 25 L 40 15" stroke="#000" stroke-width="2"/>
        <rect x="25" y="50" width="12" height="8" fill="#1E88E5" stroke="#000" stroke-width="1" transform="rotate(-10 25 50)"/>
        <rect x="63" y="50" width="12" height="8" fill="#1E88E5" stroke="#000" stroke-width="1" transform="rotate(10 63 50)"/>
    </g>
</svg>`;

const WINDY_URL_MAPPING = {
    // 제주도 (8개)
    '제주도서부앞바다': 'https://www.windy.com/?33.290,126.080,10',
    '제주도북부앞바다': 'https://www.windy.com/?33.630,126.480,10',
    '제주도동부앞바다': 'https://www.windy.com/?33.520,127.020,10',
    '제주도남부앞바다': 'https://www.windy.com/?33.180,126.580,10',
    '제주도남서쪽안쪽먼바다': 'https://www.windy.com/?32.960,125.600,8',
    '제주도남동쪽안쪽먼바다': 'https://www.windy.com/?32.750,127.050,8',
    // [구역 분할 2026-12-05] 옛 제주도남쪽바깥먼바다 → 두 구역(새 경계 무게중심 · 사용자 확인 「그대로 진행」)
    '제주도남서쪽바깥먼바다': 'https://www.windy.com/?31.887,124.513,8',
    '제주도남동쪽바깥먼바다': 'https://www.windy.com/?31.724,127.096,8',

    // 서해중부 (8개)
    '인천·경기북부앞바다': 'https://www.windy.com/?37.830,125.540,10',
    '인천·경기남부앞바다': 'https://www.windy.com/?37.350,125.970,10',
    '충남북부앞바다': 'https://www.windy.com/?36.730,126.050,10',
    '충남남부앞바다': 'https://www.windy.com/?36.200,126.370,10',
    // [구역 개편2 2026-12-05] 옛 서해중부안쪽·바깥 → 북쪽·남쪽 네 구역(새 경계 무게중심 · 사용자 확인 「그대로 진행」)
    '서해중부북쪽안쪽먼바다': 'https://www.windy.com/?37.326,124.907,8',
    '서해중부북쪽바깥먼바다': 'https://www.windy.com/?37.380,123.517,8',
    '서해중부남쪽안쪽먼바다': 'https://www.windy.com/?36.412,125.432,8',
    '서해중부남쪽바깥먼바다': 'https://www.windy.com/?36.402,123.758,8',

    // 서해남부 (9개)
    '서해남부북쪽바깥먼바다': 'https://www.windy.com/?35.810,123.690,8',
    '서해남부북쪽안쪽먼바다': 'https://www.windy.com/?35.700,125.270,8',
    '전북북부앞바다': 'https://www.windy.com/?36.030,126.480,10',
    '전북남부앞바다': 'https://www.windy.com/?35.760,126.340,10',
    '전남북부서해앞바다': 'https://www.windy.com/?35.500,126.200,10',
    '전남중부서해앞바다': 'https://www.windy.com/?35.040,126.070,10',
    '서해남부남쪽바깥먼바다': 'https://www.windy.com/?33.950,123.560,8',
    '서해남부남쪽안쪽먼바다': 'https://www.windy.com/?34.560,125.110,8',
    '전남남부서해앞바다': 'https://www.windy.com/?34.870,126.250,10',

    // 남해서부 (4개)
    '남해서부서쪽먼바다': 'https://www.windy.com/?34.080,126.250,8',
    '전남서부남해앞바다': 'https://www.windy.com/?34.300,126.760,10',
    '전남동부남해앞바다': 'https://www.windy.com/?34.500,127.460,10',
    '남해서부동쪽먼바다': 'https://www.windy.com/?34.300,127.580,8',

    // 남해동부 (8개)
    // [구역 개편2 2026-12-05] 안쪽은 넓이가 줄었다 — 옛 좌표(34.080,128.900)는 새 경계로 보면 중간먼바다 안이라 바꿨다
    '남해동부안쪽먼바다': 'https://www.windy.com/?34.508,128.482,8',
    '남해동부중간먼바다': 'https://www.windy.com/?33.804,128.874,8',
    '경남서부남해앞바다': 'https://www.windy.com/?34.580,128.170,10',
    '거제시동부앞바다': 'https://www.windy.com/?35.000,128.700,10',
    '경남중부남해앞바다': 'https://www.windy.com/?35.100,128.580,10',
    '부산앞바다': 'https://www.windy.com/?35.100,129.080,10',
    '울산앞바다': 'https://www.windy.com/?35.780,129.460,10',
    '남해동부바깥먼바다': 'https://www.windy.com/?33.200,130.540,8',

    // 동해남부 (6개)
    '동해남부남쪽안쪽먼바다': 'https://www.windy.com/?35.410,130.250,8',
    '동해남부남쪽바깥먼바다': 'https://www.windy.com/?34.500,131.270,8',
    '경북남부앞바다': 'https://www.windy.com/?36.000,129.620,10',
    '경북북부앞바다': 'https://www.windy.com/?36.750,129.520,10',
    '동해남부북쪽안쪽먼바다': 'https://www.windy.com/?36.160,130.410,8',
    '동해남부북쪽바깥먼바다': 'https://www.windy.com/?36.140,131.570,8',

    // 동해중부 (5개)
    '강원남부앞바다': 'https://www.windy.com/?37.390,129.360,10',
    '강원중부앞바다': 'https://www.windy.com/?37.790,129.070,10',
    '강원북부앞바다': 'https://www.windy.com/?38.360,128.660,10',
    '동해중부안쪽먼바다': 'https://www.windy.com/?37.960,129.870,8',
    '동해중부바깥먼바다': 'https://www.windy.com/?38.080,131.340,8'
};

// WINDY_URL_MAPPING에서 소해구별 좌표 자동 추출
const ZONE_COORDINATES = {};
for (const [zoneName, url] of Object.entries(WINDY_URL_MAPPING)) {
    const match = url.match(/\?(\d+\.?\d*),(\d+\.?\d*),/);
    if (match) {
        ZONE_COORDINATES[zoneName] = {
            lat: parseFloat(match[1]),
            lon: parseFloat(match[2])
        };
    }
}

// Windy 임베드 URL 생성 함수
function getWindyEmbedUrl(zoneName) {
    const url = WINDY_URL_MAPPING[zoneName];
    if (!url) return null;

    // URL에서 좌표와 줌 추출: https://www.windy.com/?lat,lon,zoom
    const match = url.match(/\?(\d+\.?\d*),(\d+\.?\d*),(\d+)/);
    if (!match) return null;

    const [, lat, lon, zoom] = match;
    return `https://embed.windy.com/embed2.html?lat=${lat}&lon=${lon}&zoom=${zoom}&level=surface&overlay=wind&product=ecmwf&menu=&message=true&marker=&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=m%2Fs&metricTemp=%C2%B0C&radarRange=-1`;
}
// ----------------------------------------------------------------------------
// Constants & Mappings
// ----------------------------------------------------------------------------

// 해역 분류 키워드 (기존 호환용 - 대분류 매칭)
const ZONE_CLASSIFICATION = {
    '동해': [
        '동해', '울릉도', '독도',
        '강원북부', '강원중부', '강원남부',  // 강원 앞바다
        '경북북부', '경북남부',  // 경북 앞바다
        '울산'  // 울산앞바다
    ],
    '서해': [
        '서해',
        '인천', '경기',  // 인천·경기 앞바다
        '충남',  // 충남북부/남부앞바다
        '전북',  // 전북북부/남부앞바다
        '전남북부서해', '전남중부서해', '전남남부서해'  // 전남 서해쪽
    ],
    '남해': [
        '남해',
        '부산', '거제', '경남',  // 부산, 거제, 경남 앞바다
        '전남서부남해', '전남동부남해'  // 전남 남해쪽
    ],
    '제주': [
        '제주', '추자도', '마라도', '가파도', '우도'
    ]
};

// ============================================================================
// 2단계 해역 분류 체계 (대분류 → 중분류 → 해역)
// ============================================================================

// 대분류 → 중분류 매핑
const SEA_REGIONS = {
    '동해': {
        subRegions: ['동해남부해상', '동해중부해상'],
        icon: '🌅',
        displayName: '동해 해역'
    },
    '서해': {
        subRegions: ['서해중부해상', '서해남부해상'],
        icon: '🌊',
        displayName: '서해 해역'
    },
    '남해': {
        subRegions: ['남해동부해상', '남해서부해상'],
        icon: '🏖️',
        displayName: '남해 해역'
    },
    '제주': {
        subRegions: ['제주해역'],
        icon: '🍊',
        displayName: '제주 해역'
    }
};

// 중분류 → 해역 목록 (메인 해역만, 연안바다/평수구역 제외)
const SUB_REGION_ZONES = {
    '동해남부해상': [
        '울산앞바다',
        '경북남부앞바다',
        '경북북부앞바다',
        '동해남부남쪽안쪽먼바다',
        '동해남부남쪽바깥먼바다',
        '동해남부북쪽안쪽먼바다',
        '동해남부북쪽바깥먼바다'
    ],
    '동해중부해상': [
        '강원북부앞바다',
        '강원중부앞바다',
        '강원남부앞바다',
        '동해중부안쪽먼바다',
        '동해중부바깥먼바다'
    ],
    '서해중부해상': [
        '인천·경기북부앞바다',
        '인천·경기남부앞바다',
        '충남북부앞바다',
        '충남남부앞바다',
        // [구역 개편2 2026-11-28] 서해중부 먼바다 2 → 4(기상청 2026-11-26 시행). 옛 두 이름의 저장값은 core/zone_split.js 가 새 이름으로 옮긴다.
        '서해중부북쪽안쪽먼바다',
        '서해중부북쪽바깥먼바다',
        '서해중부남쪽안쪽먼바다',
        '서해중부남쪽바깥먼바다'
    ],
    '서해남부해상': [
        '전북북부앞바다',
        '전북남부앞바다',
        '전남북부서해앞바다',
        '전남중부서해앞바다',
        '전남남부서해앞바다',
        '서해남부북쪽안쪽먼바다',
        '서해남부북쪽바깥먼바다',
        '서해남부남쪽안쪽먼바다',
        '서해남부남쪽바깥먼바다'
    ],
    '남해동부해상': [
        '부산앞바다',
        '경남서부남해앞바다',
        '경남중부남해앞바다',
        '거제시동부앞바다',
        '남해동부안쪽먼바다',
        '남해동부중간먼바다',   // [구역 개편2 2026-11-28] 새로 생김(옛 안쪽의 남쪽). 옛 안쪽을 켜 둔 기기는 core/zone_split.js 가 한 번 같이 켠다.
        '남해동부바깥먼바다'
    ],
    '남해서부해상': [
        '전남서부남해앞바다',
        '전남동부남해앞바다',
        '남해서부서쪽먼바다',
        '남해서부동쪽먼바다'
    ],
    // [구역 분할] 전환(서버가 정한다 — core/zone_split.js) 뒤 「제주도남쪽바깥먼바다」 자리에 남서쪽·남동쪽바깥먼바다 둘(core/zone_split.js — 사용자 확정).
    //   이 목록을 설정 관심해역·⚙ 관심해역 지도·기상현황 카드·관리자(수동 특보 입력·직접 발송·구독자 통계)가 모두 따른다.
    '제주해역': (window.ZoneSplit ? window.ZoneSplit.splitNames : function (a) { return a; })([   // zone_split.js 가 없으면(옛 HTML 과 섞인 한 번) 종전 목록
        '제주도북부앞바다',
        '제주도남부앞바다',
        '제주도동부앞바다',
        '제주도서부앞바다',
        '제주도남서쪽안쪽먼바다',
        '제주도남동쪽안쪽먼바다',
        '제주도남쪽바깥먼바다'
    ])
};

// 특보 구역명 → 중분류 찾기
function getSubRegion(zoneName) {
    if (!zoneName) return null;

    // 연안바다/평수구역은 상위 해역으로 처리 (중 앞부분만 추출)
    const cleanName = zoneName.replace(/중.*(연안바다|평수구역).*$/, '');

    for (const [subRegion, zones] of Object.entries(SUB_REGION_ZONES)) {
        if (zones.some(zone => cleanName.includes(zone) || zone.includes(cleanName) || cleanName === zone)) {
            return subRegion;
        }
    }

    // 키워드 기반 폴백 매칭
    if (zoneName.includes('울산') || zoneName.includes('경북') ||
        (zoneName.includes('동해') && (zoneName.includes('남부') || zoneName.includes('남쪽')))) {
        return '동해남부해상';
    }
    if (zoneName.includes('강원') || zoneName.includes('울릉') || zoneName.includes('독도') ||
        (zoneName.includes('동해') && (zoneName.includes('중부') || zoneName.includes('바깥')))) {
        return '동해중부해상';
    }
    if (zoneName.includes('인천') || zoneName.includes('경기') || zoneName.includes('충남') ||
        (zoneName.includes('서해') && zoneName.includes('중부'))) {
        return '서해중부해상';
    }
    if (zoneName.includes('전북') ||
        (zoneName.includes('전남') && zoneName.includes('서해')) ||
        (zoneName.includes('서해') && zoneName.includes('남부'))) {
        return '서해남부해상';
    }
    if (zoneName.includes('부산') || zoneName.includes('거제') || zoneName.includes('경남') ||
        (zoneName.includes('남해') && zoneName.includes('동부'))) {
        return '남해동부해상';
    }
    if ((zoneName.includes('전남') && zoneName.includes('남해')) ||
        (zoneName.includes('남해') && zoneName.includes('서부'))) {
        return '남해서부해상';
    }
    if (zoneName.includes('제주') || zoneName.includes('추자')) {
        return '제주해역';
    }

    return null;
}

// 중분류 → 대분류 찾기
function getMainRegion(subRegion) {
    for (const [main, data] of Object.entries(SEA_REGIONS)) {
        if (data.subRegions.includes(subRegion)) {
            return main;
        }
    }
    return '기타';
}

// 소분류 존 → 지방기상청 코드 매핑
const ZONE_TO_OFFICE = {
    // 강원 → 강원지방기상청(105)
    '강원북부앞바다': '105',
    '강원중부앞바다': '105',
    '강원남부앞바다': '105',
    // 경북, 울산 → 대구지방기상청(143)
    '경북북부앞바다': '143',
    '경북남부앞바다': '143',
    '울산앞바다': '143',
    // 부산, 경남, 거제 → 부산지방기상청(159)
    '부산앞바다': '159',
    '경남서부남해앞바다': '159',
    '경남중부남해앞바다': '159',
    '거제시동부앞바다': '159',
    // 인천·경기 → 수도권기상청(109)
    '인천·경기북부앞바다': '109',
    '인천·경기남부앞바다': '109',
    // 충남 → 대전지방기상청(133)
    '충남북부앞바다': '133',
    '충남남부앞바다': '133',
    // 전북, 전남 → 광주지방기상청(156)
    '전북북부앞바다': '156',
    '전북남부앞바다': '156',
    '전남북부서해앞바다': '156',
    '전남중부서해앞바다': '156',
    '전남남부서해앞바다': '156',
    '전남서부남해앞바다': '156',
    '전남동부남해앞바다': '156',
    // 제주 → 제주지방기상청(184)
    '제주도북부앞바다': '184',
    '제주도남부앞바다': '184',
    '제주도동부앞바다': '184',
    '제주도서부앞바다': '184',
    // 먼바다 → 해역명 기준
    '동해중부안쪽먼바다': '105',
    '동해중부바깥먼바다': '105',
    '동해남부남쪽안쪽먼바다': '159',
    '동해남부남쪽바깥먼바다': '159',
    '동해남부북쪽안쪽먼바다': '105',
    '동해남부북쪽바깥먼바다': '105',
    '서해중부안쪽먼바다': '109',
    '서해중부바깥먼바다': '109',
    '서해중부북쪽안쪽먼바다': '109',   // 2026-11-28 구역 개편2 — 수도권청 단기예보 PDF 의 새 네 줄
    '서해중부북쪽바깥먼바다': '109',
    '서해중부남쪽안쪽먼바다': '109',
    '서해중부남쪽바깥먼바다': '109',
    '서해남부북쪽안쪽먼바다': '156',
    '서해남부북쪽바깥먼바다': '156',
    '서해남부남쪽안쪽먼바다': '156',
    '서해남부남쪽바깥먼바다': '156',
    '남해동부안쪽먼바다': '159',
    '남해동부중간먼바다': '159',   // 2026-11-28 구역 개편2 — 부산청 단기예보 PDF 「중간먼바다」 줄
    '남해동부바깥먼바다': '159',
    '남해서부서쪽먼바다': '156',
    '남해서부동쪽먼바다': '156',
    '제주도남서쪽안쪽먼바다': '184',
    '제주도남동쪽안쪽먼바다': '184',
    '제주도남쪽바깥먼바다': '184',
    '제주도남서쪽바깥먼바다': '184',   // 2026-11-26 구역 분할 — 옛 이름과 함께 둔다(전환 전에는 쓰이지 않는다)
    '제주도남동쪽바깥먼바다': '184',
};

// 지방기상청 정보
const REGIONAL_OFFICES = {
    '109': { name: '수도권기상청' },
    '159': { name: '부산지방기상청' },
    '156': { name: '광주지방기상청' },
    '105': { name: '강원지방기상청' },
    '133': { name: '대전지방기상청' },
    '143': { name: '대구지방기상청' },
    '184': { name: '제주지방기상청' },
};

/**
 * 사용자 관심해역 설정에서 해당하는 지방청 코드 목록을 반환
 * @param {Object} settings - UserSettings.settings 객체
 * @returns {string[]} 지방청 코드 배열 (중복 제거)
 */
function getRelevantOffices(settings) {
    if (!settings || Object.keys(settings).length === 0) {
        // 설정이 없으면 모든 지방청
        return Object.keys(REGIONAL_OFFICES);
    }
    return Object.keys(countZonesByOffice(settings));
}

/**
 * 관심해역으로 켜 둔 구역이 지방청마다 몇 개인지 센다.
 *
 * 예: 동해만 켜면 { '159': 5, '105': 4, '143': 3 } 처럼 나온다.
 *
 * @param {Object} settings - UserSettings.settings 객체
 * @returns {Object} { 지방청코드: 구역수 } — 한 구역도 없는 지방청은 아예 없다
 * [연계] getRelevantOffices()(관할 지방청 목록) · getTopOffice()(가장 많은 곳 하나)
 *        보이는지 판단하는 규칙(구역·중분류·대분류)은 여기 한 군데에만 둔다.
 */
function countZonesByOffice(settings) {
    const count = {};

    // 모든 소분류 존을 순회하며 visible인 것만 지방청 매핑
    for (const [subRegion, zones] of Object.entries(SUB_REGION_ZONES)) {
        for (const zone of zones) {
            // 존이 visible인지 확인
            if (settings[zone] === false) continue;

            // 상위 중분류도 확인
            const mainRegion = getMainRegion(subRegion);
            if (mainRegion && settings[mainRegion] === false) continue;
            if (mainRegion !== '제주' && settings[subRegion] === false) continue;

            // 매핑된 지방청 세기
            const officeCode = ZONE_TO_OFFICE[zone];
            if (officeCode) count[officeCode] = (count[officeCode] || 0) + 1;
        }
    }

    return count;
}

/**
 * 관심해역으로 켜 둔 구역이 **가장 많은 지방청 하나**를 돌려준다.
 *
 * 왜 하나인가? (사용자 확정 2026-09-27)
 *   관할하는 지방청을 모두 보여주면 동해만 골라도 부산·강원·대구 셋이 떠서, 정작
 *   내 바다와 먼 지방청 글까지 읽어야 했다. *"관심해역이 가장 많은 지방청 하나로
 *   하고자해"* → 기상 전망은 그 한 곳만 보여준다.
 *
 * @param {Object} settings - UserSettings.settings 객체
 * @returns {string[]} 지방청 코드 한 개짜리 배열. 관심해역을 아직 안 고른 상태면
 *          판단 근거가 없으므로 **모든 지방청**을 그대로 돌려준다(종전과 같다).
 * [연계] marine_forecast.js 의 getRelevantOfficeCodes() · 지방청 설정 패널의 현재 상태
 */
function getTopOffice(settings) {
    if (!settings || Object.keys(settings).length === 0) {
        return Object.keys(REGIONAL_OFFICES);
    }

    const count = countZonesByOffice(settings);
    let top = null;
    let best = 0;
    // 같은 수면 화면에 나오는 차례(REGIONAL_OFFICES 적힌 순서)가 앞선 곳을 쓴다 —
    //   무엇이 뽑힐지 사람이 예측할 수 있어야 한다.
    for (const code of Object.keys(REGIONAL_OFFICES)) {
        if ((count[code] || 0) > best) {
            best = count[code];
            top = code;
        }
    }
    return top ? [top] : [];
}

// 기존 호환용: 구역명 → 대분류 (동해/서해/남해/제주)
function getSeaArea(zoneName) {
    const subRegion = getSubRegion(zoneName);
    if (subRegion) {
        return getMainRegion(subRegion);
    }

    // 기존 ZONE_CLASSIFICATION 폴백
    for (const [sea, keywords] of Object.entries(ZONE_CLASSIFICATION)) {
        if (keywords.some(kw => zoneName.includes(kw))) {
            return sea;
        }
    }
    return '기타';
}

