/**
 * ============================================================================
 * 파일명: js/alert_push.js
 * 역할: 해양특보 알림 관리 모달 (발표/발효/해제/격상/직접발송/이력)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin.js(관리자 인증/토큰·showUnifiedAdminModal), admin/pagination_helper.js
 *  - 서버 API      : /api/push-custom, /api/admin/push-test-device(이 휴대폰에만 시험 발송), /api/push-history(/*), /api/push-subscriber-stats
 *                    (직접 발송 탭의 「일반 사용자 웹 구독 받기」 스위치는 js/push/web_push.js 가 그린다 — /api/web-subscribe-status · /api/admin/web-subscribe)
 *                    /api/push-custom 의 platform('android'|'ios') = 직접 발송 「안드로이드 구독자에게만」·「iOS 구독자에게만」(2026-12-14)
 *  - 마크업        : index2.html #alert-management-modal, #alert-admin-inner-content, #custom-push-confirm-overlay, #zone-selection-area 등
 *  - 나를 쓰는 곳  : admin.js·admin_collect.js (관리자 센터 '특보 관리' 진입 시 window.showAlertManagementModal 호출)
 * ============================================================================
 *
 * [설명]
 * - showAlertManagementModal(): 알림 관리 모달 열기
 * - switchAlertAdminTab(): 탭 전환
 * - renderAlertAdminContent(): 탭별 콘텐츠 렌더링
 * - sendManualPushFromGroup(): 수동 발송 핸들러
 * - renderCustomPushTab(): 직접 발송 탭
 * - renderHistoryTab(): 발송 이력 탭
 *
 * [로딩 순서] admin_collect.js 이후, app_init.js 이전
 * [원본] history.js에서 분리
 * ============================================================================
 */

// ============================================================================
// (A) Mock 데이터 (데모용)
// ============================================================================
let MOCK_ALERT_HISTORY = [];

function generateMockAlertHistory() {
    MOCK_ALERT_HISTORY.push({
        id: 'pub_1', tab: 'publish', type: 'auto',
        time: '26.01.03 07:00', pushStatus: 'sent', pushTime: '15:30',
        title: '풍랑주의보 발표', zones: ['울산앞바다', '경북남부앞바다'], grade: 'warning',
        items: [
            { zone: '울산앞바다', tmEf: '26.01.03 09:00', tmRl: '26.01.03 18:00' },
            { zone: '경북남부앞바다', tmEf: '26.01.03 09:00', tmRl: '26.01.03 18:00' }
        ]
    });
    MOCK_ALERT_HISTORY.push({
        id: 'pub_2', tab: 'publish', type: 'auto',
        time: '26.01.03 07:00', pushStatus: 'pending', pushTime: null,
        title: '풍랑주의보 발표', zones: ['부산앞바다', '거제시동부앞바다'], grade: 'advisory',
        items: [
            { zone: '부산앞바다', tmEf: '26.01.03 10:00', tmRl: '26.01.03 20:00' },
            { zone: '거제시동부앞바다', tmEf: '26.01.03 10:00', tmRl: '26.01.03 22:00' }
        ]
    });
    MOCK_ALERT_HISTORY.push({
        id: 'act_1', tab: 'active', type: 'auto',
        time: '26.01.03 09:00', badge: 'active', pushStatus: 'sent', pushTime: '09:00',
        title: '풍랑경보 발효', zones: ['인천·경기북부앞바다'], grade: 'warning',
        items: [{ zone: '인천·경기북부앞바다', tmRl: '26.01.03 18:00' }]
    });
    MOCK_ALERT_HISTORY.push({
        id: 'lvl_1', tab: 'level', type: 'auto',
        time: '26.01.03 15:00', badge: 'upgrade', pushStatus: 'sent', pushTime: '15:00',
        title: '풍랑주의보 → 풍랑경보', zones: ['제주도북부앞바다'], grade: 'warning',
        items: [{ zone: '제주도북부앞바다', tmRl: '26.01.03 22:00' }]
    });
    MOCK_ALERT_HISTORY.push({
        id: 'cust_1', tab: 'custom_history', type: 'manual',
        time: '26.01.03 15:30', pushStatus: 'sent', count: 245,
        target: '전남서부남해앞바다, 전남동부남해앞바다',
        title: '긴급 해양 안전 공지',
        content: '현재 남해 서부 해역에 강한 돌풍이 예상되오니 소형 선박은 안전한 곳으로 대피하시기 바랍니다.'
    });
    MOCK_ALERT_HISTORY.push({
        id: 'cust_2', tab: 'custom_history', type: 'manual',
        time: '26.01.02 09:00', pushStatus: 'sent', count: 512,
        target: '전체 해역', title: '시스템 점검 안내',
        content: '26.01.02 10:00 ~ 12:00 서비스 점검 예정입니다.'
    });
}
generateMockAlertHistory();

// ============================================================================
// (B) 알림 관리 모달
// ============================================================================
window.showAlertManagementModal = function () {
    if (!adminAuthenticated.alert) return;
    const existingModal = document.getElementById('alert-management-modal');
    if (existingModal) existingModal.remove();

    const tabs = [
        { id: 'publish', name: '발표', icon: 'fa-bullhorn' },
        { id: 'active', name: '발효', icon: 'fa-check-circle' },
        { id: 'change-time', name: '시각변경', icon: 'fa-clock' },
        { id: 'release', name: '해제', icon: 'fa-check' },
        { id: 'level', name: '격상/격하', icon: 'fa-arrow-up-right-dots' },
        { id: 'custom', name: '직접 발송', icon: 'fa-paper-plane' },
        { id: 'history', name: '발송 이력', icon: 'fa-history' }
    ];

    const modal = document.createElement('div');
    modal.id = 'alert-management-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.8);backdrop-filter:blur(4px);animation:fadeIn 0.2s;';
    modal.innerHTML = '<div style="background:linear-gradient(135deg,#1e293b,#0f172a);border-radius:16px;width:95%;max-width:600px;max-height:85vh;box-shadow:0 25px 50px -12px rgba(0,0,0,0.5);display:flex;flex-direction:column;overflow:hidden;border:1px solid rgba(255,255,255,0.1);"><div style="background:linear-gradient(135deg,#ef4444,#b91c1c);padding:16px 20px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;position:sticky;top:0;z-index:10;"><h3 style="margin:0;color:#fff;font-size:1.1rem;font-weight:700;display:flex;align-items:center;gap:10px;text-shadow:0 1px 2px rgba(0,0,0,0.2);"><i class="fa-solid fa-tower-broadcast"></i> 해양특보 알림 관리</h3><button onclick="document.getElementById(\'alert-management-modal\').remove();" style="background:rgba(255,255,255,0.2);border:none;color:#fff;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:1.2rem;display:flex;align-items:center;justify-content:center;transition:background 0.2s;"><i class="fa-solid fa-xmark"></i></button></div><div style="display:flex;background:rgba(0,0,0,0.2);padding:0;border-bottom:1px solid rgba(255,255,255,0.1);position:sticky;z-index:10;backdrop-filter:blur(10px);width:100%;">' + tabs.map(function(t) { return '<button class="alert-admin-tab" data-tab="' + t.id + '" onclick="window.switchAlertAdminTab(\'' + t.id + '\')" style="flex:1;padding:12px 2px;border:none;background:transparent;color:#94a3b8;cursor:pointer;font-weight:600;font-size:0.75rem;transition:all 0.2s;white-space:nowrap;border-bottom:2px solid transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:0;"><i class="fa-solid ' + t.icon + '" style="font-size:0.9rem;"></i><span>' + t.name + '</span></button>'; }).join('') + '</div><div id="alert-management-content" style="padding:20px;flex:1;overflow-y:auto;background:#0f172a;"><div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 데이터를 불러오는 중...</div></div></div>';

    document.body.appendChild(modal);
    window.switchAlertAdminTab('publish');
};

// ============================================================================
// (C) 탭 전환
// ============================================================================
window.switchAlertAdminTab = function (tabId) {
    document.querySelectorAll('.alert-admin-tab').forEach(function(btn) {
        if (btn.dataset.tab === tabId) {
            btn.style.color = '#fff';
            btn.style.borderBottomColor = '#ef4444';
            btn.style.background = 'rgba(255,255,255,0.05)';
        } else {
            btn.style.color = '#94a3b8';
            btn.style.borderBottomColor = 'transparent';
            btn.style.background = 'transparent';
        }
    });
    window.renderAlertAdminContent(tabId);
};

