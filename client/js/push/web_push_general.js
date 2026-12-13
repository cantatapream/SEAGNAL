/**
 * ============================================================================
 * 파일명: client/js/push/web_push_general.js
 * 역할  : 아이폰·아이패드에서 「홈 화면에 추가」한 아이콘으로 연 화면(홈 화면 앱)의 **일반 사용자용** 웹 푸시 구독.
 *         설정 창 「푸시 알림」 탭의 「푸시 알림 받기」 스위치를 켜면 권한을 묻고 → 브라우저 구독을 만들고 → 서버 명단(/api/subscribe)에 넣는다.
 *         사파리 탭으로 연 사람에게는 「홈 화면에 추가하면 알림을 받을 수 있어요」 안내 카드만 보인다.
 *         안드로이드·PC 브라우저와 앱(안드로이드 패키지) 안에서는 아무것도 하지 않는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : capacitor-plugins.js(window.SeagnalPushZones.selected — 보낼 해역 목록. 앱 구독과 **같은 한 곳**의 계산)
 *                    · sw.js(푸시를 받아 알림을 띄운다) · js/push/web_push.js(관리자 시험 카드 — 같은 브라우저 구독을 함께 쓴다)
 *  - 서버 API      : GET /api/vapid-public-key · GET /api/web-subscribe-status · POST /api/subscribe (routes/push.js)
 *  - 저장소        : web_push_subscribed_v1(이 화면이 서버 명단에 넣었다는 표시) · notificationSettings_v1 · weatherAppSettings_v1 · seagnal_device_id · seagnal_admin_token
 *  - 마크업        : index2.html #web-push-guide-card(설정 창 「관심해역」 탭 맨 위) · #btn-tab-push / #tab-push
 *  - 나를 쓰는 곳  : js/settings/settings.js(openSettingsModal · 「푸시 알림 받기」 스위치 · NotificationSettings.set)
 *                    · capacitor-plugins.js subscribeUser(앱 주소가 없을 때 resend 로 넘긴다) · js/onboarding/zone_setup.js _pushOn
 *                    · js/ai-chat/ai_chat.js(답변완료 알림을 요청할 수 있는 기기인가)
 *  - 시험          : local_server/scripts/test_web_push_general.js
 * [로드 순서] js/push/web_push.js 다음. js/settings/settings.js 보다 먼저일 필요는 없다(부를 때 window.SeagnalWebPush 를 읽는다).
 * ============================================================================
 * [사용자 확정] 설계서 js/push/web_push_stage2.design.md §12 · §15.
 *   「안드로이드 폰의 경우 웹 푸시 구독 기능을 넣지 않는것으로 결정. 반드시 앱을 통해서 하도록하고.」(2026-12-11)
 *   「2PC 브라우저 구독은 추후 계획」 · 「아이패드도 반영해줘.」 · 「3단계 진행」(2026-12-12)
 * [공개 스위치] 서버의 「웹 구독 받기」가 꺼져 있으면 관리자(관리자 열쇠가 저장된 기기)에게만 보인다 — 실기 확인 뒤 사용자가 켠다.
 */
