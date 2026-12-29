/**
 * ============================================================================
 * 파일명: client/js/shared/utils/app_events.js
 * 역할  : 통계용으로 아래 것들을 서버에 알린다(화면은 아무것도 바뀌지 않는다).
 *         ① 튜토리얼에서 어느 대목까지 왔나(폰마다 대목당 한 번)
 *         ② 이 폰의 관심해역(하루 한 번 + 고른 해역이 바뀌었을 때 — 알림 등록을 안 한 폰도)
 *         ③ 한 번 열어 얼마나 머물렀나(화면이 가려질 때 한 번 — 아래 큰 탭별 시간과 함께)
 *         ④ 홈 화면 위젯 통계가 쓸 기기 번호·글자 크기를 안드로이드 본체에 넘긴다(위젯은 앱 화면의 저장소를 못 읽는다)
 *         관리자 「종합 통계」의 「처음 설정 과정」·「관심해역(모든 폰)」·「한 번 열면 얼마나 머무나」가 이 기록으로 만들어진다.
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-14]
 *   「분석이 진짜 다양한 측면으로 될 수 있도록 해줘 … 현재보다 더 고도화된 통계시스템을 만들고 싶어.」
 *   「고도화는 네가 말한대로 모든 안에 대해서 작동하도록 수정해줘. 진행하자」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/shared/utils/utils.js(window.seagnalDeviceId · window.seagnalClientKind — 부를 때 window 에서 찾는다)
 *                    capacitor-plugins.js(window.SeagnalPushZones.selected — 관심해역 이름 목록. 알림 구독이 쓰는 것과 같은 계산)
 *  - 서버 API      : POST /api/app-event (routes/usage.js → services/app_events.js)
 *  - 마크업        : index2.html #bottom-tab-bar .tab-btn.active(data-target) — 지금 보고 있는 큰 탭
 *  - 나를 쓰는 곳  : js/onboarding/tutorial_core.js _go(단계가 바뀔 때 SeagnalAppEvents.onboard) · 이 파일 맨 아래(관심해역·머문 시간은 스스로)
 *  - 앱 본체       : android …/widgetstats/WidgetStatsPlugin.java(Capacitor.Plugins.SeagnalWidgetStats — ④)
 *  - 시험          : local_server/scripts/test_app_events.js · test_widget_installs.js(④)
 *  - 설계          : local_server/services/stats_upgrade.design.md 8장
 * [로드 순서] utils.js 바로 다음(index2.html). 튜토리얼 파일들보다 먼저.
 * ----------------------------------------------------------------------------
 * [지키는 것]
 *  - 기기 번호는 주소가 아니라 머리글로 보낸다(주소는 서버·중간 장비의 기록에 남는다). 번호가 없는 폰(저장소를 못 쓰는 폰)은 보내지 않는다.
 *  - 답을 기다리지 않는다. 알리지 못해도 앱은 그대로 돈다 — 통계에서만 빠진다.
 *  - 머문 시간은 서버가 폰별로 적지 않는다(날짜×폰 종류로 합친다).
 * ============================================================================
 */
