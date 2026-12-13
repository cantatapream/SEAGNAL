/**
 * ============================================================================
 * 파일명: client/js/push/web_push.js
 * 역할  : 관리자 센터 「직접 발송」 탭의 「일반 사용자 웹 구독 받기」 스위치를 그린다 — 서버 값을 그대로 보이고, 누르면 확인 뒤 바꾼다.
 *         (2026-12-14 까지는 설정 창의 「웹 푸시 구독 (관리자 시험)」 카드도 여기서 그렸다 — 그 카드는 뺐다. 아래 [카드 제거] 참고)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/admin/admin.js(관리자 로그인 열쇠 저장 — 같은 저장 이름을 읽는다)
 *  - 서버 API      : GET /api/web-subscribe-status · PUT /api/admin/web-subscribe (routes/push.js)
 *  - 마크업        : #web-push-test-admin-panel(직접 발송 탭 — alert_push.js 가 만든다)
 *  - 나를 쓰는 곳  : js/push/alert_push.js 직접 발송 탭 → window.WebPushTest.renderAdminPanel
 *  - 시험          : local_server/scripts/test_web_push_test.js
 * [로드 순서] js/admin/admin.js 다음 · js/push/alert_push.js 이전 — 순서 변경 금지
 * ============================================================================
 * [카드 제거 — 사용자 결정 2026-12-14]
 *   사용자 원문: 「카드 자체를 없애자고 했었잖아 ? 제대로 로직이 짜져서 더이상 오류가 발생하지 않는다면 더이상 필요없는 카드 아니니 ?」
 *   설정 창 「관심해역」 탭 맨 위에 관리자에게만 보이던 「웹 푸시 구독 (관리자 시험)」 카드(시험 구독·자기에게 보내기·진단·뒤로가기 기록)와
 *   그 카드가 쓰던 서버 시험 명단·창구(/api/admin/web-push-test/* · /api/web-push-test/ack · services/web_push_test.js)를 함께 뺐다.
 *   아이폰·아이패드 웹 푸시는 일반 구독(js/push/web_push_general.js → /api/subscribe)으로 받는다. 지나온 일은 web_push.guide.md 에 남겼다.
 * [이름] 전역 이름 window.WebPushTest 와 칸 id(web-push-test-admin-panel)·단추 표식(data-wpt)은 옛 이름 그대로 두었다 — 부르는 쪽(alert_push.js)을 건드리지 않으려는 것.
 */
