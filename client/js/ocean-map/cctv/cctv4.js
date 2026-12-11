// ====================================================================
// cctv4.js — 클릭 핸들러 + 모달 팝업 표시/닫기 + 즐겨찾기 토글
//
// [역할]
//   1. 지도 마커 클릭 이벤트를 처리합니다.
//   2. 모달 방식(화면 중앙 고정)으로 CCTV 영상 팝업을 표시합니다.
//   3. 제공기관(providerKey)에 따라 영상 표출 방식을 분기합니다.
//      - KBS(iframe): KBS cctvShare 페이지를 iframe으로 임베드
//      - 거제시(hls):  HLS 스트림을 HLS.js video 엘리먼트로 직접 재생
//      - 기상청 해상·교량(kma): 창을 열 때 기상청(marine.kma.go.kr)에서 가장 최근 사진 한 장(_initKmaPhoto, 2026-12-09)
//      - 제주·옹진(hls, 우리 서버 중계 routes/cctv_relay.js): 안 되면 새 창 안내(_showRelayNotice, 2026-12-09) · 해양조사원: 실시간 영상(_initKhoaLive) → 안 되면 사진
//   4. 팝업 헤더 링크 버튼을 제공기관별로 동적 생성합니다.
//   5. 팝업 닫을 때 iframe src 또는 HLS 인스턴스를 즉시 해제합니다.
//
// [팝업 UI 구조 — KBS]
//   ┌──────────────────────────────────────────────────┐
//   │ 📹 가거도 ★  KBS재난포털↗   [✕]                 │
//   │    전남 신안 가거도          CCTV더보기↗          │
//   ├──────────────────────────────────────────────────┤
//   │   <iframe: KBS cctvShare 페이지>                  │
//   │   (상단 타이틀 + 하단 버튼은 CSS 클리핑으로 숨김)  │
//   └──────────────────────────────────────────────────┘
//
// [팝업 UI 구조 — 거제시(HLS)]
//   ┌──────────────────────────────────────────────────┐
//   │ 📹 견내량 ★  거제시CCTV↗    [✕]                 │
//   │    경남 거제 사등면 덕호리                         │
//   ├──────────────────────────────────────────────────┤
//   │   <video: HLS.js로 직접 스트림 재생>               │
//   └──────────────────────────────────────────────────┘
//
// [연계]
//   - cctv1.js CCTV_PROVIDERS         — 제공기관 type·links 조회
//   - cctv2.js cctvMap                — 클릭 이벤트 등록 대상
//   - cctv3.js ol.Feature 속성        — cctvId, name, subtitle, providerKey,
//                                        shareUrl, streamUrl
//   - cctv6.js CctvFavorites          — 즐겨찾기 추가/제거/확인
//   - index.html #cctv-modal-backdrop — 모달 배경 딤처리 DOM
//   - backbutton.js PopupStack        — 뒤로가기로 팝업 닫기 지원
//   - HLS.js (CDN)                    — HLS 스트림 재생 라이브러리
//   - 기상청 API(marine.kma.go.kr)    — /mmis_marine_api/v1/kma/obs/vs/cctv/img · /kma/svc/bridge-cctv/list (로그인 필요 없음)
// ====================================================================

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 현재 열린 팝업의 데이터 (즐겨찾기 토글에 사용)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * 현재 열려 있는 팝업의 CCTV 데이터를 전역으로 보관합니다.
 *
 * [보관하는 이유]
 *   즐겨찾기 별 버튼의 onclick="toggleCctvFavorite()"에서
 *   cctvId, name, providerKey 등을 별도 인자 없이 참조하기 위함입니다.
 *   팝업이 닫히면 null로 초기화됩니다.
 */
let _currentCctvData = null;

/** 연안침식(coastal) 이미지 자동 갱신 타이머 ID */
let _cctvImageRefreshTimer = null;

/**
 * CCTV 팝업이 마지막으로 열린(display:flex) 시각(ms).
 * [버그수정] 터치 합성 click 관통 가드용 — 팝업이 열린 직후 같은 탭의 native
 *   click 이 전체화면 오버레이(.cctv-modal-overlay onclick=closeCctvPopup)에
 *   떨어져 팝업이 즉시 닫히는 문제를 막기 위해, 열린 지 일정 시간 이내의
 *   닫기 요청은 무시한다. (부이 모달 backdrop pointer-events 가드와 동일 취지)
 */
let _cctvPopupOpenedAt = 0;

/** 해무 CCTV 슬라이드 인덱스 (0 = 가장 오래된 이미지) */
let _seafogSlideIndex = 0;

/** 해무 CCTV 이미지 배열 [{ imgDt, uri }, ...] */
let _seafogSlides = [];

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 클릭 이벤트 핸들러
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * 지도 클릭 시 호출됩니다.
 *
 * [동작]
 *   - 클릭 위치에 CCTV 마커가 있으면 → showCctvPopup() 호출
 *   - 마커가 없는 빈 지도를 클릭하면 → closeCctvPopup() 호출
 *
 * [연계]
 *   - cctv2.js initCctvMap() — cctvMap.on('singleclick', handleCctvMapClick)으로 등록
 *
 * @param {ol.MapBrowserEvent} event — OpenLayers 클릭 이벤트 객체
 */
