/**
 * ============================================================================
 * 파일명: services/mem_cache.js
 * 역할: 서버 메모리에 「받아 둔 것」을 잠깐 보관하는 작은 창고 두 가지.
 *       ① createMemCache — 한도(바이트)와 보관 시간이 있는 창고. 넘치면 가장 오래 안 쓴 것부터 버린다.
 *       ② createOnce     — 같은 것을 여럿이 동시에 달라고 하면 일은 한 번만 하고 결과를 함께 쓴다.
 * ----------------------------------------------------------------------------
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤, 지도 타일(routes/ocean1.js khoa-wms)에 넣은 것과 같은 방식을
 *   다른 중계(기상청 예보 그림·해상일기도 목록·바람 현재값)에도 쓰기로 했다(사용자 「좋아 모두 진행하자」).
 *   세 곳이 같은 일을 하므로 한 곳에 모았다. (khoa-wms 는 이미 돌고 있는 자기 구현을 그대로 둔다.)
 *   수심 파일(/api/ocean/depth)은 넣지 않았다 — 운영 파일이 수백 MB 라 메모리에 둘 수 없다(사용자 「수심은 캐싱하기 힘들거야」).
 * [연계]
 *  - 나를 쓰는 곳 : routes/weather.js(/api/kma-png-proxy) · routes/marine_chart.js(/api/marine-chart/list)
 *                   routes/ocean3.js(/api/ocean/weather)
 *  - 검사         : scripts/test_mem_cache.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';

/**
 * 한도와 보관 시간이 있는 메모리 창고를 만든다.
 * 예: const c = createMemCache({ maxBytes: 1000, ttlMs: 60000 }); c.put('a', buf, buf.length); c.get('a') → { value: buf, at: 받은 시각 } 또는 null
 * @param {{maxBytes:number, ttlMs:number}} opts 한도(바이트)·보관 시간(ms, 0 이면 시간으로는 버리지 않는다). 검사가 바꿔 볼 수 있게 그대로 들고 있는다.
 * @returns {{opts:object, get:Function, put:Function, stats:Function, clear:Function}}
 * [연계] ← 위 [나를 쓰는 곳]. Map 의 순서가 곧 「최근에 쓴 순서」다(ocean1.js _khoaWmsCache 와 같은 방식).
 */
function createMemCache(opts) {
    const map = new Map();   // 열쇠 → { value, bytes, at }
    let total = 0;

    /** 찾는다. 있으면 「방금 썼다」고 맨 뒤로 옮기고, 보관 시간이 지났으면 버리고 없다고 답한다. */
    function get(key) {
        const hit = map.get(key);
        if (!hit) return null;
        map.delete(key);
        if (opts.ttlMs && Date.now() - hit.at >= opts.ttlMs) { total -= hit.bytes; return null; }
        map.set(key, hit);
        return hit;
    }

    /** 넣는다. 한도보다 큰 한 개는 넣지 않는다(같은 열쇠의 옛 것도 남기지 않는다 — 옛 것이 새것인 척하지 않게). 넘치면 가장 오래 안 쓴 것부터 버린다. */
    function put(key, value, bytes) {
        const old = map.get(key);
        if (old) { total -= old.bytes; map.delete(key); }
        if (bytes > opts.maxBytes) return;
        map.set(key, { value, bytes, at: Date.now() });
        total += bytes;
        while (total > opts.maxBytes) {
            const oldestKey = map.keys().next().value;
            total -= map.get(oldestKey).bytes;
            map.delete(oldestKey);
        }
    }

    return {
        opts, get, put,
        stats: () => ({ items: map.size, bytes: total }),
        clear: () => { map.clear(); total = 0; },
    };
}

/**
 * 「같은 열쇠의 일은 한 번에 하나만」 돌리는 도구를 만든다.
 * 예: const once = createOnce(); 동시에 once.run('k', 받기) 50번 → 받기는 1번 돌고 50곳이 같은 결과(또는 같은 실패)를 받는다.
 * @returns {{run:(key:string, fn:()=>Promise<any>)=>Promise<any>, size:()=>number}}
 * [연계] ← 위 [나를 쓰는 곳]. 일이 끝나면(성공·실패 모두) 목록에서 지운다 — 다음 요청은 새로 돈다.
 */
function createOnce() {
    const inflight = new Map();   // 열쇠 → 지금 도는 중인 Promise
    function run(key, fn) {
        const waiting = inflight.get(key);
        if (waiting) return waiting;
        const p = Promise.resolve().then(fn);
        inflight.set(key, p);
        const done = () => { if (inflight.get(key) === p) inflight.delete(key); };
        p.then(done, done);
        return p;
    }
    return { run, size: () => inflight.size };
}

module.exports = { createMemCache, createOnce };
