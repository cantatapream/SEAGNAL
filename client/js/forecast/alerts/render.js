/**
 * ============================================================================
 * 파일명: js/render.js
 * 역할: 메인 UI 렌더링 (renderApp, createAlertElement)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : shared/utils/utils.js(appState) · settings/settings.js(UserSettings) ·
 *                   render_coastal.js(createCoastalElement·displayBuoyInfo) ·
 *                   zone_avg.js(ZoneAvg.createBox·onReady) ·
 *                   outlook/windy.js(WINDY_URL_MAPPING) · outlook/forecast.js(showSeaForecastTable) ·
 *                   escalation.js(zoneEscalations·renderZoneEscalation — 격상 가능성 🔺 뱃지·빨강 상자) ·
 *                   prelim_lapsed.js(lapsedPrelims·createLapsedPrelimCard — 예고시간이 지난 예비의 회색 카드)
 *  - 서버 API      : 없음 (appState 데이터를 렌더만 — 수집은 data.js가 담당)
 *  - 마크업        : #east-sea-list·#west-sea-list·#south-sea-list·#jeju-sea-list ·
 *                   #east-count 등 카운트 · #main-accordion-* · #marine-status-accordion-* ·
 *                   #alert-item-template · #alert-content · #alert-zone-settings-btn(관심해역 ⚙)
 *  - 나를 쓰는 곳  : forecast/alerts/data.js · settings/settings.js 가 renderApp() 호출 ·
 *                   index2.html #alert-zone-settings-btn → openAlertZoneSetup() → onboarding/zone_setup.js(openZoneSetup) ·
 *                   js/pc-layout/pc_layout.js(.alert-card[data-zone] · .header-status 를 읽는다 — PC 화면)
 * ============================================================================
 *
 * [설명]
 * - renderApp(): 특보 데이터를 해역별로 그룹화하여 메인 화면에 표시
 * - createAlertElement(): 개별 특보 카드 DOM 요소 생성 (아코디언 포함)
 *
 * [로딩 순서] 5번째 (data.js 이후)
 * ============================================================================
 */

// ============================================================================
// 「해역별 특보현황」 머리 ⚙ — 관심해역을 아직 안 고른 사람에게만 (사용자 확정 2026-10-17)
//   사용자 원문: 「해역별 특보현황에서도 동일하게 오른쪽 끝에 설정버튼을 두고, 그 설정 버튼을 누르면
//   팝업으로 2, 3, 4 이미지 순으로 이게 나오고 선택될 수 있도록 하자. 그리고 그 설정 완료 후 언제 든
//   메인화면의 설정버튼 - 관심해역 탭에서 변경할 수 있다고 남겨두고 해역별 특보현황 아코디언 오른쪽에
//   있던 설정버튼은 자연스럽게 사라질 수 있도록 해줘.」
// ============================================================================

const ALERT_ZONE_GEAR_FADE_MS = 400;   // ⚙ 가 흐려지며 사라지는 시간(style.css .accordion-gear-btn transition 과 같게)
let _alertZoneGearTimer = null;

/**
 * 「해역별 특보현황」 머리 ⚙ 를 관심해역 상태에 맞춰 보이거나 숨긴다.
 *
 * 예: 관심해역 안 고름({}·전부 켬) → ⚙ 보임 · 관심해역을 고른 뒤 → ⚙ 가 0.4초 동안 흐려지며 사라짐
 *     (움직임 줄이기 설정(prefers-reduced-motion)이면 바로 사라짐)
 * @returns {void}
 * [연계] ← renderApp()(특보를 다시 그릴 때마다 — 설정 [저장]·온보딩 저장 뒤에도 renderApp 이 불린다) ·
 *          처음 화면(DOMContentLoaded) · openAlertZoneSetup() 마친 뒤
 *        → settings/settings.js UserSettings.hasInterestZones()(관심해역 골랐나 — 제목 「관심해역별」 판정과 같은 규칙)
 */
function syncAlertZoneGear() {
    const gear = document.getElementById('alert-zone-settings-btn');
    if (!gear || typeof UserSettings === 'undefined') return;
    const show = !UserSettings.hasInterestZones();
    clearTimeout(_alertZoneGearTimer);
    if (show) {
        gear.classList.remove('is-fading');
        gear.hidden = false;
        return;
    }
    if (gear.hidden) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { gear.hidden = true; return; }
    gear.classList.add('is-fading');
    _alertZoneGearTimer = setTimeout(function () {
        gear.hidden = true;
        gear.classList.remove('is-fading');
    }, ALERT_ZONE_GEAR_FADE_MS);
}

/**
 * 관심해역 설정 안내를 잠깐 띄운다(아래쪽 알림 띠, 4초).
 *
 * 예: 「관심해역은 언제든 메인 화면 설정 ⚙ → 관심해역 탭에서 바꿀 수 있습니다.」
 *     (설정 창 제목 「설정」·탭 이름 「관심해역」 — index2.html #settings-modal · #btn-tab-zones 그대로)
 * @returns {void}
 * [연계] ← openAlertZoneSetup()(관심해역을 고르고 마쳤을 때) — 모양은 settings/zone_guide.js 의 알림 띠와 같다
 */
function showZoneSetupDoneToast() {
    const old = document.getElementById('zone-setup-done-toast');
    if (old) old.remove();
    const toast = document.createElement('div');
    toast.id = 'zone-setup-done-toast';
    toast.className = 'zone-setup-done-toast';
    toast.setAttribute('role', 'status');
    toast.innerHTML = '관심해역은 언제든 메인 화면 설정 <i class="fa-solid fa-gear" aria-hidden="true"></i> → 관심해역 탭에서 바꿀 수 있습니다.';
    document.body.appendChild(toast);
    requestAnimationFrame(function () { requestAnimationFrame(function () { toast.classList.add('show'); }); });
    setTimeout(function () {
        toast.classList.remove('show');
        setTimeout(function () { if (toast.parentNode) toast.remove(); }, 300);
    }, 4000);
}

/**
 * ⚙ 를 누르면 온보딩의 관심해역 설정(안내 → 해역 고르기 → 지도에서 구역 고르기)을 연다.
 *
 * 예: [관심 해역 설정하기] → 제주 → 지도에서 구역 → [확인 (설정 마치기)]
 *     → 저장·특보 다시 그리기(zone_setup.js 가 설정 [저장]과 같은 뒷정리를 한다) → 안내 띠 → ⚙ 사라짐
 *     [건너뛰기] → 닫기만(⚙ 그대로)
 * @returns {void}
 * [연계] ← index2.html #alert-zone-settings-btn onclick
 *        → onboarding/zone_setup.js window.openZoneSetup(끝나면 부를 함수)
 *        → showZoneSetupDoneToast() · syncAlertZoneGear()
 */
function openAlertZoneSetup() {
    if (typeof window.openZoneSetup !== 'function') return;
    window.openZoneSetup(function (skipped) {
        // 다 마쳤어도 한 구역도 안 골랐으면 저장되지 않는다(zone_setup.js _save) — 그때는 안내도 없다
        if (skipped || typeof UserSettings === 'undefined' || !UserSettings.hasInterestZones()) return;
        showZoneSetupDoneToast();
        syncAlertZoneGear();
    });
}
window.openAlertZoneSetup = openAlertZoneSetup;
document.addEventListener('DOMContentLoaded', syncAlertZoneGear);

// 앱을 켠 뒤 특보현황/기상현황 자동 펼침을 이미 했는가(renderApp — 처음 한 번만). [연계] ← renderApp
let _alertAccordionAutoDone = false;
/**
 * 관심해역 보기에서 대분류(동해·서해·남해) 안에 보이는 중분류가 하나뿐이면, 중분류 줄을 빼고 그 해역들을 대분류 바로 아래에 붙인다.
 * 중분류가 둘 이상 보이거나, 관심해역을 안 골랐으면(전체 해역 보기) 아무것도 안 한다.
 * 예: 관심해역 보기 · 동해에 「동해남부해상」 하나만 보임 → 「동해 해역」 아래에 바로 「동해남부남쪽안쪽먼바다」(제주와 같은 모양)
 * @param {HTMLElement} container - 대분류 목록 칸(east-sea-list · status-east-sea-list 등) @returns {void}
 * [연계] ← renderApp(특보현황) · outlook/windy.js(기상현황 — 같은 규칙) / → settings/settings.js UserSettings.hasInterestZones(제목 「관심해역별」과 같은 판정)
 * [왜] 사용자(2026-12-11): 「중부만 … 즐겨찾기를 한다 라고 했을 때는 굳이 특보카드에서 … 중분류가 표현되지 않고 바로 구독한 해역만 표현되면 되는 거 아니니?」
 *      · 등록은 양쪽에 했어도 화면에 한쪽만 보이면 뺀다(「빼는게 맞지 특보 걸린 해역이 남부에만 걸렸는데」) · 전체 해역 보기는 그대로 · 기상현황도 「동일하게 적용」.
 */
function flattenSingleSubRegion(container) {
    if (!container || typeof UserSettings === 'undefined' || !UserSettings.hasInterestZones()) return;
    const subs = container.querySelectorAll(':scope > .sub-region-section');
    if (subs.length !== 1) return;
    const list = subs[0].querySelector('.sub-region-list');
    if (!list) return;
    while (list.firstChild) container.insertBefore(list.firstChild, subs[0]);
    subs[0].remove();
}

// 대분류(동해·서해·남해)마다 펼쳐 둔 중분류 이름 — renderApp 이 목록을 새로 만들어도 그 칸을 펼친 채로 그리려고. [연계] ← renderApp
const _openAlertSubRegion = {};