// ============================================================================
// (D) 탭별 콘텐츠 렌더링
// ============================================================================
window.renderAlertAdminContent = async function (tabId, targetContainer) {
    var container = targetContainer || document.getElementById('alert-management-content');
    if (!container) return;
    if (tabId === 'custom') { window.renderCustomPushTab(container); return; }
    if (tabId === 'history' || tabId === 'typhoon' || tabId === 'location') {
        // [탭 재진입 리셋] 첫 진입 시 1페이지부터 시작.
        _pushHistoryPage = 1;
        // 태풍 발생/소멸·위치기반 상단 탭은 발송 이력을 해당 카테고리로 필터링해 보여준다.
        //   (이력 기록의 tab 값: 'typhoon' / 'location' — 필터 cat 과 동일)
        historyFilter.cat = (tabId === 'history') ? 'all' : tabId;
        window.renderHistoryTab(container);
        return;
    }

    var pushHistory = [];
    try { var hRes = await fetch('/api/push-history'); if (hRes.ok) pushHistory = await hRes.json(); } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **보낸 기록이 빈 채로** 그려진다 — 「보낸 적이 없다」와 같아 보인다.
        console.warn('[알림] 발송 이력 조회 실패 — 이력 없이 그린다:', e && e.message);
    }

    var allAlerts = [...appState.alerts].filter(function(a) { return !a.isCoastal && !a.zoneName.includes('연안바다') && !a.zoneName.includes('평수구역'); });

    var filteredItems = [];
    if (tabId === 'publish') {
        filteredItems = allAlerts.filter(function(a) {
            return (a.isPreliminary || a.command === '1' || a.command === '발표') && !(a.command === '변경' || a.command === '변경발표' || a.command === '6' || a.command === '2' || a.command === '시각변경');
        });
    } else if (tabId === 'active') {
        filteredItems = allAlerts.filter(function(a) { return a.command !== '3' && a.command !== '해제'; });
    } else if (tabId === 'change-time') {
        // [시각변경] 발표시각/발효시각 변경 명령만 별도 탭으로 분리.
        // command === '2' 또는 '시각변경' 인 항목들이 여기에 모인다.
        // 기존에는 publish 탭에 묶여 있어 시각 변경 발송 흐름이 발표와 섞였음.
        filteredItems = allAlerts.filter(function(a) { return a.command === '2' || a.command === '시각변경'; });
    } else if (tabId === 'release') {
        filteredItems = allAlerts.filter(function(a) {
            return a.command === '3' || a.command === '해제' || ((!a.isPreliminary || a.tmCcExplicit) && a.tmEd && a.tmEd.trim() !== '' && a.tmEd !== '정보 없음' && a.tmEd !== '미정' && !a.tmEd.includes('00일'));
        });
    } else if (tabId === 'level') {
        filteredItems = allAlerts.filter(function(a) { return a.command === '변경' || a.command === '변경발표' || a.command === '6'; });
    }

    var uniqueAlertMap = new Map();
    filteredItems.forEach(function(item) {
        var uniqueKey = item.zoneName + '_' + item.warnType + '_' + item.level;
        var existing = uniqueAlertMap.get(uniqueKey);
        var itemTime = String(item.tmFc || '').replace(/[^0-9]/g, '');
        var existingTime = existing ? String(existing.tmFc || '').replace(/[^0-9]/g, '') : '';
        if (!existing || itemTime > existingTime) uniqueAlertMap.set(uniqueKey, item);
    });
    var finalizedItems = Array.from(uniqueAlertMap.values());

    var cardGroups = {};
    var nowStr = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().replace(/[-T:Z]/g, '').substring(0, 12);

    finalizedItems.forEach(function(item) {
        var isLevelChange = item.command === '변경' || (item.level && item.level.includes('경보'));
        var statusType = (item.level && item.level.includes('경보')) ? '격상' : ((item.level && item.level.includes('주의보') && item.command === '변경') ? '격하' : '정규');

        /**
         * 표시용 일자 문자열을 정렬 가능한 숫자 키로 변환.
         * '정보 없음' / '미정' / 빈값 등은 가장 큰 값('999999999999') 으로 두어 정렬 시 뒤로.
         * tmFc/tmEf 가 비어있는 알림이 시간순 정렬에서 자연스럽게 끝에 위치하도록 함.
         */
        var getCompareValue = function(dStr) {
            if (!dStr || dStr === '정보 없음' || dStr === '미정' || dStr.trim() === '일') return '999999999999';
            var numeric = dStr.replace(/[^0-9]/g, '');
            if (numeric.length === 12) return numeric;
            var dayMatch = dStr.match(/(\d+)일/);
            var hourMatch = dStr.match(/\((\d+)시/);
            if (dayMatch) {
                var now2 = new Date();
                return now2.getFullYear() + String(now2.getMonth() + 1).padStart(2, '0') + dayMatch[1].padStart(2, '0') + (hourMatch ? hourMatch[1].padStart(2, '0') : '00') + '00';
            }
            if (!numeric || numeric.length === 0) return '999999999999';
            return numeric.padEnd(12, '0');
        };

        var efCompare = getCompareValue(item.tmEf);
        var edCompare = getCompareValue(item.tmEd);
        var isActuallyActive = item.isPreliminary ? false : (efCompare <= nowStr);
        var isActuallyReleased = (item.isPreliminary || !isActuallyActive) ? false : (edCompare <= nowStr);
        var isWaiting = tabId === 'release' ? (edCompare > nowStr) : (item.isPreliminary || efCompare > nowStr);

        var typeKey = item.warnType + (item.level || '');
        var primaryTime = item.tmFc;
        if (tabId === 'active') primaryTime = item.tmEf;
        else if (tabId === 'release') primaryTime = item.tmYn || item.tmEd || '정보 없음';

        var groupKey = statusType + '_' + typeKey + '_' + primaryTime;
        var subKey = 'default';
        if (tabId === 'publish') subKey = item.tmEf;
        else if (tabId === 'active') subKey = item.tmEd || '정보 없음';

        var isTimeChanged = item.command === '2' || item.command === '시각변경';
        var headerTimeDisplay = isNaN(Number(primaryTime)) ? (primaryTime === '정보 없음' ? '해제 시각 미정' : primaryTime) : primaryTime;
        if (primaryTime && primaryTime.length === 12 && !isNaN(Number(primaryTime))) {
            headerTimeDisplay = '26.' + primaryTime.substring(4, 6) + '.' + primaryTime.substring(6, 8) + ' ' + primaryTime.substring(8, 10) + ':' + primaryTime.substring(10, 12);
        }

        if (!cardGroups[groupKey]) {
            cardGroups[groupKey] = {
                key: groupKey, headerTime: headerTimeDisplay, rawTime: primaryTime,
                tmFc: item.tmFc, statusType: statusType, typeName: item.warnType, level: item.level,
                isPreliminary: item.isPreliminary, isTimeChanged: isTimeChanged,
                isWaiting: isWaiting, isActuallyActive: isActuallyActive, isActuallyReleased: isActuallyReleased,
                isLevelChange: isLevelChange,
                prevLevel: item.prevLevel || (statusType === '격상' ? '주의보' : (statusType === '격하' ? '경보' : null)),
                prevTypeName: (statusType === '격상' || statusType === '격하') ? item.warnType : null,
                subGroups: {}
            };
        }

        if (!cardGroups[groupKey].subGroups[subKey]) {
            cardGroups[groupKey].subGroups[subKey] = { tmEf: item.tmEf, tmYn: item.tmEd, tmFc: item.tmFc, zones: [] };
        }

        var fullName = item.zoneName.split('(')[0].trim();
        if (!cardGroups[groupKey].subGroups[subKey].zones.includes(fullName)) {
            cardGroups[groupKey].subGroups[subKey].zones.push(fullName);
        }
    });

    var sortedGroups = Object.values(cardGroups).sort(function(a, b) {
        if (a.isWaiting !== b.isWaiting) return a.isWaiting ? 1 : -1;
        return String(b.rawTime).localeCompare(String(a.rawTime));
    });

    if (sortedGroups.length === 0) {
        container.innerHTML = '<div style="text-align:center;padding:60px 20px;color:#64748b;"><i class="fa-solid fa-clipboard-check" style="font-size:3rem;margin-bottom:15px;opacity:0.3;"></i><p style="font-size:1.1rem;font-weight:600;">현재 해당 탭의 특보 데이터가 없습니다.</p><p style="font-size:0.85rem;margin-top:5px;">기상청 데이터가 수집되면 자동으로 타임라인이 형성됩니다.</p></div>';
        return;
    }

    var html = '';
    sortedGroups.forEach(function(group) {
        var timeDisplay = group.headerTime;
        var isSent = pushHistory.some(function(h) {
            var tabMatch = (group.isLevelChange ? h.tab === 'level' : (h.tab === tabId || h.tab.startsWith(tabId)));
            if (!tabMatch) return false;
            if (h.tmRef && group.tmFc && h.tmRef === group.tmFc) return true;
            var contentMatch = h.content && h.content.includes(group.typeName) && h.time && group.headerTime && h.time.includes(group.headerTime.substring(4, 10));
            return contentMatch && (h.tab === tabId || (h.tab && h.tab.startsWith(tabId)));
        });

        var sentLog = isSent ? pushHistory.find(function(h) {
            var tabMatch = (group.isLevelChange ? h.tab === 'level' : (h.tab === tabId || (h.tab && h.tab.startsWith(tabId))));
            if (!tabMatch) return false;
            if (h.tmRef && group.tmFc && h.tmRef === group.tmFc) return true;
            return h.content && h.content.includes(group.typeName) && h.time && group.headerTime && h.time.includes(group.headerTime.substring(4, 10));
        }) : null;

        var isAuto = sentLog && sentLog.type === 'auto';
        var pushResult = isSent ? (isAuto ? '자동 발송완료' : '수동 발송완료') : '발송 대기';
        var statusText = '';

        if (tabId === 'active' || tabId === 'level') {
            if (group.isTimeChanged) {
                statusText = '<span style="color:#38bdf8;"><i class="fa-solid fa-clock-rotate-left"></i> 시각 변경</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            } else if (group.isWaiting) {
                statusText = '<span style="color:#f59e0b;"><i class="fa-solid fa-hourglass-start"></i> 발효 대기 중</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            } else if (group.isActuallyReleased) {
                statusText = '<span style="color:#22c55e;"><i class="fa-solid fa-check-double"></i> 해제 완료</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            } else {
                var liveLabel = '발효 중';
                if (group.isLevelChange) liveLabel = group.level + '로 ' + group.statusType;
                statusText = '<span style="color:#ef4444;"><i class="fa-solid fa-satellite-dish"></i> ' + liveLabel + '</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            }
        } else if (tabId === 'release') {
            if (group.isWaiting) {
                statusText = '<span style="color:#10b981;"><i class="fa-solid fa-clock"></i> 해제 예정</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            } else {
                statusText = '<span style="color:#22c55e;"><i class="fa-solid fa-check-double"></i> 해제 완료</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            }
        } else if (tabId === 'publish') {
            if (group.isActuallyActive) {
                statusText = '<span style="color:#22c55e;">발효 완료</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            } else {
                statusText = '<span style="color:#f59e0b;"><i class="fa-solid fa-hourglass-start"></i> 발효 대기</span> <span style="color:rgba(255,255,255,0.2);margin:0 5px;">|</span> <span style="color:' + (isSent ? '#22c55e' : '#94a3b8') + ';">' + pushResult + '</span>';
            }
        } else {
            statusText = isSent ? '수동 발송완료' : '발송 대기';
        }

        var statusBadge = '<div style="font-size:0.75rem;font-weight:700;display:flex;align-items:center;">' + statusText + '</div>';
        var displayLevel = group.level || '';
        if ((displayLevel === '예비' || group.isPreliminary) && (tabId === 'active' || tabId === 'release' || tabId === 'level' || tabId === 'publish' || tabId === 'change-time')) displayLevel = '주의보';

        var tabSymbol = '📢'; var tabLabel = '발표';
        if (tabId === 'active') { tabSymbol = '🚨'; tabLabel = '발효'; }
        else if (tabId === 'change-time') { tabSymbol = '🕐'; tabLabel = '시각변경'; }
        else if (tabId === 'release') { tabSymbol = '✅'; tabLabel = '해제'; }
        else if (tabId === 'level') {
            var isUp = (group.level || '').includes('경보');
            tabSymbol = isUp ? '🔺' : '🔻'; tabLabel = isUp ? '격상' : '격하';
            if (group.typeName.includes('태풍')) tabSymbol = '🌀';
        }

        var fullTitle = group.typeName + displayLevel;
        var displayLabelText = fullTitle.includes(tabLabel) ? '' : tabLabel;

        // Build sub-content
        var subContent = '';
        if (tabId === 'release') {
            var allZones = [];
            Object.values(group.subGroups).forEach(function(sub) { sub.zones.forEach(function(z) { if (!allZones.includes(z)) allZones.push(z); }); });
            subContent = '<div style="line-height:1.6;"><div style="color:#e2e8f0;font-size:0.85rem;font-weight:600;margin-bottom:4px;">ㅇ 대상해역(' + allZones.length + '): <span style="font-weight:400;color:#94a3b8;">' + allZones.join(', ') + '</span></div></div>';
        } else {
            var keys = Object.keys(group.subGroups).sort();
            subContent = keys.map(function(k) {
                var sub = group.subGroups[k];
                var uniqueZones = Array.from(new Set(sub.zones));
                var zStr = uniqueZones.join(', ');
                var count = uniqueZones.length;
                var subInfo = '';
                if (tabId === 'active') {
                    var ed = typeof formatDate === 'function' ? formatDate(sub.tmYn) : sub.tmYn;
                    subInfo = '<div style="color:#94a3b8;font-size:0.85rem;margin-top:2px;">- 해제예정: <span style="color:#69f0ae;">' + ed + '</span></div>';
                } else if (tabId === 'publish' || tabId === 'change-time') {
                    var ef = typeof formatDate === 'function' ? formatDate(sub.tmEf) : sub.tmEf;
                    subInfo = '<div style="color:#94a3b8;font-size:0.85rem;margin-top:2px;">- 발효예정: <span style="color:#fff;">' + ef + '</span></div>';
                } else if (tabId === 'level') {
                    var ed2 = typeof formatDate === 'function' ? formatDate(sub.tmYn) : sub.tmYn;
                    subInfo = '<div style="color:#94a3b8;font-size:0.85rem;margin-top:2px;">- 해제예정: <span style="color:#69f0ae;">' + ed2 + '</span></div>';
                }
                return '<div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px dashed rgba(255,255,255,0.1);"><div style="font-size:0.95rem;line-height:1.4;"><span style="color:#cbd5e1;font-weight:600;">ㅇ 대상해역(' + count + '):</span> <span style="color:#e2e8f0;">' + zStr + '</span></div>' + subInfo + '</div>';
            }).join('');
        }

        // Button area
        var buttonArea = '';
        if (tabId === 'level' && group.isWaiting) {
            // 격상/격하는 발효 대기 중이어도 발표는 완료 → 수동발송 허용
            buttonArea = '<button onclick="window.sendManualPushFromGroup(\'' + group.key + '\', \'' + tabId + '\')" style="background:' + (isSent ? '#475569' : '#ef4444') + ';color:#fff;border:none;padding:5px 12px;border-radius:6px;font-size:0.75rem;font-weight:800;cursor:pointer;">수동발송</button>';
        } else if ((tabId === 'active' || tabId === 'release') && group.isWaiting) {
            buttonArea = '';
        } else if (tabId === 'active' && group.isLevelChange) {
            buttonArea = '<div style="background:rgba(255,255,255,0.05);color:#64748b;padding:5px 12px;border-radius:6px;font-size:0.7rem;font-weight:700;border:1px solid rgba(255,255,255,0.05);">격상/격하 탭에서 관리</div>';
        } else {
            buttonArea = '<button onclick="window.sendManualPushFromGroup(\'' + group.key + '\', \'' + tabId + '\')" style="background:' + (isSent ? '#475569' : '#ef4444') + ';color:#fff;border:none;padding:5px 12px;border-radius:6px;font-size:0.75rem;font-weight:800;cursor:pointer;">수동발송</button>';
        }

        var titleIcon = group.isTimeChanged ? '🕐' : tabSymbol;
        var titleSuffix = group.isTimeChanged ? ((tabId === 'publish' || tabId === 'change-time') ? '발효시각 변경' : '해제시각 변경') : (group.isWaiting && tabId === 'level' ? (group.statusType + ' 예정') : displayLabelText);

        html += '<div style="background:rgba(30,41,59,0.5);border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin-bottom:18px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.1);"><div style="padding:12px 16px;background:rgba(255,255,255,0.03);display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(255,255,255,0.05);"><div style="font-size:0.85rem;font-weight:700;color:#cbd5e1;display:flex;align-items:center;"><i class="fa-regular fa-calendar-check" style="margin-right:8px;"></i> ' + timeDisplay + ' <span style="color:rgba(255,255,255,0.1);margin:0 10px;">|</span> ' + statusBadge + '</div>' + buttonArea + '</div><div style="padding:16px;"><div style="font-size:1.05rem;color:#fff;font-weight:800;margin-bottom:15px;display:flex;align-items:center;gap:8px;">' + titleIcon + ' ' + fullTitle + ' ' + titleSuffix + '</div>' + subContent + '</div></div>';
    });

    window._currentAdminCardGroups = cardGroups;
    container.innerHTML = html;
};

// ============================================================================
// (E) 수동 발송 핸들러
// ============================================================================
window.sendManualPushFromGroup = async function (groupKey, tabId) {
    if (!confirm('해당 그룹의 시나리오 메시지를 정말 수동으로 발송하시겠습니까?')) return;
    var groups = window._currentAdminCardGroups;
    if (!groups || !groups[groupKey]) return alert('오류: 그룹 정보를 찾을 수 없습니다.');
    var group = groups[groupKey];

    var items = Object.values(group.subGroups).map(function(sub) {
        return { zones: sub.zones, tmFc: (group.headerTime || '').replace(/[^0-9]/g, ''), tmEf: sub.tmEf, tmEd: sub.tmEd, tmYn: sub.tmEd };
    });

    try {
        var btn = document.activeElement;
        var originalText = btn ? btn.innerText : '';
        if (btn) btn.innerText = '전송 중...';

        var res = await fetch('/api/push-custom', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                isManualGroupSend: true,
                payload: {
                    templateId: tabId === 'level' ? (group.statusType === '격상' ? (group.isWaiting ? 'level_upgrade_publish' : 'level_upgrade_active') : (group.isWaiting ? 'level_downgrade_publish' : 'level_downgrade_active')) : tabId,
                    typeName: group.typeName, level: group.level || '', items: items,
                    isTimeChanged: group.isTimeChanged, prevTypeName: group.prevTypeName || null, prevLevel: group.prevLevel || null
                }
            })
        });
        if (res.ok) {
            // 새 이력이 추가되었으므로 캐시 무효화 — 이력 탭 재진입 시 최신 fetch
            // (executeCustomPush 와 동일 패턴)
            _invalidateHistoryCache();
            var sentInfo = null;
            try { sentInfo = await res.json(); } catch (parseErr) { console.warn('[alert_push] 발송 응답을 읽지 못함:', parseErr && parseErr.message); }
            //   기록 저장만 실패한 때 — 이력에 안 남아 이 카드가 「발송 대기」로 보인다. 다시 누르면 같은 푸시가 또 나간다.
            alert(sentInfo && sentInfo.historySaved === false
                ? '발송되었습니다.\n\n⚠ 푸시는 나갔지만 발송 기록을 저장하지 못했습니다. 이 카드가 「발송 대기」로 보여도 다시 보내지 마세요.'
                : '성공적으로 발송 요청되었습니다.');
            window.switchAlertAdminTab(tabId);
        }
        else { var err = await res.text(); alert('발송 실패: ' + err); if (btn) btn.innerText = originalText; }
    } catch (e) { alert('네트워크 오류: ' + e.message); }
};

