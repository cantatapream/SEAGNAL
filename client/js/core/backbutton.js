/**
 * ============================================================================
 * 파일명: js/backbutton.js
 * 역할: 하드웨어 뒤로가기 버튼 처리 + 팝업 스택 관리
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음 (전역 팝업 open/close 함수를 런타임에 래핑)
 *  - 서버 API      : 없음
 *  - 마크업        : index2.html 각종 팝업/모달 (#main-notice-popup,
 *                    #alert-detail-popup, #buoy-info-modal, #report-modal,
 *                    #server-maintenance-popup 등)
 *  - 나를 쓰는 곳  : 네이티브 하드웨어 뒤로가기 이벤트 + 다수 feature 공용 —
 *                    window.PopupStack 을 marine.js·ocean_bottom_sheet1.js·
 *                    fishing.js·admin.js 등 다수 파일이 사용.
 *                    PopupStack.detach 는 life_safety.js 가 숨은 해양생활 섹션의 팝업 항목을
 *                    잠시 빼 둘 때만 쓴다(2026-10-16)
 * ============================================================================
 *
 * [설명]
 * - 모바일 하드웨어 뒤로가기 버튼 이벤트를 캡처하여 처리
 * - 팝업 스택(LIFO)을 관리하여 뒤로가기 시 마지막 팝업부터 닫기
 * - 팝업이 없을 때 뒤로가기 2번 연속 누르면 앱 종료
 * - 기존 팝업 open/close 함수를 래핑하여 자동으로 스택에 등록/해제
 *
 * [로딩 순서] app_init.js 이후 (모든 팝업 함수가 등록된 후)
 * ============================================================================
 */

