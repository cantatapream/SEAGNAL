/**
 * 웹 알림 이름표(tag) 검사 — client/sw.js 의 push 수신이 알림마다 어떤 이름표를 붙이는가.
 * 실행: node local_server/scripts/test_sw_push_tag.js
 * 사용자 2026-12-06: (설명) 「웹도 앱처럼 "오는 대로 다 쌓이게" 바꿀까요?」 → 「2번 수정」.
 *   종전에는 모든 알림이 'weather-alert' 한 이름표를 써서, 나중 알림이 앞 알림을 덮었다(고치기 전 코드로는 「종전:」 문항이 실패한다).
 * 방법: sw.js 를 가짜 서비스워커 환경(self·registration)에서 그대로 읽혀, push 사건을 넣고 showNotification 에 넘어간 값을 본다.
 *   브라우저·네트워크·실제 푸시 없음. 브라우저가 이름표가 다른 알림을 실제로 따로 쌓는지는 이 검사가 보지 않는다(브라우저 표준 동작).
 * [연계] → client/sw.js(push 수신 · notificationTag) / 보내는 쪽 꼴: routes/push.js 의 { title, body, url }
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

let pass = 0, fail = 0;
const ok = (n, c, x) => { if (c) { pass++; console.log('  ✅ ' + n); } else { fail++; console.log('  ❌ ' + n + (x !== undefined ? ' — ' + JSON.stringify(x).slice(0, 400) : '')); } };

const shown = [], handlers = {};
const self = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    registration: { showNotification: (title, options) => { shown.push({ title, options }); return Promise.resolve(); } },
    location: { origin: 'https://example.invalid' },
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/sw.js'), 'utf8'), { self, console, URL, Promise, setTimeout, clearTimeout });

/** push 사건 하나를 넣고 그때 뜬 알림을 돌려준다. */
const push = async (payload) => {
    const waits = [], before = shown.length;
    handlers.push({ data: { json: () => payload }, waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return shown[before];
};

(async () => {
    ok('sw.js 가 push 수신을 등록한다', typeof handlers.push === 'function');
    const a = await push({ title: '🚨 풍랑주의보 발표', body: '제주도남쪽먼바다', url: '/?popup=1' });
    const b = await push({ title: '🔺 풍랑경보 격상 가능성', body: '제주도남쪽먼바다', url: '/?popup=2' });
    ok('내용이 다른 알림은 이름표가 다르다 — 서로 덮지 않는다(종전: 둘 다 weather-alert)', !!a && !!b && a.options.tag !== b.options.tag, [a && a.options.tag, b && b.options.tag]);
    const p1 = await push({ title: '🚨 풍랑주의보 발표 (1/2)', body: '앞 조각' }), p2 = await push({ title: '🚨 풍랑주의보 발표 (2/2)', body: '뒤 조각' });
    ok('나눠 보낸 조각 (1/2)·(2/2) 도 이름표가 다르다(종전: 마지막 조각만 남음)', p1.options.tag !== p2.options.tag);
    const sameTitle = await push({ title: '🚨 풍랑주의보 발표', body: '동해중부먼바다' });
    ok('제목이 같아도 본문이 다르면 이름표가 다르다', sameTitle.options.tag !== a.options.tag);
    const again = await push({ title: '🚨 풍랑주의보 발표', body: '제주도남쪽먼바다', url: '/?popup=1' });
    ok('똑같은 알림이 다시 오면 이름표가 같다 — 재전송된 같은 알림은 한 장으로 겹친다', again.options.tag === a.options.tag);
    ok('이름표가 있고 다시 울린다(renotify 는 이름표가 비면 브라우저가 오류를 낸다)', [a, b, p1, p2, again].every((x) => typeof x.options.tag === 'string' && x.options.tag.length > 0 && x.options.renotify === true));
    const bare = await push({});
    ok('제목·본문이 없는 알림도 종전 기본 문구로 뜬다', !!bare && bare.title === '기상특보 알림' && /특보/.test(bare.options.body) && bare.options.tag.length > 0, bare);
    ok('누르면 열 주소는 종전 그대로 실린다', a.options.data.url === '/?popup=1' && bare.options.data.url === '/');
    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