(function (root) {
    'use strict';

    var SENT_KEY = 'seagnal_onboard_sent_v1';       // 서버가 받았다고 답한 튜토리얼 대목들(JSON 배열)
    var ZONE_DAY_KEY = 'seagnal_zones_sent_day';    // 관심해역을 마지막으로 알린 날(KST 'YYYY-MM-DD')
    var ZONE_SIG_KEY = 'seagnal_zones_sent_sig';    // 그때 알린 내용(본문 글자 그대로) — 바뀌었는지 견주는 데
    var GROUP_STAGE = { zone: 'zone', push: 'push', tide: 'tide', wx: 'wx' };   // 튜토리얼 묶음(tutorial_core.js _GROUPS) → 서버의 대목 이름
    // 아래 큰 탭의 data-target → 서버가 받는 탭 이름(services/app_events.js DWELL_TABS)
    var TAB_OF = { 'weather-group': 'weather', 'ocean-map-section': 'ocean_map', 'ocean-life-group': 'ocean_life', 'promo-section': 'news_hub' };
    var TICK_MS = 2000;                             // 머문 시간을 재는 간격
    var ZONE_DELAY_MS = 5000;                       // 앱이 뜨고 관심해역을 알리기까지 — 구독 코드(모듈)와 옛 구역 이름 옮기기(zone_split.js)가 끝난 뒤
    var doc = root.document;

    function log(msg, e) { try { console.warn('[통계 알림] ' + msg, e && e.message ? e.message : (e || '')); } catch (_) { /* 콘솔이 없는 환경 */ } }

    /**
     * 보고에 붙일 머리글 — 기기 번호·폰 종류·관리자 폰 여부. 기다리지 않고 바로 만든다.
     * 예: headers() → { 'Content-Type':'application/json', 'X-Device-Id':'dev_…', 'X-Client-Kind':'android', 'X-Client-Admin':'0' }
     * @returns {Object<string,string>} 기기 번호를 못 얻으면 Content-Type 만
     * [연계] ← post. utils.js seagnalClientHeaders 를 쓰지 않는 까닭: 그 함수는 앱 버전을 알아내느라 1초까지 기다린다 —
     *        화면이 가려지는 순간에 보내는 머문 시간은 기다릴 틈이 없다(push/push_tap_report.js 와 같은 까닭·같은 꼴).
     */
    function headers() {
        var h = { 'Content-Type': 'application/json' };
        try {
            var id = typeof root.seagnalDeviceId === 'function' ? root.seagnalDeviceId() : '';
            if (id && id !== 'anonymous') {
                h['X-Device-Id'] = id;
                if (typeof root.seagnalClientKind === 'function') h['X-Client-Kind'] = root.seagnalClientKind();
                h['X-Client-Admin'] = root.localStorage.getItem('seagnal_admin_mode') === 'true' ? '1' : '0';
            }
        } catch (e) { log('폰 정보 머리글을 다 못 만듦 — 만든 데까지만 보낸다', e); }
        return h;
    }

    /**
     * 서버에 한 건 알린다(답을 기다리지 않는다).
     * 예: post({ t:'onboard', stage:'zone' }, function () { … }) → true(보내기 시작) · 기기 번호가 없으면 false
     * @param {object} body  @param {function():void} [onOk] - 서버가 받았다고 답했을 때  @param {function():void} [onFail] - 못 보냈거나 서버가 안 받았을 때
     * @returns {boolean}
     * [연계] → POST /api/app-event (keepalive: 화면이 가려지는 중에도 요청이 끊기지 않게)
     */
    function post(body, onOk, onFail) {
        try {
            var h = headers();
            if (!h['X-Device-Id']) return false;   // 번호 없는 폰의 보고는 서버가 적지 않는다 — 보내지 않는다
            root.fetch('/api/app-event', { method: 'POST', headers: h, body: JSON.stringify(body), keepalive: true })
                .then(function (res) { return res && res.ok ? res.json() : null; })
                .then(function (j) { if (j && j.ok) { if (onOk) onOk(); } else if (onFail) onFail(); })
                .catch(function (e) { log('서버에 알리지 못함 — 통계에서만 빠진다', e); if (onFail) onFail(); });
            return true;
        } catch (e) { log('서버에 알리지 못함 — 통계에서만 빠진다', e); return false; }
    }

    // ───────────────────────────── ① 튜토리얼 대목 ─────────────────────────────

    var pending = {};   // 지금 보내는 중인 대목(같은 대목을 겹쳐 보내지 않게)

    /** 서버가 이미 받은 대목들. 예: sentStages() → ['start','zone']  @returns {string[]}  [연계] ← onboard */
    function sentStages() {
        try { var a = JSON.parse(root.localStorage.getItem(SENT_KEY) || '[]'); return Array.isArray(a) ? a : []; }
        catch (e) { log('알린 대목 목록을 못 읽음 — 한 번 더 보낸다(서버는 처음 날짜를 그대로 둔다)', e); return []; }
    }

    /**
     * 튜토리얼이 새 단계를 보일 때마다 불린다 — 아직 안 알린 대목만 서버에 알린다.
     * 예: onboard('', 'welcome') → 'start' 를 알림 · onboard('zone', 'zone-find') → 'zone' · onboard('zone', 'zone-done') → 'zone_done' · onboard('', 'done') → 'done'
     * @param {string} group - 단계의 묶음('zone'|'push'|'tide'|'wx'|'')  @param {string} id - 단계 id
     * @returns {string[]} 이번에 보내기 시작한 대목들
     * [연계] ← js/onboarding/tutorial_core.js _go → 서버 services/app_events.js recordStage(대목마다 처음 온 날짜만 남긴다)
     *   서버가 받았다고 답한 대목만 폰에 적는다 — 못 보낸 대목은 다음 단계 때 다시 보낸다('start'·묶음 대목은 단계마다 다시 불리므로).
     */
    function onboard(group, id) {
        var want = ['start'], sent = sentStages(), out = [];
        if (GROUP_STAGE[group]) want.push(GROUP_STAGE[group]);
        if (id === 'zone-done') want.push('zone_done');
        if (id === 'done') want.push('done');
        want.forEach(function (st) {
            if (sent.indexOf(st) !== -1 || pending[st]) return;
            pending[st] = true;
            var started = post({ t: 'onboard', stage: st }, function () {
                pending[st] = false;
                try { var a = sentStages(); if (a.indexOf(st) === -1) { a.push(st); root.localStorage.setItem(SENT_KEY, JSON.stringify(a)); } }
                catch (e) { log('알린 대목을 폰에 적지 못함 — 다음에 한 번 더 보낸다(서버는 처음 날짜를 그대로 둔다)', e); }
            }, function () { pending[st] = false; });
            if (started) out.push(st); else pending[st] = false;
        });
        return out;
    }

    // ───────────────────────────── ② 관심해역(하루 한 번 + 바뀌었을 때) ─────────────────────────────

    /** 오늘 날짜(KST). 예: kstDay() → '2026-12-14'  @returns {string}  [연계] ← sendZones */
    function kstDay() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }

    /**
     * 이 폰의 관심해역을 서버에 알린다(오늘 같은 내용을 이미 알렸으면 안 보낸다). 해역을 하나도 끄지 않은 폰은 이름 대신 「전부」라고만 알린다.
     * 예: sendZones() → true({ t:'zones', zones:['부산앞바다','거제시동부앞바다'] } 또는 { t:'zones', all:true }) · 오늘 같은 내용을 이미 보냈으면 false
     * @returns {boolean} 보내기 시작했으면 true
     * [연계] ← 이 파일 맨 아래(앱이 뜨고 5초 뒤 · 화면이 가려질 때) → 서버 services/app_events.js recordZones
     *   [왜 가려질 때도] 처음 깐 날 튜토리얼에서 해역을 고르는 것은 앱이 뜨고 5초가 지난 뒤다 — 그날 다시 안 보내면
     *   깔고 한 번만 쓴 폰이 「해역을 안 고른 폰」으로 남는다. 내용이 그대로면 보내지 않으므로 평소에는 하루 한 번이다.
     *   해역 이름은 알림 구독이 보내는 것과 같은 계산(capacitor-plugins.js SeagnalPushZones.selected — 「관심 해역」 기준)으로 만든다.
     *   알림 대상을 「모든 해역」으로 둔 폰도 여기서는 고른 관심해역을 보낸다(알림을 어디까지 받나가 아니라 어느 바다에 관심이 있나를 보는 통계).
     */
    function sendZones() {
        try {
            var day = kstDay();
            var PZ = root.SeagnalPushZones;
            if (!PZ || typeof PZ.selected !== 'function') { log('관심해역 목록을 아직 못 읽음 — 다음에 앱을 열 때 알린다'); return false; }
            var user = JSON.parse(root.localStorage.getItem('weatherAppSettings_v1') || '{}') || {};
            var all = PZ.selected({ target: 'all' }, user), mine = PZ.selected({ target: 'interest' }, user);
            var body = mine.length >= all.length ? { t: 'zones', all: true } : { t: 'zones', zones: mine };
            var sig = JSON.stringify(body);
            if (root.localStorage.getItem(ZONE_DAY_KEY) === day && root.localStorage.getItem(ZONE_SIG_KEY) === sig) return false;
            return post(body, function () {
                try { root.localStorage.setItem(ZONE_DAY_KEY, day); root.localStorage.setItem(ZONE_SIG_KEY, sig); }
                catch (e) { log('알린 날을 폰에 적지 못함 — 다음에 열 때 한 번 더 보낸다', e); }
            });
        } catch (e) { log('관심해역을 알리지 못함 — 통계에서만 빠진다', e); return false; }
    }

    // ───────────────────────────── ③ 머문 시간 ─────────────────────────────

    var total = 0;      // 이번에 화면이 보인 시간(밀리초)
    var byTab = {};     // 큰 탭별 시간(밀리초)
    var last = 0;       // 마지막으로 잰 시각(0 = 지금은 재지 않는다 — 화면이 가려져 있다)

    /** 지금 보고 있는 큰 탭. 예: curTab() → 'ocean_map' · 못 찾으면 ''  @returns {string}  [연계] ← tick */
    function curTab() {
        var b = doc.querySelector('#bottom-tab-bar .tab-btn.active');
        return b ? (TAB_OF[b.getAttribute('data-target')] || '') : '';
    }

    /**
     * 마지막으로 잰 뒤 흐른 시간을 더한다(지금 보고 있는 큰 탭에도).
     * @returns {void}
     * [연계] ← 2초 타이머 · flush
     * [왜 한 번에 4초까지만] 폰이 잠들면 타이머가 멈춘다 — 깨어났을 때 그 사이를 통째로 더하면 잠든 시간이 「머문 시간」이 된다.
     */
    function tick() {
        if (!last) return;
        var t = Date.now(), d = Math.min(t - last, TICK_MS * 2);
        last = t;
        if (!(d > 0)) return;
        total += d;
        var tab = curTab();
        if (tab) byTab[tab] = (byTab[tab] || 0) + d;
    }

    /**
     * 화면이 가려질 때 — 이번에 머문 시간을 서버에 알리고 처음부터 다시 잰다. 1초가 안 되면 보내지 않는다.
     * 예: 95초 머물다 홈으로 나감 → POST { t:'dwell', sec:95, tabs:{ weather:60, ocean_map:35 } }
     * @returns {boolean} 보내기 시작했으면 true
     * [연계] ← visibilitychange(hidden) · pagehide → 서버 services/app_events.js recordDwell
     */
    function flush() {
        tick();
        last = 0;
        var sec = Math.round(total / 1000), tabs = {};
        Object.keys(byTab).forEach(function (k) { var s = Math.round(byTab[k] / 1000); if (s > 0) tabs[k] = s; });
        total = 0; byTab = {};
        return sec >= 1 ? post({ t: 'dwell', sec: sec, tabs: tabs }) : false;
    }

    /** 화면이 다시 보이면 그때부터 잰다. @returns {void} [연계] ← visibilitychange(visible) · pageshow · 시작할 때 */
    function resume() { if (!last && doc.visibilityState !== 'hidden') last = Date.now(); }

    // ───────────────────────────── ④ 위젯 통계 ─────────────────────────────

    /**
     * 기기 번호와 글자 크기를 안드로이드 본체에 넘긴다 — 본체가 「놓인 위젯 목록」을 서버에 보낼 때 쓴다(앱을 안 열어도 보내므로 미리 넘겨 둔다).
     * 예: widgetDevice() → Plugins.SeagnalWidgetStats.device({ id:'dev_…', font:'medium' }) · 플러그인이 없으면(웹·아이폰·옛 앱) 아무것도 안 한다
     * @returns {void}
     * [연계] ← 이 파일 맨 아래(앱이 뜨고 5초 뒤 — 서버가 /api/visit 로 이 번호를 먼저 알게 · 글자 크기를 바꿨을 때) → android WidgetStatsPlugin.device → POST /api/widget-state
     */
    function widgetDevice() {
        var P = root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SeagnalWidgetStats;
        var id = P && typeof root.seagnalDeviceId === 'function' ? root.seagnalDeviceId() : '';
        if (!id || id === 'anonymous') return;
        P.device({ id: id, font: doc.documentElement.getAttribute('data-font-size') || 'medium' }).catch(function (e) { log('위젯 통계용 기기 번호를 넘기지 못함', e); });
    }

    root.SeagnalAppEvents = { onboard: onboard, sendZones: sendZones, flushDwell: flush, _tick: tick };

    if (doc && doc.addEventListener) {
        doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'hidden') { flush(); sendZones(); } else resume(); });
        root.addEventListener('pagehide', flush);     // 화면을 닫을 때 visibilitychange 가 안 오는 브라우저가 있다 — 이미 보냈으면 0초라 또 보내지 않는다
        root.addEventListener('pageshow', resume);    // 뒤로 가기로 되살아난 화면
        resume();
        root.setInterval(function () { if (doc.visibilityState !== 'hidden') tick(); }, TICK_MS);
        root.setTimeout(sendZones, ZONE_DELAY_MS);
        root.setTimeout(widgetDevice, ZONE_DELAY_MS);
        root.addEventListener('fontsizechange', widgetDevice);
    }
})(typeof window !== 'undefined' ? window : this);
