/**
 * ============================================================================
 * 파일명: watchdog/public/sw.js
 * 역할  : 관리자 앱이 닫혀 있어도 감시자의 알림을 받아 휴대폰 알림창에 띄운다.
 *         감시자가 보내는 것은 내용 없는 「깨우는 신호」라, 받자마자 감시자에게 "무슨 일이냐"를 되물어 글을 가져온다.
 *         알림의 [전용 CPU로 올리기]·[그냥 두기] 버튼을 누르면 앱을 열지 않고 바로 감시자에게 전한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 감시자(watchdog/src/worker.mjs) POST /api/notice · POST /api/act — 이 휴대폰의 구독 주소가 열쇠
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : public/index.html 이 등록한다(navigator.serviceWorker.register)
 * [로드 순서] 서비스 워커 — 화면과 따로 돈다.
 * ============================================================================
 */
/** 이 휴대폰의 구독 주소를 읽는다. @returns {Promise<string>} 없으면 '' [연계] ← push · notificationclick */
async function endpoint() { const s = await self.registration.pushManager.getSubscription(); return s ? s.endpoint : ''; }

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => e.waitUntil((async () => {
    let items = [{ id: 0, title: '서버 감시', body: '새 알림이 있습니다. 눌러서 확인해 주세요.', ask: false, open: '' }];
    try {
        const r = await fetch('/api/notice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e: await endpoint() }) });
        if (r.ok) { const j = await r.json(); if (j.items && j.items.length) items = j.items; }
    } catch (_) { /* 글을 못 가져와도 알림은 띄운다 */ }
    for (const n of items) {
        await self.registration.showNotification(n.title, {
            body: n.body, tag: 'watchdog-' + n.id, requireInteraction: !!n.ask, icon: '/icon-192.png', badge: '/icon-192.png', data: { open: n.open || '' },
            actions: n.ask ? [{ action: 'approve', title: '전용 CPU로 올리기' }, { action: 'ignore', title: '그냥 두기' }] : [],
        });
    }
})()));

self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    e.waitUntil((async () => {
        if (e.action === 'approve' || e.action === 'ignore') {
            let text = '감시자에 전하지 못했습니다. 앱을 열어 다시 눌러 주세요.';
            try {
                const r = await fetch('/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e: await endpoint(), cmd: e.action }) });
                if (r.ok) text = (await r.json()).text || text;
            } catch (_) { /* 위 문장을 그대로 보여 준다 */ }
            return self.registration.showNotification(e.action === 'approve' ? '올리기 요청 결과' : '그냥 두기', { body: text, tag: 'watchdog-result', icon: '/icon-192.png' });
        }
        // 눌렀을 때 열 주소가 딸려 왔으면(문의 대화방 등) 그곳을, 아니면 감시 화면을 연다
        const target = (e.notification.data && e.notification.data.open) || '';
        if (target) return self.clients.openWindow(target);
        const open = await self.clients.matchAll({ type: 'window' });
        return open.length ? open[0].focus() : self.clients.openWindow('/');
    })());
});