// ============================================================================
// (F) 직접 발송 탭
// ============================================================================
window.renderCustomPushTab = async function (container) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';

    // 발송 이력과 구독자 통계를 동시에 가져옴
    // - history: 최근 발송 이력 (직접 발송 탭 내부에서 참조)
    // - _subscriberStats: 해역별 구독자 수 (체크박스 옆에 표시 + 대상 인원 카운터)
    var history = [];
    window._subscriberStats = null;
    try {
        var [histRes, statsRes] = await Promise.all([
            fetch('/api/push-history'),
            fetch('/api/push-subscriber-stats')
        ]);
        if (histRes.ok) history = await histRes.json();
        if (statsRes.ok) window._subscriberStats = await statsRes.json();
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **이력·구독자 수가 빈 채로** 그려진다 —
        //   「보낸 적이 없다·구독자가 없다」와 같아 보인다.
        console.warn('[알림] 이력·구독자 통계 조회 실패 — 빈 값으로 그린다:', e && e.message);
    }

    var regions = {};
    if (typeof SUB_REGION_ZONES !== 'undefined') {
        for (var subName in SUB_REGION_ZONES) {
            var zones = SUB_REGION_ZONES[subName];
            var mainName = typeof getMainRegion === 'function' ? getMainRegion(subName) : '기타';
            if (!regions[mainName]) regions[mainName] = {};
            regions[mainName][subName] = zones;
        }
    }

    var accordionHtml = '';
    var mainIdx = 0;
    Object.entries(regions).forEach(function(entry) {
        var main = entry[0], subs = entry[1];
        var isJeju = main.includes('제주');
        var subContent = '';

        // _subscriberStats에서 소분류 해역의 구독자 수를 가져오는 헬퍼
        // - zoneCounts 객체에서 해역명으로 구독자 수 조회
        // - 데이터가 없으면 빈 문자열 반환 (구독자 수 표시 생략)
        var zc = (window._subscriberStats && window._subscriberStats.zoneCounts) || {};
        var getZoneCountBadge = function(zoneName) {
            var count = zc[zoneName];
            return (count !== undefined) ? '<span style="font-size:0.68rem;color:#818cf8;margin-left:4px;font-weight:600;">' + count + '명</span>' : '';
        };
        // 중분류(sub-region)의 구독자 수: 하위 소분류 중 최대값 표시
        var getSubRegionCount = function(szones) {
            var max = 0;
            szones.forEach(function(z) { if (zc[z] > max) max = zc[z]; });
            return max > 0 ? '<span style="font-size:0.7rem;color:#64748b;margin-left:6px;">' + max + '명</span>' : '';
        };
        // 대분류(main-region)의 구독자 수: 하위 전체 소분류 중 최대값 표시
        var getMainRegionCount = function(subRegions) {
            var max = 0;
            Object.values(subRegions).forEach(function(szones) {
                szones.forEach(function(z) { if (zc[z] > max) max = zc[z]; });
            });
            return max > 0 ? '<span style="font-size:0.7rem;color:#64748b;margin-left:6px;">' + max + '명</span>' : '';
        };

        if (isJeju) {
            // 제주 해역: 중분류 없이 바로 소분류 표시
            var jejuZones = Object.values(subs)[0] || [];
            subContent = '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + jejuZones.map(function(z) {
                return '<label style="display:inline-flex;align-items:center;background:rgba(255,255,255,0.05);padding:5px 10px;border-radius:6px;cursor:pointer;font-size:0.85rem;color:#cbd5e1;border:1px solid rgba(255,255,255,0.05);"><input type="checkbox" class="zone-checkbox main-group-' + mainIdx + '" value="' + z + '" style="margin-right:6px;" onchange="window.updateTargetCount()"> ' + z + getZoneCountBadge(z) + '</label>';
            }).join('') + '</div>';
        } else {
            // 동해/서해/남해: 중분류 → 소분류 계층 구조
            var subIdx = 0;
            subContent = Object.entries(subs).map(function(se) {
                var sub = se[0], szones = se[1];
                var result = '<div style="margin-bottom:12px;border-bottom:1px solid rgba(255,255,255,0.03);padding-bottom:10px;"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;"><input type="checkbox" class="sub-region-checkbox main-group-' + mainIdx + '" data-sub="' + mainIdx + '-' + subIdx + '" onchange="window.toggleSubRegionZones(' + mainIdx + ', ' + subIdx + ', this.checked)" style="width:14px;height:14px;cursor:pointer;"><span onclick="window.toggleAdminAccordion(\'sub-' + mainIdx + '-' + subIdx + '\')" style="font-size:0.85rem;color:#3b82f6;font-weight:600;cursor:pointer;">' + sub + getSubRegionCount(szones) + '</span></div><div id="content-sub-' + mainIdx + '-' + subIdx + '" style="display:flex;flex-wrap:wrap;gap:6px;padding-left:24px;">' + szones.map(function(z) {
                    return '<label style="display:inline-flex;align-items:center;background:rgba(255,255,255,0.05);padding:4px 8px;border-radius:4px;cursor:pointer;font-size:0.8rem;color:#cbd5e1;border:1px solid transparent;"><input type="checkbox" class="zone-checkbox main-group-' + mainIdx + ' sub-group-' + mainIdx + '-' + subIdx + '" value="' + z + '" style="margin-right:5px;" onchange="window.updateTargetCount()"> ' + z + getZoneCountBadge(z) + '</label>';
                }).join('') + '</div></div>';
                subIdx++;
                return result;
            }).join('');
        }

        accordionHtml += '<div style="margin-bottom:10px;border:1px solid rgba(255,255,255,0.05);border-radius:10px;overflow:hidden;background:rgba(255,255,255,0.02);"><div style="padding:12px;background:rgba(255,255,255,0.05);display:flex;align-items:center;justify-content:space-between;"><div style="display:flex;align-items:center;gap:10px;flex:1;"><input type="checkbox" class="main-region-checkbox" data-main="' + mainIdx + '" onchange="window.toggleMainRegionZones(' + mainIdx + ', this.checked)" style="width:16px;height:16px;cursor:pointer;"><span onclick="window.toggleAdminAccordion(\'main-' + mainIdx + '\')" style="font-weight:700;color:#fff;font-size:0.95rem;cursor:pointer;flex:1;">' + main + getMainRegionCount(subs) + '</span></div><i class="fa-solid fa-chevron-down" id="icon-main-' + mainIdx + '" onclick="window.toggleAdminAccordion(\'main-' + mainIdx + '\')" style="font-size:0.8rem;transition:transform 0.2s;cursor:pointer;color:#94a3b8;padding:5px;"></i></div><div id="content-main-' + mainIdx + '" style="display:none;padding:10px;background:rgba(0,0,0,0.2);">' + subContent + '</div></div>';
        mainIdx++;
    });

    container.innerHTML = '<div style="background:rgba(255,255,255,0.03);border-radius:12px;padding:16px;margin-bottom:20px;border:1px solid rgba(255,255,255,0.08);"><div style="font-weight:600;color:#fff;margin-bottom:15px;font-size:1rem;display:flex;align-items:center;gap:8px;"><i class="fa-solid fa-envelope"></i> 커스텀 알림 발송</div><div style="margin-bottom:15px;padding:12px;background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);border-radius:10px;"><div style="display:flex;align-items:center;gap:10px;"><input type="checkbox" id="check-send-all-subscribers" onchange="window.toggleSendAllSubscribers(this.checked)" style="width:18px;height:18px;cursor:pointer;accent-color:#ef4444;"><label for="check-send-all-subscribers" style="cursor:pointer;font-size:0.95rem;color:#fca5a5;font-weight:700;"><i class="fa-solid fa-users" style="margin-right:6px;"></i>구독자 전원에게 발송</label><span style="font-size:0.75rem;color:#94a3b8;margin-left:auto;">(푸시 알림 허용 사용자 전체)</span></div>' +
        // [기기 종류 한정 2026-12-14] 사용자 원문: 「직접발송에서 구독자 전원에게 발송 외 IOS에게만 그리고 안드로이드에게만 발송하는 기능이 각각 있어야 할 것 같아.」
        //   세 칸은 한 번에 하나만 켜진다(toggleSendAllSubscribers). 켜면 해역 선택은 잠기고 그 묶음의 구독자 모두에게 간다.
        '<div style="display:flex;align-items:center;gap:10px;margin-top:10px;"><input type="checkbox" id="check-send-android-only" onchange="window.toggleSendAllSubscribers(this.checked, \'android\')" style="width:18px;height:18px;cursor:pointer;accent-color:#ef4444;"><label for="check-send-android-only" style="cursor:pointer;font-size:0.95rem;color:#fca5a5;font-weight:700;"><i class="fa-brands fa-android" style="margin-right:6px;"></i>안드로이드 구독자에게만 발송</label><span style="font-size:0.75rem;color:#94a3b8;margin-left:auto;">(설치 앱)</span></div>' +
        '<div style="display:flex;align-items:center;gap:10px;margin-top:10px;"><input type="checkbox" id="check-send-ios-only" onchange="window.toggleSendAllSubscribers(this.checked, \'ios\')" style="width:18px;height:18px;cursor:pointer;accent-color:#ef4444;"><label for="check-send-ios-only" style="cursor:pointer;font-size:0.95rem;color:#fca5a5;font-weight:700;"><i class="fa-brands fa-apple" style="margin-right:6px;"></i>iOS 구독자에게만 발송</label><span style="font-size:0.75rem;color:#94a3b8;margin-left:auto;">(홈 화면에 추가한 아이폰·아이패드)</span></div></div>' +
        // [시험 발송 2026-11-20] 이 화면을 연 휴대폰 한 대에만 보낸다 — 새 앱의 헤드업 알림 확인용. 켜면 해역·전원 선택은 잠근다.
        '<div style="margin-bottom:15px;padding:12px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.3);border-radius:10px;"><div style="display:flex;align-items:center;gap:10px;"><input type="checkbox" id="check-send-this-device" onchange="window.toggleSendThisDevice(this.checked)" style="width:18px;height:18px;cursor:pointer;accent-color:#3b82f6;"><label for="check-send-this-device" style="cursor:pointer;font-size:0.95rem;color:#93c5fd;font-weight:700;"><i class="fa-solid fa-mobile-screen" style="margin-right:6px;"></i>이 휴대폰에만 보내기 (시험)</label></div><div id="this-device-options" style="display:none;margin-top:10px;padding-left:28px;"><div style="display:flex;align-items:center;gap:8px;"><input type="checkbox" id="check-this-device-delay" checked style="width:16px;height:16px;cursor:pointer;"><label for="check-this-device-delay" style="cursor:pointer;font-size:0.85rem;color:#cbd5e1;">10초 뒤에 보내기 — 그 사이 앱을 끄면 꺼진 상태를 시험할 수 있어요</label></div><div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;line-height:1.5;">지금 이 화면을 연 휴대폰 한 대에만 갑니다. 다른 구독자에게는 가지 않고, 발송 이력에도 남지 않습니다.</div></div></div>' +
        // [임시] 자동 푸시 경로 점검(2026-11-20) — 자동 특보·태풍 푸시가 쓰는 서버 내부 길을 이 휴대폰 한 대로 확인한다. 확인이 끝나면 지워도 된다.
        '<div style="margin-bottom:15px;padding:12px;background:rgba(16,185,129,0.07);border:1px dashed rgba(16,185,129,0.4);border-radius:10px;"><button type="button" id="btn-auto-push-path-check" onclick="window.runAutoPushPathCheck(this)" style="padding:9px 14px;background:rgba(16,185,129,0.15);color:#6ee7b7;border:1px solid rgba(16,185,129,0.45);border-radius:8px;cursor:pointer;font-size:0.88rem;font-weight:700;"><i class="fa-solid fa-route" style="margin-right:6px;"></i>자동 푸시 경로 점검 (임시)</button><div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;line-height:1.5;">자동 특보·태풍 푸시가 쓰는 길이 열려 있는지 봅니다. 특보 길은 <b>이 휴대폰 한 대에만</b> 점검 알림을 보내고, 태풍 길은 보내지 않고 통과 여부만 확인합니다.</div></div>' +
        // [웹 푸시] 「일반 사용자 웹 구독 받기」 스위치 — js/push/web_push.js renderAdminPanel 이 채운다(여기 있던 시험 기기 목록은 2026-12-14 뺐다).
        '<div id="web-push-test-admin-panel" style="margin-bottom:15px;"></div>' +
        '<div id="zone-selection-area" style="margin-bottom:15px;"><label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:10px;">발송 대상 해역 선택 (Hierarchy)</label><div style="background:rgba(0,0,0,0.3);padding:15px;border-radius:12px;max-height:350px;overflow-y:auto;border:1px solid rgba(255,255,255,0.05);"><div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;gap:10px;"><input type="checkbox" id="check-all-zones" onchange="window.toggleAllZones(this.checked)" style="width:18px;height:18px;cursor:pointer;"><label for="check-all-zones" style="cursor:pointer;font-size:0.9rem;color:#fff;font-weight:700;">전체 해역 선택</label></div>' + accordionHtml + '</div></div><div style="margin-bottom:15px;"><label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;">알림 제목</label><input type="text" id="custom-push-title" placeholder="예: 🌊 긴급 해양 안전 안내" oninput="window.updateCustomPushPreview()" style="width:100%;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;box-sizing:border-box;outline:none;"></div><div style="margin-bottom:15px;"><label style="display:block;color:#94a3b8;font-size:0.85rem;margin-bottom:6px;">알림 내용</label><textarea id="custom-push-content" placeholder="직접 작성하실 알림 내용을 입력해주세요." oninput="window.updateCustomPushPreview()" style="width:100%;height:100px;padding:12px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:#fff;resize:none;box-sizing:border-box;outline:none;line-height:1.4;"></textarea><div style="text-align:right;font-size:0.75rem;color:#64748b;margin-top:4px;" id="custom-push-char-count">0 / 500자</div></div><div style="background:rgba(0,0,0,0.3);padding:20px;border-radius:16px;margin-bottom:20px;border:1px solid rgba(255,255,255,0.05);"><div style="font-size:0.8rem;color:#94a3b8;margin-bottom:12px;text-transform:uppercase;letter-spacing:1px;font-weight:700;">Smartphone Preview</div><div style="background:#fff;border-radius:20px;padding:16px;box-shadow:0 10px 25px rgba(0,0,0,0.3);position:relative;"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;"><div style="width:28px;height:28px;background:#1e293b;border-radius:8px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:0.75rem;">🌊</div><div style="font-weight:800;color:#1e293b;font-size:0.95rem;flex:1;">SEA:GNAL</div><div style="font-size:0.75rem;color:#94a3b8;">지금</div></div><div id="preview-title" style="font-weight:800;margin-bottom:4px;color:#000;font-size:1.05rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">(제목 미리보기)</div><div id="preview-content" style="color:#475569;font-size:1rem;line-height:1.4;white-space:pre-line;display:-webkit-box;-webkit-line-clamp:10;-webkit-box-orient:vertical;overflow:hidden;">(내용 미리보기)</div></div></div><div style="display:flex;justify-content:space-between;align-items:center;"><div style="font-size:0.95rem;color:#cbd5e1;">발송 대상: <span style="font-weight:800;color:#3b82f6;" id="target-zone-count">0</span>개 구역 <span id="target-recipient-count" style="color:#818cf8;font-size:0.85rem;"></span></div><div style="display:flex;gap:12px;"><button onclick="window.switchAlertAdminTab(\'custom\')" style="padding:12px 20px;background:rgba(255,255,255,0.08);border:none;border-radius:10px;color:#cbd5e1;cursor:pointer;font-weight:600;">초기화</button><button onclick="window.confirmCustomPush()" style="padding:12px 28px;background:linear-gradient(135deg,#ef4444,#b91c1c);border:none;border-radius:10px;color:#fff;font-weight:700;cursor:pointer;box-shadow:0 10px 20px rgba(239,68,68,0.3);">푸시 발송하기</button></div></div><div id="custom-push-confirm-overlay" style="display:none;position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);z-index:100;border-radius:16px;backdrop-filter:blur(8px);align-items:center;justify-content:center;padding:20px;"><div style="background:#1e293b;border:1px solid rgba(255,255,255,0.1);border-radius:20px;padding:30px;width:100%;max-width:320px;text-align:center;box-shadow:0 25px 50px -12px rgba(0,0,0,0.5);"><div style="font-size:3rem;margin-bottom:20px;">📢</div><div style="color:#fff;font-size:1.2rem;font-weight:700;margin-bottom:12px;">푸시 발송 최종 확인</div><div style="color:#94a3b8;font-size:0.9rem;line-height:1.6;margin-bottom:25px;">정말 <span id="confirm-target-text" style="color:#3b82f6;font-weight:700;"></span>으로<br>알림을 발송하시겠습니까?</div><div style="display:flex;gap:10px;"><button onclick="document.getElementById(\'custom-push-confirm-overlay\').style.display=\'none\'" style="flex:1;padding:12px;background:rgba(255,255,255,0.05);border:none;border-radius:10px;color:#cbd5e1;cursor:pointer;font-weight:600;">취소</button><button id="final-send-btn" onclick="window.executeCustomPush()" style="flex:1;padding:12px;background:#ef4444;border:none;border-radius:10px;color:#fff;cursor:pointer;font-weight:700;">지금 발송</button></div></div></div></div>';
    if (window.WebPushTest) window.WebPushTest.renderAdminPanel(document.getElementById('web-push-test-admin-panel'));
};

