/**
 * ============================================================================
 * 파일명: client/js/push/web_push.js
 * 역할  : 「웹 푸시 관리자 시험」 화면 — 앱이 아닌 브라우저로 들어온 **관리자에게만** 설정 창에 웹 푸시 구독 카드를 보이고,
 *         관리자 센터 「직접 발송」 탭에 시험 기기 목록(보냄·받음)를 그린다. 일반 사용자와 앱 화면에는 아무것도 보이지 않는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/admin/admin.js(관리자 로그인 열쇠 저장 — 같은 저장 이름을 읽는다) · sw.js(푸시를 받아 알림을 띄우고 「받음」을 알린다)
 *  - 서버 API      : GET /api/vapid-public-key · /api/admin/web-push-test/devices|register|unregister|send (routes/push.js → services/web_push_test.js)
 *  - 마크업        : index2.html #web-push-test-card(설정 창 「관심해역」 탭 맨 위) · #web-push-test-admin-panel(직접 발송 탭 — alert_push.js 가 만든다)
 *  - 나를 쓰는 곳  : js/settings/settings.js openSettingsModal → initSettingsCard · js/push/alert_push.js 직접 발송 탭 → renderAdminPanel
 * [로드 순서] js/admin/admin.js 다음 · js/push/alert_push.js 이전 — 순서 변경 금지
 * ============================================================================
 * [왜 있나 — 사용자 확정 2026-12-06]
 *   사용자 원문: 「아직 모바일 웹으로 접속한 사용자에게 푸시 구독버튼을 제공하지는 말고 모바일 웹 관리자 권한으로 접속한 자에게만
 *   설정에서 웹 푸시 구독이 나오도록 하고 싶어. 테스트를 위해서.」 · 「각 접속경로별 웹 푸시를 구독한 관리자 기기대상 푸시보내기를 테스트」
 *   접속 경로(크롬·삼성 인터넷·아이폰 홈 화면 아이콘·네이버 앱·다음 앱)마다 되는지 안 되는지를 관리자가 직접 본다.
 *   그래서 카드 맨 위에 「이 브라우저가 무엇을 지원하는지」를 그대로 적는다 — 안 되는 경로에서는 왜 안 되는지가 보여야 한다.
 * [진단 — 2026-12-07 추가] 사용자 지시 원문: 「진단기능 추가해」. 첫 실기기 시험(삼성 브라우저)에서 「허용」을 눌러 구독이 됐는데
 *   알림 권한이 「아직 묻지 않음」으로 읽히고, 시험 푸시가 간 직후 구독이 사라졌다. 휴대폰 안에서 벌어지는 일을 화면만으로 가려내도록
 *   ①권한을 세 방법으로 읽어 나란히 ②서비스워커 상태 ③「바로 알림 띄워 보기」(서버 없이 알림 표시만) ④사라진 구독 표시를 카드에 둔다.
 * [안드로이드 제외 — 사용자 결정 2026-12-11] 사용자 원문: 「안드로이드 폰의 경우 웹 푸시 구독 기능을 넣지 않는것으로 결정. 반드시 앱을 통해서
 *   하도록하고. - 관련 코드 삭제 요망」. 안드로이드 브라우저에서는 카드에 「앱으로 받습니다」 안내만 보이고 구독·발송·진단을 내지 않는다
 *   (전에 만든 구독이 남아 있으면 「구독 해지」만). 까닭·실기기 결과는 web_push.guide.md 「안드로이드는 왜 뺐나」.
 * [관리자 확인] 저장된 관리자 열쇠가 없으면 서버에 묻지도 않는다. 있으면 서버가 유효하다고 답할 때만 카드를 보인다(만료된 열쇠 = 숨김).
 *   서버 창구도 전부 관리자 열쇠를 요구하므로, 화면을 고쳐 버튼을 드러내도 등록·발송은 되지 않는다.
 */
