/**
 * ============================================================================
 * 파일명: client/js/error-report/screen_error_report.js
 * 역할  : 화면에서 자바스크립트 오류가 나면 서버에 한 줄로 알린다(세기만 — 화면은 아무것도 바뀌지 않는다).
 *         관리자 앱 분석 화면의 「화면 오류 12건 · 휴대폰 5대 · 대부분 1.3.0」이 이 알림으로 만들어진다. 새 버전 뒤 화면이 깨져도 알 수 있게.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/shared/utils/utils.js(window.seagnalDeviceId · window.seagnalClientKind — 오류가 났을 때 window 에서 찾는다.
 *                    이 파일보다 뒤에 읽혀도 되고, 아직 없으면 기기 번호·폰 종류 없이 보낸다)
 *  - 서버 API      : POST /api/screen-error (local_server/routes/screen_error.js → services/client_error_log.js)
 *  - 마크업        : index2.html 의 아래 탭 .tab-btn.active · 작은 탭 .sub-tab-btn.active (줄 번호 없는 오류에 보던 탭 이름을 붙일 때 읽기만)
 *  - 나를 쓰는 곳  : 없음(읽히자마자 window 의 error · unhandledrejection 을 듣는다)
 *  - 시험          : local_server/scripts/test_client_error_log.js
 * [로드 순서] index2.html 의 기능 스크립트 맨 앞(js/shared/ui/ios_ui.js 앞) — 앞에 읽혀야 뒤 파일들의 오류도 듣는다. 다른 파일에 기대지 않는다.
 * ============================================================================
 * [사용자 「만들어 권고대로」 2026-12-16 · 관리자 앱 4-5] 지시: 「아주 작게, 같은 오류는 묶어서, 크기·횟수 제한 — 앱의 다른 기능은 건드리지 않는다」
 *   · 한 화면(한 번 연 동안)에서 5건까지만, 같은 오류(글·파일·줄이 같음)는 한 번만 보낸다.
 *   · 오류 글 120자 · 파일 이름(주소 없이)만 보낸다. 무엇이 터져도 조용히 그만둔다 — 오류를 알리다 또 오류가 나 화면을 막으면 안 된다.
 */