// ============================================================================
// (G) 발송 이력 탭
// ============================================================================
var historyFilter = { cat: 'all', type: 'all' };
// 페이지네이션 상태 (모듈 로컬, 1-based)
// - cat / type 필터가 바뀌면 _pushHistoryPage = 1 로 리셋
// - 페이지당 항목 수 = 20
var _pushHistoryPage = 1;
var _PUSH_HISTORY_LIMIT = 20;

// 발송 이력 응답 캐시 (모듈 로컬)
// - 페이지 클릭마다 /api/push-history + /api/push-subscriber-stats 를 다시 fetch 하지
//   않도록 첫 fetch 결과를 보관. 페이지 클릭 시엔 캐시에서 slice 만 다시 한다.
// - 무효화 시점:
//    (a) 필터(cat/type) 변경 — 데이터는 그대로지만 일관성 위해 굳이 무효화 안 함.
//        실제로 필터 적용은 캐시된 history 에 대해 .filter() 로 처리하므로 OK.
//    (b) 삭제/추가/일괄삭제 액션 후 — 명시적으로 _invalidateHistoryCache() 호출.
//    (c) 사용자가 탭을 떠났다가 돌아오는 케이스는 캐시 신선도 vs UX 트레이드오프 — 일단 유지.
// 구조: { history: [...], subscriberStats: {...} | null }
var _historyCache = null;
// 캐시가 채워진 시점의 타임스탬프 (ms). TTL 만료 판단용.
var _historyCacheTs = 0;
// 캐시 신선도 TTL: 외부 트리거(자동 발송 등)로 추가된 이력이 너무 오래
// 보이지 않는 것을 막기 위해 일정 시간 경과 시 자동 재fetch.
// 캐시 hit 의 성능 이점은 살리되 stale 시간을 제한.
const _HISTORY_CACHE_TTL_MS = 30000;
// fetch race 가드: 캐시 무효화 직후 같은 컨테이너로 동시에 들어온 호출들 중
// 가장 마지막 응답만 화면에 적용한다.
var _historySeq = 0;

