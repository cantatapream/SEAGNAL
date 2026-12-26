/**
 * ============================================================================
 * 파일명: watchdog/public/sw.js
 * 역할  : 관리자 앱이 닫혀 있어도 감시자의 알림을 받아 휴대폰 알림창에 띄운다.
 *         감시자가 보내는 것은 내용 없는 「깨우는 신호」라, 받자마자 감시자에게 "무슨 일이냐"를 되물어 글을 가져온다.
 *         알림의 [전용 CPU로 올리기]·[그냥 두기] 버튼을 누르면 앱을 열지 않고 바로 감시자에게 전한다.
 *         [원래 등급으로 내리기] 버튼은 바로 내리지 않는다 — 앱을 열어 한 번 더 묻는다(#down=<올린 시각> 또는 메시지 { wdDown }).
 *         알림을 띄우지 못하면(권한이 없다 등) 그 까닭을 감시자에 알려 기록에 남게 한다.
 *         관리자 센터 화면을 여는 알림(문의 등 — 서버가 넘긴 open 주소가 /admin.html?admin=…)을 누르면 감시 화면을 열고 그 안에 띄운다(#frame=<열쇠>).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : /icon-192.png(알림의 큰 그림) · /badge-96.png(상태표시줄의 작은 그림 — 투명 바탕에 선만)
 *  - 서버 API      : 감시자(watchdog/src/worker.mjs) POST /api/notice · POST /api/act — 이 휴대폰의 구독 주소가 열쇠
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : public/index.html 이 등록한다(navigator.serviceWorker.register) · 알림을 누르면 그 화면의 openFrame 으로(메시지 { wdFrame } 또는 주소 /#frame=)
 *                    · [원래 등급으로 내리기]는 그 화면의 askDown 으로(메시지 { wdDown } 또는 주소 /#down=)
 * [로드 순서] 서비스 워커 — 화면과 따로 돈다.
 * ============================================================================
 */
/**
 * 알림의 open 주소가 관리자 센터(가벼운 입구 /admin.html)면 그 화면 열쇠를, 아니면 null.
 * 열쇠의 꼴은 화면(index.html KEY_OK)·관리자 센터(client/js/push/push_open.js adminPlan)와 같다. 감시 화면은 이 열쇠로 자기가 아는 서버 주소를 만들어 띄운다(알림의 주소를 그대로 띄우지 않는다).
 * 예: frameKey('https://seagnal-server.fly.dev/admin.html?admin=report.chat') → 'report.chat' · frameKey('https://seagnal-server.fly.dev/admin.html') → ''
 *     frameKey('https://seagnal-server.fly.dev/?tab=weather-alert-section') → null · frameKey('') → null
 * @param {string} url @returns {string|null} [연계] ← notificationclick / 주소를 만드는 곳 = local_server/services/watchdog_push.js openUrl
 */
function frameKey(url) {
    try {
        const u = new URL(url), k = u.searchParams.get('admin') || '';
        return u.origin !== self.location.origin && u.pathname === '/admin.html' && /^([a-z]+(\.[A-Za-z-]+){0,2})?$/.test(k) ? k : null;
    } catch (_) { return null; }
}

/** 이 휴대폰의 구독 주소를 읽는다. @returns {Promise<string>} 없으면 '' [연계] ← push · notificationclick */
async function endpoint() { const s = await self.registration.pushManager.getSubscription(); return s ? s.endpoint : ''; }

