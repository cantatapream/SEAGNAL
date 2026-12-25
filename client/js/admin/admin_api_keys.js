/**
 * ============================================================================
 * 파일명: client/js/admin/admin_api_keys.js
 * 역할  : 관리자 센터 「API 설정」 탭 — 세 칸(만료일 · 수집 상태 · 키 관리)으로 나눠 보인다.
 *         만료일은 30일 안에 끝나는 키를 맨 위에 크게, 나머지는 발급 홈페이지별로 묶고 [갱신]으로 새 날짜를 저장한다.
 *         (2026-12-25 사용자 요청 「그 api 탭에서 일자를 갱신할 수 있도록 하는 기능도 넣었으면 좋겠어.
 *          갱신되면 더이상 푸시알림이 안와도되니까」 · 시안 확인 뒤 「화면만 먼저 만들기」 선택)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin.js(window.fetch 관리자 토큰 래퍼 · adminAuthenticated) · core/backbutton.js PopupStack ·
 *                    shared/ui/wheel_date_picker.js(날짜 칸을 누르면 휠이 뜬다)
 *  - 서버 API      : GET /api/admin/api-key-expiry · PUT /api/admin/api-key-expiry/:id (routes/api_key_expiry.js) ·
 *                    GET /api/status · GET·POST /api/config (routes/weather.js) ·
 *                    GET /api/tidebed/config · POST·DELETE /api/tidebed/key (routes/tide.js)
 *  - 마크업        : 없음(#unified-admin-body 안에 그린다. 창은 #api-key-sheet)
 *  - 나를 쓰는 곳  : admin.js switchUnifiedAdminTab('api') → renderUnifiedApiContent(body)
 * [로드 순서] admin_claude_relay.js 다음 · admin_collect.js 이전 (전역 함수 renderUnifiedApiContent 하나만 내놓는다)
 * ============================================================================
 */
