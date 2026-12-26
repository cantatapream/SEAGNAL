/**
 * ============================================================================
 * 파일명: client/js/core/zone_split.js
 * 역할  : 기상청 해상 특보구역 개편을 화면에 반영한다(늘 적용).
 *         「제주도남쪽바깥먼바다」 1개가 「제주도남서쪽바깥먼바다」·「제주도남동쪽바깥먼바다」 2개로 나뉘었다(44 → 45개, 2차 개편까지 48개).
 *         ① 구역 목록의 옛 이름을 새 이름들로 바꿔 주고(splitNames) ② 기기에 저장된 옛 구역 켬/끔을 새 구역으로 이어 준다(migrateSettings).
 * [전환 대기 장치 제거 — 2026-12-14] 운영 서버가 2026-11-25 에 전환을 마쳐 「전환 전」이 더 없다. 사용자 확정(원문): 「전체를 정리하자.」
 *   없앤 것: 「지금 새 기준인가」(isActive)·서버가 실어 주던 window.__ZONE_SPLIT__·기기 기억(zoneSplitActive_v1)·
 *   5분마다 GET /api/zone-split 을 묻고 한 번 새로 고치던 것. 이제 제주 분할도 2차 개편처럼 늘 적용한다.
 *   아래 2026-11-22·24 원문은 이력으로 남긴다(「26일자부터 자동 적용」「MMIS에서 새로운 구역 신호줄때」는 그때의 전환 방식이다).
 * 사용자 확정 2026-11-22(원문):
 *   「위 내용은 모두 26일자부터 자동 적용될 수 있도록 설계해야해. 당장 오늘부터 위처럼 작동하도록 만드는게 아니라.」
 *   「인덱스 페이지에서는 이제는 제주도남쪽바깥먼바다가 아닌 제주도남서쪽바깥먼바다, 제주도남동쪽바깥먼바다 이렇게 2개로 나뉘는거야.」
 *   「카드에서 기상예보 버튼이 비활성화 … 윈디 위치도 마찬가지도 비활성화되도록, 종합정보 버튼도 비활성화 …
 *     "기상청 특보구역 변경에 따른 수정 진행 중입니다."라고 해당 버튼을 누르면 토스트 메시지」 · 「해구기상도 비활성」
 *   「카드의 시정 뱃지와 평균 파고·풍속 … 수치 부분을 -로 표시하고 누르면 추후 나오게 될거라는 토스트 메시지」
 * 사용자 확정 2026-11-24: 전환은 시각이 아니라 「MMIS에서 새로운 구역 신호줄때와 … 남쪽바깥먼바다에 특보가 없을때」(서버 config/zone_split.js 가 정한다) ·
 *   「기상버튼 등 해당버튼은 회색으로 비활성화상태로 두자」 「부이버튼은 활성화해줘」.
 * [2차 개편 — 2026-11-28 반영, 늘 적용] 서해중부 먼바다 2 → 4 · 남해동부 먼바다 2 → 3 (서버 짝 local_server/config/zone_split.js 머리 [2차 개편]).
 *   MMIS 가 이미 새 코드로 특보를 줘서 「전환 대기」가 없다. 사용자 확정 2026-11-28: 「바로시작」「이어받기 그대로」「전남광주 이름 변경」
 *   「우리가 제주도 남쪽 바깥 먼바다를 분할하면서 했던 과정을 모두 거쳐야 된다는 거야.」
 *   · 저장값: 서해중부안쪽 → 북쪽안쪽+남쪽안쪽, 서해중부바깥 → 북쪽바깥+남쪽바깥(옛 키 삭제) ·
 *     남해동부안쪽은 이름이 그대로라 기기마다 **한 번만** 중간에 같은 값을 넣는다(SPLIT2_ONCE_KEY — 그 뒤로 중간만 끄는 것을 막지 않으려고).
 *   · 「수정 진행 중」 카드: 서해중부 새 4구역 · 남해동부 안쪽(넓이가 바뀜)·중간.
 *   · 화면 이름(전남 → 전남광주, 코드·내부 이름 그대로): displayName.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음 (토스트는 core/index2_patch.js 의 window._showOceanToast — 누를 때 부른다)
 *  - 서버 API      : 없음
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : core/config.js(구역 목록) · capacitor-plugins.js(푸시 구독 목록) · forecast/alerts/render.js·
 *                   forecast/outlook/windy.js(카드 버튼) · forecast/alerts/zone_avg.js(평균·시정 칸)
 *  - 서버 쪽 짝    : local_server/config/zone_split.js (같은 이름 — 둘을 함께 고친다)
 * [로드 순서] 구역 표를 싣는 첫 파일(zoneOverlayConfig.js)보다 앞 — 저장값 이어받기가 settings.js·capacitor-plugins.js 보다 먼저 끝나야 한다. 순서 변경 금지
 * ============================================================================
 */