(function (root) {
    'use strict';

    var ADMIN_TOKEN_KEY = 'seagnal_admin_token';   // js/admin/admin.js 와 같은 이름

    /** 화면에 넣을 글자의 꺾쇠·따옴표를 무해하게 바꾼다. 예: esc('<b>') → '&lt;b&gt;' [연계] ← renderAdminPanel(안내 문구를 그대로 넣지 않는다) */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    /** 저장된 관리자 로그인 열쇠(없으면 null). [연계] ← gateSet — js/admin/admin.js 가 저장한다 */
    function getAdminToken() {
        try {
            return (root.localStorage && root.localStorage.getItem(ADMIN_TOKEN_KEY)) ||
                (root.sessionStorage && root.sessionStorage.getItem(ADMIN_TOKEN_KEY)) || null;
        } catch (_) { return null; }
    }

    /** 버튼 동작 하나를 끝날 때까지 혼자 돌린다 — 도는 동안 그 칸의 버튼을 흐리게 잠그고, 그동안 누른 것은 받지 않는다.
     * 예: exclusive(el, fn) — [끄기]를 연달아 두 번 눌러도 한 번만 돈다
     * @param {HTMLElement} el - 버튼이 든 칸  @param {function():Promise} fn
     * [연계] ← renderAdminPanel 의 버튼
     *   풀 때는 **내가 잠근 버튼만** 푼다 — 동작이 화면을 다시 그렸다면 새 버튼은 그려진 상태 그대로 둔다. */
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

    /** 서버 「웹 구독 받기」 스위치 값. @returns {Promise<boolean|null>} 못 읽으면 null [연계] ← renderAdminPanel / → GET /api/web-subscribe-status */
    async function gateStatus() {
        try {
            var res = await root.fetch('/api/web-subscribe-status', { cache: 'no-store' });
            var j = await res.json();
            return res.ok && j ? j.open === true : null;
        } catch (e) { console.warn('[웹 구독 스위치] 공개 스위치를 읽지 못했다:', e && e.message); return null; }
    }
    /** 서버 「웹 구독 받기」 스위치를 바꾼다(관리자 열쇠). @param {boolean} open @returns {Promise<boolean>} 성공 여부 [연계] ← renderAdminPanel / → PUT /api/admin/web-subscribe */
    async function gateSet(open) {
        try {
            var res = await root.fetch('/api/admin/web-subscribe', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': getAdminToken() || '' }, body: JSON.stringify({ open: !!open }) });
            return res.ok;
        } catch (e) { console.warn('[웹 구독 스위치] 공개 스위치를 바꾸지 못했다:', e && e.message); return false; }
    }

    /**
     * 「일반 사용자 웹 구독 받기」 스위치를 그린다 — 서버 값 그대로 보이고, 누르면 확인 뒤 바꾼다.
     * 예: renderAdminPanel(document.getElementById('web-push-test-admin-panel')) → 「일반 사용자 웹 구독 받기: 켜짐 [끄기]」
     * @param {HTMLElement} el - 스위치를 넣을 칸
     * @param {string} [msg] - 스위치 아래 안내 문구(방금 바꾼 결과)
     * [연계] ← js/push/alert_push.js 직접 발송 탭을 그린 직후 / → gateStatus·gateSet (이 스위치를 바꾸는 화면은 여기 하나뿐이다)
     */
    async function renderAdminPanel(el, msg) {
        if (!el) return;
        // [웹 푸시 3단계 2026-12-12] 일반 사용자 웹 구독(아이폰·아이패드 홈 화면 앱) 공개 스위치
        var gate = await gateStatus();
        if (!el.isConnected) return;
        var small = 'padding:4px 8px;border-radius:6px;cursor:pointer;font-size:0.75rem;font-weight:700;border:1px solid ';
        el.innerHTML = '<div style="padding:12px;border:1px solid rgba(250,204,21,0.35);border-radius:10px;background:rgba(250,204,21,0.05);">' +
            '<div style="font-size:0.9rem;color:#fde68a;font-weight:700;">일반 사용자 웹 구독 받기: ' + (gate === null ? '읽지 못함' : gate ? '<span style="color:#6ee7b7;">켜짐</span>' : '<span style="color:#fca5a5;">꺼짐</span>') + '</div>' +
            '<div style="font-size:0.74rem;color:#94a3b8;line-height:1.5;margin:4px 0 8px;">켜면 아이폰·아이패드 홈 화면 앱의 설정에 「푸시 알림」 탭이 모두에게 보이고, 사파리 탭에는 「홈 화면에 추가」 안내가 나옵니다. 꺼져 있으면 관리자 기기에서만 됩니다.</div>' +
            (gate === null ? '' : '<button type="button" data-wpt="gate" data-open="' + (gate ? '0' : '1') + '" style="' + small + 'rgba(250,204,21,0.5);background:rgba(250,204,21,0.12);color:#fde68a;">' + (gate ? '끄기' : '켜기') + '</button>') +
            (msg ? '<div style="font-size:0.8rem;color:#fde68a;margin-top:8px;line-height:1.5;">' + esc(msg) + '</div>' : '') + '</div>';
        el.querySelectorAll('button[data-wpt="gate"]').forEach(function (b) {
            b.addEventListener('click', function () {
                var open = b.getAttribute('data-open') === '1';
                if (!root.confirm(open ? '일반 사용자에게 웹 구독을 엽니다. 계속할까요?' : '일반 사용자 웹 구독을 닫습니다(새 구독만 막습니다 — 이미 구독한 사람은 계속 받고, 끄기·해역 변경도 됩니다). 계속할까요?')) return;
                exclusive(el, async function () { var ok = await gateSet(open); return renderAdminPanel(el, ok ? (open ? '웹 구독 받기를 켰습니다.' : '웹 구독 받기를 껐습니다.') : '바꾸지 못했습니다.'); });
            });
        });
    }

    var exported = { renderAdminPanel: renderAdminPanel, esc: esc };
    root.WebPushTest = exported;
    if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);
