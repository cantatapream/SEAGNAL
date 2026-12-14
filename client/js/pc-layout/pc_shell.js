/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_shell.js
 * 역할  : PC 화면 2차 — 공통 뼈대. 위쪽 탭 대신 왼쪽 아이콘 막대(64px)로 화면을 고른다.
 *         내 바다 · 특보 · 일기도 · 해양지도 · 안전 · 생활 · 통계 · 공지사항 · 뉴스 · 어황정보. 지금 보는 화면에 불이 들어오고, 위 막대에 화면 이름이 붙는다.
 *         (공지사항 · 뉴스 · 어황정보는 한 화면(pc_news.js)의 세 갈래 — 전에는 「소식」 단추 하나였다. 기록 69)
 *         PC 화면을 켜면 처음에 「내 바다」(pc_home.js)를 연다. 「안전」은 왼쪽 메뉴에 안전 정보만 남긴 화면이다(body.pcx-safe).
 * ----------------------------------------------------------------------------
 * [지키는 것 — pc_layout.js 와 같다]
 *  · PC 화면이 꺼져 있으면 아무것도 보이지 않는다(CSS 가 body.pc-mode.om-mode 일 때만 보인다).
 *  · 저장하지 않는다. 기존 버튼을 프로그램으로 누르지 않는다 — 화면 바꾸기는 앱의 함수를 부른다
 *    (window.switchMainTab · window.OceanMenu.closeView). 사용자가 막대를 누른 것이 곧 그 화면으로 가겠다는 뜻이다.
 * [연계] forecast/alerts/marine.js(switchMainTab) · ocean-map/menu/ocean_menu.js(OceanMenu.state·closeView · #om-sidebar 폴더) ·
 *        js/pc-layout/pc_warn.js(특보정보 화면 — 막대의 특보 건수를 여기에 알려 준다) · 모양은 pc_shell.css §2–4
 * [로드 순서] js/pc-layout/pc_layout.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    var SAFETY_VIEWS = ['navw', 'risk', 'accShip', 'accPerson', 'accStat', 'terr', 'mud', 'ban', 'vts'];
    var LIFE_VIEWS = ['fish', 'surf', 'scuba', 'swim', 'flat', 'part', 'swell'];
    var ITEMS = [
        { id: 'home', icon: 'fa-house', label: '내 바다', title: '내 바다' },
        { sep: true },
        { id: 'warn', icon: 'fa-triangle-exclamation', label: '특보현황', title: '특보현황' },      // 글자 「특보현황」(사용자 2026-12-09 특보 캔버스 댓글 "특보현황 이라고 수정" → 기록 74). 말풍선도 「특보현황」(사용자 2026-12-11 "특보현황으로 모두 맞춤" — 기록 83). 휴대폰 탭 이름은 그대로 「특보정보」
        { id: 'chart', icon: 'fa-map', label: '일기도', title: '해상일기도' },
        { sep: true },
        { id: 'map', icon: 'fa-water', label: '해양지도', title: '해양종합정보' },
        { id: 'safe', icon: 'fa-life-ring', label: '안전', title: '해양안전정보' },
        { id: 'life', icon: 'fa-person-swimming', label: '생활', title: '해양생활지수' },
        { id: 'stats', icon: 'fa-chart-column', label: '통계', title: '사고분석' },
        // CCTV 상황실(사용자 2026-12-10 CCTV 세션 "탭을 아예 따로둘거야. 통계 아래쪽에 cctv라는 버튼을 배치해줘" — 기록 77). need: 그 화면의 파일(pc_cctv.js → window.PcCctv)이 불린 뒤에만 단추가 보인다
        { id: 'cctv', icon: 'fa-video', label: 'CCTV', title: 'CCTV 상황실', need: 'PcCctv' },
        { sep: true },
        // 「소식」 하나를 탭 셋으로(사용자 2026-12-09 캔버스 댓글 "소식탭을 세분화해서 소식을 없애고, 공지사항, 오늘의 뉴스, 어황정보 이 3개로 구분하자." · 2026-12-10 "네, 나눠 줘" — 기록 69).
        //   셋 다 소식 화면(pc_news.js)을 띄우고 어느 갈래인지 넘긴다(NEWS_CAT). 「오늘의 뉴스」는 단추 폭에 한 줄로 안 들어가 글자만 「뉴스」(마우스를 올리면 긴 이름)
        { id: 'notice', icon: 'fa-bullhorn', label: '공지사항', title: '공지사항' },
        { id: 'news', icon: 'fa-newspaper', label: '뉴스', title: '오늘의 뉴스' },
        { id: 'fishcond', icon: 'fa-fish', label: '어황정보', title: '어황정보' }
    ];
    /** 막대 id → 소식 화면의 갈래(PcNews.show 에 넘기는 값). 예: 'fishcond' → 'fish' */
    var NEWS_CAT = { notice: 'notice', news: 'news', fishcond: 'fish' };
    function _newsRail() { var c = window.PcNews && typeof window.PcNews.cat === 'function' ? window.PcNews.cat() : 'news'; return c === 'notice' ? 'notice' : c === 'fish' ? 'fishcond' : 'news'; }

    var _rail = null, _brand = null, _built = false;

    function _on() { return document.body.classList.contains('pc-mode') && document.body.classList.contains('om-mode'); }
    function _view() { var s = window.OceanMenu && window.OceanMenu.state ? window.OceanMenu.state() : null; return s ? s.view || '' : ''; }

    /** 지금 보는 화면 → 막대 id. 예: 해양지도에서 [위험예측 보기] 중 → 'safe' */
    function _current() {
        if (window.PcHome && window.PcHome.isOn()) return 'home';     // 3차 「내 바다」 첫 화면(pc_home.js)
        if (window.PcLife && window.PcLife.isOn()) return 'life';     // 2차 생활지수 화면(pc_life.js)이 떠 있음
        if (window.PcAcc && window.PcAcc.isOn()) return 'stats';      // 2차 사고분석 화면(pc_acc.js)이 떠 있음
        if (window.PcCctv && window.PcCctv.isOn()) return 'cctv';     // 2차 CCTV 상황실(pc_cctv.js)이 떠 있음
        if (window.PcNews && window.PcNews.isOn()) return _newsRail();   // 2차 소식 화면(pc_news.js)이 떠 있음 — 지금 보이는 갈래의 탭에 불
        var tab = document.body.getAttribute('data-active-tab');
        if (tab === 'weather-group') {
            var chart = document.getElementById('marine-chart-section');
            return chart && chart.classList.contains('active') ? 'chart' : 'warn';
        }
        if (tab === 'promo-section') return 'news';
        var v = _view();
        if (SAFETY_VIEWS.indexOf(v) >= 0) return 'safe';
        if (LIFE_VIEWS.indexOf(v) >= 0) return 'life';
        // [보기]를 열기 전이면 막대에서 고른 「안전」에 불을 켜 둔다. 「생활」은 생활지수 화면(pc_life.js)이 따로 떠서 위에서 이미 걸러진다 —
        // 그 화면의 [지도 화면에서 보기] 지도는 위에서 「생활」로 걸러졌고, 그 지도가 닫힌 뒤(뒤로가기 등)에는 해양지도 화면이므로 「해양지도」에 불을 켠다(기록 80). pc_life.js 가 없을 때만 옛 방식(메뉴의 생활 폴더)대로 「생활」.
        if (_pick === 'life' && window.PcLife) return 'map';
        return _pick || 'map';
    }

    function _over() { return { home: window.PcHome, life: window.PcLife, stats: window.PcAcc, cctv: window.PcCctv, news: window.PcNews }; }
    /** 위에 떠 있는 2차·3차 화면을 내린다(except 하나는 남긴다) */
    function _hideOverlays(except) { var O = _over(); Object.keys(O).forEach(function (k) { if (k !== except && O[k]) O[k].hide(); }); }

    var _pick = '';
    function _go(id) {
        if (id === 'cctv' && !window.PcCctv) return;           // CCTV 상황실 파일이 아직 없으면 아무 일도 하지 않는다(단추도 감춰져 있다)
        _pick = id === 'safe' || id === 'life' ? id : '';
        // 생활 — 2차 생활지수 화면(지점 × 7일 표)을 띄운다. 다른 막대를 누르면 그 화면을 내린다
        // 통계 — 2차 사고분석 화면 · 소식 — 2차 소식 화면. 이런 2차 화면은 한 번에 하나만 뜬다
        var OVER = _over(), nc = NEWS_CAT[id];                 // nc — 공지사항 · 뉴스 · 어황정보 탭이면 그 갈래
        _hideOverlays(nc ? 'news' : id);
        // 「생활」의 [지도 화면에서 보기] 지도에서 막대로 떠날 때 — PC 에는 지도 위 띠의 [끄기]가 없어(사용자 2026-12-11 "나", 기록 83) 막대가 나가는 길이다.
        //   2차 화면(내 바다 · 생활 · 통계 · CCTV · 소식)은 지도 위에 덮이기만 하므로, 그 지도를 여기서 [끄기]와 같은 앱 함수로 닫아 둔다(안 닫으면 덮개 아래에 [보기]가 열린 채 남는다).
        //   해양지도 · 안전은 아래에서 닫고, 특보현황 · 일기도는 앱이 탭을 옮기며 스스로 닫는다(ocean_menu.js _afterNav).
        if ((nc ? OVER.news : OVER[id]) && LIFE_VIEWS.indexOf(_view()) >= 0 && window.OceanMenu && typeof window.OceanMenu.closeView === 'function') window.OceanMenu.closeView();
        if (nc && OVER.news) { OVER.news.show(nc); _sync(); return; }      // 갈래를 넘기면 소식 화면이 윗줄의 갈래 단추를 감추고, 공지 · 어황의 첫 글을 저절로 열지 않는다(조회수)
        if (OVER[id]) { OVER[id].show(); _sync(); return; }
        setTimeout(_sync, 80);                 // 같은 지도 화면 안에서 해양지도 ↔ 안전을 오갈 때도 막대와 왼쪽 메뉴가 바로 바뀌게
        var sw = typeof window.switchMainTab === 'function' ? window.switchMainTab : null;
        if (!sw) return;
        if (id === 'warn') { sw('weather-group'); sw('weather-alert-section'); return; }
        if (id === 'chart') { sw('weather-group'); sw('marine-chart-section'); return; }
        if (nc) { sw('promo-section'); return; }               // pc_news.js 가 없을 때만 — 앱의 소식 탭으로
        // 해양지도 · 안전 · 생활 — 해양종합정보 지도로 가서(보던 [보기]가 있으면 닫고) 왼쪽 메뉴의 그 폴더를 보여 준다
        if (document.body.getAttribute('data-active-tab') !== 'ocean-map-section' || _view()) {
            if (_view() && window.OceanMenu && typeof window.OceanMenu.closeView === 'function') window.OceanMenu.closeView();
            if (document.body.getAttribute('data-active-tab') !== 'ocean-map-section') sw('ocean-map-section');
        }
        if (id === 'safe' || id === 'life') setTimeout(function () { _revealFolder(id === 'safe' ? '해양안전정보' : '해양생활지수'); }, 150);
    }

    /** 왼쪽 메뉴에서 그 폴더를 맨 위로 굴리고 잠깐 테두리로 알려 준다(폴더를 여닫지는 않는다 — 여닫음은 사용자 설정이다) */
    function _revealFolder(title) {
        var heads = document.querySelectorAll('#om-sidebar .om-folder-head');
        for (var i = 0; i < heads.length; i++) {
            if (heads[i].textContent.indexOf(title) < 0) continue;
            var sec = heads[i].parentElement || heads[i];
            var still = false; try { still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { still = false; }
            sec.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });      // '움직임 줄이기'를 켠 PC 에서는 굴리지 않고 바로 옮긴다
            sec.classList.add('pcx-flash');
            setTimeout(function (s) { return function () { s.classList.remove('pcx-flash'); }; }(sec), 1200);
            return;
        }
    }

    function _build() {
        _built = true;
        _rail = document.createElement('nav');
        _rail.id = 'pcx-rail';
        _rail.setAttribute('aria-label', 'PC 화면 메뉴');
        _rail.innerHTML = ITEMS.map(function (it) {
            if (it.sep) return '<div class="pcx-rail-sep" role="separator"></div>';
            return '<button type="button" class="pcx-rail-btn" data-rail="' + it.id + '"' + (it.need ? ' data-need="' + it.need + '" hidden' : '') + ' title="' + it.title + '" aria-label="' + it.title + '">' +
                '<i class="fa-solid ' + it.icon + '" aria-hidden="true"></i><span>' + it.label + '</span></button>';
        }).join('') + '<span class="pcx-rail-grow"></span>' +
            '<button type="button" class="pcx-rail-btn pcx-rail-help" data-railhelp title="단축키 안내 ( ? )" aria-label="단축키 안내"><i class="fa-regular fa-keyboard" aria-hidden="true"></i><span>단축키</span></button>';
        _rail.addEventListener('click', function (e) {
            if (e.target.closest('[data-railhelp]')) { if (window.PcKeys) window.PcKeys.open(); return; }
            var b = e.target.closest('[data-rail]');
            if (b) _go(b.getAttribute('data-rail'));
        });
        document.body.appendChild(_rail);
        _brand = document.createElement('div');
        _brand.id = 'pcx-brand';
        // 상표(2026-12-08 사용자 "s:g와 중복… 우리 앱에 반영된대로 sea:gnal로 색상 입혀서" · "내바다 부분은 제외하자"):
        //   앱의 상표(.logo-text / .logo-accent — style.css)와 같은 색. 콜론만 따로 감싸 파랑으로. 뒤의 「/ 탭 이름」은 두지 않는다(왼쪽 막대의 켜진 단추가 알려 준다)
        _brand.innerHTML = '<b>SEA<i>:</i>GNAL</b>';
        document.body.appendChild(_brand);
    }

    function _sync() {
        if (!_on()) return;
        if (!_built) _build();
        if (!_landed) { _landed = true; setTimeout(_land, 0); }
        var cur = _current();
        // 안전 화면 — 왼쪽 메뉴에 안전 정보만 남기고(pc_shell.css §13), 해양지도 화면에서는 안전 폴더를 감춘다
        var safe = cur === 'safe';
        if (document.body.classList.contains('pcx-safe') !== safe) document.body.classList.toggle('pcx-safe', safe);
        _safeGuide();
        var btns = _rail.querySelectorAll('[data-rail]');
        for (var i = 0; i < btns.length; i++) {
            var need = btns[i].getAttribute('data-need');      // 그 화면의 파일이 불렸을 때만 단추를 보인다(예: CCTV — window.PcCctv)
            if (need && btns[i].hidden !== !window[need]) btns[i].hidden = !window[need];
            var on = btns[i].getAttribute('data-rail') === cur;
            btns[i].classList.toggle('on', on);
            if (on) btns[i].setAttribute('aria-current', 'page'); else btns[i].removeAttribute('aria-current');
        }
        var it = ITEMS.filter(function (x) { return x.id === cur; })[0];
        var span = _brand.querySelector('span'); if (span && it) span.textContent = it.title;
    }

    /** PC 화면을 켠 직후 한 번 — 주소에 #pc=… 가 있으면 그곳을, 없으면 「내 바다」를 연다 */
    var _landed = false;
    function _land() {
        if (!_on()) return;
        if (window.PcPlace && window.PcPlace.openFromHash()) return;
        if (window.PcHome) _go('home');
    }

    /** 안전 화면에서 아직 볼 것을 고르지 않았을 때 오른쪽 칸의 안내 — 무엇을 볼 수 있는지와, 사고 통계로 가는 길 */
    var SAFE_GUIDE = [
        ['risk', 'fa-shield-halved', '위험예측', '오늘·내일 연안과 해상의 사고 위험 정도'],
        ['navw', 'fa-ship', '항행경보 현황', '사격·공사·장애물 등 지금 발효 중인 항행경보 구역'],
        ['ban', 'fa-ban', '출입통제·낚시금지', '들어가면 안 되는 곳과 낚시가 금지된 곳'],
        ['terr', 'fa-mountain', '위험지형', '갯골·이안류·급경사 등 사고가 잦은 지형'],
        ['mud', 'fa-droplet', '갯벌 수위 예측', '갯벌에 물이 차오르는 시각'],
        ['vts', 'fa-tower-broadcast', '관제구역·항로', '해상교통관제 구역과 지정 항로']
    ];
    var _guide = null;
    function _safeGuide() {
        if (_guide || !document.body.classList.contains('pcx-safe')) return;
        _guide = document.createElement('aside');
        _guide.id = 'pcx-safe-guide';
        _guide.setAttribute('aria-label', '해양안전정보 안내');
        _guide.innerHTML = '<div class="pcx-ihead"><div><h2>해양안전정보</h2><p>볼 것을 하나 고르면 지도에 겹쳐 나옵니다</p></div></div><div class="pcx-ibody">' +
            '<div class="pcx-sec"><h3>지도에서 볼 수 있는 것</h3><div class="pcx-sg-list">' + SAFE_GUIDE.map(function (g) {
                return '<button type="button" data-sgview="' + g[0] + '"><i class="fa-solid ' + g[1] + '"></i><span><b>' + g[2] + '</b><small>' + g[3] + '</small></span><i class="fa-solid fa-chevron-right"></i></button>';
            }).join('') + '</div></div>' +
            '<div class="pcx-sec"><h3>사고 기록</h3><div class="pcx-note" style="margin:0 0 10px">지난 사고의 위치는 왼쪽 「사고이력」에서 지도로, 연도·유형·시간대 통계는 통계 화면에서 봅니다.</div>' +
              '<div class="pcx-actions"><button type="button" class="pcx-btn" data-sgstats><i class="fa-solid fa-chart-column"></i>사고 통계 화면으로</button></div></div></div>';
        _guide.addEventListener('click', function (e) {
            var b = e.target.closest('[data-sgview]');
            if (b && window.OceanMenu && typeof window.OceanMenu.openView === 'function') { window.OceanMenu.openView(b.getAttribute('data-sgview')); return; }   // 왼쪽 메뉴의 [보기]와 같은 함수
            if (e.target.closest('[data-sgstats]')) _go('stats');
        });
        document.body.appendChild(_guide);
    }

    /** 막대의 특보 버튼에 발효 건수를 붙인다. [연계] ← pc_warn.js */
    function setWarnCount(n) {
        if (!_built) return;
        var b = _rail.querySelector('[data-rail="warn"]'); if (!b) return;
        var badge = b.querySelector('.pcx-rail-n');
        if (!n) { if (badge) badge.remove(); return; }
        if (!badge) { badge = document.createElement('span'); badge.className = 'pcx-rail-n'; b.appendChild(badge); }
        badge.textContent = n > 99 ? '99+' : String(n);
    }

    var _t = 0;
    function _schedule() { clearTimeout(_t); _t = setTimeout(_sync, 40); }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            // 주의: 없는 클래스를 지워도 class 속성이 다시 쓰여 이 감시가 또 불린다(끝없이 돈다) — 있을 때만 지운다
            if (!_on()) { _landed = false; if (document.body.classList.contains('pcx-safe')) document.body.classList.remove('pcx-safe'); }
            _schedule();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
        var chart = document.getElementById('marine-chart-section');
        if (chart) new MutationObserver(_schedule).observe(chart, { attributes: true, attributeFilter: ['class'] });
    });

    window.PcShell = { sync: _sync, setWarnCount: setWarnCount, go: _go, hideOverlays: _hideOverlays };
})();