function renderApp() {
    const seaSections = {
        '동해': document.getElementById('east-sea-list'),
        '서해': document.getElementById('west-sea-list'),
        '남해': document.getElementById('south-sea-list'),
        '제주': document.getElementById('jeju-sea-list')
    };

    const seaCounts = {
        '동해': document.getElementById('east-count'),
        '서해': document.getElementById('west-count'),
        '남해': document.getElementById('south-count'),
        '제주': document.getElementById('jeju-count')
    };

    // Clear content
    Object.values(seaSections).forEach(el => {
        if (el) el.innerHTML = '';
    });

    let counts = { '동해': 0, '서해': 0, '남해': 0, '제주': 0 };

    // Group by Sea (대분류) and SubRegion (중분류)
    const groups = {};        // 대분류별 그룹: { '동해': [[alert1, alert2], [alert3]], ... }
    const subGroups = {};     // 중분류별 그룹: { '동해남부해상': [[alert1, alert2]], ... }

    // [New] 동일 구역의 특보를 하나로 묶기
    const zoneAlertsMap = {};

    // 1. 메인 특보 데이터 기반으로 맵 구성
    appState.alerts.forEach(item => {
        if (item.isCoastal) return;
        if (typeof UserSettings !== 'undefined' && !UserSettings.isVisible(item.zoneName)) return;

        if (!zoneAlertsMap[item.zoneName]) {
            zoneAlertsMap[item.zoneName] = [];
        }
        zoneAlertsMap[item.zoneName].push(item);
    });

    // 2. [수정] 연안바다/평수구역 특보가 있는 경우, 해당 상위 구역(Parent)도 맵에 추가
    // (메인 특보가 없더라도 연안 특보를 보여주기 위해 카드를 생성해야 함)
    if (appState.coastalAlerts) {
        for (const [coastalName, alerts] of Object.entries(appState.coastalAlerts)) {
            if (alerts && alerts.length > 0) {
                // 이 연안구역이 속한 모든 상위 구역(Parent) 찾기
                for (const [parentName, subZones] of Object.entries(COASTAL_MAPPING)) {
                    // 공백 제거 및 부분 일치 비교 (KMA 데이터는 '평수구역'을 '평수구'로 줄여 보내는 경우가 많음)
                    const isMatch = subZones.some(sz => {
                        let szNorm = (sz.fullName || '').replace(/\s+/g, '');
                        let cNorm = coastalName.replace(/\s+/g, '');

                        // '평수구'로 끝나는 경우 '역'을 붙여서 비교 시도
                        if (cNorm.endsWith('평수구')) cNorm += '역';
                        if (szNorm.endsWith('평수구')) szNorm += '역';

                        return szNorm === cNorm || (szNorm.length > 5 && cNorm.length > 5 && (szNorm.startsWith(cNorm) || cNorm.startsWith(szNorm)));
                    });

                    if (isMatch) {
                        // 사용자가 설정에서 숨긴 구역은 건너뜀
                        if (typeof UserSettings !== 'undefined' && !UserSettings.isVisible(parentName)) continue;

                        if (!zoneAlertsMap[parentName]) {
                            // 메인 특보가 없는 경우 더미 객체 하나 추가 (구역명 보존 및 에러 방지용)
                            // dummy: true 속성을 통해 메인 특보가 없음을 createAlertElement에서 알 수 있음
                            zoneAlertsMap[parentName] = [{
                                zoneName: parentName,
                                isDummy: true,
                                // 기본값 설정
                                warnType: '',
                                level: '',
                                tmFc: '',
                                tmEf: '',
                                tmEd: ''
                            }];
                        }
                    }
                }
            }
        }
    }

    // 3. 예고시간이 발표 없이 지난 예비특보(prelim_lapsed.js) — 지금 특보·예비가 하나도 없는 해역만, 목록 맨 아래에 회색으로(2026-12-31).
    //   개수(「○개 해역」·「발표 ○건」)에는 넣지 않는다 — 지금 내려진 특보가 아니다.
    const normZone = (s) => String(s || '').replace(/[\s·.]/g, '');
    const alertZones = new Set(Object.keys(zoneAlertsMap).map(normZone));
    (typeof window.lapsedPrelims === 'function' ? window.lapsedPrelims() : []).forEach(z => {
        if (alertZones.has(normZone(z.zone))) return;
        if (typeof UserSettings !== 'undefined' && !UserSettings.isVisible(z.zone)) return;
        zoneAlertsMap[z.zone] = [{ zoneName: z.zone, lapsed: z }];
    });
    const isLapsed = (items) => !!items[0].lapsed;
    // 목록 순서: 특보(종전 정렬) 다음에 회색 카드
    const inOrder = (list) => sortAlertItems(list.filter(x => !isLapsed(x))).concat(list.filter(isLapsed));
    const cardOf = (items) => isLapsed(items) ? window.createLapsedPrelimCard(items[0].lapsed) : createAlertElement(items);
    const lapsedCounts = { '동해': 0, '서해': 0, '남해': 0, '제주': 0 };

    Object.keys(zoneAlertsMap).forEach(zoneName => {
        const items = zoneAlertsMap[zoneName];
        const subRegion = getSubRegion(zoneName) || '기타';
        const mainRegion = getMainRegion(subRegion);

        // 대분류 그룹에 배열(items) 추가
        if (!groups[mainRegion]) groups[mainRegion] = [];
        groups[mainRegion].push(items);

        // 중분류 그룹에 배열(items) 추가
        if (!subGroups[subRegion]) subGroups[subRegion] = [];
        subGroups[subRegion].push(items);
    });

    // console.log('Grouped items:', zoneAlertsMap);

    // Render with 2-level structure
    for (const [mainRegion, mainItems] of Object.entries(groups)) {
        if (!seaSections[mainRegion]) continue;

        const container = seaSections[mainRegion];

        // 해당 대분류의 중분류 목록
        const subRegionList = SEA_REGIONS[mainRegion]?.subRegions || [];

        // 제주는 중분류가 하나뿐이므로 서브헤더 없이 바로 렌더링
        if (mainRegion === '제주' || subRegionList.length <= 1) {
            // 정렬하여 렌더링
            const sortedItems = inOrder(mainItems);
            sortedItems.forEach(item => {
                (isLapsed(item) ? lapsedCounts : counts)[mainRegion]++;
                container.appendChild(cardOf(item));
            });
        } else {
            // 중분류별로 서브 섹션 생성
            subRegionList.forEach(subRegion => {
                const subItems = subGroups[subRegion];
                if (!subItems || subItems.length === 0) return;

                // 서브 섹션 컨테이너
                const subSection = document.createElement('div');
                subSection.className = 'sub-region-section';
                subSection.style.marginBottom = '14px';

                // 서브 헤더 (중분류명) - 해역보다 작고, 특보구역보다 크게
                const subHeader = document.createElement('div');
                subHeader.className = 'sub-region-header';
                subHeader.style.cssText = `
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    padding: 14px 16px;
                    background: linear-gradient(135deg, rgba(30, 60, 114, 0.8), rgba(42, 82, 152, 0.6));
                    border-radius: 10px;
                    margin-bottom: 10px;
                    cursor: pointer;
                    transition: all 0.3s ease;
                    border-left: 4px solid #4fc3f7;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
                `;
                const liveCount = subItems.filter(x => !isLapsed(x)).length;   // 회색 카드뿐이면 회색 뱃지
                subHeader.innerHTML = `
                    <span style="font-size: 1.0rem; font-weight: 700; color: #fff;">${subRegion}</span>
                    <span style="background: ${liveCount ? 'linear-gradient(135deg, #FFA726, #E65100)' : 'rgba(148,163,184,0.25)'}; padding: 4px 12px; border-radius: 12px; font-size: 0.85rem; font-weight: 600; color: #fff; margin-left: auto;">${liveCount ? liveCount + '개 해역' : '예고시간 지남 ' + subItems.length}</span>
                `;

                // 호버 효과 (그라디언트만 변경, 이동 없음)
                subHeader.onmouseenter = () => {
                    subHeader.style.background = 'linear-gradient(135deg, rgba(40, 80, 140, 0.9), rgba(52, 102, 180, 0.7))';
                };
                subHeader.onmouseleave = () => {
                    subHeader.style.background = 'linear-gradient(135deg, rgba(30, 60, 114, 0.8), rgba(42, 82, 152, 0.6))';
                };

                // 목록 컨테이너 (기본: 숨김)
                const listContainer = document.createElement('div');
                listContainer.className = 'sub-region-list';
                listContainer.style.display = 'none';
                listContainer.style.paddingLeft = '12px';

                // 토글 기능 (배타적 모드: 하나만 열림, 슬라이드 애니메이션)
                subHeader.onclick = () => {
                    const isCurrentlyHidden = listContainer.style.display === 'none';

                    // 같은 대분류 내 모든 중분류 아코디언 닫기 (애니메이션)
                    const parentSection = subSection.closest('.sea-section') || container;
                    parentSection.querySelectorAll('.sub-region-list').forEach(list => {
                        if (list !== listContainer && list.style.display !== 'none') {
                            slideUp(list);
                        }
                        const header = list.previousElementSibling;
                        if (header && list !== listContainer) {
                            header.style.marginLeft = '0';
                        }
                    });

                    // 클릭한 것이 닫혀있었다면 열기 (애니메이션)
                    if (isCurrentlyHidden) {
                        slideDown(listContainer);
                        subHeader.style.marginLeft = '4px';
                        _openAlertSubRegion[mainRegion] = subRegion;   // 다시 그려도 펼친 채로(아래 설명)
                        // [사용량] 특보현황 중분류(동해남부해상 등) "부모 해역" 펼침 → 1건
                        if (window.trackUsage) window.trackUsage('main.warn_region_open');
                    } else {
                        if (_openAlertSubRegion[mainRegion] === subRegion) delete _openAlertSubRegion[mainRegion];
                        slideUp(listContainer);
                        const icon = subHeader.querySelector('.fa-chevron-right');
                        if (icon) icon.style.transform = 'rotate(0deg)';
                        subHeader.style.marginLeft = '0';
                    }
                };

                // 아이템 추가 (정렬 적용)
                const sortedSubItems = inOrder(subItems);
                sortedSubItems.forEach(item => {
                    (isLapsed(item) ? lapsedCounts : counts)[mainRegion]++;
                    listContainer.appendChild(cardOf(item));
                });

                // 직전에 펼쳐 두었던 중분류면 펼친 채로 그린다 — 5분마다 다시 그려도(자료 새로고침) 접히지 않게.
                //   [2026-11-19 사용자] 큰 아코디언을 다시 펼쳤을 때 「그 아코디언 안에 직전에 펼쳐놨던 아코디언이 펼쳐져있게」.
                if (_openAlertSubRegion[mainRegion] === subRegion) {
                    listContainer.style.display = 'block';
                    subHeader.style.marginLeft = '4px';
                }

                subSection.appendChild(subHeader);
                subSection.appendChild(listContainer);
                container.appendChild(subSection);
            });
            flattenSingleSubRegion(container);   // 관심해역 보기 · 보이는 중분류가 하나뿐이면 중분류 줄을 뺀다(2026-12-11)
        }
    }

    const totalAlerts = appState.alerts.length;

    // --- Disable/Enable Sea Sections & Sort Order ---
    const alertContent = document.getElementById('alert-content');
    const errorMsg = document.getElementById('alert-error-message');
    const sections = []; // To store section elements with their counts logic

    // API 에러 처리
    if (appState.hasApiError) {
        if (errorMsg) errorMsg.classList.remove('hidden');

        // 모든 해역 섹션 숨기기 (count-badge 등은 무시됨)
        for (const [sea, section] of Object.entries(seaSections)) {
            if (section && section.parentElement) {
                section.parentElement.style.display = 'none';
            }
        }
        return; // 에러 상태에서는 여기서 렌더링 종료
    } else {
        // 정상 상태: 에러 메시지 숨기고 섹션 표시 복구
        if (errorMsg) errorMsg.classList.add('hidden');

        for (const [sea, section] of Object.entries(seaSections)) {
            if (section && section.parentElement) {
                section.parentElement.style.display = '';
            }
        }
    }

    for (const [sea, count] of Object.entries(counts)) {
        if (seaSections[sea]) {
            const sectionContainer = seaSections[sea].parentElement; // .sea-section

            if (sectionContainer) {
                // Store for sorting
                sections.push({ el: sectionContainer, count: count, id: sectionContainer.id });

                // Remove previous disabled state
                sectionContainer.classList.remove('disabled');
                const header = sectionContainer.querySelector('.sea-header');
                if (header) header.style.cursor = 'pointer';

                // Update count badge
                if (seaCounts[sea]) {
                    seaCounts[sea].textContent = `${count}개 해역`;

                    if (count === 0 && lapsedCounts[sea] > 0) {
                        // 특보는 없고 예고시간이 지난 예비만 남은 바다 — 회색 뱃지로 보인다
                        seaCounts[sea].textContent = `예고시간 지남 ${lapsedCounts[sea]}`;
                        sectionContainer.style.display = '';
                        seaCounts[sea].classList.add('zero');
                        sectionContainer.classList.remove('open');
                    } else if (count === 0) {
                        // 특보가 없으면 아코디언 자체를 숨김
                        sectionContainer.style.display = 'none';
                    } else {
                        // 특보가 있으면 표시
                        sectionContainer.style.display = '';
                        seaCounts[sea].classList.remove('zero');
                        // Start collapsed (as requested)
                        sectionContainer.classList.remove('open');
                    }
                }
            }
        }
    }

    // Sort sections: Alerts (count > 0) first, No Alerts last
    // Keep original order relative to each group (e.g., East, West, South, Jeju)
    const originalOrder = ['east-sea-section', 'west-sea-section', 'south-sea-section', 'jeju-sea-section'];

    sections.sort((a, b) => {
        const hasAlertA = a.count > 0;
        const hasAlertB = b.count > 0;

        if (hasAlertA && !hasAlertB) return -1; // A comes first
        if (!hasAlertA && hasAlertB) return 1;  // B comes first

        // If same status, keep original relative order
        return originalOrder.indexOf(a.id) - originalOrder.indexOf(b.id);
    });

    // Re-append in new order
    if (alertContent) {
        sections.forEach(item => {
            alertContent.appendChild(item.el);
        });
    }

    // --- Global Badge & Accordion State Logic ---
    // [자동 펼침은 앱을 처음 켤 때만 — 2026-11-19 사용자] 큰 아코디언이 한 번에 하나만 펼쳐지게 되면서(main-accordion/main_accordion_solo.js),
    //   자료를 새로 받을 때마다(5분마다·탭 이동·앱 복귀) 특보현황/기상현황을 다시 펼치면 사용자가 보던 아코디언이 갑자기 접힌다.
    //   질문 「앱 처음 켤 때만 자동」에 사용자가 「1-가」로 답함 → 서버 자료를 처음 받은 뒤 그리는 한 번만 펼치고 접는다.
    //   appState.lastUpdated 는 fetchAllData 가 자료를 받은 뒤에만 채운다 — 그 전에 다른 곳(settings.js)이 부른 renderApp 은 세지 않는다.
    const autoOpen = !_alertAccordionAutoDone && !!appState.lastUpdated;
    if (autoOpen) _alertAccordionAutoDone = true;
    const globalStatusContainer = document.querySelector('#main-accordion-header .header-status'); // 해역별 특보현황 헤더의 상태 배지 영역
    const mainHeader = document.getElementById('main-accordion-header');
    const mainBody = document.getElementById('main-accordion-body');

    // [New] 필터링된 알림 목록 재구성 (여기서 다시 계산해야 정확함)
    const filteredAlerts = appState.alerts.filter(a => {
        if (typeof UserSettings !== 'undefined') {
            return UserSettings.isVisible(a.zoneName);
        }
        return true;
    });

    // Count Active vs Preliminary (필터링된 목록 기준)
    const activeSet = new Set();
    const prelimSet = new Set();

    filteredAlerts.forEach(a => {
        if (a.isDummy) return;

        // 특보 구역명 기준으로 중복 제거 (동일 구역에 여러 특보가 있을 수 있으나 구역 수 기준인지 확인 필요)
        // 사용자는 "발효 ##건"이라고 했으므로 단순 특보 건수를 세는 것이 맞을 수 있으나 
        // 기존에는 해역(Zone) 수를 셌음. 여기서는 해역별 카드 수와 일치시키는 것이 안전함.
        // 하지만 flattenAlertsData에서 current/upcoming을 분리했으므로, 
        // 한 해역에 current, upcoming이 둘 다 있으면 각각 별도의 아이템이 됨.

        if (a.isPreliminary) {
            prelimSet.add(a.zoneName);
        } else {
            // 발효 중 (주의보/경보)
            activeSet.add(a.zoneName);
        }
    });

    const activeCount = activeSet.size;
    const prelimCount = prelimSet.size;
    const totalCount = activeCount + prelimCount;

    // [New] 헤더 텍스트 변경 로직
    // 필터링 여부 확인: UserSettings.settings에 false가 하나라도 있으면 필터링된 것으로 간주
    let isFiltered = false;
    if (typeof UserSettings !== 'undefined') {
        const settingsValues = Object.values(UserSettings.settings);
        // 설정값이 하나라도 있고, 그 중 false인 것이 있으면 필터링 상태
        // (기본값은 undefined일 수 있으나 settings 객체에 저장된 값은 true/false임)
        if (settingsValues.length > 0 && settingsValues.includes(false)) {
            isFiltered = true;
        }
    }

    // 관심해역 ⚙ — 관심해역을 아직 안 골랐을 때만(골랐으면 흐리게 사라진다)
    syncAlertZoneGear();

    // 1. 특보 현황 헤더
    const sectionTitle = document.querySelector('#main-accordion-header .section-title');
    if (sectionTitle) {
        if (isFiltered) {
            sectionTitle.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> 관심해역별 특보현황';
        } else {
            sectionTitle.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> 해역별 특보현황';
        }
    }

    // 2. 기상 현황 헤더
    const statusTitle = document.querySelector('#marine-status-accordion-header .section-title');
    if (statusTitle) {
        if (isFiltered) {
            statusTitle.innerHTML = '<i class="fa-solid fa-sun" style="color: #FFD700;"></i> 관심해역별 기상현황';
        } else {
            statusTitle.innerHTML = '<i class="fa-solid fa-sun" style="color: #FFD700;"></i> 해역별 기상현황';
        }
    }

    if (globalStatusContainer) {
        // Clear existing badges (except icon)
        // We need to keep the icon
        const icon = document.getElementById('main-accordion-icon');
        globalStatusContainer.innerHTML = ''; // Clear all
        globalStatusContainer.style.gap = '5px'; // Override CSS gap (12px)

        if (totalCount > 0) {
            // Add Active Badge (Red) - "발효"
            if (activeCount > 0) {
                const activeBadge = document.createElement('span');
                activeBadge.className = 'status-badge warning';
                activeBadge.textContent = `발효 ${activeCount}건`;
                globalStatusContainer.appendChild(activeBadge);
            }

            // Add Preliminary Badge (Orange) - "발표"
            if (prelimCount > 0) {
                const prelimBadge = document.createElement('span');
                prelimBadge.className = 'status-badge orange'; // Custom orange class
                prelimBadge.textContent = `발표 ${prelimCount}건`;
                globalStatusContainer.appendChild(prelimBadge);
            }

            // Start Expanded (필터링된 상태에서도 알림이 있으면 펼쳐짐) — 앱을 처음 켤 때만(아래 autoOpen 설명)
            if (autoOpen && mainBody && mainBody.classList.contains('collapsed')) {
                mainBody.classList.remove('collapsed');
                if (mainHeader) mainHeader.classList.remove('collapsed-state');
            }

            // 특보 있음: 빨간색 그라데이션 (CSS 클래스로 제어)
            if (mainHeader) {
                mainHeader.classList.remove('gradient-safe');
                mainHeader.classList.add('gradient-alert');
            }
        } else {
            // No Alerts (Green)
            const safeBadge = document.createElement('span');
            safeBadge.className = 'status-badge safe';

            // 텍스트 조건부 변경
            if (isFiltered) {
                safeBadge.textContent = '관심해역 특보 없음';
            } else {
                safeBadge.textContent = '전 해역 특보없음';
            }

            safeBadge.style.marginRight = '6px';
            globalStatusContainer.appendChild(safeBadge);

            // Start Collapsed — 앱을 처음 켤 때만
            if (autoOpen && mainBody && !mainBody.classList.contains('collapsed')) {
                mainBody.classList.add('collapsed');
                if (mainHeader) mainHeader.classList.add('collapsed-state');
            }

            // 특보 없음: 초록색 그라데이션으로 변경 (CSS 클래스로 제어)
            if (mainHeader) {
                mainHeader.classList.remove('gradient-alert');
                mainHeader.classList.add('gradient-safe');
            }
        }

        // Re-append icon logic removed

    }

    // [New] 기상현황 아코디언 자동 제어 로직
    // 특보(filtered)가 없으면 기상현황을 열어주고, 있으면 기상현황을 닫음 (Focus 집중)
    const statusBody = document.getElementById('marine-status-accordion-body');
    const statusHeader = document.getElementById('marine-status-accordion-header');

    if (statusBody && autoOpen) {
        if (totalCount > 0) {
            // 특보 있음 -> 기상현황 닫기 (특보에 집중)
            if (!statusBody.classList.contains('collapsed')) {
                statusBody.classList.add('collapsed');
                // 헤더 상태 변경이 필요하다면 추가 (보통 collapsed-state 등)
            }
        } else {
            // 특보 없음 -> 기상현황 열기 (볼 게 없으므로 기상정보 제공)
            if (statusBody.classList.contains('collapsed')) {
                statusBody.classList.remove('collapsed');
            }
        }
    }

    // 전체 현황 업데이트 로그
    // console.log('Total alerts displayed:', totalAlerts);
}