(function () {
    'use strict';
    var NO_DATE = '만료일을 아직 모르는 키';
    // 발급처 이름 → 발급 홈페이지. 목록에 새 발급처가 생기면 링크 단추만 빠진다.
    var SITES = [
        [/해양교통안전공단|MTIS/i, 'https://mtisopenapi.komsa.or.kr/uat/api/authStatus.do'],
        [/기상청/, 'https://apihub.kma.go.kr'],
        [/공공데이터/, 'https://www.data.go.kr'],
        [/브이월드|vworld/i, 'https://www.vworld.kr']
    ];
    // 수집 상태 칸. 보기만 한다 — [지금 받기]는 두지 않는다(2026-12-25 사용자 「수집상태에서 지금 받기는 불필요 함」)
    var FEEDS = [
        { key: 'general', name: '기상 예보' },
        { key: 'zone', name: '해구별 예보' },
        { key: 'buoys', name: '관측 부이' },
        { key: 'fishing', name: '해양생활기상' },
        { key: 'surfing', name: '서핑 지수', note: '해양생활기상과 함께 받습니다' },
        { key: 'smallZone', name: '소해구 예보', note: '자동으로만 받습니다' }
    ];
    var TABS = [['expiry', '만료일'], ['status', '수집 상태'], ['keys', '키 관리']];
    var ui = { tab: 'expiry', open: {}, today: '', soonDays: 0, items: [], msg: '' };

    var BTN = 'height:44px;padding:0 14px;border:0;border-radius:10px;background:#2a3a59;color:#dbeafe;font:inherit;font-size:13px;font-weight:700;cursor:pointer;';
    var CARD = 'border-radius:14px;background:#1b2740;border:1px solid #2b3a56;';
    var FIELD = 'width:100%;height:48px;box-sizing:border-box;padding:0 14px;border:1px solid #4a628c;border-radius:10px;background:#0f192c;color:#fff;color-scheme:dark;font:inherit;font-size:16px;';

    var url = function (p) { return CONFIG.API_BASE + p; };
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var tail = function (k) { return k ? '끝자리 ' + String(k).slice(-4) : '등록된 키 없음'; };
    var warnBox = function (t) { return '<div data-ak-error style="padding:14px;border-radius:12px;background:#3b0d0d;color:#fecaca;">' + esc(t) + '</div>'; };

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
    /** 남은 날 수를 글로. 예: leftText('2027-01-11') → '17일 남음' @param {string} d @returns {string} [연계] ← expiryHtml · openSheet */
    function leftText(d) { var n = left(d); return n < 0 ? -n + '일 지남' : n === 0 ? '오늘 만료' : n + '일 남음'; }

    /**
     * 날짜를 몇 년 뒤로 민다(2월 29일은 그 해에 없으면 28일로).
     * 예: addYears('2028-02-29', 1) → '2029-02-28'
     * @param {string} d @param {number} n @returns {string} [연계] ← openSheet 의 「1년 뒤로」·「2년 뒤로」
     */
    function addYears(d, n) {
        var y = Number(d.slice(0, 4)) + n, md = d.slice(5);
        if (md === '02-29' && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) md = '02-28';
        return y + '-' + md;
    }

    /**
     * 「API 설정」 탭을 그린다.
     * 예: renderUnifiedApiContent(document.getElementById('unified-admin-body'))
     * @param {HTMLElement} host @returns {Promise<void>} [연계] ← admin.js switchUnifiedAdminTab('api') / → draw
     */
    async function renderUnifiedApiContent(host) {
        if (!adminAuthenticated.api) return;
        ui.tab = 'expiry'; ui.msg = '';
        host.innerHTML = '<div data-api-keys style="color:#e2e8f0;font-size:14px;line-height:1.5;word-break:keep-all;display:flex;flex-direction:column;gap:14px;"></div>';
        await draw(host.firstChild);
    }

    /** 칸 단추 줄과 고른 칸을 그린다. 늦게 온 응답이 다른 칸을 덮지 않게 그 사이 칸이 바뀌었으면 버린다. @param {HTMLElement} box @returns {Promise<void>} [연계] ← renderUnifiedApiContent · 각 단추 / → expiryHtml · statusHtml · keysHtml */
    async function draw(box) {
        var tab = ui.tab;
        box.innerHTML = '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;background:#0b1322;border-radius:12px;">'
            + TABS.map(function (t) { var on = t[0] === tab; return '<button data-ak-tab="' + t[0] + '" aria-pressed="' + on + '" style="' + BTN + 'padding:0;background:' + (on ? '#1d4e74' : 'transparent') + ';color:' + (on ? '#fff' : '#a9b8cf') + ';font-size:14px;">' + t[1] + '</button>'; }).join('')
            + '</div><div data-ak-body style="display:flex;flex-direction:column;gap:14px;"><div style="text-align:center;padding:30px;color:#a9b8cf;"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> 불러오는 중</div></div>';
        box.querySelectorAll('[data-ak-tab]').forEach(function (b) { b.onclick = function () { ui.tab = b.dataset.akTab; ui.msg = ''; draw(box); }; });
        var body = box.querySelector('[data-ak-body]'), html;
        try { html = await ({ expiry: expiryHtml, status: statusHtml, keys: keysHtml }[tab])(); }
        catch (e) { console.warn('[관리자 API] 불러오기 실패:', tab, e && e.message); html = warnBox('불러오지 못했습니다(' + ((e && e.message) || '연결 실패') + '). 이상이 없는 것이 아니라 못 본 것입니다. 잠시 뒤 다시 열어 주세요.'); }
        if (!body.isConnected) return;
        body.innerHTML = (ui.msg ? '<div role="status" data-ak-msg style="padding:12px 14px;border-radius:12px;background:#10302c;border:1px solid #1f6f60;color:#a7f3d0;font-weight:700;">' + esc(ui.msg) + '</div>' : '') + html;
        bind(box, body);
    }

    /** 그려진 단추에 할 일을 붙인다. @param {HTMLElement} box @param {HTMLElement} body @returns {void} [연계] ← draw / → openSheet · changeKmaKey · addTideKey · deleteTideKey */
    function bind(box, body) {
        var on = function (sel, fn) { body.querySelectorAll(sel).forEach(function (el) { el.onclick = function () { fn(el); }; }); };
        on('[data-ak-edit]', function (el) { openSheet(box, ui.items.find(function (i) { return i.id === el.dataset.akEdit; })); });
        body.querySelectorAll('details[data-ak-group]').forEach(function (d) { d.ontoggle = function () { ui.open[d.dataset.akGroup] = d.open; }; });
        on('[data-ak-kma]', function () { changeKmaKey(box); });
        on('[data-ak-tide-add]', function () { addTideKey(box); });
        on('[data-ak-tide-del]', function (el) { deleteTideKey(box, Number(el.dataset.akTideDel), el.dataset.akName); });
    }

    // ── 만료일 칸 ────────────────────────────────────────────────────────────
    /** 만료일 칸: 30일 안(지난 것 포함)은 맨 위 큰 카드, 전체는 발급처별 묶음(빠른 순), 날짜 없는 키는 맨 아래 묶음. @returns {Promise<string>} HTML [연계] ← draw */
    async function expiryHtml() {
        var r = await call('/api/admin/api-key-expiry');
        ui.today = r.today; ui.soonDays = r.warnDays; ui.items = r.items;
        var dated = r.items.filter(function (i) { return i.expires; }).sort(function (a, b) { return a.expires < b.expires ? -1 : a.expires > b.expires ? 1 : 0; });
        var soon = dated.filter(function (i) { return left(i.expires) <= ui.soonDays; });
        var html = soon.map(function (i) {
            var site = SITES.find(function (s) { return s[0].test(i.issuer); });
            return '<div data-ak-soon="' + esc(i.id) + '" style="padding:16px;border-radius:14px;background:#3a2a12;border:1px solid #a16207;display:flex;flex-direction:column;gap:12px;">'
                + '<div style="display:flex;justify-content:space-between;gap:12px;"><div><div style="font-size:13px;font-weight:700;color:#fcd34d;">' + (left(i.expires) < 0 ? '만료됨' : '곧 만료') + '</div><div style="font-size:17px;font-weight:800;color:#fff;">' + esc(i.name) + '</div></div>'
                + '<div style="font-size:22px;font-weight:800;color:#fcd34d;white-space:nowrap;">' + leftText(i.expires) + '</div></div>'
                + '<div style="color:#f1e4c8;font-size:13px;">' + esc(i.expires) + ' 만료. 연장하지 않으면 멈추는 곳: ' + esc(i.use) + '</div>'
                + '<div style="display:flex;gap:8px;">' + (site ? '<a href="' + site[1] + '" target="_blank" rel="noopener" style="flex:1;height:44px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;border-radius:10px;border:1px solid #a16207;color:#fde68a;font-weight:700;text-decoration:none;">발급 홈페이지</a>' : '')
                + '<button data-ak-edit="' + esc(i.id) + '" style="' + BTN + 'flex:1;background:#fbbf24;color:#1c1403;font-size:14px;font-weight:800;">만료일 갱신</button></div></div>';
        }).join('');
        if (!soon.length) html = '<div data-ak-none style="padding:14px 16px;border-radius:14px;background:#10302c;border:1px solid #1f6f60;color:#a7f3d0;">' + ui.soonDays + '일 안에 만료되는 키가 없습니다.</div>';
        var groups = [];
        dated.concat(r.items.filter(function (i) { return !i.expires; })).forEach(function (i) {
            var name = i.expires ? i.issuer : NO_DATE, g = groups.find(function (x) { return x.name === name; });
            if (!g) groups.push(g = { name: name, list: [] });
            g.list.push(i);
        });
        return html + groups.map(function (g) {
            var first = g.list[0].expires;
            return '<details data-ak-group="' + esc(g.name) + '"' + (ui.open[g.name] ? ' open' : '') + ' style="' + CARD + 'overflow:hidden;"><summary style="min-height:44px;padding:10px 14px;cursor:pointer;">'
                + '<b style="font-size:15px;color:#fff;">' + esc(g.name) + '</b><div style="font-size:13px;color:#a9b8cf;">' + g.list.length + '개' + (first ? ' · 가장 빠른 만료 ' + esc(first) : ' · 날짜를 넣으면 알림 대상이 됩니다') + '</div></summary>'
                + g.list.map(function (i) {
                    var c = !i.expires || left(i.expires) <= ui.soonDays ? '#fcd34d' : '#a7f3d0';
                    return '<div data-ak-row="' + esc(i.id) + '" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 8px 9px 14px;border-top:1px solid #2b3a56;"><div style="min-width:0;"><div style="font-weight:700;color:#f1f5f9;">' + esc(i.name) + '</div><div style="font-size:12.5px;color:#a9b8cf;">' + esc(i.use) + '</div><div style="font-size:12.5px;color:' + c + ';">' + (i.expires ? esc(i.expires) + ' · ' + leftText(i.expires) : '만료일 미확인') + '</div></div>'
                        + '<button data-ak-edit="' + esc(i.id) + '" aria-label="' + esc(i.name) + ' 만료일 ' + (i.expires ? '갱신' : '입력') + '" style="' + BTN + 'flex:none;">' + (i.expires ? '갱신' : '입력') + '</button></div>';
                }).join('') + '</details>';
        }).join('');
    }

    /**
     * 화면 아래에서 올라오는 창을 연다(뒤로가기·바깥 누름·[취소]로 닫힘).
     * 예: var s = sheet('제목', '<input id="x">', '저장'); s.ok.onclick = …
     * @param {string} title @param {string} inner - 이미 esc 를 거친 HTML @param {string} okText
     * @returns {{el:HTMLElement, ok:HTMLButtonElement, err:function(string):void, close:function():void}} [연계] ← openSheet · changeKmaKey · addTideKey / → PopupStack
     */
    function sheet(title, inner, okText) {
        var old = document.getElementById('api-key-sheet'); if (old) old.remove();
        var el = document.createElement('div');
        el.id = 'api-key-sheet';
        el.style.cssText = 'position:fixed;inset:0;z-index:20000;background:rgba(4,9,20,0.72);display:flex;align-items:flex-end;justify-content:center;';
        el.innerHTML = '<div role="dialog" aria-label="' + esc(title) + '" style="width:100%;max-width:520px;max-height:90vh;overflow-y:auto;box-sizing:border-box;padding:22px 20px calc(24px + env(safe-area-inset-bottom,0px));border-radius:20px 20px 0 0;background:#1f2c47;color:#e2e8f0;font-size:14px;line-height:1.5;word-break:keep-all;display:flex;flex-direction:column;gap:14px;">'
            + '<h3 style="margin:0;font-size:19px;font-weight:800;color:#fff;">' + esc(title) + '</h3>' + inner
            + '<div data-ak-sheet-err role="alert" style="display:none;color:#fecaca;font-weight:700;"></div>'
            + '<div style="display:grid;grid-template-columns:1fr 2fr;gap:8px;"><button data-ak-cancel style="' + BTN + 'height:50px;background:#2f4166;">취소</button><button data-ak-ok style="' + BTN + 'height:50px;background:#38bdf8;color:#06233a;font-size:15px;font-weight:800;">' + esc(okText) + '</button></div></div>';
        document.body.appendChild(el);
        var close = function () { if (window.PopupStack) window.PopupStack.remove('api-key-sheet'); el.remove(); };
        el.onclick = function (e) { if (e.target === el) close(); };
        el.querySelector('[data-ak-cancel]').onclick = close;
        if (window.PopupStack) window.PopupStack.push('api-key-sheet', function () { el.remove(); });
        var errEl = el.querySelector('[data-ak-sheet-err]');
        return { el: el, ok: el.querySelector('[data-ak-ok]'), close: close, err: function (t) { errEl.textContent = t; errEl.style.display = t ? 'block' : 'none'; } };
    }

    /** 창의 저장 단추: 누르는 동안 막고, 되면 닫고 알림 줄을 남기며, 안 되면 창에 까닭을 보인다. @param {HTMLElement} box @param {object} s - sheet() 결과 @param {function():Promise<string>} job - 알림 줄에 쓸 글을 돌려준다 @returns {void} [연계] ← openSheet · changeKmaKey · addTideKey */
    function onSave(box, s, job) {
        s.ok.onclick = async function () {
            s.err(''); s.ok.disabled = true;
            try { ui.msg = await job(); s.close(); if (box.isConnected) draw(box); }
            catch (e) { s.err('저장하지 못했습니다: ' + ((e && e.message) || e)); s.ok.disabled = false; }
        };
    }

    /**
     * 만료일 갱신 창 — 날짜를 고르는 동안 남은 날과 「알림이 멈추는지」를 바로 보인다.
     * 예: openSheet(box, {id:'mtis', name:'…', expires:'2027-01-11', …})
     * @param {HTMLElement} box @param {object} item @returns {void} [연계] ← bind / → PUT /api/admin/api-key-expiry/:id
     */
    function openSheet(box, item) {
        var s = sheet(item.name, '<div style="font-size:13px;color:#b6c4d9;margin-top:-10px;">' + (item.expires ? '지금 만료일 ' + esc(item.expires) + ' · ' + leftText(item.expires) : '지금은 만료일이 없습니다') + '</div>'
            + '<label style="font-size:13px;font-weight:700;color:#dbeafe;">새 만료일<input type="date" data-ak-date value="' + esc(item.expires || '') + '" style="' + FIELD + 'margin-top:6px;font-weight:700;"></label>'
            + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;"><button data-ak-add="1" style="' + BTN + 'background:#2f4166;">1년 뒤로</button><button data-ak-add="2" style="' + BTN + 'background:#2f4166;">2년 뒤로</button></div>'
            + '<div data-ak-result style="padding:12px 14px;border-radius:10px;background:#0f192c;font-weight:700;"></div>'
            + '<div style="font-size:13px;color:#cbd5e1;">날짜를 바꾸면 알림만 멈춥니다. 연장하면서 <b style="color:#fcd34d;">새 키를 받았다면 키도 새것으로 바꿔야</b> 자료가 계속 들어옵니다.</div>', '저장');
        var input = s.el.querySelector('[data-ak-date]'), out = s.el.querySelector('[data-ak-result]');
        var show = function () {
            var v = input.value, bad = !v || left(v) <= 0, stops = !bad && left(v) > ui.soonDays;
            out.textContent = !v ? '새 만료일을 골라 주세요.' : bad ? '오늘보다 뒤의 날짜를 골라 주세요.' : left(v) + '일 남음 · ' + (stops ? '저장하면 만료 알림이 오지 않습니다' : ui.soonDays + '일 안이라 알림은 계속 갑니다');
            out.style.color = stops ? '#a7f3d0' : '#fcd34d';
            s.ok.disabled = bad; s.ok.style.opacity = bad ? '0.5' : '1';
        };
        input.onchange = show;
        s.el.querySelectorAll('[data-ak-add]').forEach(function (b) { b.onclick = function () { input.value = addYears(item.expires || ui.today, Number(b.dataset.akAdd)); show(); }; });
        onSave(box, s, async function () {
            var v = input.value;
            await call('/api/admin/api-key-expiry/' + encodeURIComponent(item.id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expires: v }) });
            return item.name + ' 만료일을 ' + v + '로 저장했습니다.' + (left(v) > ui.soonDays ? ' 만료 알림은 오지 않습니다.' : ' ' + ui.soonDays + '일 안이라 알림은 계속 갑니다.');
        });
        show();
    }

    // ── 수집 상태 칸 ─────────────────────────────────────────────────────────
    /** 수집 상태 칸 — 실패한 것을 맨 위로. @returns {Promise<string>} HTML [연계] ← draw / → GET /api/status */
    async function statusHtml() {
        var st = await call('/api/status');
        var list = FEEDS.map(function (f) { return Object.assign({ s: st[f.key] || {} }, f); });
        var failed = function (f) { return /실패/.test(f.s.status || ''); };
        return list.filter(failed).concat(list.filter(function (f) { return !failed(f); })).map(function (f) {
            var ok = f.s.status === '성공', c = ok ? ['#12443b', '#a7f3d0'] : failed(f) ? ['#5b1a1a', '#fecaca'] : ['#334155', '#e2e8f0'];
            return '<div data-ak-feed="' + f.key + '" style="' + CARD + 'padding:12px 10px 12px 14px;"><div style="display:flex;align-items:center;gap:8px;"><b style="font-size:15px;color:#fff;">' + f.name + '</b><span style="padding:0 8px;border-radius:99px;background:' + c[0] + ';color:' + c[1] + ';font-size:12px;font-weight:700;">' + esc(f.s.status || '정보 없음') + '</span></div>'
                + '<div style="font-size:13px;color:#cbd5e1;">마지막 수집 ' + esc(f.s.lastRun || '기록 없음') + '</div>' + (f.note ? '<div style="font-size:12.5px;color:#a9b8cf;">' + f.note + '</div>' : '')
                + (!ok && f.s.message ? '<div style="font-size:12.5px;color:#fecaca;overflow-wrap:anywhere;">' + esc(f.s.message) + '</div>' : '') + '</div>';
        }).join('');
    }

    // ── 키 관리 칸 ───────────────────────────────────────────────────────────
    /** 키 관리 칸 — 키는 끝 네 자리만 보인다. @returns {Promise<string>} HTML [연계] ← draw / → GET /api/config · GET /api/tidebed/config */
    async function keysHtml() {
        var got = await Promise.all([call('/api/config'), call('/api/tidebed/config')]), kma = got[0], tide = got[1];
        return '<div style="' + CARD + 'padding:14px;"><b style="font-size:15px;color:#fff;">기상청 API허브</b><div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;"><span data-ak-kma-tail style="color:#cbd5e1;">' + esc(tail(kma.KMA_HUB_KEY)) + '</span><button data-ak-kma style="' + BTN + '">키 바꾸기</button></div></div>'
            + '<div style="' + CARD + 'overflow:hidden;"><div style="padding:14px 14px 10px;"><b style="font-size:15px;color:#fff;">물때 키 (TideBED)</b><div style="font-size:13px;color:#a9b8cf;">오늘 ' + Number(tide.totalUsed).toLocaleString() + '회 / ' + Number(tide.totalLimit).toLocaleString() + '회</div></div>'
            + tide.keys.map(function (k, i) {
                var name = k.owner && k.owner !== '-' ? k.owner + ' 계정' : (i + 1) + '번 키';
                return '<div data-ak-tide style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 8px 9px 14px;border-top:1px solid #2b3a56;"><div><div style="font-weight:700;color:#f1f5f9;">' + esc(name) + (tide.currentIndex === i ? ' <span style="color:#a7f3d0;font-size:12px;">사용 중</span>' : '') + '</div><div style="font-size:12.5px;color:#a9b8cf;">' + esc(tail(k.fullKey)) + ' · 오늘 ' + Number(k.used).toLocaleString() + '회</div></div>'
                    + '<button data-ak-tide-del="' + i + '" data-ak-name="' + esc(name) + '" aria-label="' + esc(name) + ' 키 삭제" style="' + BTN + 'background:#40222c;color:#fecdd3;">삭제</button></div>';
            }).join('')
            + '<div style="padding:10px 14px 14px;border-top:1px solid #2b3a56;"><button data-ak-tide-add style="' + BTN + 'width:100%;background:transparent;border:1px solid #38bdf8;color:#7dd3fc;">물때 키 추가</button></div></div>'
            + '<div style="' + CARD + 'padding:14px;"><b style="font-size:15px;color:#fff;">서버에서만 바꾸는 키</b><div style="font-size:13px;color:#cbd5e1;">해양교통안전공단(MTIS), 브이월드, 카카오, 네이버, AI 키 등은 서버 비밀값이라 이 화면에서 바꿀 수 없습니다. 만료일은 「만료일」 칸에서 관리합니다.</div></div>';
    }

    /** 기상청 키 바꾸기 창. @param {HTMLElement} box @returns {void} [연계] ← bind / → POST /api/config */
    function changeKmaKey(box) {
        var s = sheet('기상청 API허브 키 바꾸기', '<label style="font-size:13px;font-weight:700;">새 인증키<input data-ak-key autocomplete="off" style="' + FIELD + 'margin-top:6px;"></label><div style="font-size:13px;color:#cbd5e1;">다음 수집부터 새 키를 씁니다. 지금 키는 지워지고 되돌릴 수 없습니다.</div>', '바꾸기');
        onSave(box, s, async function () {
            var key = s.el.querySelector('[data-ak-key]').value.trim();
            if (!key) throw new Error('새 인증키를 넣어 주세요.');
            await call('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ KMA_HUB_KEY: key }) });
            return '기상청 키를 바꿨습니다. 다음 수집부터 씁니다.';
        });
    }

    /** 물때 키 추가 창(만료일은 「만료일」 칸 한 곳에서만 관리하므로 여기서 받지 않는다). @param {HTMLElement} box @returns {void} [연계] ← bind / → POST /api/tidebed/key */
    function addTideKey(box) {
        var s = sheet('물때 키 추가', '<label style="font-size:13px;font-weight:700;">새 인증키<input data-ak-key autocomplete="off" style="' + FIELD + 'margin-top:6px;"></label><label style="font-size:13px;font-weight:700;">계정 이름<input data-ak-owner placeholder="예: JIN" style="' + FIELD + 'margin-top:6px;"></label>', '추가');
        onSave(box, s, async function () {
            var key = s.el.querySelector('[data-ak-key]').value.trim(), owner = s.el.querySelector('[data-ak-owner]').value.trim();
            if (!key) throw new Error('인증키를 넣어 주세요.');
            await call('/api/tidebed/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key, owner: owner }) });
            return '물때 키를 추가했습니다.';
        });
    }

    /** 물때 키 삭제(한 번 더 묻는다). @param {HTMLElement} box @param {number} index @param {string} name @returns {Promise<void>} [연계] ← bind / → DELETE /api/tidebed/key/:index */
    async function deleteTideKey(box, index, name) {
        if (!confirm(name + ' 키를 삭제할까요? 되돌릴 수 없습니다.')) return;
        try { await call('/api/tidebed/key/' + index, { method: 'DELETE' }); ui.msg = name + ' 키를 삭제했습니다.'; draw(box); }
        catch (e) { alert('삭제하지 못했습니다: ' + e.message); }
    }

    window.renderUnifiedApiContent = renderUnifiedApiContent;
})();
