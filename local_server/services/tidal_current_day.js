/**
 * ============================================================================
 * 파일명: services/tidal_current_day.js
 * 역할: 한 자리의 하루 조류(1시간 간격)에서 「정조(물 방향이 바뀌는 때)」와 「가장 센 때」를 뽑는다.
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

/** 반대쪽 흐름이 이만큼도 안 되면 방향이 바뀐 것으로 세지 않는다(m/s, 예측 값의 눈금이 0.01). */
const MIN_TURN = 0.02;

/**
 * 정조 — 물이 흐르는 방향이 반대로 바뀌는 때(사용자 2027-01-01 「방향이 바뀌는 때로 고치기」 · 「위젯뿐만아니라 앱에서도 그렇게 반영해야」).
 * currentEvents 의 slack(가장 약해지는 때)은 조금 무렵에 오르내림이 작아 통째로 빠졌다(부산 2027-01-01 04시·09시 40분).
 * 물이 주로 오가는 길(주축)을 따라 본 유속이 +와 - 를 넘나드는 때를 두 시각 사이에서 비례로 잡는다. 한쪽으로만 흐르면 없다.
 * 위젯의 TideWidgetDay.turns 와 같은 규칙이다(test_tide_widget.js 가 둘을 맞대어 본다). 한쪽을 바꾸면 다른 쪽도 바꾼다.
 * 예: turns([{h:0,s:.3,d:90},{h:1,s:.1,d:90},{h:2,s:.1,d:270},{h:3,s:.3,d:270}]) → [90]
 * @param {Array<{h:number, s:number, d:number}>} series 시각순. h 는 24 를 넘거나 음수여도 된다(앞뒤 날까지 이어 볼 때)
 * @returns {number[]} h=0 부터 몇 분 뒤인가(10분 단위 — 1시간 간격 예측이라 어림이다)
 */
function turns(series) {
    const pts = (series || []).filter(p => Number.isFinite(p.s) && Number.isFinite(p.d))
        .map(p => ({ h: p.h, x: p.s * Math.sin(p.d * Math.PI / 180), y: p.s * Math.cos(p.d * Math.PI / 180) }));
    const mean = k => pts.reduce((a, p) => a + p[k], 0) / pts.length, mx = mean('x'), my = mean('y');
    let xx = 0, yy = 0, xy = 0;
    for (const p of pts) { xx += (p.x - mx) ** 2; yy += (p.y - my) ** 2; xy += (p.x - mx) * (p.y - my); }
    const way = Math.atan2(2 * xy, xx - yy) / 2;
    for (const p of pts) p.v = p.x * Math.cos(way) + p.y * Math.sin(way);
    const out = [];
    for (let from = 0, to; from < pts.length; from = to) {
        to = from + 1;
        while (to < pts.length && pts[to].h === pts[to - 1].h + 1) to++;   // from..to-1 이 이어진 덩어리
        const at = [];   // 이 칸과 다음 칸 사이에서 바뀐다
        for (let i = from; i + 1 < to; i++) if (pts[i].v < 0 !== pts[i + 1].v < 0) at.push(i);
        for (;;) {   // 잠깐 살짝 넘어갔다 돌아온 것은 흔들림이다 — 작은 것부터 앞뒤를 함께 지운다
            let small = -1, low = MIN_TURN;
            for (let k = 0; k + 1 < at.length; k++) {
                const most = Math.max(...pts.slice(at[k] + 1, at[k + 1] + 1).map(p => Math.abs(p.v)));
                if (most < low - 1e-9) { low = most; small = k; }   // 1e-9: 같은 크기일 때 계산 끝자리 차이로 서버와 위젯이 다른 것을 지우지 않게
            }
            if (small < 0) break;
            at.splice(small, 2);
        }
        for (const i of at) out.push(Math.round((pts[i].h + pts[i].v / (pts[i].v - pts[i + 1].v)) * 6) * 10);
    }
    return out;
}

module.exports = { MIN_SWING, km, nearest, currentEvents, turns };
