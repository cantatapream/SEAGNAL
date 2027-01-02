/**
 * ============================================================================
 * 파일명: client/js/admin/admin_tide_year.js
 * 역할  : 관리자 센터 「조석」 탭 — 다음 해 조석 1년치 수집 진행 게이지(앱을 껐다 켜도 서버가 기억한 진행 그대로)와
 *         검토 세션 결과(차이·크기·조치)를 하위 탭으로 보인다. 버튼으로 수집 시작·멈춤·검토 세션 열기.
 *         (2026-11-29 사용자 시안 그대로 — 설계 local_server/services/tide_year_job.design.md §4·§9-15)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin.js(window.fetch 관리자 토큰 래퍼 — /api/admin/* 에 X-Admin-Token 자동 첨부 · switchUnifiedAdminTab 이 나를 부름)
 *  - 서버 API      : GET /api/admin/tide-year/status[?only=badge] · POST /api/admin/tide-year/start · stop · review (routes/tide_year.js)
 *  - 마크업        : 없음(관리자 모달 #unified-admin-body 안에 그린다)
 *  - 나를 쓰는 곳  : admin.js switchUnifiedAdminTab('tide') → renderTideYearTab(body) · showUnifiedAdminModal → refreshTideYearBadge()
 * [로드 순서] admin_station_briefing.js 다음 · admin_collect.js 이전 (전역 함수 두 개만 내놓는다)
 * ============================================================================
 */