/**
 * 특보 카드 머리줄의 [📋 + 뱃지] 묶음이 해역명 아래 둘째 줄로 내려갔는지 보고, 내려갔을 때만 📋 를 뱃지 바로 왼쪽으로 붙인다.
 * 예: 「동해남부북쪽안쪽먼바다」(글자 크게) → 둘째 줄 오른쪽에 「📋 [풍랑 경보]」 / 「경북북부앞바다」 → 한 줄 「경북북부앞바다 📋 …… [풍랑 주의보]」 그대로
 * @param {HTMLElement} header - .alert-header
 * [연계] ← alertHeaderWrapObserver(크기가 바뀔 때마다 — 화면 폭·글자 크기·접힌 목록이 펼쳐질 때) / createAlertElement 가 등록.
 *        [2026-11-19 사용자] 「통보문 버튼이 오른쪽으로 정렬되어야 … 뱃지 바로 왼쪽에」 + 한 줄 카드는 종전처럼(「두 줄일 때만 뱃지 옆」).
 *        CSS 만으로는 「줄이 넘어갔는지」를 알 수 없어 위치를 재서 정한다.
 *        [2026-12-12 떨림 수정] 종전엔 「지금 배치」에서 재서, 두 배치의 폭이 몇 px 달라 그 사이 폭(예: 360px 화면·보통 글자의
 *        서해남부북쪽안쪽먼바다 카드 294px)에서 판정이 매 장면 뒤집혔다(제보: 「화면이 계속 떨리면서」). 이제는 늘 한 줄 배치로
 *        되돌려 놓고 잰 뒤 결과를 적용한다 — 같은 폭이면 언제나 같은 답이 나오므로 뒤집히지 않는다(같은 함수 안이라 중간 모습은 그려지지 않는다).
 */