function _invalidateHistoryCache() {
    _historyCache = null;
    _historyCacheTs = 0;
}

window.renderHistoryTab = async function (container) {
    var myReq = ++_historySeq;
    // TTL 만료 검사: 캐시는 있지만 오래되었다면 무효화하여 재fetch.
    // 외부 트리거(자동 발송, 다른 관리자 동시 작업 등)로 추가된 이력 반영용.
    if (_historyCache && (Date.now() - _historyCacheTs) > _HISTORY_CACHE_TTL_MS) {
        _invalidateHistoryCache();
    }
    // 캐시 미스일 때만 로딩 표시 + 네트워크 호출
    // (페이지 클릭 / 필터 변경으로 재호출되어도 캐시가 있으면 깜빡임 없음)
    if (!_historyCache) {
        container.innerHTML = '<div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>';
        try {
            // 발송 이력과 구독자 통계를 동시에 가져옴
            // - histRes: 발송 이력 목록 (전체 - 클라이언트 필터 cat/type 적용을 위해 전체를 가져옴)
            //   서버는 `?page=` 가 있을 때만 새 포맷, 없으면 raw array 반환하므로
            //   여기서는 cat/type 필터 적용 후 클라이언트에서 페이지네이션
            // - statsRes: 해역별 현재 구독자 수 (접이식 패널에서 사용)
            var [histRes, statsRes] = await Promise.all([
                fetch('/api/push-history'),
                fetch('/api/push-subscriber-stats')
            ]);
            var rawHist = histRes.ok ? await histRes.json() : [];
            if (myReq !== _historySeq) return; // race: 더 최신 요청이 떴으므로 폐기
            // 공용 normalize 로 { data, pagination } / raw array 양쪽 처리
            var normalized = (window.PaginationHelper && typeof window.PaginationHelper.normalize === 'function')
                ? window.PaginationHelper.normalize(rawHist)
                : { items: Array.isArray(rawHist) ? rawHist : [], pagination: null };
            var statsParsed = statsRes.ok ? await statsRes.json() : null;
            if (myReq !== _historySeq) return;
            _historyCache = {
                history: normalized.items,
                subscriberStats: statsParsed
            };
            _historyCacheTs = Date.now();
        } catch (e) {
            if (myReq !== _historySeq) return;
            container.innerHTML = '<div style="text-align:center;padding:40px;color:#ef4444;">오류 발생: ' + e.message + '</div>';
            return;
        }
    }
    if (myReq !== _historySeq) return;

    try {
        var history = _historyCache.history;
        var subscriberStats = _historyCache.subscriberStats;
        // templateId(time_ef_change/time_yn_change) 두 종류 → '시각변경' 카테고리(change-time)로 통합 매칭.
        // 서버 push.js:460 의 tab 결정이 templateId 를 그대로 쓰기 때문에 정규화가 필요.
        var normalizeTab = function(t) {
            if (t === 'time_ef_change' || t === 'time_yn_change' || t === 'time_yn_confirm' ||
                t === 'child_time_ef_change' || t === 'child_time_yn_change') return 'change-time';
            // 격상 가능성 안내(새 안내 escalation · 시점 변경 escalation_change)는 「격상 가능성」 칸 하나로 모은다(2026-12-06 — 종전에는 칸이 없어 「전체」에서만 보였다).
            if (t === 'escalation_change') return 'escalation';
            return t;
        };
        var filtered = history.filter(function(h) {
            return (historyFilter.cat === 'all' || normalizeTab(h.tab) === historyFilter.cat) && (historyFilter.type === 'all' || h.type === historyFilter.type);
        });

        // 페이지네이션 적용
        // - filtered 가 비면 totalPages=0 이지만 UI 측에서는 1 페이지 취급
        // - 현재 페이지가 totalPages 를 초과하면 마지막 가능한 페이지로 클램프
        //   (1 페이지로 리셋이 아니라 사용자 위치 보존)
        var totalItems = filtered.length;
        var totalPages = Math.max(1, Math.ceil(totalItems / _PUSH_HISTORY_LIMIT));
        // [빈 결과 가드] filter 후 0건이면 다음 진입을 위해 1페이지로 명시적 리셋.
        if (totalItems === 0) _pushHistoryPage = 1;
        if (_pushHistoryPage > totalPages) _pushHistoryPage = Math.max(1, totalPages);
        var pageStart = (_pushHistoryPage - 1) * _PUSH_HISTORY_LIMIT;
        var pagedItems = filtered.slice(pageStart, pageStart + _PUSH_HISTORY_LIMIT);

        var categories = [
            { id: 'all', name: '전체' }, { id: 'publish', name: '발표' },
            { id: 'active', name: '발효' }, { id: 'change-time', name: '시각변경' },
            { id: 'release', name: '해제' },
            { id: 'level', name: '격상/격하' },
            { id: 'escalation', name: '격상 가능성' },   // 「경보로 바뀔 가능성」 안내 푸시(tab:'escalation'·'escalation_change' — 보낸 쪽: services/bulletin_escalation_push)
            { id: 'custom', name: '직접 발송' },
            { id: 'typhoon', name: '태풍 발생/소멸' },  // 태풍 알림(tab:'typhoon')만 필터링
            { id: 'location', name: '위치기반' }        // 위치기반 알림(tab:'location')만 필터링
        ];

        var catHtml = categories.map(function(c) {
            return '<button onclick="window.updateHistoryFilter(\'cat\', \'' + c.id + '\')" style="padding:6px 12px;border:none;border-radius:20px;background:' + (historyFilter.cat === c.id ? '#ef4444' : 'rgba(255,255,255,0.05)') + ';color:' + (historyFilter.cat === c.id ? '#fff' : '#94a3b8') + ';font-size:0.8rem;white-space:nowrap;cursor:pointer;font-weight:600;">' + c.name + '</button>';
        }).join('');

        var typeHtml = historyFilter.cat !== 'custom' ? '<div style="display:flex;gap:10px;margin-bottom:20px;padding-left:4px;">' + ['all', 'auto', 'manual'].map(function(t) {
            return '<label style="display:flex;align-items:center;gap:6px;color:' + (historyFilter.type === t ? '#fff' : '#64748b') + ';font-size:0.85rem;cursor:pointer;font-weight:600;"><input type="radio" name="hist-type" value="' + t + '" ' + (historyFilter.type === t ? 'checked' : '') + ' onchange="window.updateHistoryFilter(\'type\', \'' + t + '\')" style="width:14px;height:14px;cursor:pointer;"> ' + (t === 'all' ? '전체' : (t === 'auto' ? '자동' : '수동')) + '</label>';
        }).join('') + '</div>' : '';

        // 발송 이력 항목별 HTML 생성
        // - 각 항목: 체크박스, 시간, 수신자 수 배지, 자동/수동 배지, 삭제 버튼, 제목, 본문
        // - 본문 내 줄바꿈(\n)을 <br>로 변환하여 실제 푸시 알림과 동일한 형태로 표시
        // - h.count: 해당 알림이 발송된 수신자 수 (push.js에서 발송 성공 시 기록)
        var itemsHtml = pagedItems.map(function(h) {
            // 본문 줄바꿈 변환 (서버에서 \n으로 저장된 내용을 HTML 줄바꿈으로 표시)
            var contentHtml = (h.content || '').replace(/\n/g, '<br>');
            // 수신자 수 배지 (0명이거나 값이 없으면 미표시)
            var countBadge = (h.count && h.count > 0)
                ? '<span style="padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:700;background:rgba(99,102,241,0.1);color:#818cf8;"><i class="fa-solid fa-envelope-open-text" aria-hidden="true"></i> ' + h.count + '명</span>'
                : '';

            return '<div style="background:rgba(255,255,255,0.03);border-radius:12px;padding:14px;margin-bottom:12px;border:1px solid rgba(255,255,255,0.05);position:relative;">'
                // 체크박스 (좌측 상단, 선택 삭제용)
                + '<div style="position:absolute;top:14px;left:14px;">'
                + '<input type="checkbox" class="hist-item-check" data-id="' + h.id + '" style="width:15px;height:15px;cursor:pointer;">'
                + '</div>'
                + '<div style="margin-left:30px;">'
                // 상단 행: 발송 시각 (좌측) + 수신자 수·자동/수동 배지·삭제 버튼 (우측)
                + '<div style="display:flex;justify-content:space-between;margin-bottom:8px;">'
                + '<span style="color:#64748b;font-size:0.75rem;">' + h.time + '</span>'
                + '<div style="display:flex;gap:6px;align-items:center;">'
                + countBadge
                + '<span style="padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:700;background:'
                + (h.type === 'manual' ? 'rgba(59,130,246,0.1)' : 'rgba(34,197,94,0.1)')
                + ';color:' + (h.type === 'manual' ? '#3b82f6' : '#22c55e') + ';">'
                + (h.type === 'manual' ? '<i class="fa-solid fa-user" aria-hidden="true"></i> 수동' : '<i class="fa-solid fa-robot" aria-hidden="true"></i> 자동') + '</span>'
                + '<button onclick="window.deleteSingleHistory(' + h.id + ')" style="background:none;border:none;color:#64748b;cursor:pointer;font-size:0.8rem;">'
                + '<i class="fa-solid fa-trash-can"></i></button>'
                + '</div></div>'
                // 알림 제목 (굵은 글씨)
                + '<div style="color:#fff;font-weight:700;margin-bottom:4px;font-size:0.95rem;">' + h.title + '</div>'
                // 알림 본문 (줄바꿈 적용된 내용)
                + '<div style="color:#94a3b8;font-size:0.85rem;line-height:1.6;">' + contentHtml + '</div>'
                // 해역별 구독자 수 접이식 패널
                // - h.target에 저장된 해역명(쉼표 구분)을 파싱
                // - 각 해역에 대해 현재 구독자 수를 표시 (subscriberStats에서 조회)
                // - "현재 기준"이라고 표기 (발송 당시 수가 아닌 현재 수이므로)
                + (function() {
                    if (!subscriberStats || !subscriberStats.zoneCounts || !h.target) return '';
                    // ○ 접두사 제거 후 해역명 파싱
                    var zones = h.target.split(',').map(function(z) { return z.trim().replace(/^○/, ''); }).filter(Boolean);
                    if (zones.length === 0) return '';
                    var panelId = 'zone-detail-' + h.id;
                    var zoneItems = zones.map(function(z) {
                        var count = subscriberStats.zoneCounts[z];
                        var countStr = (count !== undefined) ? count + '명' : '-';
                        return '<div style="display:flex;justify-content:space-between;padding:3px 0;font-size:0.78rem;"><span style="color:#94a3b8;">○' + z + '</span><span style="color:#818cf8;font-weight:600;">' + countStr + '</span></div>';
                    }).join('');
                    return '<div style="margin-top:8px;">'
                        + '<button onclick="var el=document.getElementById(\'' + panelId + '\');el.style.display=el.style.display===\'none\'?\'block\':\'none\';this.querySelector(\'i\').className=el.style.display===\'none\'?\'fa-solid fa-caret-right\':\'fa-solid fa-caret-down\';" style="background:none;border:none;color:#64748b;font-size:0.78rem;cursor:pointer;padding:2px 0;display:flex;align-items:center;gap:4px;">'
                        + '<i class="fa-solid fa-caret-right"></i> 해역별 구독자 수 <span style="font-size:0.68rem;color:#475569;">(현재 기준)</span></button>'
                        + '<div id="' + panelId + '" style="display:none;margin-top:4px;padding:8px 10px;background:rgba(0,0,0,0.2);border-radius:8px;border:1px solid rgba(255,255,255,0.03);">'
                        + zoneItems
                        + '</div></div>';
                })()
                + '</div></div>';
        }).join('');

        container.innerHTML = '<div style="margin-bottom:20px;"><div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:12px;margin-bottom:12px;border-bottom:1px solid rgba(255,255,255,0.05);">' + catHtml + '</div>' + typeHtml + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px;padding:0 6px;"><div style="display:flex;gap:12px;align-items:center;"><input type="checkbox" id="hist-check-all" onchange="window.toggleAllHistoryChecks(this.checked)" style="width:16px;height:16px;cursor:pointer;"><label for="hist-check-all" style="color:#94a3b8;font-size:0.85rem;cursor:pointer;">전체 선택</label><span style="color:#475569;font-size:0.75rem;">총 ' + totalItems + '건</span></div><button onclick="window.deleteSelectedHistory()" style="padding:6px 12px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);color:#ef4444;border-radius:6px;font-size:0.8rem;cursor:pointer;font-weight:600;">선택 삭제</button></div><div id="history-items-container">' + itemsHtml + (totalItems === 0 ? '<div style="text-align:center;padding:50px;color:#64748b;">이력이 없습니다.</div>' : '') + '</div><div id="push-history-pagination" class="pagination"></div>' + (history.length > 0 ? '<div style="text-align:center;margin-top:20px;"><button onclick="window.clearAllHistory()" style="background:none;border:none;color:#64748b;font-size:0.8rem;text-decoration:underline;cursor:pointer;">전체 이력 초기화</button></div>' : '') + '</div>';

        // 공용 페이지네이션 helper 로 페이지 버튼 렌더
        // - 페이지 변경 시 _pushHistoryPage 갱신 후 renderHistoryTab 재호출
        //   캐시 hit 이므로 fetch 없음 + "로딩 중..." 깜빡임 없음.
        // - 페이지 클릭 후 컨테이너 상단으로 부드럽게 스크롤 (큰 페이지 이동 UX).
        var pagEl = document.getElementById('push-history-pagination');
        if (pagEl && typeof window.renderStandardPagination === 'function') {
            window.renderStandardPagination(pagEl, _pushHistoryPage, totalPages, function (page) {
                _pushHistoryPage = page;
                window.renderHistoryTab(container);
                // container 는 #alert-management-content 등 스크롤러 자체이므로
                // scrollIntoView 대신 자체 scrollTop 을 0 으로 (부드럽게).
                if (typeof container.scroll === 'function') {
                    container.scroll({ top: 0, behavior: 'smooth' });
                } else {
                    container.scrollTop = 0;
                }
            });
        }
    } catch (e) {
        container.innerHTML = '<div style="text-align:center;padding:40px;color:#ef4444;">오류 발생: ' + e.message + '</div>';
    }
};

