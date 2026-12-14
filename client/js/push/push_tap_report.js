/**
 * ============================================================================
 * 파일명: client/js/push/push_tap_report.js
 * 역할  : 푸시 알림을 **눌러서 들어왔다**는 것을 서버에 알린다(통계용 — 화면은 아무것도 바뀌지 않는다).
 *         서버가 알림 주소 끝에 실어 보낸 발송 번호(&sid=…)를 읽어 POST /api/push-open 으로 보낸다.
 *         관리자 「종합 통계」의 「특보가 나간 뒤 몇 명이 눌러 들어왔나」가 이 기록으로 만들어진다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/shared/utils/utils.js(window.seagnalDeviceId · window.seagnalClientKind — 기기 번호·폰 종류. 부를 때 window 에서 찾으므로 이 파일보다 뒤에 읽혀도 된다)
 *  - 서버 API      : POST /api/push-open (routes/usage.js → services/push_open_log.js recordOpen)
 *                    · 번호를 싣는 곳: routes/push.js(/api/push-custom · /api/push-typhoon)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : js/push/push_open.js open()(아이폰 홈 화면 앱·새 안드로이드 앱 — 알림을 누르면 여기로 모인다)
 *                    · capacitor-plugins.js pushNotificationActionPerformed(안드로이드 앱 — 옛 판 앱은 push_open.js 를 거치지 않는다)
 *                    · 이 파일 맨 아래(앱이 꺼져 있다가 알림 주소로 열린 경우)
 *  - 시험          : local_server/scripts/test_push_open_log.js
 *  - 설계          : local_server/services/stats_upgrade.design.md 2단계
 * [로드 순서] **fix_popup_logic.js 보다 먼저**(index2.html). 그 파일은 읽히자마자 특보 알림 주소를 지운다(시각 변경·격상 등) —
 *            뒤에 읽히면 앱이 꺼져 있다가 열렸을 때 번호를 못 본다.
 * ============================================================================
 * [사용자 확정 2026-12-14]
 *   「특보 이후 접속현황, 사용자 이용률 등, 직군별 이용율 등 현재보다 더 고도화된 통계시스템을 만들고 싶어」
 *   「고도화는 네가 말한대로 모든 안에 대해서 작동하도록 수정해줘. 진행하자」
 */
(function (root) {
    'use strict';

    var SID_RE = /^\d{13,16}$/;   // 서버 services/push_open_log.js SID_RE 와 같은 꼴(숫자뿐)
    var sent = {};                // 이 화면이 살아 있는 동안 이미 알린 번호 — 같은 알림이 두 길로 넘어와도(앱 화면 쪽 + 앱 본체) 한 번만 보낸다

    function log(msg, e) { try { console.warn('[푸시 누름 기록] ' + msg, e && e.message ? e.message : (e || '')); } catch (_) { /* 콘솔이 없는 환경 */ } }

    /**
     * 알림 주소에서 발송 번호를 꺼낸다.
     * 예: sidOf('https://seagnal-server.fly.dev/?tab=weather-alert-section&popup=true&sid=1765678901234') → '1765678901234'
     *     sidOf('/?popup=admin_chat') → '' · sidOf('/?sid=<script>') → ''
     * @param {string} url 알림에 실린 주소(절대·상대 모두)
     * @returns {string} 번호가 없거나 꼴이 아니면 ''
     */
    function sidOf(url) {
        try {
            var sid = new URL(String(url || ''), root.location.origin).searchParams.get('sid') || '';
            return SID_RE.test(sid) ? sid : '';
        } catch (e) { return ''; }
    }

    /**
     * 「이 알림을 눌렀다」고 서버에 알린다(답을 기다리지 않는다). 주소에 번호가 없으면 아무것도 안 한다.
     * 예: report('/?tab=weather-alert-section&popup=true&sid=1765678901234') → true (POST /api/push-open { sid })
     *     같은 번호를 또 넘기면 false(이미 알림) · report('/?popup=admin_chat') → false(번호 없음)
     * @param {string} url 알림에 실린 주소
     * @returns {boolean} 보내기 시작했으면 true
     * [연계] ← push_open.js open() · capacitor-plugins.js · 아래 「꺼져 있다가 열린 경우」 → 서버 routes/usage.js
     *        기기 번호는 주소가 아니라 머리글로 보낸다(/api/visit 과 같은 머리글 이름 — 서버 services/device_activity.js touch).
     *        알리지 못해도 화면 여는 일은 그대로 한다 — 통계에서만 빠진다(다시 보내지 않는다).
     */
    function report(url) {
        var sid = sidOf(url);
        if (!sid || sent[sid]) return false;
        sent[sid] = true;
        try {
            // keepalive: 보낸 직후 화면이 그 주소로 넘어가도(옛 판 앱·모르는 주소) 요청이 끊기지 않게
            root.fetch('/api/push-open', { method: 'POST', headers: headers(), body: JSON.stringify({ sid: sid }), keepalive: true })
                .catch(function (e) { log('서버에 알리지 못함 — 통계에서만 빠진다', e); });
        } catch (e) { log('서버에 알리지 못함 — 통계에서만 빠진다', e); }
        return true;
    }

    /**
     * 누름 보고에 붙일 머리글 — 기기 번호·폰 종류·관리자 폰 여부. **기다리지 않고 바로** 만든다.
     * 예: headers() → { 'Content-Type':'application/json', 'X-Device-Id':'dev_…', 'X-Client-Kind':'android', 'X-Client-Admin':'0' }
     * @returns {Object<string,string>} 기기 번호를 못 얻으면 Content-Type 만(서버가 번호 없는 누름으로 센다)
     * [연계] ← report. utils.js seagnalClientHeaders 를 쓰지 않는 까닭: 그 함수는 앱 버전을 알아내느라 1초까지 기다린다 —
     *        그 사이 화면이 알림 주소로 넘어가면 보고가 아예 안 나간다(keepalive 는 보낸 뒤에만 듣는다). 앱 버전은 방문 기록(/api/visit)이 이미 적는다.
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

    root.SeagnalPushTap = { report: report, sidOf: sidOf };

    // ── 앱이 꺼져 있다가 알림 주소로 열린 경우: 주소에 번호가 실려 있다. 다른 파일이 주소를 지우기 전에 지금 붙잡아 두고,
    //    나머지 파일(utils.js — 기기 번호)이 다 읽힌 뒤에 알린다.
    //    주소의 sid 는 지우지 않는다(다른 파일이 읽을 주소를 건드리지 않는다). 그래서 화면을 새로 고치면 다시 알리는데,
    //    기기 번호가 있는 폰은 서버가 「이미 적음」으로 거른다. 번호 없는 폰만 번호 없는 누름이 한 번 더 세어진다(서버가 따로 세고 비율에 넣지 않는다).
    var initial = (root.location && root.location.href) || '';
    if (sidOf(initial)) {
        var d = root.document;
        if (d && d.readyState === 'loading' && d.addEventListener) d.addEventListener('DOMContentLoaded', function () { report(initial); });
        else report(initial);
    }
})(typeof window !== 'undefined' ? window : this);
