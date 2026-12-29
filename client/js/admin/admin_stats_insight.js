/**
 * ============================================================================
 * 파일명: js/admin/admin_stats_insight.js
 * 역할: 관리자 「종합 통계」의 새 짜임 — 위쪽 주제 탭 7개(요약 · 이용자 · 이용 패턴 · 특보 반응 · 기능 · 직군 · 위젯)를 그리고,
 *       새로 생긴 화면(요약 · 사용 상태 · 이용 패턴 · 특보 반응 · 직군별 이용 · 위젯)을 채운다.
 *       전부터 있던 화면(구독 현황 · 방문자 통계 · 사용량 통계 · 소속 분포)은 다시 만들지 않고 그대로 불러다 넣는다.
 * ----------------------------------------------------------------------------
 * 사용자 요청(2026-12-14):
 *   「종합통계탭에 반영해보고 그 탭의 ui를 어떻게 수정해서 효율적으로 화면을 볼 수 있을지도 고민해서 시안을 만들어줘.」
 *   「A안」 — 짜임 시안 A(요약 + 주제 탭)로 확정.
 *   「4번안이 좋겠는데 아래 새로생긴 부분은 아코디언으로 접을수있게 해줘」 — 「사용 상태」 칸은 접었다 펴기(처음엔 접힘, 접힌 줄에도 숫자 요약).
 *   설계: local_server/services/stats_upgrade.design.md 7장
 *   4단계(같은 날 「고도화는 네가 말한대로 모든 안에 대해서 작동하도록 수정해줘. 진행하자」): 이용 패턴 탭에 「한 번 열면 얼마나 머무나」,
 *   이용자 탭에 접었다 펴는 칸 둘 — 「처음 설정 과정」 · 「관심해역 (모든 폰)」(둘 다 처음엔 접힘). 설계 8장.
 *   위젯 탭(2026-12-29): 「위젯을 깔아놓은 사람을 카운트할수있을까 어떤종류로 깔앗는지 등 통계낼수잇게」 → 시안 「가안 · 한 장 요약」. 설계 9장.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/admin/admin.js(renderSubscriberTab · renderAffiliationTab · 관리자 열쇠를 붙이는 fetch 래퍼)
 *                    js/admin/admin_collect.js(renderUnifiedStatsContent 방문자 통계 · renderUsageStatsContent 사용량 통계)
 *                    js/admin/admin_subscriber_view.js(AdminSubView — 「알림 받는 사람」의 어제 대비)
 *                    js/shared/utils/usage_keys.js(USAGE_FEATURE_LABELS — 기능 키의 한글 이름)
 *  - 서버 API      : GET /api/admin/stats/insight?days=&kind= (routes/usage.js → services/stats_insight.js — 숫자의 기준은 그 파일 주석)
 *                    GET /api/push-subscriber-stats · /api/subscriber-history (요약의 「알림 받는 사람」) · GET /api/stats/usage (기능 탭의 덧붙임)
 *  - 마크업        : 없음 — 넘겨받은 칸 안에 직접 만든다. 모양은 style.css 의 .csi-* (이 파일 전용)
 *  - 나를 쓰는 곳  : js/admin/admin.js renderUnifiedComprehensiveStats(틀) · renderSubscriberTab(「사용 상태」 칸을 끼울 자리 #csi-use-status)
 *                    local_server/scripts/test_stats_insight.js(검사)
 * [로드 순서] admin_subscriber_view.js 다음 · admin.js 이전(index2.html). 이 파일은 불릴 때에야 다른 파일의 함수를 찾으므로
 *             admin.js · admin_collect.js 보다 먼저 실려도 된다.
 * ----------------------------------------------------------------------------
 * [숫자를 보일 때의 약속] 「기록이 없다」와 「0이다」가 같아 보이면 안 된다(CLAUDE.md — 조용한 것이 이상 없는 것처럼 보이면 안 된다).
 *   - 새 기록(폰별 접속·푸시 누름)은 반영한 날부터 쌓인다. 화면마다 「기록 시작 M월 D일 · N일째」를 적고, 30일이 차기 전이면 작게 나온다고 적는다.
 *   - 아직 낼 수 없는 숫자(다시 오는 비율 등)는 0% 가 아니라 「아직 · M월 D일부터」로 적는다.
 * ============================================================================
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else root.AdminStatsInsight = factory(root);
})(typeof window !== 'undefined' ? window : this, function (root) {
    'use strict';

    var TABS = [
        { id: 'summary', name: '요약' },
        { id: 'users', name: '이용자' },
        { id: 'patterns', name: '이용 패턴' },
        { id: 'alerts', name: '특보 반응' },
        { id: 'features', name: '기능' },
        { id: 'jobs', name: '직군' },
        { id: 'widgets', name: '위젯' }
    ];
    // 탭마다 실제로 먹히는 조건만 보인다 — 먹히지 않는 조건을 보이면 바꿔도 숫자가 그대로라 고장으로 보인다.
    var FILTERS = { summary: [], users: [], patterns: ['days', 'kind'], alerts: ['days'], features: [], jobs: ['days', 'kind'], widgets: ['days'] };
    var DAY_OPTS = [[7, '최근 7일'], [30, '최근 30일'], [90, '최근 90일']];
    var KIND_OPTS = [['all', '전체'], ['android', '안드로이드'], ['ios', '아이폰'], ['web', '브라우저·PC']];
    var KEY_USE_OPEN = 'seagnal_admin_use_status_open';     // 「사용 상태」를 펼쳐 뒀나(그 폰에 기억)
    var KEY_VISIT_OPEN = 'seagnal_admin_visitors_open';     // 「방문자」를 펼쳐 뒀나
    var ALERT_PAGE = 20;                                    // 푸시 목록을 한 번에 보이는 줄 수 — 90일이면 수백 줄이라 한꺼번에 그리면 화면이 길어진다
    var MIN_BEFORE = 5;                                     // 「눈에 띄는 점」에 접속 변화를 올리려면 앞 3시간에 이만큼은 왔어야 한다 — 1대→3대 같은 우연을 「3배」로 내세우지 않게
    var MIN_JOB_DEVICES = 3;                                // 「눈에 띄는 점」에 직군을 올리려면 쓴 폰이 이만큼은 돼야 한다 — 한두 대의 버릇을 직군 특성으로 내세우지 않게

    var KEY_ONBOARD_OPEN = 'seagnal_admin_onboard_open';        // 「처음 설정 과정」 칸을 펼쳐 뒀나('1')
    var KEY_ZONES_OPEN = 'seagnal_admin_zones_all_open';            // 「관심해역(모든 폰)」 칸을 펼쳐 뒀나('1')
    // 튜토리얼 대목 이름(서버 services/app_events.js STAGES 와 같은 차례)
    var STAGE_NAMES = { start: '튜토리얼 시작', zone: '① 관심해역 들어감', zone_done: '① 관심해역 저장', push: '② 특보 알림', tide: '③ 조석 확인', wx: '④ 해양기상정보', done: '끝까지 마침' };
    var DWELL_LABELS = ['30초 미만', '30초~2분', '2~10분', '10~30분', '30분 넘게'];   // 서버 DWELL_EDGES [30,120,600,1800] 와 같은 칸
    var DWELL_TAB_NAMES = { weather: '특보정보', ocean_map: '해양종합정보', ocean_life: '해양안전생활', news_hub: '뉴스·공지·어황' };

    // 홈 화면 위젯의 종류(서버 services/widget_installs.js KIND_OF 와 같은 이름) — 묶음마다 [묶음, 이름, 색, [[종류, 줄 이름], …]]
    var WIDGET_KINDS = [
        ['warn', '특보 지도', '#3987e5', [['warn', '한 종류']]],
        ['graph', '조석 그래프형', '#d95926', [['graph5', '세로 5칸'], ['graph3', '세로 3칸'], ['graph2', '세로 2칸']]],
        ['text', '조석 글자형', '#199e70', [['text5', '세로 5칸'], ['text3', '세로 3칸'], ['text2', '세로 2칸']]]
    ];
    var SHADES = ['#8fb8ee', '#5a8fd8', '#2f62b0'];         // 크기·글자 크기처럼 차례가 있는 셋(옅음 → 진함)

    var state = { tab: 'summary', days: 30, kind: 'all' };
    var cache = {};       // 'days|kind' → 응답을 기다리는 Promise. 한 화면 안에서 같은 숫자를 두 번 받지 않게(이용자 탭의 「사용 상태」 등). 탭 버튼을 누를 때마다 비운다 — 오래 열어 둔 화면에 옛 숫자가 남지 않게
    var alertShown = ALERT_PAGE;

    // ───────────────────────────── 작은 도우미 ─────────────────────────────

    /** HTML 에 넣어도 안전한 글자로. 예: esc('<b>') → '&lt;b&gt;'
     * @param {*} s  @returns {string}
     * [연계] ← 이 파일의 모든 그리기 — 푸시 제목·소속 이름은 사람이 쓴 글이라 그대로 넣으면 안 된다 */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }

    /** 숫자에 쉼표. 예: n(1529) → '1,529' · n(null) → '–'
     * @param {number|null} v  @returns {string}
     * [연계] ← 이 파일의 모든 그리기 */
    function n(v) {
        return (typeof v === 'number' && isFinite(v)) ? v.toLocaleString('ko-KR') : '–';
    }

    /** 비율(정수 %). 예: pct(42, 100) → 42 · pct(1, 0) → null(낼 수 없음)
     * @param {number} part  @param {number} whole  @returns {number|null}
     * [연계] ← 이용률·다시 오는 비율·누른 비율 */
    function pct(part, whole) {
        return (typeof part === 'number' && typeof whole === 'number' && whole > 0) ? Math.round(part / whole * 100) : null;
    }

    /** 비율을 글자로. 예: pctText(42, 100) → '42%' · pctText(1, 0) → '–'
     * @param {number} part  @param {number} whole  @returns {string}
     * [연계] ← 이 파일의 그리기 */
    function pctText(part, whole) {
        var p = pct(part, whole);
        return p == null ? '–' : p + '%';
    }

    /** 날짜 글자를 「M월 D일」로. 예: md('2026-12-14') → '12월 14일'
     * @param {string} date - 'YYYY-MM-DD'  @returns {string}
     * [연계] ← 기록 시작일·「언제부터」 안내 */
    function md(date) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
        return m ? (+m[2]) + '월 ' + (+m[3]) + '일' : '';
    }

    /** 시각(밀리초)을 KST 「MM.DD HH:MM」으로. 예: when(Date.UTC(2026, 11, 11, 5, 20)) → '12.11 14:20'
     * @param {number} ms  @returns {string}
     * [연계] ← 푸시 목록 */
    function when(ms) {
        var d = new Date(ms + 9 * 3600000);
        var p = function (v) { return String(v).padStart(2, '0'); };
        return p(d.getUTCMonth() + 1) + '.' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
    }

    /** 알림 종류(templateId)를 화면의 묶음 이름으로. 예: alertCat('time_ef_change') → '시각 변경' · alertCat('publish') → '발표'
     * @param {string} tid  @returns {string}
     * [연계] ← 푸시 목록 · 알림 종류별 누른 비율. 묶는 방식은 발송 이력 화면(push/alert_push.js 의 분류)과 같다.
     *   모르는 값은 버리지 않고 그 글자 그대로 보인다(새 종류가 생겼는데 이름이 없다는 것이 보이게). */
    function alertCat(tid) {
        var t = String(tid || '');
        if (t === 'publish') return '발표';
        if (t === 'active') return '발효';
        if (t === 'release') return '해제';
        if (/^(child_)?time_/.test(t) || /_extend$/.test(t)) return '시각 변경';
        if (/^(level|type)_/.test(t)) return '등급·종류 바뀜';
        if (t === 'escalation' || t === 'escalation_change') return '격상 가능성';
        if (t === 'prelim_cancel') return '예비특보 취소';
        if (t === 'typhoon') return '태풍';
        if (t === 'custom') return '직접 발송';
        return t || '종류 없음';
    }

    /** 기능 키의 짧은 한글 이름(묶음 앞말을 뺀 것). 예: featName('tab.weather') → '특보정보 탭' · 이름표에 없으면 키 그대로
     * @param {string} key  @returns {string}
     * [연계] ← 직군별 「즐겨 보는 것」 · 기능 탭의 덧붙임. 이름표: js/shared/utils/usage_keys.js */
    function featName(key) {
        var T = root.USAGE_FEATURE_LABELS || {};
        if (!key) return '–';
        if (!Object.prototype.hasOwnProperty.call(T, key)) return key === '_unknown' ? '이름표 없음' : String(key);
        var parts = String(T[key]).split(' · ');
        if (parts.length >= 3 && /^(누름|켬)$/.test(parts[parts.length - 1])) parts.pop();
        return parts.length > 1 ? parts.slice(1).join(' · ') : parts[0];
    }

    /** 가로 막대 한 줄. 예: barRow('매일형', 13, '118 · 13%') → 이름 | 막대(13%) | 오른쪽 글자
     * @param {string} label  @param {number|null} percent - 0~100, null 이면 빈 막대  @param {string} right  @param {string} [color]
     * @returns {string}
     * [연계] ← 빈도 무리 · 다시 오는 비율 · 누르기까지 · 종류별 · 직군별 이용률 */
    function barRow(label, percent, right, color) {
        var w = percent == null ? 0 : Math.max(0, Math.min(100, percent));
        return '<div class="csi-bar-row"><span class="csi-bar-label">' + esc(label) + '</span>'
            + '<span class="csi-bar"><i style="width:' + w + '%;' + (color ? 'background:' + color + ';' : '') + '"></i></span>'
            + '<span class="csi-bar-right">' + right + '</span></div>';
    }

    /** 카드 한 장. 예: card('몇 시에 많이 쓰나', '<div>…</div>')
     * @param {string} title  @param {string} body - 이미 안전한 HTML  @param {string} [attr] - 카드에 붙일 속성 글자
     * @returns {string}
     * [연계] ← 이 파일의 모든 탭 */
    function card(title, body, attr) {
        return '<div class="csi-card"' + (attr ? ' ' + attr : '') + '>' + (title ? '<div class="csi-title">' + title + '</div>' : '') + body + '</div>';
    }

    /** 「기록 시작」 안내 한 줄. 예: recordNote({start:'2026-12-14', days:3}) → '새 기록 기준 · 기록 시작 12월 14일(3일째) — 30일이 차기 전에는 숫자가 실제보다 작게 나옵니다.'
     * @param {{start:string|null, days:number}} record  @returns {string} 안전한 HTML
     * [연계] ← 요약 · 사용 상태 · 이용 패턴 */
    function recordNote(record) {
        if (!record || !record.start) return '<div class="csi-note csi-warn">아직 새 기록이 없습니다. 폰이 앱을 한 번 열어야 쌓이기 시작합니다.</div>';
        var early = record.days < 30;
        return '<div class="csi-note' + (early ? ' csi-warn' : '') + '">새 기록 기준 · 기록 시작 ' + md(record.start) + '(' + n(record.days) + '일째)'
            + (early ? ' — 30일이 차기 전에는 숫자가 실제보다 작게 나옵니다.' : '') + '</div>';
    }

    /** 하루 사용자 추이를 선 그림(SVG)으로. 기록이 없는 날(null)은 선을 잇지 않는다.
     * 예: trendSvg([{date:'2026-12-13', n:null}, {date:'2026-12-14', n:8}]) → '<svg …>…</svg><div>…</div>'
     * @param {{date:string, n:number|null}[]} daily  @returns {string} 안전한 HTML
     * [연계] ← 요약 · 이용 패턴 */
    function trendSvg(daily) {
        var pts = (daily || []);
        var vals = pts.filter(function (p) { return typeof p.n === 'number'; });
        if (!vals.length) return '<div class="csi-empty">이 기간에는 아직 기록이 없습니다.</div>';
        var max = Math.max.apply(null, vals.map(function (p) { return p.n; })) || 1;
        var W = 300, H = 64, PAD = 4;
        var x = function (i) { return pts.length > 1 ? PAD + (W - 2 * PAD) * i / (pts.length - 1) : W / 2; };
        var y = function (v) { return H - PAD - (H - 2 * PAD) * v / max; };
        var d = '', pen = false, dots = '';
        pts.forEach(function (p, i) {
            if (typeof p.n !== 'number') { pen = false; return; }
            d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.n).toFixed(1) + ' ';
            pen = true;
            if (vals.length <= 3) dots += '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(p.n).toFixed(1) + '" r="2.5" fill="#fbbf24"/>';
        });
        var last = vals[vals.length - 1];
        return '<svg class="csi-trend" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="하루 사용자 추이">'
            + '<path d="' + d + '" fill="none" stroke="#fbbf24" stroke-width="2" vector-effect="non-scaling-stroke"/>' + dots + '</svg>'
            + '<div class="csi-axis"><span>' + md(pts[0].date) + '</span><span>가장 많은 날 ' + n(max) + '대 · ' + md(last.date) + ' ' + n(last.n) + '대</span><span>' + md(pts[pts.length - 1].date) + '</span></div>';
    }

    /** 새 화면용 숫자를 서버에서 받는다(같은 조건은 탭 버튼을 다시 누를 때까지 한 번만).
     * 예: load(30, 'all').then(function (d) { d.status.recent30.total })
     * @param {number} days  @param {string} kind  @returns {Promise<object>}
     * [연계] → GET /api/admin/stats/insight (관리자 열쇠는 admin.js 의 fetch 래퍼가 붙인다) */
    function load(days, kind) {
        var key = days + '|' + kind;
        if (!cache[key]) {
            var p = root.fetch('/api/admin/stats/insight?days=' + encodeURIComponent(days) + '&kind=' + encodeURIComponent(kind))
                .then(function (res) { if (!res.ok) throw new Error('서버 응답 ' + res.status); return res.json(); })
                // 실패한 응답은 붙잡아 두지 않는다(다시 열면 다시 받는다). 그 사이 새로 받기 시작한 것이 있으면 그것은 건드리지 않는다.
                .catch(function (e) { if (cache[key] === p) delete cache[key]; throw e; });
            cache[key] = p;
        }
        return cache[key];
    }

    /** 칸에 「불러오는 중」을 띄우고, 받으면 그리고, 실패하면 실패를 보인다(빈 화면으로 두지 않는다).
     * 예: fill(el, load(30, 'all'), function (d) { return '<div>…</div>'; })
     * @param {Element} el  @param {Promise<object>} promise  @param {function(object):string} draw  @param {function(object):void} [after] - 그린 뒤 할 일(버튼 잇기 등)
     * @returns {Promise<void>}
     * [연계] ← 새 화면의 모든 탭 */
    function fill(el, promise, draw, after) {
        var tabAtStart = state.tab, daysAtStart = state.days, kindAtStart = state.kind;
        el.innerHTML = '<div class="csi-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> 불러오는 중…</div>';
        return promise.then(function (d) {
            // 받는 사이에 탭·조건을 바꿨으면 늦게 온 답으로 덮어쓰지 않는다.
            if (!el.isConnected || state.tab !== tabAtStart || state.days !== daysAtStart || state.kind !== kindAtStart) return;
            el.innerHTML = draw(d);
            if (after) after(d);
        }).catch(function (e) {
            if (!el.isConnected) return;
            console.warn('[종합 통계] 불러오기 실패:', e && e.message);
            el.innerHTML = '<div class="csi-empty csi-warn">통계를 불러오지 못했습니다: ' + esc(e && e.message) + '</div>';
        });
    }

    // ───────────────────────────── 요약 ─────────────────────────────

    /** 「눈에 띄는 점」 문장들을 만든다(기록이 받쳐 줄 때만 — 억지로 채우지 않는다).
     * 예: highlights(d) → ['12.11 14:20 푸시(풍랑주의보 · 발표) — 보낸 시(時)부터 3시간 접속이 그 앞 3시간의 <b>2.4배</b>', '60일 넘게 안 연 휴면 폰 <b>402대</b>']
     * @param {object} d - /api/admin/stats/insight 응답  @returns {string[]} 안전한 HTML 조각들
     * [연계] ← drawSummary · 시험 */
    function highlights(d) {
        var out = [];
        var best = null;
        ((d.alerts && d.alerts.sends) || []).forEach(function (s) {
            if (s.after == null || !(s.before >= MIN_BEFORE)) return;
            var r = s.after / s.before;
            if (r >= 1.2 && (!best || r > best.r)) best = { r: r, s: s };
        });
        if (best) {
            out.push(esc(when(best.s.at)) + ' 푸시(' + esc([best.s.alert || best.s.title, alertCat(best.s.tid)].filter(Boolean).join(' · ')) + ') — 보낸 시(時)부터 3시간 접속이 그 앞 3시간의 <b>' + best.r.toFixed(1) + '배</b>');
        }
        var topJob = null;
        ((d.jobs && d.jobs.rows) || []).forEach(function (r) {
            if (r.name === '소속 미정' || r.devices < MIN_JOB_DEVICES) return;
            var per = r.events / r.devices;
            if (!topJob || per > topJob.per) topJob = { per: per, name: r.name };
        });
        if (topJob) out.push('한 대당 사용이 가장 많은 직군은 <b>' + esc(topJob.name) + '</b> (' + topJob.per.toFixed(1) + '건)');
        var st = d.status || {};
        if (st.all && st.all.dormant > 0) out.push((st.dormantDays || 60) + '일 넘게 안 연 휴면 폰 <b>' + n(st.all.dormant) + '대</b>');
        return out;
    }

    /** 요약 탭을 그린다. 예: drawSummary(d, subStats, history) → 숫자 4칸 + 눈에 띄는 점 + 하루 사용자 추이
     * @param {object} d - insight 응답(30일·전체)  @param {object|null} subStats - /api/push-subscriber-stats  @param {object|null} history - /api/subscriber-history
     * @returns {string} 안전한 HTML
     * [연계] ← renderSummary */
    function drawSummary(d, subStats, history) {
        var st = d.status, rec = d.record || {};
        var SV = root.AdminSubView;
        // ① 최근 30일 사용자 — 30일 전 일별 기록에 값이 있고, 그날 이미 기록이 30일 찼을 때만 견준다.
        //    (기록을 시작한 지 며칠 안 된 날의 값은 작게 찍혀 있어, 그것과 견주면 「크게 늘었다」로 잘못 보인다)
        var past = null;
        if (history) {
            var t = new Date(d.today + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 30);
            var h = history[t.toISOString().slice(0, 10)];
            if (h && h.use && typeof h.use.recent30 === 'number' && h.use.recordDays >= 30) past = h.use.recent30;
        }
        var diff30 = past == null ? '' : deltaHtml(st.recent30.total - past, '30일 전보다');
        // ② 알림 받는 사람 — 어제 대비(구독 현황과 같은 계산)
        var active = subStats ? ((typeof subStats.activeSubscribers === 'number') ? subStats.activeSubscribers : subStats.totalSubscribers) : null;
        var yDiff = '';
        if (SV && history && typeof active === 'number') {
            var y = new Date(d.today + 'T00:00:00Z'); y.setUTCDate(y.getUTCDate() - 1);
            var v = SV.diff(history, active, y.toISOString().slice(0, 10), 'all');
            if (typeof v === 'number') yDiff = deltaHtml(v, '어제보다');
        }
        // ④ 다시 오는 비율(4주)
        var r4 = ((d.patterns && d.patterns.retention) || []).filter(function (r) { return r.weeks === 4; })[0];
        var retHtml = (r4 && r4.cohort > 0)
            ? kpi('다시 오는 비율', pctText(r4.back, r4.cohort), '', '새로 온 폰 ' + n(r4.cohort) + '대 중 4주 뒤에도 쓴 폰')
            : kpi('다시 오는 비율', '아직', '', (r4 && r4.readyDay) ? md(r4.readyDay) + '부터 낼 수 있습니다' : '새 기록이 쌓여야 낼 수 있습니다', true);

        var hl = highlights(d);
        var extra = [];
        if (st.web30 > 0) extra.push('브라우저·PC 로 본 기기 ' + n(st.web30) + '대');
        if (st.unknownKind30 > 0) extra.push('종류를 모르는 기기 ' + n(st.unknownKind30) + '대');

        return '<div class="csi-grid2">'
            + kpi('최근 30일 사용자', n(st.recent30.total), '명', '등록 폰 ' + n(st.recent30.registered) + ' + 등록 없이 쓰는 폰 ' + n(st.recent30.unregistered) + (diff30 ? '<br>' + diff30 : ''), false, '#fbbf24')
            + kpi('알림 받는 사람', n(active), '명', (active == null ? '구독 통계를 받지 못했습니다' : '알림 켬 · 폰 권한 허용') + (yDiff ? '<br>' + yDiff : ''), false, '#60a5fa')
            + kpi('이용률', pctText(st.all.d30, st.all.registered), '', '등록 폰 ' + n(st.all.registered) + '대 중 최근 30일 안에 연 폰')
            + retHtml
            + '</div>'
            + card('눈에 띄는 점', hl.length ? '<ul class="csi-list">' + hl.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>'
                : '<div class="csi-empty">아직 내세울 만큼 기록이 쌓이지 않았습니다.</div>')
            + card('하루 사용자 추이 (최근 30일)', trendSvg(d.patterns && d.patterns.daily) + recordNote(rec))
            + (extra.length ? '<div class="csi-note">「최근 30일 사용자」는 앱(안드로이드 · 아이폰 홈 화면)으로 쓰는 폰입니다. 따로: ' + extra.join(' · ') + '.</div>' : '');
    }

    /** 늘었나 줄었나 한 줄. 예: deltaHtml(34, '30일 전보다') → '▲ 34 30일 전보다'
     * @param {number} v  @param {string} label  @returns {string} 안전한 HTML
     * [연계] ← drawSummary */
    function deltaHtml(v, label) {
        if (v === 0) return '<span class="csi-flat">변화 없음</span> ' + esc(label);
        return '<span class="' + (v > 0 ? 'csi-up' : 'csi-down') + '">' + (v > 0 ? '▲ ' : '▼ ') + n(Math.abs(v)) + '</span> ' + esc(label);
    }

    /** 큰 숫자 한 칸. 예: kpi('이용률', '60%', '', '등록 폰 1,529대 중 …')
     * @param {string} label  @param {string} value  @param {string} unit  @param {string} sub - 안전한 HTML  @param {boolean} [muted] - 아직 낼 수 없는 값이면 true  @param {string} [color]
     * @returns {string}
     * [연계] ← drawSummary */
    function kpi(label, value, unit, sub, muted, color) {
        return '<div class="csi-card csi-kpi"><div class="csi-kpi-label">' + esc(label) + '</div>'
            + '<div class="csi-kpi-value' + (muted ? ' csi-muted' : '') + '"' + (color && !muted ? ' style="color:' + color + ';"' : '') + '>' + esc(value)
            + (unit ? '<span class="csi-kpi-unit">' + esc(unit) + '</span>' : '') + '</div>'
            + '<div class="csi-kpi-sub">' + sub + '</div></div>';
    }

    /** 요약 탭 — 숫자 셋을 한꺼번에 받아 그린다. 구독 통계 둘은 못 받아도 나머지를 그린다.
     * @param {Element} el  @returns {Promise<void>}
     * [연계] ← switchTab */
    function renderSummary(el) {
        var json = function (url) { return root.fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function (e) { console.warn('[종합 통계] ' + url + ' 실패:', e && e.message); return null; }); };
        var all = Promise.all([load(30, 'all'), json('/api/push-subscriber-stats'), json('/api/subscriber-history')]);
        return fill(el, all, function (r) { return drawSummary(r[0], r[1], r[2]); });
    }

    // ───────────────────────────── 이용자 ─────────────────────────────

    /** 사용 상태 막대 한 줄(합계 · ANDROID · iOS). 예: useBar('합계', {registered:1529,d30:736,d60:391,dormant:402,unknown:0})
     * @param {string} label  @param {{registered:number,d30:number,d60:number,dormant:number,unknown:number}} b  @returns {string}
     * [연계] ← drawUseStatus */
    function useBar(label, b) {
        var w = function (v) { return b.registered > 0 ? (v / b.registered * 100).toFixed(2) : 0; };
        return '<div class="csi-use-row"><div class="csi-use-head"><b>' + esc(label) + '</b><span>등록 폰 ' + n(b.registered) + '</span></div>'
            + (b.registered > 0
                ? '<div class="csi-stack"><i style="width:' + w(b.d30) + '%;background:#34d399;"></i><i style="width:' + w(b.d60) + '%;background:#fbbf24;"></i>'
                    + '<i style="width:' + w(b.dormant) + '%;background:#64748b;"></i><i style="width:' + w(b.unknown) + '%;" class="csi-unknown"></i></div>'
                    + '<div class="csi-use-nums"><span style="color:#34d399;">' + n(b.d30) + '</span><span style="color:#fbbf24;">' + n(b.d60) + '</span><span style="color:#94a3b8;">' + n(b.dormant) + '</span>'
                    + (b.unknown > 0 ? '<span style="color:#64748b;">모름 ' + n(b.unknown) + '</span>' : '') + '</div>'
                : '<div class="csi-empty" style="padding:6px 0;">등록한 폰이 없습니다.</div>')
            + '</div>';
    }

    /** 「사용 상태」 칸(접었다 펴기)을 그린다. 예: drawUseStatus(d, false) → 접힌 줄(요약 숫자) · drawUseStatus(d, true) → 막대 그림까지
     * @param {object} d - insight 응답  @param {boolean} open  @returns {string} 안전한 HTML
     * [연계] ← mountUseStatus */
    function drawUseStatus(d, open) {
        var st = d.status, rec = d.record || {};
        var days = st.dormantDays || 60;
        var notes = ['휴면 폰에도 특보 알림은 그대로 나갑니다. 숫자만 따로 보여 주는 것입니다.'];
        if (st.rows !== st.all.registered) notes.push('같은 폰의 등록 줄은 한 대로 셌습니다(등록 기기 ' + n(st.rows) + '줄 → 폰 ' + n(st.all.registered) + '대).');
        if (st.all.unknown > 0) notes.push('마지막으로 연 때를 알 수 없는 폰 ' + n(st.all.unknown) + '대는 휴면에 넣지 않고 「모름」으로 따로 셌습니다.');
        if (st.adminRegistered > 0) notes.push('등록 폰에는 관리자 폰 ' + n(st.adminRegistered) + '대도 들어 있습니다(구독 현황의 등록 기기 수와 맞추려고 빼지 않았습니다). 「등록 없이 쓰는 폰」과 다른 탭에서는 관리자 폰을 뺍니다.');
        if (st.noDeviceId > 0) notes.push('등록 줄 ' + n(st.noDeviceId) + '개는 폰 번호가 없습니다. 그 폰이 새 기록에도 있으면 「등록 없이 쓰는 폰」에 한 번 더 세어질 수 있습니다.');
        if (!rec.start || rec.days < 30) notes.push('「등록 없이 쓰는 폰」은 새 기록으로 셉니다' + (rec.start ? '(기록 시작 ' + md(rec.start) + ' · ' + n(rec.days) + '일째)' : '(아직 기록 없음)') + '. 30일이 차기 전에는 실제보다 작게 나옵니다.');
        return '<button type="button" class="csi-acc-head" id="csi-use-toggle" aria-expanded="' + (open ? 'true' : 'false') + '">'
            + '<span><span class="csi-title" style="margin:0;display:block;">사용 상태</span>'
            + '<span class="csi-acc-sum">최근 30일 사용자 <b style="color:#fbbf24;">' + n(st.recent30.total) + '</b> · 휴면 <b style="color:#e2e8f0;">' + n(st.all.dormant) + '</b></span></span>'
            + '<span class="csi-acc-chev"><i class="fa-solid ' + (open ? 'fa-chevron-up' : 'fa-chevron-down') + '"></i></span></button>'
            + (open
                ? '<div class="csi-acc-body">'
                    + '<div class="csi-use-top"><div><div class="csi-kpi-label">최근 30일 사용자</div>'
                    + '<div class="csi-kpi-sub">등록 폰 중 ' + n(st.recent30.registered) + ' + 알림 등록 없이 쓰는 폰 ' + n(st.recent30.unregistered) + '</div></div>'
                    + '<div class="csi-kpi-value" style="color:#fbbf24;">' + n(st.recent30.total) + '<span class="csi-kpi-unit">명</span></div></div>'
                    + '<div class="csi-legend"><span><i style="background:#34d399;"></i>최근 30일 안에 엶</span><span><i style="background:#fbbf24;"></i>31~' + days + '일</span><span><i style="background:#64748b;"></i>휴면(' + days + '일 넘음)</span></div>'
                    + useBar('합계', st.all) + useBar('ANDROID', st.android) + useBar('iOS', st.ios)
                    + notes.map(function (x) { return '<div class="csi-note">' + x + '</div>'; }).join('')
                    + '</div>'
                : '');
    }

    /** 구독 현황 화면 안의 자리(#csi-use-status)에 「사용 상태」 칸을 넣는다. 펼침·접힘은 그 폰에 기억한다(처음엔 접힘).
     * 예: mountUseStatus(document.getElementById('csi-use-status'))
     * @param {Element|null} el  @returns {Promise<void>|undefined}
     * [연계] ← admin.js renderSubscriberTab(총계·ANDROID·iOS 카드 바로 아래) */
    function mountUseStatus(el) {
        if (!el) return undefined;
        el.className = 'csi-card';
        el.innerHTML = '<div class="csi-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> 사용 상태 불러오는 중…</div>';
        return load(30, 'all').then(function (d) {
            if (!el.isConnected) return;
            var open = false;
            try { open = root.localStorage.getItem(KEY_USE_OPEN) === '1'; } catch (e) { open = false; }
            var paint = function () {
                el.innerHTML = drawUseStatus(d, open);
                var btn = el.querySelector('#csi-use-toggle');
                if (btn) btn.onclick = function () {
                    open = !open;
                    try { root.localStorage.setItem(KEY_USE_OPEN, open ? '1' : '0'); }
                    catch (e) { console.warn('[종합 통계] 펼침 상태를 기억하지 못했다(저장소를 못 쓰는 폰) — 이번 화면에서만 바꾼다:', e && e.message); }
                    paint();
                };
            };
            paint();
        }).catch(function (e) {
            if (!el.isConnected) return;
            console.warn('[종합 통계] 사용 상태 불러오기 실패:', e && e.message);
            el.innerHTML = '<div class="csi-title" style="margin:0;">사용 상태</div><div class="csi-empty csi-warn">불러오지 못했습니다: ' + esc(e && e.message) + '</div>';
        });
    }

    /** 이용자 탭 — 알림 구독(전부터 있던 화면 · 그 안에 「사용 상태」가 끼워진다) + 방문자(접었다 펴기 · 펼칠 때 처음 그린다).
     * @param {Element} el  @returns {void}
     * [연계] ← switchTab → admin.js renderSubscriberTab · admin_collect.js renderUnifiedStatsContent */
    function renderUsers(el) {
        el.innerHTML = '<div class="csi-sec"><i class="fa-solid fa-bell"></i> 알림 구독</div><div id="csi-users-sub"></div>'
            + '<div class="csi-card" id="csi-onboard"></div><div class="csi-card" id="csi-zones"></div>'
            + '<div class="csi-card" id="csi-visitors"></div>';
        var sub = el.querySelector('#csi-users-sub');
        if (typeof root.renderSubscriberTab === 'function') root.renderSubscriberTab(sub);
        else sub.innerHTML = '<div class="csi-empty csi-warn">구독 현황 화면을 불러올 수 없습니다.</div>';

        var box = el.querySelector('#csi-visitors');
        var drawn = false;
        var paint = function () {
            var open = false;
            try { open = root.localStorage.getItem(KEY_VISIT_OPEN) === '1'; } catch (e) { open = false; }
            var head = box.querySelector('.csi-acc-head');
            if (!head) {
                box.innerHTML = '<button type="button" class="csi-acc-head" id="csi-visit-toggle"><span><span class="csi-title" style="margin:0;display:block;">방문자</span>'
                    + '<span class="csi-acc-sum">앱을 연 횟수 · 시간별·일별·월별 그래프</span></span><span class="csi-acc-chev"><i class="fa-solid fa-chevron-down"></i></span></button>'
                    + '<div class="csi-acc-body" id="csi-visit-body" style="display:none;"></div>';
                box.querySelector('#csi-visit-toggle').onclick = function () {
                    var now = box.querySelector('#csi-visit-body').style.display === 'none';
                    try { root.localStorage.setItem(KEY_VISIT_OPEN, now ? '1' : '0'); } catch (e) { console.warn('[종합 통계] 펼침 상태를 기억하지 못했다:', e && e.message); }
                    show(now);
                };
            }
            show(open);
        };
        var show = function (open) {
            var body = box.querySelector('#csi-visit-body');
            body.style.display = open ? '' : 'none';
            box.querySelector('#csi-visit-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
            box.querySelector('.csi-acc-chev i').className = 'fa-solid ' + (open ? 'fa-chevron-up' : 'fa-chevron-down');
            if (open && !drawn) {
                drawn = true;
                if (typeof root.renderUnifiedStatsContent === 'function') root.renderUnifiedStatsContent(body);
                else body.innerHTML = '<div class="csi-empty csi-warn">방문자 통계 화면을 불러올 수 없습니다.</div>';
            }
        };
        paint();

        // 처음 설정 과정 · 관심해역(모든 폰) — 기간·폰 종류와 관계없는 숫자라 「사용 상태」와 같은 응답(30일·전체)을 같이 쓴다
        var ob = el.querySelector('#csi-onboard'), zn = el.querySelector('#csi-zones');
        var wait = '<div class="csi-empty"><i class="fa-solid fa-circle-notch fa-spin"></i> 불러오는 중…</div>';
        ob.innerHTML = wait; zn.innerHTML = wait;
        load(30, 'all').then(function (d) {
            if (!ob.isConnected) return;
            mountAcc(ob, 'csi-onboard', '처음 설정 과정', KEY_ONBOARD_OPEN, drawOnboard(d.onboard));
            mountAcc(zn, 'csi-zones', '관심해역 (모든 폰)', KEY_ZONES_OPEN, drawZonesAll(d.zones));
        }).catch(function (e) {
            if (!ob.isConnected) return;
            console.warn('[종합 통계] 처음 설정 과정·관심해역 불러오기 실패:', e && e.message);
            ob.innerHTML = '<div class="csi-title" style="margin:0;">처음 설정 과정</div><div class="csi-empty csi-warn">불러오지 못했습니다: ' + esc(e && e.message) + '</div>';
            zn.innerHTML = '<div class="csi-title" style="margin:0;">관심해역 (모든 폰)</div><div class="csi-empty csi-warn">불러오지 못했습니다: ' + esc(e && e.message) + '</div>';
        });
    }

    /** 초를 읽기 쉬운 글자로. 예: dur(95) → '1분 35초' · dur(40) → '40초' · dur(3700) → '1시간 1분'
     * @param {number} sec  @returns {string}
     * [연계] ← drawDwell */
    function dur(sec) {
        var v = Math.round(Number(sec) || 0);
        if (v < 60) return v + '초';
        if (v < 3600) return Math.floor(v / 60) + '분' + (v % 60 ? ' ' + (v % 60) + '초' : '');
        return Math.floor(v / 3600) + '시간' + (Math.floor(v % 3600 / 60) ? ' ' + Math.floor(v % 3600 / 60) + '분' : '');
    }

    /** 「처음 설정 과정」 칸의 접힌 줄 글자와 펼친 내용을 만든다.
     * 예: drawOnboard({ stages:[{id:'start',n:40},{id:'zone',n:36},…,{id:'done',n:22}], devices:40, since:'2026-12-14' })
     *     → { sum:'시작 <b>40</b>대 → 끝까지 <b>22</b>대(55%)', body:'<div class="csi-bar-row">…' }
     * @param {{stages:{id:string,n:number}[], devices:number, since:string|null}|undefined} o - insight 응답의 onboard
     * @returns {{sum:string, body:string}} 둘 다 안전한 HTML
     * [연계] ← renderUsers / 숫자는 서버 services/stats_insight.js funnel */
    function drawOnboard(o) {
        if (!o || !Array.isArray(o.stages)) return { sum: '서버가 아직 이 숫자를 주지 않습니다', body: '<div class="csi-empty csi-warn">서버에 이 기능이 아직 반영되지 않았습니다.</div>' };
        var by = {}; o.stages.forEach(function (x) { by[x.id] = x.n; });
        var start = by.start || 0;
        if (!o.since || !start) return { sum: '아직 기록 없음', body: '<div class="csi-empty">아직 기록이 없습니다. 이 기능을 반영한 뒤 튜토리얼을 연 폰부터 셉니다.</div>' };
        var body = '<div class="csi-wide">' + o.stages.map(function (x) {
            return barRow(STAGE_NAMES[x.id] || x.id, pct(x.n, start), n(x.n) + '대 · ' + pctText(x.n, start), x.id === 'done' ? '#34d399' : '');
        }).join('') + '</div>'
            + '<div class="csi-note">기록 시작 ' + md(o.since) + ' — 그 뒤에 튜토리얼을 연 폰만 셉니다(전에 이미 마친 폰은 없습니다). 비율은 「튜토리얼 시작」 대비입니다.</div>'
            + '<div class="csi-note">「② 특보 알림」은 알림 허용을 물어야 하는 폰에서만 나오는 대목이라, 적다고 해서 거기서 그만둔 것은 아닙니다. '
            + '[건너뛰기]로 넘어간 폰도 다음 대목에 들어간 것으로 셉니다. 관리자 폰은 넣지 않았습니다.</div>';
        return { sum: '시작 <b style="color:#e2e8f0;">' + n(start) + '</b>대 → 끝까지 <b style="color:#34d399;">' + n(by.done || 0) + '</b>대(' + pctText(by.done || 0, start) + ')', body: body };
    }

    /** 「관심해역 (모든 폰)」 칸의 접힌 줄 글자와 펼친 내용을 만든다.
     * 예: drawZonesAll({ devices:120, picked:80, notPicked:40, counts:[{zone:'부산앞바다',n:31},…] })
     *     → { sum:'해역을 고른 폰 <b>80</b>대 · 안 고른 폰 <b>40</b>대', body:'…해역별 막대…' }
     * @param {{devices:number, picked:number, notPicked:number, counts:{zone:string,n:number}[]}|undefined} z - insight 응답의 zones
     * @returns {{sum:string, body:string}} 둘 다 안전한 HTML
     * [연계] ← renderUsers / 숫자는 서버 services/stats_insight.js zonesAll */
    function drawZonesAll(z) {
        if (!z || !Array.isArray(z.counts)) return { sum: '서버가 아직 이 숫자를 주지 않습니다', body: '<div class="csi-empty csi-warn">서버에 이 기능이 아직 반영되지 않았습니다.</div>' };
        if (!z.devices) return { sum: '아직 기록 없음', body: '<div class="csi-empty">아직 기록이 없습니다. 이 기능을 반영한 뒤 앱을 연 폰부터 셉니다.</div>' };
        var got = z.counts.filter(function (c) { return c.n > 0; }), none = z.counts.length - got.length;
        var body = barRow('고른 폰', pct(z.picked, z.devices), n(z.picked) + '대 · ' + pctText(z.picked, z.devices))
            + barRow('안 고른 폰', pct(z.notPicked, z.devices), n(z.notPicked) + '대 · ' + pctText(z.notPicked, z.devices), '#64748b')
            + '<div class="csi-title" style="margin-top:14px;">해역별 — 고른 폰 ' + n(z.picked) + '대 가운데</div>'
            + (got.length
                ? '<div class="csi-wide">' + got.map(function (c) { return barRow(c.zone, pct(c.n, z.picked), n(c.n) + '대 · ' + pctText(c.n, z.picked)); }).join('') + '</div>'
                    + (none > 0 ? '<div class="csi-note">아무도 고르지 않은 해역 ' + n(none) + '곳은 줄였습니다.</div>' : '')
                : '<div class="csi-empty">해역을 고른 폰이 아직 없습니다.</div>')
            + '<div class="csi-note">최근 30일 안에 앱을 연 폰 가운데 관심해역을 알려 온 ' + n(z.devices) + '대 기준(알림 등록을 안 한 폰과 브라우저로 연 기기도 들어갑니다). '
            + '「안 고른 폰」 = 해역을 하나도 끄지 않아 전부 켜져 있는 폰(전부 끈 폰은 「고른 폰」에 들어갑니다). 한 폰이 여러 해역을 고르므로 해역별 숫자를 더하면 폰 수보다 큽니다. 관리자 폰은 넣지 않았습니다.</div>';
        return { sum: '해역을 고른 폰 <b style="color:#fbbf24;">' + n(z.picked) + '</b>대 · 안 고른 폰 <b style="color:#e2e8f0;">' + n(z.notPicked) + '</b>대', body: body };
    }

    /** 접었다 펴는 칸 하나를 자리에 넣는다. 펼침·접힘은 그 폰에 기억한다(처음엔 접힘).
     * 예: mountAcc(box, 'csi-onboard', '처음 설정 과정', KEY_ONBOARD_OPEN, { sum:'시작 40대 → …', body:'<div>…</div>' })
     * @param {Element} box  @param {string} id - 버튼 id 앞머리  @param {string} title  @param {string} key - 저장 열쇠
     * @param {{sum:string, body:string}} part - 안전한 HTML  @returns {void}
     * [연계] ← renderUsers(처음 설정 과정 · 관심해역) */
    function mountAcc(box, id, title, key, part) {
        var open = false;
        try { open = root.localStorage.getItem(key) === '1'; } catch (e) { open = false; }
        var paint = function () {
            box.innerHTML = '<button type="button" class="csi-acc-head" id="' + id + '-toggle" aria-expanded="' + (open ? 'true' : 'false') + '">'
                + '<span><span class="csi-title" style="margin:0;display:block;">' + title + '</span><span class="csi-acc-sum">' + part.sum + '</span></span>'
                + '<span class="csi-acc-chev"><i class="fa-solid ' + (open ? 'fa-chevron-up' : 'fa-chevron-down') + '"></i></span></button>'
                + (open ? '<div class="csi-acc-body" id="' + id + '-body">' + part.body + '</div>' : '');
            box.querySelector('#' + id + '-toggle').onclick = function () {
                open = !open;
                try { root.localStorage.setItem(key, open ? '1' : '0'); } catch (e) { console.warn('[종합 통계] 펼침 상태를 기억하지 못했다:', e && e.message); }
                paint();
            };
        };
        paint();
    }

    // ───────────────────────────── 이용 패턴 ─────────────────────────────

    /** 「한 번 열면 얼마나 머무나」 카드. 예: drawDwell({ n:200, sec:19000, buckets:[40,90,50,15,5], tabs:[{id:'weather',sec:9000},…], since:'2026-12-14' }, 30)
     *     → 평균 1분 35초 + 길이별 막대 5줄 + 탭별 시간 막대
     * @param {{n:number, sec:number, buckets:number[], tabs:{id:string,sec:number}[], since:string|null}|undefined} w - insight 응답의 dwell
     * @param {number} days - 지금 고른 기간
     * @returns {string} 안전한 HTML
     * [연계] ← drawPatterns / 숫자는 서버 services/stats_insight.js dwell (기간·폰 종류 조건을 따른다) */
    function drawDwell(w, days) {
        var title = '한 번 열면 얼마나 머무나 <span class="csi-title-sub">최근 ' + days + '일</span>';
        if (!w || !Array.isArray(w.buckets)) return card(title, '<div class="csi-empty csi-warn">서버에 이 기능이 아직 반영되지 않았습니다.</div>');
        if (!w.since) return card(title, '<div class="csi-empty">아직 기록이 없습니다. 이 기능을 반영한 뒤 앱을 연 폰부터 잽니다.</div>');
        if (!w.n) return card(title, '<div class="csi-empty">이 기간·이 폰 종류에는 기록이 없습니다.</div><div class="csi-note">기록 시작 ' + md(w.since) + '</div>');
        var tabSum = (w.tabs || []).reduce(function (a, t) { return a + t.sec; }, 0);
        return card(title,
            '<div class="csi-use-top"><div><div class="csi-kpi-label">한 번에 평균</div><div class="csi-kpi-sub">' + n(w.n) + '번 열어 본 것의 평균</div></div>'
            + '<div class="csi-kpi-value" style="color:#fbbf24;font-size:1.5rem;">' + dur(w.sec / w.n) + '</div></div>'
            + w.buckets.map(function (v, i) { return barRow(DWELL_LABELS[i], pct(v, w.n), n(v) + '번 · ' + pctText(v, w.n)); }).join('')
            + '<div class="csi-title" style="margin-top:14px;">어느 탭에서 시간을 보내나</div>'
            + (tabSum > 0
                ? '<div class="csi-wide">' + w.tabs.map(function (t) { return barRow(DWELL_TAB_NAMES[t.id] || t.id, pct(t.sec, tabSum), pctText(t.sec, tabSum) + ' · ' + dur(t.sec)); }).join('') + '</div>'
                : '<div class="csi-empty">탭별 기록이 없습니다.</div>')
            + '<div class="csi-note">「한 번」 = 화면이 보였다가 가려질 때까지(다른 앱으로 갔다 오면 새로 한 번). 한 번이 1시간을 넘으면 1시간으로 셉니다 — 켜 둔 채 둔 화면이 평균을 끌어올리지 않게. '
            + '폰별로 적지 않고 날짜·폰 종류로만 합쳐 둡니다. 기록 시작 ' + md(w.since) + '.</div>');
    }

    /** 이용 패턴 탭을 그린다. 예: drawPatterns(d) → 얼마나 자주 쓰나 + 다시 오는 비율 + 몇 시에 많이 쓰나 + 하루 사용자 추이
     * @param {object} d - insight 응답  @returns {string} 안전한 HTML
     * [연계] ← switchTab */
    function drawPatterns(d) {
        var p = d.patterns, f = p.freq;
        var freqHtml = f.total > 0
            ? [['매일형', f.daily], ['자주형', f.often], ['가끔형', f.sometimes], ['한 번형', f.once]].map(function (r) {
                return barRow(r[0], pct(r[1], f.total), n(r[1]) + ' · ' + pctText(r[1], f.total));
            }).join('')
            : '<div class="csi-empty">최근 30일 안에 쓴 기록이 있는 폰이 없습니다.</div>';

        var retHtml = p.retention.map(function (r) {
            if (r.cohort > 0) return barRow(r.weeks + '주 뒤', pct(r.back, r.cohort), n(r.cohort) + '대 중 ' + n(r.back) + ' · ' + pctText(r.back, r.cohort), '#34d399');
            return barRow(r.weeks + '주 뒤', null, '<span class="csi-muted">아직' + (r.readyDay ? ' · ' + md(r.readyDay) + '부터' : '') + '</span>', '#34d399');
        }).join('');

        var hmax = Math.max.apply(null, p.hours), hsum = p.hours.reduce(function (a, b) { return a + b; }, 0);
        var hoursHtml;
        if (hsum > 0) {
            var top = p.hours.map(function (v, i) { return { v: v, i: i }; }).sort(function (a, b) { return b.v - a.v || a.i - b.i; }).filter(function (x) { return x.v > 0; }).slice(0, 2);
            hoursHtml = '<div class="csi-hours">' + p.hours.map(function (v, i) {
                return '<i style="height:' + Math.max(2, Math.round(v / hmax * 100)) + '%;" title="' + i + '시 · ' + n(v) + '"></i>';
            }).join('') + '</div><div class="csi-axis"><span>0시</span><span>6시</span><span>12시</span><span>18시</span><span>23시</span></div>'
                + '<div class="csi-note">가장 붐비는 때: ' + top.map(function (x) { return x.i + '시(' + n(x.v) + ')'; }).join(', ') + '. 숫자 = 그 시(時)에 쓴 폰 수를 날마다 세어 더한 값.</div>';
        } else hoursHtml = '<div class="csi-empty">이 기간에는 아직 기록이 없습니다.</div>';

        return recordNote(d.record)
            + card('얼마나 자주 쓰나 <span class="csi-title-sub">최근 30일 안에 쓴 폰 ' + n(f.total) + '대</span>', freqHtml
                + '<div class="csi-note">최근 30일 가운데 쓴 날 수: 매일형 20일 이상 · 자주형 8~19일 · 가끔형 2~7일 · 한 번형 1일. (기간을 바꿔도 이 칸은 늘 최근 30일입니다.)</div>')
            + card('처음 쓴 뒤 다시 오는 비율', retHtml
                + '<div class="csi-note">새로 온 폰이 처음 온 날로부터 1·2·4·8주 뒤의 7일 안에 다시 왔는지 봅니다. 기록을 시작하고 30일이 지난 뒤부터 처음 보인 폰만 「새로 온 폰」으로 셉니다'
                + '(첫 30일에 처음 보인 폰은 대부분 원래 쓰던 분이라 넣으면 비율이 부풉니다). '
                + '다만 한 달 넘게 쉬다 돌아온 분과 앱을 지웠다 다시 깐 폰도 「새로 온 폰」으로 잡힙니다. 이 칸은 기간과 관계없이 전체 기록으로 냅니다.</div>')
            + card('몇 시에 많이 쓰나 <span class="csi-title-sub">최근 ' + d.days + '일</span>', hoursHtml)
            + card('하루 사용자 추이 <span class="csi-title-sub">최근 ' + d.days + '일</span>', trendSvg(p.daily))
            + drawDwell(d.dwell, d.days)
            + '<div class="csi-note">관리자 폰은 넣지 않았습니다. 「전체」에는 브라우저·PC 와 종류를 모르는 기기도 들어갑니다.</div>';
    }

    // ───────────────────────────── 특보 반응 ─────────────────────────────

    /** 푸시 한 줄. 예: alertRow({at, tid:'publish', alert:'풍랑주의보', count:482, opened:96, before:40, after:96, …})
     * @param {object} s - alerts.sends 의 한 줄  @returns {string}
     * [연계] ← drawAlerts */
    function alertRow(s) {
        var name = [s.alert || s.title, alertCat(s.tid)].filter(Boolean).join(' · ');
        var change;
        if (s.after == null) change = '<span class="csi-muted">3시간 뒤</span>';
        else if (!(s.before > 0)) change = '<span class="csi-muted">' + n(s.before) + '→' + n(s.after) + '</span>';
        else {
            var r = s.after / s.before;
            change = '<b class="' + (r >= 1.05 ? 'csi-up' : (r <= 0.95 ? 'csi-down' : 'csi-flat')) + '">' + r.toFixed(1) + '배</b><br><span class="csi-muted">' + n(s.before) + '→' + n(s.after) + '</span>';
        }
        var flags = '';
        if (s.capFilled) flags += '<div class="csi-flag" title="누름 기록이 한도(받은 폰 + 못 받은 폰)까지 찼습니다. 지어낸 번호로 채워졌을 수 있어 비율을 그대로 믿기 어렵습니다."><i class="fa-solid fa-triangle-exclamation"></i> 기록 한도 참</div>';
        if (s.anon > 0) flags += '<div class="csi-muted">+ 번호 없는 누름 ' + n(s.anon) + '</div>';
        return '<tr><td><b>' + esc(when(s.at)) + '</b><br><span class="csi-muted">' + esc(name) + '</span>' + flags + '</td>'
            + '<td class="r">' + n(s.count) + (s.missed > 0 ? '<br><span class="csi-muted">못 받음 ' + n(s.missed) + '</span>' : '') + '</td>'
            + '<td class="r"><b>' + n(s.opened) + '</b><br><span class="csi-muted">' + pctText(s.opened, s.count) + '</span></td>'
            + '<td class="r">' + change + '</td></tr>';
    }

    /** 특보 반응 탭을 그린다. 예: drawAlerts(d) → 푸시별 반응 표 + 누르기까지 + 알림 종류별 누른 비율
     * @param {object} d - insight 응답  @returns {string} 안전한 HTML
     * [연계] ← switchTab */
    function drawAlerts(d) {
        var a = d.alerts, list = a.sends || [];
        var unfinished = a.unfinished > 0 ? '<div class="csi-note csi-warn">마무리 기록이 없는 발송 ' + n(a.unfinished) + '건은 받은 폰 수를 몰라 표에 넣지 않았습니다(보내는 중이었거나 서버가 도중에 꺼진 경우).</div>' : '';
        if (!list.length) {
            return card('푸시별 반응 <span class="csi-title-sub">최근 ' + d.days + '일</span>',
                '<div class="csi-empty">이 기간에 발송 번호가 붙어 나간 푸시가 없습니다.</div>'
                + '<div class="csi-note">발송 번호는 누름 기록을 반영한 날부터 나가는 알림에 붙습니다. 그 전 알림은 「누가 눌렀나」를 알 수 없습니다.</div>') + unfinished;
        }
        var shown = list.slice(0, alertShown);
        var table = '<table class="csi-table"><thead><tr><th>푸시</th><th class="r">받은 폰</th><th class="r">누른 폰</th><th class="r">접속 변화</th></tr></thead><tbody>'
            + shown.map(alertRow).join('') + '</tbody></table>'
            + (list.length > shown.length ? '<button type="button" class="csi-more" id="csi-alert-more">더 보기 (' + n(list.length - shown.length) + '건 남음)</button>' : '');

        var dl = a.delay;
        var delayHtml = dl.total > 0
            ? barRow('5분 안', pct(dl.m5, dl.total), n(dl.m5) + ' · ' + pctText(dl.m5, dl.total)) + barRow('30분 안', pct(dl.m30, dl.total), n(dl.m30) + ' · ' + pctText(dl.m30, dl.total))
                + barRow('그 뒤', pct(dl.later, dl.total), n(dl.later) + ' · ' + pctText(dl.later, dl.total))
            : '<div class="csi-empty">아직 누름 기록이 없습니다.</div>';

        var cats = {}, order = [];
        (a.byType || []).forEach(function (t) {
            var c = alertCat(t.tid);
            if (!cats[c]) { cats[c] = { name: c, sends: 0, count: 0, opened: 0 }; order.push(cats[c]); }
            cats[c].sends += t.sends; cats[c].count += t.count; cats[c].opened += t.opened;
        });
        order.sort(function (x, y) { return y.count - x.count; });
        var typeHtml = order.map(function (c) {
            return barRow(c.name, pct(c.opened, c.count), pctText(c.opened, c.count) + ' <span class="csi-muted">(' + n(c.sends) + '건)</span>');
        }).join('');

        return card('푸시별 반응 <span class="csi-title-sub">최근 ' + d.days + '일 · ' + n(list.length) + '건</span>', table
                + '<div class="csi-note">받은 폰 = 그 알림이 실제로 간 폰. 누른 폰 = 알림을 눌러 들어온 폰(관리자 폰 제외). '
                + '접속 변화 = 푸시를 보낸 시(時)부터 3시간 동안 온 폰 수 ÷ 그 앞 3시간(시 단위로 셉니다).</div>')
            + unfinished
            + card('알림을 받고 누르기까지', delayHtml)
            + card('알림 종류별 누른 비율', typeHtml || '<div class="csi-empty">기록 없음</div>')
            + '<div class="csi-note">위치기반 알림 · 태풍 반경 알림 · 한 사람에게 가는 알림(AI 챗봇 답변 등)은 아직 발송 번호가 없어 여기에 없습니다.</div>';
    }

    // ───────────────────────────── 직군 ─────────────────────────────

    /** 직군 탭의 새 칸을 그린다. 예: drawJobs(d) → 직군별 이용 표 + 직군별 이용률 막대
     * @param {object} d - insight 응답  @returns {string} 안전한 HTML
     * [연계] ← switchTab */
    function drawJobs(d) {
        var j = d.jobs;
        var tableHtml = j.rows.length
            ? '<table class="csi-table"><thead><tr><th>직군</th><th class="r">쓴 폰</th><th class="r">한 대당</th><th class="r">즐겨 보는 것</th></tr></thead><tbody>'
                + j.rows.map(function (r) {
                    return '<tr><td' + (r.name === '소속 미정' ? ' class="csi-muted"' : '') + '>' + esc(r.name) + '</td><td class="r"><b>' + n(r.devices) + '</b></td>'
                        + '<td class="r"><b>' + (r.devices > 0 ? (r.events / r.devices).toFixed(1) : '–') + '건</b></td><td class="r">' + esc(featName(r.top)) + '</td></tr>';
                }).join('') + '</tbody></table>'
            : '<div class="csi-empty">이 기간에 기능을 쓴 기록이 없습니다.</div>';
        var rateHtml = j.rate.length
            ? j.rate.map(function (r) { return barRow(r.name, pct(r.used, r.respondents), n(r.respondents) + '대 중 ' + n(r.used) + ' · ' + pctText(r.used, r.respondents)); }).join('')
            : '<div class="csi-empty">설문(소속 문항)에 답한 폰이 없습니다.</div>';
        return card('직군별 이용 <span class="csi-title-sub">최근 ' + d.days + '일</span>', tableHtml
                + '<div class="csi-note">쓴 폰 = 이 기간에 기능을 1건이라도 쓴 폰 · 한 대당 = 기능 사용 건수 ÷ 쓴 폰(탭을 누른 것은 건수에 넣지 않습니다).</div>')
            + card('직군별 이용률 <span class="csi-title-sub">설문에 답한 폰 중 최근 ' + d.days + '일 안에 쓴 폰</span>', rateHtml
                + '<div class="csi-note">설문에 답한 폰만 직군을 압니다(' + n(j.respondents) + '대). 소속 미정은 전체 수를 알 수 없어 이용률을 내지 않습니다. 관리자 폰은 넣지 않았습니다.</div>');
    }

    // ───────────────────────────── 기능 ─────────────────────────────

    /** 기능 탭의 덧붙임을 그린다 — 어느 탭을 많이 누르나 · 거의 안 쓰는 기능(최근 30일).
     * 예: drawFeatureExtras({ byNav:{'tab.weather':41}, byFeature:{'ocean.wind':3} }) → 카드 두 장
     * @param {object} u - GET /api/stats/usage 응답  @returns {string} 안전한 HTML
     * [연계] ← renderFeatures */
    function drawFeatureExtras(u) {
        var T = root.USAGE_FEATURE_LABELS || {};
        var nav = Object.keys(u.byNav || {}).map(function (k) { return { k: k, v: u.byNav[k] || 0 }; }).sort(function (a, b) { return b.v - a.v; });
        var navSum = nav.reduce(function (s, x) { return s + x.v; }, 0);
        var navHtml = navSum > 0
            ? nav.map(function (x) { return barRow(featName(x.k), pct(x.v, navSum), n(x.v) + ' · ' + pctText(x.v, navSum)); }).join('')
            : '<div class="csi-empty">아직 탭 누름 기록이 없습니다(탭 누름은 새 기록을 반영한 날부터 셉니다).</div>';
        var rare = Object.keys(T).filter(function (k) {
            return k.indexOf('tab.') !== 0 && k !== '_unknown' && String(T[k]).indexOf('옛 기능') !== 0;
        }).map(function (k) { return { k: k, v: (u.byFeature && u.byFeature[k]) || 0 }; }).sort(function (a, b) { return a.v - b.v; }).slice(0, 10);
        var rareHtml = rare.length
            ? '<div class="csi-chips">' + rare.map(function (x) { return '<span>' + esc(featName(x.k)) + ' <b>' + n(x.v) + '</b></span>'; }).join('') + '</div>'
            : '<div class="csi-empty">기능 이름표를 불러오지 못했습니다.</div>';
        return card('어느 탭을 많이 누르나 <span class="csi-title-sub">최근 30일</span>', navHtml)
            + card('거의 안 쓰는 기능 <span class="csi-title-sub">최근 30일 · 적게 쓴 순 10개</span>', rareHtml
                + '<div class="csi-note">지금 세고 있는 기능 가운데 사용 건수가 가장 적은 것들입니다(0 = 한 번도 안 씀). 관리자 폰은 넣지 않았습니다.</div>');
    }

    /** 기능 탭 — 전부터 있던 사용량 통계 화면을 그대로 넣고, 그 아래에 덧붙임을 단다.
     * @param {Element} el  @returns {void}
     * [연계] ← switchTab → admin_collect.js renderUsageStatsContent · GET /api/stats/usage */
    function renderFeatures(el) {
        el.innerHTML = '<div id="csi-feat-main"></div><div id="csi-feat-extra" style="margin-top:14px;"></div>';
        var main = el.querySelector('#csi-feat-main'), extra = el.querySelector('#csi-feat-extra');
        if (typeof root.renderUsageStatsContent === 'function') root.renderUsageStatsContent(main);
        else main.innerHTML = '<div class="csi-empty csi-warn">사용량 통계 화면을 불러올 수 없습니다.</div>';
        var end = new Date(Date.now() + 9 * 3600000), start = new Date(end.getTime() - 29 * 86400000);
        var q = '/api/stats/usage?period=daily&start=' + start.toISOString().slice(0, 10) + '&end=' + end.toISOString().slice(0, 10);
        fill(extra, root.fetch(q).then(function (r) { if (!r.ok) throw new Error('서버 응답 ' + r.status); return r.json(); }), drawFeatureExtras);
    }

    // ───────────────────────────── 위젯 ─────────────────────────────

    /** 셋으로 나눈 띠 하나와 그 아래 이름·비율. 예: shareBar([1,1,2], ['작게','보통','크게']) → 띠 + 「작게 25% 보통 25% 크게 50%」
     * @param {number[]} nums  @param {string[]} names  @returns {string}
     * [연계] ← drawWidgets(놓은 높이 · 글자 크기) */
    function shareBar(nums, names) {
        var sum = nums.reduce(function (a, b) { return a + b; }, 0);
        if (!sum) return '<div class="csi-empty">아직 기록이 없습니다.</div>';
        return '<div class="csi-stack" style="gap:2px;margin-bottom:8px;">' + nums.map(function (v, i) { return v ? '<i style="flex:' + v + ';background:' + SHADES[i] + ';"></i>' : ''; }).join('') + '</div>'
            + '<div class="csi-legend">' + names.map(function (x, i) { return '<span><i style="background:' + SHADES[i] + ';"></i>' + x + ' ' + pctText(nums[i], sum) + '</span>'; }).join('') + '</div>';
    }

    /** 추이 그림 위의 한 줄 — 고른 날의 숫자. 예: widgetDay({date:'2027-01-12', n:51, add:18, del:1}) → '1월 12일 · 쓰는 기기 51대 · 놓음 18 · 지움 1' · n 이 null 이면 '… · 기록 전'
     * @param {{date:string, n:number|null, add:number, del:number}} r  @returns {string} 안전한 HTML
     * [연계] ← drawWidgets · bindWidgets */
    function widgetDay(r) {
        return '<b>' + md(r.date) + '</b> · ' + (r.n == null ? '기록 전' : '쓰는 기기 ' + n(r.n) + '대 · <span class="csi-up">놓음 ' + n(r.add) + '</span> · <span class="csi-down">지움 ' + n(r.del) + '</span>');
    }

    /** 위젯 탭을 그린다(시안 「가안 · 한 장 요약」). 예: drawWidgets(d) → 숫자 4칸 + 종류별 막대 + 추이 + 크기 + 글자 크기 + 마지막 소식
     * @param {object} d - insight 응답  @returns {string} 안전한 HTML
     * [연계] ← switchTab / → 서버 stats_insight.js widgets(기준은 그 주석) */
    function drawWidgets(d) {
        var w = d.widgets;
        if (!w.start) return '<div class="csi-card"><div class="csi-empty">아직 위젯 소식을 보낸 휴대폰이 없습니다.<br>위젯이 들어 있는 앱 버전으로 업데이트한 휴대폰이 위젯을 놓으면 쌓이기 시작합니다(안드로이드만).</div></div>';
        var ready = new Date(Date.parse(w.start + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
        var kept = w.kept
            ? kpi('일주일 뒤에도 남음', pctText(w.kept.n, w.kept.of), '', '최근 석 달에 놓은 지 7일이 지난 위젯 ' + n(w.kept.of) + '개 중')
            : kpi('일주일 뒤에도 남음', '아직', '', ready > d.today ? md(ready) + '부터 나옵니다' : '놓은 지 7일이 지난 위젯이 없습니다', true);
        var most = Math.max.apply(null, [1].concat(Object.keys(w.kinds).map(function (k) { return w.kinds[k]; })));
        var kinds = WIDGET_KINDS.map(function (g) {
            return '<div class="csi-legend" style="margin:14px 0 2px;font-size:0.82rem;color:#e2e8f0;"><span><i style="background:' + g[2] + ';"></i><b>' + g[1] + '</b></span><b style="margin-left:auto;">' + n(w.groups[g[0]] || 0) + '대</b></div>'
                + g[3].map(function (k) { var v = w.kinds[k[0]] || 0; return barRow(k[1], v / most * 100, n(v) + '대', g[2]); }).join('');
        }).join('') + (w.kinds.etc ? barRow('이름표 없는 위젯', w.kinds.etc / most * 100, n(w.kinds.etc) + '대', '#94a3b8') : '');
        var at = new Date(w.at + 9 * 3600000).toISOString();
        return '<div class="csi-grid2">'
            + kpi('위젯을 쓰는 기기', n(w.devices), '대', '위젯은 모두 ' + n(w.count) + '개')
            + kpi('안드로이드 사용자 중', pctText(w.devices, w.users), '', '최근 30일 사용자 ' + n(w.users) + '대 중')
            + '<div class="csi-card csi-kpi"><div class="csi-kpi-label">놓음과 지움</div><div class="csi-kpi-value" style="font-size:1.4rem;"><span class="csi-up">+' + n(w.added) + '</span> <span class="csi-down">−' + n(w.removed) + '</span></div><div class="csi-kpi-sub">최근 ' + n(d.days) + '일, 위젯 개수</div></div>'
            + kept + '</div>'
            + card('어떤 위젯을 쓰나', kinds + '<div class="csi-note">특보와 조석을 함께 쓰는 기기 ' + n(w.both) + '대. 여러 위젯을 놓은 기기는 종류마다 한 번씩 셉니다.</div>')
            + card('쓰는 기기 추이 <span class="csi-title-sub">날짜를 눌러 보세요</span>', '<div id="csi-w-day" class="csi-kpi-label" style="margin-bottom:8px;">' + widgetDay(w.daily[w.daily.length - 1]) + '</div>' + trendSvg(w.daily))
            + card('놓은 높이', shareBar(w.sizes, ['낮게(2칸쯤)', '중간(3~4칸쯤)', '높게(5칸 이상쯤)']) + (w.sized ? '<div class="csi-note">가로 전체로 놓은 위젯 ' + pctText(w.full, w.sized) + '. 휴대폰이 칸 수를 알려 주지 않아 길이로 어림합니다.</div>' : ''))
            + card('글자 크기', shareBar([w.fonts.small, w.fonts.medium, w.fonts.large], ['작게', '보통', '크게']))
            + '<div class="csi-note">오늘 소식을 보낸 기기 ' + n(w.today) + '대 · 마지막 소식 ' + at.slice(5, 10).replace('-', '.') + ' ' + at.slice(11, 16)
            + (w.quiet ? '<br>소식이 7일 넘게 끊긴 기기 ' + n(w.quiet) + '대는 뺐습니다(앱을 지웠거나 오래 꺼 둔 휴대폰).' : '') + '</div>'
            + (w.days < 30 ? '<div class="csi-note csi-warn">기록 시작 ' + md(w.start) + '(' + n(w.days) + '일째) — 아직 숫자가 작게 나옵니다.</div>' : '');
    }

    /** 추이 그림을 누르면 그날 숫자를 위에 보인다. 예: bindWidgets(d) 뒤 그림 가운데를 누름 → 가운데 날짜의 줄
     * @param {object} d - insight 응답  @returns {void}
     * [연계] ← switchTab(그린 뒤) */
    function bindWidgets(d) {
        var line = root.document.getElementById('csi-w-day');
        if (!line) return;   // 기록이 아직 없는 화면
        var svg = line.parentNode.querySelector('.csi-trend');
        if (!svg) return;
        svg.style.cursor = 'pointer';
        svg.onclick = function (e) {
            var r = svg.getBoundingClientRect(), all = d.widgets.daily;
            // 그림은 양 끝에 여백(300 가운데 4)이 있고 첫날이 왼쪽 끝, 오늘이 오른쪽 끝이다(trendSvg)
            var i = Math.round(((e.clientX - r.left) / r.width * 300 - 4) / 292 * (all.length - 1));
            line.innerHTML = widgetDay(all[Math.max(0, Math.min(all.length - 1, i))]);
        };
    }

    // ───────────────────────────── 틀(탭 · 조건) ─────────────────────────────

    /** 조건 줄(기간 · 나눠 보기)을 그 탭에 먹히는 것만 그린다. 예: drawFilters('alerts') → 기간만
     * @param {string} tab  @returns {string}
     * [연계] ← switchTab */
    function drawFilters(tab) {
        var use = FILTERS[tab] || [];
        if (!use.length) return '';
        var sel = function (id, label, opts, cur) {
            return '<label class="csi-select"><span>' + label + '</span><select id="' + id + '">'
                + opts.map(function (o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>';
        };
        return (use.indexOf('days') !== -1 ? sel('csi-days', '기간', DAY_OPTS, state.days) : '')
            + (use.indexOf('kind') !== -1 ? sel('csi-kind', '나눠 보기', KIND_OPTS, state.kind) : '');
    }

    /** 탭을 바꾼다(조건 줄도 그 탭 것으로 다시 그린다). 예: switchTab('alerts')
     * @param {string} id - TABS 의 id  @returns {void}
     * [연계] ← 탭 버튼 · 조건을 바꿨을 때 · render */
    function switchTab(id) {
        if (!FILTERS[id]) id = 'summary';
        state.tab = id;
        var doc = root.document;
        Array.prototype.forEach.call(doc.querySelectorAll('.csi-tab'), function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === id); });
        var bar = doc.getElementById('csi-filter'), el = doc.getElementById('comp-stats-sub-content');
        if (!bar || !el) return;
        bar.innerHTML = drawFilters(id);
        bar.style.display = bar.innerHTML ? '' : 'none';
        var dSel = doc.getElementById('csi-days'), kSel = doc.getElementById('csi-kind');
        if (dSel) dSel.onchange = function () { state.days = Number(dSel.value) || 30; alertShown = ALERT_PAGE; switchTab(state.tab); };
        if (kSel) kSel.onchange = function () { state.kind = kSel.value || 'all'; switchTab(state.tab); };

        if (id === 'summary') renderSummary(el);
        else if (id === 'users') renderUsers(el);
        else if (id === 'patterns') fill(el, load(state.days, state.kind), drawPatterns);
        else if (id === 'alerts') {
            var bind = function (d) {
                var more = doc.getElementById('csi-alert-more');
                if (more) more.onclick = function () { alertShown += ALERT_PAGE; el.innerHTML = drawAlerts(d); bind(d); };
            };
            fill(el, load(state.days, 'all'), drawAlerts, bind);   // 푸시는 받은 폰을 종류별로 적어 두지 않아 「나눠 보기」가 없다
        } else if (id === 'features') renderFeatures(el);
        else if (id === 'widgets') fill(el, load(state.days, 'all'), drawWidgets, bindWidgets);
        else if (id === 'jobs') {
            el.innerHTML = '<div id="csi-jobs-new"></div><div class="csi-sec" style="margin-top:14px;"><i class="fa-solid fa-chart-pie"></i> 설문 응답자의 직군 분포</div><div id="csi-jobs-dist"></div>';
            if (typeof root.renderAffiliationTab === 'function') root.renderAffiliationTab(doc.getElementById('csi-jobs-dist'));
            fill(doc.getElementById('csi-jobs-new'), load(state.days, state.kind), drawJobs);
        }
    }

    /** 종합 통계 화면 전체를 그린다(틀 + 처음 탭 = 요약). 예: AdminStatsInsight.render(container)
     * @param {Element} container - 관리자 센터의 본문 칸  @returns {void}
     * [연계] ← admin.js renderUnifiedComprehensiveStats */
    function render(container) {
        cache = {};
        alertShown = ALERT_PAGE;
        state.tab = 'summary';
        container.innerHTML = '<div class="admin-section-title"><i class="fa-solid fa-chart-line" style="color:#60a5fa;"></i> 종합 통계</div>'
            + '<div class="csi-tabs" role="tablist">' + TABS.map(function (t) {
                return '<button type="button" class="csi-tab" role="tab" data-tab="' + t.id + '">' + t.name + '</button>';   // 그림 없이 글자만 — 휴대폰 폭에 되도록 한 줄로 들어가게(모자라면 옆으로 민다)
            }).join('') + '</div>'
            + '<div id="csi-filter" class="csi-filter"></div>'
            + '<div id="comp-stats-sub-content"></div>';
        Array.prototype.forEach.call(container.querySelectorAll('.csi-tab'), function (b) {
            b.onclick = function () { cache = {}; alertShown = ALERT_PAGE; switchTab(b.getAttribute('data-tab')); };   // 탭을 누르면 새로 받는다
        });
        switchTab('summary');
    }

    return {
        render: render, switchTab: switchTab, mountUseStatus: mountUseStatus,
        // 아래는 검사용(계산·그리기 조각)
        highlights: highlights, alertCat: alertCat, featName: featName, pct: pct, when: when, md: md,
        drawSummary: drawSummary, drawUseStatus: drawUseStatus, drawOnboard: drawOnboard, drawZonesAll: drawZonesAll, drawDwell: drawDwell, dur: dur, drawPatterns: drawPatterns, drawAlerts: drawAlerts, drawJobs: drawJobs, drawWidgets: drawWidgets, drawFeatureExtras: drawFeatureExtras, drawFilters: drawFilters,
        TABS: TABS, FILTERS: FILTERS, state: state
    };
});
