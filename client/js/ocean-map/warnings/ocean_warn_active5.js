/**
 * ============================================================================
 * 파일명: js/ocean_warn_active5.js  (5/5 — 클릭 정보박스 + 초기화)
 * 역할 : 부모 zone 클릭 시 어두운 남색 정보 박스 표출, 외부 클릭 자동 close,
 *        모듈 부트스트랩(이벤트 listener 등록 + 버튼 바인딩 polling).
 * [연계]
 *  - 사용하는 파일 : ocean_warn_active1~4.js(네임스페이스/_state/styler/버튼),
 *                    ocean_warn_zone.js(getMainLayer/getSubLayer/getSubFullName/getMainZoneName/refresh), data.js(seagnal:alerts-changed)
 *                    ocean_warn_gale.js(hitZone·setSelected·tryHandleClick — 육지 강풍·태풍 구역의 누름. 새 메뉴 화면은 바다와 같은 팝업 _showGaleBox)
 *                    forecast/alerts/prelim_lapsed.js(lapsedZone·lapsedKid·LAPSED_PRELIM_MSG — 회색 「시간 지남」 구역의 상자 _showLapsedBox)
 *  - 서버 API      : 없음
 *  - 마크업        : 정보 박스(동적 생성), index2.html 지도 컨테이너
 *  - 나를 쓰는 곳  : window.OceanWarnActive.tryHandleClick — ocean_map.js handleMapClick; 자체 부트스트랩(이벤트 listener 등록)
 * ============================================================================
 *
 * [클릭 흐름]
 *   ocean_map.js handleMapClick()
 *     → window.OceanWarnActive.tryHandleClick(map, evt)
 *         ├─ active 모드 아님   → false 반환 (바텀시트로 fallback)
 *         ├─ feature hit X     → false 반환 (바텀시트로 fallback)
 *         ├─ hit 한 zone 이 activeMap 에 없음 → false 반환 (해제된 zone)
 *         └─ activeMap 에 있음 → 박스 표출 + true 반환 (바텀시트 스킵)
 *
 * [박스 닫기]
 *   - X 버튼 click
 *   - document 외부 영역을 '눌렀다 뗐을 때'(pointerup, capture 단계 → 박스 외 어디든)
 *     · 누르는 순간(pointerdown)에 닫지 않는다 — 안드로이드 '가장자리 밀어 뒤로가기'가 먼저 손가락 닿음을 앱에 보냈다가
 *       취소(pointercancel)하므로, 누르는 순간 닫으면 뒤로가기보다 먼저 팝업이 닫혀 뒤로가기가 「한번 더 누르면 종료」로 넘어갔다(2026-12-14)
 *   - 지도 'movestart' 이벤트 (사용자가 지도 이동/줌 시작)
 * ============================================================================
 */

