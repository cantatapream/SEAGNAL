/**
 * ============================================================================
 * 파일명: client/js/admin/admin_bulletin_watch.js
 * 역할  : 관리자 → 특보 관리 → 「통보문 관찰」 탭. 방재기상플랫폼 통보문 관련 기능을 한곳에 모은다.
 *         ① 통보문 관찰기 기록 내려받기(매분 관찰 — 빈 통보문이 채워지는 모습 등)
 *         ② 통보문 특보 기록 내려받기(통보문 상태가 바뀐 때 · 실제로 나간 푸시 — services/bulletin_journal. 종전 「MMIS ↔ 통보문 특보 비교」, 2027-01-02 MMIS 비교를 멈춤)
 *         ②-1 참고사항 AI 실시간 해석 기록 내려받기(services/bulletin_ai_live — 2026-11-16)
 *         ⓪ 통보문 특보 상태 — 마지막으로 제대로 계산한 때 · 늦어짐 · 최근에 보낸 푸시
 *           (종전 「특보 기준 스위치 — MMIS / 통보문」. 2027-01-02 통보문으로 고정하며 바꾸기 버튼 둘과 「MMIS와 상이 N개소」 줄을 없앴다 — 사용자 「Mmis되돌리기 없앨거야」)
 *         [삭제 2026-12-07] ③ 참고사항 AI 시험 칸 4개([시험 시작] [멈춤] [결과 내려받기]) — 사용자 「통보문 관찰 ai 시험 기능은 삭제」.
 *           화면만 뺐다. 서버 services/bulletin_ai_trial 은 실시간 해석(bulletin_ai_live)·관리자 결정(bulletin_admin_decide)이 함께 써서 그대로다.
 *         (사용자 확정 2026-11-15: 「카톡 중계 탭에 넣지말고 통보문 관찰이라는 탭을 하나 더 두고」 「보내는 시각은 ㄱ(누르면 바로)」)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : admin/admin.js (window.fetch 관리자 토큰 래퍼 — /api/admin/* 에 X-Admin-Token 자동 첨부 · 탭 등록 switchAlertTopTab)
 *  - 서버 API      : POST /api/admin/station-briefing/download(앱 안 내려받기 — 글을 잠깐 맡기고 시스템 브라우저로 받음) · GET /api/admin/bulletin-watch/report.md ·
 *                    GET /api/admin/bulletin-compare/report.md · GET /api/admin/bulletin-ai-live/report.md
 *                    GET /api/admin/warning-source(통보문 기준 실행기의 상태)
 *                    (routes/bulletin_watch.js)
 *  - 마크업        : 없음(admin.js 의 #alert-top-content 안에 그린다)
 *  - 맨 위 상자      : 「⚠ 관리자 확인 필요」 칸(#bw-decide-box)은 admin/admin_bulletin_decide.js 가 그린다(window.__bdMount)
 *  - 나를 쓰는 곳  : admin/admin.js renderUnifiedAlertContent → 「통보문 관찰」 탭 · 검사 test_bulletin_ai_trial(UI 부분 — 시험 칸이 없는지도 본다)
 * [로드 순서] index2.html 에서 admin/admin.js 뒤.
 * ============================================================================
 */