function handleCctvMapClick(event) {
    const feature = cctvMap.forEachFeatureAtPixel(event.pixel, function (f) {
        return f;
    });

    if (!feature) {
        // 빈 지도 클릭: 팝업 닫기
        closeCctvPopup();
        return;
    }

    // ── 클러스터 처리: feature.get('features')로 내부 Feature 배열 추출 ──
    const clusterFeatures = feature.get('features');

    if (clusterFeatures && clusterFeatures.length > 1) {
        // 클러스터 클릭: 클러스터 내 모든 마커가 보이도록 줌 인
        const extent = ol.extent.createEmpty();
        clusterFeatures.forEach(function (f) {
            ol.extent.extend(extent, f.getGeometry().getExtent());
        });
        cctvMap.getView().fit(extent, {
            duration: 500,
            padding: [80, 80, 80, 80],
            maxZoom: 18
        });
        return;
    }

    // ── 개별 마커 클릭: 클러스터 래퍼에서 내부 Feature 꺼내기 ──
    const innerFeature = (clusterFeatures && clusterFeatures.length === 1)
        ? clusterFeatures[0]
        : feature;

    if (innerFeature && innerFeature.get('cctvId')) {
        // Feature 좌표에서 경위도 추출 (EPSG:3857 → WGS84)
        const coords = ol.proj.toLonLat(innerFeature.getGeometry().getCoordinates());

        // 마커 클릭: 해당 CCTV 팝업 표시
        showCctvPopup({
            cctvId:       innerFeature.get('cctvId'),
            name:         innerFeature.get('name'),
            subtitle:     innerFeature.get('subtitle'),
            providerKey:  innerFeature.get('providerKey'),
            providerName: innerFeature.get('providerName'),
            shareUrl:     innerFeature.get('shareUrl'),
            streamUrl:    innerFeature.get('streamUrl'),
            cnt:          innerFeature.get('cnt')         || '1',
            sensorName:   innerFeature.get('sensorName')  || null,
            cameraCount:  innerFeature.get('cameraCount') || 1,
            // obsName: 해무 CCTV 전용 — 서버 API 쿼리에 사용 (/api/seafog-cctv?obs=...)
            obsName:      innerFeature.get('obsName')     || null,
            lng:          coords[0],
            lat:          coords[1]
        });
    } else {
        // Feature이지만 CCTV 속성 없음: 팝업 닫기
        closeCctvPopup();
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 팝업 표시 (모달 방식)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * CCTV 영상 팝업을 화면 중앙 모달로 표시합니다.
 *
 * [영상 표출 방식 분기]
 *   data.streamUrl 존재 → HLS 스트림 (거제시 등 지자체)
 *     → <video> 엘리먼트 + HLS.js 로 직접 재생
 *   data.shareUrl 존재  → 공유 페이지 iframe (KBS)
 *     → <iframe src="..."> 임베드
 *     → CSS 클리핑으로 KBS 내부 타이틀·하단 버튼 숨김
 *
 * [헤더 링크 버튼 동적 생성]
 *   CCTV_PROVIDERS[data.providerKey].links 배열을 순회하여
 *   제공기관마다 다른 외부 링크 버튼을 자동 생성합니다.
 *   예) KBS: [KBS재난포털↗][CCTV더보기↗]
 *       거제시: [거제시 CCTV↗]
 *
 * [연계]
 *   - handleCctvMapClick() — 마커 클릭 시 호출
 *   - cctv6.js CctvFavorites.has() — 즐겨찾기 등록 여부 확인 (별 버튼 상태)
 *   - closeCctvPopup()     — 닫기 버튼 / 배경 클릭 시 호출
 *   - _initCctvHlsPlayer() — HLS 방식일 때 innerHTML 설정 후 호출
 *
 * @param {Object} data — { cctvId, name, subtitle, providerKey, providerName, shareUrl, streamUrl }
 */
function showCctvPopup(data) {
    const backdrop = document.getElementById('cctv-modal-backdrop');
    if (!backdrop) return;

    // 현재 팝업 데이터를 전역에 저장 (즐겨찾기 토글 시 사용)
    _currentCctvData = data;

    // 즐겨찾기 등록 여부에 따라 별 버튼 상태 결정
    const isFav    = window.CctvFavorites && CctvFavorites.has(data.cctvId);
    const favIcon  = isFav ? 'fa-solid fa-star'  : 'fa-regular fa-star';
    const favColor = isFav ? '#fbbf24'            : 'rgba(255,255,255,0.6)';
    const favTitle = isFav ? '즐겨찾기 해제'       : '즐겨찾기 추가';

    // ── 제공기관별 헤더 링크 버튼 동적 생성 ──────────────────────────
    // CCTV_PROVIDERS[key].links 배열을 HTML 버튼으로 변환
    // KBS    → [KBS재난포털↗] [CCTV더보기↗]
    // 거제시 → [거제시 CCTV↗]
    const provider  = window.CCTV_PROVIDERS ? window.CCTV_PROVIDERS[data.providerKey] : null;
    const links     = provider ? (provider.links || []) : [];

    // 영상(hls) 기관인데 영상 주소가 없다 = 그 기관이 예전엔 새 창 방식일 때 저장한 즐겨찾기(2026-12-09 옹진·제주를 중계로 바꿈).
    // 지금 목록에 같은 cctvId 가 있으면 그 영상 주소로 연다. 없으면(옹진 옛 번호) 아래 hls 안내 분기가 「목록이 바뀌었다」고 알린다.
    if (provider && provider.type === 'hls' && !data.streamUrl && typeof provider.streamUrl === 'function') {
        const same = (provider.items || []).find(function (it) { return String(it.cctvId) === String(data.cctvId); });
        if (same) data.streamUrl = provider.streamUrl(same.cctvId);
    }
    // 해양조사원: 관측소 코드가 있으면 실시간 영상을 먼저 튼다(2026-12-09) — 없으면 예전처럼 사진.
    const khoaItem = (provider && provider.type === 'seafog' && provider.liveApi)
        ? (provider.items || []).find(function (it) { return it.cctvId === data.cctvId && (it.khoaCode || it.khoaPath); }) : null;
    const linksHtml = links.map(function (l) {
        const orgLine = l.org
            ? `<span class="cctv-link-org">${l.org}</span>`
            : '';
        return `<a class="cctv-action-btn${l.org ? ' cctv-action-btn--two-line' : ''}"
                   href="${l.url}"
                   target="_blank" rel="noopener noreferrer"
                   title="${l.org ? l.org + ' ' : ''}${l.label}">
                    ${orgLine}
                    <span class="cctv-link-label">
                        ${l.label}
                        <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:0.65rem;"></i>
                    </span>
                </a>`;
    }).join('');

    // image 타입(연안침식)일 때 헤더 중앙에 표시할 안내 박스
    const imageNoticeHtml = (provider && provider.type === 'image')
        ? `<div class="cctv-image-notice">
               이미지로 제공되며<br>3초마다 자동 새로고침됩니다
           </div>`
        : '';

    // ── 멈춘 사진 안내 줄 (2026-12-07 사용자 결정 ③) ─────────────────────
    // 「금지 표시는 유지하고, 눌렀을 때 창에 ○월 ○일에 멈춘 사진입니다 안내」 — 사진은 뜨지만 지금 바다가 아니다.
    // 멈춘 시각은 서버 점검(services/cctv_status.js → /api/cctv-status stale)이 준다. ocean_cctv.js 가 없는 화면(index1)에선 안 뜬다.
    const staleIso = (typeof window.cctvStaleSince === 'function') ? window.cctvStaleSince(data.providerKey, data.cctvId) : null;
    const staleHtml = staleIso
        ? `<div class="cctv-stale-notice"><i class="fa-solid fa-triangle-exclamation"></i>${_fmtCctvStaleTime(staleIso)}에 멈춘 사진입니다</div>`
        : '';

    // ── 영상 영역 HTML ────────────────────────────────────────────────
    // seafog → 스틸컷 슬라이더 | streamUrl → HLS video | ongjin → 안내+버튼
    // image → img 태그 | 나머지 → iframe
    let mediaHtml;
    if (provider && provider.type === 'seafog') {
        // 해양조사원 — 실시간 영상(관측소 코드가 있는 곳) 또는 스틸컷 슬라이더(_seafogSliderHtml)
        mediaHtml = khoaItem
            ? `<div class="cctv-modal-video-wrap">
                   <video id="cctv-modal-video" autoplay muted playsinline controls title="${data.name} CCTV 영상"></video>
               </div>`
            : _seafogSliderHtml();
    } else if (provider && provider.type === 'image') {
        // 연안침식 모니터링: 이미지 직접 표시 (3초마다 src 갱신)
        const camCount = parseInt(data.cameraCount, 10) || 1;
        let imgsHtml = '';
        for (let i = 0; i < camCount; i++) {
            const label = camCount > 1 ? ` 카메라 ${i + 1}` : '';
            imgsHtml += `<div class="cctv-coast-img-wrap">` +
                `<img id="cctv-coast-img-${i}" class="cctv-coast-img" referrerpolicy="no-referrer"` +
                ` alt="${data.name}${label}"` +
                ` onerror="this.style.display='none';` +
                    `var _e=document.getElementById('cctv-coast-err-${i}');if(_e)_e.style.display='flex';">` +
                `<div id="cctv-coast-err-${i}" class="cctv-coast-err" style="display:none;">` +
                    `<i class="fa-solid fa-triangle-exclamation"></i>` +
                    `<span>이미지를 불러올 수 없습니다</span>` +
                `</div>` +
                // 사진 시각(오른쪽 위) — 초록 점 = 10분 안 · 주황 점 = 10분 넘음(시안 E안, 2026-12-10). _coastTick 이 채운다
                _photoTimeHtml('cctv-coast-time-' + i) +
                `</div>`;
        }
        mediaHtml = `<div class="cctv-coast-wrap">${imgsHtml}</div>`;
    } else if (provider && provider.type === 'kma') {
        // 기상청 해상·교량 CCTV(2026-12-09): 처음엔 「불러오는 중」, _initKmaPhoto 가 기상청에서 가장 최근 사진을 받아 채운다.
        mediaHtml = `<div class="cctv-coast-wrap">
               <div class="cctv-coast-img-wrap">
                   <img id="cctv-kma-img" class="cctv-coast-img" referrerpolicy="no-referrer" alt="${data.name}" style="display:none;">
                   <div id="cctv-kma-msg" class="cctv-coast-err" style="display:flex;">
                       <i class="fa-solid fa-spinner fa-spin"></i><span>사진 불러오는 중...</span>
                   </div>
                   ${_photoTimeHtml('cctv-kma-time')}
               </div>
           </div>`;
    } else if (data.streamUrl && provider && typeof provider.streamUrls === 'function' && provider.streamUrls(data.cctvId).length > 1) {
        // 카메라가 여럿인 영상 지점(부산 2대) — 위아래로 쌓는다(2026-12-09). 첫 영상만 id="cctv-modal-video"(닫기·안내가 이 id 를 본다), 나머지는 -2, -3
        mediaHtml = `<div class="cctv-modal-video-stack">` + provider.streamUrls(data.cctvId).map(function (u, i) {
            return `<div class="cctv-modal-video-wrap cctv-modal-video-wrap--half">
               <video id="cctv-modal-video${i ? '-' + (i + 1) : ''}" autoplay muted playsinline controls title="${data.name} CCTV 영상 ${i + 1}"></video>
           </div>`;
        }).join('') + `</div>`;
    } else if (data.streamUrl) {
        // HLS 스트림 (거제시 등 지자체)
        mediaHtml = `<!-- HLS 스트림 비디오 -->
           <div class="cctv-modal-video-wrap">
               <video id="cctv-modal-video"
                      autoplay muted playsinline controls
                      title="${data.name} CCTV 영상">
               </video>
           </div>`;
    } else if (provider && provider.type === 'hls') {
        // 영상 기관인데 이 번호가 지금 목록에 없다 — 옹진 목록을 바꾸기 전(2026-12-09)에 저장한 즐겨찾기.
        mediaHtml = `
           <div class="cctv-modal-ongjin-notice">
               <p class="cctv-ongjin-msg">
                   <i class="fa-solid fa-triangle-exclamation"></i>
                   이 CCTV 목록이 바뀌어 이 즐겨찾기로는 열 수 없습니다.<br>지도에서 다시 찾아 ★를 눌러 주세요.
               </p>
           </div>`;
    } else {
        // iframe 공유 페이지 — 제공기관별 클리핑 값을 인라인 스타일로 적용
        const clipTop  = (provider && provider.iframeTopClip)   || 0;
        const wrapH    = (provider && provider.iframeWrapHeight) || 400;
        const cntNum   = parseInt(data.cnt, 10) || 1;

        if (cntNum >= 2 && data.sensorName) {
            // ── 멀티카메라: 각 채널을 개별 iframe으로 분리 → 위아래 쌓기 ──
            // 화면 높이의 88%에서 모달 헤더(~52px)와 채널 간 간격을 빼고 균등 분배
            const availH     = Math.floor((window.innerHeight * 0.88 - 60) / cntNum);
            const singleWrapH = Math.min(availH, wrapH);
            const singleIframeH = singleWrapH + clipTop + (clipTop > 0 ? 60 : 0);

            const ids   = data.cctvId.split(',').map(function (s) { return s.trim(); });
            const names = data.sensorName.split(',').map(function (s) { return s.trim(); });

            const stackedHtml = ids.map(function (id, idx) {
                const snName = names[idx] || id;
                const url = 'https://safecity.busan.go.kr/#/cctv?cnt=1' +
                            '&cctv_cd=' + id +
                            '&sensorName=' + encodeURIComponent(snName);
                return `<div class="cctv-modal-iframe-wrap" style="height:${singleWrapH}px;">` +
                           `<iframe src="${url}" frameborder="0" scrolling="no"` +
                           ` allowfullscreen allow="autoplay; encrypted-media; fullscreen"` +
                           ` title="${snName}" style="top:-${clipTop}px; height:${singleIframeH}px;">` +
                           `</iframe></div>`;
            }).join('<div style="height:4px;background:rgba(0,0,0,0.4);"></div>');

            mediaHtml = `<div class="cctv-modal-iframe-stack">${stackedHtml}</div>`;
        } else {
            // ── 단일 카메라: 기존 방식 ──
            const iframeH = wrapH + clipTop + (clipTop > 0 ? 60 : 0);
            mediaHtml = `<div class="cctv-modal-iframe-wrap" style="height:${wrapH}px;">` +
                            `<iframe id="cctv-modal-iframe" src="${data.shareUrl}"` +
                            ` frameborder="0" scrolling="no" allowfullscreen` +
                            ` allow="autoplay; encrypted-media; fullscreen"` +
                            ` title="${data.name} CCTV 영상"` +
                            ` style="top:-${clipTop}px; height:${iframeH}px;">` +
                            `</iframe></div>`;
        }
    }

    // 모달 내부 HTML 구성
    backdrop.innerHTML = `
        <!-- 반투명 배경: 클릭 시 팝업 닫기 -->
        <div class="cctv-modal-overlay" onclick="closeCctvPopup()"></div>

        <!-- 모달 카드 -->
        <div class="cctv-modal-card">

            <!-- 헤더: 아이콘+이름(★) / 기관링크 / 닫기 -->
            <div class="cctv-modal-header">

                <!-- 왼쪽: 카메라 아이콘 + 지점명(★ 인접) + 부제목 -->
                <div class="cctv-modal-title-wrap">
                    <i class="fa-solid fa-video cctv-modal-icon"></i>
                    <div class="cctv-modal-title-text">
                        <!-- 지점명 + 즐겨찾기 별 버튼을 한 줄에 배치 -->
                        <div class="cctv-modal-title-row">
                            <span class="cctv-modal-title">${data.name}</span>
                            <button class="cctv-modal-fav-btn"
                                    id="cctv-fav-toggle-btn"
                                    onclick="toggleCctvFavorite()"
                                    title="${favTitle}">
                                <i class="${favIcon}" style="color: ${favColor};"></i>
                            </button>
                        </div>
                        <div class="cctv-modal-subtitle">${data.subtitle}</div>
                    </div>
                </div>

                <!-- 중앙: image 타입 안내 박스 (연안침식 전용) -->
                ${imageNoticeHtml}

                <!-- 오른쪽: 기관별 링크 버튼들(세로) + 닫기 -->
                <div class="cctv-modal-actions">
                    <div class="cctv-action-links">
                        ${linksHtml}
                    </div>
                    <button class="cctv-modal-close-btn" onclick="closeCctvPopup()" title="닫기">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>

            <!-- 멈춘 사진 안내(멈춘 곳만) -->
            ${staleHtml}

            <!-- 영상 영역: 제공기관 방식에 따라 video 또는 iframe -->
            ${mediaHtml}

        </div>
    `;

    // 모달 표시 (display: flex → 화면 중앙에 배치)
    backdrop.style.display = 'flex';
    // [버그수정] 합성 click 관통 가드 기준 시각 기록 (closeCctvPopup 에서 사용)
    _cctvPopupOpenedAt = Date.now();

    // HLS 스트림인 경우 비디오 플레이어 초기화 (innerHTML 설정 후 실행)
    if (data.streamUrl && provider && typeof provider.streamUrls === 'function' && provider.streamUrls(data.cctvId).length > 1) {
        // 여러 카메라 — 영상마다 따로 틀고, 안 나오는 카메라는 그 칸만 안내로 바꾼다
        provider.streamUrls(data.cctvId).forEach(function (u, i) {
            const vid = 'cctv-modal-video' + (i ? '-' + (i + 1) : '');
            const el = document.getElementById(vid);   // id 가 아니라 요소를 붙잡는다 — 닫은 창의 늦은 실패가 새 창의 같은 id 를 바꾸지 않게
            _initCctvHlsPlayer(u, null, function () { _showCameraDown(el, i + 1); }, vid);
        });
    } else if (data.streamUrl) {
        // 거제는 서버가 직접 확인할 수 없어(운영 서버에서도 접속 시간 초과) 재생 결과를 서버에 알린다(2026-12-07).
        // 받는 기관은 서버 services/cctv_status.js REPORT_PROVIDERS 와 맞춘다.
        // 제주·옹진은 우리 서버 중계(routes/cctv_relay.js)로 재생 — 안 되면(도쿄에서 그 서버가 막힘 등) 「새 창」 안내로 바꾼다(2026-12-09).
        _initCctvHlsPlayer(data.streamUrl, data.providerKey === 'geoje' ? 'geoje:' + data.cctvId : null,
            /^\/api\/cctv-relay\//.test(data.streamUrl) ? (function (el) { return function () { _showRelayNotice(data, provider, el); }; })(document.getElementById('cctv-modal-video')) : null);
    }

    // 연안침식 이미지인 경우 3초마다 src 갱신 타이머 시작
    if (provider && provider.type === 'image') {
        _startCoastImageRefresh(provider, data);
    }

    // 해양조사원 — 영상 먼저(안 되면 _initKhoaLive 가 사진으로), 코드 없는 곳은 사진 슬라이더
    if (provider && provider.type === 'seafog') {
        if (khoaItem) _initKhoaLive(provider, data, khoaItem);
        else _initSeafogSlider(data);
    }

    // 기상청 해상·교량 CCTV — 가장 최근 사진 한 장(2026-12-09)
    if (provider && provider.type === 'kma') {
        _initKmaPhoto(provider, data);
    }

    // PopupStack 등록: 뒤로가기 버튼으로 모달 닫기 지원
    if (window.PopupStack) {
        PopupStack.push('cctv-popup', closeCctvPopup);
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HLS 비디오 플레이어 초기화
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * HLS.js를 사용하여 거제시 등 HLS 스트림을 video 엘리먼트에 연결합니다.
 *
 * [지원 환경]
 *   - HLS.js 지원 브라우저 (Chrome, Firefox, Edge 등): HLS.js로 재생
 *   - Safari (네이티브 HLS 지원): video.src에 직접 지정
 *   - 둘 다 지원 안 하면: 재생 불가 (재생 안 됨 메시지 없음)
 *
 * [hls 인스턴스를 video._hls에 보관하는 이유]
 *   closeCctvPopup()에서 팝업을 닫을 때 hls.destroy()로
 *   스트림 수신을 완전히 중단하기 위함입니다.
 *
 * [재생 결과 신고 — 2026-12-07] reportKey 가 있으면 한 번만 서버에 알린다(_reportCctvPlayback).
 *   재생 시작(playing) → 정상 · 상대 서버가 HTTP 오류 코드(400~599)로 거절했거나 재생목록이 아님 → 안 나옴.
 *   시간 초과·접속 실패(코드 없음)는 알리지 않는다 — 휴대폰 통신이 나쁜 것과 카메라 고장을 가릴 수 없다.
 *
 * @param {string} streamUrl — HLS .m3u8 스트림 URL
 * @param {?string} [reportKey] — '기관키:cctvId'. 없으면 신고하지 않는다
 * @param {?Function} [onFail] — 재생을 포기했을 때
 * @param {string} [videoId] — video 엘리먼트 id(기본 'cctv-modal-video'. 카메라가 여럿인 지점은 -2, -3)
 */
function _initCctvHlsPlayer(streamUrl, reportKey, onFail, videoId) {
    const video = document.getElementById(videoId || 'cctv-modal-video');
    if (!video) return;
    let failed = false;
    const fail = function () { if (failed || !onFail) return; failed = true; onFail(); };

    let reported = false;
    const send = function (ok, code) {
        if (reported || !reportKey) return;
        reported = true;
        _reportCctvPlayback(reportKey, ok, code);
    };
    video.addEventListener('playing', function () { send(true); }, { once: true });

    if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        // Chrome/Firefox/Edge 등: HLS.js 사용
        const hls = new Hls({ enableWorker: false });
        hls.loadSource(streamUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, function () {
            // 재생목록 파싱 완료 후 자동 재생 시도 (음소거 상태이므로 대부분 허용)
            video.play().catch(function () {});
        });
        // 재생을 포기한 오류(fatal)만 본다. 상대가 코드로 거절했을 때만 「안 나옴」으로 알린다.
        let mediaRecovered = false;
        hls.on(Hls.Events.ERROR, function (ev, d) {
            if (!d || !d.fatal) return;
            // 영상 해석 오류는 HLS.js 가 한 번 되살릴 수 있다 — 바로 포기하지 않는다(2026-12-09 독립 검토)
            if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) { mediaRecovered = true; hls.recoverMediaError(); return; }
            fail();
            const code = d.response && d.response.code;
            if (code >= 400 && code <= 599) send(false, code);
            else if (d.details === 'manifestParsingError') send(false, 'parse');
        });
        // 닫기 시 참조할 수 있도록 video 엘리먼트에 보관
        video._hls = hls;
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        // Safari: 네이티브 HLS 지원
        video.src = streamUrl;
        video.addEventListener('loadedmetadata', function () {
            video.play().catch(function () {});
        });
        video.addEventListener('error', fail, { once: true });
    }
}

/**
 * 여러 카메라 중 한 대가 안 나올 때 — 그 칸만 안내 글로 바꾼다(다른 카메라는 그대로).
 * 예: _showCameraDown(document.getElementById('cctv-modal-video-2'), 2) → 아래 칸에 「카메라 2 영상을 받을 수 없습니다」
 * @param {?Element} video - 그 카메라의 video 요소(창이 이미 닫혔으면 아무것도 안 한다) @param {number} n - 몇 번째 카메라 @returns {void} [연계] ← showCctvPopup(여러 카메라) onFail
 */
function _showCameraDown(video, n) {
    const wrap = video && video.isConnected && video.closest('.cctv-modal-video-wrap');
    if (!wrap) return;
    if (video._hls) { video._hls.destroy(); video._hls = null; }
    wrap.innerHTML = '<p class="cctv-ongjin-msg" style="color:#cbd5e1;text-align:center;margin:0;">카메라 ' + n + ' 영상을 받을 수 없습니다.</p>';
}

/**
 * 중계 재생(제주·옹진)이 안 될 때 — 영상 자리를 「새 창」 안내로 바꾼다(2026-12-08 사용자 결정 「옹진군처럼 새 창」이 그대로 남는 길).
 * 두 기관 화면에는 카메라별 주소가 없어 목록 화면(provider.pageUrl)을 열고, 거기서 지점 이름을 누르게 안내한다.
 * 예: _showRelayNotice({name:'탑동', …}, CCTV_PROVIDERS.jeju) → 「새 창에서 「탑동」을 눌러 보세요」 + [제주 재해위험지구 CCTV 열기]
 * pageUrl 이 빈 기관(jeju_etc)은 버튼 없이 「지금은 받을 수 없습니다」만 띄운다.
 * @param {object} data @param {object} provider - cctv1.js jeju·ongjin·jeju_etc(name·pageUrl) @returns {void} [연계] ← _initCctvHlsPlayer onFail
 */
function _showRelayNotice(data, provider, el) {
    // el: 그 창의 video 요소 — 닫은 창의 늦은 실패가 새 창의 같은 id 를 바꾸지 않게(2026-12-09 시험에서 드러남). 창이 닫혔으면 아무것도 안 한다.
    const video = el === undefined ? document.getElementById('cctv-modal-video') : el;
    const wrap = video && video.isConnected && video.closest('.cctv-modal-video-wrap');
    if (!wrap) return;
    if (video._hls) { video._hls.destroy(); video._hls = null; }
    // 기관 누리집이 따로 없는 곳(jeju_etc — pageUrl '')은 버튼 없이 「지금은 못 받는다」만 알린다(2026-12-09)
    const page = (provider && provider.pageUrl) || '';
    wrap.outerHTML = page ? `
           <div class="cctv-modal-ongjin-notice">
               <p class="cctv-ongjin-msg">
                   <i class="fa-solid fa-triangle-exclamation"></i>
                   이 CCTV는 보안 연결(HTTPS)을 지원하지 않아<br>앱 내에서 영상을 표시할 수 없습니다.<br>
                   새 창에서 「${data.name}」을 눌러 보세요.
               </p>
               <div class="cctv-ongjin-buttons">
                   <a class="cctv-ongjin-btn cctv-ongjin-btn-primary"
                      href="${page}"
                      target="_blank" rel="noopener noreferrer">
                       <i class="fa-solid fa-play"></i> ${(provider && provider.name) || ''} 열기
                   </a>
               </div>
           </div>` : `
           <div class="cctv-modal-ongjin-notice">
               <p class="cctv-ongjin-msg">
                   <i class="fa-solid fa-triangle-exclamation"></i>
                   지금은 「${data.name}」 영상을 받을 수 없습니다.<br>잠시 뒤 다시 열어 보세요.
               </p>
           </div>`;
}

/**
 * 영상 재생 결과를 서버에 알린다(한 번 열 때 한 번). 실패해도 화면에는 아무 영향이 없다.
 * 예: _reportCctvPlayback('geoje:101693', false, 404) → POST /api/cctv-report {key, ok:false, code:404}
 * @param {string} key - '기관키:cctvId' @param {boolean} ok @param {number|string} [code]
 * [연계] ← _initCctvHlsPlayer · 서버 routes/cctv_seafog.js POST /api/cctv-report → services/cctv_status.js report
 */
function _reportCctvPlayback(key, ok, code) {
    fetch('/api/cctv-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ok ? { key: key, ok: true } : { key: key, ok: false, code: code })
    }).catch(function (e) { console.warn('[cctv] 재생 결과 신고 실패:', e && e.message); });
}

/**
 * 멈춘 시각(ISO)을 KST 「11월 21일 08:38」 꼴로.
 * 예: _fmtCctvStaleTime('2026-11-20T23:38:13.000Z') → '11월 21일 08:38'
 * @param {string} iso @returns {string} [연계] ← showCctvPopup 멈춘 사진 안내 줄
 */
function _fmtCctvStaleTime(iso) {
    const d = new Date(Date.parse(iso) + 9 * 3600000);   // KST — 기기 시간대와 무관하게
    const p2 = function (n) { return String(n).padStart(2, '0'); };
    return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 기상청 해상·교량 CCTV — 가장 최근 사진 (2026-12-09)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** 창을 연 차례 번호 — 사진을 받는 사이 창이 닫히거나 다른 CCTV 로 바뀌면 늦게 온 답을 버린다 */
let _kmaPhotoSeq = 0;
let _khoaLiveSeq = 0;

/**
 * 해양조사원 실시간 영상 — 공식 창구에서 영상 주소를 받아 튼다. 안 되면 사진(obsName 있는 곳) 또는 안내로 바꾼다(2026-12-09).
 * 예: 인천항(SF_0003) → 200 "https://www.khoa.go.kr/SEAFOG/…/SeaFog_Incheon/s.m3u8" → 재생
 *     영상 없음(204)·오류 → 사진 슬라이더(_seafogSliderHtml + _initSeafogSlider)
 *     공식 목록 밖(khoaPath — 진도 등): 공식 지점 주소를 받아 지점 이름만 바꿔 튼다(_khoaPathUrl)
 * @param {object} provider - cctv1.js seafog(liveApi) @param {object} data @param {object} item - khoaCode·khoaPath·obsName
 * @returns {Promise<void>} [연계] ← showCctvPopup(seafog) · _initCctvHlsPlayer · _khoaLiveUrl
 */
async function _initKhoaLive(provider, data, item) {
    const seq = ++_khoaLiveSeq;
    // 지금 떠 있는 창이 이 지점일 때만 손댄다 — 창을 닫고 다른 기관(제주 등) 창을 열었는데 늦게 온 답이
    // 그 창의 영상 자리(같은 id="cctv-modal-video")를 바꾸던 문제(2026-12-09 독립 검토 재현).
    const mine = function () { return seq === _khoaLiveSeq && _currentCctvData === data; };
    const toPhoto = function () {
        if (!mine()) return;
        const video = document.getElementById('cctv-modal-video');
        const wrap = video && video.closest('.cctv-modal-video-wrap');
        if (!wrap) return;
        if (video._hls) { video._hls.destroy(); video._hls = null; }
        if (data.obsName) { wrap.outerHTML = _seafogSliderHtml(); _initSeafogSlider(data); return; }
        wrap.outerHTML = `<div class="cctv-coast-wrap"><div class="cctv-coast-img-wrap">
               <div class="cctv-coast-err" style="display:flex;"><i class="fa-solid fa-triangle-exclamation"></i><span>해양조사원이 지금 이 영상을 주지 않습니다</span></div>
           </div></div>`;
    };
    let url = null;
    if (item.khoaPath) {
        // 공식 목록 밖(진도 등): 공식 목록 지점의 영상 주소를 받아 지점 이름 자리만 바꾼다(열쇠 문자열은 매번 창구에서)
        const codes = (provider.items || []).filter(function (it) { return it.khoaCode; }).slice(0, 3);
        for (let i = 0; i < codes.length && !url && mine(); i++) url = _khoaPathUrl(await _khoaLiveUrl(provider, codes[i].khoaCode), item.khoaPath);
    } else url = await _khoaLiveUrl(provider, item.khoaCode);
    if (!mine()) return;
    if (!url) { toPhoto(); return; }
    _initCctvHlsPlayer(url, null, toPhoto);
}

/**
 * 해양조사원 공식 창구에서 한 지점의 영상 주소를 받는다. 없거나(204) 오류면 null.
 * 예: _khoaLiveUrl(seafog, 'SF_0003') → 'https://www.khoa.go.kr/SEAFOG/…/hls/khoa/SeaFog_Incheon/s.m3u8'
 * @param {object} provider - cctv1.js seafog(liveApi) @param {string} code @returns {Promise<?string>} [연계] ← _initKhoaLive
 */
async function _khoaLiveUrl(provider, code) {
    try {
        const r = await fetch(provider.liveApi + encodeURIComponent(code), { signal: AbortSignal.timeout(10000) });
        if (r.status !== 200) return null;
        const j = await r.json();
        return (typeof j === 'string' && /^https:\/\//.test(j)) ? j : null;
    } catch (e) { return null; }
}

/**
 * 받은 영상 주소의 지점 이름 자리를 바꾼다 — 공식 목록 밖 지점(cctv1.js khoaPath)용(2026-12-09).
 * 예: _khoaPathUrl('https://www.khoa.go.kr/SEAFOG/<열쇠>/hls/khoa/SeaFog_Incheon/s.m3u8', 'Jindo') → '…/hls/khoa/Jindo/s.m3u8'
 * 주소 꼴이 다르면(해양조사원이 바꿈) null — 짐작해 만들지 않는다. 서버 services/cctv_status.js khoaPathUrl 과 같은 규칙.
 * @param {?string} url @param {string} path @returns {?string} [연계] ← _initKhoaLive
 */
function _khoaPathUrl(url, path) {
    const re = /^(https:\/\/www\.khoa\.go\.kr\/SEAFOG\/[^/]+\/hls\/khoa\/)[^/]+(\/s\.m3u8)$/;
    return (url && re.test(url) && /^[A-Za-z_]+$/.test(path)) ? url.replace(re, '$1' + path + '$2') : null;
}
const _KMA_BASE = 'https://marine.kma.go.kr';

/**
 * 기상청 사진 파일 이름에서 촬영 시각(ISO)을 읽는다 — 이름에 「_YYYYMMDDHHmm」(KST)이 들어 있다.
 * 예: _kmaPhotoTime('/x/SEAVIS_IMG_202612091050_44007.jpg') → '2026-12-09T01:50:00.000Z'
 * @param {string} file @returns {?string} [연계] ← _initKmaPhoto · 서버 services/cctv_status.js kmaFileTime 과 같은 규칙
 */
function _kmaPhotoTime(file) {
    const m = /_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(file || '').split('/').pop());
    if (!m) return null;
    const t = Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+09:00');
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * 기상청 해상·교량 CCTV 창 — 기상청 주소에서 가장 최근 사진 한 장을 받아 보여 준다.
 * 해상: /kma/obs/vs/cctv/img?eng_cd=&stn_id= → data.img_file · 교량: /kma/svc/bridge-cctv/list 에서 eng_nm = cctvId.
 * 사진이 없으면(기상청 「존재하지 않는 자료」 — 밤에 많다) 안내를 띄우고 그 마커를 곧바로 금지 표시로 바꾼다(window.cctvMarkDown —
 * 서버 점검은 30분마다라 그 사이엔 지도가 낡는다. 사용자 2026-12-10 「기상청 야간 중 사진이 없는 경우에는 금지 표시」). 사진이 있으면 되돌린다.
 * 예: _initKmaPhoto(CCTV_PROVIDERS.kma_sea, {providerKey:'kma_sea', cctvId:'6020146', …}) → 울릉도 사진 + 오른쪽 위 「12분 전 (01:40)」
 * @param {object} provider @param {object} data - showCctvPopup 의 data @returns {Promise<void>}
 * [연계] ← showCctvPopup / → 기상청 marine.kma.go.kr(우리 앱 주소의 직접 호출 허용 — 2026-12-09 확인) · cctv1.js kma_sea·kma_bridge
 */
async function _initKmaPhoto(provider, data) {
    const seq = ++_kmaPhotoSeq;
    const item = (provider.items || []).find(function (it) { return String(it.cctvId) === String(data.cctvId); }) || {};
    const show = function (file, iso) {
        if (seq !== _kmaPhotoSeq) return;
        const img = document.getElementById('cctv-kma-img'), msg = document.getElementById('cctv-kma-msg'), tm = document.getElementById('cctv-kma-time');
        if (!img || !msg) return;
        if (typeof window.cctvMarkDown === 'function') window.cctvMarkDown(data.providerKey, data.cctvId, file ? null : '기상청: 지금 사진 없음');
        if (!file) {
            msg.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i><span>지금은 기상청 사진이 없습니다<br>(밤에는 사진이 없는 곳이 많습니다)</span>';
            return;
        }
        img.onload = function () { img.style.display = ''; msg.style.display = 'none'; };
        img.onerror = function () { msg.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i><span>이미지를 불러올 수 없습니다</span>'; };
        img.src = _KMA_BASE + file;
        _setPhotoTime(tm, Date.parse(iso || ''));   // 사진 오른쪽 위 「3분 전 (00:49)」 — 연안침식과 같은 모양(2026-12-11)
    };
    try {
        if (data.providerKey === 'kma_bridge') {
            const r = await fetch(_KMA_BASE + '/mmis_marine_api/v1/kma/svc/bridge-cctv/list', { cache: 'no-store' });
            const j = await r.json();
            let cam = null;
            ((j && j.data) || []).forEach(function (g) { (g.svc || []).forEach(function (c) { if (c.eng_nm === String(data.cctvId)) cam = c; }); });
            const t = cam && Date.parse(cam.img_file_time || '');
            show(cam && cam.img_file_nm, Number.isFinite(t) ? new Date(t).toISOString() : (cam && _kmaPhotoTime(cam.img_file_nm)));
        } else {
            const r = await fetch(_KMA_BASE + '/mmis_marine_api/v1/kma/obs/vs/cctv/img?eng_cd=' + encodeURIComponent(item.engCd || '') + '&stn_id=' + encodeURIComponent(data.cctvId), { cache: 'no-store' });
            const j = await r.json();
            const file = j && j.data && j.data.img_file;
            show(file, _kmaPhotoTime(file));
        }
    } catch (e) {
        console.warn('[cctv] 기상청 사진 받기 실패:', e && e.message);
        if (seq !== _kmaPhotoSeq) return;
        const msg = document.getElementById('cctv-kma-msg');
        if (msg) msg.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i><span>기상청 사진을 받지 못했습니다</span>';
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 연안침식 이미지 자동 갱신
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** 사진 시각이 이만큼 지났으면 주황 점(오래된 사진). 사용자 2026-12-10 「10분으로」 */
const COAST_OLD_MS = 10 * 60000;

/**
 * 사진 시각 글 — 「3분 전 (00:49)」 · 1분 안이면 「방금 (00:49)」 · 1시간 넘으면 「5시간 전 (12월 10일 19:47)」.
 * 예: _coastAgoText(Date.now() - 25*60000) → '25분 전 (00:27)'
 * @param {number} t - 사진 시각(ms) @param {number} [now] @returns {string} [연계] ← _coastTick
 */
function _coastAgoText(t, now) {
    const d = new Date(t), p2 = function (n) { return String(n).padStart(2, '0'); };
    const hm = p2(d.getHours()) + ':' + p2(d.getMinutes()), min = Math.floor(((now || Date.now()) - t) / 60000);
    if (min < 1) return '방금 (' + hm + ')';
    if (min < 60) return min + '분 전 (' + hm + ')';
    return Math.floor(min / 60) + '시간 전 (' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + hm + ')';
}

/**
 * 사진 오른쪽 위 시각 배지 자리(처음엔 숨김). 그림으로 나오는 CCTV 셋(연안침식·기상청·해양조사원 사진)이 같이 쓴다(2026-12-11 통일).
 * 예: _photoTimeHtml('cctv-kma-time') → '<div id="cctv-kma-time" class="cctv-coast-time" …>'
 * @param {string} id @returns {string} [연계] → _setPhotoTime 이 채운다 · style.css .cctv-coast-time
 */
function _photoTimeHtml(id) {
    return `<div id="${id}" class="cctv-coast-time" style="display:none;"><span class="cctv-coast-dot"></span><span class="cctv-coast-time-txt"></span></div>`;
}

/**
 * 시각 배지를 채운다 — 「3분 전 (00:49)」 + 초록 점(10분 안) / 주황 점(10분 넘음). 시각을 모르면 숨긴다(지어내지 않는다).
 * 예: _setPhotoTime(el, Date.now() - 25*60000) → 「25분 전 (00:27)」 주황 점
 * @param {?HTMLElement} el @param {number} t - 사진 시각(ms, NaN 이면 숨김) [연계] ← _coastTick · _initKmaPhoto · _renderSeafogSlide
 */
function _setPhotoTime(el, t) {
    if (!el) return;
    if (!Number.isFinite(t)) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.classList.toggle('old', Date.now() - t > COAST_OLD_MS);
    el.querySelector('.cctv-coast-time-txt').textContent = _coastAgoText(t);
}

/**
 * 연안침식 사진 한 장을 받아 바꾸고, 서버가 넘긴 사진 시각(X-Photo-Time)으로 오른쪽 위 시각을 고친다.
 * <img src> 로는 응답 머리말을 못 읽으므로 fetch 로 받아 그림 주소(blob)로 넣는다.
 * 예: _coastTick(provider, data, 0) → 강문 사진 + 「3분 전 (00:49)」 초록 점
 * @param {object} provider @param {object} data @param {number} i - 카메라 번호
 * [연계] ← _startCoastImageRefresh(처음 한 번 + 3초마다) / → 서버 GET /api/ocean/coastal-cctv-image (routes/ocean1.js)
 */
function _coastTick(provider, data, i) {
    const url = provider.imageBaseUrl(data.cctvId, i) + '?' + Date.now();
    fetch(url, { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const t = Date.parse(r.headers.get('X-Photo-Time') || '');
        return r.blob().then(function (b) { return { b: b, t: t }; });
    }).then(function (x) {
        const img = document.getElementById('cctv-coast-img-' + i);
        if (!img) return;   // 그새 창이 닫혔다
        const errEl = document.getElementById('cctv-coast-err-' + i);
        if (errEl) errEl.style.display = 'none';
        const prev = img.dataset.blob;
        img.dataset.blob = URL.createObjectURL(x.b);
        img.src = img.dataset.blob; img.style.display = '';
        if (prev) URL.revokeObjectURL(prev);
        _setPhotoTime(document.getElementById('cctv-coast-time-' + i), x.t);
    }).catch(function () {
        const img = document.getElementById('cctv-coast-img-' + i), errEl = document.getElementById('cctv-coast-err-' + i);
        if (!img || img.dataset.blob) return;   // 한 번이라도 받았으면 마지막 사진을 그대로 둔다(잠깐의 끊김)
        img.style.display = 'none'; if (errEl) errEl.style.display = 'flex';
    });
}

/**
 * 연안침식 사진을 처음 한 번 받고, 3초마다 다시 받는다(사진 시각도 함께 고친다 — _coastTick).
 * [연계] ← showCctvPopup(image 타입) / 멈춤 → _stopCoastImageRefresh
 */
function _startCoastImageRefresh(provider, data) {
    _stopCoastImageRefresh();
    const camCount = parseInt(data.cameraCount, 10) || 1;
    const tick = function () { for (let i = 0; i < camCount; i++) _coastTick(provider, data, i); };
    tick();
    _cctvImageRefreshTimer = setInterval(tick, 3000);
}

/**
 * 해안 CCTV 이미지 자동 새로고침 타이머 정지.
 *
 * [호출 시점]
 *   - 팝업 닫을 때 (closeCctvPopup) — 보이지 않는 이미지 갱신을 막아 네트워크 절약
 *   - 새 _startCoastImageRefresh 시작 직전 (이중 타이머 방지)
 *
 * [안전성] 타이머가 없으면 (_cctvImageRefreshTimer === null) 그냥 통과.
 */
function _stopCoastImageRefresh() {
    if (_cctvImageRefreshTimer) {
        clearInterval(_cctvImageRefreshTimer);
        _cctvImageRefreshTimer = null;
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 해무 CCTV 스틸컷 슬라이더
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * 해양조사원 스틸컷 슬라이더 틀 HTML — 영상이 안 될 때도 이것으로 바꾼다(2026-12-09 함수로 뺌).
 * 예: wrap.outerHTML = _seafogSliderHtml(); _initSeafogSlider(data);
 * @returns {string} [연계] ← showCctvPopup(seafog) · _initKhoaLive(영상 실패) → _initSeafogSlider 가 채운다
 */
function _seafogSliderHtml() {
    // ── 해무 CCTV 스틸컷 슬라이더 ──────────────────────────────────
    // 처음에는 로딩 상태로 렌더링하고, _initSeafogSlider()가 비동기로
    // 서버 API를 호출한 뒤 이 영역을 실제 이미지로 교체합니다.
    //
    // [팝업 구조]
    //   ┌──────────────────────────────────────────────────┐
    //   │  [이미지 영역] — 클릭 시 전체화면         │
    //   │  (전체화면 중 hover → 하단에 ◀ 1/4 ▶ 오버레이)   │
    //   ├──────────────────────────────────────────────────┤
    //   │  ◀  1/4  ▶  │  04월 05일 09:30 기준         │
    //   │          │  CCTV는 스틸컷으로 제공합니다.     │
    //   └──────────────────────────────────────────────────┘
    return `
            <div class="cctv-seafog-wrap" id="cctv-seafog-wrap">

                <!-- 이미지 영역: 클릭 시 전체화면. 슬라이드 전환 시 src만 교체 (DOM 유지) -->
                <div class="cctv-seafog-img-area" id="cctv-seafog-img-area"
                     onclick="seafogFullscreen()" title="클릭하여 전체화면">

                    <!-- 로딩 스피너: 이미지 로드 전 표시 -->
                    <div class="cctv-seafog-loading" id="cctv-seafog-loading">
                        <i class="fa-solid fa-spinner fa-spin"></i>
                        <span>이미지 불러오는 중...</span>
                    </div>

                    <!-- 사진 시각(오른쪽 위) — 연안침식·기상청과 같은 모양(2026-12-11). _renderSeafogSlide 가 채운다 -->
                    ${_photoTimeHtml('cctv-seafog-time')}

                    <!-- 전체화면 전용 네비게이션 오버레이
                         평소: display:none / 전체화면+hover: 하단에 표시 -->
                    <div class="cctv-seafog-fs-nav" id="cctv-seafog-fs-nav"
                         onclick="event.stopPropagation()">
                        <button class="cctv-seafog-fs-btn" onclick="seafogPrev()" title="이전">
                            <i class="fa-solid fa-chevron-left"></i>
                        </button>
                        <span class="cctv-seafog-fs-page" id="cctv-seafog-fs-page">—</span>
                        <button class="cctv-seafog-fs-btn" onclick="seafogNext()" title="다음">
                            <i class="fa-solid fa-chevron-right"></i>
                        </button>
                    </div>
                </div>

                <!-- 네비게이션 바: ◀ 1/4 ▶ | 기준 시각 + 안내 문구 -->
                <div class="cctv-seafog-nav">
                    <div class="cctv-seafog-nav-controls">
                        <button class="cctv-seafog-nav-btn" onclick="seafogPrev()" title="이전 이미지">
                            <i class="fa-solid fa-chevron-left"></i>
                        </button>
                        <!-- 페이지 인디케이터: "1/4" -->
                        <span class="cctv-seafog-page-indicator" id="cctv-seafog-page-indicator">—</span>
                        <button class="cctv-seafog-nav-btn" onclick="seafogNext()" title="다음 이미지">
                            <i class="fa-solid fa-chevron-right"></i>
                        </button>
                    </div>
                    <!-- 기준 시각 + 안내 문구 (세로 배치) -->
                    <div class="cctv-seafog-timestamp-wrap">
                        <div class="cctv-seafog-timestamp" id="cctv-seafog-timestamp">—</div>
                        <div class="cctv-seafog-notice-inline">CCTV는 스틸컷으로 제공합니다.</div>
                    </div>
                </div>

            </div>`;
}

/**
 * 해무 CCTV 팝업 슬라이더를 초기화합니다.
 *
 * [동작 순서]
 * 1. 서버 /api/seafog-cctv?obs={obsName} 호출
 * 2. 응답받은 이미지 배열을 _seafogSlides에 저장
 * 3. 첫 번째 이미지(가장 오래된 것)부터 표시
 *
 * [자동 전환 없음]
 * ◀/▶ 버튼으로만 수동 전환합니다.
 *
 * [전체화면]
 * imgArea 컨테이너를 전체화면 대상으로 사용합니다.
 * 이미지는 src만 교체하므로 DOM 구조가 유지되어 전체화면이 해제되지 않습니다.
 *
 * @param {Object} data — showCctvPopup()에서 전달된 CCTV 데이터
 */
async function _initSeafogSlider(data) {
    const imgArea = document.getElementById('cctv-seafog-img-area');
    const tsEl    = document.getElementById('cctv-seafog-timestamp');
    if (!imgArea) return;

    _seafogSlides     = [];
    _seafogSlideIndex = 0;

    try {
        const obsEncoded = encodeURIComponent(data.obsName || '');
        const res  = await fetch('/api/seafog-cctv?obs=' + obsEncoded);
        const json = await res.json();

        if (!json.ok || !json.stations) throw new Error(json.message || '데이터 없음');

        const slides = json.stations[data.obsName] || [];
        if (slides.length === 0) throw new Error('이미지 데이터 없음');

        _seafogSlides = slides;

        // 로딩 스피너 제거 후, 영속 img + 영속 error div 삽입
        // (슬라이드 전환 시 src만 교체 → imgArea가 DOM에 유지 → 전체화면 해제 안됨)
        const loadingEl = document.getElementById('cctv-seafog-loading');
        if (loadingEl) loadingEl.remove();

        // imgArea 안에 img / error div 추가 (fs-nav는 HTML에 이미 있음)
        const img = document.createElement('img');
        img.className = 'cctv-seafog-img';
        img.alt       = '해무 CCTV';
        img.onerror   = function () { _seafogImgError(this); };

        const errDiv = document.createElement('div');
        errDiv.className   = 'cctv-seafog-error';
        errDiv.style.display = 'none';
        errDiv.innerHTML   = '<i class="fa-solid fa-triangle-exclamation"></i>' +
                             '<span>이미지를 불러올 수 없습니다</span>';

        // fs-nav 앞에 삽입 (순서: img → errDiv → fs-nav)
        const fsNav = document.getElementById('cctv-seafog-fs-nav');
        imgArea.insertBefore(errDiv, fsNav);
        imgArea.insertBefore(img, errDiv);

        // 첫 번째 슬라이드 표시
        _renderSeafogSlide(tsEl, 0);

    } catch (err) {
        const loadingEl = document.getElementById('cctv-seafog-loading');
        if (loadingEl) {
            loadingEl.innerHTML =
                '<i class="fa-solid fa-triangle-exclamation" style="color:#ef4444"></i>' +
                `<span>${err.message}</span>`;
        }
        if (tsEl) tsEl.textContent = '—';
    }
}

/**
 * 특정 인덱스의 스틸컷을 표시합니다.
 *
 * [설계 포인트]
 * imgArea 안의 <img> 엘리먼트는 슬라이드가 바뀌어도 DOM에서 제거되지 않습니다.
 * src 속성만 교체하므로 imgArea가 전체화면 상태여도 fullscreen이 해제되지 않습니다.
 *
 * @param {HTMLElement} tsEl — 타임스탬프 DOM 엘리먼트
 * @param {number}      idx  — _seafogSlides 인덱스
 */
function _renderSeafogSlide(tsEl, idx) {
    const slide = _seafogSlides[idx];
    if (!slide) return;

    // imgDt: "2026-04-05 09:30" → "04월 05일 09:30 기준"
    let tsText = slide.imgDt;
    try {
        const parts     = slide.imgDt.split(' ');
        const dateParts = parts[0].split('-');
        tsText = `${dateParts[1]}월 ${dateParts[2]}일 ${parts[1]} 기준`;
    } catch (e) { /* 파싱 실패 시 원본 사용 */ }

    // 타임스탬프 갱신
    if (tsEl) tsEl.textContent = tsText;
    // 오른쪽 위 「N분 전 (HH:MM)」 — imgDt 는 한국 시각 「YYYY-MM-DD HH:MM」
    _setPhotoTime(document.getElementById('cctv-seafog-time'), Date.parse(String(slide.imgDt || '').replace(' ', 'T') + ':00+09:00'));

    // 페이지 인디케이터 갱신 (일반 nav + 전체화면 nav)
    const pageText = `${idx + 1}/${_seafogSlides.length}`;
    const pageEl   = document.getElementById('cctv-seafog-page-indicator');
    const fsPageEl = document.getElementById('cctv-seafog-fs-page');
    if (pageEl)   pageEl.textContent   = pageText;
    if (fsPageEl) fsPageEl.textContent = pageText;

    // 에러 상태 초기화
    const imgArea = document.getElementById('cctv-seafog-img-area');
    if (!imgArea) return;
    const imgEl = imgArea.querySelector('.cctv-seafog-img');
    const errEl = imgArea.querySelector('.cctv-seafog-error');
    if (errEl) errEl.style.display = 'none';
    if (imgEl) {
        imgEl.style.display = '';

        // 로딩 완료(onload) 또는 실패(onerror) 전까지 ◀/▶ 버튼 비활성화
        _setSeafogNavDisabled(true);
        imgEl.onload  = function () { _setSeafogNavDisabled(false); };
        imgEl.onerror = function () { _seafogImgError(this); _setSeafogNavDisabled(false); };

        imgEl.src = slide.uri; // DOM 유지 + src만 교체
    }
}

/**
 * ◀/▶ 버튼(일반 nav + 전체화면 오버레이 nav)을 일괄 활성화/비활성화합니다.
 * 이미지 src 교체 직후 비활성화하고, 로드 완료(성공·실패 모두) 시 재활성화합니다.
 *
 * @param {boolean} disabled — true: 비활성화 / false: 활성화
 */
function _setSeafogNavDisabled(disabled) {
    // 일반 네비게이션 바 버튼
    document.querySelectorAll('.cctv-seafog-nav-btn').forEach(function (btn) {
        btn.disabled = disabled;
        btn.style.opacity = disabled ? '0.4' : '';
        btn.style.cursor  = disabled ? 'not-allowed' : '';
    });
    // 전체화면 오버레이 버튼
    document.querySelectorAll('.cctv-seafog-fs-btn').forEach(function (btn) {
        btn.disabled = disabled;
        btn.style.opacity = disabled ? '0.4' : '';
        btn.style.cursor  = disabled ? 'not-allowed' : '';
    });
}

/**
 * 이미지 로드 실패 시 호출됩니다.
 * img와 error div가 영속적으로 DOM에 존재하므로
 * img를 숨기고 error div를 표시하는 방식으로 처리합니다.
 * (버튼 재활성화는 _renderSeafogSlide의 onerror 핸들러에서 담당)
 */
function _seafogImgError(imgEl) {
    if (!imgEl || !imgEl.isConnected) return;
    imgEl.style.display = 'none';
    const errEl = imgEl.parentElement && imgEl.parentElement.querySelector('.cctv-seafog-error');
    if (errEl) errEl.style.display = 'flex';
}

/** 이전 이미지 (◀ 버튼) */
function seafogPrev() {
    if (_seafogSlides.length === 0) return;
    _seafogSlideIndex = (_seafogSlideIndex - 1 + _seafogSlides.length) % _seafogSlides.length;
    const tsEl = document.getElementById('cctv-seafog-timestamp');
    _renderSeafogSlide(tsEl, _seafogSlideIndex);
}

/** 다음 이미지 (▶ 버튼) */
function seafogNext() {
    if (_seafogSlides.length === 0) return;
    _seafogSlideIndex = (_seafogSlideIndex + 1) % _seafogSlides.length;
    const tsEl = document.getElementById('cctv-seafog-timestamp');
    _renderSeafogSlide(tsEl, _seafogSlideIndex);
}

/**
 * imgArea 컨테이너를 전체화면으로 전환합니다.
 *
 * [기존 <img> 대신 imgArea를 전체화면 대상으로 쓰는 이유]
 * 슬라이드 전환 시 src만 바꾸므로 imgArea가 DOM에 유지됩니다.
 * 따라서 전체화면 상태에서 슬라이드를 넘겨도 fullscreen이 해제되지 않습니다.
 */
function seafogFullscreen() {
    const el = document.getElementById('cctv-seafog-img-area');
    if (!el) return;
    if (el.requestFullscreen) {
        el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 팝업 닫기
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * CCTV 모달 팝업을 닫습니다.
 *
 * [스트림 중단 처리]
 *   - iframe 방식: src를 ''으로 교체 → 브라우저가 KBS 페이지 언로드
 *   - HLS 방식:    hls.destroy() → HLS.js 스트림 수신 즉시 중단
 *
 * [연계]
 *   - showCctvPopup() — 닫기 버튼 onclick, 배경 onclick
 *   - handleCctvMapClick() — 빈 지도 클릭 시
 *   - PopupStack — 뒤로가기 시 자동 호출
 */
function closeCctvPopup() {
    const backdrop = document.getElementById('cctv-modal-backdrop');
    if (!backdrop || backdrop.style.display === 'none') return;
    // [버그수정] 터치 합성 click 관통 가드: 팝업이 열린 직후(같은 탭의 native
    //   click 이 전체화면 오버레이에 떨어져) 즉시 닫히는 것을 방지. 열린 지
    //   350ms 이내의 닫기 요청은 무시한다. 정상적인 '바깥 클릭/닫기 버튼' 은
    //   항상 그 이후라 영향 없음.
    if (Date.now() - _cctvPopupOpenedAt < 350) return;
    _khoaLiveSeq++;   // 기다리던 해양조사원 답은 버린다(_initKhoaLive)

    // iframe 스트림 즉시 중단 (KBS 방식)
    const iframe = backdrop.querySelector('iframe');
    if (iframe) iframe.src = '';

    // HLS 스트림 즉시 중단 (거제시 등 HLS 방식)
    backdrop.querySelectorAll('video').forEach(function (video) {
        video.pause();
        video.src = '';
        if (video._hls) {
            video._hls.destroy();
            video._hls = null;
        }
    });

    // 연안침식 이미지 갱신 타이머 중단
    _stopCoastImageRefresh();

    // 현재 팝업 데이터 초기화
    _currentCctvData = null;

    // 모달 숨기기 + 내용 비우기
    backdrop.style.display = 'none';
    backdrop.innerHTML = '';

    // PopupStack에서 제거
    if (window.PopupStack) {
        PopupStack.remove('cctv-popup');
    }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 즐겨찾기 토글
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * 팝업 헤더의 별 버튼을 클릭했을 때 즐겨찾기를 추가하거나 제거합니다.
 * 버튼 아이콘을 즉시 갱신하여 등록/해제 상태를 시각적으로 피드백합니다.
 *
 * [인자를 받지 않는 이유]
 *   팝업 HTML의 onclick="toggleCctvFavorite()" 에서 호출되는데,
 *   필요한 데이터(cctvId, shareUrl, streamUrl 등)는 이미
 *   _currentCctvData에 저장되어 있으므로 인자 전달이 불필요합니다.
 *   덕분에 긴 onclick 문자열 생성이 필요 없고 특수문자 이스케이프 문제도 없습니다.
 *
 * [연계]
 *   - cctv6.js CctvFavorites.add() / remove() / has() — 실제 저장/삭제 처리
 *   - showCctvPopup() — 팝업 innerHTML에서 onclick으로 호출
 */
function toggleCctvFavorite() {
    if (!window.CctvFavorites || !_currentCctvData) return;

    const btn = document.getElementById('cctv-fav-toggle-btn');
    if (!btn) return;

    const { cctvId, name, subtitle, providerKey, shareUrl, streamUrl, cameraCount, obsName } = _currentCctvData;

    if (CctvFavorites.has(cctvId)) {
        // ─── 이미 등록됨 → 제거 ───
        CctvFavorites.remove(cctvId);
        btn.title = '즐겨찾기 추가';
        btn.innerHTML = `<i class="fa-regular fa-star" style="color: rgba(255,255,255,0.6);"></i>`;
    } else {
        // ─── 미등록 → 추가 ───
        // obsName: seafog(해무 CCTV) 전용 — 즐겨찾기에서 팝업 재열 시 API 쿼리에 필요
        const added = CctvFavorites.add({ cctvId, name, subtitle, providerKey, shareUrl, streamUrl, cameraCount, obsName });
        if (added) {
            btn.title = '즐겨찾기 해제';
            btn.innerHTML = `<i class="fa-solid fa-star" style="color: #fbbf24;"></i>`;
        }
    }
}