(function (root) {
    'use strict';

    var MARK_KEY = 'web_push_subscribed_v1';
    var ADMIN_TOKEN_KEY = 'seagnal_admin_token';   // js/admin/admin.js 와 같은 이름
    var NS_KEY = 'notificationSettings_v1';        // js/settings/settings.js NotificationSettings 와 같은 이름
    var _open = false;        // 서버 「웹 구독 받기」 스위치 — fetchStatus 가 채운다. 모르면 닫힌 것으로 본다.
    var _vapidKey = null;

    function ls() { try { return root.localStorage || null; } catch (_) { return null; } }
    function lsGet(k) { try { var s = ls(); return s ? s.getItem(k) : null; } catch (_) { return null; } }
    function lsSet(k, v) { try { var s = ls(); if (s) s.setItem(k, v); } catch (_) { /* 저장이 막힌 환경 */ } }
    function lsDel(k) { try { var s = ls(); if (s) s.removeItem(k); } catch (_) { /* 저장이 막힌 환경 */ } }
    function readJson(k) { try { return JSON.parse(lsGet(k) || '{}') || {}; } catch (_) { return {}; } }

    /**
     * 아이폰·아이패드인가. 예: isIosDevice('… iPhone …', 5) → true · isIosDevice('… Macintosh …', 5) → true(아이패드) · ('… Macintosh …', 0) → false(맥 컴퓨터)
     * @param {string} ua navigator.userAgent  @param {number} touch navigator.maxTouchPoints
     * @returns {boolean}
     * [연계] ← active / guideKind · 튜토리얼(tutorial_zone.js a2hsShould)이 같은 판정을 쓰도록 window.SeagnalWebPush.isIosDevice 로 내보낸다.
     * [왜] 아이패드 사파리는 기본으로 자기를 맥이라고 알린다(글자에 iPad 가 없다). 맥 글자 + 손가락 터치 여러 점 = 아이패드로 본다
     *   (알려진 구분법 — 실제 아이패드 확인은 사용자 실기 시험 항목). 맥 컴퓨터는 터치가 없어 PC 로 남는다(「PC 브라우저 구독은 추후 계획」).
     */
    function isIosDevice(ua, touch) {
        var u = String(ua || '');
        if (/iPhone|iPad|iPod/i.test(u)) return true;
        return /Macintosh/i.test(u) && Number(touch) > 1;
    }
    /** 아이패드인가(이름표용). 예: isIpad('… Macintosh …', 5) → true @param {string} ua @param {number} touch @returns {boolean} [연계] ← label */
    function isIpad(ua, touch) {
        var u = String(ua || '');
        return /iPad/i.test(u) || (/Macintosh/i.test(u) && Number(touch) > 1);
    }
    function nav() { return root.navigator || {}; }
    function isNative() { return !!(root.Capacitor && root.Capacitor.isNativePlatform && root.Capacitor.isNativePlatform()); }
    function isStandalone() {
        try { return !!((root.matchMedia && root.matchMedia('(display-mode: standalone)').matches) || nav().standalone === true); }
        catch (_) { return false; }
    }
    /** 웹 푸시에 필요한 세 가지(서비스워커·푸시·알림)가 다 있나 — iOS 16.4 미만은 없다. @returns {boolean} [연계] ← enable / 설정 창 */
    function supported() { return !!(nav() && 'serviceWorker' in nav()) && ('PushManager' in root) && ('Notification' in root); }
    function adminToken() {
        try { return lsGet(ADMIN_TOKEN_KEY) || (root.sessionStorage && root.sessionStorage.getItem(ADMIN_TOKEN_KEY)) || null; } catch (_) { return null; }
    }

    /** 이 화면이 「아이폰·아이패드 홈 화면 앱」인가 — 일반 구독을 다루는 유일한 경로. @returns {boolean}
     * [연계] ← 이 파일 전부 · settings.js(스위치 동작을 웹용으로 바꿀지) */
    function active() { return !isNative() && isIosDevice(nav().userAgent, nav().maxTouchPoints) && isStandalone(); }

    /** 서버 명단에 넣었다는 표시가 있나. @returns {boolean} [연계] ← visible / resend / subscribed */
    function marked() { return lsGet(MARK_KEY) === '1'; }

    /**
     * 이 기기가 지금 웹 푸시를 받도록 돼 있나(표시 있음 + 「푸시 알림 받기」 켬). 예: 홈 화면 앱에서 구독한 뒤 → true · 앱 안·PC → false
     * @returns {boolean}
     * [연계] ← zone_setup.js _pushOn(「알림 대상」 이야기를 할지) · ai_chat.js(답변완료 알림을 요청할지). 브라우저 구독이 실제로 있는지는
     *   그 자리에서 못 읽는다(비동기) — 화면을 열 때 syncOnOpen 이 표시를 실제에 맞춘다.
     */
    function subscribed() { return active() && marked() && readJson(NS_KEY).master === true; }

    /** 설정 창에 「푸시 알림」 탭을 보일까. 홈 화면 앱이고, (공개 스위치 켜짐 · 관리자 · 이미 구독함) 중 하나. @returns {boolean} [연계] ← settings.js openSettingsModal */
    function visible() { return active() && (_open || !!adminToken() || marked()); }

    /**
     * 사파리 탭으로 연 아이폰·아이패드에 보일 안내 종류. 예: 사파리 탭 → 'safari' · 아이폰 크롬·카카오톡 안 → 'other' · 그 밖(홈 화면 앱·안드로이드·PC·앱·스위치 꺼짐) → null
     * @returns {string|null}
     * [연계] ← renderGuide. 공개 스위치가 켜져 있을 때만 — 꺼진 동안 일반 사용자에게 없는 기능을 안내하지 않는다.
     */
    function guideKind() {
        if (!_open || isNative() || isStandalone()) return null;
        var ua = String(nav().userAgent || '');
        if (!isIosDevice(ua, nav().maxTouchPoints)) return null;
        // 사파리가 아닌 아이폰 브라우저·앱 안 브라우저는 홈 화면에 추가해도 구독이 안 되거나 추가 메뉴가 없다 — 사파리로 열라고 안내한다.
        if (/CriOS|FxiOS|EdgiOS|NAVER\(inapp|DaumApps|KAKAOTALK|Whale\//i.test(ua) || !/Safari\//i.test(ua)) return 'other';
        return 'safari';
    }

    /**
     * 안내 카드를 그린다(없으면 숨긴다). 예: renderGuide(document.getElementById('web-push-guide-card'))
     * @param {HTMLElement} el  [연계] ← settings.js openSettingsModal / 마크업 #web-push-guide-card
     */
    function renderGuide(el) {
        if (!el) return;
        var kind = guideKind();
        if (!kind) { el.hidden = true; el.innerHTML = ''; return; }
        var steps = kind === 'safari'
            ? '① 화면 아래(또는 위)의 <b>공유 버튼</b>을 누릅니다.<br>② <b>「홈 화면에 추가」</b>를 누릅니다.<br>③ 홈 화면에 생긴 <b>SEA:GNAL 아이콘</b>으로 열고, 설정 → 푸시 알림에서 켭니다.'
            : '이 브라우저에서는 알림을 받을 수 없습니다.<br><b>사파리</b>로 이 주소를 연 뒤, 공유 버튼 → <b>「홈 화면에 추가」</b>를 눌러 주세요.';
        el.innerHTML = '<div style="margin:15px;padding:14px;background:rgba(59,130,246,0.08);border:1px solid rgba(59,130,246,0.35);border-radius:12px;">' +
            '<div style="font-size:0.95rem;color:#93c5fd;font-weight:700;margin-bottom:6px;"><i class="fa-solid fa-bell"></i> 특보 알림을 받으려면 홈 화면에 추가하세요</div>' +
            '<div style="font-size:0.82rem;color:#e2e8f0;line-height:1.7;">' + steps + '</div>' +
            '<div style="font-size:0.74rem;color:#94a3b8;line-height:1.5;margin-top:8px;">관심해역은 홈 화면 아이콘으로 연 뒤 한 번 더 확인해 주세요. iOS 16.4 이상에서 됩니다.</div></div>';
        el.hidden = false;
    }

    /** 서버 「웹 구독 받기」 스위치를 읽어 둔다. 실패하면 닫힌 것으로 둔다(모르면 안 보인다). @returns {Promise<boolean>} [연계] ← syncOnOpen / → GET /api/web-subscribe-status */
    async function fetchStatus() {
        try {
            var res = await root.fetch('/api/web-subscribe-status', { cache: 'no-store' });
            var j = await res.json();
            _open = !!(res.ok && j && j.open === true);
        } catch (e) { console.warn('[웹 푸시] 공개 스위치를 읽지 못했다:', e && e.message); _open = false; }
        return _open;
    }

    function deviceId() {
        var id = lsGet('seagnal_device_id');
        if (!id) { id = 'dev_' + Date.now() + '_' + Math.random().toString(36).substring(2, 10); lsSet('seagnal_device_id', id); }   // ai_chat.js·report_user.js 와 같은 꼴
        return id || '';
    }
    /** 알림 권한을 서버가 아는 낱말로. 예: 'default' → 'prompt' @returns {string|undefined} [연계] ← buildBody(서버 osPermission 칸 — 앱과 같은 낱말) */
    function osPermission() {
        try { var p = root.Notification.permission; return p === 'default' ? 'prompt' : p; } catch (_) { return undefined; }
    }
    function label() {
        var dev = isIpad(nav().userAgent, nav().maxTouchPoints) ? '아이패드' : '아이폰';
        return '사파리(' + dev + ') · 홈 화면 아이콘';
    }

    /**
     * 서버에 보낼 구독 내용을 만든다. 예: buildBody(sub) → {subscription:{endpoint,keys}, platform:'ios-pwa', zones:[…], options:{master:true,…}, deviceId, osPermission:'granted', zoneSchema:2, label}
     * @param {PushSubscription} sub  @param {object} [optOverride] options 에 덮어쓸 값(예: {master:true} — 저장 전에 켜는 순간)
     * @returns {object|null} 해역 계산 함수(window.SeagnalPushZones)가 없으면 null — 해역 없이 보내면 엉뚱한 구독이 된다
     * [연계] ← enable / resend / → POST /api/subscribe. 해역 목록은 capacitor-plugins.js 의 한 곳에서만 만든다(구역 개편 때 한쪽만 바뀌는 것을 막는다).
     */
    function buildBody(sub, optOverride) {
        if (!root.SeagnalPushZones || typeof root.SeagnalPushZones.selected !== 'function') return null;
        var options = readJson(NS_KEY);
        if (optOverride) { for (var k in optOverride) options[k] = optOverride[k]; }
        return {
            subscription: typeof sub.toJSON === 'function' ? sub.toJSON() : sub,
            platform: 'ios-pwa',
            label: label(),
            zones: root.SeagnalPushZones.selected(options, readJson('weatherAppSettings_v1')),
            options: options,
            deviceId: deviceId(),
            osPermission: osPermission(),
            zoneSchema: 2
        };
    }

    /** 서버 명단에 넣는다(관리자 열쇠가 있으면 싣는다 — 공개 스위치가 꺼져 있어도 관리자는 시험할 수 있게).
     * @param {object} body @returns {Promise<{ok:boolean, status:number, code:string|null}>} [연계] ← enable / resend */
    async function post(body) {
        try {
            var headers = { 'Content-Type': 'application/json' };
            var t = adminToken();
            if (t) headers['X-Admin-Token'] = t;
            var res = await root.fetch('/api/subscribe', { method: 'POST', headers: headers, body: JSON.stringify(body) });
            var j = null;
            try { j = await res.json(); } catch (e) { console.warn('[웹 푸시] 서버 답의 본문을 읽지 못했다:', e && e.message); }
            return { ok: !!res.ok, status: res.status, code: (j && j.code) || null };
        } catch (e) {
            console.warn('[웹 푸시] 서버에 보내지 못했다:', e && e.message);
            return { ok: false, status: 0, code: null };
        }
    }

    async function registration() {
        var reg = await nav().serviceWorker.getRegistration();
        return reg || null;
    }
    async function currentSub() {
        // 읽다가 오류가 나면 undefined — '구독이 없다(null)'와 구별한다(잠깐의 오류로 켜 둔 알림을 내리지 않게 — 독립 검토 2026-12-12).
        try { var reg = await registration(); return reg ? await reg.pushManager.getSubscription() : null; } catch (e) { console.warn('[웹 푸시] 구독 상태를 읽지 못했다:', e && e.message); return undefined; }
    }
    function urlBase64ToUint8Array(base64) {
        var b = String(base64).replace(/-/g, '+').replace(/_/g, '/');
        while (b.length % 4) b += '=';
        var raw = root.atob(b), out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
    }
    async function vapidKey() {
        if (_vapidKey) return _vapidKey;
        try {
            var res = await root.fetch('/api/vapid-public-key', { cache: 'no-store' });
            var j = await res.json();
            if (res.ok && j && j.publicKey) _vapidKey = j.publicKey;
        } catch (e) { console.warn('[웹 푸시] 서버 공개 열쇠를 받지 못했다:', e && e.message); }
        return _vapidKey;
    }
    /** 저장된 「푸시 알림 받기」 값을 바꾼다(다른 값은 그대로). [연계] ← enable(켬) / resend(구독이 사라졌을 때 끔) — settings.js 는 화면을 열 때 저장소를 다시 읽는다 */
    function setMaster(on) {
        var s = readJson(NS_KEY);
        s.master = !!on;
        lsSet(NS_KEY, JSON.stringify(s));
        if (on) lsDel('push_master_user_off');
    }

    /**
     * 「푸시 알림 받기」를 켠다 — 권한 묻기 → 브라우저 구독 → 서버 명단. ★사용자가 누른 그 자리에서 **기다림 없이 바로** 불러야 한다
     *   (아이폰은 누른 동작 안에서만 권한 창을 띄운다 — 그래서 이 함수의 첫 일은 권한 묻기다).
     * 예: enable().then(r => r.ok ? '켜짐' : r.message)
     * @returns {Promise<{ok:boolean, reason?:string, message?:string}>}
     *   reason: unsupported(기능 없음) · denied(허용 안 함) · dismissed(답 안 함) · subscribe_failed(브라우저 구독 실패) · zones(해역 계산 없음)
     *           · closed(서버가 아직 안 받음) · platform(서버가 이 경로를 거절) · server(서버 저장 실패)
     * [연계] ← settings.js 「푸시 알림 받기」 스위치(웹 경로) / → Notification.requestPermission · PushManager.subscribe · POST /api/subscribe
     *   성공하면: 표시(web_push_subscribed_v1) 저장 + 저장소의 master 를 켬(앱이 권한 허용 때 자동으로 켜는 것과 같다).
     *   실패하면: 아무 표시도 남기지 않는다. 서버 저장만 실패한 경우 브라우저 구독은 남는다 — 다시 누르면 그 구독으로 이어서 서버에 보낸다(설계서 §5 4행 · §15).
     */
    function enable() {
        if (!supported()) return Promise.resolve({ ok: false, reason: 'unsupported', message: '이 기기에서는 웹 알림을 쓸 수 없습니다. iOS 16.4 이상에서 됩니다.' });
        var asked;
        try { asked = root.Notification.requestPermission(); }   // ← 기다림 없이 첫 줄에서
        catch (e) { return Promise.resolve({ ok: false, reason: 'unsupported', message: '알림 권한을 물을 수 없습니다: ' + (e && e.message) }); }
        return Promise.resolve(asked).then(async function (perm) {
            // 아이폰 알림에 보이는 앱 이름은 「SEA:GNAL」(manifest short_name) — 사용자 2026-12-13 「아이폰은 from SEA:GNAL 이라고 명시됨」(전에는 「바다:그 날」로 적었다)
            if (perm === 'denied') return { ok: false, reason: 'denied', message: '알림이 허용되지 않았습니다.\n아이폰 설정 → 알림 → SEA:GNAL에서 허용해 주세요.' };
            if (perm !== 'granted') return { ok: false, reason: 'dismissed', message: '알림을 허용하지 않아 켜지 않았습니다. 다시 누르면 다시 묻습니다.' };
            var sub;
            try {
                var reg = await nav().serviceWorker.ready;
                sub = await reg.pushManager.getSubscription();
                if (!sub) {
                    var key = await vapidKey();
                    if (!key) return { ok: false, reason: 'subscribe_failed', message: '서버에서 알림 열쇠를 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.' };
                    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
                }
            } catch (e) {
                console.warn('[웹 푸시] 브라우저 구독을 만들지 못했다:', e);
                return { ok: false, reason: 'subscribe_failed', message: '알림 구독을 만들지 못했습니다: ' + (e && e.name ? e.name + ' — ' : '') + (e && e.message) };
            }
            var body = buildBody(sub, { master: true });
            // 방금 「허용」이라는 답을 받았다 — 다시 읽은 값이 다르게 나오는 브라우저가 있어(2026-12-07 삼성 브라우저 · 시험용 크롬) 받은 답을 보낸다.
            if (body) body.osPermission = 'granted';
            if (!body) return { ok: false, reason: 'zones', message: '화면이 아직 다 준비되지 않았습니다. 잠시 뒤 다시 눌러 주세요.' };
            var r = await post(body);
            if (!r.ok) {
                if (r.code === 'web_subscribe_closed') return { ok: false, reason: 'closed', message: '아직 이 기능이 열리지 않았습니다.' };
                if (r.code === 'platform_required') return { ok: false, reason: 'platform', message: '이 브라우저에서는 구독할 수 없습니다.' };
                return { ok: false, reason: 'server', message: '서버에 등록하지 못했습니다. 다시 눌러 주세요.' };
            }
            lsSet(MARK_KEY, '1');
            setMaster(true);
            return { ok: true };
        });
    }

    /**
     * 지금 저장된 설정(해역·알림 대상·켬/끔)을 서버에 다시 보낸다 — 구독한 기기에서만. 예: 관심해역을 바꾸고 [저장] → resend()
     * @returns {Promise<string>} 'sent' | 'skip'(홈 화면 앱이 아니거나 구독한 적 없음) | 'gone'(브라우저 구독이 사라짐 → 표시·켬을 내림) | 'fail'
     * [연계] ← capacitor-plugins.js subscribeUser(앱 주소 없음) · settings.js NotificationSettings.set · syncOnOpen
     *   주소(endpoint)가 바뀌었으면 새 주소로 들어간다(옛 줄은 발송 때 서버가 지운다 — 설계서 §5 7행).
     */
    async function resend() {
        if (!active() || !marked() || !supported()) return 'skip';
        var sub = await currentSub();
        if (sub === undefined) return 'fail';
        if (!sub) {
            // 홈 화면 아이콘을 지웠다 다시 만든 경우 등 — 구독이 없는데 켜진 것처럼 보이지 않게 내린다(직접 끈 것은 아니므로 '직접 껐음' 표시는 안 남긴다).
            lsDel(MARK_KEY);
            setMaster(false);
            return 'gone';
        }
        var body = buildBody(sub);
        if (!body) return 'fail';
        var r = await post(body);
        return r.ok ? 'sent' : 'fail';
    }

    /** 화면을 열 때 한 번 — 공개 스위치를 읽고, 구독한 기기면 설정을 다시 보낸다(지난번 전송이 끊겼을 수 있다 — 설계서 §5 6행).
     * @returns {Promise<string>} resend 결과  [연계] ← 이 파일 맨 아래(자동) */
    async function syncOnOpen() {
        if (isNative()) return 'skip';
        await fetchStatus();
        return resend();
    }

    var exported = {
        isIosDevice: isIosDevice, isIpad: isIpad, active: active, supported: supported, subscribed: subscribed, visible: visible,
        guideKind: guideKind, renderGuide: renderGuide, fetchStatus: fetchStatus, buildBody: buildBody,
        enable: enable, resend: resend, syncOnOpen: syncOnOpen, MARK_KEY: MARK_KEY
    };
    root.SeagnalWebPush = exported;
    if (typeof module !== 'undefined' && module.exports) module.exports = exported;

    // 화면이 다 뜬 뒤 한 번(capacitor-plugins.js 는 모듈이라 늦게 실행된다 — 해역 계산 함수가 생긴 뒤에 보내야 한다).
    if (root.addEventListener && root.document) {
        root.addEventListener('load', function () { root.setTimeout(function () { syncOnOpen(); }, 1500); });
    }
})(typeof window !== 'undefined' ? window : globalThis);