// ============================================================================
// (H) 이력 관리 헬퍼
// ============================================================================
window.updateHistoryFilter = function (key, val) {
    historyFilter[key] = val;
    if (historyFilter.cat === 'custom') historyFilter.type = 'all';
    // 필터가 바뀌면 첫 페이지로 리셋 (다른 필터에서 깊은 페이지에 있다가 데이터가 적은 필터로
    // 전환될 때 빈 페이지가 보이는 문제 방지)
    _pushHistoryPage = 1;
    // 필터 변경은 캐시된 데이터로 충분 — 무효화 없음 (재 fetch 회피)
    var container = document.getElementById('alert-admin-inner-content') || document.getElementById('alert-management-content');
    if (container) window.renderHistoryTab(container);
};

window.toggleAllHistoryChecks = function (checked) {
    document.querySelectorAll('.hist-item-check').forEach(function(cb) { cb.checked = checked; });
};

/**
 * 발송 기록 삭제가 서버에서 거절됐을 때 알린다 — 종전에는 res.ok 가 아니면 아무 표시 없이 화면만 그대로였다.
 * 2026-11-20 삭제가 관리자 확인을 받게 되어(routes/push.js) 401 이 날 수 있다(독립 검토 A).
 * @param {Response} res [연계] ← deleteSingleHistory · deleteSelectedHistory · clearAllHistory
 */
function _alertHistoryDeleteFailed(res) {
    if (res && res.status === 401) alert('관리자 로그인이 필요합니다. 관리자 센터에서 다시 로그인한 뒤 삭제해 주세요.');
    else alert('삭제 실패' + (res ? ' (' + res.status + ')' : ''));
}

/**
 * [임시] 자동 푸시 경로 점검 — 서버 POST /api/admin/push-auto-path-check(2026-11-20, 사용자 「자동 푸시 경로 점검 버튼 임시로 만들어보자.」)
 * 예: 버튼 → 서버가 자동 발송과 같은 내부 열쇠로 자기 자신을 부른다 → 「특보 길: 통과(이 휴대폰으로 1건)」「태풍 길: 통과」 안내
 * ★이 휴대폰 푸시 주소가 없으면 서버에 요청하지 않는다(서버도 한 번 더 막는다 — 빈 주소로 전체 발송이 되지 않게).
 * @param {HTMLElement} btn [연계] → local_server/services/push_auto_path_check.js · routes/push.js
 */
