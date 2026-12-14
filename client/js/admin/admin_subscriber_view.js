/**
 * ============================================================================
 * 파일명: js/admin/admin_subscriber_view.js
 * 역할: 관리자 「구독 현황」 화면의 **계산만** 한다 — 구독자 수를 합계 / ANDROID(설치 앱) / iOS(아이폰·아이패드 홈 화면 앱)로
 *       나눠 읽고, 날짜별 줄과 증감을 만든다. 화면을 그리는 일은 admin.js 가 한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음(순수 계산)
 *  - 서버 API      : 직접 부르지 않는다. admin.js 가 받은 GET /api/push-subscriber-stats(platforms) · GET /api/subscriber-history 응답을 넘겨받는다
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : js/admin/admin.js renderSubscriberTab · local_server/scripts/test_subscriber_platform.js(검사)
 * [로드 순서] admin.js 보다 먼저(index2.html). 다른 파일에 기대지 않는다.
 * ----------------------------------------------------------------------------
 * 사용자 요청(2026-12-12): 「푸시알림 구독자를 [총 계(앱, IOS)] [ ANDROID ][ IOS ] 가로로 2개 배치 으로 나눠서 기록해야하고,
 *   그 아래에는 증감 현황을 ANDROID, IOS로 구분해야하고 그 아래 표를 하나로 만들되, 합계, ANDROID, IOS 로 필터를 적용하면 좋을 것 같은데 ?」
 *   설계: js/push/web_push_stage2.design.md §12-1
 *
 * [일별 기록 한 줄의 꼴] { total, fcm, web, active?, masterOff?, osBlocked?, android?:{active,…}, ios?:{active,…} }
 *   - active 는 2026-11-18 부터(그 전은 등록 기기 수 total 뿐) · android/ios 는 나눠 세기 시작한 날부터 있다.
 * ============================================================================
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AdminSubView = factory();
})(typeof window !== 'undefined' ? window : this, function () {
    'use strict';

    /**
     * 어느 날의 구독자 수 한 칸을 읽는다.
     * 예: val(history, '2026-12-12', 'ios') → 4   ·   나눠 세기 전 날의 ios → null(「0명」이 아니라 「기록 없음」)
     * @param {object} history - 날짜 → 일별 기록
     * @param {string} date - 'YYYY-MM-DD'
     * @param {'all'|'android'|'ios'} plat
     * @returns {number|null} 기록이 없으면 null
     * [연계] ← diff / rows.  왜 null 인가: 0 으로 그리면 「아이폰 구독자가 0명이었다」로 읽힌다 — 실제로는 세지 않았던 날이다.
     *   ANDROID 는 나눠 세기 전이라도 그날 웹 줄이 0 이었으면 합계가 곧 ANDROID 라 그 값을 쓴다(과거 추이가 끊기지 않게).
     */
    function val(history, date, plat) {
        var h = history && history[date];
        if (!h) return null;
        var all = (h.active != null) ? h.active : h.total;
        if (plat === 'all') return (all != null) ? all : null;
        if (h[plat] && h[plat].active != null) return h[plat].active;
        if (plat === 'android' && !h.android && !h.ios && !(h.web > 0)) return (all != null) ? all : null;
        return null;
    }

    /** 그날 기록이 「기준 변경 전」(실제 수신자가 아니라 등록 기기 수)인가. iOS 는 그 시절 기록 자체가 없어 해당 없다.
     * @param {object} history @param {string} date @returns {boolean}  [연계] ← diff / rows */
    function isPre(history, date) {
        var h = history && history[date];
        return !!h && h.active == null;
    }

    /**
     * 지금 값과 과거 어느 날을 견준다(증감 현황 표의 한 칸).
     * 예: diff(history, 1268, '2026-12-13', 'all') → 3   ·   기록 없는 날 → null(N/A)   ·   기준 변경 전 날 → 'basis'
     * @param {object} history @param {number} current - 지금 값 @param {string} pastDate @param {'all'|'android'|'ios'} plat
     * @returns {number|null|'basis'}
     * [연계] ← admin.js 증감 현황 표.  왜 'basis': 등록 기기 수와 실제 수신자 수를 서로 빼면 가짜 증감이 나온다.
     */
    function diff(history, current, pastDate, plat) {
        if (!history || !history[pastDate]) return null;
        if (plat !== 'ios' && isPre(history, pastDate)) return 'basis';
        var past = val(history, pastDate, plat);
        return (past == null || current == null) ? null : current - past;
    }

    /**
     * 추이 그래프·상세 표에 쓸 줄을 만든다(오래된 것 → 새 것).
     * 예: rows(history, 'weekly') → [{date:'2026-12-07', label:'2026-12-07 주', short:'12-07~', all:1265, android:1259, ios:6, pre:false}, …]
     * @param {object} history
     * @param {'daily'|'weekly'|'monthly'} type - 일별=최근 30일 · 주간=주(월요일 시작)의 마지막 기록, 최근 12주 · 월별=달의 마지막 기록, 최근 12달
     * @returns {{date:string,label:string,short:string,all:number|null,android:number|null,ios:number|null,pre:boolean}[]}
     * [연계] ← admin.js switchSubHistoryType
     */
    function rows(history, type) {
        var dates = Object.keys(history || {}).sort();
        var picked = [];   // [{key, date, label, short}]
        if (type === 'daily') {
            dates.slice(-30).forEach(function (d) { picked.push({ key: d, date: d, label: d, short: d.substring(5) }); });
        } else {
            var bucket = {};
            dates.forEach(function (d) {
                var key;
                if (type === 'weekly') {
                    var o = new Date(d + 'T00:00:00Z');
                    o.setUTCDate(o.getUTCDate() - (o.getUTCDay() || 7) + 1);   // 그 주의 월요일
                    key = o.toISOString().split('T')[0];
                } else key = d.substring(0, 7);
                bucket[key] = d;   // 날짜순이라 마지막에 남는 것이 그 묶음의 마지막 기록
            });
            Object.keys(bucket).sort().slice(-12).forEach(function (k) {
                picked.push(type === 'weekly' ? { key: bucket[k], date: k, label: k + ' 주', short: k.substring(5) + '~' }
                    : { key: bucket[k], date: k, label: k, short: k });
            });
        }
        return picked.map(function (p) {
            return {
                date: p.date, label: p.label, short: p.short, pre: isPre(history, p.key),
                all: val(history, p.key, 'all'), android: val(history, p.key, 'android'), ios: val(history, p.key, 'ios')
            };
        });
    }

    /**
     * 줄마다 「바로 앞 줄 대비 증감」을 붙인다.
     * 예: withDiff(rows(history,'daily'), 'ios') → [{…, value:null, diff:null}, {…, value:4, diff:null}, {…, value:6, diff:2}]
     * @param {object[]} list - rows() 결과  @param {'all'|'android'|'ios'} plat
     * @returns {object[]} 각 줄 + value(그 칸 값) + diff(number|null)
     * [연계] ← admin.js 상세 표.  앞 줄이 없거나·기록이 없거나·기준이 다르면(pre 가 서로 다름) null.
     */
    function withDiff(list, plat) {
        return list.map(function (r, i) {
            var prev = i > 0 ? list[i - 1] : null;
            var d = null;
            if (prev && r[plat] != null && prev[plat] != null && (plat === 'ios' || prev.pre === r.pre)) d = r[plat] - prev[plat];
            var out = {}; for (var k in r) out[k] = r[k];
            out.value = r[plat]; out.diff = d;
            return out;
        });
    }

    /**
     * 통계 응답에서 「지금」 숫자 세 묶음을 꺼낸다.
     * 예: now(stats) → { all:{total,active,masterOff,osBlocked,recent30}, android:{…}, ios:{…} }
     * @param {object} stats - GET /api/push-subscriber-stats 응답
     * @returns {{all:object, android:object|null, ios:object|null}} 옛 서버(platforms 없음)면 android·ios 는 null — 화면이 「나눠 세지 못함」으로 보인다
     * [연계] ← admin.js 총계·ANDROID·iOS 카드
     */
    function now(stats) {
        var s = stats || {};
        var p = s.platforms || null;
        return {
            all: {
                total: s.totalSubscribers, active: (typeof s.activeSubscribers === 'number') ? s.activeSubscribers : s.totalSubscribers,
                masterOff: s.masterOffCount, osBlocked: s.osBlockedCount, recent30: s.recent30Count
            },
            android: p && p.android ? p.android : null,
            ios: p && p.ios ? p.ios : null
        };
    }

    return { val: val, isPre: isPre, diff: diff, rows: rows, withDiff: withDiff, now: now };
});