(function () {
    'use strict';
    var API = function (p) { return (window.CONFIG && CONFIG.API_BASE ? CONFIG.API_BASE : '') + '/api/admin/tide-year' + p; };
    var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var C = { bg: '#0b1220', card: '#131c2e', line: '#1f2a40', text: '#e2e8f0', mute: '#94a3b8', cyan: '#22d3ee', green: '#34d399', amber: '#fbbf24', red: '#f87171' };
    var ui = { poll: null, sub: 'summary', year: null, msg: '' };
    var STATE = { done: ['끝', C.green], running: ['받는 중', C.cyan], waiting: ['대기', '#64748b'], paused: ['쉼(진전 없음)', C.red], incomplete: ['끝(일부 모자람)', C.amber] };
    var SUBS = [['summary', '요약'], ['time', '시각 차이'], ['height', '높이 차이'], ['count', '물때 개수'], ['nodata', '자료 없음·좌표'], ['log', '조치 기록']];

    /** 서버 호출. 예: call('/status') → {status:200, body:{…}} @param {string} p @param {object} [opt] @returns {Promise<{status:number, body:object}>} [연계] → window.fetch(admin.js 래퍼가 관리자 토큰을 붙인다) */
    async function call(p, opt) {
        var r = await fetch(API(p), Object.assign({ cache: 'no-store', headers: { 'Content-Type': 'application/json' } }, opt || {}));
        var b = {}; try { b = await r.json(); } catch (e) { console.warn('[관리자 조석] 응답이 JSON 이 아님:', p, r.status); b = { error: 'JSON 아님' }; }
        return { status: r.status, body: b };
    }
    var bar = function (pct, color, h) { return '<div style="height:' + (h || 6) + 'px;border-radius:999px;background:#1e293b;overflow:hidden"><div style="height:100%;width:' + Math.max(0, Math.min(100, pct)) + '%;background:' + color + ';border-radius:999px"></div></div>'; };
    var kst = function (iso) { if (!iso) return '—'; var d = new Date(new Date(iso).getTime() + 9 * 3600000); return d.toISOString().slice(5, 16).replace('T', ' ') + ' KST'; };
    var badge = function (t, color) { return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:' + color + '22;color:' + color + '">' + esc(t) + '</span>'; };

    /**
     * 「조석」 탭 전체를 그린다(처음 한 번 + 폴링마다 다시).
     * 예: renderTideYearTab(document.getElementById('unified-admin-body'))
     * @param {HTMLElement} host @returns {Promise<void>} [연계] ← admin.js switchUnifiedAdminTab('tide') / → draw
     */
    async function renderTideYearTab(host) {
        if (ui.poll) { clearTimeout(ui.poll); ui.poll = null; }
        host.innerHTML = '<div data-tide-year style="color:' + C.text + ';display:flex;flex-direction:column;gap:12px"></div>';
        var box = host.querySelector('[data-tide-year]');
        await draw(box);
    }

    async function draw(box) {
        if (ui.poll) { clearTimeout(ui.poll); ui.poll = null; }   // 버튼을 눌러 다시 그릴 때 폴링이 겹겹이 쌓이지 않게(독립 검토 M5)
        var r;
        try { r = await call('/status'); } catch (e) { console.warn('[관리자 조석] 상태 받기 실패(화면에 「못 본 것」으로 보인다):', e && e.message); r = { status: 0, body: { error: e && e.message } }; }
        if (!box.isConnected) return;
        if (r.status !== 200) {
            box.innerHTML = '<div style="padding:14px;border-radius:12px;background:#3b0d0d;color:#fecaca">상태를 받지 못했습니다(' + esc(r.status || '연결 실패') + ' ' + esc(r.body && r.body.error) + '). 진행이 멈춘 것이 아니라 <b>못 본 것</b>입니다 — 잠시 뒤 다시 엽니다.</div>';
            ui.poll = setTimeout(function () { if (box.isConnected) draw(box); }, 15000);
            return;
        }
        var s = r.body;
        var thisYear = new Date(Date.now() + 9 * 3600000).getUTCFullYear();
        // 고를 수 있는 해 — 올해부터 적어도 2035년까지(사용자 2026-12-05 「2028까지밖에 없는데 적어도 2035까지는」 · 「지나간 년도는 사라지도록」).
        //   지나간 해는 목록에 없다(올해부터 시작하므로). 서버가 받지 않는 2026년 이전도 뺀다(tide_year_job.js start: 2027~2100).
        var years = [], yEnd = Math.max(2035, thisYear + 2);
        for (var yy = Math.max(thisYear, 2027); yy <= yEnd; yy++) years.push(yy);
        if (!ui.year) ui.year = s.year || thisYear + 1;
        var running = Object.keys(s.children || {}).length > 0;
        var pill = !s.year ? ['시작 전', '#64748b'] : running ? ['수집 중', C.cyan] : s.active ? ['진행 중(대기)', C.amber] : ['멈춤', '#64748b'];
        var rounds = (s.review && s.review.rounds) || {};
        if (rounds[1] && rounds[1].outcome === 'ok' && !(rounds[1].flaggedIds || []).length) pill = ['완료', C.green];
        if (rounds[2] && rounds[2].outcome === 'ok') pill = ['완료', C.green];
        var stages = (s.stages || []).map(function (st) {
            var m = STATE[st.state] || [st.state, C.mute];
            var color = st.state === 'done' ? C.green : st.state === 'running' ? C.cyan : st.state === 'paused' ? C.red : st.state === 'incomplete' ? C.amber : '#334155';
            return '<div style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;gap:8px;font-size:13px"><span>' + esc(st.name) + ' ' + badge(m[0], m[1]) + '</span><span style="color:' + C.mute + ';white-space:nowrap">' + esc(st.label || '') + '</span></div>' + bar(st.pct, color) +
                (st.out && st.out.length ? '<div style="font-size:11px;color:' + C.mute + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(st.out[st.out.length - 1]) + '</div>' : '') + '</div>';
        }).join('');
        var STAGE_NAME = {}; (s.stages || []).forEach(function (st) { STAGE_NAME[st.id] = st.name; });
        var STOP = { done: '다 받음', quota: '한도 소진', until: '06:50 멈춤', breaker: '연속 실패(장애)', killed: '중단됨', noresult: '결과 줄 없음', notyet: '아직 안 나옴(내일 다시)', other: '그 밖' };
        var runs = (s.lastRuns || []).slice(0, 3).map(function (x) { return '<div>' + esc(kst(x.end)) + ' · ' + esc(STAGE_NAME[x.stage] || x.stage) + ' — ' + esc(STOP[x.stop] || x.stop) + (x.calls != null ? ' · 호출 ' + x.calls : '') + ' · 진행 +' + esc(x.gained) + '</div>'; }).join('') || '<div>아직 없음</div>';
        var alerts = (s.badge || []).map(function (t) { return '<div style="padding:8px 12px;border-radius:10px;background:#3b0d0d;color:#fecaca;font-size:12px"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ' + esc(t) + '</div>'; }).join('');
        var cfg = s.review && s.review.configured;
        box.innerHTML =
            alerts +
            '<div style="background:' + C.card + ';border:1px solid ' + C.line + ';border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:14px">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div style="display:flex;align-items:center;gap:8px"><b style="font-size:15px">조석 미리 받기</b>' +
            '<select data-ty-year aria-label="수집할 해" style="height:32px;border-radius:8px;border:1px solid #2a3650;background:' + C.bg + ';color:' + C.text + '">' + years.map(function (y) { return '<option value="' + y + '"' + (y === ui.year ? ' selected' : '') + '>' + y + '년</option>'; }).join('') + '</select></div>' + badge(pill[0], pill[1]) + '</div>' +
            '<div><div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:13px;color:#cbd5e1">전체 진행' + (s.year ? ' — ' + s.year + '년' : '') + '</span><b style="font-size:22px;color:' + C.cyan + '">' + (s.overall || 0) + '%</b></div>' + bar(s.overall || 0, C.cyan, 12) + '</div>' +
            '<div style="display:flex;flex-direction:column;gap:10px">' + stages + '</div>' +
            '<div style="padding:10px 12px;border-radius:10px;background:#0f1a2c;font-size:12px;color:' + C.mute + ';line-height:18px">' +
            (s.wait ? '<div style="color:#fde68a"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> ' + esc(s.wait) + '</div>' : '') +
            '<div>진행 셈 ' + esc(kst(s.progressAt)) + ' · 서버 틱 ' + esc(kst(s.lastTickAt)) + ' · 진행은 서버가 파일로 기억해 앱을 껐다 켜도 이어서 보입니다.</div>' +
            '<div style="margin-top:4px">마지막 실행:</div>' + runs + '</div></div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">' +
            btn('start', s.active ? '이어서 수집' : (s.year ? '이어서 수집' : '수집 시작'), C.cyan, true) + btn('stop', '멈추기', C.red) +
            (cfg ? btn('review', '검토 세션 열기', C.cyan) : btn('copy', '검토 지시문 복사', C.amber)) + '</div>' +
            btn('current', '조류예보만 받기(정조·최강)', C.cyan) +
            '<div style="display:flex;flex-wrap:wrap;gap:6px;font-size:11px;color:' + C.mute + '"><span>TideBED 02:40~06:50만</span><span>· 오늘 TideBED ' + ((s.budgetToday || {}).bed || 0) + '번 · 조석예보 ' + ((s.budgetToday || {}).fcst || 0) + '번 · 키 ' + ((s.budgetToday || {}).keys || 0) + '개</span>' + (cfg ? '' : '<span style="color:' + C.amber + '">· 세션 연결 미설정(TIDE_YEAR_ROUTINE_*)</span>') + '</div>' +
            '<div data-ty-msg style="font-size:12px;color:#fde68a;white-space:pre-wrap">' + esc(ui.msg) + '</div>' +
            '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">' + SUBS.map(function (x) { var on = ui.sub === x[0]; return '<button data-ty-sub="' + x[0] + '" style="height:44px;border-radius:12px;border:1px solid ' + (on ? C.cyan : C.line) + ';background:' + (on ? 'rgba(34,211,238,.14)' : C.card) + ';color:' + (on ? '#e0f7fb' : '#cbd5e1') + ';font-size:13px">' + x[1] + '</button>'; }).join('') + '</div>' +
            '<div data-ty-subbody style="font-size:13px;line-height:20px">' + safeSub(s) + '</div>';
        box.querySelector('[data-ty-year]').onchange = function (e) { ui.year = +e.target.value; };
        box.querySelectorAll('[data-ty-sub]').forEach(function (b) { b.onclick = function () { ui.sub = b.getAttribute('data-ty-sub'); box.querySelector('[data-ty-subbody]').innerHTML = safeSub(s); box.querySelectorAll('[data-ty-sub]').forEach(function (x) { var on = x === b; x.style.borderColor = on ? C.cyan : C.line; x.style.background = on ? 'rgba(34,211,238,.14)' : C.card; x.style.color = on ? '#e0f7fb' : '#cbd5e1'; }); }; });
        box.querySelectorAll('[data-ty-act]').forEach(function (b) { b.onclick = function () { act(box, b.getAttribute('data-ty-act'), s); }; });
        // 수집 중엔 3초, 아니면 30초 — 탭을 떠나면(상자가 문서에서 떨어지면) 멈춘다. 화면이 가려져 있으면 그 차례는 건너뛴다.
        ui.poll = setTimeout(function tick() { if (!box.isConnected) return; if (document.hidden) { ui.poll = setTimeout(tick, 5000); return; } draw(box); }, running ? 3000 : 30000);
    }
    var btn = function (act, label, color, fill) { return '<button data-ty-act="' + act + '" style="height:48px;border-radius:12px;border:1px solid ' + color + ';background:' + (fill ? color : 'transparent') + ';color:' + (fill ? '#062a33' : color) + ';font-weight:700;font-size:14px">' + esc(label) + '</button>'; };

    async function act(box, a, s) {
        var msg = box.querySelector('[data-ty-msg]');
        var say = function (t) { ui.msg = t; if (msg) msg.textContent = t; };   // ui 에 남겨 다시 그려도 보이게(독립 검토 M5)
        try {
            if (a === 'start') { var r = await call('/start', { method: 'POST', body: JSON.stringify({ year: ui.year, only: !!(s.only && s.year === ui.year && s.active) }) }); say(r.status === 200 ? ui.year + '년 수집을 시작했습니다(이어서).' : '시작 못 함: ' + (r.body.error || r.status)); }
            else if (a === 'current') { if (!confirm(ui.year + '년 조류예보만 받을까요? 조석은 받지 않습니다. 하루 9,000번씩 8일쯤 걸립니다.')) return; var rc = await call('/start', { method: 'POST', body: JSON.stringify({ year: ui.year, only: true }) }); say(rc.status === 200 ? ui.year + '년 조류예보를 받기 시작했습니다.' : '시작 못 함: ' + (rc.body.error || rc.status)); }
            else if (a === 'stop') { if (!confirm('수집을 멈출까요? 받은 파일은 그대로 남고, 다시 시작하면 이어받습니다.')) return; var r2 = await call('/stop', { method: 'POST' }); say(r2.status === 200 ? '멈췄습니다.' : '멈추지 못함: ' + r2.status); }
            else if (a === 'review') { var round = s.review && s.review.rounds && s.review.rounds[1] && s.review.rounds[1].outcome === 'ok' ? 2 : 1; var r3 = await call('/review', { method: 'POST', body: JSON.stringify({ round: round }) }); say(r3.status === 200 && r3.body.fired ? round + '차 검토 세션을 깨웠습니다.' : (r3.body.error || ('깨우지 못함: ' + (r3.body.why || r3.status)))); }
            else if (a === 'copy') {
                var text = '[조석 검토] ' + (s.year || ui.year) + '년 — local_server/scripts/TIDE_YEARLY_RUNBOOK.md 와 local_server/services/tide_year_job.design.md §6·§10 대로 검토해 주세요. 서버 원자료: GET /api/tide-year/files · /api/tide-year/file?path= (X-Automation-Token). 끝나면 POST /api/tide-year/review-result.';
                try { await navigator.clipboard.writeText(text); say('지시문을 복사했습니다 — Claude 세션에 붙여 넣으세요.'); } catch (e) { console.warn('[관리자 조석] 클립보드 복사 실패 — 지시문을 화면에 보인다:', e && e.message); say(text); }
            }
        } catch (e) { console.warn('[관리자 조석] 버튼 동작 실패:', a, e && e.message); say('실패: ' + (e && e.message)); }
        if (box.isConnected) draw(box);
    }

    /** 하위 탭 본문을 그리다 꼴이 틀린 보고에 걸려도 탭 전체가 멈추지 않게(독립 검토 M6). @returns {string} [연계] ← draw */
    function safeSub(s) { try { return subBody(s); } catch (e) { return '<div style="color:#fca5a5">검토 보고의 꼴이 맞지 않아 이 하위 탭을 그리지 못했습니다(' + esc(e && e.message) + ').</div>'; } }
    /** 하위 탭 본문 — 세션 보고 summary(설계 §10)로 그린다. 보고 전이면 안내. 실측 교체 뒤면 「전/후」. @returns {string} [연계] ← draw */
    function subBody(s) {
        var rounds = (s.review && s.review.rounds) || {}, r1 = rounds[1] || {}, r2 = rounds[2] || {};
        var sum = r2.summary || r1.summary, before = r2.summary && r1.summary ? r1.summary : null;
        var row = function (cells, cols) { return '<div style="display:grid;grid-template-columns:' + cols + ';gap:6px;padding:8px 0;border-bottom:1px solid ' + C.line + '">' + cells.join('') + '</div>'; };
        var act = function (a) { return a === 'done' ? badge('실측 교체', C.green) : a === 'plan' ? badge('실측 예정', C.amber) : a === 'need' ? badge('검토 필요', '#fb923c') : badge('그대로', C.mute); };
        if (ui.sub === 'log') {
            var lines = (s.log || []).map(function (l) { var k = { done: C.green, plan: C.amber, need: '#fb923c', fail: C.red }[l.kind] || C.mute; return row(['<span style="color:' + C.mute + ';font-size:12px">' + esc(kst(l.at)) + '</span>', '<span>' + esc(l.text) + '<br>' + badge(l.who, k) + '</span>'], '92px 1fr'); }).join('');
            var nd = sum && sum.needsDecision && sum.needsDecision.length ? '<div style="padding:10px;border-radius:10px;background:#3b2a0d;color:#fde68a;margin-bottom:8px"><b>사용자 결정 필요</b><br>' + sum.needsDecision.map(esc).join('<br>') + '</div>' : '';
            return nd + (lines || '<div style="color:' + C.mute + '">기록 없음</div>');
        }
        if (!sum) return '<div style="padding:12px;border-radius:10px;background:#0f1a2c;color:' + C.mute + '">검토 전입니다 — 모든 자료를 받은 뒤 검토 세션이 차이·조치를 채웁니다.' + (s.review && s.review.readyLeft && s.review.readyLeft.length ? ' (남은 수집: ' + esc(s.review.readyLeft.join(', ')) + ')' : '') + '</div>';
        if (ui.sub === 'summary') {
            return (sum.methods || []).map(function (m) { return row(['<span>' + esc(m.name) + '<br><span style="font-size:11px;color:' + C.mute + '">' + esc(m.desc || '') + '</span></span>', '<b style="text-align:right">' + esc(m.n) + '</b>'], '1fr 70px'); }).join('') +
                '<div style="height:10px"></div>' + row(['<span style="color:' + C.mute + '">가장 크게 틀린 정도</span>', '<span style="text-align:right;color:' + C.mute + '">시각</span>', '<span style="text-align:right;color:' + C.mute + '">높이</span>'], '1fr 64px 64px') +
                (sum.accuracy || []).map(function (a) { return row([esc(a.band), '<span style="text-align:right">' + esc(a.time) + '</span>', '<span style="text-align:right">' + esc(a.height) + '</span>'], '1fr 64px 64px'); }).join('') +
                (sum.cleaning ? '<div style="margin-top:8px;font-size:12px;color:' + C.mute + '">섞여 온 줄 ' + esc(sum.cleaning.removed) + '건 뺌(' + esc((sum.cleaning.dates || []).join(',')) + ') · ' + esc(sum.cleaning.checked || '손 확인 기록 없음') + '</div>' : '') +
                (sum.thisYear ? '<div style="font-size:12px;color:' + C.mute + '">올해 남은 날: 바뀐 줄 ' + esc(sum.thisYear.changed) + ' · 새 줄 ' + esc(sum.thisYear.inserted) + ' · 구간 밖 바뀐 줄 ' + esc(sum.thisYear.outsideChanged) + '</div>' : '') +
                (sum.edge ? '<div style="font-size:12px;color:' + C.mute + '">다음 해 01-01: ' + esc(sum.edge.nextJan1) + ' / ' + esc(sum.edge.of) + '곳</div>' : '');
        }
        if (ui.sub === 'time') {
            var bmap = {}; ((before && before.timeRows) || []).forEach(function (x) { bmap[x.id] = x; });
            return '<div style="color:#cbd5e1">12일 대조에서 시각이 <b>2분 넘게</b> 틀린 곳' + (before ? ' — 실측 교체 전/후' : '') + '</div>' + row(['<span style="color:' + C.mute + '">지점 · 기준항</span>', '<span style="color:' + C.mute + ';text-align:right">최대</span>', '<span style="color:' + C.mute + ';text-align:right">2분 넘음</span>', '<span style="color:' + C.mute + ';text-align:right">조치</span>'], '1fr 54px 64px 86px') +
                (sum.timeRows || []).map(function (x) { var b = bmap[x.id]; return row(['<span>' + esc(x.name) + '<br><span style="font-size:11px;color:' + C.mute + '">' + esc(x.ref) + '</span></span>', '<b style="text-align:right;color:' + (x.maxMin >= 10 ? '#fca5a5' : '#fcd34d') + '">' + (b ? esc(b.maxMin) + '→' : '') + esc(x.maxMin) + '분</b>', '<span style="text-align:right">' + esc(x.over2 != null ? x.over2 + '/' + x.n : '—') + '</span>', '<span style="text-align:right">' + act(x.action) + '</span>'], '1fr 54px 64px 86px'); }).join('') +
                ((sum.noCompare || []).length ? '<div style="margin-top:8px;color:#fca5a5">대조 0건(검증 못 함): ' + sum.noCompare.map(function (x) { return esc(x.name + '(' + x.ref + ')'); }).join(' · ') + '</div>' : '');
        }
        if (ui.sub === 'height') return (sum.heightRegions || []).map(function (h) { return '<div style="padding:8px 0;border-bottom:1px solid ' + C.line + '"><b>' + esc(h.region) + '</b> <span style="color:' + C.mute + '">' + esc(h.n) + '곳</span><div style="font-size:12px;color:#cbd5e1">' + (h.names || []).map(function (n) { return typeof n === 'string' ? esc(n) : esc(n.name) + '(' + esc(n.avgCm) + ')'; }).join(' · ') + '</div></div>'; }).join('') || '<div style="color:' + C.mute + '">2cm 넘는 곳 없음</div>';
        if (ui.sub === 'count') return (sum.countRows || []).map(function (x) { return row(['<span>' + esc(x.name) + '<br><span style="font-size:11px;color:' + C.mute + '">' + esc(x.ref) + '</span></span>', '<b style="text-align:right">' + esc(x.n) + '</b>', '<span style="text-align:right">' + act(x.action) + '</span>'], '1fr 56px 96px'); }).join('') || '<div style="color:' + C.mute + '">개수 다른 곳 없음</div>';
        if (ui.sub === 'nodata') return '<div><b>자료 없음 ' + ((sum.nodata || []).length) + '곳</b> ' + badge('앱 목록에서 뺌', C.green) + '<div style="font-size:12px;color:#cbd5e1">' + (sum.nodata || []).map(function (x) { return esc(x.name); }).join(' · ') + '</div></div>' +
            '<div style="margin-top:10px"><b>좌표를 옮겨 받은 곳</b>' + (sum.moved || []).map(function (m) { return row(['<span>' + esc(m.km) + 'km</span>', '<span style="text-align:right">' + esc(m.n) + '</span>'], '1fr 60px'); }).join('') + '</div>';
        return '';
    }

    /**
     * 관리자 센터를 열 때 「조석」 탭 N 뱃지 — 사람이 볼 일(세션 연결 미설정·깨우기 실패·검토 실패·사용자 결정 필요·진전 없음)이 있으면.
     * 실패하면 콘솔에만 남긴다(저장소 뱃지와 같은 관례). @returns {Promise<void>} [연계] ← admin.js showUnifiedAdminModal
     */
    async function refreshTideYearBadge() {
        try {
            var r = await call('/status?only=badge');
            var btnEl = document.querySelector('.admin-main-tab[data-tab="tide"]'); if (!btnEl) return;
            var cur = btnEl.querySelector('[data-tide-badge]'), on = r.status === 200 && (r.body.badge || []).length > 0;
            if (on && !cur) { var b = document.createElement('span'); b.className = 'new-badge'; b.textContent = 'N'; b.setAttribute('data-tide-badge', ''); b.setAttribute('aria-label', '조석 — 볼 일 있음'); b.style.cssText = 'position:absolute;top:4px;right:6px;'; btnEl.style.position = 'relative'; btnEl.appendChild(b); }
            else if (!on && cur) cur.remove();
        } catch (e) { console.warn('[관리자] 조석 뱃지 확인 실패:', e && e.message); }
    }

    window.renderTideYearTab = renderTideYearTab;
    window.refreshTideYearBadge = refreshTideYearBadge;
})();