(function () {
    'use strict';

    function esc(v) {
        return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    }
    function btn(label, onclick, tone) {
        return '<button type="button" onclick="' + onclick + '" style="padding:5px 10px;margin:6px 6px 0 0;border-radius:8px;border:1px solid rgba(' + tone + ',0.5);'
            + 'background:rgba(' + tone + ',0.12);color:rgb(' + tone + ');font-size:0.78rem;cursor:pointer">' + esc(label) + '</button>';
    }
    function box(title, inner) {
        return '<div style="background:#161b22;border:1px solid #2a3340;border-radius:10px;padding:10px 12px;margin:10px 0">'
            + '<div style="font-weight:700;color:#cdd6e0;font-size:0.9rem;margin-bottom:4px">' + title + '</div>' + inner + '</div>';
    }
    var KST = function (iso) { if (!iso) return '—'; var d = new Date(new Date(iso).getTime() + 9 * 3600e3); return d.toISOString().slice(5, 16).replace('T', ' ') + ' KST'; };

    /** 앱 안(Capacitor 네이티브)인가. 예: 안드로이드 앱 → true · PC 브라우저 → false. [연계] ← download */
    function isNativeApp() { return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()); }

    /**
     * 관리자 토큰이 붙도록 fetch 로 받아 파일로 저장한다.
     * 앱 안(휴대폰 앱 — Capacitor 안드로이드 WebView)은 <a download>(blob 주소)를 처리하지 않아 누름이 아무 일도 안 한다
     *   (2026-11-16 사용자 「각 버튼이 먹히지 않는데??」 — AI 브리핑 [md로 저장]과 같은 원인, admin_station_briefing.js saveMarkdown 참고).
     *   그래서 앱 안이면 그 방식 그대로: 받은 글을 서버에 잠깐 맡기고(POST /api/admin/station-briefing/download — 5분·한 번 쓰는 열쇠) → 시스템 브라우저가 내려받는다.
     * 예: download('/api/admin/bulletin-watch/report.md?day=all', 'bulletin_watch_all.md') → (PC) 다운로드 시작 · (앱) 휴대폰 브라우저가 열리며 내려받기
     * [연계] ← 내려받기 버튼들 / → window.Capacitor.Plugins.Browser.open
     */
    async function download(url, name) {
        try {
            var r = await fetch(url, { cache: 'no-store' });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            if (isNativeApp()) {
                var Browser = window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
                if (!Browser || typeof Browser.open !== 'function') throw new Error('이 앱 화면에서는 파일로 저장할 수 없습니다 — PC 브라우저의 관리자 화면에서 받으세요');
                var put = await fetch('/api/admin/station-briefing/download?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'Content-Type': 'text/markdown; charset=utf-8' }, body: await r.text() });
                var j = await put.json().catch(function () { return {}; });
                if (!put.ok || !j.path) throw new Error(j.error || ('맡기기 HTTP ' + put.status));
                await Browser.open({ url: window.location.origin + j.path });
                return;
            }
            var a = document.createElement('a');
            a.href = URL.createObjectURL(await r.blob());
            a.download = name;
            document.body.appendChild(a);
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        } catch (e) {
            console.warn('[통보문 관찰] 내려받기 실패:', e && e.message);
            window.alert('내려받지 못했습니다 — ' + e.message);
        }
    }

    /**
     * 「통보문 관찰」 탭을 그린다.
     * @param {HTMLElement} container #alert-top-content
     * [연계] ← admin.js switchAlertTopTab('bulletin-watch')
     */
    function renderBulletinWatchAdminTab(container) {
        container.innerHTML = '<div style="padding:4px 2px">'
            + '<div id="bw-decide-box"></div>'   // 「⚠ 관리자 확인 필요」 상자 — admin_bulletin_decide.js 가 채운다
            + box('<i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i> 통보문 특보 상태',
                '<div style="font-size:0.8rem;color:#9aa7b4">앱의 특보현황 화면과 특보 푸시는 방재기상플랫폼 통보문으로 냅니다. '
                + '통보문을 10분 넘게 못 받으면 푸시와 화면 갱신을 멈추고, 앱에 「특보 확인이 늦어지고 있음」 안내 띠를 띄웁니다.</div>'
                + '<div id="bw-source-status" style="font-size:0.82rem;color:#cdd6e0;margin-top:6px">불러오는 중…</div>'
                + '<div id="bw-source-log" style="font-size:0.74rem;color:#9aa7b4;margin-top:6px;max-height:180px;overflow:auto"></div>')
            + box('<i class="fa-solid fa-satellite-dish" aria-hidden="true"></i> 통보문 관찰기록',
                '<div style="font-size:0.8rem;color:#9aa7b4">방재기상플랫폼 특보·예비특보 통보문을 1분마다 보며 처음 보인 모습과 바뀐 모습(빈 통보문이 채워짐·내용 바뀜·번호 바뀜)을 남긴 기록입니다. 관찰만 하고 앱 특보현황·푸시는 바꾸지 않습니다.</div>'
                + btn('기록 내려받기', "window.__bwDownload('/api/admin/bulletin-watch/report.md?day=all','bulletin_watch_all.md')", '52,211,153'))
            + box('<i class="fa-solid fa-chart-column" aria-hidden="true"></i> 통보문 특보 기록',
                '<div style="font-size:0.8rem;color:#9aa7b4">통보문으로 계산한 해역별 특보 상태가 바뀐 때와, 그때 실제로 나간 푸시(몇 분 몇 초에 무엇이 누구에게)를 매분 적은 기록입니다. 2027년 1월 2일 앞 날짜에는 MMIS 와 견주던 때의 줄도 함께 들어 있습니다.</div>'
                + btn('기록 내려받기', "window.__bwDownload('/api/admin/bulletin-compare/report.md?day=all','bulletin_compare_all.md')", '251,191,36'))
            + box('<i class="fa-solid fa-brain" aria-hidden="true"></i> 참고사항 AI 실시간 해석',
                '<div style="font-size:0.8rem;color:#9aa7b4">받은 통보문의 참고사항을 「AI 모델 설정 → ② 참고사항 해석」 순서 AI 가 한 번씩 읽습니다(같은 관서 최근 3일 흐름을 함께 줌). 검사를 통과한 것 중 예비특보 취소·해제 예고 변경만, 그 해역의 규칙 근거보다 새 통보문일 때 통보문 기준 특보현황에 덧씌웁니다. 검사에 떨어진 것은 「관리자 확인 필요」로 남습니다. 덧씌운 것은 다음 분 계산부터 앱 특보현황·푸시에 그대로 나갑니다.</div>'
                + btn('해석 기록 내려받기', "window.__bwDownload('/api/admin/bulletin-ai-live/report.md','bulletin_ai_live.md')", '244,114,182'))
            + '</div>';
        if (typeof window.__bdMount === 'function') window.__bdMount();
        refreshSource();
    }

    /**
     * 「통보문 특보 상태」 칸의 글 — 마지막 계산 · 늦어짐 · 최근 보낸 푸시.
     * 예: sourceText({ lastOkMs:…, delay:{delayed:false}, log:[…] }) → { head:'정상 · 마지막 계산 11-30 15:02 KST', log:'…' }
     *     sourceText({ lastOkMs:…, delay:{delayed:true, why:'통보문 목록을 10분 넘게 못 받음'} }) → head 에 빨간 「특보 확인 늦어짐」 줄
     * @param {object} j GET /api/admin/warning-source 응답  @returns {{head:string, log:string}} HTML
     * [연계] ← refreshSource(이 파일) · 검사 test_bulletin_live(UI 부분)
     */
    function sourceText(j) {
        var late = !!(j.delay && j.delay.delayed);
        //   「정상」은 서버가 늦지 않았다고 했고 계산한 기록이 있을 때만 — 둘 중 하나라도 없으면 모르는 것이다(없는 기록을 정상으로 그리지 않는다)
        var fine = !!(j.delay && j.delay.delayed === false && j.lastOkMs);
        var head = (fine ? '<b style="color:#34d399">정상</b> · ' : late ? '' : '<b style="color:#f0b35a">확인 안 됨</b> · ')
            + '마지막 계산 ' + esc(j.lastOkMs ? KST(new Date(j.lastOkMs).toISOString()) : '아직 없음')
            + (late ? '<br><b style="color:#f87171"><i class="fa-solid fa-clock" aria-hidden="true"></i> 특보 확인 늦어짐(앱에 안내 띠) — ' + esc(j.delay.why || '') + '</b>' : '')
            + (j.watchEnabled === false ? '<br><span style="color:#f0b35a">통보문 관찰기가 꺼져 있습니다(방재기상플랫폼 계정 없음) — 특보 화면과 푸시가 갱신되지 않습니다.</span>' : '');
        var log = (j.log || []).slice().reverse().map(function (e) {
            var t = esc(KST(new Date(e.atMs).toISOString()));
            if (e.baseline) return t + ' · 기준선만 세움(푸시 없음) — ' + esc(e.baseline);
            return t + ' · ' + (e.groups || []).map(function (g) { return esc(g.templateId + ' ' + g.typeName + (g.level || '') + ' — ' + (g.zones || []).join(', ')); }).join(' | ')
                + (e.sent === false ? ' <span style="color:#f87171">(보내기 실패 — 다시 시도)</span>' : '')
                + ((e.skipped || []).length ? ' <span style="color:#f0b35a">(보내지 않은 바뀜 ' + e.skipped.length + ')</span>' : '');
        }).join('<br>');
        return { head: head, log: log ? '<b>통보문 기준으로 보낸 최근 푸시</b><br>' + log : '' };
    }
    /** 「통보문 특보 상태」 칸을 다시 그린다. [연계] ← renderBulletinWatchAdminTab / → GET /api/admin/warning-source */
    function refreshSource() {
        //   오류 응답(관리자 로그인 만료 401 등)을 「정상」으로 그리지 않는다 — 상태를 모르는 것과 이상 없는 것이 같아 보이면 안 된다(전체 재검토 2026-11-30).
        fetch('/api/admin/warning-source').then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j.__http = r.status; j.__ok = r.ok; return j; }); }).then(function (j) {
            var a = document.getElementById('bw-source-status'), b = document.getElementById('bw-source-log');
            if (!a) return;
            if (!j.__ok || j.ok !== true) { a.innerHTML = '<b style="color:#f87171">상태를 불러오지 못했습니다(' + esc(j.__http === 401 || j.__http === 403 ? '관리자 로그인이 필요합니다 — HTTP ' + j.__http : (j.error || 'HTTP ' + j.__http)) + ').</b> 지금 특보 확인이 되고 있는지 알 수 없습니다.'; if (b) b.innerHTML = ''; return; }
            var t = sourceText(j); a.innerHTML = t.head; if (b) b.innerHTML = t.log;
        }).catch(function () { var a = document.getElementById('bw-source-status'); if (a) a.textContent = '상태를 불러오지 못했습니다.'; });
    }

    window.renderBulletinWatchAdminTab = renderBulletinWatchAdminTab;
    window.__bwSourceText = sourceText;   // 검사용
    window.__bwRefreshSource = refreshSource;   // 검사용
    window.__bwDownload = download;
})();