// 상태표시줄에 뜨는 작은 그림. 안드로이드는 이 그림의 「모양」(투명하지 않은 부분)만 흰색으로 칠해 쓴다 —
// 그래서 바탕이 꽉 찬 앱 아이콘(icon-192.png)을 주면 하얀 네모가 된다(2026-12-15 23:54 사용자 화면). 투명 바탕에 선만 있는 그림이어야 한다.
// 관리자 앱(APK)의 res/drawable-xxxhdpi/ic_notification.png 과 같은 그림이다(검사 test_watchdog_twa 가 같은지 본다).
const BADGE = '/badge-96.png';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => e.waitUntil((async () => {
    let items = [{ id: 0, title: '서버 감시', body: '새 알림이 있습니다. 눌러서 확인해 주세요.', ask: false, open: '' }];
    // 글을 받으러 갈 때 「여기서 본 알림 권한」(p)을, 알림을 띄우다 오류가 나면 그 오류(err)를 감시자에 알린다 → 감시자 기록에 남는다.
    // 없으면: 신호는 왔는데 화면에 안 뜨는 것을 휴대폰 밖에서 알 길이 없다(2026-12-15 밤 관리자 앱에서 그랬고, 어디서 끊기는지 못 봤다).
    const me = await endpoint(), tell = (more) => fetch('/api/notice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e: me, ...more }) });
    try {
        const r = await tell({ p: (self.Notification && self.Notification.permission) || '' });
        if (r.ok) { const j = await r.json(); if (j.items && j.items.length) items = j.items; }
    } catch (_) { /* 글을 못 가져와도 알림은 띄운다 */ }
    let bad = '';
    // 늦게 도착한 알림에는 원래 보낸 시각을 붙인다(한국 시각) — 휴대폰이 꺼져 있다 켜져 몇 시간 뒤에 떠도 지금 일로 읽히지 않게(고른 기능 다-1 · 시안 notif_Late).
    // 2분 = 신호가 보통 몇 초 안에 오므로 이보다 늦으면 휴대폰이 신호를 늦게 받은 것이다. ⚠휴대폰 시계로 잰다 — 시계가 틀리면 붙거나 빠질 수 있다
    const kstText = (at) => { const d = new Date(at + 9 * 3600000).toISOString(); return (Date.now() - at > 12 * 3600000 ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ` : '') + d.slice(11, 16); };
    for (const n of items) {
        try {
            const late = n.at && Date.now() - n.at > 2 * 60000 ? `\n늦게 도착 · ${kstText(n.at)}에 보낸 알림` : '';
            // tag = 알림 자리(slot) — 같은 자리의 새 알림이 앞의 것을 덮는다(경고 → 올림 → 풀림이 한 장). 자리가 없으면 알림마다 한 장(종전 그대로).
            // renotify = 덮을 때도 다시 울린다(새 경고 · 다시 묻는 경고) · silent = 단순한 상태 변경(풀림 · 일 정리 등 quiet)은 소리 없이 바꾼다 · timestamp = 알림창의 시각을 보낸 때로
            await self.registration.showNotification(n.title, {
                body: n.body + late, tag: 'watchdog-' + (n.slot || n.id), renotify: !n.quiet, silent: !!n.quiet, ...(n.at ? { timestamp: n.at } : {}),
                requireInteraction: !!n.ask, icon: '/icon-192.png', badge: BADGE, data: { open: n.open || '', ref: n.ref || 0, down: n.down || 0 },
                // ref = 그 알림이 가리키는 경고(시작 시각) · down = 그 알림이 가리키는 올림(올린 시각). 감시자가 「지금 살아 있는 것」과 맞을 때만 듣는다(고른 기능 3-2·4-25)
                // [원래 등급으로 내리기]는 감시자가 그 단추를 달아 보낸 알림(down)에만 — 「전용 CPU 하루 넘게」·「요금 10달러 넘음」이고 그때 내릴 수 있었던 것
                actions: n.ask ? [{ action: 'approve', title: '전용 CPU로 올리기' }, { action: 'ignore', title: '그냥 두기' }] : n.down ? [{ action: 'down', title: '원래 등급으로 내리기' }] : [],
            });
        } catch (err) { bad = bad || String((err && err.message) || err); }   // 한 건이 안 떠도 나머지는 띄워 본다
    }
    if (bad) try { await tell({ err: bad }); } catch (_) { /* 알리지 못해도 할 수 있는 일이 없다 */ }
})()));

self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    e.waitUntil((async () => {
        const data = e.notification.data || {};
        // [원래 등급으로 내리기]는 여기서 내리지 않는다 — 앱을 열어 한 번 더 묻는다(사용자 확정: 알림창에서 한 번 눌러 서버가 다시 시작되면 안 된다).
        // 떠 있는 감시 화면이 있으면 그 화면에 올린 시각을 보내고, 없으면 /#down=<올린 시각> 으로 연다. 묻는 창의 [내리기]가 비밀번호가 걸린 /api/cmd 로 보낸다
        if (e.action === 'down') {
            const open = await self.clients.matchAll({ type: 'window' }), up = Number(data.down) || 0;
            if (!open.length) return self.clients.openWindow('/#down=' + up);
            await open[0].focus(); open[0].postMessage({ wdDown: up }); return;
        }
        if (e.action === 'approve' || e.action === 'ignore') {
            let text = '감시자에 전하지 못했습니다. 앱을 열어 다시 눌러 주세요.';
            try {
                const r = await fetch('/api/act', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ e: await endpoint(), cmd: e.action, ref: data.ref || 0 }) });
                if (r.ok) text = (await r.json()).text || text;
            } catch (_) { /* 위 문장을 그대로 보여 준다 */ }
            return self.registration.showNotification(e.action === 'approve' ? '올리기 요청 결과' : '그냥 두기', { body: text, tag: 'watchdog-result', icon: '/icon-192.png', badge: BADGE });
        }
        // 눌렀을 때 열 주소가 딸려 왔으면(문의 대화방 등) 그곳을, 아니면 감시 화면을 연다.
        // 그 주소가 관리자 센터 화면이면 감시 화면 안에 띄운다 — 떠 있는 감시 화면이 있으면 그 화면에 열쇠를 보내고, 없으면 /#frame=<열쇠> 로 연다
        const target = data.open || '', key = frameKey(target);
        const open = await self.clients.matchAll({ type: 'window' });
        if (key != null) {
            if (!open.length) return self.clients.openWindow('/#frame=' + key + '&from=push');
            await open[0].focus(); open[0].postMessage({ wdFrame: key }); return;
        }
        if (target) return self.clients.openWindow(target);
        return open.length ? open[0].focus() : self.clients.openWindow('/');
    })());
});