(function (root) {
    'use strict';
    var OLD = '제주도남쪽바깥먼바다';
    var NEW = ['제주도남서쪽바깥먼바다', '제주도남동쪽바깥먼바다'];
    var SETTINGS_KEY = 'weatherAppSettings_v1';
    var MSG_BUTTON = '기상청 특보구역 변경에 따른\n수정 진행 중입니다.';
    var MSG_VALUE = '기상청 특보구역 변경에 따라 준비 중입니다.\n추후 제공될 예정입니다.';
    // ── 2차 개편(늘 적용 — 파일 머리 [2차 개편]. 서버 짝 config/zone_split.js 의 SPLIT2·SPLIT2_PENDING·DISPLAY_RENAME 과 같게) ──
    var SPLIT2 = {
        '서해중부안쪽먼바다': ['서해중부북쪽안쪽먼바다', '서해중부남쪽안쪽먼바다'],
        '서해중부바깥먼바다': ['서해중부북쪽바깥먼바다', '서해중부남쪽바깥먼바다']
    };
    // 「수정 진행 중」 목록 — 2026-12-05 비움(시정 칸 매핑·윈디·대표 해구·지도 이동 좌표를 새 경계로 채웠다). 다음 개편 때 여기에 다시 넣으면 같은 회색·「-」 처리가 걸린다.
    //   (비우기 전: ['서해중부북쪽안쪽먼바다', '서해중부북쪽바깥먼바다', '서해중부남쪽안쪽먼바다', '서해중부남쪽바깥먼바다', '남해동부안쪽먼바다', '남해동부중간먼바다'])
    var SPLIT2_PENDING = [];
    var SPLIT2_ONCE_KEY = 'zoneSplit2Migrated_v1';   // 남해동부안쪽 → 중간 이어받기를 이 기기에서 이미 했는가
    var DISPLAY_RENAME = {
        '전남북부서해앞바다': '전남광주북부서해앞바다', '전남중부서해앞바다': '전남광주중부서해앞바다',
        '전남남부서해앞바다': '전남광주남부서해앞바다', '전남서부남해앞바다': '전남광주서부남해앞바다',
        '전남동부남해앞바다': '전남광주동부남해앞바다'
    };

    /**
     * 이 구역이 「수정 진행 중」 카드인가 — SPLIT2_PENDING 에 든 구역(2026-12-05 부터 비어 있어 늘 false).
     *   제주 새 두 구역(늘 true 이던 것)도 2026-12-05 해제했다.
     * 예: isPending('제주도남서쪽바깥먼바다') → false (2026-12-05 해제)
     * @param {string} zoneName
     * @returns {boolean}
     * [연계] ← render.js·windy.js(버튼 4개 비활성) · zone_avg.js(시정·파고·풍속 「-」)
     */
    function isPending(zoneName) {
        var z = String(zoneName || '').replace(/\s+/g, '');
        return SPLIT2_PENDING.indexOf(z) !== -1;   // 2026-12-05: 제주 두 구역 조건 걷어냄 — 해제
    }

    /**
     * 구역 이름 배열에서 옛 이름을 새 이름들로 바꾼 새 배열(순서 유지).
     * 예: splitNames(['제주도남동쪽안쪽먼바다','제주도남쪽바깥먼바다']) → ['제주도남동쪽안쪽먼바다','제주도남서쪽바깥먼바다','제주도남동쪽바깥먼바다']
     * @param {string[]} names
     * @returns {string[]}
     * [연계] ← config.js(SUB_REGION_ZONES 제주해역) · capacitor-plugins.js(푸시 구독 목록)
     */
    function splitNames(names) {
        var out = [];
        names.forEach(function (n) { (n === OLD ? NEW : (Object.prototype.hasOwnProperty.call(SPLIT2, n) ? SPLIT2[n] : [n])).forEach(function (x) { if (out.indexOf(x) === -1) out.push(x); }); });
        return out;
    }

    /**
     * 화면에 보일 구역 이름 — 기상청이 「전남…」 앞바다 5곳을 「전남광주…」로 이름만 바꿨다(코드 그대로, 2026-11-28 MMIS 실측).
     *   내부 이름(특보 나무·저장값·구독 열쇠)은 그대로 두고 **보이는 글자만** 바꾼다(사용자 「전남광주 이름 변경」 — 열쇠를 바꾸면 구독·설정을 모두 옮겨야 한다).
     * 예: displayName('전남북부서해앞바다') → '전남광주북부서해앞바다' · displayName('부산앞바다') → '부산앞바다'
     * @param {string} name
     * @returns {string}
     * [연계] ← 카드 제목(render.js·windy.js)·설정 목록·지도 이름표 등 구역 이름을 글자로 보이는 곳
     */
    function displayName(name) {
        var z = String(name == null ? '' : name);
        var k = z.replace(/\s+/g, '');
        return Object.prototype.hasOwnProperty.call(DISPLAY_RENAME, k) ? DISPLAY_RENAME[k] : z;   // 표의 자기 칸만('constructor' 같은 이름에 Object 것이 잡히지 않게)
    }

    /**
     * 지도 이름표 글 — 보이는 이름을 두 줄로 나눈다(사용자 확정 2026-11-28):
     *   「제주도북부앞바다는 제주도/북부앞바다 · 제주도남서쪽바깥먼바다는 제주도남서쪽/바깥먼바다 · 서해중부북쪽바깥먼바다의 경우는 서해중부/북쪽바깥먼바다」
     *   ① 제주 먼바다: 제주도+방향 / 안쪽·바깥먼바다  ② 그 밖의 먼바다: 권역(서해중부·남해동부…) / 나머지  ③ 앞바다: 지역 / 방향(북부·남부…)앞바다
     *   못 나누는 이름(부산앞바다·울산앞바다 등)은 한 줄. 긴 이름표가 구역보다 넓으면 지도가 숨겨서(해양종합정보) 또는 겹쳐서 숨겨서(관심해역 지도) 짧게 쓴다.
     * 예: mapLabel('제주도남서쪽바깥먼바다') → '제주도남서쪽\n바깥먼바다' · mapLabel('전남북부서해앞바다') → '전남광주\n북부서해앞바다'
     * @param {string} name 내부 이름 @returns {string}
     * [연계] ← ocean-map/warnings/ocean_warn_zone.js·ocean_warn_active3.js(특보구역 지도) · onboarding/zone_setup.js(관심해역 지도)
     */
    function mapLabel(name) {
        var n = displayName(String(name == null ? '' : name).replace(/\s+/g, ''));
        var m = /^(제주도(?:남서쪽|남동쪽))(.+먼바다)$/.exec(n)
            || /^((?:동해|서해|남해)(?:중부|남부|북부|동부|서부))(.+먼바다)$/.exec(n)
            || /^(.+?)((?:북부|남부|동부|서부|중부)(?:서해|남해)?앞바다)$/.exec(n);
        return m ? m[1] + '\n' + m[2] : n;
    }

    /**
     * 글 안의 옛 「전남…」 구역 이름을 모두 새 이름으로 바꾼다(이미 「전남광주…」인 곳은 그대로).
     * 예: displayText('전남북부서해앞바다 풍랑주의보') → '전남광주북부서해앞바다 풍랑주의보'
     * @param {string} text
     * @returns {string}
     * [연계] ← 이름이 문장 속에 섞여 나오는 곳(특보 목록 줄 등)
     */
    function displayText(text) {
        var t = String(text == null ? '' : text);
        Object.keys(DISPLAY_RENAME).forEach(function (o) { t = t.split(o).join(DISPLAY_RENAME[o]); });
        return t;
    }

    /**
     * 기기에 저장된 옛 구역 켬/끔을 새 두 구역으로 이어 주고 옛 키를 지운다(옛 키가 남아 있는 기기에서 한 번).
     *   옛 구역을 꺼 둔 사람은 새 두 구역도 꺼진 채로 시작한다(안 이어 주면 없는 키 = 켬 이라 원치 않는 구역이 켜진다).
     *   옛 키를 남기면 「관심해역을 골랐다」 판정(false 가 하나라도 있나)이 새 구역을 다 켜도 풀리지 않는다 → 지운다.
     * 예: {'제주도남쪽바깥먼바다': false} → {'제주도남서쪽바깥먼바다': false, '제주도남동쪽바깥먼바다': false}
     *     2차 개편(늘): {'서해중부안쪽먼바다': false} → {'서해중부북쪽안쪽먼바다': false, '서해중부남쪽안쪽먼바다': false} ·
     *     {'남해동부안쪽먼바다': false} → {…, '남해동부중간먼바다': false}(이 기기에서 처음 한 번만)
     * @returns {boolean} 고쳤으면 true
     * [연계] ← 이 파일(로드 즉시) — settings.js 의 UserSettings.init·capacitor-plugins.js 가 저장값을 읽기 전에
     */
    function migrateSettings() {
        try {
            var raw = root.localStorage.getItem(SETTINGS_KEY);
            var s = raw ? JSON.parse(raw) : null;
            var has = function (k) { return Object.prototype.hasOwnProperty.call(s, k); };
            var changed = false;
            if (s && typeof s === 'object') {
                // 제주 + 2차 개편 서해중부: 옛 키 값 → 새 키들, 옛 키 삭제
                var pairs = [[OLD, NEW]].concat(Object.keys(SPLIT2).map(function (o) { return [o, SPLIT2[o]]; }));
                pairs.forEach(function (p) {
                    if (!has(p[0])) return;
                    p[1].forEach(function (n) { if (!has(n)) s[n] = s[p[0]]; });
                    delete s[p[0]];
                    changed = true;
                });
                // 2차 개편 남해동부: 이름이 그대로인 안쪽 → 새로 생긴 중간에 같은 값(이 기기에서 한 번만 — 뒤에 중간만 끈 사람을 다시 켜지 않게)
                var once = false;
                try { once = root.localStorage.getItem(SPLIT2_ONCE_KEY) === '1'; } catch (e) { once = false; }
                if (!once && has('남해동부안쪽먼바다') && !has('남해동부중간먼바다')) { s['남해동부중간먼바다'] = s['남해동부안쪽먼바다']; changed = true; }
            }
            if (changed) root.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
            try { root.localStorage.setItem(SPLIT2_ONCE_KEY, '1'); } catch (e) { /* 저장 못 하면 다음에 또 하지만, 중간 키가 생겼으면 위 조건에서 걸러진다 */ }
            return changed;
        } catch (e) {
            console.warn('[구역 분할] 저장값 이어받기 실패:', e && e.message);
            return false;
        }
    }

    /** 버튼 안내 토스트. [연계] ← makeDisabledButton(이 파일) / → core/index2_patch.js _showOceanToast */
    function toast(msg) {
        if (typeof root._showOceanToast === 'function') root._showOceanToast(msg, 'bottom', 2500, true);
    }

    /**
     * 「수정 진행 중」 회색 버튼 하나를 만든다 — 누르면 안내 토스트만 뜬다(카드가 접히지 않게 전파를 막는다).
     * 예: makeDisabledButton('윈디', 'windy-btn', 'flex:1;padding:10px 4px;') → <button class="windy-btn zone-split-disabled">윈디</button>
     * @param {string} label 버튼 글자  @param {string} className 원래 버튼의 클래스  @param {string} [baseCss] 원래 버튼의 크기 스타일
     * @returns {HTMLButtonElement}
     * [연계] ← render.js createAlertElement · windy.js createStatusCard (새 두 구역 카드의 기상예보·해구기상·윈디·종합정보)
     */
    function makeDisabledButton(label, className, baseCss) {
        var b = document.createElement('button');
        b.className = (className ? className + ' ' : '') + 'zone-split-disabled';
        b.textContent = label;
        b.setAttribute('aria-disabled', 'true');
        b.style.cssText = (baseCss || '') + 'opacity:0.45;filter:grayscale(1);cursor:not-allowed;';
        b.addEventListener('click', function (e) { e.stopPropagation(); toast(MSG_BUTTON); });
        return b;
    }

    // ── 로드 즉시 ──────────────────────────────────────────────────────────────
    migrateSettings();

    root.ZoneSplit = {
        OLD: OLD, NEW: NEW, MSG_BUTTON: MSG_BUTTON, MSG_VALUE: MSG_VALUE,
        SPLIT2: SPLIT2, SPLIT2_PENDING: SPLIT2_PENDING, DISPLAY_RENAME: DISPLAY_RENAME,
        isPending: isPending, splitNames: splitNames, displayName: displayName, displayText: displayText, mapLabel: mapLabel,
        migrateSettings: migrateSettings, makeDisabledButton: makeDisabledButton, toast: toast
    };
})(typeof window !== 'undefined' ? window : globalThis);