function markAlertHeaderWrap(header) {
    const name = header.querySelector('.zone-name');
    const actions = header.querySelector('.alert-header-actions');
    const btn = actions && actions.querySelector('.alert-history-btn');
    if (!name || !btn) return;
    const badges = actions.querySelector('.alert-badges');
    const apply = (wrapped) => {
        btn.style.marginLeft = wrapped ? 'auto' : '4px';
        if (badges) {
            badges.style.flex = wrapped ? '0 0 auto' : '';
            // settings.js 가 .alert-badges 에 margin-left:auto !important 를 건다 — 그대로 두면 📋 와 나눠 가져 가운데로 뜬다
            if (wrapped) badges.style.setProperty('margin-left', '0', 'important');
            else badges.style.removeProperty('margin-left');
        }
    };
    apply(false);   // 판정 기준 = 한 줄 배치
    const wrapped = actions.getBoundingClientRect().top >= name.getBoundingClientRect().bottom - 2;
    apply(wrapped);
    if (actions.dataset.wrapped !== (wrapped ? '1' : '')) actions.dataset.wrapped = wrapped ? '1' : '';
}
// 판정은 다음 그림 차례(requestAnimationFrame)로 미룬다 — 크기 알림 안에서 바로 배치를 바꾸면 머리줄 높이가 그 자리에서 바뀌어
// 브라우저가 「ResizeObserver loop completed with undelivered notifications.」 화면 오류를 낸다
// (2026-12-19 재현: 폭 360px·글꼴이 늦게 온 화면에서 알림 안에서 머리줄 높이가 57→28px 로 바뀜. 같은 고침: shared/ui/text_fit.js).
const alertHeaderWrapObserver = (typeof ResizeObserver === 'function')
    ? new ResizeObserver((entries) => entries.forEach((e) => {
        const header = e.target;
        if (header.__wrapRaf) return;   // 이미 걸어 두었다 — 그때 지금 크기로 잰다
        header.__wrapRaf = requestAnimationFrame(() => { header.__wrapRaf = 0; if (header.isConnected) markAlertHeaderWrap(header); });
    }))
    : null;