(function (root) {
    'use strict';
    var MAX = 5, sent = 0, seen = {};

    /**
     * 오류 한 건을 서버에 알린다(기다리지 않는다).
     * 예: report('TypeError: x is undefined', 'https://seagnal-server.fly.dev/js/app.js?v=3', 12) → POST /api/screen-error { m, f:'app.js', l:12, d, k }
     * @param {string} msg 오류 글 @param {string} src 오류가 난 파일 주소 @param {number} line 줄 번호
     * [연계] ← 아래 error · unhandledrejection 듣기 / → 서버 POST /api/screen-error
     */
    function report(msg, src, line) {
        try {
            if (sent >= MAX || !root.fetch) return;
            var m = String(msg || '').replace(/\s+/g, ' ').slice(0, 120);
            if (!m) return;
            var f = String(src || '').split('?')[0].split('#')[0].split('/').pop().slice(0, 60);
            var sig = m + '|' + f + '|' + (line || 0);
            if (seen[sig]) return;
            seen[sig] = 1; sent++;
            var d = '', k = '';
            try { if (typeof root.seagnalDeviceId === 'function') d = root.seagnalDeviceId(); } catch (e) { d = ''; }
            try { if (typeof root.seagnalClientKind === 'function') k = root.seagnalClientKind(); } catch (e) { k = ''; }
            root.fetch('/api/screen-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
                body: JSON.stringify({ m: m, f: f, l: Number(line) || 0, d: d === 'anonymous' ? '' : d, k: k }) })
                .catch(function () { /* 알리기 실패는 그냥 둔다 — 세기용이라 다시 보내지 않는다 */ });
        } catch (e) { /* 오류를 알리다 난 오류는 삼킨다 — 화면을 막지 않게 */ }
    }

    /**
     * 이 화면을 어디서 열었는지 짧게 — 줄 번호 없는 오류(「Script error.」·「ResizeObserver loop …」)에 붙여 원인을 좁히려고.
     *   「Script error.」 는 브라우저가 내용을 가린 오류다. 우리 스크립트는 전부 같은 주소에서 받으므로(index2.html 에 다른 주소 스크립트 없음)
     *   우리 코드의 오류라면 내용이 보여야 한다 → 앱 안 브라우저(카카오톡 등)·번역 기능 같은 「남이 넣은 코드」가 의심된다. 어디서 났는지 모아 본다.
     * 예: 카카오톡에서 링크를 연 안드로이드 폰 → '안드로이드 카카오톡 안' · 안드로이드 앱 → '안드로이드 앱' · 크롬 번역을 켠 PC → 'PC 브라우저·번역'
     * @returns {string} [연계] ← 아래 error 듣기 / window.seagnalClientKind(js/shared/utils/utils.js — 오류가 날 때 찾는다)
     */
    function opened() {
        try {
            var k = typeof root.seagnalClientKind === 'function' ? root.seagnalClientKind() : '';
            var ua = (root.navigator && root.navigator.userAgent) || '';
            var html = root.document && root.document.documentElement;
            var tr = html && /\btranslated-(ltr|rtl)\b/.test(html.className || '') ? '·번역' : '';   // 크롬 번역이 켜지면 <html> 에 이 이름을 단다
            if (k === 'android') return '안드로이드 앱' + tr;
            if (k === 'ios') return '아이폰 홈 화면' + iosVer(ua) + tr;
            var inapp = /KAKAOTALK/i.test(ua) ? '카카오톡' : /NAVER\(inapp/i.test(ua) ? '네이버 앱' : /DaumApps/i.test(ua) ? '다음 앱' : /BAND\//.test(ua) ? '밴드'
                : /Instagram/.test(ua) ? '인스타그램' : /FBAN|FBAV/.test(ua) ? '페이스북' : /\bLine\//.test(ua) ? '라인'
                : /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Whale/.test(ua) ? '웨일' : '';
            var os = /iPhone|iPad|iPod/i.test(ua) ? '아이폰' : /Android/i.test(ua) ? '안드로이드' : 'PC';
            if (os === '아이폰') {
                // 아이폰 일반 브라우저의 「Script error.」 원인을 가리려고(2026-12-20 사용자 「네 추천대로하자」) 브라우저 종류와 iOS 큰 번호를 붙인다.
                //   예: 'Script error. [아이폰 사파리 iOS 17 · 특보정보>특보 및 전망]'. 아이폰 브라우저는 모두 사파리 엔진이지만 크롬·구글 앱 등은 저마다 코드를 더 넣는다.
                var br = /CriOS/.test(ua) ? '크롬' : /FxiOS/.test(ua) ? '파이어폭스' : /EdgiOS/.test(ua) ? '엣지' : /\bGSA\//.test(ua) ? '구글 앱'
                    : /OPT\//.test(ua) ? '오페라' : /Version\/\d+.*Safari\//.test(ua) ? '사파리' : '기타 브라우저';
                return os + ' ' + (inapp ? inapp + ' 안' : br) + iosVer(ua) + tr;
            }
            return os + ' ' + (inapp ? inapp + ' 안' : '브라우저') + tr;
        } catch (e) { return '모름'; }
    }

    /**
     * 아이폰 iOS 큰 번호 — 앞에 빈칸을 붙여 돌려준다. 못 읽으면 ''.
     *   사파리는 iOS 26 부터 「iPhone OS 18_6」 으로 고정해 보내므로 사파리의 「Version/26.0」(= iOS 번호)을 먼저 본다.
     *   그 밖(크롬 등 — 실제 OS 번호를 보낸다)은 「OS 17_4」 를 본다. 홈 화면 앱은 Version/ 이 없어 iOS 26 이상도 'iOS 18' 로 보일 수 있다.
     * 예: '… iPhone OS 18_6 … Version/26.0 … Safari/604.1' → ' iOS 26' · '… iPhone OS 17_4 … CriOS/131 …' → ' iOS 17' · 안 맞음 → ''
     * @param {string} ua @returns {string} [연계] ← opened
     */
    function iosVer(ua) {
        var m = /Version\/(\d+)[\d.]* (?:Mobile\/\S+ )?Safari\//.exec(ua) || /OS (\d+)_\d/.exec(ua);
        return m ? ' iOS ' + m[1] : '';
    }

    /**
     * 오류가 났을 때 보고 있던 탭 이름 — 아래 탭과 그 위 작은 탭(있으면). 「ResizeObserver loop …」 처럼 어느 화면인지 알 길이 없는 오류의 출처를 좁히려고(2026-12-19).
     * 예: 특보정보 탭의 「특보 및 전망」 → '특보정보>특보 및 전망' · 탭을 못 찾으면 ''
     * @returns {string} [연계] ← 아래 error 듣기 / index2.html 의 .tab-btn.active · .sub-tab-btn.active(보이는 것만)
     */
    function screen() {
        try {
            var d = root.document, name = function (el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 12) : ''; };
            var tab = name(d.querySelector('.tab-btn.active'));
            var sub = Array.prototype.filter.call(d.querySelectorAll('.sub-tab-btn.active'), function (el) { return el.offsetWidth > 0; })[0];
            return tab + (sub ? '>' + name(sub) : '');
        } catch (e) { return ''; }
    }

    try {
        root.addEventListener('error', function (ev) {
            // 그림·스크립트 파일을 못 받은 오류(대상이 window 가 아님)는 세지 않는다 — 화면 코드의 오류만
            if (!ev || (ev.target && ev.target !== root)) return;
            // 줄 번호가 없는 오류(어느 코드인지 모름)는 어디서 열었는지·보던 탭을 붙인다(2026-12-18 사용자 「오류를 해결하기 위한 방안을 찾아야」) — 열린 곳별로 따로 센다.
            //   줄 번호로 가르는 까닭: 크롬은 「ResizeObserver loop …」 에 파일 이름 대신 화면 주소(https://…/)를 준다 → 파일 이름으로 가르면 이 오류를 놓친다(12-18 판의 실수, 12-19 실측).
            var where = ev.lineno || !ev.message ? '' : opened(), tab = where ? screen() : '';
            report(where ? ev.message + ' [' + where + (tab ? ' · ' + tab : '') + ']' : ev.message, ev.filename, ev.lineno);
        });
        root.addEventListener('unhandledrejection', function (ev) {
            var r = ev && ev.reason;
            var where = r && typeof r.stack === 'string' ? (/\((?:https?:)?[^)]*\/([^/):?]+)(?:\?[^):]*)?:(\d+):\d+\)/.exec(r.stack) || []) : [];
            report('처리 안 된 실패: ' + ((r && r.message) || String(r)), where[1] || '', where[2] || 0);
        });
    } catch (e) { /* 듣기를 못 붙이면 그만 — 앱은 그대로 */ }
})(window);