window.runAutoPushPathCheck = async function (btn) {
    var token = thisDevicePushToken();
    if (!token) { alert('이 휴대폰의 푸시 주소가 없습니다.\n앱에서 알림을 허용한 휴대폰에서 눌러 주세요.'); return; }
    if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="margin-right:6px;"></i>점검 중…'; }
    try {
        var res = await fetch('/api/admin/push-auto-path-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) });
        var j = await res.json().catch(function () { return {}; });
        if (res.status === 401) { alert('관리자 로그인이 필요합니다. 관리자 센터에서 다시 로그인한 뒤 눌러 주세요.'); return; }
        if (!res.ok || !j.ok) { alert('점검을 하지 못했습니다: ' + (j.error || res.status)); return; }
        var c = j.custom || {}, t = j.typhoon || {};
        var lines = [];
        lines.push('■ 자동 특보 푸시 길: ' + (c.passed ? '통과' : '막힘') + ' (응답 ' + c.status + ')');
        if (c.passed) {
            if (c.successCount > 0) lines.push('  → 이 휴대폰으로 점검 알림 ' + c.successCount + '건을 보냈습니다. 알림이 왔는지 확인해 주세요.');
            else if (c.failCount > 0) lines.push('  → 길은 열렸지만 이 휴대폰으로 보내기에 실패했습니다(' + c.failCount + '건).');
            else lines.push('  → 길은 열렸지만 보낸 알림이 없습니다 — ' + (c.message || '이 휴대폰이 구독자 목록에 없거나 전체 알림을 꺼 두었을 수 있습니다') + '.');
        }
        else if (c.message) lines.push('  → ' + c.message);
        lines.push('■ 자동 태풍 푸시 길: ' + (t.passed ? '통과' : '막힘') + ' (응답 ' + t.status + ', 발송 없이 확인)');
        alert(lines.join('\n'));
    } catch (e) {
        alert('점검 요청 실패: ' + (e && e.message));
    } finally {
        if (btn) { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
    }
};

window.deleteSingleHistory = async function (id) {
    if (!confirm('해당 이력을 삭제하시겠습니까?')) return;
    try {
        var res = await fetch('/api/push-history/' + id, { method: 'DELETE' });
        if (res.ok) {
            // 액션 후 캐시 무효화 → 다음 render 에서 재 fetch
            _invalidateHistoryCache();
            var container = document.getElementById('alert-admin-inner-content') || document.getElementById('alert-management-content');
            if (container) window.renderHistoryTab(container);
        } else {
            _alertHistoryDeleteFailed(res);
        }
    } catch (e) { alert('삭제 실패: ' + e.message); }
};

window.deleteSelectedHistory = async function () {
    var checked = Array.from(document.querySelectorAll('.hist-item-check:checked')).map(function(cb) { return parseInt(cb.dataset.id); });
    if (checked.length === 0) return alert('삭제할 항목을 선택해주세요.');
    if (!confirm(checked.length + '개의 항목을 삭제하시겠습니까?')) return;
    try {
        var res = await fetch('/api/push-history', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: checked }) });
        if (res.ok) {
            _invalidateHistoryCache();
            var container = document.getElementById('alert-admin-inner-content') || document.getElementById('alert-management-content');
            if (container) window.renderHistoryTab(container);
        } else {
            _alertHistoryDeleteFailed(res);
        }
    } catch (e) { alert('삭제 실패: ' + e.message); }
};

window.clearAllHistory = async function () {
    if (!confirm('정말로 모든 발송 이력을 영구적으로 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.')) return;
    try {
        var res = await fetch('/api/push-history', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
        if (res.ok) {
            _invalidateHistoryCache();
            var container = document.getElementById('alert-admin-inner-content') || document.getElementById('alert-management-content');
            if (container) window.renderHistoryTab(container);
        } else {
            _alertHistoryDeleteFailed(res);
        }
    } catch (e) { alert('삭제 실패: ' + e.message); }
};

// ============================================================================
// (I) 직접 발송 UI 헬퍼
// ============================================================================
window.toggleMainRegionZones = function (mainIdx, checked) {
    document.querySelectorAll('.main-group-' + mainIdx).forEach(function(cb) { cb.checked = checked; });
    window.updateTargetCount();
};

window.toggleSubRegionZones = function (mainIdx, subIdx, checked) {
    document.querySelectorAll('.sub-group-' + mainIdx + '-' + subIdx).forEach(function(cb) { cb.checked = checked; });
    window.updateTargetCount();
};

window.toggleAdminAccordion = function (id) {
    var content = document.getElementById('content-' + id);
    var icon = document.getElementById('icon-' + id);
    if (!content) return;
    var isHidden = content.style.display === 'none';
    content.style.display = isHidden ? 'block' : 'none';
    if (icon) {
        if (id.startsWith('main')) icon.style.transform = isHidden ? 'rotate(180deg)' : 'rotate(0deg)';
        else icon.className = isHidden ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-right';
    }
};

/**
 * "이 휴대폰에만 보내기(시험)" 체크칸을 켜고 끌 때 — 켜면 해역·「구독자 전원」 선택을 잠그고 지연 선택을 보여 준다.
 * 예: toggleSendThisDevice(true) → 해역 영역 흐림·잠금, 「구독자 전원」 체크 해제·비활성, 「10초 뒤에 보내기」 표시
 * @param {boolean} checked
 * [연계] ← 직접 발송 탭의 #check-send-this-device / → confirmCustomPush·executeCustomPush 가 isThisDeviceMode 로 읽는다
 */
window.toggleSendThisDevice = function (checked) {
    var opts = document.getElementById('this-device-options');
    if (opts) opts.style.display = checked ? 'block' : 'none';
    // 「전원」 계열 세 칸(구독자 전원·안드로이드에게만·iOS에게만)을 모두 풀고 잠근다
    Object.keys(SEND_ALL_BOXES).forEach(function (k) {
        var box = document.getElementById(SEND_ALL_BOXES[k]);
        if (!box) return;
        if (checked && box.checked) { box.checked = false; window.toggleSendAllSubscribers(false, k); }
        box.disabled = !!checked;
    });
    var zoneArea = document.getElementById('zone-selection-area');
    if (zoneArea) {
        zoneArea.style.opacity = checked ? '0.3' : '1';
        zoneArea.style.pointerEvents = checked ? 'none' : 'auto';
    }
};

/** "이 휴대폰에만 보내기(시험)" 가 켜져 있나. [연계] ← confirmCustomPush·executeCustomPush */
function isThisDeviceMode() {
    var cb = document.getElementById('check-send-this-device');
    return !!(cb && cb.checked);
}

// 「전원」 계열 세 칸 — 구독자 전원 · 안드로이드에게만 · iOS에게만(2026-12-14). 한 번에 하나만 켜진다.
//   사용자 원문: 「직접발송에서 구독자 전원에게 발송 외 IOS에게만 그리고 안드로이드에게만 발송하는 기능이 각각 있어야 할 것 같아.」
var SEND_ALL_BOXES = { all: 'check-send-all-subscribers', android: 'check-send-android-only', ios: 'check-send-ios-only' };
var SEND_ALL_LABEL = { all: '구독자 전원', android: '안드로이드 구독자 전원', ios: 'iOS 구독자 전원' };

/**
 * 「전원」 계열 세 칸 가운데 지금 켜진 것.
 * 예: 「iOS 구독자에게만 발송」 켬 → 'ios' · 셋 다 꺼짐 → ''(해역을 골라 보낸다)
 * @returns {''|'all'|'android'|'ios'}
 * [연계] ← confirmCustomPush·executeCustomPush / 'android'·'ios' 는 서버 /api/push-custom 의 platform 으로 실린다(routes/push.js — subscriber_audit.platformOf 로 가른다)
 */
function sendAllMode() {
    for (var k in SEND_ALL_BOXES) {
        var box = document.getElementById(SEND_ALL_BOXES[k]);
        if (box && box.checked) return k;
    }
    return '';
}

// 확인 창에 적은 「전원」 계열 대상(''·'all'·'android'·'ios' · null = 확인 창을 거치지 않음).
//   없으면: 확인 창에는 「iOS 구독자 전원」이라고 적혀 있는데 그 사이 칸이 바뀌어(키보드로는 닿는다) 구독자 전원에게 나갈 수 있다.
var _customPushConfirmedSendAll = null;

// 확인 창을 띄운 순간의 발송 모드('device' = 이 휴대폰 1대 · 'normal' = 해역/전원 · null = 확인 창을 거치지 않음).
//   확인 창이 떠 있는 동안 체크칸이 바뀌면(키보드로는 닿는다) 창에는 「이 휴대폰 1대(시험)」이라고 적혀 있는데
//   구독자에게 나갈 수 있었다(독립 검토 E). → 일반 발송은 "확인도 일반이었고 지금도 시험이 꺼져 있을 때"만 나간다.
var _customPushConfirmedMode = null;

/** 이 휴대폰의 푸시 주소(FCM 토큰 — capacitor-plugins.js 가 push_token 으로 저장). 없으면 null. */
function thisDevicePushToken() {
    try { return localStorage.getItem('push_token') || null; } catch (e) { return null; }
}

/**
 * 이 휴대폰 한 대에만 시험 푸시를 보낸다(서버 POST /api/admin/push-test-device).
 * 예: 「10초 뒤에 보내기」 켬 → 서버가 예약하고 바로 답한다 → "10초 뒤에 이 휴대폰으로 보냅니다" 안내
 * ★어떤 경우에도 일반 발송(/api/push-custom)으로 넘어가지 않는다 — 실패하면 실패라고 알리고 끝낸다.
 * @param {string} title @param {string} content @param {HTMLElement} btn - 최종 발송 버튼
 * [연계] ← executeCustomPush / → 서버 routes/push.js → services/push_device_test.js (admin.js fetch 래퍼가 관리자 토큰을 붙인다)
 */
async function executeThisDevicePush(title, content, btn) {
    var restore = function () {
        btn.disabled = false; btn.innerHTML = '지금 발송';
        document.getElementById('custom-push-confirm-overlay').style.display = 'none';
    };
    var token = thisDevicePushToken();
    if (!token) { alert('이 기기에는 푸시 주소가 없습니다.\n앱(안드로이드)에서 알림을 허용한 뒤 다시 시도하세요.'); restore(); return; }
    var delayCb = document.getElementById('check-this-device-delay');
    var delaySec = (delayCb && delayCb.checked) ? 10 : 0;
    try {
        var response = await fetch('/api/admin/push-test-device', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: token, title: title, content: content, delaySec: delaySec })
        });
        var result = await response.json();
        if (result && result.success) {
            alert(result.scheduled
                ? '✅ ' + result.delaySec + '초 뒤에 이 휴대폰으로 보냅니다.\n꺼진 상태를 시험하려면 지금 앱을 끄세요(최근 앱 목록에서 밀어서).\n\n※ 예약 발송은 실패해도 여기에 표시되지 않습니다. 알림이 안 오면 「10초 뒤에 보내기」를 끄고 다시 보내 보세요 — 실패 이유가 화면에 나옵니다.'
                : '✅ 이 휴대폰으로 보냈습니다.');
        } else {
            alert('❌ 시험 발송 실패: ' + ((result && result.error) || ('HTTP ' + response.status)));
        }
    } catch (e) { alert('❌ 서버 통신 오류: ' + e.message); }
    restore();
}

