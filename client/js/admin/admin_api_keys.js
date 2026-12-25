/**
 * ============================================================================
 * 파일명: client/js/admin/admin_api_keys.js
 * 역할  : 관리자 센터 「API 설정」 탭 — 세 칸(만료일 · 호출 횟수 · 키 관리)으로 나눠 보인다.
 *         만료일은 30일 안에 끝나는 키를 맨 위에, 나머지는 발급한 곳별로 묶는다. 호출 횟수는 오늘 몇 번 부르고 몇 번 실패했는지.
 *         API 하나를 누르면 최근 7일 횟수와 만료일이 한 창에 나오고 거기서 날짜를 갱신한다.
 *         (2026-12-25 사용자 요청 「그 api 탭에서 일자를 갱신할 수 있도록 하는 기능도 넣었으면 좋겠어.
 *          갱신되면 더이상 푸시알림이 안와도되니까」 · 「각 api가 몇번 호출되었느닞도 확인할 수 있으면 좋겠어」 → 시안 2 「이대로 만들기」)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin_api_keys.css(모양) · admin/admin.js(window.fetch 관리자 토큰 래퍼 · adminAuthenticated) ·
 *                    core/backbutton.js PopupStack · shared/ui/wheel_date_picker.js(날짜 칸을 누르면 휠이 뜬다)
 *  - 서버 API      : GET /api/admin/api-key-expiry · PUT /api/admin/api-key-expiry/:id · GET /api/admin/api-calls (routes/api_key_expiry.js) ·
 *                    GET /api/status · GET·POST /api/config (routes/weather.js) ·
 *                    GET /api/tidebed/config · POST·DELETE /api/tidebed/key (routes/tide.js)
 *  - 마크업        : 없음(#unified-admin-body 안에 그린다. 창은 #api-key-sheet)
 *  - 나를 쓰는 곳  : admin.js switchUnifiedAdminTab('api') → renderUnifiedApiContent(body)
 * [로드 순서] admin_claude_relay.js 다음 · admin_collect.js 이전 (전역 함수 renderUnifiedApiContent 하나만 내놓는다)
 * ============================================================================
 */
