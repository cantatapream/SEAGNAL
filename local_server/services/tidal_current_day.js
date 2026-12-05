/**
 * ============================================================================
 * 파일명: services/tidal_current_day.js
 * 역할: 한 자리의 하루 조류(1시간 간격)에서 「정조(흐름이 가장 약해지는 때)」와 「가장 센 때」를 뽑는다.
 *       (초보자용: 조석 칸의 「조류」 줄 — 정조 약 04:00 · 가장 셈 약 07:00 0.9 m/s 북동 — 을 만드는 계산)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-05 — 원문]
 *  「조류시각 넣는게 좋겠어 안 처럼」 (안 A: 조석 칸에 「조류 — 정조 약 HH:MM … / 가장 셈 약 HH:MM m/s 방향 …」)
 * [재료] services/khoa_stream_cache.js 가 30분마다 받아 두는 국립해양조사원 해아름 조류 예측(1시간 간격, 지금~+72시간).
 *        **이미 받아 둔 칸만 쓴다(외부 호출 0)** — 하루 24칸을 물으려고 해양조사원을 24번 부르지 않게.
 * [한계 — 화면에 그대로 밝힌다]
 *  - 1시간 간격이라 시각은 「약」이다(정시 단위).
 *  - 받아 둔 칸이 지금~+72시간이라 오늘은 지금 이후만, 3일 뒤부터는 없다.
 *  - 격자 칸이 해안에서 떨어져 있다(바다타임 지점 1,557곳 기준 가장 가까운 칸까지 중앙값 7.9km · 최대 32.7km, 2026-12-05 실측).
 *    그래서 응답에 그 거리(km)를 함께 준다.
 * [연계]
 *  - 나를 쓰는 곳: routes/ocean1.js  GET /api/ocean/khoa-stream-day
 *  - 화면: client/js/ocean-map/layers/tide_points_layer.js(조류 줄)
 *  - 시험: local_server/scripts/test_tidal_current_day.js
 * [로드 순서] require 로 쓰는 순수 함수 모음(상태 없음).
 * ============================================================================
 */
'use strict';

/** 이보다 작은 오르내림은 흔들림으로 보고 정조·가장 셈으로 세지 않는다(m/s).
 *  없으면: 흐름이 약한 곳(부산 앞 2026-12-06 예측 0.15·0.16·0.16·0.16·0.17 m/s)에서 0.01 m/s 출렁임마다 정조가 하나씩 생긴다. */
const MIN_SWING = 0.05;

/**
 * 두 좌표 사이 거리(km, 평면 근사 — 수십 km 안에서 충분).
 * 예: km(34.75, 126.38, 34.80, 126.38) → 약 5.6
 * @returns {number}
 */
function km(lat1, lon1, lat2, lon2) {
    const x = (lon2 - lon1) * Math.cos(lat1 * Math.PI / 180) * 111.32;
    const y = (lat2 - lat1) * 111.32;
    return Math.hypot(x, y);
}

/**
 * 격자 점들 중 가장 가까운 점. 예: nearest(points, 34.75, 126.38) → {lat, lon, s, d, temp}
 * @param {Array<{lat:number, lon:number}>} points @returns {object|null}
 */
function nearest(points, lat, lon) {
    let best = null, bd = Infinity;
    for (const p of points || []) {
        const dLat = p.lat - lat, dLon = p.lon - lon, dd = dLat * dLat + dLon * dLon;
        if (dd < bd) { bd = dd; best = p; }
    }
    return best;
}

/**
 * 1시간 간격 유속에서 정조(가장 약해지는 때)·가장 센 때를 고른다.
 *  ① 이웃보다 작으면(같은 값이 이어지면 그 첫 칸) 약해지는 점, 크면 센 점.
 *  ② 약·센 점이 번갈아 나오게 정리하고, 바로 옆 점과의 차이가 MIN_SWING 보다 작은 쌍은 흔들림으로 보고 함께 지운다.
 *  ③ 처음·끝 칸은 앞뒤를 모르므로 고르지 않는다. 극값이 하나만 남으면 덩어리 처음·끝 쪽으로 MIN_SWING 이상 오르내려야 남긴다.
 * 예: currentEvents([{h:0,s:.12},{h:1,s:.31},{h:2,s:.43},{h:3,s:.47},{h:4,s:.43},{h:5,s:.32},{h:6,s:.14},{h:7,s:.36}])
 *     → { slack:[{h:6,…}], peak:[{h:3,…}] }
 * @param {Array<{h:number, s:number, d:number}>} series 시각순(이어지지 않은 칸이 있으면 이어진 덩어리마다 따로 본다)
 * @returns {{slack:Array, peak:Array}}
 */
function currentEvents(series) {
    const out = { slack: [], peak: [] };
    // 이어진 덩어리로 나눈다 — 빠진 시간을 건너 이웃으로 보면 없는 극값이 생긴다
    const runs = [];
    for (const p of series || []) {
        const last = runs.length ? runs[runs.length - 1] : null;
        if (last && p.h === last[last.length - 1].h + 1) last.push(p); else runs.push([p]);
    }
    for (const r of runs) {
        // ① 극값 후보(평평한 구간은 첫 칸)
        let ex = [];
        for (let i = 1; i < r.length - 1; i++) {
            let j = i; while (j + 1 < r.length - 1 && r[j + 1].s === r[i].s) j++;   // i..j 같은 값
            const prev = r[i - 1].s, next = r[j + 1].s, v = r[i].s;
            if (v < prev && v < next) ex.push({ k: 'slack', p: r[i], i: i });
            else if (v > prev && v > next) ex.push({ k: 'peak', p: r[i], i: i });
            i = j;
        }
        // ② 차이가 작은 이웃 쌍을 작은 것부터 지운다
        for (;;) {
            let bi = -1, bv = Infinity;
            for (let i = 0; i + 1 < ex.length; i++) {
                const dv = Math.abs(ex[i].p.s - ex[i + 1].p.s);
                if (dv < bv) { bv = dv; bi = i; }
            }
            if (bi < 0 || bv >= MIN_SWING - 1e-9) break;   // 1e-9: 0.31−0.26 이 0.0499… 로 계산되는 소수점 오차
            ex.splice(bi, 2);
        }
        // ③ 남은 극값이 하나뿐이면 짝이 없어 ②가 못 거른다 — 그 하나는 덩어리 처음·끝 어느 쪽으로든 MIN_SWING 이상 오르내려야 남긴다
        //    (없으면: 0.20·0.21·0.20·0.21·0.20 처럼 거의 평평한 날에 0.01 짜리 「가장 셈」이 하나 남는다.
        //     짝이 있는 극값은 ②에서 이미 이웃과 MIN_SWING 이상 차이 난다 — 끝쪽이 잘렸다고 지우면 제주 22시 정조 같은 진짜를 잃는다)
        if (ex.length === 1) {
            const e = ex[0], sw = seg => e.k === 'peak' ? e.p.s - Math.min(...seg) : Math.max(...seg) - e.p.s;
            const left = sw(r.slice(0, e.i + 1).map(x => x.s)), right = sw(r.slice(e.i).map(x => x.s));
            if (Math.max(left, right) < MIN_SWING - 1e-9) ex = [];
        }
        for (const e of ex) out[e.k].push(e.p);
    }
    return out;
}

module.exports = { MIN_SWING, km, nearest, currentEvents };