(function () {
    'use strict';

    var ns = window.OceanWarnActive;
    if (!ns) return;
    var state = ns._state;

    // ────────────────────────────────────────────────────────────────────
    // 시간 문자열 정규화
    // ────────────────────────────────────────────────────────────────────

    /**
     * KMA 가 주는 시각 문자열을 깔끔하게 표시. 우리 데이터는 이미 한국어 포맷
     * (예: "2026년 04월 29일 오후 06시") 이라 거의 그대로 둠. 단 긴 공백·중복 공백 정리.
     */
    function _fmtTime(raw) {
        if (!raw) return '';
        // [표시 포맷] 공통 포맷터 위임 — "M월 D일(라벨) H시 / Hs시~He시"
        if (typeof formatWarningTime === 'function') {
            var r = formatWarningTime(raw);
            if (r && r !== '정보 없음') return r;
        }
        return ('' + raw).replace(/\s+/g, ' ').trim();
    }

    // ────────────────────────────────────────────────────────────────────
    // 클릭 hit 검사
    // ────────────────────────────────────────────────────────────────────

    /**
     * 주어진 픽셀 위치에서 부모 특보구역명 결정.
     *
     * [정책]
     *   - 자식(sub) feature 가 hit 되면 그 자식의 fullName 으로 부모 zone 환원
     *   - 메인(main) feature 가 hit 되면 그 zone 이름 그대로
     *   - 자식이 부모보다 위에 그려지므로 자식이 우선 hit 됨 (자연스러움)
     *
     * @param {ol.Map} map
     * @param {Array<number>} pixel - [x, y]
     * @returns {string|null} - 부모 zoneName
     */
    function _findHitParentZone(map, pixel) {
        var mainLayer = window.OceanWarnZone && window.OceanWarnZone.getMainLayer();
        var subLayer  = window.OceanWarnZone && window.OceanWarnZone.getSubLayer();
        if (!mainLayer && !subLayer) return null;

        var found = null;
        map.forEachFeatureAtPixel(pixel, function (feature, layer) {
            if (found) return; // 첫 hit 사용
            if (layer === subLayer) {
                var fullName = window.OceanWarnZone.getSubFullName(feature);
                var parent = ns._resolveParentByFullName(fullName);
                if (parent) found = parent;
            } else if (layer === mainLayer) {
                var name = window.OceanWarnZone.getMainZoneName(feature);
                if (name) found = name;
            }
        }, {
            layerFilter: function (l) { return l === mainLayer || l === subLayer; },
            hitTolerance: 2
        });

        return found;
    }

    /**
     * [S9-E] 클릭 위치의 hit 정보 (kind 포함) 반환.
     *   _findHitParentZone 의 확장 버전 — 자식이 hit 되었는지 부모가 hit 되었는지
     *   구분해서 알려준다. 자식 active 여부에 따라 자식 박스 / 부모 박스 분기에 사용.
     *
     * @returns {{kind:'main'|'sub', fullName?:string, parent:string} | null}
     */
    function _findHit(map, pixel) {
        var mainLayer = window.OceanWarnZone && window.OceanWarnZone.getMainLayer();
        var subLayer  = window.OceanWarnZone && window.OceanWarnZone.getSubLayer();
        if (!mainLayer && !subLayer) return null;

        var hit = null;
        map.forEachFeatureAtPixel(pixel, function (feature, layer) {
            if (hit) return;
            if (layer === subLayer) {
                var fullName = window.OceanWarnZone.getSubFullName(feature);
                if (fullName) {
                    var parent = ns._resolveParentByFullName(fullName);
                    hit = { kind: 'sub', fullName: fullName, parent: parent || '' };
                }
            } else if (layer === mainLayer) {
                var name = window.OceanWarnZone.getMainZoneName(feature);
                if (name) hit = { kind: 'main', parent: name };
            }
        }, {
            layerFilter: function (l) { return l === mainLayer || l === subLayer; },
            hitTolerance: 2
        });

        return hit;
    }

    // ────────────────────────────────────────────────────────────────────
    // 박스 DOM 빌드
    // ────────────────────────────────────────────────────────────────────

    /**
     * 알림 종류·등급 라벨을 우리 표기 규칙으로 정규화.
     *
     * [입력 예시]    [출력]
     *   warnType="풍랑",     level="주의보", isUpcoming=false → "풍랑주의보 발효"
     *   warnType="풍랑",     level="경보",   isUpcoming=false → "풍랑경보 발효"
     *   warnType="풍랑",     level="주의보", isUpcoming=true  → "풍랑주의보 발표"
     *   warnType="풍랑예비", level="예비",   isUpcoming=true  → "풍랑주의보 발표"
     *   warnType="태풍",     level="경보",   isUpcoming=false → "태풍경보 발효"
     *
     * [정규화 규칙]
     *   - warnType 끝의 "예비" 제거 (KMA raw "풍랑예비" → "풍랑")
     *   - level === "예비" → "주의보" (예비 = 풍랑주의보가 곧 발효 예정 상태)
     *   - 상태 접미사: isUpcoming(=isPreliminary)=true → " 발표", false → " 발효"
     */
    /** 새 메뉴 화면인가(body.om-mode — 2026-11-23 부터 앱이 뜨면 늘 켜진다. 옛 화면은 시험에서만 뜬다). */
    function _isOm() { return document.body.classList.contains('om-mode'); }

    function _buildTypeText(a, isUpcoming) {
        var type = (a.warnType || '').replace(/예비$/, '');     // "풍랑예비" → "풍랑"
        var lvl  = (a.level === '예비') ? '주의보' : (a.level || '');
        var state = isUpcoming ? '발표' : '발효';
        return type + lvl + ' ' + state;
    }

    /**
     * 한 알림(alertItem) 을 박스 한 블록으로 렌더링.
     *
     * [표시 라인 — 데이터 있을 때만]
     *   - 종류·등급·상태 (예: "풍랑경보 발효" / "태풍주의보 발표")
     *   - 발표 (tmFc)
     *   - 발효 / 발효 예정 (tmEf, isUpcoming 분기)
     *   - 해제 / 해제 예정 (tmCc, 있으면 "해제 예정" 으로 표기)
     *   - 격상/격하 (command='변경' + prevLevel)
     *
     * @param {Object} a          - alertItem (appState.alerts[])
     * @param {boolean} isUpcoming - true 면 "발표/발효 예정" 라벨 사용
     */
    function _renderAlertBlock(a, isUpcoming) {
        var lines = [];
        // [새 메뉴 화면 — 2026-11-23 사용자 시안] 발효 중 = 「발표시각·발효시각·해제예정」, 다가오는 특보 = 「발표·발효·해제예정」
        var om = _isOm();
        var K = om ? (isUpcoming ? { fc: '발표', ef: '발효', cc: '해제예정' } : { fc: '발표시각', ef: '발효시각', cc: '해제예정' }) : null;

        // 종류·등급·상태 라벨 (예: "풍랑주의보 발표")
        // 새 메뉴 화면: 종류 글자색을 등급으로 — 경보 빨강 · 그 밖(주의보·예비) 노랑(시안 8차)
        lines.push('<div class="warn-active-line warn-active-type' + (om ? (String(a.level || '').indexOf('경보') >= 0 ? ' lv-warn' : ' lv-adv') : '') + '">• '
            + _esc(_buildTypeText(a, isUpcoming)) + '</div>');

        if (a.tmFc) {
            lines.push('<div class="warn-active-line"><span class="warn-active-key">' + (K ? K.fc : '발표') + '</span>'
                + '<span class="warn-active-val">' + _esc(_fmtTime(a.tmFc)) + '</span></div>');
        }
        if (a.tmEf) {
            // isUpcoming=true 면 "발효 예정", false 면 "발효"
            var efLabel = K ? K.ef : (isUpcoming ? '발효 예정' : '발효');
            lines.push('<div class="warn-active-line"><span class="warn-active-key">' + efLabel + '</span>'
                + '<span class="warn-active-val">' + _esc(_fmtTime(a.tmEf)) + '</span></div>');
        }
        // 해제 시각이 잡혀 있으면 "해제 예정" 으로 표기.
        // [근거] appState.alerts 에는 아직 활성 또는 다가오는 알림만 들어감
        //        (이미 해제된 알림은 제외) → tmCc 가 있다면 향후 해제 예정 시각.
        if (a.tmCc) {
            lines.push('<div class="warn-active-line"><span class="warn-active-key">' + (K ? K.cc : '해제 예정') + '</span>'
                + '<span class="warn-active-val">' + _esc(_fmtTime(a.tmCc)) + '</span></div>');
        }
        // 격상/격하 — data.js 에서 command='변경' + prevLevel 채워줌
        if (a.command === '변경' && a.prevLevel) {
            // 이전 등급 → 현재 등급 (예: "주의보 → 경보")
            var curLvl = (a.level === '예비') ? '주의보' : (a.level || '');
            var arrow = a.prevLevel + ' → ' + curLvl;
            lines.push('<div class="warn-active-line"><span class="warn-active-key">격상/격하</span>'
                + '<span class="warn-active-val">' + _esc(arrow) + '</span></div>');
        }
        return lines.join('');
    }

    /**
     * HTML 안전 escape — zone 이름·시각 문자열에 < > & 가 들어와도 안전하게 표시.
     */
    function _esc(s) {
        return ('' + (s || ''))
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /**
     * 특보 상자의 속 글(머리 = 이름·닫기 버튼, 몸 = 발효 중인 특보 → 다가오는 특보)을 만든다. 바다 구역과 육지 구역이 같은 글을 쓴다.
     * 예: _boxHtml('여수', { allCurrents:[{ warnType:'강풍', level:'경보', tmFc, tmEf, tmCc }], allUpcomings:[] }) → '<div class="warn-active-box-header">…'
     * @param {string} title 머리에 적을 구역 이름 @param {{allCurrents:Array, allUpcomings:Array}} info @returns {string}
     * [연계] ← _showBox(바다) · _showGaleBox(육지) / → _renderAlertBlock
     */
    function _boxHtml(title, info) {
        var html = ''
            + '<div class="warn-active-box-header">'
            +   '<span class="warn-active-box-title">' + _esc(title) + '</span>'
            +   '<button type="button" class="warn-active-box-close" aria-label="닫기">&times;</button>'
            + '</div>'
            + '<div class="warn-active-box-body">';

        var hasCurrent = info.allCurrents.length > 0;
        var hasUpcoming = info.allUpcomings.length > 0;
        // "다가오는 특보" 섹션 헤더는 '둘 다 있을 때' 만 표출 (요구사항).
        // 단독으로 다가오는 특보만 있는 경우엔 "현재 발효 중" 등 헤더 없이
        // 그 알림 블록만 표출 → 사용자에게 혼동을 주지 않음.
        var showSectionHeaders = hasCurrent && hasUpcoming;

        if (hasCurrent) {
            html += '<div class="warn-active-section">';
            // 둘 다 있을 때만 명시적 헤더. 단독이면 zone 명 아래 바로 알림 블록.
            // (현재 발효 중 헤더는 다가오는 특보 헤더와의 시각적 균형을 위해 단독엔 생략)
            for (var i = 0; i < info.allCurrents.length; i++) {
                html += '<div class="warn-active-item">' + _renderAlertBlock(info.allCurrents[i], false) + '</div>';
            }
            html += '</div>';
        }
        if (hasUpcoming) {
            // 단독이면 일반 섹션, 둘 다면 "다가오는 특보" 헤더 + 가로 구분선 표시
            var sectionClass = showSectionHeaders
                ? 'warn-active-section warn-active-section-upcoming'
                : 'warn-active-section';
            html += '<div class="' + sectionClass + '">';
            if (showSectionHeaders) {
                html += '  <div class="warn-active-section-title">다가오는 특보</div>';
            }
            for (var j = 0; j < info.allUpcomings.length; j++) {
                html += '<div class="warn-active-item">' + _renderAlertBlock(info.allUpcomings[j], true) + '</div>';
            }
            html += '</div>';
        }
        html += '</div>'; // box-body
        return html;
    }

    /**
     * 정보 박스를 만들어 화면에 띄움.
     *
     * [위치 선정]
     *   기본: 클릭한 픽셀의 약간 아래·우측에 박스 좌상단을 둠
     *   화면 우측/하단을 넘어가면 자동으로 반대쪽으로 뒤집기
     *
     * @param {string} parentZone
     * @param {Array<number>} pixel - [x, y]
     */
    ns._showBox = function (parentZone, pixel) {
        ns._hideBox(); // 기존 박스 있으면 먼저 닫기

        var info = state.activeMap[parentZone];
        if (!info) return;

        // 선택 강조 — 부모 zone 단위 강조. 자식 선택은 상호배타적으로 해제.
        // refresh 후 OL layer 가 즉시 재평가되어 색이 바뀜.
        state.selectedZone = parentZone;
        state.selectedSubName = null;
        if (window.OceanWarnZone && typeof window.OceanWarnZone.refresh === 'function') {
            window.OceanWarnZone.refresh();
        }

        var html = _boxHtml(window.ZoneSplit && window.ZoneSplit.displayText ? window.ZoneSplit.displayText(parentZone) : parentZone, info);   // 보이는 이름만 「전남광주…」(2026-11-28)

        // 박스 컨테이너
        var box = document.createElement('div');
        box.className = 'warn-active-box';
        box.innerHTML = html;
        document.body.appendChild(box);

        // 위치 조정 — 클릭 픽셀 아래·우측 (지도 컨테이너 기준 → 화면 절대 좌표 변환)
        var mapEl = document.getElementById('ocean-map');
        var rect = mapEl ? mapEl.getBoundingClientRect() : { left: 0, top: 0 };
        var px = (pixel && pixel[0] != null) ? pixel[0] : 0;
        var py = (pixel && pixel[1] != null) ? pixel[1] : 0;
        var pageX = rect.left + px;
        var pageY = rect.top + py;

        // 박스 크기 측정
        var bw = box.offsetWidth;
        var bh = box.offsetHeight;
        var vw = window.innerWidth;
        var vh = window.innerHeight;

        // 기본: 클릭 위치 우측 12px, 아래 12px
        var left = pageX + 12;
        var top  = pageY + 12;
        if (left + bw + 12 > vw) left = pageX - bw - 12; // 우측 침범 시 좌측으로
        if (top + bh + 12 > vh)  top  = pageY - bh - 12; // 하단 침범 시 위로
        if (left < 8) left = 8;
        if (top < 8)  top  = 8;

        box.style.left = left + 'px';
        box.style.top  = top + 'px';

        // 닫기 버튼
        var closeBtn = box.querySelector('.warn-active-box-close');
        if (closeBtn) closeBtn.addEventListener('click', ns._hideBox);

        state.box = box;
        _bindOutsideClose();
        if (_isOm()) _omDecorate(box, parentZone, info);
    };

    /**
     * [새 메뉴 화면 — 2026-11-23 사용자 시안 8차 「이대로 좋아. 실제 앱에 반영해줘」] 특보 상자를 화면 가운데 팝업으로 바꾼다.
     *   · 머리: 구역 이름 + 특보 뱃지(격상 ▲ 빨강 · 격하 ▼ 초록 — 지도 이름표·첫 화면 카드와 같은 규칙)
     *   · 몸: 발효 중 → 다가오는 특보(그대로) → 「경보·태풍 변경 가능성」 상자(첫 화면 카드와 같은 것 — 경보가 이미 발표됐으면 없다)
     *   · 맨 아래 [해당 해점 기상정보 보기] — 누르면 팝업이 닫히고 그 지점의 바텀시트가 올라온다
     * 사용자: 「기존처럼 팝업이 동일하게 표출 … 해당 팝업 하단에 [해당 해점 기상정보 보기] 버튼을 두어서 그것을 누르면 바텀시트가 올라오도록」
     *         「카드에 표시되는 격상 격하 가능성과 그 문구가 표출되도록」「경보 발표가나면 경보가능성은 빼야지?」(카드 규칙이 이미 그렇다)
     * @param {HTMLElement} box 방금 만든 상자 @param {string} zoneName 구역 이름(부모 또는 자식 전체 이름)
     * @param {object|null} info 부모 구역의 state.activeMap 항목(자식 상자면 null — 뱃지·가능성은 부모 단위 자료라 달지 않는다)
     * @param {string} [landTrend] 육지 구역이면 그 구역의 세모('up'|'down'|'' — OceanWarnGale.trendOf). 바다 규칙(_zoneTrendOf)은 강풍을 견주지 않아 따로 받는다
     * [연계] ← _showBox·_showChildBox·_showGaleBox / → _zoneTrendOf·_zoneCardState(3.js) · window.zoneEscalations·renderZoneEscalation(escalation.js) ·
     *        window.showOceanBottomSheet·hasOceanGridData(bottom-sheet) · PopupStack(뒤로가기로 닫힘) · 모양 index2.html .warn-om-pop
     */
    function _omDecorate(box, zoneName, info, landTrend) {
        box.classList.add('warn-om-pop');
        box.style.left = ''; box.style.top = '';
        var mapEl = document.getElementById('ocean-map');
        var r = mapEl ? mapEl.getBoundingClientRect() : { top: 0, height: window.innerHeight };
        box.style.top = Math.round(r.top + r.height / 2) + 'px';          // 지도 가운데(누른 지점이 와 있는 자리)
        var body = box.querySelector('.warn-active-box-body');
        if (info) {
            var st = ns._zoneCardState(info), main = st.current || st.upcoming[0];
            if (main) {
                var trend = typeof landTrend === 'string' ? landTrend : ns._zoneTrendOf(zoneName, info), warn = String(main.level || '').indexOf('경보') >= 0;
                var badge = document.createElement('span');
                badge.className = 'warn-om-badge' + (warn ? ' warn' : '');
                badge.textContent = String(main.warnType || '').replace(/예비$/, '') + ' ' + (main.level === '예비' ? '주의보' : (main.level || ''));
                if (trend) {
                    var t = document.createElement('span');
                    t.className = 'badge-trend ' + (trend === 'down' ? 'badge-trend-down' : 'badge-trend-up');
                    t.textContent = trend === 'down' ? '▼' : '▲';
                    t.setAttribute('aria-label', trend === 'down' ? '낮은 단계로 내려갈 예정' : '높은 단계로 올라갈 수 있음');
                    badge.appendChild(document.createTextNode(' ')); badge.appendChild(t);
                }
                var title = box.querySelector('.warn-active-box-title');
                if (title) title.parentNode.insertBefore(badge, title.nextSibling);
            }
            var escs = (typeof window.zoneEscalations === 'function' && typeof window.renderZoneEscalation === 'function') ? window.zoneEscalations(zoneName, st) : [];
            if (body) escs.forEach(function (it) { body.appendChild(window.renderZoneEscalation(it)); });
        }
        var at = state.omClick;
        var hasData = at && typeof window.showOceanBottomSheet === 'function' &&
            (typeof window.hasOceanGridData !== 'function' || window.hasOceanGridData(at.lat, at.lon));
        if (body && hasData) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'warn-om-sheet-btn';
            btn.textContent = '해당 해점 기상정보 보기';
            btn.addEventListener('click', function () {
                ns._hideBox();
                _omPanForSheet(at);
                window.showOceanBottomSheet(at.lat, at.lon);
            });
            body.appendChild(btn);
        }
        if (window.PopupStack && typeof window.PopupStack.push === 'function') window.PopupStack.push('warn-om-pop', function () { ns._hideBox(); });
    }

    /** 시각(ms) → '2026-10-18 07:00'(한국 시각 — _fmtTime 이 읽는 꼴). 0·없음이면 ''(그 줄을 안 그린다). [연계] ← _galeInfo */
    function _kstText(ms) { return ms ? new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : ''; }

    /**
     * 육지 구역 하나(/api/gale-status 의 한 칸)를 바다 구역 팝업이 쓰는 꼴로 바꾼다.
     * 예: { kind:'강풍', level:'주의보', upcoming:false, tmFc:'2026-10-18 06:00:00.0', efMs:07시, clr:'18일 밤(21시~24시)' }
     *       → { allCurrents:[{ warnType:'강풍', level:'주의보', tmFc, tmEf:'2026-10-18 07:00', tmCc:'18일 밤(21시~24시)' }], allUpcomings:[] }
     *     발효 전(upcoming)이면 allUpcomings 에 · 기다리는 다음 특보(next — 등급 변경·강풍↔태풍 변경·해제 뒤 재발표)는 allUpcomings 에 「다가오는 특보」로
     *   해제예정 = 해제 통보문이 나왔으면 그 시각(relMs), 아니면 해제 예고 글(clr). 다음 특보로 바뀔 구역은 옛 해제 예고를 적지 않는다(안내 글 describe 와 같은 규칙).
     *   모르는 값(보관 기간보다 먼저 시작한 특보의 발표·발효 시각, 태풍의 해제 예고)은 빈칸 → 그 줄이 안 그려진다(바다 팝업과 같다).
     * @param {object} z @returns {{allCurrents: Array, allUpcomings: Array}}
     * [연계] ← _showGaleBox / → _boxHtml·_omDecorate 가 읽는다 · 자료 services/gale_status.js snapshot
     */
    function _galeInfo(z) {
        var info = { allCurrents: [], allUpcomings: [] };
        var main = { warnType: z.kind || '강풍', level: z.level, tmFc: z.tmFc || '', tmEf: _kstText(z.efMs), tmCc: z.relMs ? _kstText(z.relMs) : (z.next ? '' : (z.clr || '')) };
        (z.upcoming ? info.allUpcomings : info.allCurrents).push(main);
        if (z.next) info.allUpcomings.push({ warnType: z.next.kind || '강풍', level: z.next.level, tmFc: z.next.tmFc || '', tmEf: _kstText(z.next.efMs), tmCc: z.next.clr || '' });
        return info;
    }

    /**
     * 육지 구역(강풍·태풍)의 팝업 — 바다 구역 팝업과 같은 상자를 화면 가운데에 띄우고, 그 구역에 노란 테두리를 두른다. 새 메뉴 화면 전용.
     * 예: 태안(강풍주의보 발효 중)을 누름 → 「태안 [강풍 주의보] / • 강풍주의보 발효 / 발표시각 … / 발효시각 … / 해제예정 …」
     * 사용자 2026-12-26: 「육상 강풍 또는 육상 태풍 구역을 눌렀을 때에도 바다를 눌렀을 때와 마찬가지로 화면에 팝업으로 동일한 방식으로 표출되어야 함.」
     * @param {object} z /api/gale-status 의 그 구역
     * [연계] ← _omHandleClick / → _galeInfo·_boxHtml·_omDecorate(뱃지(▲▼ = OceanWarnGale.trendOf)·[해당 해점 기상정보 보기]·뒤로가기) · OceanWarnGale.setSelected · 닫기 _hideBox
     */
    ns._showGaleBox = function (z) {
        ns._hideBox();
        var info = _galeInfo(z), name = String(z.name || '').replace(/\./g, '·');   // 「흑산도.홍도」 → 「흑산도·홍도」(지도 이름표와 같게)
        var box = document.createElement('div');
        box.className = 'warn-active-box';
        box.innerHTML = _boxHtml(name, info);
        document.body.appendChild(box);
        var closeBtn = box.querySelector('.warn-active-box-close');
        if (closeBtn) closeBtn.addEventListener('click', ns._hideBox);
        state.box = box;
        state.galeBox = true;
        if (window.OceanWarnGale && typeof window.OceanWarnGale.setSelected === 'function') window.OceanWarnGale.setSelected(z.id);
        _bindOutsideClose();
        var G = window.OceanWarnGale;
        _omDecorate(box, name, info, G && typeof G.trendOf === 'function' ? G.trendOf(z) : '');   // 뱃지의 ▲▼ — 지도 이름 옆 세모와 같은 규칙
    };

    /** 바텀시트가 올라올 때 누른 지점이 시트에 가리지 않게, 그 지점을 지도 위쪽(위에서 약 1/6) 자리로 올린다 — 시트가 화면의 4/5 쯤을 덮는다(화면에서 잰 값). [연계] ← _omDecorate 버튼 · tryHandleClick(특보 없는 해역) */
    function _omPanForSheet(at) {
        try {
            var map = typeof window.getOceanMap === 'function' ? window.getOceanMap() : null;
            if (!map || !at || !at.coord) return;
            var view = map.getView(), size = map.getSize() || [0, 0];
            view.animate({ center: [at.coord[0], at.coord[1] - view.getResolution() * size[1] * 0.33], duration: 350 });
        } catch (e) { console.warn('[특보 현황] 지도를 옮기지 못함 — 시트는 그대로 연다:', e && e.message); }
    }

    /**
     * 박스 닫기 — DOM 제거 + outside listener 해제.
     */
    ns._hideBox = function () {
        if (state.box && state.box.parentNode) {
            state.box.parentNode.removeChild(state.box);
        }
        state.box = null;
        _unbindOutsideClose();
        if (window.PopupStack && typeof window.PopupStack.remove === 'function') window.PopupStack.remove('warn-om-pop');
        // 육지 구역 팝업이었으면 그 구역의 노란 테두리도 푼다(ocean_warn_gale.js)
        if (state.galeBox) { state.galeBox = false; if (window.OceanWarnGale && typeof window.OceanWarnGale.setSelected === 'function') window.OceanWarnGale.setSelected(null); }

        // 선택 강조 해제 (부모 + 자식 둘 다) — _styler 가 다음 렌더부터 일반 색상으로 복귀.
        // active 모드일 때만 layer 재평가 (OFF 상태면 styler 가 이미 null).
        if (state.selectedZone || state.selectedSubName) {
            state.selectedZone = null;
            state.selectedSubName = null;
            if (state.active && window.OceanWarnZone
                && typeof window.OceanWarnZone.refresh === 'function') {
                window.OceanWarnZone.refresh();
            }
        }
    };

    /**
     * document 의 capture-phase pointerup 으로 박스 외부 클릭 감지.
     * 박스 내부 클릭은 contains 검사로 무시.
     *
     * [왜 pointerdown 이 아니라 pointerup 인가 — 2026-12-14 사용자 보고]
     *   사용자: 「휴대폰 뒤로가기를 하면 배경에 한번더 누르면 꺼집니다가 나와서 그 상태에서 빠르게 다른 해역 특보정보를 보고
     *            뒤로가기를 하면 앱 자체가 꺼지는문제 발생」
     *   안드로이드 제스처 탐색에서 화면 가장자리를 밀어 뒤로가기를 하면, 시스템이 그것을 뒤로가기로 알아보기 전에
     *   손가락 닿음(pointerdown)이 앱에 먼저 오고 곧 취소(pointercancel)된다. 누르는 순간 닫으면
     *   ① 팝업이 그 닿음으로 먼저 닫혀 뒤로가기 쪽 목록(PopupStack)이 비고 ② 이어 온 뒤로가기가 「한번 더 누르면 종료」를 띄우며
     *   ③ 2.5초 안에 다른 팝업에서 같은 일을 하면 앱이 꺼졌다. 손을 뗀 때(pointerup)만 닫으면 취소된 닿음은 팝업을 닫지 않는다.
     *   (외부를 탭하면 pointerup → click → 지도 singleclick(약 250ms 뒤) 순이라 아래 400ms 규칙은 그대로 맞는다.)
     *
     * [중요 — "닫기만, 연쇄 동작 X" 정책]
     *   외부 클릭으로 박스를 닫을 때 state.boxJustClosedAt 에 현재 시각을
     *   기록한다. 같은 click 으로 잠시 후 발생할 map singleclick → handleMapClick
     *   → tryHandleClick 이 그 timestamp 를 보고 일정 시간(현재 400ms) 안의
     *   호출은 "방금 박스 닫는 의도였음" 으로 간주, 새 박스/바텀시트 호출 없이
     *   true 만 반환한다. → 결과: 외부 클릭 1번 = 박스 닫힘만, 다음 클릭부터
     *   새 박스/동작 가능 (요구사항).
     */
    function _bindOutsideClose() {
        if (state.boxOutsideHandler) return; // 중복 방지
        state.boxOutsideHandler = function (e) {
            if (!state.box) return;
            if (state.box.contains(e.target)) return; // 박스 안 클릭은 유지
            ns._hideBox();
            state.boxJustClosedAt = Date.now();
        };
        document.addEventListener('pointerup', state.boxOutsideHandler, true);
    }
    /**
     * _bindOutsideClose 의 역동작 — document 의 pointerup 리스너 해제.
     *
     * [호출 시점]
     *   - _hideBox 시 (박스가 사라졌으므로 외부 클릭 listener 도 더 이상 불필요)
     *   - listener leak 방지: 박스가 떠 있는 동안만 등록 → 사라지면 해제
     *
     * [안전성]
     *   state.boxOutsideHandler 가 null 이면 (이미 해제됐거나 등록한 적 없으면)
     *   바로 return — 중복 해제 무해.
     */
    function _unbindOutsideClose() {
        if (!state.boxOutsideHandler) return;
        document.removeEventListener('pointerup', state.boxOutsideHandler, true);
        state.boxOutsideHandler = null;
    }

    // ────────────────────────────────────────────────────────────────────
    // 외부 공개 API — 지도 클릭 가드 (ocean_map.js handleMapClick 호출)
    // ────────────────────────────────────────────────────────────────────

    /**
     * 활성 모드에서 호출되는 지도 클릭 가드.
     *
     * [반환값 정책]
     *   - state.active === false → false 반환 (바텀시트 흐름 그대로 진행)
     *   - state.active === true  → 항상 true 반환 (바텀시트 차단)
     *     · 요구사항: 활성 모드일 때는 비활성 zone 클릭에서도 바텀시트(드롭박스)가
     *       뜨지 않아야 함. 바텀시트는 OFF 상태 전용.
     *     · CCTV/부이/마커 등은 handleMapClick 에서 우리 가드 이전에 처리되므로
     *       그쪽 동작은 영향 없음 (정상 작동).
     *
     * [박스 외부 클릭 가드 (boxJustClosedAt)]
     *   외부 클릭으로 박스가 막 닫혔다면 같은 click 으로 발생한 이번 호출은
     *   "닫기 의도" 로 간주, 새 박스 표출 없이 즉시 true 반환.
     *   → 외부 클릭 1번 = 박스 닫힘 한 번만, 다음 클릭부터 새 박스 표출 가능.
     *
     * @param {ol.Map} map
     * @param {ol.MapBrowserEvent} evt
     * @returns {boolean} true → 이 모듈이 처리함 (바텀시트 스킵).
     *                   false → 처리 안 함 (바텀시트 흐름 계속, OFF 상태에서만).
     */
    ns.tryHandleClick = function (map, evt) {
        // active 모드 아닐 때는 절대 처리 안 함 → 기존 바텀시트 흐름 유지
        if (!state.active) return false;
        if (!evt || !evt.pixel) return false;
        // 육지 구역(강풍·태풍)을 눌렀으면 바다 구역 상자·바텀시트보다 먼저 본다(ocean_warn_gale.js).
        //   옛 화면: 아래쪽 안내 글만. 새 메뉴 화면: _omHandleClick 이 바다 구역과 같은 가운데 팝업을 띄운다(사용자 2026-12-26 「바다를 눌렀을 때와 마찬가지로 … 팝업으로 동일한 방식으로」).
        if (!_isOm() && window.OceanWarnGale && window.OceanWarnGale.tryHandleClick(map, evt)) return true;
        // [새 모드(body.om-mode) — 2026-11-22 사용자 「폴리곤을 누르면 … 팝업이 있었는데 그것은 삭제하도록하고,
        //   폴리곤을 눌러도 해당 해점에 해당하는 바텀시트가 올라오도록」] 특보 박스를 띄우지 않고 바텀시트 흐름으로 넘긴다.
        //   → [2026-11-23 다시 바꿈 — 사용자 「원래는 … 발표, 발효, 해제 예정 팝업이 나왔었잖아? 기존처럼 팝업이 동일하게 표출」]
        //     특보가 있는 해역: 누른 지점이 화면 가운데로 움직인 뒤 팝업(맨 아래 [해당 해점 기상정보 보기] → 바텀시트).
        //     특보가 없는 해역·빈 바다: 바로 바텀시트(「지금처럼 바로 바텀시트가 뜨게」 — 사용자 「위 모든게 맞음」).
        if (_isOm()) return _omHandleClick(map, evt);

        // [닫기 의도 가드] 외부 클릭으로 박스가 막 닫힌 click 이면 후속 동작 차단
        // 윈도우 400ms — pointerdown → singleclick 통상 100ms 이내라 충분히 여유
        if (state.boxJustClosedAt && (Date.now() - state.boxJustClosedAt) < 400) {
            state.boxJustClosedAt = 0;
            return true;  // 새 박스/바텀시트 모두 차단
        }

        // [S9-E] hit 정보를 kind 까지 확보. 자식 폴리곤이 active 한 경우 자식 박스,
        //   그 외엔 기존대로 부모 박스로 환원.
        var hit = _findHit(map, evt.pixel);

        if (hit && hit.kind === 'sub') {
            // 자식 hit — coastalAlerts 에서 active 한 dmdw 데이터가 있는지 확인
            var coastalMap = (window.appState && window.appState.coastalAlerts) || {};
            var childArr = coastalMap[hit.fullName] || [];
            var hasActiveChild = childArr.some(function (a) {
                // 색칠 가능한 종류이며 (paletteKey 있음) 발효 또는 다가오는 상태 둘 다
                return a && ns._resolvePaletteKey(a.warnType);
            });
            if (hasActiveChild) {
                ns._showChildBox(hit.fullName, hit.parent, evt.pixel);
                return true;
            }
            var lk0 = _lapsedOf(hit);
            if (lk0) { ns._showLapsedBox(hit.fullName, lk0, true, evt.pixel); return true; }
            // 자식이 active 아닌 경우 — 기존대로 부모로 환원해서 부모 박스 표출
            var info = hit.parent ? state.activeMap[hit.parent] : null;
            if (info) ns._showBox(hit.parent, evt.pixel);
            return true;
        }

        if (hit && hit.kind === 'main') {
            var parentInfo = state.activeMap[hit.parent], lp0 = _lapsedOf(hit);
            if (parentInfo) ns._showBox(hit.parent, evt.pixel);
            else if (lp0) ns._showLapsedBox(hit.parent, lp0, false, evt.pixel);
            return true;
        }

        // 활성 모드에서는 비활성 zone 클릭/빈 해역 클릭도 바텀시트 표출 차단
        return true;
    };

    /**
     * 새 메뉴 화면의 지도 누름 — tryHandleClick 의 새 화면 갈래.
     * 예: 풍랑주의보가 걸린 「남해동부안쪽먼바다」를 누름 → 그 지점이 화면 가운데로(0.5초) → 팝업 → true(바텀시트는 안 뜬다)
     *     강풍주의보가 걸린 육지 구역 「태안」을 누름 → 같은 움직임 뒤 같은 모양의 팝업(_showGaleBox) → true
     *     특보 없는 바다를 누름 → false(ocean_map.js 가 바텀시트를 연다. 그 지점은 시트에 가리지 않게 위로 올린다)
     * @param {ol.Map} map @param {ol.MapBrowserEvent} evt @returns {boolean} true=여기서 처리함(바텀시트 건너뜀)
     * [연계] ← tryHandleClick / → _showBox·_showChildBox·_showGaleBox(끝에서 _omDecorate 가 가운데 팝업으로 꾸민다) · OceanWarnGale.hitZone
     */
    function _omHandleClick(map, evt) {
        // 팝업 바깥을 눌러 방금 닫은 누름이면 아무것도 열지 않는다(닫기만) — 옛 상자와 같은 규칙
        if (state.boxJustClosedAt && (Date.now() - state.boxJustClosedAt) < 400) { state.boxJustClosedAt = 0; return true; }
        if (!evt.coordinate) return false;                                 // 좌표 없는 누름(시험 등) — 바텀시트 흐름에 맡긴다
        if (state.omMoving) return true;                                   // 가운데로 움직이는 중 — 겹쳐 누름은 무시
        var sheet = document.getElementById('ocean-bottom-sheet');
        if (sheet && sheet.style.display !== 'none' && sheet.classList.contains('open')) return false;   // 시트가 열려 있으면 종전 규칙(ocean_map.js 가 무시)

        // 특보가 걸린 육지 구역(강풍·태풍)이 먼저다 — 육지 층이 바다 구역 색칠 위에 그려져 있다
        var gz = (window.OceanWarnGale && typeof window.OceanWarnGale.hitZone === 'function') ? window.OceanWarnGale.hitZone(map, evt) : null;
        var hit = gz ? null : _findHit(map, evt.pixel), show = null;
        if (gz) {
            show = function () { ns._showGaleBox(gz); };
        } else if (hit && hit.kind === 'sub') {
            var arr = ((window.appState && window.appState.coastalAlerts) || {})[hit.fullName] || [];
            if (arr.some(function (a) { return a && ns._resolvePaletteKey(a.warnType); })) show = function () { ns._showChildBox(hit.fullName, hit.parent, evt.pixel); };
            else if (_lapsedOf(hit)) show = function () { ns._showLapsedBox(hit.fullName, _lapsedOf(hit), true, evt.pixel); };   // 예고시간이 지난 연안바다·평수구역(회색)
            else if (hit.parent && state.activeMap[hit.parent]) show = function () { ns._showBox(hit.parent, evt.pixel); };
        } else if (hit && hit.kind === 'main' && state.activeMap[hit.parent]) {
            show = function () { ns._showBox(hit.parent, evt.pixel); };
        } else if (hit && hit.kind === 'main' && _lapsedOf(hit)) {
            show = function () { ns._showLapsedBox(hit.parent, _lapsedOf(hit), false, evt.pixel); };                            // 예고시간이 지난 큰 해역(회색)
        }
        var ll = (typeof ol !== 'undefined' && ol.proj) ? ol.proj.toLonLat(evt.coordinate) : [0, 0];
        var at = { lon: ll[0], lat: ll[1], coord: evt.coordinate };
        if (!show) {
            // 특보 없는 해역 — 바텀시트로 넘긴다. 자료가 있는 바다일 때만 지점을 위로 올린다(육지를 눌렀을 때 지도만 움직이면 안 된다)
            if (typeof window.hasOceanGridData !== 'function' || window.hasOceanGridData(at.lat, at.lon)) _omPanForSheet(at);
            return false;
        }
        ns._hideBox();
        state.omClick = at;
        state.omMoving = true;
        var done = false, open = function () { if (done) return; done = true; state.omMoving = false; if (state.active && _isOm()) show(); };
        try { map.getView().animate({ center: evt.coordinate, duration: 500 }, open); } catch (e) { console.warn('[특보 현황] 지도를 옮기지 못함 — 팝업은 그대로 띄운다:', e && e.message); }
        setTimeout(open, 700);                                             // 움직임 끝 알림이 안 오는 경우(지도가 다른 일로 멈춤)에도 팝업은 뜬다
        return true;
    }

    /**
     * [S9-E] 자식 해역(연안바다·평수구역) 전용 박스 표출.
     *
     * @param {string} fullName    - 자식 fullName (예: "제주도서부앞바다중북서연안바다")
     * @param {string} parentZone  - 부모 zone (강조 표시용)
     * @param {Array<number>} pixel - [x, y]
     *
     * [표시 정책 — 사용자 요구]
     *   • 발표시각 (tmFc) + 발효시각 (tmEf) 표시
     *   • 해제 예정 시각은 dmdw 가 제공 안 함. 단:
     *       presentInLastFc === false 인 경우 (마지막 FC 사이클에서 사라짐)
     *       → "해제 예정" 텍스트 한 줄만 표시 (시각 없음, 라벨 없음)
     *       presentInLastFc === true / undefined → 해제 예정 행 자체 없음
     *   • 대표 alert 1건만 표시 (자식 색칠과 동일 우선순위 룰):
     *       발효 중 우선 → 같은 종류 내 경보 > 주의보 > 예비
     */
    ns._showChildBox = function (fullName, parentZone, pixel) {
        ns._hideBox();

        var coastalMap = (window.appState && window.appState.coastalAlerts) || {};
        var arr = coastalMap[fullName] || [];
        if (!arr.length) return;

        // 대표 alert 선택 — _buildChildInfoForStyle 과 동일한 우선순위.
        var currents = arr.filter(function (a) { return a && !a.isPreliminary; });
        var pick;
        if (currents.length) {
            currents.sort(function (x, y) {
                return (x.level === '경보' ? 0 : 1) - (y.level === '경보' ? 0 : 1);
            });
            pick = currents[0];
        } else {
            pick = arr[0];
        }
        if (!pick) return;

        var isUpcoming = !!pick.isPreliminary;

        // 선택 강조 — 자식 단위로 강조. 부모 선택은 상호배타적으로 해제.
        // _styler (3.js) 가 selectedSubName 과 일치하는 자식 feature 의 stroke 를
        // 노란색 강조로 렌더 → 사용자가 클릭한 자식만 정확히 부각.
        state.selectedSubName = fullName;
        state.selectedZone = null;
        if (window.OceanWarnZone && typeof window.OceanWarnZone.refresh === 'function') {
            window.OceanWarnZone.refresh();
        }

        // 박스 콘텐츠 구성
        var html = ''
            + '<div class="warn-active-box-header">'
            +   '<span class="warn-active-box-title">' + _esc(window.ZoneSplit && window.ZoneSplit.displayText ? window.ZoneSplit.displayText(fullName) : fullName) + '</span>'   // 자식 이름(…중평수구역)에 든 부모 이름도 「전남광주…」로
            +   '<button type="button" class="warn-active-box-close" aria-label="닫기">&times;</button>'
            + '</div>'
            + '<div class="warn-active-box-body">'
            +   '<div class="warn-active-section">'
            +     '<div class="warn-active-item">';

        // 종류·등급·상태 (예: "풍랑주의보 발효")
        html += '<div class="warn-active-line warn-active-type">• '
              + _esc(_buildTypeText(pick, isUpcoming)) + '</div>';

        // 발표시각
        if (pick.tmFc) {
            html += '<div class="warn-active-line"><span class="warn-active-key">발표</span>'
                  + '<span class="warn-active-val">' + _esc(_fmtTime(pick.tmFc)) + '</span></div>';
        }
        // 발효시각 (or 발효 예정)
        if (pick.tmEf) {
            var efLabel = isUpcoming ? '발효 예정' : '발효';
            html += '<div class="warn-active-line"><span class="warn-active-key">' + efLabel + '</span>'
                  + '<span class="warn-active-val">' + _esc(_fmtTime(pick.tmEf)) + '</span></div>';
        }

        // 해제 예정 — 자식 자신의 해제예고시각(tmCc) 표시 (부모 박스 _renderAlertBlock 과 동일).
        //   [변경] mmis warn-sasc/* 는 자식별 clr_ntc_tm(=tmCc)을 개별 제공하므로
        //   옛 dmdw 가정(자식 해제시각 미제공, presentInLastFc 텍스트만)을 폐기하고
        //   부모와 동일하게 자식 자신의 시각을 표출. 발효중·발표대기 모두 해당.
        if (pick.tmCc) {
            html += '<div class="warn-active-line"><span class="warn-active-key">해제 예정</span>'
                  + '<span class="warn-active-val">' + _esc(_fmtTime(pick.tmCc)) + '</span></div>';
        } else if (!isUpcoming && pick.presentInLastFc === false) {
            // 시각이 없고 마지막 FC 에서 사라진 경우만 — 시각 없이 "해제 예정" 텍스트 (폴백)
            html += '<div class="warn-active-line warn-active-release-pending">'
                  + '<span class="warn-active-val">해제 예정</span></div>';
        }

        html += '</div></div></div>';

        // 박스 DOM 생성 + 위치 조정 (_showBox 와 동일 로직 — 단순성 위해 인라인 복제)
        var box = document.createElement('div');
        box.className = 'warn-active-box';
        box.innerHTML = html;
        document.body.appendChild(box);

        var mapEl = document.getElementById('ocean-map');
        var rect = mapEl ? mapEl.getBoundingClientRect() : { left: 0, top: 0 };
        var px = (pixel && pixel[0] != null) ? pixel[0] : 0;
        var py = (pixel && pixel[1] != null) ? pixel[1] : 0;
        var pageX = rect.left + px;
        var pageY = rect.top + py;
        var bw = box.offsetWidth;
        var bh = box.offsetHeight;
        var vw = window.innerWidth;
        var vh = window.innerHeight;
        var left = pageX + 12;
        var top  = pageY + 12;
        if (left + bw + 12 > vw) left = pageX - bw - 12;
        if (top + bh + 12 > vh)  top  = pageY - bh - 12;
        if (left < 8) left = 8;
        if (top < 8)  top  = 8;
        box.style.left = left + 'px';
        box.style.top  = top + 'px';

        var closeBtn = box.querySelector('.warn-active-box-close');
        if (closeBtn) closeBtn.addEventListener('click', ns._hideBox);

        state.box = box;
        _bindOutsideClose();
        if (_isOm()) _omDecorate(box, fullName, null);
    };

    /**
     * 누른 구역이 회색 「시간 지남」이면 그 자료를, 아니면 null. 특보가 있는 구역은 회색이 아니다(3.js 의 칠하는 조건과 같다).
     * 예: _lapsedOf({ kind:'sub', fullName:'경북남부앞바다중평수구역', parent:'경북남부앞바다' }) → { zone, type:'풍랑', tmFc, tmEf, expMs }
     * @param {{kind:string, fullName?:string, parent:string}} hit _findHit 결과 @returns {object|null}
     * [연계] ← tryHandleClick · _omHandleClick / → forecast/alerts/prelim_lapsed.js lapsedKid · lapsedZone
     */
    function _lapsedOf(hit) {
        if (!hit) return null;
        if (hit.kind === 'sub') {
            var arr = ((window.appState && window.appState.coastalAlerts) || {})[hit.fullName] || [];
            if (arr.some(function (a) { return a && ns._resolvePaletteKey(a.warnType); })) return null;
            return typeof window.lapsedKid === 'function' ? window.lapsedKid(hit.fullName) : null;
        }
        if (!hit.parent || state.activeMap[hit.parent]) return null;
        return typeof window.lapsedZone === 'function' ? window.lapsedZone(hit.parent) : null;
    }

    /**
     * 회색 「시간 지남」 구역의 상자 — 첫 화면 목록의 회색 카드와 같은 내용(발표·예고시간·안내 글). 그 구역에 노란 테두리를 두른다.
     * 예: _showLapsedBox('경북남부앞바다중평수구역', { type:'풍랑', tmFc:'2026년 12월 31일 04시 00분', tmEf:'2027년 01월 01일 새벽(00시~06시)' }, true, [120, 300])
     *     → 「경북남부앞바다중평수구역 / • 풍랑 예비특보 시간 지남 / 발표 12월 31일 04시 / 예고시간 1월 1일(오늘) 00시~06시 / 예고한 시간에 특보가 발표되지 않았습니다 …」
     * 사용자 2027-01-01: 시안(지도 회색 · 범례 한 줄 · 눌렀을 때 팝업) 확인 뒤 「반양하자」
     * @param {string} name 구역 이름(큰 해역 또는 딸린 구역의 정식 이름) @param {object} z prelim_lapsed.js 가 준 자료 @param {boolean} isSub 딸린 구역인가 @param {Array<number>} pixel 누른 자리
     * [연계] ← tryHandleClick · _omHandleClick / → _omDecorate(새 화면 — 가운데 팝업·[해당 해점 기상정보 보기]·뒤로가기) · 3.js _lapsedStyle(노란 테두리) · 닫기 _hideBox
     */
    ns._showLapsedBox = function (name, z, isSub, pixel) {
        ns._hideBox();
        state.selectedSubName = isSub ? name : null;
        state.selectedZone = isSub ? null : name;
        if (window.OceanWarnZone && typeof window.OceanWarnZone.refresh === 'function') window.OceanWarnZone.refresh();
        var line = function (k, v) { return v ? '<div class="warn-active-line"><span class="warn-active-key">' + k + '</span><span class="warn-active-val">' + _esc(_fmtTime(v)) + '</span></div>' : ''; };
        var box = document.createElement('div');
        box.className = 'warn-active-box';
        box.innerHTML = '<div class="warn-active-box-header">'
            +   '<span class="warn-active-box-title">' + _esc(window.ZoneSplit && window.ZoneSplit.displayText ? window.ZoneSplit.displayText(name) : name) + '</span>'
            +   '<button type="button" class="warn-active-box-close" aria-label="닫기">&times;</button>'
            + '</div><div class="warn-active-box-body"><div class="warn-active-section"><div class="warn-active-item">'
            +   '<div class="warn-active-line warn-active-type warn-active-lapsed">• ' + _esc(z.type || '') + ' 예비특보 시간 지남</div>'
            +   line('발표', z.tmFc) + line('예고시간', z.tmEf)
            +   '<div class="warn-active-lapsed-note">' + _esc(window.LAPSED_PRELIM_MSG || '') + '</div>'
            + '</div></div></div>';
        document.body.appendChild(box);
        // 자리 — 옛 화면은 누른 곳 옆(_showChildBox 와 같은 규칙), 새 화면은 _omDecorate 가 가운데로 옮긴다
        var mapEl = document.getElementById('ocean-map'), rect = mapEl ? mapEl.getBoundingClientRect() : { left: 0, top: 0 };
        var pageX = rect.left + ((pixel && pixel[0]) || 0), pageY = rect.top + ((pixel && pixel[1]) || 0);
        var left = pageX + 12, top = pageY + 12;
        if (left + box.offsetWidth + 12 > window.innerWidth) left = pageX - box.offsetWidth - 12;
        if (top + box.offsetHeight + 12 > window.innerHeight) top = pageY - box.offsetHeight - 12;
        box.style.left = Math.max(8, left) + 'px';
        box.style.top = Math.max(8, top) + 'px';
        var closeBtn = box.querySelector('.warn-active-box-close');
        if (closeBtn) closeBtn.addEventListener('click', ns._hideBox);
        state.box = box;
        _bindOutsideClose();
        if (_isOm()) _omDecorate(box, name, null);
    };

    /**
     * 「시간 지남」 목록이 특보 자료보다 늦게 도착했을 때 — 버튼·범례·칠을 다시 맞춘다. 회색도 특보도 다 없어졌으면 색칠 모드를 끈다.
     * 예: 느린 통신망에서 특보가 먼저 그려진 뒤 회색 목록이 옴 → 그 구역이 회색으로 바뀌고 범례에 한 줄이 생긴다
     * [연계] ← forecast/alerts/escalation.js loadZoneEscalations(늦게 온 때만 — 제때 오면 seagnal:alerts-changed 가 같은 일을 한다) / → _renderButton·_renderLegend·_deactivate(4.js)
     */
    ns.onLapsedChanged = function () {
        if (state.active && !ns._hasAnyColorableActive()) { ns._deactivate(); return; }
        ns._renderButton();
        if (state.active && window.OceanWarnZone) window.OceanWarnZone.refresh();
        if (state.active && typeof ns._renderLegend === 'function') ns._renderLegend();
    };

    /**
     * 지도 외부에서 호출 가능한 강제 새로고침 — 향후 디버깅·관리자 모드용.
     */
    ns.refresh = function () {
        ns._buildActiveMap();
        ns._renderButton();
        if (state.active && window.OceanWarnZone) {
            window.OceanWarnZone.refresh();
        }
    };

    /** 현재 색칠 모드인지 외부에서 조회 */
    ns.isActive = function () { return !!state.active; };

    /**
     * 강풍 현황이 바뀌었을 때 — 특보 버튼(강풍만 있어도 보인다)과 범례를 다시 맞춘다. 강풍도 바다 특보도 다 없어졌으면 색칠 모드를 끈다.
     * 예: 색칠 모드 중 강풍주의보가 새로 발표됨 → 범례에 「강풍」 줄이 생긴다
     * [연계] ← ocean_warn_gale.js refresh / → _hideBox(육지 팝업) · _renderButton·_renderLegend·_deactivate(ocean_warn_active4.js)
     */
    ns.onGaleChanged = function () {
        if (state.galeBox) ns._hideBox();   // 떠 있는 육지 팝업은 옛 자료다 — 바다 팝업이 특보 갱신 때 닫히는 것과 같게(_onAlertsChanged)
        if (state.active && !ns._hasAnyColorableActive()) { ns._deactivate(); return; }
        ns._renderButton();
        if (state.active && typeof ns._renderLegend === 'function') ns._renderLegend();
    };

    // ────────────────────────────────────────────────────────────────────
    // 부트스트랩 — 이벤트 listener 등록 + 버튼/지도 준비될 때까지 polling
    // ────────────────────────────────────────────────────────────────────

    /**
     * 'seagnal:alerts-changed' 핸들러 — 특보 데이터가 갱신되면:
     *   1) activeMap 다시 만들고
     *   2) 버튼 표시 갱신 (특보 없음 → ON 가능 / 다시 특보 없음 등 자동 전환)
     *   3) 활성 모드면 layer 다시 그리기
     *   4) 활성 모드 도중 특보가 모두 사라졌으면 자동 _deactivate
     */
    function _onAlertsChanged() {
        ns._buildActiveMap();
        // 활성 도중 색칠 가능 항목이 0 이 되면 자동 OFF
        if (state.active && !ns._hasAnyColorableActive()) {
            ns._deactivate();
            return;
        }
        ns._renderButton();
        if (state.active && window.OceanWarnZone) {
            window.OceanWarnZone.refresh();
        }
        // 활성 모드일 때 범례도 새 활성 맵 기준으로 다시 빌드
        // (예: 새로 태풍 특보가 추가되면 태풍 행이 자동으로 범례에 등장)
        if (state.active && typeof ns._renderLegend === 'function') {
            ns._renderLegend();
        }
        // 박스가 떠 있다면 닫음 — 이전 시점 데이터일 수 있어 안전하게 닫기
        if (state.box) ns._hideBox();
    }

    /**
     * 지도 'movestart' 발생 시 박스 자동 닫기 (사용자가 화면 이동/줌 시작).
     */
    function _bindMapClose(map) {
        if (!map) return;
        map.on('movestart', function () { if (state.box) ns._hideBox(); });
    }

    /**
     * 부트 — DOM/지도/특보구역 모듈 모두 준비될 때까지 폴링하다 한 번 초기화.
     *
     * [준비 조건]
     *   1) #ocean-warn-active-toggle-btn DOM 존재 (5.html 추가 후)
     *   2) window.OceanWarnZone 객체 (ocean_warn_zone.js 로드)
     *   3) window.getOceanMap() 가 OL Map 반환 (ocean_map.js 초기화 완료)
     */
    function _bootWhenReady() {
        var attempts = 0;
        var TIMER_MS = 250;

        function tick() {
            attempts++;
            var btnReady = !!document.getElementById('ocean-warn-active-toggle-btn');
            var zoneReady = !!window.OceanWarnZone;
            var map = (typeof window.getOceanMap === 'function') ? window.getOceanMap() : null;
            var mapReady = !!map;

            if (btnReady && zoneReady && mapReady) {
                _initialize(map);
                return;
            }
            // 무기한 polling — ocean_warn_zone.js 와 동일 패턴 (시간 제한 없음)
            setTimeout(tick, TIMER_MS);
        }
        tick();
    }

    /**
     * 모듈 1회 초기화 — _bootWhenReady 가 모든 의존성(버튼/지도/특보구역 모듈)이
     * 준비됐다고 판단하면 호출.
     *
     * [수행 작업]
     *   1) appState.alerts 기준 첫 활성 맵 빌드
     *   2) 토글 버튼 + 베이스맵 피커 + 특보구역 버튼 동기 listener 바인딩
     *   3) 토글 버튼 첫 표시 (대부분 특보구역 OFF 라 display:none 으로 시작)
     *   4) data.js 가 발화하는 'seagnal:alerts-changed' 이벤트 listen
     *   5) 지도 movestart 시 박스 자동 닫기 — 사용자가 화면 이동/줌 시작하면
     *      박스가 덜렁덜렁 따라다니지 않도록.
     *
     * [재호출 방지]
     *   _bootWhenReady 가 1회 성공 후 자체 종료. _bindButton 도 dataset 으로
     *   중복 등록 방지하므로 만약 우연히 재호출돼도 안전.
     */
    function _initialize(map) {
        // 1) 활성 맵 1차 빌드 (이미 데이터 있을 수 있음)
        ns._buildActiveMap();

        // 2) 버튼 바인딩 + 첫 표시
        if (typeof ns._bindButton === 'function') ns._bindButton();
        ns._renderButton();

        // 3) 'seagnal:alerts-changed' listener 등록
        window.addEventListener('seagnal:alerts-changed', _onAlertsChanged);

        // 4) 지도 movestart 시 박스 닫기
        _bindMapClose(map);

        ns._log('initialized');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', _bootWhenReady);
    } else {
        _bootWhenReady();
    }
})();
