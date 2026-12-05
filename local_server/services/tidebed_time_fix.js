/**
 * ============================================================================
 * 파일명: local_server/services/tidebed_time_fix.js
 * 역할  : TideBED 응답의 「그 지점 시각(slctdDt)」 날짜가 하루 틀려 오는 것을 바로잡는다.
 *         (초보자용: 기준 표준항 시각(obsrvnDt)은 맞는데, 지점 시각의 날짜만 하루 앞당겨 오는 기준항이 있다 —
 *          그 지점 시각을 「기준항 시각 + 조시차」로 다시 계산해 넣는다.)
 * ----------------------------------------------------------------------------
 * [왜 — 실제 응답으로 확인 2026-11-29]
 *   기준항이 벽파진인 지점은 obsrvnDt 「2027-01-03 00:00」 → slctdDt 「2027-01-02 00:08」 처럼 **날짜만 하루 이르다**
 *   (조시차 +8분). 벽파진 곡선의 고·저조는 조석예보 API 의 01-03 값과 obsrvnDt 로 맞는다(01-24: 06:42 저 −61 · 12:50 고 411 · 19:25 저 15 —
 *   API 와 1분 안) → 틀린 것은 slctdDt 의 날짜다. 기준항 122곳(2027 임의항 1,363곳 × 12일) 중 이렇게 오는 것은 **벽파진 하나**였다
 *   (우수영항·둔전리·죽전리·울돌목·전두리 — 이 다섯은 12일 대조가 0건이 돼 검사를 그냥 통과했다).
 *   slctdDt 날짜로 줄을 고르는 곳(바텀시트 tide_collector.collectAndSaveTideData · 앵커 곡선 tide_curve_edges.splitByDate ·
 *   peak_finder)은 그 지역에서 **다른 날 물때**를 그날 것으로 쓰게 된다.
 *
 * [바로잡는 법]
 *   조시차 = (slctdDt 의 시·분) − (obsrvnDt 의 시·분) 을 −12시간~+12시간으로 맞춘 값(우리 나라 조시차는 수십 분~1시간 남짓).
 *   slctdDt = obsrvnDt + 조시차 로 다시 쓴다. 날짜가 맞게 온 줄은 그대로 같은 값이 나온다(바뀌지 않는다).
 *   조시차가 ±4시간을 넘으면 손대지 않고 콘솔에 알린다(형식이 바뀐 응답을 조용히 덮지 않게).
 *
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 없음
 *  - 나를 쓰는 곳  : services/tide_collector.js collectTideBedPages(바텀시트·앵커 수집기 공통 입구) ·
 *                    scripts/collect_tidebed_verify.js · scripts/collect_tidebed_fullyear.js(1년치 미리 받기)
 *  - 검사          : scripts/test_tidebed_time_fix.js
 * [로드 순서] require 전용(부작용 없음).
 * ============================================================================
 */
'use strict';

const pad = n => String(n).padStart(2, '0');
const MAX_SHIFT_MIN = 240;   // 조시차 상한 4시간 — fixSlctdDates 안의 까닭 참고

/**
 * 'YYYY-MM-DD HH:MM' → 절대 분(1970 기준, 시각대 무시 — 문자열의 날짜·시각을 그대로 셈).
 * 예: '2027-01-03 00:08' → 28922408
 * @param {string} s
 * @returns {number|null}
 * [연계] ← fixSlctdDates · 같은 파일
 */
function toAbsMin(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000;
}

/**
 * 절대 분 → 'YYYY-MM-DD HH:MM'.
 * 예: 28922408 → '2027-01-03 00:08'
 * @param {number} min
 * @returns {string}
 * [연계] ← fixSlctdDates
 */
function fromAbsMin(min) {
    const d = new Date(min * 60000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * TideBED 줄들의 slctdDt 를 obsrvnDt + 조시차로 다시 쓴다(그 자리에서 고치고 고친 줄 수를 돌려준다).
 * 예: [{obsrvnDt:'2027-01-03 00:00', slctdDt:'2027-01-02 00:08'}] → slctdDt '2027-01-03 00:08', 반환 1
 *     [{obsrvnDt:'2027-01-03 23:59', slctdDt:'2027-01-04 00:06'}] → 그대로(이미 맞음), 반환 0
 * @param {Array<{obsrvnDt?:string, slctdDt?:string}>} items
 * @returns {number} 날짜를 고친 줄 수
 * [연계] ← services/tide_collector.js collectTideBedPages · scripts/collect_tidebed_verify.js day · scripts/collect_tidebed_fullyear.js day
 *        바텀시트·앵커 곡선·1년치 미리 받기가 모두 slctdDt 날짜로 그날 줄을 고르므로, 그 전에 한 번 바로잡으려고 부른다.
 */
function fixSlctdDates(items) {
    if (!Array.isArray(items)) return 0;
    let fixed = 0, skipped = 0;
    for (const it of items) {
        if (!it || !it.slctdDt || !it.obsrvnDt) continue;
        const o = toAbsMin(it.obsrvnDt), s = toAbsMin(it.slctdDt);
        if (o == null || s == null) continue;
        let shift = ((s - o) % 1440 + 1440) % 1440;   // 시·분 차이(0~1439)
        if (shift > 720) shift -= 1440;                // −12시간~+12시간
        // 상한 4시간: 이 상한이 없으면 응답 형식이 바뀌어 시·분이 엉뚱해져도 날짜를 조용히 덮어쓴다(2026-11-29 독립 검토 3).
        //   우리 나라 조시차는 수십 분~1시간 남짓(한림 +1시간6분)이라 4시간을 넘으면 손대지 않고 알린다.
        if (Math.abs(shift) > MAX_SHIFT_MIN) { skipped++; continue; }
        const want = fromAbsMin(o + shift);
        if (it.slctdDt.slice(0, 16) !== want) { it.slctdDt = want + it.slctdDt.slice(16); fixed++; }
    }
    if (skipped) console.warn(`[tidebed_time_fix] 조시차가 ±${MAX_SHIFT_MIN / 60}시간을 넘는 줄 ${skipped}건 — 날짜를 바꾸지 않았다(응답 형식 확인 필요)`);
    return fixed;
}

module.exports = { fixSlctdDates, toAbsMin, fromAbsMin };