(function () {
    'use strict';
    var NO_DATE = '만료일을 모르는 키', FIRST_ROWS = 5, FIRST_CALLS = 6;
    var WARN_FAIL = 0.1, WARN_LIMIT = 0.8;   // 「확인할 것」에 올리는 기준: 오늘 부른 것의 10% 이상 실패 · 하루 한도의 80% 이상
    // 발급처 이름 → 발급 홈페이지. 목록에 새 발급처가 생기면 링크 단추만 빠진다.
    var SITES = [
        [/해양교통안전공단|MTIS/i, 'https://mtisopenapi.komsa.or.kr/uat/api/authStatus.do'],
        [/기상청/, 'https://apihub.kma.go.kr'],
        [/공공데이터/, 'https://www.data.go.kr'],
        [/브이월드|vworld/i, 'https://www.vworld.kr']
    ];
    // 자료 수집(「호출 횟수」 칸 맨 아래). 보기만 한다 — [지금 받기]는 두지 않는다(2026-12-25 사용자 「수집상태에서 지금 받기는 불필요 함」)
    var FEEDS = [['general', '기상 예보'], ['zone', '해구별 예보'], ['buoys', '관측 부이'], ['fishing', '해양생활기상'], ['surfing', '서핑 지수'], ['smallZone', '소해구 예보']];
    var TABS = [['expiry', '만료일'], ['calls', '호출 횟수'], ['keys', '키 관리']];
    // open = 펼친 발급처, all = 「나머지 보기」를 누른 목록, calls = 마지막으로 받은 호출 횟수(못 받았으면 null)
    var ui = { tab: 'expiry', open: {}, all: {}, today: '', soonDays: 0, items: [], calls: null, tide: [], msg: '', bad: false };

    var icon = function (n) { return '<i class="fa-solid fa-' + n + '" aria-hidden="true"></i>'; };
    var num = function (n) { return Number(n).toLocaleString('ko-KR'); };
    var chev = function (d) { return '<span class="ak-chev">' + icon('chevron-' + d) + '</span>'; };
    var url = function (p) { return CONFIG.API_BASE + p; };
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var tail = function (k) { return k ? '끝자리 ' + String(k).slice(-4) : '등록된 키 없음'; };

    /**
     * 서버를 부르고 JSON 을 돌려준다. 실패하면 서버가 준 까닭으로 던진다.
     * 예: await call('/api/status') → {general:{…}}
     * @param {string} p @param {object} [opt] @returns {Promise<object>} [연계] → window.fetch(admin.js 래퍼가 /api/admin/* 에 토큰을 붙인다)
     */
    async function call(p, opt) {
        var r = await fetch(url(p), Object.assign({ cache: 'no-store' }, opt || {}));
        var b = await r.json().catch(function () { return {}; });
        if (!r.ok) throw new Error(b.error || 'HTTP ' + r.status);
        return b;
    }

    /** 오늘(서버가 준 한국 날짜)부터 남은 날 수. 예: today 2026-12-25, left('2027-01-11') → 17 @param {string} d @returns {number} [연계] ← 아래 그리기 함수들 */
    function left(d) { return Math.round((Date.parse(d) - Date.parse(ui.today)) / 86400000); }
    /** 남은 날 수를 글로. 예: leftText('2027-01-11') → '17일 남음' @param {string} d @returns {string} [연계] ← expiryHtml · openDetail · openEdit */
    function leftText(d) { var n = left(d); return n < 0 ? -n + '일 지남' : n === 0 ? '오늘 만료' : n + '일 남음'; }

    /**
     * 날짜를 몇 년 뒤로 민다(2월 29일은 그 해에 없으면 28일로).
     * 예: addYears('2028-02-29', 1) → '2029-02-28'
     * @param {string} d @param {number} n @returns {string} [연계] ← openEdit 의 「1년 뒤로」·「2년 뒤로」
     */
    function addYears(d, n) {
        var y = Number(d.slice(0, 4)) + n, md = d.slice(5);
        if (md === '02-29' && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) md = '02-28';
        return y + '-' + md;
    }

    /** 시각을 짧게. 예: when('2026-12-25T13:35:00Z') → '오늘 22:35' · 어제 것 → '12/24 22:35' @param {string} iso @returns {string} [연계] ← callsHtml · openDetail */
    function when(iso) {
        var k = new Date(Date.parse(iso) + 9 * 3600000).toISOString();
        return (k.slice(0, 10) === ui.today ? '오늘' : k.slice(5, 7) + '/' + k.slice(8, 10)) + ' ' + k.slice(11, 16);
    }
    /** 수집 기록의 시각 글(「2026. 12. 25. PM 5:15:32」)을 짧게 — 모르는 모양이면 그대로 둔다. 예: → '오늘 17:15' @param {string} t @returns {string} [연계] ← callsHtml */
    function runText(t) {
        var m = /^(\d+)\. (\d+)\. (\d+)\. (AM|PM|오전|오후) (\d+):(\d+)/.exec(t || '');
        if (!m) return t || '기록 없음';
        var p = function (n) { return ('0' + n).slice(-2); }, h = Number(m[5]) % 12 + (/PM|오후/.test(m[4]) ? 12 : 0);
        return (m[1] + '-' + p(m[2]) + '-' + p(m[3]) === ui.today ? '오늘' : p(m[2]) + '/' + p(m[3])) + ' ' + p(h) + ':' + m[6];
    }
    /** 누를 수 있는 한 줄. @param {string} attr - data-… 속성 @param {string} name @param {string} sub - 둘 다 esc 를 거친 HTML @param {string} [right] @param {string} [cls] @returns {string} [연계] ← 아래 그리기 함수들 */
    function row(attr, name, sub, right, cls) {
        return '<button class="ak-row ' + (cls || '') + '" ' + attr + '><span class="ak-g"><span class="ak-n">' + name + '</span>' + (sub ? '<span class="ak-s">' + sub + '</span>' : '') + '</span>' + (right || '') + '</button>';
    }
    var head = function (t) { return '<div class="ak-h">' + t + '</div>'; };
    var card = function (h, cls) { return '<div class="ak-card ' + (cls || '') + '">' + h + '</div>'; };
    var today = function (u) { return u.days[u.days.length - 1]; };

    /**
     * 「API 설정」 탭을 그린다.
     * 예: renderUnifiedApiContent(document.getElementById('unified-admin-body'))
     * @param {HTMLElement} host @returns {Promise<void>} [연계] ← admin.js switchUnifiedAdminTab('api') / → draw
     */
    async function renderUnifiedApiContent(host) {
        if (!adminAuthenticated.api) return;
        ui.tab = 'expiry'; ui.msg = ''; ui.open = {}; ui.all = {};
        host.innerHTML = '<div class="ak" data-api-keys></div>';
        var box = host.firstChild;
        box.onclick = function (e) { var b = e.target.closest('button'); if (b) press(box, b.dataset); };
        await draw(box);
    }

    /** 누른 단추에 맞는 일을 한다. @param {HTMLElement} box @param {DOMStringMap} d - 단추의 data-… @returns {void} [연계] ← renderUnifiedApiContent · sheet / → draw · openDetail · openEdit · openTideKey · changeKmaKey · addTideKey */
    function press(box, d) {
        if (d.akTab) { ui.tab = d.akTab; ui.msg = ''; draw(box); }
        else if (d.akGroup) { ui.open[d.akGroup] = !ui.open[d.akGroup]; paint(box); }
        else if (d.akAll) { ui.all[d.akAll] = true; paint(box); }
        else if (d.akApi) openDetail(box, d.akApi);
        else if (d.akEdit) openEdit(box, ui.items.find(function (i) { return i.id === d.akEdit; }));
        else if (d.akTide) openTideKey(box, ui.tide[Number(d.akTide)]);
        else if ('akKma' in d) changeKmaKey(box);
        else if ('akTideAdd' in d) addTideKey(box);
    }

    /** 칸 단추 줄을 그리고 고른 칸의 자료를 받아 그린다. 늦게 온 응답이 다른 칸을 덮지 않게 그 사이 다시 그려졌으면 버린다. @param {HTMLElement} box @returns {Promise<void>} [연계] ← renderUnifiedApiContent · press · onSave / → load · paint */
    async function draw(box) {
        box.innerHTML = '<div class="ak-tabs">' + TABS.map(function (t) { return '<button data-ak-tab="' + t[0] + '" aria-pressed="' + (t[0] === ui.tab) + '">' + t[1] + '</button>'; }).join('')
            + '</div><div class="ak-body" data-ak-body><div class="ak-load">' + icon('circle-notch fa-spin') + ' 불러오는 중</div></div>';
        var body = box.querySelector('[data-ak-body]'), tab = ui.tab, got;
        try { got = await load(tab); }
        catch (e) {
            console.warn('[관리자 API] 불러오기 실패:', tab, e && e.message);
            if (body.isConnected) body.innerHTML = msgHtml() + '<div class="ak-err" data-ak-error>불러오지 못했습니다(' + esc((e && e.message) || '연결 실패') + '). 이상이 없는 것이 아니라 못 본 것입니다. 잠시 뒤 다시 열어 주세요.</div>';
            return;
        }
        if (!body.isConnected) return;
        Object.assign(ui, got);
        paint(box);
    }

    /**
     * 칸에 필요한 자료를 받는다. 덤으로 보이는 자료(만료일·키 관리 칸의 횟수, 호출 횟수 칸의 수집 상태)를 못 받았으면 그것만 null 로 두고 칸은 보인다.
     * 예: await load('expiry') → {today, soonDays, items, calls}
     * @param {string} tab @returns {Promise<object>} ui 에 덮을 값 [연계] ← draw / → 서버 API(머리말)
     */
    async function load(tab) {
        var expiry = call('/api/admin/api-key-expiry'), calls = call('/api/admin/api-calls');
        var orNull = function (p) { return p.catch(function (e) { console.warn('[관리자 API] 함께 보일 자료를 받지 못함:', e.message); return null; }); };
        if (tab !== 'calls') calls = orNull(calls);
        var more = tab === 'calls' ? [orNull(call('/api/status'))] : tab === 'keys' ? [call('/api/config'), call('/api/tidebed/config')] : [];
        var r = await Promise.all([expiry, calls].concat(more)), out = { today: r[0].today, soonDays: r[0].warnDays, items: r[0].items, calls: r[1] };
        if (tab === 'calls') out.status = r[2];
        if (tab === 'keys') { out.kma = r[2].KMA_HUB_KEY; out.tide = r[3].keys; }
        return out;
    }

    /** 저장 뒤 알림 줄. 다시 불러오기가 실패해도 저장된 것은 알려야 해서 두 곳에서 쓴다. @returns {string} HTML [연계] ← draw · paint */
    function msgHtml() { return ui.msg ? '<div role="status" class="' + (ui.bad ? 'ak-err' : 'ak-msg') + '" data-ak-msg>' + esc(ui.msg) + '</div>' : ''; }

    /** 받아 둔 자료로 고른 칸을 그린다(펼치기·나머지 보기는 다시 받지 않는다). @param {HTMLElement} box @returns {void} [연계] ← draw · press / → expiryHtml · callsHtml · keysHtml */
    function paint(box) {
        box.querySelector('[data-ak-body]').innerHTML = msgHtml() + { expiry: expiryHtml, calls: callsHtml, keys: keysHtml }[ui.tab]();
    }

    // ── 만료일 칸 ────────────────────────────────────────────────────────────
    /** 만료일 칸: 30일 안(지난 것 포함)은 맨 위 카드, 나머지는 발급한 곳별 묶음(빠른 순), 날짜 없는 키는 맨 아래. 묶음의 키가 모두 위 카드에 있으면 그 묶음은 뺀다(같은 것이 두 번 보이지 않게). @returns {string} HTML [연계] ← paint */
    function expiryHtml() {
        var dated = ui.items.filter(function (i) { return i.expires; }).sort(function (a, b) { return a.expires < b.expires ? -1 : a.expires > b.expires ? 1 : 0; });
        var isSoon = function (i) { return !!i.expires && left(i.expires) <= ui.soonDays; }, next = dated.find(function (i) { return !isSoon(i); });
        var html = dated.filter(isSoon).map(function (i) {
            var site = SITES.find(function (s) { return s[0].test(i.issuer); });
            return '<div class="ak-card ak-warn ak-pad" data-ak-soon="' + esc(i.id) + '"><b class="ak-am">' + icon('triangle-exclamation') + ' ' + (left(i.expires) < 0 ? '만료됨' : '곧 만료') + ' · ' + leftText(i.expires) + '</b>'
                + '<div class="ak-title">' + esc(i.name) + '</div><div class="ak-s">' + esc(i.expires) + '까지 · 연장하지 않으면 멈추는 곳: ' + esc(i.use) + '</div>'
                + '<div class="ak-btns" style="margin-top:12px">' + (site ? '<a class="ak-b" href="' + site[1] + '" target="_blank" rel="noopener">발급 홈페이지</a>' : '') + '<button class="ak-b ak-b-y" data-ak-edit="' + esc(i.id) + '">만료일 갱신</button></div></div>';
        }).join('');
        if (!html) html = card('<b>' + ui.soonDays + '일 안에 만료되는 키가 없습니다</b>' + (next ? '<div class="ak-s">다음 만료는 ' + esc(next.expires) + ', ' + esc(next.name) + '입니다.</div>' : ''), 'ak-pad').replace('<div', '<div data-ak-none');
        var groups = [];
        dated.concat(ui.items.filter(function (i) { return !i.expires; })).forEach(function (i) {
            var name = i.expires ? i.issuer : NO_DATE, g = groups.find(function (x) { return x.name === name; });
            if (!g) groups.push(g = { name: name, list: [] });
            g.list.push(i);
        });
        return html + head('발급한 곳별') + card(groups.filter(function (g) { return !g.list.every(isSoon); }).map(function (g) {
            var on = !!ui.open[g.name], first = g.list[0].expires, shown = ui.all[g.name] ? g.list : g.list.slice(0, FIRST_ROWS);
            return row('data-ak-group="' + esc(g.name) + '" aria-expanded="' + on + '"', esc(g.name) + ' <span class="ak-s">' + g.list.length + '개</span>', first ? '가장 빠른 만료 ' + esc(first) : '<span class="ak-am">날짜를 넣어야 알림이 갑니다</span>', chev(on ? 'up' : 'down'))
                + (!on ? '' : shown.map(function (i) { return row('data-ak-api="' + esc(i.id) + '"', esc(i.name), i.expires ? '<span class="' + (isSoon(i) ? 'ak-am' : '') + '">' + esc(i.expires) + ' · ' + leftText(i.expires) + '</span>' : '만료일 모름', chev('right'), 'ak-sub'); }).join('')
                    + (shown.length < g.list.length ? '<button class="ak-row ak-more" data-ak-all="' + esc(g.name) + '">나머지 ' + (g.list.length - shown.length) + '개 보기</button>' : ''));
        }).join(''));
    }

    // ── 호출 횟수 칸 ─────────────────────────────────────────────────────────
    /** 한도가 걸리는 쪽의 오늘 횟수와 비율 — 키(물때)나 기능(해수욕장 날씨)마다 한도가 따로면 가장 많이 쓴 쪽. 예: → {n:611, label:'JIN', rate:0.0611} @param {object} u @returns {{n:number,label:string,rate:number}} [연계] ← callsHtml · bar */
    function usage(u) {
        var top = u.parts.reduce(function (a, p) { return !a || p.n > a.n ? p : a; }, null) || { n: today(u).n, label: '' };
        return { n: top.n, label: top.label, rate: top.n / u.max };
    }
    /** 한도 막대. @param {number} rate - 0~1 이상 @returns {string} [연계] ← callsHtml · openDetail */
    function bar(rate) { return '<span class="ak-bar"><i class="' + (rate >= 1 ? 'full' : rate >= WARN_LIMIT ? 'near' : '') + '" style="width:' + Math.min(100, rate * 100) + '%"></i></span>'; }
    /** 오늘 횟수(오른쪽 끝)와 실패. @param {object} u @returns {string} [연계] ← callsHtml */
    function count(u) { var d = today(u); return '<span class="ak-r"><b>' + num(d.n) + '</b>회' + (d.f ? '<br><span class="ak-red">실패 ' + num(d.f) + '회</span>' : u.tool === 'only' && d.n ? '<br><span class="ak-s">실패는 셀 수 없음</span>' : '') + '</span>'; }

    /**
     * 호출 횟수 칸: 오늘 합계 → 확인할 것(실패 10%·한도 80% 이상) → 한도를 아는 것 → 모르는 것(많은 순) → 0회·셀 수 없는 것 → 자료 수집.
     * 0회 · 셀 수 없음 · 한도 모름은 서로 다른 글로 적는다(뭉치면 「이상 없음」처럼 보인다).
     * @returns {string} HTML [연계] ← paint
     */
    function callsHtml() {
        var c = ui.calls, on = c.units.filter(function (u) { return u.counted; }), sum = function (k) { return on.reduce(function (a, u) { return a + today(u)[k]; }, 0); };
        var why = function (u) {
            var d = today(u), t = [];
            if (d.f && d.f / d.n >= WARN_FAIL) t.push('오늘 ' + num(d.n) + '회 가운데 ' + num(d.f) + '회 실패 · ' + (u.lastOk ? '마지막 성공 ' + when(u.lastOk) : '세기 시작한 뒤 성공 없음'));
            if (u.max && usage(u).rate >= WARN_LIMIT) t.push((usage(u).rate >= 1 ? '하루 한도를 다 씀 · ' : '하루 한도에 가까움 · ') + esc(usage(u).label) + ' ' + num(usage(u).n) + ' / ' + num(u.max) + '회');
            return t.join('<br>');
        };
        var api = function (u) { return 'data-ak-api="' + esc(u.id) + '"'; };
        var bad = on.filter(why), lim = on.filter(function (u) { return u.max; }).sort(function (a, b) { return usage(b).rate - usage(a).rate; });
        var rest = on.filter(function (u) { return !u.max && today(u).n; }).sort(function (a, b) { return today(b).n - today(a).n; }), zero = on.filter(function (u) { return !u.max && !today(u).n; });
        var shown = ui.all.calls ? rest : rest.slice(0, FIRST_CALLS), firstDay = when(c.since).slice(0, 2) === '오늘';
        return card('<div class="ak-s">오늘 부른 횟수</div><div class="ak-top"><span class="ak-big" data-ak-total>' + num(sum('n')) + '회</span><span class="' + (sum('f') ? 'ak-red' : 'ak-s') + '">실패 ' + num(sum('f')) + '회</span></div>'
                + '<div class="ak-s">' + (firstDay ? when(c.since) + '부터 셌습니다' : when(c.at).replace('오늘 ', '') + ' 기준 · 자정에 0부터 다시 셉니다') + '</div><div class="ak-s">아래에 있는 API만 셉니다. 응답이 없거나 오류 번호가 온 것만 실패입니다.</div>', 'ak-pad')
            + (bad.length ? head('확인할 것') + card(bad.map(function (u) { return row(api(u) + ' data-ak-bad', '<span class="ak-am">' + icon('triangle-exclamation') + '</span> ' + esc(u.name), why(u), chev('right')); }).join(''), 'ak-warn') : '')
            + head('하루 한도를 아는 것') + card(lim.map(function (u) {
                var g = usage(u);
                return '<button class="ak-row" ' + api(u) + '><span class="ak-g"><span class="ak-top"><span class="ak-n">' + esc(u.name) + '</span>' + count(u) + '</span><span class="ak-s">' + (g.label ? '가장 많이 쓴 ' + esc(g.label) + ' ' : '') + num(g.n) + ' / ' + num(u.max) + '회 · ' + (g.n && g.rate < 0.01 ? '1% 미만' : Math.round(g.rate * 100) + '%') + '</span>' + bar(g.rate) + '</span></button>';
            }).join(''))
            + (rest.length ? head('한도를 모르는 것 · 많이 부른 순') + card(shown.map(function (u) { return row(api(u) + ' data-ak-rest', esc(u.name), '', count(u) + chev('right')); }).join('') + (shown.length < rest.length ? '<button class="ak-row ak-more" data-ak-all="calls">나머지 ' + (rest.length - shown.length) + '개 보기</button>' : '')) : '')
            + head('오늘 부르지 않았거나 셀 수 없는 것') + card(zero.map(function (u) { return row(api(u) + ' data-ak-zero', esc(u.name), '오늘 0회 · ' + lastText(u), chev('right')); }).join('')
                + c.units.filter(function (u) { return !u.counted; }).map(function (u) { return row(api(u), esc(u.name), '휴대폰이 직접 불러서 서버가 셀 수 없음', chev('right')); }).join(''))
            + head('자료 수집') + card(feeds());
    }
    /** 마지막으로 부른 때. @param {object} u @returns {string} [연계] ← callsHtml · openDetail */
    function lastText(u) { return u.last ? '마지막 호출 ' + when(u.last) : '세기 시작한 뒤 부른 적 없음'; }
    /** 자료 수집 6가지 — 실패한 것을 맨 위로, 까닭과 함께. @returns {string} HTML [연계] ← callsHtml(받은 것은 GET /api/status) */
    function feeds() {
        if (!ui.status) return '<div class="ak-pad ak-red" data-ak-feeds-err>수집 상태를 불러오지 못했습니다. 이상이 없다는 뜻이 아닙니다.</div>';
        var list = FEEDS.map(function (f) { return { key: f[0], name: f[1], s: ui.status[f[0]] || {} }; }), failed = function (f) { return /실패/.test(f.s.status || ''); };
        return list.filter(failed).concat(list.filter(function (f) { return !failed(f); })).map(function (f) {
            var ok = f.s.status === '성공', mark = ok ? '<span class="ak-gr">' + icon('check') + ' 성공</span>' : '<span class="' + (failed(f) ? 'ak-red' : 'ak-am') + '">' + icon('triangle-exclamation') + ' ' + esc(f.s.status || '정보 없음') + '</span>';
            return '<div class="ak-row" data-ak-feed="' + f.key + '"><span class="ak-g"><span class="ak-n">' + f.name + '</span>' + (!ok && f.s.message ? '<span class="ak-s">' + esc(f.s.message) + '</span>' : '') + '</span><span class="ak-r ak-s">' + mark + ' · ' + esc(runText(f.s.lastRun)) + '</span></div>';
        }).join('');
    }

    // ── 키 관리 칸 ───────────────────────────────────────────────────────────
    /** 물때 키의 계정 이름. @param {object} k @param {number} i - 0부터 @returns {string} [연계] ← keysHtml · openTideKey */
    function owner(k, i) { return k.owner && k.owner !== '-' ? k.owner : (i + 1) + '번 키'; }
    /** 그 계정이 오늘 부른 횟수 글. @param {string} name @returns {string} [연계] ← keysHtml · openTideKey */
    function tideToday(name) {
        if (!ui.calls) return '오늘 횟수를 불러오지 못함';
        var u = ui.calls.units.find(function (x) { return x.id === 'tidebed'; }), p = u.parts.find(function (x) { return x.label === name; });
        return '오늘 ' + num(p ? p.n : 0) + ' / ' + num(u.max) + '회';
    }
    /** 키 관리 칸 — 키는 끝 네 자리만 보인다. 물때 키 삭제는 그 줄을 눌러야 나온다(목록에서 잘못 누르지 않게). @returns {string} HTML [연계] ← paint */
    function keysHtml() {
        return head('기상청 API허브') + card(row('data-ak-kma', '<span data-ak-kma-tail>' + esc(tail(ui.kma)) + '</span>', '기상청 자료 ' + ui.items.filter(function (i) { return /^kma-/.test(i.id); }).length + '가지가 이 키를 함께 씁니다', '<span class="ak-r" style="color:#7dd3fc;font-weight:700">키 바꾸기</span>'))
            + head('물때(TideBED) · 키 ' + ui.tide.length + '개를 번갈아 씁니다') + card(ui.tide.map(function (k, i) { return row('data-ak-tide="' + i + '"', esc(owner(k, i)), esc(tail(k.fullKey)) + ' · ' + tideToday(owner(k, i)), chev('right')); }).join('')
                + '<button class="ak-row ak-more" data-ak-tide-add>' + icon('plus') + ' 물때 키 추가</button>')
            + head('서버에서만 바꾸는 키') + card('<div class="ak-s">해양교통안전공단(MTIS), 브이월드, 카카오, 네이버, AI 키 등은 이 화면에서 바꿀 수 없습니다. 만료일은 「만료일」 칸에서 고칩니다.</div>', 'ak-pad');
    }

    // ── 아래에서 올라오는 창 ──────────────────────────────────────────────────
    /**
     * 창을 연다(뒤로가기·바깥 누름·[닫기]로 닫힘). 이미 열린 창이 있으면 그 자리에서 내용만 바꾼다.
     * 예: var s = sheet(box, '제목', '작은 글', '<input …>', '<button data-ak-ok>저장</button>'); s.ok.onclick = …
     * @param {HTMLElement} box @param {string} title @param {string} sub - esc 를 거친 HTML @param {string} inner - esc 를 거친 HTML @param {string} [foot] - 맨 아래 단추 줄. 없으면 [닫기] 하나
     * @returns {{el:HTMLElement, ok:HTMLButtonElement|null, err:function(string):void, close:function():void}} [연계] ← 아래 창들 / → PopupStack · press
     */
    function sheet(box, title, sub, inner, foot) {
        var old = document.getElementById('api-key-sheet'); if (old) old.remove();
        var el = document.createElement('div');
        el.id = 'api-key-sheet'; el.className = 'aks';
        el.innerHTML = '<div role="dialog" aria-label="' + esc(title) + '"><div><h3>' + esc(title) + '</h3><div class="ak-s">' + sub + '</div></div>' + inner
            + '<div class="ak-err" data-ak-sheet-err role="alert" style="display:none"></div>' + (foot || '<button class="ak-b" data-ak-cancel>닫기</button>') + '</div>';
        document.body.appendChild(el);
        var close = function () { if (!el.isConnected) return; if (window.PopupStack) window.PopupStack.remove('api-key-sheet'); el.remove(); };
        el.onclick = function (e) {
            var b = e.target.closest('button');
            if (e.target === el || (b && 'akCancel' in b.dataset)) close(); else if (b) press(box, b.dataset);
        };
        // 창을 갈아 끼워도 뒤로가기 항목은 하나다 — 닫을 때 지금 떠 있는 창을 찾아 지운다.
        if (window.PopupStack) window.PopupStack.push('api-key-sheet', function () { var now = document.getElementById('api-key-sheet'); if (now) now.remove(); });
        var errEl = el.querySelector('[data-ak-sheet-err]');
        return { el: el, ok: el.querySelector('[data-ak-ok]'), close: close, err: function (t) { errEl.textContent = t; errEl.style.display = t ? 'block' : 'none'; } };
    }
    /** [취소]와 할 일 단추. @param {string} okText @returns {string} [연계] ← openEdit · changeKmaKey · addTideKey */
    function saveFoot(okText) { return '<div class="ak-btns" style="grid-auto-columns:auto;grid-template-columns:1fr 2fr"><button class="ak-b" data-ak-cancel>취소</button><button class="ak-b ak-b-k" data-ak-ok>' + okText + '</button></div>'; }

    /** 창의 할 일 단추: 누르는 동안 막고, 되면 닫고 보던 자리에 알림 줄을 띄우며, 안 되면 창에 까닭을 보인다. 기다리는 사이 창을 닫았으면 안 된 까닭도 알림 줄로 알린다. @param {HTMLElement} box @param {object} s - sheet() 결과 @param {function():Promise<string>} job - 알림 줄에 쓸 글을 돌려준다 @returns {void} [연계] ← openEdit · openTideKey · changeKmaKey · addTideKey */
    function onSave(box, s, job) {
        s.ok.onclick = async function () {
            s.err(''); s.ok.disabled = true;
            var msg, bad = false;
            try { msg = await job(); } catch (e) {
                bad = true;
                msg = '저장하지 못했습니다: ' + ((e && e.message) || e);
                if (s.el.isConnected) { s.err(msg); s.ok.disabled = false; return; }
            }
            s.close();
            if (!box.isConnected) return;
            var host = box.parentNode, y = host.scrollTop;
            ui.msg = msg; ui.bad = bad; await draw(box); host.scrollTop = y;
        };
    }

    /** 최근 7일 막대. 기록이 없는 날은 점선 빈칸(0회가 아니다), 실패는 붉은 부분과 글로. @param {object} u @returns {string} HTML [연계] ← openDetail */
    function week(u) {
        var top = Math.max.apply(null, u.days.map(function (d) { return d ? d.n : 0; })) || 1, f = u.days.reduce(function (a, d) { return a + (d ? d.f : 0); }, 0);
        return '<div><b>최근 7일</b><div class="ak-ch">' + u.days.map(function (d, i) {
            var now = i === u.days.length - 1;
            return '<div>' + (!d ? '기록<br>없음<u class="none"></u>' : num(d.n) + '<u class="' + (now ? 'now' : '') + '" style="height:' + Math.max(d.n ? 3 : 1, Math.round(64 * d.n / top)) + 'px">' + (d.f ? '<s style="height:' + Math.round(100 * d.f / d.n) + '%"></s>' : '') + '</u>') + (now ? '오늘' : Number(ui.calls.dates[i].slice(8)) + '일') + '</div>';
        }).join('') + '</div>' + (f ? '<div class="ak-s" style="margin-top:6px"><span class="ak-red">붉은 부분</span>은 실패한 횟수입니다. 7일 동안 ' + num(f) + '회.</div>' : '') + '</div>';
    }

    /**
     * API 하나를 누르면 나오는 창 — 오늘 횟수 · 한도 · 최근 7일 · 만료일과 [갱신].
     * 예: openDetail(box, 'mtis') · openDetail(box, 'tidebed-2') → 물때 창(키 3개가 함께 나온다)
     * @param {HTMLElement} box @param {string} id - 세는 단위 id 또는 만료일 항목 id @returns {void} [연계] ← press / → openEdit
     */
    function openDetail(box, id) {
        var u = ui.calls && ui.calls.units.find(function (x) { return x.id === id || x.keys.indexOf(id) >= 0; });
        var list = ui.items.filter(function (i) { return u ? u.keys.indexOf(i.id) >= 0 : i.id === id; }), html;
        var box1 = function (t, s) { return card('<b>' + t + '</b><div class="ak-s">' + s + '</div>', 'ak-pad'); };
        if (!u) html = box1('호출 횟수를 불러오지 못했습니다', '0회라는 뜻이 아닙니다. 잠시 뒤 다시 열어 주세요.');
        else if (!u.counted) html = box1('호출 횟수를 셀 수 없습니다', '지도를 휴대폰이 직접 불러서 우리 서버를 거치지 않습니다.');
        else {
            var d = today(u), parts = u.parts.length ? u.parts : [{ label: '하루 한도', n: d.n }];
            html = '<div><div class="ak-top"><span class="ak-big">오늘 ' + num(d.n) + '회</span><span class="' + (d.f ? 'ak-red' : 'ak-s') + '">' + (u.tool === 'only' ? '실패는 셀 수 없음' : '실패 ' + num(d.f) + '회') + '</span></div><div class="ak-s">' + (d.n && u.lastOk ? '마지막 성공 ' + when(u.lastOk) : lastText(u)) + (u.max ? '' : ' · 하루 한도 모름') + '</div>'
                + (u.max ? parts.map(function (p) { return '<div class="ak-kv"><span>' + esc(p.label) + '</span><span>' + num(p.n) + ' / ' + num(u.max) + '회</span></div>' + bar(p.n / u.max); }).join('') : '')
                + (u.tool ? '<div class="ak-s" style="margin-top:8px" data-ak-tool>다음 해 물때를 미리 받는 도구가 부른 횟수는 도구가 끝나야 더해집니다. 그 도구의 실패와, 도중에 멈춘 도구가 부른 횟수는 셀 수 없습니다.</div>' : '') + '</div>' + week(u);
        }
        sheet(box, u ? u.name : list[0].name, list.length ? '쓰는 곳: ' + esc(list[0].use) : '만료일 목록에 없는 자료입니다', html + '<div>' + list.map(function (i) {
            return '<div class="ak-line"><span class="ak-g">' + (list.length > 1 ? esc(i.name) : '만료일') + '<br>' + (i.expires ? '<b>' + esc(i.expires) + '</b> <span class="ak-s" style="display:inline">' + leftText(i.expires) + '</span>' : '<b class="ak-am">만료일 모름</b>') + '</span><button class="ak-b" data-ak-edit="' + esc(i.id) + '">' + (i.expires ? '갱신' : '입력') + '</button></div>';
        }).join('') + '</div>');
    }

    /**
     * 만료일 갱신 창 — 날짜를 고르는 동안 남은 날과 「알림이 멈추는지」를 바로 보인다.
     * 예: openEdit(box, {id:'mtis', name:'…', expires:'2027-01-11', …})
     * @param {HTMLElement} box @param {object} item @returns {void} [연계] ← press / → PUT /api/admin/api-key-expiry/:id
     */
    function openEdit(box, item) {
        var s = sheet(box, item.name, item.expires ? '지금 만료일 ' + esc(item.expires) + ' · ' + leftText(item.expires) : '지금은 만료일을 모릅니다',
            '<label>새 만료일<input type="date" class="ak-in" data-ak-date value="' + esc(item.expires || '') + '"></label>'
            + '<div class="ak-btns"><button class="ak-b" data-ak-add="1">1년 뒤로</button><button class="ak-b" data-ak-add="2">2년 뒤로</button></div><div class="ak-res" data-ak-result></div>'
            + '<div class="ak-s">날짜를 바꾸면 알림만 멈춥니다. 연장하면서 <b class="ak-am">새 키를 받았다면 키도 바꿔야</b> 합니다. ' + (/^(kma|tidebed)-/.test(item.id) ? '「키 관리」 칸에서 바꿉니다.' : '이 키는 서버에서만 바꿀 수 있습니다.') + '</div>', saveFoot('저장'));
        var input = s.el.querySelector('[data-ak-date]'), out = s.el.querySelector('[data-ak-result]');
        var show = function () {
            var v = input.value, bad = !v || left(v) <= 0, stops = !bad && left(v) > ui.soonDays;
            out.textContent = !v ? '새 만료일을 골라 주세요.' : bad ? '오늘보다 뒤의 날짜를 골라 주세요.' : left(v) + '일 남음 · ' + (stops ? '저장하면 만료 알림이 오지 않습니다' : ui.soonDays + '일 안이라 알림은 계속 갑니다');
            out.className = 'ak-res ' + (stops ? 'ak-gr' : 'ak-am');
            s.ok.disabled = bad;
        };
        input.onchange = show;
        s.el.querySelectorAll('[data-ak-add]').forEach(function (b) { b.onclick = function () { input.value = addYears(item.expires || ui.today, Number(b.dataset.akAdd)); show(); }; });
        onSave(box, s, async function () {
            var v = input.value;
            await call('/api/admin/api-key-expiry/' + encodeURIComponent(item.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expires: v }) });
            return '만료일을 저장했습니다. ' + item.name + ', ' + leftText(v) + '.' + (left(v) > ui.soonDays ? ' 만료 알림은 오지 않습니다.' : ' ' + ui.soonDays + '일 안이라 알림은 계속 갑니다.');
        });
        show();
    }

    /** 기상청 키 바꾸기 창. @param {HTMLElement} box @returns {void} [연계] ← press / → POST /api/config */
    function changeKmaKey(box) {
        var s = sheet(box, '기상청 API허브 키 바꾸기', '다음 수집부터 새 키를 씁니다. 지금 키는 지워지고 되돌릴 수 없습니다.', '<label>새 인증키<input class="ak-in" data-ak-key autocomplete="off"></label>', saveFoot('바꾸기'));
        onSave(box, s, async function () {
            var key = s.el.querySelector('[data-ak-key]').value.trim();
            if (!key) throw new Error('새 인증키를 넣어 주세요.');
            await call('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ KMA_HUB_KEY: key }) });
            return '기상청 키를 바꿨습니다. 다음 수집부터 씁니다.';
        });
    }

    /** 물때 키 추가 창(만료일은 「만료일」 칸 한 곳에서만 관리하므로 여기서 받지 않는다). @param {HTMLElement} box @returns {void} [연계] ← press / → POST /api/tidebed/key */
    function addTideKey(box) {
        var s = sheet(box, '물때 키 추가', '다른 키와 번갈아 씁니다. 계정 이름으로 횟수를 나눠 세므로 다른 키와 겹치지 않게 적어 주세요.', '<label>새 인증키<input class="ak-in" data-ak-key autocomplete="off"></label><label>계정 이름<input class="ak-in" data-ak-owner placeholder="예: JIN"></label>', saveFoot('추가'));
        onSave(box, s, async function () {
            var key = s.el.querySelector('[data-ak-key]').value.trim(), name = s.el.querySelector('[data-ak-owner]').value.trim();
            if (!key) throw new Error('인증키를 넣어 주세요.');
            if (!name) throw new Error('계정 이름을 넣어 주세요.');
            if (ui.tide.some(function (k, i) { return owner(k, i) === name; })) throw new Error('이미 있는 계정 이름입니다.');
            await call('/api/tidebed/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key, owner: name }) });
            return '물때 키를 추가했습니다.';
        });
    }

    /**
     * 물때 키 하나의 창 — 삭제는 여기에만 있다. 서버는 순번으로 지우므로, 지우기 직전에 목록을 다시 받아 그 키가 지금 몇 번째인지 찾는다(그 사이 목록이 바뀌었으면 다른 키가 지워진다).
     * @param {HTMLElement} box @param {object} k - {fullKey, owner} @returns {void} [연계] ← press / → GET /api/tidebed/config · DELETE /api/tidebed/key/:index
     */
    function openTideKey(box, k) {
        var name = owner(k, ui.tide.indexOf(k)), more = ui.tide.length - 1;
        var s = sheet(box, name, '물때(TideBED) · ' + esc(tail(k.fullKey)) + ' · ' + tideToday(name), '', '<button class="ak-b" data-ak-cancel>닫기</button><div style="border-top:1px solid rgba(255,255,255,0.1);padding-top:16px"><div class="ak-s" style="margin-bottom:8px">'
            + (more ? '지우면 되돌릴 수 없습니다. 남은 키 ' + more + '개로 물때를 계속 받습니다.</div><button class="ak-b ak-b-d" style="width:100%" data-ak-ok>이 키 삭제</button>' : '마지막 키라 지울 수 없습니다.</div>') + '</div>');
        if (more) onSave(box, s, async function () {
            var i = (await call('/api/tidebed/config')).keys.findIndex(function (x) { return x.fullKey === k.fullKey; });
            if (i < 0) throw new Error('이미 지워진 키입니다. 창을 닫고 다시 열어 주세요.');
            await call('/api/tidebed/key/' + i, { method: 'DELETE' });
            return name + ' 키를 삭제했습니다.';
        });
    }

    window.renderUnifiedApiContent = renderUnifiedApiContent;
})();