(function () {
    'use strict';

    // ========================================================================
    // 팝업 스택 관리자
    // ========================================================================
    var popupStack = [];
    // 팝업이 뒤로가기 말고 다른 길로 닫힌 마지막 시각(ms) — PopupStack.remove 가 적고 handleBackPress 가 읽는다.
    var lastClosedElsewhereAt = 0;
    var JUST_CLOSED_MS = 1500;

    /**
     * 팝업을 스택에 등록
     * @param {string} id - 팝업 고유 식별자
     * @param {Function} closeFn - 팝업을 닫는 함수
     */
    // 웹 모드(History 함정 사용) 여부 — initHistoryTrapBackButton 이 켠다. 앱(Capacitor)에서는 꺼져 있어 아래 동작이 전부 무시된다.
    var historyTrapMode = false;
    // 팝업이 열리고 닫힐 때 불린다(아이폰 홈 화면 앱에서만 채워진다) — initPopupSyncedBack 참고. true=열림 · false=닫힘
    var syncPopupHistory = null;

    /**
     * 뒤로가기 동작 기록(최근 60줄)을 폰 저장소 seagnal_back_log 에 남긴다 — 실기기에서 무슨 일이 있었는지 나중에 읽으려는 것.
     * 예: blog('popstate', 'stack=ocean-bottom-sheet')
     * @param {string} kind 사건 종류  @param {string} [detail] 부가 내용
     * [연계] → window.SeagnalBackLog.text() — 화면에서 보는 단추는 지금 없다(관리자 시험 카드의 「뒤로가기 기록」 단추가 보던 것 — 카드는 2026-12-14 뺐다). 기록은 계속 남는다.
     * [왜] 개인정보 없음(시각·사건·팝업 이름·기록 길이만). 저장이 막혀도 앱 동작에는 영향 없다.
     */
    function blog(kind, detail) {
        try {
            var arr = JSON.parse(localStorage.getItem('seagnal_back_log') || '[]');
            var st = history.state && history.state.seagnalTrap ? 'T' : '-';
            arr.push([new Date().toISOString().slice(11, 23), kind, (detail || '') + ' h=' + history.length + ' ' + st]);
            if (arr.length > 60) arr = arr.slice(arr.length - 60);
            localStorage.setItem('seagnal_back_log', JSON.stringify(arr));
        } catch (e) { /* 기록만 못 남길 뿐 */ }
    }
    window.SeagnalBackLog = {
        /** @returns {string} 사람이 읽는 기록(한 줄에 한 사건, 시각은 UTC) */
        text: function () {
            try {
                var a = JSON.parse(localStorage.getItem('seagnal_back_log') || '[]');
                return a.length ? a.map(function (r) { return r.join('  '); }).join('\n') : '(기록 없음)';
            } catch (e) { return '(읽지 못함)'; }
        },
        clear: function () { try { localStorage.removeItem('seagnal_back_log'); } catch (e) { /* 무시 */ } }
    };

    window.PopupStack = {
        push: function (id, closeFn) {
            // 중복 등록 방지
            for (var i = 0; i < popupStack.length; i++) {
                if (popupStack[i].id === id) return;
            }
            popupStack.push({ id: id, close: closeFn });
            // 팝업이 새로 열리면 「한번 더 누르면 종료」 대기를 푼다 — 토스트가 뜬 뒤 2.5초 안에 팝업을 열고 그 팝업이
            // 뒤로가기 말고 다른 길로 닫혔을 때, 다음 뒤로가기 한 번에 앱이 꺼지지 않게(사용자 2026-12-14 「앱 자체가 꺼지는문제」)
            lastBackPressTime = 0;
            if (syncPopupHistory) syncPopupHistory(true);   // 팝업이 화면에 그려지기 전에 — 밀 때 보일 사진이 「팝업 직전 화면」이 되게
            if (historyTrapMode) blog('popup-open', id);   // 함정 보강은 누름(pushOnTap)이 맡는다 — 팝업은 대개 누른 직후 열린다
        },

        remove: function (id) {
            var before = popupStack.length;
            popupStack = popupStack.filter(function (item) {
                return item.id !== id;
            });
            // 뒤로가기가 아닌 길(바깥 누름·✕)로 닫힌 시각 — handleBackPress 가 「방금 닫힌 팝업」을 알아보는 데 쓴다.
            // popLast 는 먼저 꺼낸 뒤 닫으므로 여기서 줄지 않는다(뒤로가기로 닫은 것은 세지 않는다).
            if (popupStack.length < before) {
                lastClosedElsewhereAt = Date.now();
                if (syncPopupHistory) syncPopupHistory(false);
            }
        },

        /**
         * 항목 하나를 닫지 않고 스택에서 꺼내 돌려준다(없으면 null) — 나중에 push(e.id, e.close)로 되돌린다.
         * 예: 바다낚시 지점 팝업을 연 채 해양안전으로 감 → detach('fishing-bottomsheet') → 보이지 않는
         *     그 팝업이 첫 뒤로가기를 가져가지 않는다. 돌아오면 다시 push.
         * @param {string} id - 팝업 고유 식별자
         * @returns {{id:string, close:Function}|null}
         * [연계] ← marine-life/safety/life_safety.js _syncBackStack() — 숨은 섹션의 팝업만(2026-10-16)
         */
        detach: function (id) {
            for (var i = 0; i < popupStack.length; i++) {
                if (popupStack[i].id === id) {
                    var det = popupStack.splice(i, 1)[0];
                    if (syncPopupHistory) syncPopupHistory(false);
                    return det;
                }
            }
            return null;
        },

        popLast: function () {
            if (popupStack.length === 0) return false;
            var last = popupStack.pop();
            if (syncPopupHistory) syncPopupHistory(false);
            try {
                last.close();
            } catch (e) {
                console.warn('[BackButton] 팝업 닫기 실패:', last.id, e);
            }
            return true;
        },

        isEmpty: function () {
            return popupStack.length === 0;
        },

        size: function () {
            return popupStack.length;
        },

        // 디버깅용
        list: function () {
            return popupStack.map(function (item) { return item.id; });
        }
    };

    // ========================================================================
    // 기존 팝업 함수 래핑 (자동 스택 등록/해제)
    // ========================================================================

    /**
     * 1. 설정 모달 (settings.js)
     *    open: openSettingsModal() → modal.classList.remove('hidden')
     *    close: closeSettingsModal() → modal.classList.add('hidden')
     */
    function wrapSettingsModal() {
        var origOpen = window.openSettingsModal;
        var origClose = window.closeSettingsModal;
        if (!origOpen || !origClose) return;

        window.openSettingsModal = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('settings-modal', function () {
                window.closeSettingsModal();
            });
        };

        window.closeSettingsModal = function () {
            PopupStack.remove('settings-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 2. KMA iframe 모달 (ui_modal.js)
     */
    function wrapKmaIframeModal() {
        var origOpen = window.openKmaIframeModal;
        var origClose = window.closeKmaIframeModal;
        if (!origOpen || !origClose) return;

        window.openKmaIframeModal = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('kma-iframe-modal', function () {
                window.closeKmaIframeModal();
            });
        };

        window.closeKmaIframeModal = function () {
            PopupStack.remove('kma-iframe-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 3. SEAGNAL 시스템 모달 (ui_modal.js)
     */
    function wrapSeagnalModal() {
        var origOpen = window.showSeagnalModal;
        var origClose = window.closeSeagnalModal;
        if (!origOpen || !origClose) return;

        window.showSeagnalModal = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('seagnal-custom-modal', function () {
                window.closeSeagnalModal();
            });
        };

        window.closeSeagnalModal = function () {
            PopupStack.remove('seagnal-custom-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 4. 특보 히스토리 팝업 (alert_history.js)
     */
    function wrapAlertHistoryPopup() {
        var origOpen = window.showAlertHistoryPopup;
        var origClose = window.closeAlertHistoryPopup;
        if (!origOpen || !origClose) return;

        window.showAlertHistoryPopup = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('alert-history-modal', function () {
                window.closeAlertHistoryPopup();
            });
        };

        window.closeAlertHistoryPopup = function () {
            PopupStack.remove('alert-history-modal');
            origClose.apply(this, arguments);
        };

        // 해역별 📋 통보문 팝업(showZoneBulletins)도 같은 #alert-history-modal 을 쓰고
        // closeAlertHistoryPopup 으로 닫힌다 — 그런데 여는 함수가 따로라 스택에 안 올라가
        // 휴대폰 뒤로가기가 이 팝업을 못 닫았다(2026-11-18 사용자 보고). 같은 id 로 올린다.
        var origZone = window.showZoneBulletins;
        if (origZone) {
            window.showZoneBulletins = function () {
                origZone.apply(this, arguments);
                PopupStack.push('alert-history-modal', function () {
                    window.closeAlertHistoryPopup();
                });
            };
        }
    }

    /**
     * 5. Windy 팝업 (windy.js)
     */
    function wrapWindyPopup() {
        var origOpen = window.showWindyPopup;
        var origClose = window.closeWindyPopup;
        if (!origOpen || !origClose) return;

        window.showWindyPopup = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('windy-modal', function () {
                window.closeWindyPopup();
            });
        };

        window.closeWindyPopup = function () {
            PopupStack.remove('windy-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 6. 해구별 기상정보 이용안내 팝업 (forecast.js)
     */
    function wrapSeaZoneInfoPopup() {
        var origOpen = window.showSeaZoneInfoPopup;
        var origClose = window.closeSeaZoneInfoPopup;
        if (!origOpen || !origClose) return;

        window.showSeaZoneInfoPopup = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('sea-zone-info-modal', function () {
                window.closeSeaZoneInfoPopup();
            });
        };

        window.closeSeaZoneInfoPopup = function () {
            PopupStack.remove('sea-zone-info-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 7. 조석 즐겨찾기 모달 (tide.js)
     */
    function wrapTideFavModal() {
        var origOpen = window.openTideFavModal;
        var origClose = window.closeTideFavModal;
        if (!origOpen || !origClose) return;

        window.openTideFavModal = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('tide-fav-modal', function () {
                window.closeTideFavModal();
            });
        };

        window.closeTideFavModal = function () {
            PopupStack.remove('tide-fav-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 8. 홍보 상세 모달 (promo.js)
     */
    function wrapPromoDetailModal() {
        var origOpen = window.openPromoDetail;
        var origClose = window.closePromoDetail;
        if (!origOpen || !origClose) return;

        window.openPromoDetail = function () {
            origOpen.apply(this, arguments);
            PopupStack.push('promo-detail-modal', function () {
                window.closePromoDetail();
            });
        };

        window.closePromoDetail = function () {
            PopupStack.remove('promo-detail-modal');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 9. 공지 팝업 (admin_trigger.js)
     */
    function wrapNoticePopup() {
        var origClose = window.closeNoticePopup;
        if (!origClose) return;

        // showNoticePopup은 로컬 함수이므로 DOM 감시로 등록
        var noticeObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'main-notice-popup' || (node.querySelector && node.querySelector('#main-notice-popup'))) {
                        PopupStack.push('main-notice-popup', function () {
                            // closeNoticePopup은 noticeId 인자가 필요
                            var popup = document.getElementById('main-notice-popup');
                            if (popup) popup.remove();
                        });
                    }
                });
            });
        });
        noticeObserver.observe(document.body, { childList: true });

        window.closeNoticePopup = function () {
            PopupStack.remove('main-notice-popup');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 10. 경보 상세 팝업 (fix_popup_logic.js)
     */
    function wrapAlertDetailPopup() {
        if (!window.AlertDetailPopup) return;

        var origShow = window.AlertDetailPopup.show;
        var origClose = window.AlertDetailPopup.close;
        if (!origShow || !origClose) return;

        window.AlertDetailPopup.show = function () {
            origShow.apply(this, arguments);
            // show 내부에서 suppressSafetyPopup 체크로 실제 표시 안 될 수 있음
            var popup = document.getElementById('alert-detail-popup');
            if (popup) {
                PopupStack.push('alert-detail-popup', function () {
                    window.AlertDetailPopup.close();
                });
            }
        };

        window.AlertDetailPopup.close = function () {
            PopupStack.remove('alert-detail-popup');
            origClose.apply(this, arguments);
        };
    }

    /**
     * 11. 제보 모달 (report_user.js)
     *     닫기가 inline onclick으로 document.getElementById('report-modal').remove()
     */
    function wrapReportModal() {
        var origOpen = window.openReportModal;
        if (!origOpen) return;

        window.openReportModal = function () {
            origOpen.apply(this, arguments);
            var modal = document.getElementById('report-modal');
            if (modal) {
                PopupStack.push('report-modal', function () {
                    var m = document.getElementById('report-modal');
                    if (m) m.remove();
                });
            }
        };

        // report-modal은 inline onclick으로 .remove()가 호출되므로 DOM 감시로 제거 감지
        var reportObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'report-modal') {
                        PopupStack.remove('report-modal');
                    }
                });
            });
        });
        reportObserver.observe(document.body, { childList: true });
    }

    /**
     * 12. 설문 팝업 (survey_user.js)
     *     IIFE 내부 함수이므로 DOM 감시로 등록/해제
     */
    function wrapSurveyPopup() {
        var surveyObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'survey-user-popup') {
                        PopupStack.push('survey-user-popup', function () {
                            var popup = document.getElementById('survey-user-popup');
                            if (popup) popup.remove();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'survey-user-popup') {
                        PopupStack.remove('survey-user-popup');
                    }
                });
            });
        });
        surveyObserver.observe(document.body, { childList: true });
    }

    /**
     * 13. 해역별 기상 예보 테이블 모달 (forecast.js)
     *     closeModal이 로컬 함수이므로 DOM 감시로 처리
     */
    function wrapSeaForecastModal() {
        var origOpen = window.showSeaForecastTable;
        if (!origOpen) return;

        window.showSeaForecastTable = function () {
            origOpen.apply(this, arguments);
            var modal = document.getElementById('sea-forecast-modal');
            if (modal) {
                PopupStack.push('sea-forecast-modal', function () {
                    var m = document.getElementById('sea-forecast-modal');
                    if (m) {
                        m.style.background = 'rgba(0, 0, 0, 0)';
                        var content = m.querySelector('.forecast-modal-content');
                        if (content) {
                            content.style.transform = 'scale(0.9) translateY(20px)';
                            content.style.opacity = '0';
                        }
                        setTimeout(function () { m.remove(); }, 300);
                    }
                });
            }
        };

        // DOM 제거 감시
        var forecastObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'sea-forecast-modal') {
                        PopupStack.remove('sea-forecast-modal');
                    }
                });
            });
        });
        forecastObserver.observe(document.body, { childList: true });
    }

    /**
     * 14. 제보 답변 팝업 (report_user.js)
     *     DOM 감시로 처리
     */
    function wrapReportAnswerPopup() {
        var reportAnswerObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'report-answer-popup' || (node.querySelector && node.querySelector('#report-answer-popup'))) {
                        PopupStack.push('report-answer-popup', function () {
                            var popup = document.getElementById('report-answer-popup');
                            if (popup) popup.remove();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'report-answer-popup') {
                        PopupStack.remove('report-answer-popup');
                    }
                });
            });
        });
        reportAnswerObserver.observe(document.body, { childList: true });
    }

    /**
     * 15. 앱 업데이트 팝업 (capacitor-plugins.js)
     *     DOM 감시로 처리 (type="module"이라 로딩 순서가 다름)
     */
    function wrapAppUpdatePopup() {
        var updateObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'app-update-overlay') {
                        PopupStack.push('app-update-overlay', function () {
                            var popup = document.getElementById('app-update-overlay');
                            if (popup) popup.remove();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'app-update-overlay') {
                        PopupStack.remove('app-update-overlay');
                    }
                });
            });
        });
        updateObserver.observe(document.body, { childList: true });
    }

    /**
     * 16. 서버 점검/네트워크 오류 팝업 (admin_trigger.js)
     */
    function wrapMaintenancePopup() {
        var maintObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'server-maintenance-popup') {
                        PopupStack.push('server-maintenance-popup', function () {
                            var popup = document.getElementById('server-maintenance-popup');
                            if (popup) { popup.remove(); window.location.reload(); }
                        });
                    }
                    if (node.id === 'network-error-popup') {
                        PopupStack.push('network-error-popup', function () {
                            var popup = document.getElementById('network-error-popup');
                            if (popup) { popup.remove(); window.location.reload(); }
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'server-maintenance-popup') {
                        PopupStack.remove('server-maintenance-popup');
                    }
                    if (node.id === 'network-error-popup') {
                        PopupStack.remove('network-error-popup');
                    }
                });
            });
        });
        maintObserver.observe(document.body, { childList: true });
    }

    /**
     * 17. 해구별 기상정보 모달 (marine.js)
     *     closeSeaZoneModal이 전역 함수이므로 래핑 + DOM 감시로 처리
     */
    function wrapSeaZoneModal() {
        var origClose = window.closeSeaZoneModal;
        if (!origClose) return;

        window.closeSeaZoneModal = function () {
            PopupStack.remove('sea-zone-modal');
            origClose.apply(this, arguments);
        };

        // showMarineZoneModal은 로컬 함수이므로 DOM 감시로 등록
        var seaZoneObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'sea-zone-modal') {
                        PopupStack.push('sea-zone-modal', function () {
                            window.closeSeaZoneModal();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'sea-zone-modal') {
                        PopupStack.remove('sea-zone-modal');
                    }
                });
            });
        });
        seaZoneObserver.observe(document.body, { childList: true });
    }

    /**
     * 18. 해구별 Windy 팝업 (marine.js - openZoneWindy)
     *     zone-windy-modal은 windy.js의 windy-modal과 별개
     */
    function wrapZoneWindyPopup() {
        var origClose = window.closeZoneWindyPopup;
        if (!origClose) return;

        window.closeZoneWindyPopup = function () {
            PopupStack.remove('zone-windy-modal');
            origClose.apply(this, arguments);
        };

        // DOM 감시로 등록/해제
        var zoneWindyObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'zone-windy-modal') {
                        PopupStack.push('zone-windy-modal', function () {
                            window.closeZoneWindyPopup();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'zone-windy-modal') {
                        PopupStack.remove('zone-windy-modal');
                    }
                });
            });
        });
        zoneWindyObserver.observe(document.body, { childList: true });
    }

    /**
     * 19. 연안기상 이미지 모달 (render_coastal.js)
     *     showImageModal은 로컬 함수이므로 DOM 감시로 처리
     */
    function wrapImageModal() {
        var imageModalObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'image-modal-overlay') {
                        PopupStack.push('image-modal-overlay', function () {
                            var overlay = document.getElementById('image-modal-overlay');
                            if (overlay) overlay.remove();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'image-modal-overlay') {
                        PopupStack.remove('image-modal-overlay');
                    }
                });
            });
        });
        imageModalObserver.observe(document.body, { childList: true });
    }

    /**
     * 20. 부이 정보 모달 (seaZones.js)
     *     buoy-info-modal + buoy-modal-backdrop 함께 제거
     */
    function wrapBuoyInfoModal() {
        var buoyObserver = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.id === 'buoy-info-modal') {
                        PopupStack.push('buoy-info-modal', function () {
                            var modal = document.getElementById('buoy-info-modal');
                            if (modal) modal.remove();
                            var backdrop = document.getElementById('buoy-modal-backdrop');
                            if (backdrop) backdrop.remove();
                        });
                    }
                });
                mutation.removedNodes.forEach(function (node) {
                    if (node.id === 'buoy-info-modal') {
                        PopupStack.remove('buoy-info-modal');
                    }
                });
            });
        });
        buoyObserver.observe(document.body, { childList: true });
    }



    // ========================================================================
    // 뒤로가기 토스트 및 앱 종료 로직
    // ========================================================================
    var lastBackPressTime = 0;
    var BACK_PRESS_INTERVAL = 2500; // 2.5초 이내에 다시 누르면 종료
    var toastTimer = null;

    /**
     * "한 번 더 누르면 종료" 안내 토스트를 화면에 표시.
     * 이미 표시된 토스트는 제거 후 새로 만듦. 일정 시간 후 자동 제거.
     *
     * [호출 시점] 뒤로가기 버튼이 1단계 종료 직전 상태에서 눌렸을 때.
     */
    function showExitToast() {
        // 기존 토스트가 있으면 제거
        var existing = document.getElementById('back-exit-toast');
        if (existing) existing.remove();

        var toast = document.createElement('div');
        toast.id = 'back-exit-toast';
        toast.textContent = '한번 더 누르면 종료됩니다';
        document.body.appendChild(toast);

        // 표시 애니메이션
        requestAnimationFrame(function () {
            toast.classList.add('show');
        });

        // 자동 제거
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            toast.classList.remove('show');
            setTimeout(function () {
                if (toast.parentNode) toast.remove();
            }, 300);
        }, BACK_PRESS_INTERVAL);
    }

    // ========================================================================
    // 뒤로가기 공통 처리 로직
    // ========================================================================
    function handleBackPress(exitAppFn) {
        // 1. 팝업 스택에 팝업이 있으면 마지막 팝업 닫기
        if (!PopupStack.isEmpty()) {
            blog('close-popup', PopupStack.list().slice(-1)[0]);
            PopupStack.popLast();
            return;
        }
        // 1-1. 방금(1.5초 안) 다른 길로 닫힌 팝업이 있으면, 이번 뒤로가기는 그 팝업을 닫으려던 것으로 보고 여기서 끝낸다.
        // [왜] 사용자 2026-12-14 안드로이드 영상 「나가지는 문제가 있는데 ?」 — 뒤로가기를 화면 가장자리 밀기로 하면
        //  손가락이 닿는 순간 「팝업 바깥을 누름」으로 먼저 처리돼 팝업이 닫히고(예: 특보 현황 팝업 ocean_warn_active5.js
        //  _bindOutsideClose 의 pointerdown), 손을 뗄 때 오는 뒤로가기는 닫을 팝업이 없어 종료 안내·종료로 넘어갔다.
        //  영상에서 뒤로 한 번에 팝업 닫힘과 「한번 더 누르면 종료됩니다」가 같이 나왔고, 다음 팝업에서 뒤로 한 번에 앱이 꺼졌다.
        if (Date.now() - lastClosedElsewhereAt < JUST_CLOSED_MS) {
            lastClosedElsewhereAt = 0;   // 한 번만 삼킨다 — 이어지는 뒤로가기는 평소대로
            blog('just-closed');
            return;
        }
        blog('no-popup');

        // 2. 팝업이 없으면 종료 로직
        var now = Date.now();
        if (now - lastBackPressTime < BACK_PRESS_INTERVAL) {
            // 연속 뒤로가기 → 앱 종료
            exitAppFn();
        } else {
            // 첫 번째 뒤로가기 → 토스트 표시
            lastBackPressTime = now;
            showExitToast();
        }
    }

    // ========================================================================
    // Capacitor 뒤로가기 이벤트 리스너 (Capacitor 네이티브 환경)
    // ========================================================================
    var backButtonRegistered = false;

    function registerBackButtonListener(AppPlugin) {
        if (backButtonRegistered) return true;
        if (!AppPlugin || !AppPlugin.addListener) return false;

        var added = AppPlugin.addListener('backButton', function () {
            handleBackPress(function () {
                AppPlugin.exitApp();
            });
        });
        // 설치된 앱에 뒤로가기 부품(@capacitor/app 네이티브)이 없으면 등록이 실패로 돌아온다(옛 앱 — 2026-12-17 관리자 앱 화면 오류
        //   「"App" plugin is not implemented on android」 1건). 받지 않으면 처리 안 된 실패로 남는다. 받아서 남기기만 한다 —
        //   부품이 없는 앱이 뒤로가기를 어떻게 처리하는지는 실기기로 확인하지 않았다. 근본 해결은 앱을 새로 받는 것이다.
        //   다시 시도하지 않는다(부품이 없으면 몇 번을 불러도 같은 실패다).
        if (added && typeof added.catch === 'function') {
            added.catch(function (e) {
                console.warn('[BackButton] 이 앱에는 뒤로가기 부품이 없어 등록하지 못함(앱 업데이트 필요):', e && e.message);
            });
        }

        backButtonRegistered = true;
        console.log('[BackButton] Capacitor 뒤로가기 핸들러 등록 완료');
        return true;
    }

    /**
     * Capacitor 네이티브 환경에서 뒤로가기 버튼 핸들러 초기화.
     * 웹 환경에서는 false 반환하여 fallback (initHistoryTrapBackButton).
     *
     * [동작] App.addListener('backButton', ...) 으로 Android 하드웨어 뒤로가기를 가로채
     *  모달/시트/홈 으로 단계적 이동. 더 이상 갈 곳 없으면 토스트 → 한번 더 누르면 종료.
     */
    function initCapacitorBackButton() {
        if (!window.Capacitor || !window.Capacitor.isNativePlatform()) return false;

        // 방법 1: window.Capacitor.Plugins.App 직접 접근
        if (window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
            if (registerBackButtonListener(window.Capacitor.Plugins.App)) return true;
        }

        // 방법 2: 동적 import 시도 (모듈 로딩이 완료된 경우)
        try {
            import('@capacitor/app').then(function (module) {
                var App = module.App;
                if (registerBackButtonListener(App)) {
                    console.log('[BackButton] dynamic import 방식으로 등록 성공');
                }
            }).catch(function () {
                console.warn('[BackButton] dynamic import 실패, 폴링 시작');
            });
        } catch (e) {
            // import()를 지원하지 않는 환경
        }

        // 방법 3: 플러그인이 늦게 등록될 수 있으므로 폴링으로 재시도
        var retryCount = 0;
        var maxRetries = 20;
        var retryInterval = setInterval(function () {
            retryCount++;
            if (backButtonRegistered) {
                clearInterval(retryInterval);
                return;
            }
            if (window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
                if (registerBackButtonListener(window.Capacitor.Plugins.App)) {
                    clearInterval(retryInterval);
                    console.log('[BackButton] 폴링 방식으로 등록 성공 (' + retryCount + '번째 시도)');
                }
            }
            if (retryCount >= maxRetries) {
                clearInterval(retryInterval);
                if (!backButtonRegistered) {
                    console.error('[BackButton] Capacitor App 플러그인 등록 실패 (최대 재시도 초과)');
                }
            }
        }, 500);

        // 일단 true 반환 (재시도 진행 중이므로 History API 폴백 방지)
        return true;
    }

    // ========================================================================
    // History API 트랩 (TWA 환경)
    // ========================================================================
    var HISTORY_TRAP_STATE = { seagnalTrap: true };

    // 지금 맨 위 함정이 '사용자가 누른 뒤에' 쌓인 것인가 — 아니면 다음 누름 때 그 위에 한 번 더 쌓는다(pushOnTap).
    var trapByGesture = false;

    /**
     * 함정 기록을 쌓는다. 예: pushHistoryTrap() → 이미 함정 위면 아무것도 안 함 · pushHistoryTrap(true) → 함정 위에 한 번 더
     * @param {boolean} [force] - 지금 상태가 함정이어도 쌓는다(누름 직후 전용)
     * [연계] ← initHistoryTrapBackButton(첫 화면 뒤 · popstate 뒤) / pushOnTap(force)
     */
    function pushHistoryTrap(force) {
        // 현재 상태가 이미 트랩이면 중복 push 방지
        if (!force && history.state && history.state.seagnalTrap) return;
        history.pushState(HISTORY_TRAP_STATE, '');
        blog(force ? 'trap-push-tap' : 'trap-push');
    }

    /**
     * 아이폰·아이패드인가. 예: isAppleTouch() → 아이폰 true · 안드로이드 크롬 false · 맥 사파리 false
     * @returns {boolean}
     * [연계] ← initHistoryTrapBackButton 의 popstate — 종료 안내를 띄울지 정한다
     */
    function isAppleTouch() {
        var u = navigator.userAgent || '';
        return /iPhone|iPad|iPod/i.test(u) || (/Macintosh/i.test(u) && Number(navigator.maxTouchPoints) > 1);
    }

    /**
     * 웹 환경(브라우저 / Capacitor 미사용) 용 뒤로가기 핸들러 초기화.
     * history.pushState 를 미리 1번 push 해서 사용자가 뒤로 누르면 popstate
     * 이벤트로 가로채는 방식. Capacitor 가 없을 때만 사용.
     */
    function initHistoryTrapBackButton() {
        historyTrapMode = true;
        blog('init', 'standalone=' + (window.navigator.standalone === true));
        // 히스토리 트랩 설치 — 첫 화면(#splash-screen)이 사라진 뒤에 쌓는다.
        // [왜] 아이폰 홈 화면 앱은 왼쪽 가장자리 밀기를 '기록 한 칸 뒤로'로 처리하면서, 돌아갈 기록이 화면에 있던 때의
        //  '화면 사진'을 먼저(길면 3초) 보여 준다. 첫 화면이 떠 있을 때 트랩을 쌓으면 그 사진이 첫 화면이 돼,
        //  밀 때마다 첫 화면이 보였다(사용자 2026-12-11 「휴대폰을 왼쪽에서 오른쪽으로 쓸면 동영상처럼 처음화면으로 갔다가 뒤로가진 모습이 나오는데」).
        // [연계] 첫 화면은 notice/board/promo.js hideSplash 가 DOM 에서 떼어 낸다(splash.remove()).
        //  점검 화면처럼 첫 화면을 떼지 않는 경우에는 트랩을 쌓지 않는다 — 그때 뒤로가기는 그냥 페이지를 나간다(닫을 팝업이 없는 화면).
        var splash = document.getElementById('splash-screen');
        if (!splash || !splash.parentNode || !window.MutationObserver) {
            pushHistoryTrap();
        } else {
            new MutationObserver(function (list, obs) {
                if (document.getElementById('splash-screen')) return;
                obs.disconnect();
                pushHistoryTrap();
            }).observe(splash.parentNode, { childList: true });
        }

        // 사용자가 화면을 누를 때, 맨 위 함정이 '누른 뒤에 쌓은 것'이 아니면 그 위에 한 번 더 쌓는다(누름마다가 아니라 필요할 때 한 번).
        // [왜] 사용자 2026-12-11 「스와이프했을 때 … 바텀시트가 다시 내려간다던가 … 그게 안되고 인덱스페이지로 가지네」.
        //  브라우저는 '사용자가 누르지 않았는데 코드가 쌓은 기록'을 뒤로가기에서 건너뛰는 경우가 있다(크롬의 알려진 동작 · 아이폰 사파리는 미확인).
        //  건너뛰면 함정이 없는 것과 같아 팝업을 못 닫고 쪽을 나간다. 첫 화면 뒤·뒤로가기 뒤에 쌓는 함정은 전부 '누름 없이' 쌓인 것이라,
        //  상태만 보고 「이미 있다」고 넘기면 아무 효과가 없었다(독립 검토 2026-12-12 — 그래서 force 로 한 번 더 쌓는다).
        //  기록이 끝없이 늘지 않는다: 뒤로 한 번에 하나가 빠지고, 다음 누름에 하나가 다시 쌓인다.
        function pushOnTap() {
            if (trapByGesture) return;
            var splashNow = document.getElementById('splash-screen');
            if (splashNow && splashNow.parentNode) return; // 첫 화면이 아직 떠 있으면 쌓지 않는다(위 이유)
            trapByGesture = true;
            pushHistoryTrap(true);
        }
        window.addEventListener('pointerup', pushOnTap, true);
        window.addEventListener('click', pushOnTap, true);

        window.addEventListener('popstate', function (e) {
            // 트랩 상태가 pop 되었으면 → 뒤로가기 발생
            // 즉시 트랩을 다시 설치하여 다음 뒤로가기도 잡을 수 있도록
            blog('popstate', 'stack=[' + PopupStack.list().join(',') + ']');
            trapByGesture = false;   // 여기서 다시 쌓는 함정은 '누름 없이' 쌓인다 — 다음 누름 때 보강한다
            pushHistoryTrap();

            // 아이폰·아이패드에서는 닫을 팝업이 없으면 아무것도 하지 않는다 — 「한번 더 누르면 종료됩니다」는 안드로이드 뒤로가기 단추용 안내다.
            // [왜] 사용자 2026-12-14 「한번더 누르면 뒤로가기가 나오는건 안드로이드에서만 나와야 하는데」. 아이폰에는 뒤로가기 단추가 없고,
            //  밀어서 뒤로는 팝업을 닫는 데만 쓴다. 홈 화면 앱은 뒤로 나갈 곳도 없다. (아이패드 사파리는 자기를 맥이라고 알린다 — 맥 글자 + 터치)
            if (PopupStack.isEmpty() && isAppleTouch()) { blog('no-popup-ios'); return; }

            handleBackPress(function () {
                blog('exit-back');
                // TWA에서는 App.exitApp()이 없으므로
                // 히스토리 트랩을 제거하고 실제 뒤로가기를 허용하여 앱 종료
                history.back();
            });
        });

        console.log('[BackButton] History API 트랩 뒤로가기 핸들러 등록 완료');
    }

    // ========================================================================
    // 아이폰 홈 화면 앱 — 팝업이 열려 있는 동안에만 '뒤로 갈 기록'을 둔다 (2026-12-14)
    // ========================================================================
    /**
     * 아이폰 홈 화면 앱(navigator.standalone)의 뒤로가기. 기록 깊이를 「열려 있는 팝업 수」에 맞춘다.
     * 예: 팝업 없음 → 기록 0칸(왼쪽 가장자리를 밀어도 아무 일 없음) · 팝업 1개 → 1칸(밀면 그 팝업이 닫힌다)
     *
     * [왜] 사용자 2026-12-14 「아이폰이서만 발생하는데 동영상에서 특보현황 켜면 엄청 버벅거리고 또 화면에 잔상남는 현상이 있는데」.
     *  영상(0.2초 간격 장면)에서 본 것: 밀 때 화면 전체가 옆으로 밀리며 아래에 「화면 사진」이 겹쳐 보인다(아래 탭·범례가 두 겹).
     *  그리고 닫을 팝업이 없는데도 지도를 왼쪽 가장자리에서 끌면 같은 일이 일어나고 종료 안내까지 떴다.
     *  까닭: 종전에는 '함정 기록'을 늘 한 칸 깔아 두었다 → 아이폰은 뒤로 갈 기록이 있으면 언제든 가장자리 밀기를 받는다.
     *  (WebKit: 밀 때 돌아갈 기록의 화면 사진을 깐다 — ViewGestureControllerIOS beginSwipeGesture. 뒤로 갈 기록이 없으면 밀기를 시작하지 않는다 —
     *   WebBackForwardList::goBackItemSkippingItemsWithoutUserGesture 가 nullptr. 원본으로 확인, 기기 재확인 전.)
     * [어떻게] ① 팝업이 열리는 순간 한 칸 쌓는다(그때 찍히는 사진 = 팝업 직전 화면 — addItem → recordAutomaticNavigationSnapshot).
     *  ② 밀어서 뒤로 오면(popstate) 맨 위 팝업을 닫는다. ③ 팝업이 ✕·바깥 누름으로 닫히면 그 칸을 스스로 물린다(history.go).
     *  닫자마자 다른 팝업이 열리는 경우(팝업 → 바텀시트)는 칸을 그대로 쓴다(닫힘 처리는 한 박자 뒤에 한다).
     * [연계] ← init(홈 화면 앱일 때만) · PopupStack.push/remove/detach/popLast 가 syncPopupHistory 를 부른다.
     *        사파리 탭·다른 브라우저는 종전 initHistoryTrapBackButton 그대로.
     * [한계] 물린 칸은 '앞으로 갈 기록'으로 남는다(지울 방법이 없다 — 다음 팝업이 열릴 때 없어진다). 그 사이 오른쪽 가장자리를 밀면
     *  그 칸으로 갔다가 스스로 되돌아온다(그 순간 화면이 한 번 밀렸다 돌아온다). 첫 화면 중에는 쌓지 않는다(2026-12-11 — 사진이 첫 화면이 된다).
     */
    function initPopupSyncedBack() {
        historyTrapMode = true;
        /** 기록의 상태 값에서 깊이를 읽는다. 예: depthOf({seagnalTrap:true,n:2}) → 2 · depthOf(null) → 0 */
        var depthOf = function (st) { return st && st.seagnalTrap && st.n > 0 ? st.n : 0; };
        var splashUp = function () { var sp = document.getElementById('splash-screen'); return !!(sp && sp.parentNode); };
        var have = depthOf(history.state);   // 지금 기록 깊이 — 새로 고침 뒤에는 0 이 아닐 수 있다
        var selfBack = false, selfBackTimer = null, downTimer = null;
        blog('init', 'standalone=true n=' + have);

        /** 열린 팝업 수만큼 칸을 쌓는다(대개 한 칸). [연계] ← syncPopupHistory(true) · 첫 화면이 사라질 때 · 스스로 물린 뒤 */
        var up = function () {
            if (selfBack || splashUp()) return;
            while (have < popupStack.length) {
                try { history.pushState({ seagnalTrap: true, n: have + 1 }, ''); } catch (e) { return; }   // 브라우저의 횟수 제한
                have++;
                blog('trap-push', 'n=' + have);
            }
        };
        /** 남는 칸을 물린다. [연계] ← syncPopupHistory(false) 가 한 박자 뒤에 · popstate 뒤 */
        var down = function () {
            downTimer = null;
            if (selfBack || have <= popupStack.length) return;
            selfBack = true;
            selfBackTimer = setTimeout(function () { selfBack = false; }, 1000);   // popstate 가 안 오는 경우에도 풀린다
            blog('self-back', 'by=' + (have - popupStack.length));
            history.go(popupStack.length - have);
        };
        var downSoon = function () { if (!downTimer) downTimer = setTimeout(down, 0); };
        syncPopupHistory = function (opened) { if (opened) up(); else downSoon(); };

        var splash = document.getElementById('splash-screen');
        if (splash && splash.parentNode && window.MutationObserver) {
            new MutationObserver(function (list, obs) {
                if (splashUp()) return;
                obs.disconnect();
                up();
            }).observe(splash.parentNode, { childList: true });
        }
        downSoon();   // 새로 고침으로 칸이 남아 있으면 물린다

        window.addEventListener('popstate', function (e) {
            var prev = have;
            have = depthOf(e.state);
            if (selfBack) {   // 우리가 물린 것 — 닫을 것 없음
                selfBack = false;
                clearTimeout(selfBackTimer);
                up();
                downSoon();
                return;
            }
            blog('popstate', 'n=' + prev + '>' + have + ' stack=[' + PopupStack.list().join(',') + ']');
            if (have < prev && !PopupStack.isEmpty()) {
                blog('close-popup', PopupStack.list().slice(-1)[0]);
                PopupStack.popLast();
            }
            up();        // 다른 코드가 replaceState 로 우리 표식을 지운 칸에 내려앉은 경우 — 열린 팝업 수만큼 다시 채운다
            downSoon();
        });

        console.log('[BackButton] 홈 화면 앱 뒤로가기 핸들러 등록 완료');
    }

    // ========================================================================
    // 초기화
    // ========================================================================
    function init() {
        // 모든 팝업 함수 래핑
        wrapSettingsModal();
        wrapKmaIframeModal();
        wrapSeagnalModal();
        wrapAlertHistoryPopup();
        wrapWindyPopup();
        wrapSeaZoneInfoPopup();
        wrapTideFavModal();
        wrapPromoDetailModal();
        wrapNoticePopup();
        wrapAlertDetailPopup();
        wrapReportModal();
        wrapSurveyPopup();
        wrapSeaForecastModal();
        wrapReportAnswerPopup();
        wrapAppUpdatePopup();
        wrapMaintenancePopup();
        wrapSeaZoneModal();
        wrapZoneWindyPopup();
        wrapImageModal();
        wrapBuoyInfoModal();


        // 뒤로가기 핸들러 초기화
        // Capacitor 네이티브 환경이면 Capacitor 방식, 아니면 History API 트랩 방식
        var isCapacitor = initCapacitorBackButton();
        if (!isCapacitor) {
            // 아이폰 홈 화면 앱은 팝업이 열려 있는 동안에만 기록을 둔다(2026-12-14). 그 밖의 웹은 종전 함정 방식.
            // (같은 날 낮 한때 「기록을 아예 만들지 않는다」로 바꿨다가 되돌렸다 — 사용자 「이제는 아예 전체 스와이프 뒤로가기가 안됨.
            //  문제있던 부분만 해결하면 되지 왜 전체를 막은거야 ? 그리고 그것으로 해결되지 않았음.」「스와이프 뒤로가기의 문제가 아닌것같은데 ?」
            //  버벅임·잔상은 기록 탓이 아니었다. 누른 자리의 핀 쪽을 고쳤다 — js/ocean-map/map/ocean_map.js oceanDropClickPin)
            if (window.navigator.standalone === true) initPopupSyncedBack();
            else initHistoryTrapBackButton();
        }

        console.log('[BackButton] 팝업 스택 관리자 초기화 완료');
    }

    // DOM 준비 후 초기화
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        init();
    } else {
        document.addEventListener('DOMContentLoaded', init);
    }
})();