/**
 * 「구독자 전원」·「안드로이드에게만」·「iOS에게만」 체크칸을 켜고 끌 때.
 * 예: toggleSendAllSubscribers(true, 'ios') → 다른 두 칸을 끄고, 해역 선택을 잠그고, 받는 사람 수를 iOS 등록 기기 수로 적는다
 *
 * [동작]
 * - 켤 때: 세 칸 가운데 방금 켠 것만 남긴다 + 해역 선택 영역 비활성화 + 카운터에 묶음 이름·등록 기기 수 표시
 * - 끌 때: 해역 선택 영역 활성화 + 카운터를 현재 체크된 해역 수로 복원
 * @param {boolean} checked
 * @param {'all'|'android'|'ios'} [which='all'] - 어느 칸인가
 * [연계] ← 세 체크칸의 onchange · toggleSendThisDevice / 받는 수 = window._subscriberStats(/api/push-subscriber-stats 의 activeSubscribers·totalSubscribers · platforms.<묶음>.active·total)
 */
window.toggleSendAllSubscribers = function (checked, which) {
    which = which || 'all';
    if (checked) {
        Object.keys(SEND_ALL_BOXES).forEach(function (k) {
            var box = document.getElementById(SEND_ALL_BOXES[k]);
            if (box && k !== which) box.checked = false;
        });
    }
    var mode = checked ? which : '';
    var zoneArea = document.getElementById('zone-selection-area');
    if (zoneArea) {
        zoneArea.style.opacity = mode ? '0.3' : '1';
        zoneArea.style.pointerEvents = mode ? 'none' : 'auto';
    }
    var countEl = document.getElementById('target-zone-count');
    if (countEl) {
        countEl.textContent = mode ? ({ all: '전원', android: '안드로이드 전원', ios: 'iOS 전원' })[mode] : document.querySelectorAll('.zone-checkbox:checked').length;
    }
    // 받는 수 — 관리자 「구독 현황」 카드와 같은 두 숫자를 함께 적는다: 실제 수신자(알림 켬 · 같은 기기 1명) · 등록 기기(줄) 수.
    //   등록 수만 적으면 실제와 크게 다를 수 있다(독립 검토 M2 — 운영 2026-12-14: iOS 등록 4대 가운데 알림을 켠 사람은 1명).
    //   서버는 알림을 끈 줄에는 보내지 않는다(routes/push.js — options.master===false 건너뜀).
    var recipientEl = document.getElementById('target-recipient-count');
    if (recipientEl) {
        var stats = window._subscriberStats;
        if (mode) {
            var p = !stats ? null : (mode === 'all' ? { total: stats.totalSubscribers, active: stats.activeSubscribers } : (stats.platforms && stats.platforms[mode]));
            recipientEl.textContent = (!p || p.total == null) ? ''   // 숫자를 모르면 비운다(해역 기준으로 적어 둔 옛 숫자를 남기지 않는다)
                : (p.active == null ? '(등록 ' + p.total + '대)' : '(실제 수신 약 ' + p.active + '명 · 등록 ' + p.total + '대)');
        } else {
            window.updateTargetCount(); // 해제 시 선택된 해역 기반으로 재계산
        }
    }
};

window.toggleAllZones = function (checked) {
    document.querySelectorAll('.zone-checkbox, .main-region-checkbox, .sub-region-checkbox').forEach(function(cb) { cb.checked = checked; });
    window.updateTargetCount();
};

/**
 * 선택된 해역 수와 예상 수신 인원을 카운터에 표시합니다.
 *
 * [동작 방식]
 * 1. 체크된 소분류 해역(zone-checkbox) 수를 카운트 → "N개 구역"
 * 2. 각 해역의 구독자 수를 _subscriberStats에서 조회하여 최대값 표시 → "(약 N명)"
 *    - 최대값을 사용하는 이유: 한 사용자가 여러 해역을 구독하면 단순 합산 시 중복됨
 *    - "약"을 붙이는 이유: 야간모드 필터 등 실제 발송 시 추가 필터링이 있을 수 있음
 *
 * [연계] renderCustomPushTab()에서 체크박스 onchange 이벤트로 호출됨
 */
window.updateTargetCount = function () {
    var checked = document.querySelectorAll('.zone-checkbox:checked');
    var el = document.getElementById('target-zone-count');
    if (el) el.textContent = checked.length;

    // 예상 수신 인원 계산 (구독자 통계가 있을 때만)
    var recipientEl = document.getElementById('target-recipient-count');
    if (recipientEl) {
        var stats = window._subscriberStats;
        if (stats && stats.zoneCounts && checked.length > 0) {
            // 선택된 해역 중 가장 많은 구독자 수를 기준으로 표시
            // (단순 합산은 중복 카운트가 되므로 최대값이 더 정확한 추정)
            var maxCount = 0;
            checked.forEach(function(cb) {
                var count = stats.zoneCounts[cb.value] || 0;
                if (count > maxCount) maxCount = count;
            });
            recipientEl.textContent = '(약 ' + maxCount + '명)';
        } else {
            recipientEl.textContent = '';
        }
    }
};

window.updateCustomPushPreview = function () {
    var titleVal = document.getElementById('custom-push-title').value;
    var contentVal = document.getElementById('custom-push-content').value;
    var pt = document.getElementById('preview-title');
    var pc = document.getElementById('preview-content');
    var cc = document.getElementById('custom-push-char-count');
    if (pt) pt.textContent = titleVal || '(제목 미리보기)';
    if (pc) pc.textContent = contentVal || '(내용 미리보기)';
    if (cc) cc.textContent = contentVal.length + ' / 500자';
};

window.confirmCustomPush = function () {
    var title = document.getElementById('custom-push-title').value.trim();
    var content = document.getElementById('custom-push-content').value.trim();
    var checked = document.querySelectorAll('.zone-checkbox:checked');
    var allChecked = document.getElementById('check-all-zones').checked;
    var sendAll = sendAllMode();           // '' · 'all' · 'android' · 'ios'
    var thisDevice = isThisDeviceMode();   // 시험: 이 휴대폰 한 대에만 — 해역 선택을 보지 않는다
    if (!thisDevice && !sendAll && checked.length === 0 && !allChecked) { alert('발송 대상 해역을 선택해주세요.'); return; }
    if (!title || !content) { alert('제목과 내용을 입력해주세요.'); return; }
    if (thisDevice && !thisDevicePushToken()) { alert('이 기기에는 푸시 주소가 없습니다.\n앱(안드로이드)에서 알림을 허용한 뒤 다시 시도하세요.'); return; }
    document.getElementById('confirm-target-text').textContent = thisDevice ? '이 휴대폰 1대(시험)' : (sendAll ? SEND_ALL_LABEL[sendAll] : (allChecked ? '전체 해역' : (checked.length + '개 해역')));
    _customPushConfirmedMode = thisDevice ? 'device' : 'normal';   // 확인 창에 적은 대상을 붙잡아 둔다
    _customPushConfirmedSendAll = sendAll;
    document.getElementById('custom-push-confirm-overlay').style.display = 'flex';
};

window.executeCustomPush = async function () {
    var title = document.getElementById('custom-push-title').value.trim();
    var content = document.getElementById('custom-push-content').value.trim();
    var checked = document.querySelectorAll('.zone-checkbox:checked');
    var allChecked = document.getElementById('check-all-zones').checked;
    var sendAll = sendAllMode();
    var targetZones = sendAll ? SEND_ALL_LABEL[sendAll] : (allChecked ? '전체 해역' : Array.from(checked).map(function(cb) { return cb.value; }).join(', '));

    var btn = document.getElementById('final-send-btn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> 발송 중...';

    // [시험 발송] 이 휴대폰 한 대에만 — 여기서 끝낸다(아래 일반 발송으로 내려가지 않는다).
    //   확인 창에 「이 휴대폰 1대(시험)」이라고 적었거나, 지금 시험 체크칸이 켜져 있으면 시험이다.
    //   일반 발송은 둘 다 아닐 때만 — 확인 창을 거치지 않았거나(null) 그 사이 무엇이 바뀌었으면 보내지 않는다.
    var confirmedMode = _customPushConfirmedMode, confirmedSendAll = _customPushConfirmedSendAll;
    _customPushConfirmedMode = null; _customPushConfirmedSendAll = null;
    if (confirmedMode === 'device' || isThisDeviceMode()) { await executeThisDevicePush(title, content, btn); return; }
    // 「전원」 계열 칸이 확인 창에 적은 것과 달라졌어도 보내지 않는다(예: 「iOS 구독자 전원」으로 확인했는데 지금은 「구독자 전원」).
    if (confirmedMode !== 'normal' || confirmedSendAll !== sendAll) {
        alert('발송 대상을 다시 확인해 주세요. (확인 창을 다시 열어 주세요)');
        btn.disabled = false; btn.innerHTML = '지금 발송';
        document.getElementById('custom-push-confirm-overlay').style.display = 'none';
        return;
    }

    try {
        var response = await fetch('/api/push-custom', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            // platform 은 「안드로이드에게만」·「iOS에게만」일 때만 싣는다(undefined 는 JSON 에서 빠진다 — 전원·해역 발송 본문은 종전과 같다)
            body: JSON.stringify({ title: title, content: content, targetZones: targetZones, sendToAllSubscribers: !!sendAll, platform: (sendAll === 'android' || sendAll === 'ios') ? sendAll : undefined })
        });
        var result = await response.json();
        if (result.success) {
            // 새 이력이 추가되었으므로 캐시 무효화 — 이력 탭 재진입 시 최신 fetch
            _invalidateHistoryCache();
            alert('✅ 푸시 발송 완료\n성공: ' + result.successCount + '건 / 실패: ' + result.failCount + '건'
                + (result.historySaved === false ? '\n\n⚠ 푸시는 나갔지만 발송 기록을 저장하지 못했습니다(이력에 안 보입니다). 다시 보내지 마세요.' : ''));   // 서버가 기록 저장만 실패한 때(routes/push.js /api/push-custom)
            window.switchAlertAdminTab('custom');
        }
        else { alert('❌ 발송 실패: ' + (result.error || '알 수 없는 오류')); document.getElementById('custom-push-confirm-overlay').style.display = 'none'; }
    } catch (e) { alert('❌ 서버 통신 오류: ' + e.message); }
    finally { btn.disabled = false; btn.textContent = '지금 발송'; }
};