function createAlertElement(items) {
    if (!Array.isArray(items)) items = [items];

    let zoneNameStr = '';
    let sortedAlerts = [];

    if (items.length > 0) {
        sortedAlerts = sortAlertItems(items);
        zoneNameStr = sortedAlerts[0].zoneName;
    }

    const data = sortedAlerts[0] || {};
    zoneNameStr = data.zoneName || '알 수 없는 구역';

    const template = document.getElementById('alert-item-template');
    const clone = template.content.cloneNode(true);
    const card = clone.querySelector('.alert-card');
    card.setAttribute('data-zone', zoneNameStr);   // [PC 화면] 카드를 누르면 특보 지도가 그 해역으로 간다(js/pc-layout/pc_layout.js)

    card.style.cssText = `
        padding: 10px 12px;
        margin-bottom: 6px;
        border-radius: 8px;
        background: rgba(30, 40, 60, 0.6);
        border: 1px solid rgba(255, 255, 255, 0.08);
        transition: all 0.2s ease;
    `;

    // [Fix] 모바일 화면에서 해역명과 뱃지가 겹칠 경우 자연스럽게 줄바꿈 허용 (문제 2 해결)
    const header = clone.querySelector('.alert-header');
    if (header) {
        header.style.flexWrap = 'wrap';
        header.style.rowGap = '6px';
        header.style.alignItems = 'center';
    }

    const zoneName = clone.querySelector('.zone-name');
    zoneName.innerHTML = '';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = (window.ZoneSplit && window.ZoneSplit.displayName) ? window.ZoneSplit.displayName(zoneNameStr) : zoneNameStr;   // 보이는 이름만 「전남광주…」(2026-11-28 — core/zone_split.js)
    zoneName.appendChild(nameSpan);

    // 원본 이름에 추가 정보(해제예고 등)가 있다면 함께 표시
    if (data.originalZoneName && data.originalZoneName !== data.zoneName) {
        let extraText = data.originalZoneName.replace(data.zoneName, '').trim();
        if (extraText) {
            const extraSpan = document.createElement('span');
            extraSpan.style.fontSize = '0.75rem';
            extraSpan.style.color = '#aaa';
            extraSpan.style.marginLeft = '6px';
            extraSpan.style.fontWeight = '400';
            extraSpan.textContent = extraText;
            zoneName.appendChild(extraSpan);
        }
    }

    zoneName.style.cssText = `
        font-size: 0.9rem;
        font-weight: 600;
        color: #e0e0e0;
        display: flex;
        align-items: center;
        flex-wrap: wrap;
    `;

    // [통보문 버튼] 해역명과 뱃지 사이에 삽입. 클릭 시 그 해역 「지금 특보」의 통보문(예비 → 발표 → 변경·연장 → 해제)을
    //   팝업으로 보여주고, 제목을 누르면 원문 PDF 모달이 열린다(PDF 가 없는 통보문은 본문 글이 펼쳐진다. 2026-11-18 통보문 기준 — 서버가 못 주면 종전 ef/list 목록).
    //   (과거엔 data.history(옛 weather.go.kr 크롤러)에 의존했으나 그 파이프라인이 비활성화돼
    //    버튼이 안 뜨던 死기능 → MMIS ef/list 기반 /api/zone-bulletins 로 재배선.)
    if (zoneNameStr && zoneNameStr !== '알 수 없는 구역') {
        const historyBtn = document.createElement('button');
        historyBtn.className = 'alert-history-btn';
        historyBtn.title = '통보문 보기';
        historyBtn.innerHTML = '<i class="fa-solid fa-file-lines" aria-hidden="true"></i>';
        historyBtn.style.cssText = `
            background: rgba(129, 212, 250, 0.15);
            border: 1px solid rgba(129, 212, 250, 0.3);
            width: 28px;
            height: 28px;
            border-radius: 6px;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 0.82rem;
            color: #81d4fa;
            transition: all 0.2s;
            flex-shrink: 0;
            margin-left: 4px;
        `;
        historyBtn.addEventListener('mouseenter', function () {
            historyBtn.style.background = 'rgba(129, 212, 250, 0.3)';
            historyBtn.style.borderColor = 'rgba(129, 212, 250, 0.5)';
        });
        historyBtn.addEventListener('mouseleave', function () {
            historyBtn.style.background = 'rgba(129, 212, 250, 0.15)';
            historyBtn.style.borderColor = 'rgba(129, 212, 250, 0.3)';
        });
        historyBtn.addEventListener('click', function (e) {
            e.stopPropagation(); // 카드 아코디언 토글 방지
            if (typeof window.showZoneBulletins === 'function') {
                window.showZoneBulletins(zoneNameStr);
            }
        });
        // 해역명(.zone-name) 뒤에 [📋 + 뱃지] 묶음(.alert-header-actions)으로 넣는다.
        //   [2026-11-19 사용자] 글자 크기를 키우거나 해역명이 길어 한 줄에 다 안 들어가면, 종전엔 📋 만 윗줄에
        //   남고 뱃지만 아랫줄로 내려갔다 → 「통보문 버튼과 뱃지 둘다 다음줄로」. 둘을 한 칸으로 묶어 같이 넘어가게 한다.
        //   한 줄에 들어갈 때 모양은 그대로(📋 는 해역명 바로 뒤, 뱃지는 오른쪽 끝).
        if (header) {
            const badgeEl = header.querySelector('.alert-badges');
            const actions = document.createElement('div');
            actions.className = 'alert-header-actions';
            actions.style.cssText = 'display:flex; align-items:center; gap:8px; flex:1 1 auto;';
            header.insertBefore(actions, badgeEl);   // badgeEl 이 없으면 끝에 붙는다
            actions.appendChild(historyBtn);
            if (badgeEl) actions.appendChild(badgeEl);
            // 둘째 줄로 내려갔을 때만 📋 를 뱃지 바로 왼쪽으로(아래 markAlertHeaderWrap) — 크기가 바뀔 때마다 다시 잰다
            if (alertHeaderWrapObserver) alertHeaderWrapObserver.observe(header);
        }
    }

    const badgeContainer = clone.querySelector('.alert-badges');
    badgeContainer.style.display = 'flex';
    badgeContainer.style.gap = '4px';
    badgeContainer.style.flexWrap = 'wrap';

    const now = getKfTime();
    const targetZoneName = data.zoneName || '';

    const getAlertScore = (type, lvl) => {
        const TYPE_RANK = { '태풍': 100, '풍랑': 10, '강풍': 10, '해일': 10, '호우': 10, '대설': 10, '기타': 0 };
        const LVL_RANK = { '경보': 5, '주의보': 2, '예비': 2, '기타': 0, '해제': 0, '': 0 };
        const tScore = TYPE_RANK[type] || (type && type.includes('태풍') ? 100 : 10);
        const lScore = LVL_RANK[lvl] || 0;
        return tScore + lScore;
    };

    let ledgerEntry = null;
    const targetRegId = data.regId; // API 데이터의 regId

    // 1단계: regId로 정밀 매칭 시도
    if (appState.alertStateHistory && targetRegId && appState.alertStateHistory[targetRegId]) {
        ledgerEntry = appState.alertStateHistory[targetRegId];
    }

    // 2단계: 실패 시 명칭 기반 매칭 (Fallback)
    if (!ledgerEntry && appState.alertStateHistory) {
        const normalizeName = (s) => (s || '').replace(/[\s·.()]/g, '').trim();
        const normTarget = normalizeName(targetZoneName);

        for (const [regId, zoneData] of Object.entries(appState.alertStateHistory)) {
            const normKo = normalizeName(zoneData.korName || zoneData.regKo || '');
            if (normKo === normTarget) {
                ledgerEntry = zoneData;
                break;
            }
        }
    }

    let currentInView = null;
    let transitionBadge = null;
    let publishEntry = null; // 예정된 변경사항

    // [A안 적용] 장부에서 activeAlert와 upcomingAlert를 분리하여 참조
    // 마이그레이션 호환: current 필드가 있으면 구형 포맷으로 처리
    if (ledgerEntry) {
        // 신형 포맷 (activeAlert + upcomingAlert)
        if (ledgerEntry.activeAlert) {
            const curr = ledgerEntry.activeAlert;
            const currLevel = (curr.wrnLvl === '경보' || (curr.wrnLvl && curr.wrnLvl.includes('경보'))) ? '경보' :
                (curr.wrnLvl === '주의보' || (curr.wrnLvl && curr.wrnLvl.includes('주의'))) ? '주의보' :
                    (curr.wrnLvl === '예비' || (curr.wrnLvl && curr.wrnLvl.includes('예비'))) ? '예비' : '기타';

            currentInView = {
                warnType: curr.wrnTp || curr.warnType || '풍랑',
                level: currLevel,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmCc: curr.tmCc,
                tmYn: curr.tmYn,
                rawTmEf: curr.rawTmEf || '',
                isFromHistory: true
            };
        }

        if (ledgerEntry.upcomingAlert) {
            const upcoming = ledgerEntry.upcomingAlert;
            const upLevel = (upcoming.wrnLvl === '경보' || (upcoming.wrnLvl && upcoming.wrnLvl.includes('경보'))) ? '경보' :
                (upcoming.wrnLvl === '주의보' || (upcoming.wrnLvl && upcoming.wrnLvl.includes('주의'))) ? '주의보' :
                    (upcoming.wrnLvl === '예비' || (upcoming.wrnLvl && upcoming.wrnLvl.includes('예비'))) ? '예비' : '기타';

            publishEntry = {
                warnType: upcoming.wrnTp || upcoming.warnType || '풍랑',
                level: upLevel,
                tmFc: upcoming.tmFc,
                tmEf: upcoming.tmEf,
                tmCc: upcoming.tmCc,
                tmYn: upcoming.tmYn,
                rawTmEf: upcoming.rawTmEf || '',
                isFromHistory: true
            };
        }

        // 구형 포맷 호환 (current 필드가 있는 경우)
        if (!currentInView && !publishEntry && ledgerEntry.current) {
            const curr = ledgerEntry.current;
            const currLevel = (curr.wrnLvl === '경보' || (curr.wrnLvl && curr.wrnLvl.includes('경보'))) ? '경보' :
                (curr.wrnLvl === '주의보' || (curr.wrnLvl && curr.wrnLvl.includes('주의'))) ? '주의보' :
                    (curr.wrnLvl === '예비' || (curr.wrnLvl && curr.wrnLvl.includes('예비'))) ? '예비' : '기타';

            const currData = {
                warnType: curr.wrnTp || curr.warnType || '풍랑',
                level: currLevel,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmCc: curr.tmCc,
                tmYn: curr.tmYn,
                rawTmEf: curr.rawTmEf || '',
                isFromHistory: true
            };

            if (curr.status === 'active') {
                currentInView = currData;
            } else if (curr.status === 'publish') {
                publishEntry = currData;
            }
        }
    }

    // [Fallback] 장부에 데이터가 없을 때만 API 데이터를 현재 상태로 간주
    // 장부에 데이터가 있으면 장부 기준으로 처리하므로 Fallback 불필요
    if (!ledgerEntry && !currentInView && data && !data.isDummy && data.warnType && data.level) {
        if (!data.isPreliminary) {
            currentInView = {
                ...data,
                level: (data.level === '경보' || (data.level && data.level.includes('경보'))) ? '경보' : '주의보'
            };
        }
    }

    // [단순화] 격상/격하 배지 계산 로직 제거됨

    let upcomingFromApi = [];
    const seenTmFc = new Set();

    // 1. 장부의 publishEntry가 있으면 가장 먼저 등록 (우선순위)
    if (publishEntry && publishEntry.tmFc) {
        seenTmFc.add(publishEntry.tmFc);
    }
    // currentInView도 기등록 처리
    if (currentInView && currentInView.tmFc) {
        seenTmFc.add(currentInView.tmFc);
    }

    sortedAlerts.forEach(alert => {
        if (!alert.warnType || !alert.level) return;
        const cleanEf = String(alert.tmEf || '').replace(/[^0-9]/g, '');
        const isFuture = cleanEf && cleanEf.length >= 12 && now < cleanEf;

        if (isFuture || alert.isPreliminary) {
            // 이미 장부 데이터(publishEntry/currentInView)로 처리된 동일 시각 데이터는 제외
            if (alert.tmFc && seenTmFc.has(alert.tmFc)) return;

            upcomingFromApi.push(alert);
            if (alert.tmFc) seenTmFc.add(alert.tmFc);
        }
    });



    if (currentInView) {
        const badge = document.createElement('span');
        badge.className = 'status-badge warning';
        badge.textContent = `${currentInView.warnType} ${currentInView.level}`;
        badgeContainer.appendChild(badge);


    }

    // [보정] API 파싱 오류나 장부 오류로 인해 예비특보와 주의보가 동시에 잡히는 경우
    // 장부(History) 여부와 상관없이, 예비특보가 존재하는데 주의보가 떠있다면(경보 제외)
    // 그리고 두 특보의 발표시각(tmFc)이 같다면, 이는 100% 동일 데이터를 잘못 해석한 것이다.
    if (publishEntry && currentInView) {
        // level 비교를 느슨하게 하여 '주의보' 뿐만 아니라 '주의' 등도 포함
        const curLvl = currentInView.level || '';
        const pubLvl = publishEntry.level || '';

        if (pubLvl.includes('예비') && !curLvl.includes('경보')) {
            // 발표 시각이 같으면 동일 알림의 중복 해석이므로 제거
            if (publishEntry.tmFc === currentInView.tmFc) {
                currentInView = null;
                activeFromApi = [];
            }
        }
    }


    // [수정] publishEntry(예정된 변경)가 있으면 배지 생성
    // [추가 수정] currentInView가 있으면 배지는 생성하지 않음 (current 우선)
    if (publishEntry) {
        let direction = '';
        if (currentInView) {
            const curScore = getAlertScore(currentInView.warnType, currentInView.level);
            const pubScore = getAlertScore(publishEntry.warnType, publishEntry.level);
            direction = curScore > pubScore ? '격하' : curScore < pubScore ? '격상' : '';
        }

        // [수정] currentInView가 없을 때만 예비 배지 생성
        if (!currentInView) {
            const badge = document.createElement('span');
            badge.className = 'status-badge preliminary';
            const cleanType = (publishEntry.warnType || '').replace('주의보', '').replace('경보', '').trim();
            badge.textContent = `${cleanType} 예비`;
            badgeContainer.appendChild(badge);
        }

        // 상세 영역 표시를 위해 리스트에 추가 (중복 방지는 위에서 처리됨)
        upcomingFromApi.unshift({
            ...publishEntry,
            _isUpcoming: true,
            _direction: direction
        });
    }

    // [중복 뱃지 생성 로직 제거됨] - 사용자 요청으로 Revert

    // 추가적인 upcoming 정보들 배지 생성
    // [수정] currentInView가 있으면 upcoming 배지는 생성하지 않음
    if (!currentInView) {
        upcomingFromApi.forEach(upcoming => {
            if (upcoming._isUpcoming) return; // 이미 publishEntry로 처리된 것 스킵

            const badge = document.createElement('span');
            badge.className = 'status-badge preliminary';
            const cleanType = (upcoming.warnType || '').replace('주의보', '').replace('경보', '').trim();
            badge.textContent = `${cleanType} 예비`;
            badgeContainer.appendChild(badge);
        });
    }

    if (badgeContainer.children.length === 0) {
        const safeBadge = document.createElement('span');
        safeBadge.className = 'status-badge safe';
        safeBadge.textContent = '관심해역 특보 없음';
        safeBadge.style.opacity = '0.6';
        badgeContainer.appendChild(safeBadge);
    }

    // [통보문 기준 — 관리자 [통보문]] 「자식만 특보」 부모 카드(data.js kidsOnly): 부모 자신은 특보가 아니다 →
    //   부모 이름 옆에는 등급 배지 대신 「일부 해역만」만 단다. 등급 배지는 실제로 특보가 내려진 아래 연안바다·평수구역 줄에 붙는다.
    //   사용자 2026-11-18: 「부모해역명 오른쪽에 풍랑주의보를 빼고 일부해역만 이라고만 뱃지가 달렸으면 좋겠어. 오해하기 좋잖아.」
    //   실자료 1건(수도권 2025 8-29호 「인천·경기남부앞바다(먼평수구역)」). MMIS 자료에는 kidsOnly 가 없어 일반 화면은 그대로다.
    const kidsOnly = sortedAlerts.some((a) => a && a.kidsOnly);
    if (kidsOnly) {
        badgeContainer.innerHTML = '';
        const partBadge = document.createElement('span');
        partBadge.className = 'status-badge kids-only';
        partBadge.textContent = '일부 해역만';
        partBadge.style.cssText = 'background: rgba(148,163,184,0.18); color: #e2e8f0; border: 1px dashed rgba(226,232,240,0.55);';
        badgeContainer.appendChild(partBadge);
    }

    // [격상 가능성 — 2026-11-19] 기상청이 「풍랑경보로 변경될 가능성」「태풍특보로 변경될 가능성」을 알린 해역이면 첫 뱃지에 🔺를 달고,
    //   아래 상세 영역(첫 특보의 해제예정 줄 다음)에 빨강 상자를 그린다 — escalation.js. 「일부 해역만」 카드에는 달지 않는다(부모 자신은 특보가 아니다).
    //   사용자: 「[풍랑주의보] 뱃지 안에 [풍랑주의보(올라가는 느낌의 이모지)]」 · 「태풍가능성때 해역뱃지 그대로 동일하게 유지」
    const escalations = (!kidsOnly && typeof window.zoneEscalations === 'function')
        ? window.zoneEscalations(zoneNameStr, { current: currentInView, upcoming: upcomingFromApi }) : [];
    // [다가오는 특보로 본 오르내림 — 2026-11-20] 글에 적힌 「가능성」이 없어도, 다가오는 특보가 지금보다 높으면 🔺(그 특보가 발효될 때까지),
    //   낮으면 초록 ▼ 를 단다(escalation.js zoneTrend — 예비특보는 견주지 않는다). 실제 발표가 나와 「가능성」 안내(빨강 상자)가 사라져도 🔺 는 남는다.
    //   사용자: 「뱃지에는 올라가는 표시가 경보가 될때까지 남아있었으면」 · 「초록색 하단으로 표시되는 삼각형이(격상과는 반대) 뱃지안에」
    //   둘이 엇갈리면(글은 오른다는데 다가오는 특보는 낮다) 발표된 쪽을 따른다 — 초록 ▼.
    const trend = (!kidsOnly && typeof window.zoneTrend === 'function') ? window.zoneTrend({ current: currentInView, upcoming: upcomingFromApi }) : '';
    if (trend === 'down' || trend === 'up' || escalations.length) {
        const firstBadge = badgeContainer.querySelector('.status-badge.warning, .status-badge.preliminary');
        // 두 화살표는 같은 꼴(같은 글자 크기·같은 세모 글자, 색과 방향만 다르다 — 사용자 2026-11-20 「화살표 세모가 동일한 스타일로 구성될 수 있도록 통일」). 종전 오르는 쪽은 그림 글자 🔺 였다.
        if (firstBadge) { const down = trend === 'down', d = document.createElement('span'); d.className = 'badge-trend ' + (down ? 'badge-trend-down' : 'badge-trend-up'); d.textContent = down ? '▼' : '▲'; d.setAttribute('aria-label', down ? '낮은 단계로 내려갈 예정' : '높은 단계로 올라갈 예정·가능성'); firstBadge.appendChild(document.createTextNode(' ')); firstBadge.appendChild(d); }
    }

    // 상세 정보 영역 표시용 데이터 리스트 구성
    const detailedAlertList = [];
    const seenDetailTmFc = new Set();

    // 1. 현재 발효 중인 특보 등록
    if (currentInView) {
        detailedAlertList.push({ ...currentInView, _isCurrent: true });
        if (currentInView.tmFc) seenDetailTmFc.add(currentInView.tmFc);
    }

    // 2. 다가오는(예비) 특보 등록
    upcomingFromApi.forEach(up => {
        // 이미 등록된 정보와 발표시각(tmFc)이 같으면 완벽한 중복이므로 제외
        if (up.tmFc && seenDetailTmFc.has(up.tmFc)) return;

        detailedAlertList.push({ ...up, _isUpcoming: true });
        if (up.tmFc) seenDetailTmFc.add(up.tmFc);
    });

    const details = clone.querySelector('.alert-details');
    details.innerHTML = '';

    // 평균 파고/풍속 박스 (헤더와 발표시각 사이)
    // 박스는 inline-flex 로 컨텐츠 폭에 맞춰지므로 .zone-avg-row 래퍼로 우측 정렬
    // 빈 row 를 미리 만들어 두고, 첫 시도 → 실패 시 onReady 로 재시도.
    // [중요] isConnected 체크 금지 — clone(carddetails) 자체가 아직 document
    //        에 attach 되기 전이라 row.isConnected=false. 분리 노드에 append
    //        는 무해.
    if (window.ZoneAvg && typeof window.ZoneAvg.createBox === 'function') {
        const row = document.createElement('div');
        row.className = 'zone-avg-row';
        details.appendChild(row);
        const tryAttach = () => {
            if (row.querySelector('.zone-avg-box')) return;
            const box = window.ZoneAvg.createBox(data.zoneName);
            if (box) row.appendChild(box);
        };
        tryAttach();
        if (typeof window.ZoneAvg.onReady === 'function') {
            window.ZoneAvg.onReady(tryAttach);
        }
    }

    const formatAlertTime = (timeStr) => {
        // [표시 포맷] formatWarningTime 이 "M월 D일(라벨) H시 / Hs시~He시" 를 반환 →
        //   월 포함 그대로 사용 (사용자 요구: 월 표시 + 상대일자 라벨 + 시단위).
        return formatWarningTime(timeStr);
    };

    const createRow = (label, value, color) => {
        const row = document.createElement('div');
        row.style.cssText = 'display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 0.85rem;';
        row.innerHTML = `<span style="color: #8b949e;">${label}</span><span style="color: ${color || '#e6edf3'}; font-weight: 500;">${value || '정보 없음'}</span>`;
        return row;
    };

    // 「자식만 특보」 부모 카드: 부모 자신의 발표·발효·해제 시각은 없다(자식 것을 부모 줄에 적으면 부모 전체가 특보인 것처럼 읽힌다) → 안내 한 줄만.
    //   어느 자식인지는 아래 연안바다 목록을 만들면서 채운다. 시각은 그 자식 줄 아래에 펼쳐 보인다.
    let kidsOnlyNote = null;
    const kidsOnlyNames = [];
    if (kidsOnly) {
        kidsOnlyNote = document.createElement('div');
        kidsOnlyNote.className = 'kids-only-note';
        kidsOnlyNote.style.cssText = 'margin: 4px 0 2px; padding: 8px 10px; border-radius: 8px; background: rgba(148,163,184,0.12); border: 1px dashed rgba(226,232,240,0.4); color: #e2e8f0; font-size: 0.85rem; line-height: 1.5;';
        kidsOnlyNote.textContent = '이 해역 전체가 아니라 아래 일부 해역에만 특보가 내려져 있습니다.';
        details.appendChild(kidsOnlyNote);
    }

    detailedAlertList.forEach((alert, idx) => {
        if (alert.isDummy || kidsOnly) return;

        // [수정] 다가오는 특보인 경우: 현재 특보가 이미 위에 있을 때만(idx > 0) [다가오는 특보] 타이틀과 구분선 표시
        if (alert._isUpcoming) {
            if (idx > 0) {
                const divider = document.createElement('div');
                divider.style.cssText = 'height: 1px; background: rgba(255,255,255,0.1); margin: 12px 0 8px 0; border-top: 1px dashed rgba(255,255,255,0.05);';
                details.appendChild(divider);

                const upcomingHead = document.createElement('div');
                upcomingHead.style.cssText = 'color: #ffb74d; font-size: 0.75rem; font-weight: 700; margin-bottom: 6px; display: flex; align-items: center; gap: 4px;';

                // [수정] '예비' 레벨은 '주의보'로 치환하여 표시 ("예비 예정" -> "주의보 예정")
                let displayLevel = alert.level;
                if (displayLevel === '예비') displayLevel = '주의보';

                upcomingHead.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> [다가오는 특보] ${alert.warnType} ${displayLevel} 예정`;
                details.appendChild(upcomingHead);
            }
        }
        // [수정] '현재 발효 중' 타이틀은 사용자 요청으로 인해 표시하지 않음 (공간 절약 및 디자인 깔끔화)

        details.appendChild(createRow('발표시각', formatAlertTime(alert.tmFc)));
        details.appendChild(createRow('발효시각', formatAlertTime(alert.tmEf)));
        // [수정D] 실제 해제예고(clrNtcTm/tmCc) 값이 있으면 표시 — 발표대기(발효 전이나 정식
        //   발표라 해제예고 보유) 케이스 포함. 순수 예비(해제예고 없음)는 '정보 없음'.
        //   기존엔 isPreliminary(발효 전)면 무조건 숨겨, 발표대기의 실제 해제예고가 가려졌음.
        let releaseTime = '정보 없음';
        const rawRelease = (alert.tmCc || alert.tmYn || alert.tmEd || '').trim();
        if (rawRelease.length > 2 && rawRelease !== '일') {
            releaseTime = formatAlertTime(rawRelease);
        }
        details.appendChild(createRow('해제예정', releaseTime, '#69f0ae'));
        // [격상 가능성] 첫 특보의 해제예정 줄 바로 아래 — 한 번만
        if (escalations.length && !details.querySelector('.zone-escalation')) escalations.forEach((it) => details.appendChild(window.renderZoneEscalation(it)));
    });

    const findCoastalZones = (zName) => {
        if (!zName) return null;
        const norm = zName.replace(/[\s·.]/g, '');
        for (const [key, val] of Object.entries(COASTAL_MAPPING)) {
            if (key.replace(/[\s·.]/g, '') === norm) return val;
        }
        return null;
    };

    const coastalZones = findCoastalZones(data.zoneName);
    if (coastalZones && coastalZones.length > 0) {
        const coastalContainer = document.createElement('div');
        coastalContainer.className = 'coastal-zones';
        coastalContainer.style.marginTop = '12px';
        coastalContainer.style.borderTop = '1px solid rgba(255,255,255,0.1)';
        coastalContainer.style.paddingTop = '12px';

        const coastalTitle = document.createElement('div');
        coastalTitle.style.cssText = 'font-size: 0.85rem; color: #8b949e; margin-bottom: 8px;';
        coastalTitle.textContent = '연안바다/평수구역';
        coastalContainer.appendChild(coastalTitle);

        const findCoastalAlert = (fullName) => {
            const normalizedTarget = (fullName || '').replace(/\s+/g, '');
            for (const [key, alerts] of Object.entries(appState.coastalAlerts || {})) {
                const normalizedKey = key.replace(/\s+/g, '');
                if (normalizedKey === normalizedTarget) return alerts;
                // 부분 일치 허용 (구역/수구 등 truncation 대응)
                if (normalizedKey.length > 10 && normalizedTarget.length > 10) {
                    if (normalizedKey.startsWith(normalizedTarget) || normalizedTarget.startsWith(normalizedKey)) return alerts;
                }
            }
            return null;
        };

        const sortedCoastal = [...coastalZones].sort((a, b) => {
            const alertA = findCoastalAlert(a.fullName);
            const alertB = findCoastalAlert(b.fullName);
            if (alertA && !alertB) return -1;
            if (!alertA && alertB) return 1;
            return 0;
        });
        sortedCoastal.forEach(coastal => {
            const coastalAlert = findCoastalAlert(coastal.fullName);
            const coastalItem = createCoastalElement(coastal, coastalAlert, data.zoneName);
            coastalContainer.appendChild(coastalItem);
            // 「자식만 특보」 부모 카드: 특보가 있는 자식(예비 아님) 이름을 안내에 적고, 그 줄의 시각을 미리 펼친다(부모 줄에 시각이 없으므로)
            if (kidsOnlyNote && Array.isArray(coastalAlert) && coastalAlert.some((a) => a && a.level && a.level !== '예비')) {
                kidsOnlyNames.push(coastal.name);
                const box = coastalItem.querySelector('.coastal-detail-box');
                if (box) box.style.display = 'block';
            }
        });
        if (kidsOnlyNote && kidsOnlyNames.length) kidsOnlyNote.innerHTML = '이 해역 <b>전체가 아니라</b> 아래 <b>' + kidsOnlyNames.join('·') + '</b>에만 특보가 내려져 있습니다.';   // 이름은 mappings.js 고정값
        details.appendChild(coastalContainer);
    }

    const buoys = BUOY_MAPPING[data.zoneName];
    if (buoys && buoys.length > 0) {
        const buoyContainer = document.createElement('div');
        buoyContainer.className = 'buoy-section';
        buoyContainer.style.cssText = 'margin-top: 12px; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 12px;';

        const buoyTitle = document.createElement('div');
        buoyTitle.style.cssText = 'font-size: 0.85rem; color: #8b949e; margin-bottom: 10px;';
        buoyTitle.innerHTML = BUOY_SVG_ICON + ' 관측부이 <span style="color:#69f0ae;font-size:0.75rem">(' + buoys.length + ')</span>';
        buoyContainer.appendChild(buoyTitle);

        const btnContainer = document.createElement('div');
        btnContainer.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px;';

        const infoArea = document.createElement('div');
        infoArea.className = 'buoy-info-area';
        infoArea.style.cssText = 'display: none; background: rgba(68, 138, 255, 0.1); border-radius: 8px; padding: 12px; border: 1px solid rgba(68, 138, 255, 0.2);';

        buoys.forEach(buoy => {
            const btn = document.createElement('button');
            btn.className = 'buoy-btn buoy-status-btn';
            btn.textContent = buoy.name;
            btn.dataset.buoyId = buoy.id;

            // renderApp() 시점에는 appState.buoyData가 이미 로드됨 → 즉시 판단
            const hasData = appState.buoyData && appState.buoyData[buoy.id];
            const defaultColor = hasData ? '#ccc' : '#ff6b6b';
            const defaultBorder = hasData ? 'rgba(255,255,255,0.3)' : 'rgba(255,107,107,0.5)';

            // transition(background/border-color) 제거: paint 속성 transition 이
            //   안드로이드 WebView 합성 레이어 사각 백킹 잔상(버튼 잘림)을 유발.
            btn.style.cssText = `padding: 6px 14px; border-radius: 16px; border: 1px solid ${defaultBorder}; background: rgba(255,255,255,0.08); color: ${defaultColor}; font-size: 0.85rem; cursor: pointer;`;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (btn.classList.contains('active')) {
                    btn.classList.remove('active');
                    if (typeof _applyBuoyDefaultStyle === 'function') _applyBuoyDefaultStyle(btn);
                    infoArea.style.display = 'none';
                    return;
                }
                btnContainer.querySelectorAll('.buoy-btn').forEach(b => {
                    b.classList.remove('active');
                    if (typeof _applyBuoyDefaultStyle === 'function') _applyBuoyDefaultStyle(b);
                });
                btn.classList.add('active');
                btn.style.backgroundColor = 'rgba(68, 138, 255, 0.3)';
                btn.style.color = '#448aff';
                btn.style.borderColor = '#448aff';
                infoArea.style.display = 'block';
                displayBuoyInfo(buoy, infoArea);
            });
            btnContainer.appendChild(btn);
        });

        buoyContainer.appendChild(btnContainer);
        buoyContainer.appendChild(infoArea);
        details.appendChild(buoyContainer);
    }

    // 펼치기/접기
    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => {
        if (e.target.closest('.coastal-item') || e.target.closest('.buoy-btn') || e.target.closest('.buoy-info-area') || e.target.closest('.alert-history-btn')) return;
        e.stopPropagation();

        const isCurrentlyHidden = details.classList.contains('hidden');

        // 1. 다른 모든 알림 카드를 닫음 (전체 문서 범위에서)
        document.querySelectorAll('.alert-details').forEach(otherDetails => {
            otherDetails.classList.add('hidden');
        });
        // Arrow rotation logic removed


        // 2. 현재 카드만 토글 (이전에 닫혀있었다면 열기)
        if (isCurrentlyHidden) {
            details.classList.remove('hidden');
            // arrow rotation removed

        }
    });

    const actionsContainer = document.createElement('div');
    actionsContainer.className = 'card-action-btns';
    actionsContainer.style.cssText = 'display: flex; gap: 8px; margin-top: 15px;';

    // 기상예보 버튼 (앞바다: 단기예보, 먼바다: 해구기상 기반)
    if (typeof showSeaForecastTable === 'function') {
        const forecastBtn = document.createElement('button');
        forecastBtn.innerHTML = '기상예보';
        forecastBtn.style.cssText = 'flex: 1; padding: 12px 8px; background: linear-gradient(135deg, #ffd54f, #ff9800, #f57c00); color: #1a1e2e; border: none; border-radius: 8px; font-size: 0.85rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: transform 0.2s; box-shadow: 0 2px 8px rgba(255, 152, 0, 0.3);';
        forecastBtn.addEventListener('click', (e) => { e.stopPropagation(); showSeaForecastTable(data.zoneName); });
        actionsContainer.appendChild(forecastBtn);
    }

    const zoneViewBtn = document.createElement('button');
    zoneViewBtn.innerHTML = '해구기상';
    zoneViewBtn.style.cssText = 'flex: 1; padding: 12px 8px; background: linear-gradient(135deg, #e94560, #0f3460); color: white; border: none; border-radius: 8px; font-size: 0.85rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: transform 0.2s;';
    // [클릭 동작]
    //   index2(해양종합정보가 있는 페이지) : 해구도 + 특보구역 토글 ON, 해당
    //                                       해역 중심으로 이동, 그 특보구역
    //                                       테두리를 5초간 깜빡여 강조.
    //                                       그 자리에서 해구를 두 번 누르면
    //                                       기상 모달까지 자연스럽게 이어짐.
    //   그 외(index1 등)                   : 기존 동작 유지 (특보정보 탭 →
    //                                       해구기상 서브탭으로 전환).
    //   매핑(ZONE_OVERLAY_CONFIG) 이 없는 해역은 좌표를 못 구하므로
    //   index2 라도 fallback 으로 showZoneOverlay 호출.
    zoneViewBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.__SEAGNAL_PAGE === 'index2'
            && typeof window.goToOceanMapByZone === 'function'
            && typeof ZONE_OVERLAY_CONFIG !== 'undefined'
            && ZONE_OVERLAY_CONFIG[data.zoneName]) {
            // 해구도 + 특보구역 둘 다 강제 ON
            if (typeof window.setMarineZoneGridVisible === 'function') {
                window.setMarineZoneGridVisible(true);
            }
            if (typeof window.setWarnZoneVisible === 'function') {
                window.setWarnZoneVisible(true);
            }
            if (window.goToOceanMapByZone(data.zoneName)) {
                // goToOceanMapByZone 내부 setTimeout(300) + animate(400) 후
                // 깜빡임 시작 → 사용자가 화면 다 본 뒤 강조 효과 인지.
                // 또한 setWarnZoneVisible(true) 로 막 시작된 lazy fetch 가
                // 끝날 시간을 같이 벌어주는 효과 (flashWarnZone 내부 retry 도 있음).
                setTimeout(function () {
                    if (typeof window.flashWarnZone === 'function') {
                        window.flashWarnZone(data.zoneName);
                    }
                }, 800);
                return;
            }
        }
        // [제거됨] 레거시 해구도 이미지 지도 fallback(showZoneOverlay) — index2 미표출 잔재로 삭제.
        //   매핑 44해역은 위 OL 분기에서 return하므로 영향 없음. 미매핑 해역(울릉도·독도 등)은 no-op.
    });
    actionsContainer.appendChild(zoneViewBtn);


    if (WINDY_URL_MAPPING[data.zoneName]) {
        const windyBtn = document.createElement('button');
        windyBtn.innerHTML = '윈디';
        windyBtn.style.cssText = 'flex: 1; padding: 12px 8px; background: linear-gradient(135deg, #00c6ff, #0072ff); color: white; border: none; border-radius: 8px; font-size: 0.85rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: transform 0.2s;';
        windyBtn.addEventListener('click', (e) => { e.stopPropagation(); showWindyPopup(data.zoneName); });
        actionsContainer.appendChild(windyBtn);
    }

    // ──────────────────────────────────────────────────────────────
    // [index2 전용] "종합정보" 버튼
    // ──────────────────────────────────────────────────────────────
    // - 해양종합정보 탭으로 이동 + 해당 특보구역 중심 좌표 바텀시트 오픈
    // - index1 에서는 __SEAGNAL_PAGE 가 'index2' 가 아니므로 이 블록 통째 스킵
    //   → 기존 3버튼만 노출되어 기존 UX 유지
    // - ZONE_OVERLAY_CONFIG 에 매핑 없는 구역은 좌표 조회 불가라 버튼 미표시
    // - 실제 클릭 처리는 window.goToOceanMapByZone (js/ocean_cctv.js) 가 담당
    // - 버튼이 4개가 되므로 기존 3버튼의 padding/font 를 축소해 4등분에 맞춤
    if (window.__SEAGNAL_PAGE === 'index2'
        && typeof ZONE_OVERLAY_CONFIG !== 'undefined'
        && ZONE_OVERLAY_CONFIG[data.zoneName]
        && typeof window.goToOceanMapByZone === 'function') {
        const prevBtns = actionsContainer.querySelectorAll('button');
        prevBtns.forEach((b) => {
            b.style.padding   = '10px 4px';
            b.style.fontSize  = '0.78rem';
        });
        const allBtn = document.createElement('button');
        allBtn.innerHTML = '종합정보';
        allBtn.style.cssText = 'flex: 1; padding: 10px 4px; background: linear-gradient(135deg, #14b8a6, #0f766e); color: white; border: none; border-radius: 8px; font-size: 0.78rem; font-weight: 600; cursor: pointer; white-space: nowrap; transition: transform 0.2s; box-shadow: 0 2px 8px rgba(20, 184, 166, 0.3);';
        // [클릭 동작] windy.js 의 종합정보 버튼과 동일 (해구기상과는 레이어 조합만 다름)
        //   1) 특보구역 ON  / 2) 해구도 OFF / 3) 기상부이 ON
        //   4) goToOceanMapByZone → 5) 800ms 뒤 flashWarnZone
        allBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (typeof window.setWarnZoneVisible === 'function') {
                window.setWarnZoneVisible(true);
            }
            if (typeof window.setMarineZoneGridVisible === 'function') {
                window.setMarineZoneGridVisible(false);
            }
            const buoyBtn = document.getElementById('ocean-buoy-toggle-btn');
            if (buoyBtn && !buoyBtn.classList.contains('active')) {
                buoyBtn.click();
            }
            if (window.goToOceanMapByZone(data.zoneName)) {
                setTimeout(function () {
                    if (typeof window.flashWarnZone === 'function') {
                        window.flashWarnZone(data.zoneName);
                    }
                }, 800);
            }
        });
        actionsContainer.appendChild(allBtn);
    }

    // [구역 분할 2026-11-26] 새 두 구역(제주도남서쪽·남동쪽바깥먼바다) 카드는 해구기상·윈디·종합정보를 회색으로 두고, 누르면 안내만 띄운다 —
    //   사용자 확정 「윈디 … 종합정보 버튼도 비활성화 … "기상청 특보구역 변경에 따른 수정 진행 중입니다." 토스트」「해구기상도 비활성」.
    //   「기상예보」는 연다(사용자 2026-11-27 「기상예보 버튼 열어줘」 — 지방청 단기예보 PDF 가 새 두 구역 줄을 따로 실어 그대로 읽힌다, 위에서 만든 진짜 버튼을 그대로 쓴다).
    //   위에서 만든 버튼(일부는 매핑이 없어 안 생긴다)을 걷어내고 네 칸을 같은 크기로 다시 놓는다.
    if (window.ZoneSplit && window.ZoneSplit.isPending(data.zoneName)) {
        const liveForecast = [...actionsContainer.querySelectorAll('button')].find((b) => b.textContent.trim() === '기상예보');
        actionsContainer.innerHTML = '';
        if (liveForecast) {
            liveForecast.style.padding = '10px 4px';
            liveForecast.style.fontSize = '0.78rem';
            actionsContainer.appendChild(liveForecast);
        }
        [['해구기상', 'linear-gradient(135deg, #e94560, #0f3460)', 'white'],
         ['윈디', 'linear-gradient(135deg, #00c6ff, #0072ff)', 'white'], ['종합정보', 'linear-gradient(135deg, #14b8a6, #0f766e)', 'white']].forEach(([label, bg, fg]) => {
            actionsContainer.appendChild(window.ZoneSplit.makeDisabledButton(label, '',
                `flex: 1; padding: 10px 4px; background: ${bg}; color: ${fg}; border: none; border-radius: 8px; font-size: 0.78rem; font-weight: bold;`));
        });
    }

    details.appendChild(actionsContainer);
    return card;
}