(function (root) {
    'use strict';

    var ADMIN_TOKEN_KEY = 'seagnal_admin_token';   // js/admin/admin.js 와 같은 이름
    var API = '/api/admin/web-push-test';
    // 서비스워커가 준비되기를 기다리는 한도(ms).
    //   없으면: 서비스워커 등록이 막힌 브라우저(앱 안 간이 브라우저 등)에서 「구독」을 누르면 아무 말 없이 영영 멈춰 있다 — 왜 안 되는지를 알 수 없다.
    var SW_READY_TIMEOUT_MS = 10000;
    // 구독 요청이 이만큼 걸리면 「오래 걸린다」고 알린다(ms) — 요청을 끊지는 않는다.
    //   없으면: 푸시 서비스에 연결하지 못하는 브라우저에서 「구독을 만드는 중…」만 보인 채 이유를 알 수 없다(작업 컴퓨터의 시험 브라우저에서 실제로 그랬다).
    var SUBSCRIBE_SLOW_MS = 20000;

    // 예약 시각(또는 요청 시각)에서 이만큼 지나도록 결과가 안 적혔으면 「결과 기록이 없다」고 말한다(ms).
    //   없으면: 서버가 예약을 들고 있다가 다시 켜진 경우 목록이 영영 「30초 뒤에 보냅니다」라고 말한다. 0 이면: 막 보내고 있는 몇 초 동안 기록이 없다고 잘못 말한다.
    var RESULT_GRACE_MS = 15000;

    // 이 브라우저가 마지막으로 갖고 있던 구독 주소를 적어 두는 저장 이름 — 「이 화면에서 해지하지 않았는데 구독이 사라졌다」를 알아보려는 것.
    //   페이지를 닫았다 열어도 남아야 한다(「○초 뒤」를 누르고 브라우저를 끈 시험 뒤에도 보여야 하므로 localStorage).
    var SEEN_KEY = 'wpt_seen_endpoint';
    var LOCAL_TAG = 'wpt-local';   // 「바로 알림 띄워 보기」가 띄우는 알림의 이름표(같은 이름표끼리는 하나로 바뀐다)

    var _lastAsk = null;   // 이 페이지에서 알림 권한을 물었을 때 브라우저가 돌려준 답(안 물었으면 null)
    var _seq = 0;          // 설정 창을 연달아 열 때 늦게 온 옛 응답이 새 화면을 덮지 않게
    var _vapidKey = null;  // 서버 공개 열쇠(카드를 그릴 때 미리 받아 둔다 — 누른 뒤 할 일을 줄인다)

    // ── 순수 함수(검사: local_server/scripts/test_web_push_test.js) ─────────────

    /** 아이폰·아이패드 계열인가. 예: isIos('Mozilla/5.0 (iPhone; …)') → true
     * @param {string} ua @returns {boolean} [연계] ← detectPath / renderCard(홈 화면 안내를 보일지) */
    function isIos(ua) { return /iPhone|iPad|iPod/i.test(String(ua || '')); }

    /** 안드로이드 휴대폰·태블릿의 브라우저인가. 예: isAndroid('Mozilla/5.0 (Linux; Android 14; …) Chrome/131 …') → true
     * @param {string} ua @returns {boolean} [연계] ← renderCard(구독을 내지 않고 앱 안내만 보인다) / detectPath
     *   사용자 결정 원문(2026-12-11): 「안드로이드 폰의 경우 웹 푸시 구독 기능을 넣지 않는것으로 결정. 반드시 앱을 통해서 하도록하고.」 */
    function isAndroid(ua) { return /Android/i.test(String(ua || '')); }

    /**
     * 접속 경로 이름을 추정한다 — 시험 기기 목록에서 어느 브라우저인지 알아보기 위한 이름표(판정에는 쓰지 않는다).
     * 예: detectPath('… iPhone … Version/17.4 Mobile/15E148 Safari/604.1', true) → '사파리(아이폰) · 홈 화면 아이콘'
     *     detectPath('… Windows NT 10.0 … Chrome/131 Safari/537.36', false) → '크롬(PC)'
     * @param {string} ua - navigator.userAgent  @param {boolean} standalone - 홈 화면 아이콘으로 열었나
     * @returns {string}
     * [연계] ← subscribe(서버에 이름표로 보낸다) / renderCard
     *   순서가 중요하다 — 앱 안 브라우저·엣지도 UA 에 Chrome·Safari 를 함께 적는다. 좁은 이름부터 본다.
     *   안드로이드 전용 판별(삼성 인터넷 · 이름 없는 앱 안 화면)은 2026-12-11 에 지웠다 — 안드로이드는 구독을 받지 않는다(isAndroid).
     *   UA 글자만으로 추정한 이름이다(틀릴 수 있다) — 목록에는 UA 원문도 함께 보인다.
     */
    function detectPath(ua, standalone) {
        var u = String(ua || '');
        var rules = [
            [/NAVER\(inapp/i, '네이버 앱'], [/DaumApps/i, '다음 앱'], [/KAKAOTALK/i, '카카오톡'],
            [/Whale\//i, '네이버 웨일'], [/EdgA|EdgiOS|Edg\//i, '엣지'],
            [/CriOS/i, '크롬'], [/FxiOS|Firefox/i, '파이어폭스'], [/Chrome\//i, '크롬'], [/Safari\//i, '사파리']
        ];
        var name = '알 수 없는 브라우저';
        for (var i = 0; i < rules.length; i++) { if (rules[i][0].test(u)) { name = rules[i][1]; break; } }
        // 아이폰에서 UA 에 Safari 글자가 없는 꼴 — 홈 화면 아이콘으로 연 화면이면 사파리, 아니면 다른 앱이 띄운 화면이다.
        if (name === '알 수 없는 브라우저' && isIos(u) && /AppleWebKit/i.test(u)) name = standalone ? '사파리' : '앱 안 브라우저';
        var os = isIos(u) ? '아이폰' : (isAndroid(u) ? '안드로이드' : 'PC');
        return name + '(' + os + ')' + (standalone ? ' · 홈 화면 아이콘' : '');
    }

    /**
     * 서버 공개 열쇠(글자)를 브라우저 구독 함수가 받는 바이트 묶음으로 바꾼다.
     * 예: urlBase64ToUint8Array('AQID') → Uint8Array [1, 2, 3]
     * @param {string} base64 - URL 용 base64(- _ 사용, = 생략)  @returns {Uint8Array}
     * [연계] ← subscribe → pushManager.subscribe 의 applicationServerKey
     */
    function urlBase64ToUint8Array(base64) {
        var b = String(base64).replace(/-/g, '+').replace(/_/g, '/');
        while (b.length % 4) b += '=';
        var raw = root.atob(b), out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }

    /** KST 시:분:초. 예: kst(0) → '09:00:00' @param {number} ms @returns {string} [연계] ← describeLastSend / 목록 */
    function kst(ms) {
        return ms ? new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(11, 19) : '';
    }
    /** KST 월-일 시:분. 예: kstDay(0) → '01-01 09:00' [연계] ← 목록의 등록 시각 */
    function kstDay(ms) {
        return ms ? new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(5, 16).replace('T', ' ') : '';
    }

    /**
     * 「마지막 발송」 한 건을 사람이 읽는 한 줄로 바꾼다.
     * 예: describeLastSend({sentAt:t, ok:true, ackAt:t2}) → '12:50:03 보냄 → 12:50:04 기기가 받음'
     *     describeLastSend({sentAt:t, ok:false, code:410, dead:true}) → '12:50:03 실패 — 구독 주소가 끊겼습니다(410). 다시 구독해야 합니다'
     *     describeLastSend({requestedAt:t, scheduled:true, delaySec:30, ok:null}, t+10분) → '12:50:03 요청(30초 뒤 예약) — 결과 기록이 없습니다 …'
     * @param {object|null} ls - 서버 services/web_push_test.js 의 lastSend
     * @param {number} [now] - 서버 시각(ms, /devices 응답의 serverNow). 주면 「예약 시각이 지났는데 결과가 없다」를 가려 말한다
     * @returns {string}
     * [연계] ← renderCard / renderAdminPanel. 「보냄」 = 푸시 서비스가 접수했다는 뜻이고, 「받음」 = 그 기기의 sw.js 가 알림을 띄우며 알려 온 것이다.
     *   「받음」은 보냄 결과와 따로 온다 — 결과가 실패·미기록이어도 기기가 받았다고 알려 왔으면 그대로 말한다(재시도 중 응답만 잃은 경우 등).
     */
    function describeLastSend(ls, now) {
        if (!ls) return '아직 보낸 적 없음';
        var got = ls.ackAt ? kst(ls.ackAt) + ' 기기가 받음' : '';
        if (ls.ok === null || ls.ok === undefined) {
            var due = (ls.requestedAt || 0) + (ls.scheduled ? (ls.delaySec || 0) * 1000 : 0);
            var head, asked = kst(ls.requestedAt) + ' 요청' + (ls.scheduled ? '(' + ls.delaySec + '초 뒤 예약)' : '');
            if (now && now > due + RESULT_GRACE_MS) {
                head = asked + ' — 결과 기록이 없습니다(보내는 데 오래 걸리고 있거나, 그 사이 서버가 다시 켜졌을 수 있습니다). 새로고침해도 그대로면 다시 보내 보세요';
            } else if (ls.scheduled && now && now >= due) {
                head = asked + ' — 보내는 중';   // 예약 시각은 지났다 — 「○초 뒤에 보냅니다」는 이제 사실이 아니다
            } else {
                head = ls.scheduled ? kst(ls.requestedAt) + ' 요청 — ' + ls.delaySec + '초 뒤에 보냅니다' : kst(ls.requestedAt) + ' 보내는 중';
            }
            return head + (got ? ' → ' + got : '');
        }
        if (ls.ok) return kst(ls.sentAt) + ' 보냄 → ' + (got || '아직 「받음」 기록 없음');
        var why;
        if (ls.dead) why = '구독 주소가 끊겼습니다(' + ls.code + '). 다시 구독해야 합니다';
        else if (ls.code === 401 || ls.code === 403) why = '푸시 서비스가 서버 열쇠를 거절했습니다(' + ls.code + ')';
        else if (ls.code === 413) why = '내용이 너무 큽니다(413)';
        else if (ls.code === 429) why = '너무 자주 보냈습니다(429)';
        else if (!ls.code) why = '푸시 서비스에 보내지 못했습니다(응답 코드 없음 — 연결 실패 또는 구독 정보 오류)';
        else why = '푸시 서비스 응답 ' + ls.code;
        return kst(ls.sentAt) + ' 실패 — ' + why + (got ? ' → 그런데 ' + got : '');
    }

    /**
     * 알림 권한을 세 방법으로 읽은 값을 한 줄로 적고, 이상하면 경고를 붙인다.
     * 예: describeDiag({notif:'default', query:'granted', push:'prompt'}, 'granted', true)
     *     → { text: '알림 안 물음(default) · 조회 허용(granted) · 푸시 안 물음(prompt) · 방금 물은 답 허용(granted) — ⚠구독은 있는데 …', bad: true }
     * @param {{notif:?string, query:?string, push:?string}} d - readDiag 의 결과(못 읽은 값은 null)
     * @param {?string} lastAsk - 이 페이지에서 권한을 물었을 때 브라우저가 돌려준 답(안 물었으면 null)
     * @param {boolean} hasSub - 이 브라우저에 구독이 있나
     * @returns {{text:string, bad:boolean}}
     * [연계] ← renderCard 의 「권한 자세히」 줄.
     *   왜 세 가지인가 — 2026-12-07 삼성 브라우저에서 권한을 물으면 granted 라고 답하는데 Notification.permission 은 default 였다.
     *   브라우저 안의 어느 값이 어긋나는지 한 화면(캡처 한 장)으로 보려는 것이다. 브라우저가 준 원래 값도 괄호에 그대로 둔다.
     *   왜 경고하나 — 크로미움 계열은 푸시가 도착했을 때 그 사이트 권한이 「허용」이 아니면 알림을 띄우지 않고 구독을 지운다
     *   (chrome/browser/push_messaging/push_messaging_service_impl.cc — PERMISSION_DENIED → 구독 해지, 2026-12-07 확인).
     */
    function describeDiag(d, lastAsk, hasSub) {
        d = d || {};
        var KO = { granted: '허용', denied: '차단', 'default': '안 물음', prompt: '안 물음' };
        var say = function (v) { return v == null ? '읽을 수 없음' : (KO[v] ? KO[v] + '(' + v + ')' : String(v)); };
        var text = '알림 ' + say(d.notif) + ' · 조회 ' + say(d.query) + ' · 푸시 ' + say(d.push) + (lastAsk ? ' · 방금 물은 답 ' + say(lastAsk) : '');
        // 판정은 **읽은 값**(granted·denied·default·prompt)만으로 한다 — 「읽기 실패(…)」나 못 읽은 값(null)은 어긋난 것이 아니라 모르는 것이다.
        var kinds = {};
        [d.notif, d.query, d.push].forEach(function (v) { if (KO[v]) kinds[KO[v]] = true; });
        var names = Object.keys(kinds);
        var notAllowed = hasSub && names.length > 0 && !(names.length === 1 && names[0] === '허용');
        var differ = names.length > 1;
        if (notAllowed) text += ' — ⚠구독은 있는데 권한이 「허용」으로 읽히지 않습니다. 이 상태에서 푸시가 오면 브라우저가 알림을 띄우지 않고 구독을 지울 수 있습니다';
        else if (differ) text += ' — ⚠읽는 방법마다 값이 다릅니다';
        return { text: text, bad: notAllowed || differ };
    }

    /** 화면에 넣을 글자의 꺾쇠·따옴표를 무해하게 바꾼다. 예: esc('<b>') → '&lt;b&gt;' [연계] ← 카드·표(서버에서 온 이름표·UA 를 그대로 넣지 않는다) */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // ── 브라우저 상태 ────────────────────────────────────────────────────────

    /** 저장된 관리자 로그인 열쇠(없으면 null). [연계] ← initSettingsCard / api — js/admin/admin.js 가 저장한다 */
    function getAdminToken() {
        try {
            return (root.localStorage && root.localStorage.getItem(ADMIN_TOKEN_KEY)) ||
                (root.sessionStorage && root.sessionStorage.getItem(ADMIN_TOKEN_KEY)) || null;
        } catch (_) { return null; }
    }
    /** 앱(안드로이드 패키지) 안인가 — 앱은 FCM 으로 받으므로 이 카드를 보이지 않는다. [연계] ← initSettingsCard */
    function isNative() {
        return !!(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform());
    }
    /** 홈 화면 아이콘으로 열었나. [연계] ← detectPath 호출처 / renderCard */
    function isStandalone() {
        try {
            return !!((root.matchMedia && root.matchMedia('(display-mode: standalone)').matches) || (root.navigator && root.navigator.standalone === true));
        } catch (_) { return false; }
    }
    /** 이 브라우저가 웹 푸시에 필요한 세 가지를 갖췄나. 예: {sw:true, push:false, notif:true}
     * [연계] ← renderCard(진단 줄) / subscribe */
    function support() {
        return {
            sw: !!(root.navigator && 'serviceWorker' in root.navigator),
            push: 'PushManager' in root,
            notif: 'Notification' in root
        };
    }
    /** 이 브라우저의 지금 구독(없거나 지원하지 않으면 null). [연계] ← initSettingsCard / unsubscribe */
    async function currentSubscription() {
        try {
            var s = support();
            if (!s.sw || !s.push) return null;
            var reg = await root.navigator.serviceWorker.getRegistration();
            return reg ? await reg.pushManager.getSubscription() : null;
        } catch (e) {
            console.warn('[웹 푸시 시험] 구독 상태를 읽지 못했다:', e && e.message);
            return null;
        }
    }

    /** 마지막으로 본 구독 주소를 읽는다(없으면 null). [연계] ← readSub */
    function getSeen() { try { return (root.localStorage && root.localStorage.getItem(SEEN_KEY)) || null; } catch (_) { return null; } }
    /** 마지막으로 본 구독 주소를 적거나(주소) 지운다(null). [연계] ← readSub(적기) / unsubscribe(지우기) */
    function setSeen(endpoint) {
        try {
            if (!root.localStorage) return;
            if (endpoint) root.localStorage.setItem(SEEN_KEY, endpoint); else root.localStorage.removeItem(SEEN_KEY);
        } catch (_) { /* 저장이 막힌 브라우저 — 「사라졌다」 표시만 못 한다 */ }
    }
    /**
     * 지금 구독과, 「조금 전까지 있었는데 지금은 보이지 않는 구독 주소」를 함께 읽는다.
     * 예: 구독 있음 → {sub, lost:null} · 이 화면에서 해지하지 않았는데 없어짐 → {sub:null, lost:'https://fcm…'} · 원래 없음 → {sub:null, lost:null}
     * @returns {Promise<{sub:PushSubscription|null, lost:string|null}>}
     * [연계] ← initSettingsCard / refresh → fetchDevices(사라진 구독의 마지막 발송 결과를 찾는다) · renderCard
     *   왜: 실기기 시험에서 발송 직후 카드가 말없이 「구독 안 됨」으로 돌아가 무슨 일이 있었는지 알 수 없었다.
     *   ★「못 읽은 것」은 사라진 것이 아니다 — 푸시 기능이 없는 화면이거나 읽다가 오류가 나면 lost 를 말하지 않는다.
     *   ★여기서는 주소를 적지 않는다 — 관리자인지 서버가 확인해 준 뒤에 부르는 쪽이 적는다(rememberSub). 만료된 열쇠가 남은 브라우저에 흔적을 남기지 않는다.
     */
    async function readSub() {
        var s = support();
        if (!s.sw || !s.push) return { sub: null, lost: null };
        try {
            var reg = await root.navigator.serviceWorker.getRegistration();
            var sub = reg ? await reg.pushManager.getSubscription() : null;
            return sub ? { sub: sub, lost: null } : { sub: null, lost: getSeen() };
        } catch (e) {
            console.warn('[웹 푸시 시험] 구독 상태를 읽지 못했다:', e && e.message);
            return { sub: null, lost: null };
        }
    }
    /**
     * 서버가 관리자임을 확인해 준 뒤 — 지금 구독 주소를 적어 두고, 「사라진 구독」이 서버 시험 명단에도 없으면 그 표시를 거둔다.
     * 예: rememberSub({sub, lost:null}, st) → 주소 적음, null 반환 · rememberSub({sub:null, lost:'https://…'}, 명단에 그 줄 없음) → 적어 둔 주소 지움, null 반환
     * @param {{sub:PushSubscription|null, lost:string|null}} cur - readSub 의 결과  @param {{devices:object[]}} st - 서버 명단
     * @returns {string|null} 화면에 「사라졌다」고 보일 주소(없으면 null)
     * [연계] ← initSettingsCard / refresh → renderCard 의 lost
     *   명단에 그 줄이 없으면 관리자가 [삭제]로 정리한 것이다 — 보일 발송 결과도 없으니 경고를 영영 남기지 않는다.
     */
    function rememberSub(cur, st) {
        if (cur.sub) { setSeen(cur.sub.endpoint); return null; }
        if (!cur.lost) return null;
        if ((st.devices || []).some(function (d) { return d.isThis; })) return cur.lost;
        setSeen(null);
        return null;
    }
    /**
     * 알림 권한을 세 방법으로 읽고 서비스워커 상태를 본다 — 못 읽은 값은 null(또는 「읽기 실패(오류 이름)」).
     * 예: {notif:'default', query:'granted', push:'prompt', sw:'켜짐(activated)'}
     * @returns {Promise<{notif:?string, query:?string, push:?string, sw:string}>}
     * [연계] ← initSettingsCard / refresh → renderCard → describeDiag
     *   notif = Notification.permission · query = navigator.permissions.query({name:'notifications'}) · push = pushManager.permissionState
     */
    async function readDiag() {
        var d = { notif: null, query: null, push: null, sw: '지원하지 않음' };
        var nav = root.navigator || {};
        // 못 읽은 까닭은 카드 줄에 적고(읽기 실패(오류 이름)) 콘솔에도 남긴다 — 말없이 삼키지 않는다.
        var failText = function (e) { return '읽기 실패(' + (e && e.name) + ')'; };
        try { if ('Notification' in root) d.notif = root.Notification.permission; } catch (e) { console.warn('[웹 푸시 시험] 알림 권한 읽기 실패:', e && e.message); d.notif = failText(e); }
        try { if (nav.permissions && nav.permissions.query) d.query = (await nav.permissions.query({ name: 'notifications' })).state; } catch (e) { console.warn('[웹 푸시 시험] 권한 조회 읽기 실패:', e && e.message); d.query = failText(e); }
        if (!('serviceWorker' in nav)) return d;
        var reg = null;
        try { reg = await nav.serviceWorker.getRegistration(); } catch (e) { console.warn('[웹 푸시 시험] 서비스워커 읽기 실패:', e && e.message); d.sw = failText(e); return d; }
        d.sw = !reg ? '등록 안 됨' : reg.active ? '켜짐(' + reg.active.state + ')' : (reg.installing || reg.waiting) ? '설치 중' : '멈춤';
        try { if (reg && reg.pushManager && reg.pushManager.permissionState) d.push = await reg.pushManager.permissionState({ userVisibleOnly: true }); } catch (e) { console.warn('[웹 푸시 시험] 푸시 권한 읽기 실패:', e && e.message); d.push = failText(e); }
        return d;
    }
    /** 서비스워커가 준비되기를 기다린다(한도 SW_READY_TIMEOUT_MS — 넘으면 까닭을 적은 오류). [연계] ← subscribe / localNotify */
    function swReady() {
        return Promise.race([
            root.navigator.serviceWorker.ready,
            new Promise(function (_, reject) { root.setTimeout(function () { reject(new Error('서비스워커가 ' + (SW_READY_TIMEOUT_MS / 1000) + '초 안에 준비되지 않았습니다')); }, SW_READY_TIMEOUT_MS); })
        ]);
    }

    // ── 서버 ────────────────────────────────────────────────────────────────

    /** 관리자 창구를 부른다(관리자 열쇠를 싣는다). @returns {Promise<{status:number, body:object|null}>}
     * [연계] ← 아래 모든 서버 호출. js/admin/admin.js 의 fetch 래퍼도 같은 열쇠를 붙이고, 401 이면 열쇠를 지운다 */
    async function api(pathName, body) {
        var headers = { 'X-Admin-Token': getAdminToken() || '' };
        var init = { headers: headers, cache: 'no-store' };
        if (body !== undefined) { init.method = 'POST'; headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
        var res = await root.fetch(API + pathName, init);
        var j = null;
        try { j = await res.json(); } catch (e) { console.warn('[웹 푸시 시험] 응답 본문이 JSON 이 아니다 — 상태 코드로만 판단한다:', pathName, res.status); }
        return { status: res.status, body: j };
    }
    /** 시험 기기 명단을 받는다. 관리자가 아니거나(401) 못 받으면 null. [연계] ← initSettingsCard / refresh / renderAdminPanel */
    async function fetchDevices(thisEndpoint) {
        try {
            var r = await api('/devices' + (thisEndpoint ? '?endpoint=' + encodeURIComponent(thisEndpoint) : ''));
            if (r.status === 200 && r.body && r.body.ok) return r.body;
            if (r.status !== 401) console.warn('[웹 푸시 시험] 명단 응답 이상:', r.status);
        } catch (e) {
            console.warn('[웹 푸시 시험] 명단을 받지 못했다:', e && e.message);
        }
        return null;
    }
    /** 서버 공개 열쇠를 받는다(한 번 받으면 기억). 못 받으면 null. [연계] ← initSettingsCard(미리) / subscribe */
    async function getVapidKey() {
        if (_vapidKey) return _vapidKey;
        try {
            var res = await root.fetch('/api/vapid-public-key', { cache: 'no-store' });
            var j = await res.json();
            if (res.ok && j && j.publicKey) _vapidKey = j.publicKey;
        } catch (e) {
            console.warn('[웹 푸시 시험] 서버 공개 열쇠를 받지 못했다:', e && e.message);
        }
        return _vapidKey;
    }

    // ── 설정 창 카드 ─────────────────────────────────────────────────────────

    var NO_LIST = '시험 기기 명단을 받지 못했습니다 — 관리자 로그인이 풀렸거나 서버에 닿지 못했습니다. 관리자로 다시 로그인해 주세요.';
    var BTN = 'padding:9px 12px;border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:700;border:1px solid ';

    /**
     * 설정 창을 열 때 부른다 — 앱이 아니고, 관리자 열쇠가 서버에서 유효할 때만 카드를 그려 보인다.
     * 예: 일반 사용자(열쇠 없음) → 서버에 묻지 않고 숨김 · 관리자 + 크롬 → 카드 표시
     * [연계] ← js/settings/settings.js openSettingsModal / → fetchDevices(관리자 확인을 겸한다) · renderCard
     */
    async function initSettingsCard() {
        var box = root.document && root.document.getElementById('web-push-test-card');
        if (!box) return;
        var seq = ++_seq;
        box.__wptBusy = false;   // 설정 창을 다시 열면 멈춰 있던 동작(끝나지 않는 권한 창·구독 요청 등)의 잠금을 푼다 — 안 풀면 페이지를 새로 열 때까지 버튼이 죽는다
        box.hidden = true;
        box.innerHTML = '';
        if (isNative() || !getAdminToken()) return;
        var cur = await readSub();
        var st = await fetchDevices((cur.sub && cur.sub.endpoint) || cur.lost);
        if (seq !== _seq || !st) return;
        var diag = await readDiag();
        if (seq !== _seq) return;
        getVapidKey();
        renderCard(box, cur.sub, st, '', diag, rememberSub(cur, st));
        box.hidden = false;
    }

    /** 카드를 지금 상태로 다시 그린다(안내 문구 msg 를 함께). [연계] ← subscribe / unsubscribe / sendTest / 예약 뒤 다시 보기 */
    async function refresh(msg) {
        var box = root.document && root.document.getElementById('web-push-test-card');
        if (!box || box.hidden) return;
        var seq = ++_seq;
        var cur = await readSub();
        var st = await fetchDevices((cur.sub && cur.sub.endpoint) || cur.lost);
        var diag = st ? await readDiag() : null;
        if (seq !== _seq) return;
        if (!st) {
            // 말없이 사라지면 방금 한 동작(해지·발송)이 됐는지 알 수 없다 — 버튼 없이 까닭과 직전 문구를 남긴다. 설정 창을 다시 열면 처음부터 다시 확인한다.
            box.innerHTML = '<div style="margin:15px;padding:14px;background:rgba(59,130,246,0.08);border:1px dashed rgba(59,130,246,0.45);border-radius:12px;font-size:0.8rem;color:#fde68a;line-height:1.6;white-space:pre-line;">' +
                '<div style="font-size:0.95rem;color:#93c5fd;font-weight:700;margin-bottom:4px;"><i class="fa-solid fa-flask"></i> 웹 푸시 구독 (관리자 시험)</div>' +
                esc(msg ? msg + '\n' : '') + NO_LIST + ' 그런 다음 설정 창을 다시 열어 주세요.</div>';
            return;
        }
        renderCard(box, cur.sub, st, msg || '', diag, rememberSub(cur, st));
    }

    /** 버튼 동작 하나를 끝날 때까지 혼자 돌린다 — 도는 동안 그 칸의 버튼을 흐리게 잠그고, 그동안 누른 것은 받지 않는다.
     * 예: exclusive(box, subscribe) — 「구독」을 연달아 두 번 눌러도 한 번만 돈다
     * @param {HTMLElement} el - 버튼들이 든 칸(카드 또는 목록)  @param {function():Promise} fn
     * [연계] ← renderCard / renderAdminPanel 의 버튼. fn 을 **누른 그 순간에 바로** 부른다(아이폰 권한 창 — subscribe 주석 참고)
     *   잠금은 칸마다 따로다(el.__wptBusy) — 카드의 동작이 끝나지 않고 있어도 목록의 버튼은 눌려야 한다.
     *   풀 때는 **내가 잠근 버튼만** 푼다 — 동작이 화면을 다시 그렸다면 새 버튼은 그려진 상태(예: 기기 0대라 꺼진 「전체에 보내기」) 그대로 둔다. */
    async function exclusive(el, fn) {
        if (el.__wptBusy) return;
        el.__wptBusy = true;
        var locked = [];
        el.querySelectorAll('button[data-wpt]').forEach(function (b) { if (!b.disabled) { b.disabled = true; b.style.opacity = '0.5'; locked.push(b); } });
        try { await fn(); } finally {
            el.__wptBusy = false;
            locked.forEach(function (b) { b.disabled = false; b.style.opacity = ''; });
        }
    }

    /**
     * 카드 내용을 그린다 — 진단 줄 · 구독 상태 · 버튼 · 마지막 발송 결과.
     * @param {HTMLElement} box @param {PushSubscription|null} sub @param {{devices:object[], vapidReady:boolean}} st @param {string} msg
     * @param {object} [diag] - readDiag 의 결과(권한 세 값·서비스워커)  @param {?string} [lost] - 조금 전까지 있었는데 지금은 보이지 않는 구독 주소(readSub)
     * [연계] ← initSettingsCard / refresh
     *   lost 가 있으면 st.devices 의 isThis 는 「사라진 구독」의 줄이다 — 그 마지막 발송 결과는 보이되, 발송 버튼은 내지 않는다(보낼 구독이 없다).
     *   ★안드로이드는 구독·발송·진단을 내지 않고 앱 안내만 보인다(isAndroid). 전에 만든 구독이 남아 있으면 「구독 해지」만 낸다 — 안 내면 지울 길이 없다.
     */
    function renderCard(box, sub, st, msg, diag, lost) {
        var ua = root.navigator.userAgent || '';
        if (isAndroid(ua)) {
            box.innerHTML = '<div style="margin:15px;padding:14px;background:rgba(59,130,246,0.08);border:1px dashed rgba(59,130,246,0.45);border-radius:12px;">' +
                '<div style="font-size:0.95rem;color:#93c5fd;font-weight:700;margin-bottom:4px;"><i class="fa-solid fa-flask"></i> 웹 푸시 구독 (관리자 시험)</div>' +
                '<div style="font-size:0.8rem;color:#e2e8f0;line-height:1.6;">안드로이드에서는 웹 푸시 구독을 제공하지 않습니다. 알림은 「바다:그 날」 앱으로 받습니다.' +
                (sub ? ' 이 브라우저에는 전에 만든 시험 구독이 남아 있습니다 — 아래 버튼으로 해지해 주세요.' : '') + '</div>' +
                (sub ? '<div style="margin-top:12px;"><button type="button" data-wpt="unsubscribe" style="' + BTN + 'rgba(239,68,68,0.5);background:rgba(239,68,68,0.12);color:#fca5a5;">구독 해지</button></div>' : '') +
                '<div data-wpt="msg" style="font-size:0.8rem;color:#fde68a;margin-top:8px;line-height:1.5;white-space:pre-line;">' + esc(msg) + '</div></div>';
            box.querySelectorAll('button[data-wpt]').forEach(function (b) { b.addEventListener('click', function () { exclusive(box, unsubscribe); }); });
            return;
        }
        var standalone = isStandalone();
        var s = support();
        var perm = s.notif ? root.Notification.permission : null;
        var permText = perm === 'granted' ? '허용됨' : perm === 'denied' ? '차단됨 — 브라우저(또는 휴대폰) 설정에서 풀어야 합니다' : perm === 'default' ? '아직 묻지 않음' : '알 수 없음';
        var supported = s.sw && s.push && s.notif;
        var mine = (st.devices || []).filter(function (d) { return d.isThis; })[0] || null;
        var dd = describeDiag(diag, _lastAsk, !!sub);
        var row = function (k, v, bad) {
            return '<div style="display:flex;gap:8px;font-size:0.8rem;line-height:1.6;"><span style="color:#94a3b8;flex:0 0 96px;">' + k + '</span><span style="color:' + (bad ? '#fca5a5' : '#e2e8f0') + ';flex:1;">' + v + '</span></div>';
        };
        var h = '<div style="margin:15px;padding:14px;background:rgba(59,130,246,0.08);border:1px dashed rgba(59,130,246,0.45);border-radius:12px;">' +
            '<div style="font-size:0.95rem;color:#93c5fd;font-weight:700;margin-bottom:4px;"><i class="fa-solid fa-flask"></i> 웹 푸시 구독 (관리자 시험)</div>' +
            '<div style="font-size:0.74rem;color:#94a3b8;line-height:1.5;margin-bottom:10px;">관리자에게만 보입니다. 여기서 구독한 브라우저는 시험 명단에만 들어가고, 실제 특보 푸시는 받지 않습니다.</div>' +
            row('접속 경로', esc(detectPath(ua, standalone))) +
            // [5단계 2026-12-12] 아이패드는 자기를 맥이라고 알린다 — 실제 기기에서 어떻게 읽히는지 그대로 보인다(js/push/web_push_general.js isIosDevice).
            (root.SeagnalWebPush ? row('기기 판별', (root.SeagnalWebPush.isIosDevice(ua, root.navigator.maxTouchPoints) ? (root.SeagnalWebPush.isIpad(ua, root.navigator.maxTouchPoints) ? '아이패드로 봄' : '아이폰으로 봄') : '아이폰·아이패드 아님') +
                ' · 터치 ' + esc(String(root.navigator.maxTouchPoints)) + '점 · 일반 구독 ' + (root.SeagnalWebPush.active() ? '대상' : '대상 아님')) : '') +
            row('알림 기능', supported ? '지원함' : '지원하지 않음 (서비스워커 ' + (s.sw ? '있음' : '없음') + ' · 푸시 ' + (s.push ? '있음' : '없음') + ' · 알림 ' + (s.notif ? '있음' : '없음') + ')', !supported) +
            row('알림 권한', permText, perm === 'denied') +
            row('권한 자세히', esc(dd.text), dd.bad) +
            row('서비스워커', esc((diag && diag.sw) || '읽을 수 없음')) +
            row('이 브라우저', sub ? (mine ? '구독됨 · 시험 명단에 있음' : '구독돼 있으나 시험 명단에 없음 — 아래 「구독」을 누르면 다시 넣습니다')
                : (lost ? '구독 안 됨 — 조금 전까지 있던 구독이 보이지 않습니다. 이 화면에서 해지하지 않았다면 브라우저 쪽에서 없어진 것입니다(푸시를 버리며 지웠거나, 사이트 알림·데이터가 지워진 경우)' : '구독 안 됨'), (!!sub && !mine) || (!sub && !!lost)) +
            (st.vapidReady ? '' : row('서버 열쇠', '서버에 웹 푸시 열쇠가 설정돼 있지 않습니다 — 발송이 되지 않습니다', true)) +
            (mine ? row(sub ? '마지막 발송' : '사라진 구독의 마지막 발송', esc(describeLastSend(mine.lastSend, st.serverNow)), !!(mine.lastSend && mine.lastSend.ok === false)) : '');
        if (isIos(ua) && !standalone) {
            h += '<div style="margin-top:8px;padding:8px 10px;background:rgba(250,204,21,0.08);border-radius:8px;font-size:0.76rem;color:#fde68a;line-height:1.5;">아이폰은 사파리의 공유 버튼 → 「홈 화면에 추가」로 만든 아이콘으로 열어야 웹 푸시가 됩니다. 그 아이콘으로 연 화면에서 관리자 로그인이 풀려 있으면 다시 로그인한 뒤 이 카드를 여세요.</div>';
        }
        h += '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">';
        if (!sub || !mine) h += '<button type="button" data-wpt="subscribe" style="' + BTN + 'rgba(59,130,246,0.6);background:#3b82f6;color:#fff;">웹 푸시 구독</button>';
        if (sub) h += '<button type="button" data-wpt="unsubscribe" style="' + BTN + 'rgba(239,68,68,0.5);background:rgba(239,68,68,0.12);color:#fca5a5;">구독 해지</button>';
        if (sub && mine) {
            [[0, '시험 발송'], [10, '10초 뒤'], [30, '30초 뒤'], [60, '60초 뒤']].forEach(function (d) {
                h += '<button type="button" data-wpt="send" data-delay="' + d[0] + '" style="' + BTN + 'rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;">' + d[1] + '</button>';
            });
        }
        var canLocal = s.sw && s.notif;   // 「바로 알림 띄워 보기」는 푸시 기능이 없어도 된다
        if (canLocal) h += '<button type="button" data-wpt="local" style="' + BTN + 'rgba(148,163,184,0.5);background:rgba(148,163,184,0.12);color:#e2e8f0;">바로 알림 띄워 보기</button>';
        if (root.SeagnalBackLog) h += '<button type="button" data-wpt="backlog" style="' + BTN + 'rgba(148,163,184,0.5);background:rgba(148,163,184,0.12);color:#e2e8f0;">뒤로가기 기록 보기</button>';
        h += '</div>';
        if (canLocal) h += '<div style="font-size:0.74rem;color:#94a3b8;margin-top:8px;line-height:1.5;">「바로 알림 띄워 보기」는 서버를 거치지 않고 이 브라우저가 알림을 직접 띄워 보는 시험입니다(구독하지 않아도 됩니다). 알림 권한이 실제로 통하는지를 가릅니다.</div>';
        if (sub && mine) h += '<div style="font-size:0.74rem;color:#94a3b8;margin-top:8px;line-height:1.5;">「○초 뒤」를 누른 다음 이 페이지나 브라우저를 닫으면 꺼진 상태의 수신을 시험할 수 있습니다. 결과는 이 카드를 다시 열거나 관리자 센터 「직접 발송」의 시험 기기 목록에서 봅니다.</div>';
        h += '<div data-wpt="msg" style="font-size:0.8rem;color:#fde68a;margin-top:8px;line-height:1.5;white-space:pre-line;">' + esc(msg) + '</div></div>';
        box.innerHTML = h;
        box.querySelectorAll('button[data-wpt]').forEach(function (b) {
            b.addEventListener('click', function () {
                var kind = b.getAttribute('data-wpt');
                if (kind === 'subscribe') exclusive(box, subscribe);
                else if (kind === 'unsubscribe') exclusive(box, unsubscribe);
                else if (kind === 'send') exclusive(box, function () { return sendTest(Number(b.getAttribute('data-delay')) || 0); });
                else if (kind === 'local') exclusive(box, localNotify);
                else if (kind === 'backlog') { var m = box.querySelector('[data-wpt="msg"]'); if (m) m.textContent = '뒤로가기 기록(최근, 시각은 UTC · h=기록 길이 · T=함정 있음)\n' + root.SeagnalBackLog.text(); }
            });
        });
    }

    /** 카드의 안내 줄만 바꾼다(진행 중 표시). [연계] ← subscribe / unsubscribe / sendTest */
    function setMsg(text) {
        var el = root.document && root.document.querySelector('#web-push-test-card [data-wpt="msg"]');
        if (el) el.textContent = text;
    }

    /**
     * 「웹 푸시 구독」 — 알림 권한을 묻고, 브라우저에서 구독을 만든 뒤, 서버 시험 명단에 넣는다.
     * 예: 권한 허용 → 「구독했습니다 …」 · 권한 차단 → 차단 안내 · 앱 안 브라우저(푸시 없음) → 지원하지 않는다는 안내
     * [연계] ← 카드의 「웹 푸시 구독」 버튼 / → Notification.requestPermission · pushManager.subscribe · 서버 /register
     *   ★권한 요청을 **누른 직후 맨 먼저** 한다 — 아이폰은 사용자가 누른 동작 안에서만 권한 창을 띄운다(다른 일을 기다린 뒤에 부르면 창이 안 뜰 수 있다).
     *   실패하면 브라우저가 준 오류 이름·내용을 그대로 보인다 — 접속 경로마다 왜 안 되는지를 알아내는 것이 이 시험의 목적이다.
     */
    async function subscribe() {
        try {
            var s = support();
            if (!(s.sw && s.push && s.notif)) { setMsg('이 브라우저는 웹 푸시를 지원하지 않습니다(위 「알림 기능」 줄 참고).'); return; }
            setMsg('알림 권한을 확인하는 중…');
            var perm = await root.Notification.requestPermission();
            _lastAsk = perm;
            if (perm !== 'granted') {
                await refresh(perm === 'denied'
                    ? '알림 권한이 차단돼 있습니다. 브라우저(또는 휴대폰) 설정에서 이 사이트의 알림을 허용한 뒤 다시 눌러 주세요.'
                    : '알림 권한을 허용하지 않아 구독하지 않았습니다.');
                return;
            }
            setMsg('구독을 만드는 중…');
            var reg = await swReady();
            var sub = await reg.pushManager.getSubscription();
            if (!sub) {
                var key = await getVapidKey();
                if (!key) { await refresh('서버의 웹 푸시 공개 열쇠를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
                // 브라우저가 푸시 서비스(구글·애플 등)에 연결하지 못하면 이 요청은 끝나지 않는다 — 끊지는 않고, 왜 멈춰 있는지만 알린다.
                var slow = root.setTimeout(function () { setMsg('구독을 만드는 중… ' + (SUBSCRIBE_SLOW_MS / 1000) + '초가 넘었습니다. 이 브라우저가 푸시 서비스에 연결하지 못하고 있을 수 있습니다.'); }, SUBSCRIBE_SLOW_MS);
                try {
                    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
                } finally { root.clearTimeout(slow); }
            }
            var r = await api('/register', { subscription: sub.toJSON(), label: detectPath(root.navigator.userAgent, isStandalone()), ua: root.navigator.userAgent });
            var nowPerm = root.Notification.permission;
            if (r.status === 200 && r.body && r.body.ok) {
                // 물었을 때는 허용이라더니 다시 읽으면 허용이 아닌 브라우저가 있다(2026-12-07 삼성 브라우저) — 그대로 「구독했습니다」라고 하면 왜 알림이 안 오는지 알 수 없다.
                await refresh(nowPerm === 'granted' ? '구독했습니다. 「시험 발송」을 눌러 보세요.'
                    : '구독은 만들어졌지만, 이 브라우저가 지금 알림 권한을 「허용」이라고 알려 주지 않습니다(방금 물었을 때 답: ' + perm + ' · 지금 읽은 값: ' + nowPerm + '). ' +
                      '이 상태로 시험 발송을 하면 알림이 뜨지 않고 구독이 지워질 수 있습니다. 「바로 알림 띄워 보기」를 먼저 눌러 보고, 이 화면을 캡처해 주세요.');
            } else await refresh('브라우저 구독은 됐지만 서버 시험 명단에 넣지 못했습니다: ' + ((r.body && r.body.error) || ('HTTP ' + r.status)));
        } catch (e) {
            console.warn('[웹 푸시 시험] 구독 실패:', e);
            await refresh('구독 실패: ' + (e && e.name ? e.name + ' — ' : '') + (e && e.message));
        }
    }

    /** 「구독 해지」 — 브라우저 구독을 없애고 서버 시험 명단에서도 지운다. [연계] ← 카드의 「구독 해지」 버튼 / → 서버 /unregister */
    async function unsubscribe() {
        try {
            setMsg('해지하는 중…');
            var sub = await currentSubscription();
            if (sub) {
                var endpoint = sub.endpoint;
                // [웹 푸시 3단계 2026-12-12] 이 브라우저 구독은 일반 구독(js/push/web_push_general.js)과 **같은 하나**다 — 일반 구독으로 쓰는 중이면
                //   브라우저 구독은 그대로 두고 시험 명단에서만 뺀다(없애면 실제 특보 알림까지 끊긴다).
                var general = false;
                try { general = root.localStorage.getItem('web_push_subscribed_v1') === '1'; } catch (_) { /* 저장이 막힌 환경 */ }
                if (!general) await sub.unsubscribe();
                setSeen(null);   // 이 화면에서 해지한 것은 「사라진 구독」으로 치지 않는다
                var r = await api('/unregister', { endpoint: endpoint });
                if (!(r.status === 200 && r.body && r.body.ok)) {
                    await refresh('이 브라우저의 구독은 없앴지만 서버 시험 명단에서는 지우지 못했습니다(HTTP ' + r.status + '). 관리자 센터 「직접 발송」의 시험 기기 목록에서 [삭제]로 지워 주세요.');
                    return;
                }
            }
            await refresh(general ? '시험 명단에서 뺐습니다. 이 기기의 실제 알림 구독은 그대로입니다(끄려면 설정 → 푸시 알림).' : '해지했습니다.');
        } catch (e) {
            console.warn('[웹 푸시 시험] 해지 실패:', e);
            await refresh('해지 실패: ' + (e && e.name ? e.name + ' — ' : '') + (e && e.message));
        }
    }

    /**
     * 「바로 알림 띄워 보기」 — 서버·푸시 서비스를 거치지 않고, 이 브라우저의 서비스워커에게 알림 하나를 바로 띄우라고 한다.
     * 예: 권한이 실제로 통함 → 알림창에 「바로 띄운 시험 알림」 + 「오류는 없었습니다(표시 중인 알림 1건)」
     *     권한이 통하지 않음 → 「알림 띄우기 실패: TypeError — No notification permission …」(브라우저가 준 오류 그대로)
     * [연계] ← 카드의 「바로 알림 띄워 보기」 버튼 / → registration.showNotification · getNotifications. 서버를 부르지 않는다.
     *   왜: 시험 푸시가 안 뜰 때 「푸시가 안 온 것」인지 「와도 알림을 못 띄우는 것」인지를 가른다. 구독이 없어도 눌러 볼 수 있다.
     *   권한을 여기서 다시 묻지 않는다 — 지금 상태 그대로에서 되는지를 보는 시험이다.
     *   알림의 data.url 은 sw.js 의 「알림을 눌렀을 때」 처리가 읽는다(없으면 거기서 오류가 난다).
     */
    async function localNotify() {
        try {
            setMsg('알림을 띄우는 중…');
            var reg = await swReady();
            var icon = '/assets/android-launchericon-192-192.png';   // sw.js 의 푸시 알림과 같은 그림
            await reg.showNotification('🔔 바로 띄운 시험 알림', {
                body: kst(Date.now()) + ' · 서버를 거치지 않고 이 브라우저가 직접 띄웠습니다', icon: icon, badge: icon, tag: LOCAL_TAG, data: { url: '/' }
            });
            var count = null;
            try { if (reg.getNotifications) count = (await reg.getNotifications({ tag: LOCAL_TAG })).length; } catch (e) { console.warn('[웹 푸시 시험] 표시 중인 알림을 세지 못했다:', e && e.message); }
            await refresh('알림을 띄우라고 브라우저에 요청했고 오류는 없었습니다' + (count === null ? '' : '(브라우저가 알려 준 표시 중인 알림 ' + count + '건)') + '. 알림창에 「바로 띄운 시험 알림」이 보이는지 확인해 주세요.');
        } catch (e) {
            console.warn('[웹 푸시 시험] 바로 알림 띄우기 실패:', e);
            await refresh('알림 띄우기 실패: ' + (e && e.name ? e.name + ' — ' : '') + (e && e.message) + '\n(알림 권한이 실제로는 허용 상태가 아닐 때 브라우저가 이렇게 거절합니다.)');
        }
    }

    /**
     * 이 브라우저 한 대에 시험 푸시를 보낸다.
     * 예: sendTest(0) → 바로 결과 표시 · sendTest(30) → 「30초 뒤에 보냅니다」 + 34초·42초 뒤 결과 다시 보기
     * @param {number} delaySec - 0·10·30·60
     * [연계] ← 카드의 시험 발송 버튼 / → 서버 /send(이 브라우저의 구독 주소 한 개만 넘긴다)
     */
    async function sendTest(delaySec) {
        try {
            setMsg('보내는 중…');
            var sub = await currentSubscription();
            if (!sub) { await refresh('이 브라우저에 구독이 없습니다. 먼저 「웹 푸시 구독」을 눌러 주세요.'); return; }
            var r = await api('/send', { endpoint: sub.endpoint, delaySec: delaySec });
            var b = r.body || {};
            if (!(r.status === 200 && b.ok)) { await refresh('시험 발송 실패: ' + (b.error || ('HTTP ' + r.status))); return; }
            if (b.scheduled) {
                await refresh(delaySec + '초 뒤에 이 브라우저로 보냅니다. 꺼진 상태를 시험하려면 지금 이 페이지(또는 브라우저)를 닫으세요.');
            } else {
                await refresh('');
            }
            // 「받음」은 알림이 뜬 뒤에야 서버에 적힌다 — 조금 뒤에 두 번 다시 본다(화면이 열려 있을 때만).
            [4000, 12000].forEach(function (ms) {
                root.setTimeout(function () {
                    var box = root.document.getElementById('web-push-test-card');
                    if (box && !box.__wptBusy) refresh('');   // 다른 동작이 도는 중이면 그 진행 문구를 덮지 않는다
                }, delaySec * 1000 + ms);
            });
        } catch (e) {
            console.warn('[웹 푸시 시험] 시험 발송 실패:', e);
            await refresh('시험 발송 실패: ' + (e && e.message));
        }
    }

    // ── 관리자 센터 「직접 발송」 탭의 시험 기기 목록 ────────────────────────────

    /**
     * 시험 기기 목록를 그린다 — 접속 경로 · 등록 시각 · 마지막 발송(보냄·받음) · [보내기] [삭제] + [전체에 보내기].
     * 예: renderAdminPanel(document.getElementById('web-push-test-admin-panel'))
     * @param {HTMLElement} el - 목록을 넣을 칸
     * @param {string} [msg] - 목록 아래 안내 문구
     * [연계] ← js/push/alert_push.js 직접 발송 탭을 그린 직후 / → 서버 /devices·/send·/unregister
     */
    /** 서버 「웹 구독 받기」 스위치 값. @returns {Promise<boolean|null>} 못 읽으면 null [연계] ← renderAdminPanel / → GET /api/web-subscribe-status */
    async function gateStatus() {
        try {
            var res = await root.fetch('/api/web-subscribe-status', { cache: 'no-store' });
            var j = await res.json();
            return res.ok && j ? j.open === true : null;
        } catch (e) { console.warn('[웹 푸시 시험] 공개 스위치를 읽지 못했다:', e && e.message); return null; }
    }
    /** 서버 「웹 구독 받기」 스위치를 바꾼다(관리자 열쇠). @param {boolean} open @returns {Promise<boolean>} 성공 여부 [연계] ← renderAdminPanel / → PUT /api/admin/web-subscribe */
    async function gateSet(open) {
        try {
            var res = await root.fetch('/api/admin/web-subscribe', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': getAdminToken() || '' }, body: JSON.stringify({ open: !!open }) });
            return res.ok;
        } catch (e) { console.warn('[웹 푸시 시험] 공개 스위치를 바꾸지 못했다:', e && e.message); return false; }
    }

    async function renderAdminPanel(el, msg) {
        if (!el) return;
        var sub = await currentSubscription();
        var st = await fetchDevices(sub && sub.endpoint);
        if (!el.isConnected) return;
        if (!st) {
            el.innerHTML = '<div style="padding:12px;border:1px dashed rgba(59,130,246,0.4);border-radius:10px;font-size:0.8rem;color:#fde68a;line-height:1.6;white-space:pre-line;">' +
                '<b style="color:#93c5fd;">웹 푸시 시험 기기</b>\n' + esc(msg ? msg + '\n' : '') + NO_LIST + '</div>';
            return;
        }
        var devs = st.devices || [];
        var small = 'padding:4px 8px;border-radius:6px;cursor:pointer;font-size:0.75rem;font-weight:700;border:1px solid ';
        var h = '<div style="padding:12px;background:rgba(59,130,246,0.06);border:1px dashed rgba(59,130,246,0.4);border-radius:10px;">' +
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
            '<span style="font-size:0.95rem;color:#93c5fd;font-weight:700;"><i class="fa-solid fa-flask" style="margin-right:6px;"></i>웹 푸시 시험 기기 (' + devs.length + '대)</span>' +
            '<select data-wpt="delay" style="margin-left:auto;padding:5px 6px;background:rgba(0,0,0,0.3);color:#e2e8f0;border:1px solid rgba(255,255,255,0.15);border-radius:6px;font-size:0.78rem;">' +
            '<option value="0">바로</option><option value="10">10초 뒤</option><option value="30">30초 뒤</option><option value="60">60초 뒤</option></select>' +
            '<button type="button" data-wpt="send-all"' + (devs.length ? '' : ' disabled') + ' style="' + small + 'rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;">전체에 보내기</button>' +
            '<button type="button" data-wpt="reload" style="' + small + 'rgba(255,255,255,0.2);background:rgba(255,255,255,0.06);color:#cbd5e1;">새로고침</button></div>' +
            '<div style="font-size:0.74rem;color:#94a3b8;line-height:1.5;margin-bottom:8px;">관리자가 브라우저 설정 창에서 구독한 기기만 있습니다(실제 구독자 명단과 다른 명단). 「보냄」은 푸시 서비스가 접수했다는 뜻이고, 「받음」은 그 기기가 알림을 띄우며 알려 온 것입니다. 기기마다 마지막 발송 한 건만 보입니다.' +
            (st.vapidReady ? '' : ' <b style="color:#fca5a5;">서버에 웹 푸시 열쇠가 설정돼 있지 않아 발송이 되지 않습니다.</b>') + '</div>';
        if (!devs.length) {
            h += '<div style="font-size:0.8rem;color:#cbd5e1;">아직 없습니다. 시험할 브라우저에서 관리자로 로그인한 뒤 설정(톱니바퀴) → 「웹 푸시 구독 (관리자 시험)」에서 구독하세요.</div>';
        } else {
            // 휴대폰 폭에서 보는 화면이다 — 가로 표로 그리면 칸이 한 글자 폭으로 눌린다(작업 컴퓨터의 390px 화면에서 확인). 기기마다 한 덩이로 쌓는다.
            devs.forEach(function (d) {
                var bad = !!(d.lastSend && d.lastSend.ok === false);
                h += '<div style="padding:9px 0;border-top:1px solid rgba(255,255,255,0.08);font-size:0.8rem;line-height:1.55;">' +
                    '<div style="color:#e2e8f0;"><b>' + esc(d.label) + '</b>' + (d.isThis ? ' <span style="color:#6ee7b7;">(이 브라우저)</span>' : '') +
                    ' <span style="color:#94a3b8;font-size:0.72rem;">· 등록 ' + esc(kstDay(d.registeredAt)) + '</span></div>' +
                    '<div style="color:#64748b;font-size:0.68rem;word-break:break-all;">' + esc(d.pushHost) + ' · ' + esc(d.ua) + '</div>' +
                    '<div style="margin-top:3px;color:' + (bad ? '#fca5a5' : '#e2e8f0') + ';"><span style="color:#94a3b8;">마지막 발송</span> ' + esc(describeLastSend(d.lastSend, st.serverNow)) + '</div>' +
                    '<div style="margin-top:6px;display:flex;gap:6px;"><button type="button" data-wpt="send-one" data-id="' + esc(d.id) + '" style="' + small + 'rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;">보내기</button>' +
                    '<button type="button" data-wpt="remove" data-id="' + esc(d.id) + '" style="' + small + 'rgba(239,68,68,0.5);background:rgba(239,68,68,0.12);color:#fca5a5;">삭제</button></div></div>';
            });
        }
        h += '<div style="font-size:0.8rem;color:#fde68a;margin-top:8px;line-height:1.5;">' + esc(msg || '') + '</div></div>';
        // [웹 푸시 3단계 2026-12-12] 일반 사용자 웹 구독(아이폰·아이패드 홈 화면 앱) 공개 스위치 — 서버 값 그대로 보이고, 누르면 확인 뒤 바꾼다.
        var gate = await gateStatus();
        h += '<div style="margin-top:10px;padding:12px;border:1px solid rgba(250,204,21,0.35);border-radius:10px;background:rgba(250,204,21,0.05);">' +
            '<div style="font-size:0.9rem;color:#fde68a;font-weight:700;">일반 사용자 웹 구독 받기: ' + (gate === null ? '읽지 못함' : gate ? '<span style="color:#6ee7b7;">켜짐</span>' : '<span style="color:#fca5a5;">꺼짐</span>') + '</div>' +
            '<div style="font-size:0.74rem;color:#94a3b8;line-height:1.5;margin:4px 0 8px;">켜면 아이폰·아이패드 홈 화면 앱의 설정에 「푸시 알림」 탭이 모두에게 보이고, 사파리 탭에는 「홈 화면에 추가」 안내가 나옵니다. 꺼져 있으면 관리자 기기에서만 됩니다.</div>' +
            (gate === null ? '' : '<button type="button" data-wpt="gate" data-open="' + (gate ? '0' : '1') + '" style="' + small + 'rgba(250,204,21,0.5);background:rgba(250,204,21,0.12);color:#fde68a;">' + (gate ? '끄기' : '켜기') + '</button>') + '</div>';
        el.innerHTML = h;
        var delay = function () { var s = el.querySelector('select[data-wpt="delay"]'); return s ? Number(s.value) || 0 : 0; };
        el.querySelectorAll('button[data-wpt]').forEach(function (b) {
            b.addEventListener('click', function () {
                var kind = b.getAttribute('data-wpt'), id = b.getAttribute('data-id');
                var d = delay();   // 목록을 다시 그리기 전에 고른 값을 읽어 둔다
                if (kind === 'reload') exclusive(el, function () { return renderAdminPanel(el, ''); });
                else if (kind === 'send-all') exclusive(el, function () { return adminSend(el, { all: true }, d); });
                else if (kind === 'send-one') exclusive(el, function () { return adminSend(el, { id: id }, d); });
                else if (kind === 'remove') exclusive(el, function () { return adminRemove(el, id); });
                else if (kind === 'gate') {
                    var open = b.getAttribute('data-open') === '1';
                    if (!root.confirm(open ? '일반 사용자에게 웹 구독을 엽니다. 계속할까요?' : '일반 사용자 웹 구독을 닫습니다(새 구독만 막습니다 — 이미 구독한 사람은 계속 받고, 끄기·해역 변경도 됩니다). 계속할까요?')) return;
                    exclusive(el, async function () { var ok = await gateSet(open); return renderAdminPanel(el, ok ? (open ? '웹 구독 받기를 켰습니다.' : '웹 구독 받기를 껐습니다.') : '바꾸지 못했습니다.'); });
                }
            });
        });
    }

    /** 목록에서 시험 푸시를 보낸다(한 대 또는 시험 명단 전체). [연계] ← renderAdminPanel 의 버튼 / → 서버 /send */
    async function adminSend(el, target, delaySec) {
        try {
            var r = await api('/send', Object.assign({ delaySec: delaySec }, target));
            var b = r.body || {};
            if (!(r.status === 200 && b.ok)) { await renderAdminPanel(el, '발송 실패: ' + (b.error || ('HTTP ' + r.status))); return; }
            var done;
            if (b.scheduled) done = delaySec + '초 뒤에 ' + b.count + '대에 보냅니다. 결과는 「새로고침」으로 봅니다.';
            else {
                var rs = b.results || [], failed = rs.filter(function (x) { return !x.ok; }).length;
                done = failed ? rs.length + '대 중 ' + failed + '대 실패 — 까닭은 위 「마지막 발송」 줄에 있습니다.'
                    : rs.length + '대에 보냈습니다. 「받음」은 몇 초 뒤 「새로고침」으로 봅니다.';
            }
            await renderAdminPanel(el, done);
            root.setTimeout(function () { if (el.isConnected && !el.__wptBusy) renderAdminPanel(el, ''); }, delaySec * 1000 + 5000);
        } catch (e) {
            console.warn('[웹 푸시 시험] 목록에서 발송 실패:', e);
            await renderAdminPanel(el, '발송 실패: ' + (e && e.message));
        }
    }

    /** 목록에서 시험 기기 한 줄을 지운다(그 브라우저의 구독 자체는 그 브라우저에서 「구독 해지」로 없앤다). [연계] ← renderAdminPanel 의 [삭제] / → 서버 /unregister */
    async function adminRemove(el, id) {
        try {
            if (root.confirm && !root.confirm('이 시험 기기를 명단에서 지울까요?')) return;
            var r = await api('/unregister', { id: id });
            await renderAdminPanel(el, r.status === 200 && r.body && r.body.ok ? '지웠습니다.' : '지우지 못했습니다(HTTP ' + r.status + ').');
        } catch (e) {
            console.warn('[웹 푸시 시험] 목록에서 삭제 실패:', e);
            await renderAdminPanel(el, '삭제 실패: ' + (e && e.message));
        }
    }

    var exported = {
        initSettingsCard: initSettingsCard, renderAdminPanel: renderAdminPanel, refresh: refresh,
        detectPath: detectPath, isIos: isIos, isAndroid: isAndroid, urlBase64ToUint8Array: urlBase64ToUint8Array, describeLastSend: describeLastSend, describeDiag: describeDiag, esc: esc
    };
    root.WebPushTest = exported;
    if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);
