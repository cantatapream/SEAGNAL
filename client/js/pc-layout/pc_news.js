/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_news.js
 * 역할  : PC 화면 2차 — 「소식」(오늘의 뉴스 · 공지사항 · 어황정보)을 메일함처럼 새로 그린다.
 *         ┌ 위 줄: 탭 제목 · 글 수 · 검색 (막대가 탭을 넘겨 주지 않는 동안에는 제목 자리에 갈래 단추)
 *         ├ 왼쪽 목록(처음 420px — 세로선을 끌어 300 ~ 화면 가로의 절반): 맨 위 줄에 거르기(뉴스 날짜 ◀▶ · 게시판 · 해역), 그 아래 한 줄짜리 행 — 고른 행 표시, ↑/↓ 로 이동
 *         └ 오른쪽 읽기 칸: 뉴스(사진·요약·[기사 원문] / 직접 고른 기사는 요약 + 기사 원문 페이지) · 공지(본문) · 어황(PDF 미리보기 · [PDF 받기] · [원문 사이트])
 * [2026-12-09 「소식」 캔버스 시안 1~6 반영 — 설계: PC화면_시안_설계기록_소식.md 2-7 ~ 2-12장]
 *   시안 1 세로선 끌기 · 시안 2 탭 셋(PcNews.show('notice'|'news'|'fish') · PcNews.cat()) · 시안 3 직접 고른 기사만 원문 틀 ·
 *   시안 4 게시판 「전체」 · 시안 5 뉴스 없는 오늘 [어제 뉴스 보기] · 시안 6 제목은 윗줄, 거르기는 목록 맨 위 줄
 * ----------------------------------------------------------------------------
 * [자료] 앱의 각 갈래가 읽는 것과 같은 주소: GET /api/news?date= · /api/promo?lite=1 · /api/promo/:id?lite=1(글자 먼저 · 사진은 /api/promo/:id/img/:n — 앱 promo.js 와 같게, 2026-12-07) · /api/boards ·
 *        /api/fishcond · (어황 미리보기) /api/fishcond/:id/view · (받기) /api/fishcond/:id/pdf
 *        뉴스를 읽으면 앱의 카드 펼침과 같이 POST /api/news/:date/:id/open 으로 「펼친 횟수」를 1 올린다(사용자가 고를 때만).
 * [2026-12-11 목록 폭 기억 — 설계: PC화면_시안_설계기록_소식.md 2-22장 · 기록 25] 세로선을 끌어 맞춘 목록 폭을 새로 고친 뒤에도 · 다음에 열어도 그대로(_readW · _saveW)
 * [2026-12-12 남은 결정 여섯 반영 — 설계: PC화면_시안_설계기록_소식.md 2-23장 · 기록 26]
 *   목록 폭을 화면 가로의 절반까지(_clampW) · 공지사항 · 어황정보도 들어오면 맨 위 글을 저절로 엶(_refresh — 그 글의 조회수가 오른다. 사용자가 알고 고르심) ·
 *   목록의 분류 꼬리표를 사진 밖, 날짜 줄 앞으로(_catShort) · 검색어와 맞지 않는 보던 글 위에 알림 한 줄(_syncNote) · 목록도 「외 N건」 · 어황 글의 두 단추 높이 맞춤(css)
 * [2026-12-12 저절로 여는 것을 탭마다 나눔 — 설계: PC화면_시안_설계기록_소식.md 2-24장 · 기록 27] 사용자: "공지사항은 저절로, 어황정보는 눌러야. 뉴스도 눌러야. 자동으로 열린것은 기록으로 카운트"
 *   공지사항만 들어오면 맨 위 글을 저절로 연다(그 글의 조회수는 전처럼 오른다 — 막지 않는다). 뉴스 · 어황정보는 목록에서 눌러야 열린다(_refresh · AUTO_OPEN). 바로 위 줄의 「어황정보도 저절로」 는 이것으로 바뀜
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 기존 버튼을 프로그램으로 누르지 않는다.
 *   저장하는 것은 목록 폭 숫자 하나뿐(localStorage 'seagnal_pc_news_list_w' — 사용자가 허락한 예외, 2026-12-11). 그 밖에는 저장하지 않는다.
 *   공지 본문은 앱 상세 창과 같은 HTML 을 보여 주되 <script>·on* 속성은 지운다.
 * [연계] js/pc-layout/pc_shell.js(막대 → PcNews.show(갈래) / 다른 막대 → hide · 막대의 불은 PcNews.cat() 으로) · 모양은 pc_news.css
 * [로드 순서] js/pc-layout/pc_acc.js 다음
 * ============================================================================
 */
(function () {
    'use strict';

    function api(p) { return ((window.CONFIG && window.CONFIG.API_BASE) || '') + p; }
    function _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function _get(u) { return fetch(api(u)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
    function _kstToday() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }

    var CATS = [{ id: 'news', label: '오늘의 뉴스', icon: 'fa-newspaper' }, { id: 'notice', label: '공지사항', icon: 'fa-bullhorn' }, { id: 'fish', label: '어황정보', icon: 'fa-fish' }];
    var SEAS = ['', '전국', '동해', '서해', '남해', '제주'];
    // picked = 사용자가 직접 고른 글의 key(저절로 열린 첫 글은 '') — 뉴스는 직접 고른 기사만 원문 틀을 띄운다(시안 3).
    //   2026-12-12 부터 뉴스는 저절로 열지 않으므로, 뉴스에서 열린 기사는 늘 직접 고른 기사다
    // AUTO_OPEN = 탭에 들어왔을 때 맨 위 글을 저절로 여는 탭. 공지사항만(2026-12-12 사용자: "공지사항은 저절로, 어황정보는 눌러야. 뉴스도 눌러야.")
    var AUTO_OPEN = { notice: true };
    var EMPTY_READ = '<div class="pcn-empty"><i class="fa-regular fa-envelope-open"></i><p>왼쪽 목록에서 글을 고르면 이 자리에서 읽습니다</p></div>';      // 읽는 칸에 고른 글이 없을 때
    var S = { cat: 'news', q: '', sel: '', picked: '', newsDate: '', board: '', sea: '' };
    var D = { news: {}, newsDates: [], notice: null, boards: [], fish: null, bodies: {}, fmt: {} };
    var _root = null, _built = false, _on = false, _tabAtShow = '', _opened = {};
    // 뉴스 분류 — [짧은 이름, 그림]. 앱(js/notice/news/news.js 의 CAT_SHORT · CAT_ICON)과 같은 값. 색은 pc_news.css 의 .pcn-cat.<분류> · .pcn-th.<분류>
    var NCAT = { money: ['돈', 'fa-coins'], duty: ['처벌', 'fa-gavel'], rule: ['규칙', 'fa-ruler'], safety: ['안전', 'fa-life-ring'], sea: ['바다', 'fa-water'], conflict: ['갈등', 'fa-scale-balanced'] };

    /**
     * 조회수 — 눈 그림 + 숫자. 공지사항 · 뉴스 · 어황정보 모두 같은 모양(2026-12-10 사용자: "조회수 모양은 오늘의 뉴스에 눈 모양으로 … 모두 통일하자").
     * @param {number} n 횟수 @param {string} tip 도움말(뉴스 = '펼쳐 본 횟수', 그 밖 = '조회수') @param {string} key 나중에 숫자만 고칠 때 찾는 표시. 예: 'n' + 기사 id
     * 예: _vw(3, '조회수', 'p17') → <span class="pcn-vw" title="조회수" data-pcn-views="p17"><i class="fa-regular fa-eye"></i>3</span>
     * [연계] ← _renderList · _renderRead / → _setViews 가 data-pcn-views 로 찾는다
     */
    function _vw(n, tip, key) { return '<span class="pcn-vw" title="' + tip + '" data-pcn-views="' + _esc(key) + '"><i class="fa-regular fa-eye" aria-hidden="true"></i>' + (Number(n) || 0) + '</span>'; }
    /** 화면에 이미 그려진 조회수의 숫자만 고친다(읽는 칸을 다시 그리면 기사 원문 틀이 새로 불리므로 다시 그리지 않는다). */
    function _setViews(key, n) {
        if (!_root) return;
        [].forEach.call(_root.querySelectorAll('.pcn-vw'), function (el) { if (el.getAttribute('data-pcn-views') === key && el.lastChild) el.lastChild.textContent = String(n); });
    }
    /**
     * 뉴스 목록의 사진 칸(64×48). 사진이 없거나 못 받으면 그 분류의 그림(분류 색).
     * 분류 꼬리표는 사진 위에 얹지 않는다 — 날짜 줄 앞에 둔다(_catShort. 2026-12-12 사용자 결정 10-6 (다))
     * 예: 분류 money · 사진 있음 → <span class="pcn-th money"><img …><i class="fa-solid fa-coins"></i></span>
     *     (그림 <i> 는 평소 숨겨 두고, 사진이 없거나(.none) 받지 못하면(onerror 가 .none 을 붙임) 보인다)
     */
    function _newsThumb(r) {
        var nc = NCAT[r.cat], c = nc ? r.cat : '';
        return '<span class="pcn-th ' + c + (r.image ? '' : ' none') + '">' +
            (r.image ? '<img alt="" loading="lazy" referrerpolicy="no-referrer" src="' + _esc(_thumb(r.image)) + '" onerror="this.parentNode.classList.add(\'none\');this.remove()">' : '') +
            '<i class="fa-solid ' + (nc ? nc[1] : 'fa-newspaper') + '" aria-hidden="true"></i></span>';
    }
    /** 뉴스 목록 날짜 줄 맨 앞의 분류 꼬리표 — 짧은 이름. 분류를 모르면 빈 글자. 예: <span class="pcn-cat sea">바다</span> */
    function _catShort(r) { var nc = NCAT[r.cat]; return nc ? '<span class="pcn-cat ' + r.cat + '">' + nc[0] + '</span>' : ''; }
    /** 뉴스 읽는 칸 정보 줄의 분류 꼬리표 — 분류 이름 전체. 예: <span class="pcn-cat sea">바다 여건</span> */
    function _catTag(r) { return r.catName ? '<span class="pcn-cat ' + (NCAT[r.cat] ? r.cat : '') + '">' + _esc(r.catName) + '</span>' : ''; }
    // 막대가 탭을 넘겨 주면(PcNews.show('notice')) true — 윗줄의 갈래 단추를 감춘다
    var _tabbed = false;
    // 목록 폭(시안 1). _listW = 지금 화면에 넣은 폭, 0 = 처음 폭(CSS: 420 · 창 폭 1439 이하 360).
    // _wantW = 사용자가 맞춰 둔 폭(저장되는 값, 0 = 맞춘 적 없음). 창이 좁으면 _listW 는 이보다 작을 수 있고, 창이 넓어지면 다시 이 폭으로 돌아간다.
    // 공지사항 · 뉴스 · 어황정보가 폭 하나를 같이 쓴다.
    // 가장 넓게 = 화면(창) 가로의 절반. 다만 좁은 창에서도 LIST_WIDE(640)까지는 되고, 읽는 칸은 READ_MIN(480) 밑으로 줄지 않는다(_clampW. 2026-12-12 사용자 결정 10-2 (나))
    var LIST_MIN = 300, LIST_WIDE = 640, READ_MIN = 480, KEY_STEP = 16, _listW = 0, _wantW = 0;
    var W_SANE = 3000;      // 저장값으로 받아 주는 가장 큰 숫자(이보다 크면 잘못된 값으로 보고 버린다). 실제 폭은 열 때마다 _clampW 가 그 창에 맞게 자른다
    var W_KEY = 'seagnal_pc_news_list_w';      // localStorage 이름. 값은 폭 숫자 글자 하나. 예: '520'

    // ── 뼈대 ─────────────────────────────────────────────────────────────

    function _build() {
        _built = true;
        _root = document.createElement('div');
        _root.id = 'pcx-news';
        _root.innerHTML =
            '<div class="pcx-bar pcn-bar">' +
              '<div class="pcl-acts pcn-cats" role="tablist">' + CATS.map(function (c) { return '<button type="button" role="tab" data-cat="' + c.id + '"><i class="fa-solid ' + c.icon + '"></i>' + c.label + '</button>'; }).join('') + '</div>' +
              '<div class="pcn-title" data-title></div><span class="pcx-grow"></span>' +                    // 시안 6 — 윗줄에는 탭 제목 · 글 수
              '<label class="pcx-search pcl-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="pcn-q" aria-label="소식 제목 검색" placeholder="제목 검색" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>' +
            '</div>' +
            // 시안 6 — 거르기(날짜 · 게시판 · 해역)는 목록 맨 위 줄에
            '<section class="pcn-list" aria-label="글 목록"><div class="pcn-lhead"><div class="pcn-sub" data-sub></div></div><div class="pcn-rows" data-rows role="listbox" tabindex="0" aria-label="글 목록 — 위·아래 화살표로 옮깁니다"></div></section>' +
            '<article class="pcn-read" data-read aria-live="polite"></article>' +
            // 시안 1 — 목록과 읽기 칸 사이 세로선 손잡이(목록 · 읽기 칸을 다시 그려도 남는 자리)
            '<div class="pcn-split" data-split role="separator" aria-orientation="vertical" tabindex="0" aria-label="목록 폭 바꾸기" title="끌어서 목록 폭 바꾸기 · 두 번 누르면 처음 폭으로"></div>';
        document.body.appendChild(_root);
        _root.addEventListener('click', _onClick);
        var q = _root.querySelector('#pcn-q');
        q.addEventListener('input', function () { S.q = q.value.trim(); _renderList(); });      // 읽는 칸은 다시 그리지 않는다(보던 글은 남김) — 맞지 않는 글이면 _renderList 끝의 _syncNote 가 알림 한 줄을 붙인다
        document.addEventListener('keydown', _onKey);
        _bindSplit();
        _wantW = _readW();      // 지난번에 맞춰 둔 폭. 화면에 넣는 것은 show() 에서(화면이 보여야 폭을 잴 수 있다)
    }

    // ── 목록 폭(시안 1) ───────────────────────────────────────────────────

    /** 지금 목록 폭(px). 끌기 전에는 CSS 의 처음 폭(420 · 좁은 창 360)을 잰다 */
    function _curW() { return _listW || _root.querySelector('.pcn-list').getBoundingClientRect().width; }
    /**
     * 300 ~ 창 가로의 절반으로, 그리고 읽기 칸이 480 밑으로 내려가지 않게 자른다. 창이 좁아 절반이 640 에 못 미치면 640 까지는 된다(전보다 좁아지지 않게).
     * 예: 창 1600 → 가장 넓게 800 · 창 1920 → 960 · 창 1200 → 640
     */
    function _clampW(w) {
        var max = Math.max(LIST_MIN, Math.min(Math.max(LIST_WIDE, Math.floor(window.innerWidth / 2)), _root.clientWidth - READ_MIN));
        return Math.round(Math.max(LIST_MIN, Math.min(w, max)));
    }
    /** 폭을 넣는다(0 = 처음 폭으로). 모양은 pc_news.css 의 --pcn-list-w */
    function _setW(w) { _listW = w; if (w) _root.style.setProperty('--pcn-list-w', w + 'px'); else _root.style.removeProperty('--pcn-list-w'); }
    /**
     * 저장해 둔 목록 폭을 읽는다. 없거나 300 ~ 3000 밖이거나 숫자가 아니면 0(= 처음 폭). 창에 맞게 자르는 것은 show() 의 _clampW.
     * 예: 저장값 '520' → 520 · '800' → 800(창이 1200 이면 화면에는 640 으로) · 저장값 없음 → 0 · 'abc' · '9999' → 0
     * [연계] ← _build / 저장은 _saveW
     */
    function _readW() { try { var v = parseInt(localStorage.getItem(W_KEY), 10); return v >= LIST_MIN && v <= W_SANE ? v : 0; } catch (e) { return 0; } }
    /**
     * 사용자가 맞춘 폭을 기억한다(새로 고친 뒤에도 · 다음에 열어도 그 폭). 0 을 넣으면 저장값을 지운다(처음 폭으로 되돌릴 때).
     * 저장을 못 하는 브라우저(개인 정보 보호 창 등)에서는 조용히 넘어간다 — 그때는 이번에 열어 둔 동안만 기억.
     * 예: _saveW(520) → localStorage 'seagnal_pc_news_list_w' = '520' · _saveW(0) → 그 이름을 지움
     * [연계] ← 끌기를 끝낼 때 · 세로선에서 ← → · 두 번 누르기
     */
    function _saveW(w) { _wantW = w; try { if (w) localStorage.setItem(W_KEY, String(w)); else localStorage.removeItem(W_KEY); } catch (e) { /* 저장하지 못해도 화면은 그대로 */ } }
    function _bindSplit() {
        var sp = _root.querySelector('[data-split]'), d = null;
        // 끌어서 실제로 움직였을 때만 기억한다(그냥 누르기만 한 것은 넘어간다 — 좁은 창에서 줄어 보이는 폭이 저장값을 덮지 않게)
        var end = function () { if (!d) return; var moved = d.moved; d = null; sp.classList.remove('drag'); _root.classList.remove('pcn-resizing'); if (moved) _saveW(_listW); };
        sp.addEventListener('mousedown', function (e) { e.preventDefault(); });      // 마우스로 잡을 때는 초점을 주지 않는다(끈 뒤의 ← → 가 날짜를 넘기게). 키보드는 Tab 으로 초점
        sp.addEventListener('pointerdown', function (e) {
            if (e.button) return;
            try { sp.setPointerCapture(e.pointerId); } catch (x) { /* 잡지 못해도 끌기는 된다 */ }
            d = { x: e.clientX, w: _curW() }; sp.classList.add('drag'); _root.classList.add('pcn-resizing');
        });
        sp.addEventListener('pointermove', function (e) { if (d) { d.moved = true; _setW(_clampW(d.w + e.clientX - d.x)); } });
        sp.addEventListener('pointerup', end);
        sp.addEventListener('pointercancel', end);
        sp.addEventListener('dblclick', function () { _setW(0); _saveW(0); });      // 처음 폭으로 — 저장값도 지운다
        // 창 크기가 바뀌면 맞춰 둔 폭을 창에 맞게 다시 넣는다(저장값은 그대로 — 창이 다시 넓어지면 맞춰 둔 폭으로 돌아간다)
        window.addEventListener('resize', function () { if (_on && _wantW) _setW(_clampW(_wantW)); });
    }

    function _onClick(e) {
        var b;
        if ((b = e.target.closest('[data-cat]'))) { if (S.cat !== b.getAttribute('data-cat')) { S.cat = b.getAttribute('data-cat'); S.sel = ''; _refresh(); } return; }
        if ((b = e.target.closest('[data-day]'))) { var i = D.newsDates.indexOf(S.newsDate) + (+b.getAttribute('data-day')); if (D.newsDates[i]) { S.newsDate = D.newsDates[i]; S.sel = ''; _refresh(); } return; }
        if ((b = e.target.closest('[data-date]'))) { S.newsDate = b.getAttribute('data-date'); S.sel = ''; _refresh(); return; }      // 시안 5 [어제 뉴스 보기]
        if ((b = e.target.closest('[data-board]'))) { S.board = S.board === b.getAttribute('data-board') ? '' : b.getAttribute('data-board'); _renderList(); return; }
        if ((b = e.target.closest('[data-sea]'))) { S.sea = b.getAttribute('data-sea'); _renderList(); return; }
        if ((b = e.target.closest('[data-item]'))) { _select(b.getAttribute('data-item'), true); return; }
    }

    // ── 자료 받기 ─────────────────────────────────────────────────────────

    function _ensure() {
        if (S.cat === 'news') {
            if (!S.newsDate) {
                return _get('/api/news?date=' + _kstToday()).then(function (j) {
                    D.newsDates = (j && j.dates) || [];
                    if (j && j.cards && j.cards.length) { D.news[j.date] = j; S.newsDate = j.date; return; }
                    // 오늘 자가 아직 없으면(새벽) 자료가 있는 가장 최근 날짜
                    var prev = D.newsDates.filter(function (d) { return d < _kstToday(); }).pop();
                    S.newsDate = prev || _kstToday();
                    return prev ? _get('/api/news?date=' + prev).then(function (k) { if (k) D.news[prev] = k; }) : null;
                });
            }
            if (D.news[S.newsDate]) return Promise.resolve();
            return _get('/api/news?date=' + S.newsDate).then(function (k) { if (k) { D.news[S.newsDate] = k; if (k.dates) D.newsDates = k.dates; } });
        }
        if (S.cat === 'notice') {
            if (D.notice) return Promise.resolve();
            return Promise.all([_get('/api/promo?lite=1'), _get('/api/boards')]).then(function (r) { D.notice = Array.isArray(r[0]) ? r[0] : []; D.boards = Array.isArray(r[1]) ? r[1] : []; });
        }
        if (D.fish) return Promise.resolve();
        return _get('/api/fishcond').then(function (j) { D.fish = (j && j.posts) || []; });
    }

    // 스켈레톤(기록 57 — 모양은 pc_shell.css §16). 불러오는 동안 글 대신 놓는 회색 자리
    function _sk(w, h, st) { return '<span class="pcx-sk" style="width:' + w + ';height:' + h + 'px' + (st || '') + '" aria-hidden="true"></span>'; }
    /** 목록 줄 n개 — 뉴스는 사진 칸, 공지 · 어황은 꼬리표 칸 */
    function _skRows(n, thumb) {
        var h = '<span class="pcx-sr">불러오는 중</span>';
        for (var i = 0; i < n; i++) h += '<div class="pcn-row" style="pointer-events:none" aria-hidden="true">' + (thumb ? _sk('64px', 48) : _sk('38px', 20)) +
            '<div class="pcx-skcol">' + _sk((60 + (i * 23) % 32) + '%', 13) + _sk((32 + (i * 17) % 24) + '%', 10) + '</div></div>';
        return h;
    }
    /** 본문 글 줄들 */
    function _skBody() {
        return '<div class="pcx-skbox" style="gap:13px;margin-top:20px" aria-busy="true">' + ['96%', '100%', '91%', '98%', '64%', '100%', '88%', '42%'].map(function (w) { return _sk(w, 13); }).join('') + '<span class="pcx-sr">본문을 불러오는 중</span></div>';
    }

    function _refresh() {
        if (!_built) return;
        var tabs = _root.querySelectorAll('[data-cat]');
        for (var i = 0; i < tabs.length; i++) { var on = tabs[i].getAttribute('data-cat') === S.cat; tabs[i].classList.toggle('on', on); tabs[i].setAttribute('aria-selected', on ? 'true' : 'false'); }
        if (!S.sel) S.picked = '';
        // 자료를 기다리기 전에 제목 · 거르기 · 검색 칸 이름부터 이 갈래 것으로(앞 갈래의 글자가 남지 않게 — 시안 2)
        _renderTitle(null); _renderSub();
        _root.querySelector('#pcn-q').setAttribute('aria-label', _catLabel() + ' 제목 검색');
        _root.querySelector('[data-rows]').innerHTML = _skRows(9, S.cat === 'news');                                    // 받는 중 = 목록 줄 모양의 스켈레톤
        // 읽던 글이 있으면 그대로 둔다(다른 막대에 갔다 와도 다시 받지 않게). 없으면 — 저절로 여는 탭(공지사항)은 글 모양의 스켈레톤, 눌러야 여는 탭(뉴스 · 어황)은 처음부터 빈 안내
        if (!S.sel) _root.querySelector('[data-read]').innerHTML = AUTO_OPEN[S.cat] ? '<div class="pcn-doc">' + _sk('34%', 12) + _sk('78%', 26, ';margin-top:14px') + _skBody() + '</div>' : EMPTY_READ;
        var cat = S.cat;
        _ensure().then(function () {
            if (S.cat !== cat) return;                 // 받는 사이에 다른 탭으로 넘어갔으면 그쪽 것이 그린다
            _renderList();
            if (S.sel) return;
            // 공지사항만 맨 위 글을 저절로 연다 — 본문(GET /api/promo/:id)을 받으면서 서버가 그 글의 조회수를 올린다. 사용자가 알고 정하심("자동으로 열린것은 기록으로 카운트") — 막거나 따로 표시하지 않는다.
            //   공지 본문은 한 번 받으면 D.bodies 에 두므로 화면을 새로 고치기 전에는 다시 받지 않는다.
            // 뉴스 · 어황정보는 저절로 열지 않는다(목록에서 누르거나 ↑ ↓ 로 골라야 열린다). 뉴스의 날짜를 바꿨을 때도 같다. 읽는 칸에는 빈 안내
            var first = AUTO_OPEN[S.cat] ? _items()[0] : null;
            if (first) _select(first.key, false, true); else _renderRead();
        });
    }

    function _catLabel() { return (CATS.filter(function (c) { return c.id === S.cat; })[0] || {}).label || ''; }
    /** 윗줄의 탭 제목 · 글 수(시안 6). n 이 null 이면(받는 중) 제목만. 예: 「공지사항 61건」 */
    function _renderTitle(n) { _root.querySelector('[data-title]').innerHTML = '<b>' + _esc(_catLabel()) + '</b>' + (n == null ? '' : '<span>' + n + '건</span>'); }

    // ── 목록 ─────────────────────────────────────────────────────────────

    /** 검색어에 맞는 글인가(검색어가 없으면 모두 맞음). 뉴스는 제목 · 요약, 공지 · 어황은 제목에서 찾는다. 예: 검색어 '안전' · 제목 '겨울철 안전 점검' → true */
    function _hit(r) { var q = S.q; return !q || (r.title || '').indexOf(q) >= 0 || (S.cat === 'news' && (r.summary || '').indexOf(q) >= 0); }
    /**
     * 거르기 전의 자료에서 글 하나를 찾는다(검색어 · 게시판 · 해역으로 목록에서 빠진 글도 찾는다). 없으면 null.
     * 예: 'nab12' → 보고 있는 날짜의 뉴스 가운데 id 'ab12' · 'p17' → 공지 17 · 'f3' → 어황 3
     * [연계] ← _drawRead(읽는 칸은 목록에서 빠진 글도 그대로 보여 준다) · _syncNote
     */
    function _rawOf(key) {
        if (!key) return null;
        var k = key.charAt(0), id = key.slice(1);
        var list = k === 'n' ? ((D.news[S.newsDate] || {}).cards || []) : k === 'p' ? (D.notice || []) : (D.fish || []);
        return list.filter(function (x) { return String(x.id) === id; })[0] || null;
    }

    function _items() {
        if (S.cat === 'news') {
            var j = D.news[S.newsDate];
            return ((j && j.cards) || []).filter(_hit)
                .map(function (c) { return { key: 'n' + c.id, raw: c }; });
        }
        if (S.cat === 'notice') {
            return (D.notice || []).filter(function (p) { return (!S.board || p.category === S.board) && _hit(p); })
                .sort(function (a, b) { return (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0) || String(b.createdAt).localeCompare(String(a.createdAt)); })
                .map(function (p) { return { key: 'p' + p.id, raw: p }; });
        }
        return (D.fish || []).filter(function (p) { return (!S.sea || p.sea === S.sea) && _hit(p); })
            .map(function (p) { return { key: 'f' + p.id, raw: p }; });
    }

    /** 목록 맨 위 줄의 거르기 — 뉴스: 날짜 ◀ ▶ / 공지: 게시판 단추(「전체」 포함 — 시안 4) / 어황: 해역 단추 */
    function _renderSub() {
        var h = '', sub = _root.querySelector('[data-sub]');
        // 다시 그려도 키보드 초점이 사라지지 않게, 초점이 있던 단추를 기억했다가 돌려준다
        var a = document.activeElement, keep = null;
        if (a && sub.contains(a)) ['data-day', 'data-board', 'data-sea'].forEach(function (k) { if (a.hasAttribute(k)) keep = '[' + k + '="' + a.getAttribute(k) + '"]'; });
        if (S.cat === 'news') {
            var i = D.newsDates.indexOf(S.newsDate), d = S.newsDate ? new Date(S.newsDate + 'T00:00:00') : null;
            var lbl = d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일(' + '일월화수목금토'[d.getDay()] + ')' + (S.newsDate === _kstToday() ? ' · 오늘' : '') : '';
            h = '<div class="pcn-date"><button type="button" class="pcx-iconbtn" data-day="-1" ' + (i > 0 ? '' : 'disabled') + ' aria-label="앞 날"><i class="fa-solid fa-chevron-left"></i></button>' +
                '<b>' + lbl + '</b><button type="button" class="pcx-iconbtn" data-day="1" ' + (i >= 0 && i < D.newsDates.length - 1 ? '' : 'disabled') + ' aria-label="다음 날"><i class="fa-solid fa-chevron-right"></i></button></div>';
        } else if (S.cat === 'notice') {
            h = !D.notice ? '' : '<div class="pcx-chips"><button type="button" class="pcx-chip' + (S.board ? '' : ' on') + '" data-board="">전체 <b>' + D.notice.length + '</b></button>' + D.boards.slice().sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); }).map(function (bd) {
                var n = (D.notice || []).filter(function (p) { return p.category === bd.id; }).length;
                return n ? '<button type="button" class="pcx-chip' + (S.board === bd.id ? ' on' : '') + '" data-board="' + _esc(bd.id) + '"><i class="pcx-sw" style="background:' + _esc(bd.badgeColor || '#7587a8') + '"></i>' + _esc(bd.name) + ' <b>' + n + '</b></button>' : '';
            }).join('') + '</div>';
        } else {
            h = '<div class="pcx-seg">' + SEAS.map(function (s) { return '<button type="button" data-sea="' + s + '" class="' + (S.sea === s ? 'on' : '') + '">' + (s || '전체') + '</button>'; }).join('') + '</div>';
        }
        sub.innerHTML = h;
        if (keep) { var f = sub.querySelector(keep); if (f && !f.disabled) f.focus(); }
    }

    /**
     * 빈 목록의 글. 뉴스가 없는 오늘은 앱(js/notice/news/news.js renderList)과 같은 글 + [어제 뉴스 보기](시안 5).
     * 예: 오늘 0건 · 어제 자가 보관돼 있음 → 「아직 오늘 기사가 없어요 / 1시간마다 새 기사를 모읍니다. / [어제 뉴스 보기]」
     */
    function _emptyHtml() {
        if (S.cat !== 'news' || S.q) return '<div class="pcx-empty">맞는 글이 없습니다.</div>';
        var today = _kstToday();
        if (S.newsDate !== today) return '<div class="pcx-empty">이날은 실린 뉴스가 없어요</div>';
        var y = new Date(Date.parse(today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
        return '<div class="pcx-empty pcn-none"><b>아직 오늘 기사가 없어요</b><span>1시간마다 새 기사를 모읍니다.</span>' +
            (D.newsDates.indexOf(y) >= 0 ? '<button type="button" class="pcx-btn" data-date="' + y + '"><i class="fa-solid fa-chevron-left"></i>어제 뉴스 보기</button>' : '') + '</div>';
    }

    function _boardOf(id) { return D.boards.filter(function (b) { return b.id === id; })[0] || null; }
    function _thumb(u) { return /^http:\/\//i.test(u || '') ? api('/api/news/img?u=' + encodeURIComponent(u)) : u; }

    function _renderList() {
        _renderSub();
        var items = _items(), h = '';
        items.forEach(function (it) {
            var r = it.raw, sel = it.key === S.sel ? ' sel' : '';
            if (S.cat === 'news') {
                h += '<div class="pcn-row news' + sel + '" data-item="' + it.key + '" role="option">' +
                    _newsThumb(r) +
                    '<div class="pcn-tx"><b>' + _esc(r.title) + '</b><div class="pcn-ml">' + _catShort(r) + '<span class="pcn-mt">' + [r.region, r.source + (r.more ? ' 외 ' + r.more + '건' : ''), r.time].filter(Boolean).map(_esc).join(' · ') + '</span>' + _vw(r.views, '펼쳐 본 횟수', 'n' + r.id) + '</div></div></div>';      // 「외 N건」 — 읽는 칸과 같은 글자(결정 10-10 (나))
            } else if (S.cat === 'notice') {
                var bd = _boardOf(r.category);
                h += '<div class="pcn-row' + sel + '" data-item="' + it.key + '" role="option">' +
                    '<span class="pcn-badge" style="--c:' + _esc((bd && bd.badgeColor) || '#7587a8') + '">' + _esc((bd && bd.badgeText) || '글') + '</span>' +
                    '<div class="pcn-tx"><b>' + (r.isPinned ? '<i class="fa-solid fa-thumbtack"></i> ' : '') + _esc(r.title) + '</b><div class="pcn-ml"><span class="pcn-mt">' + _esc(r.createdAt) + '</span>' + _vw(r.views, '조회수', 'p' + r.id) + '</div></div></div>';
            } else {
                h += '<div class="pcn-row' + sel + '" data-item="' + it.key + '" role="option">' +
                    '<span class="pcn-badge" style="--c:#38a3e6">' + _esc(r.sea || '전국') + '</span>' +
                    '<div class="pcn-tx"><b>' + _esc(r.title) + '</b><div class="pcn-ml"><span class="pcn-mt">' + [r.dept, r.date, r.pages ? r.pages + '쪽' : ''].filter(Boolean).map(_esc).join(' · ') + '</span>' + _vw(r.views, '조회수', 'f' + r.id) + '</div></div></div>';
            }
        });
        _renderTitle(items.length);
        _root.querySelector('[data-rows]').innerHTML = h || _emptyHtml();
        _syncNote();
    }

    // ── 읽기 칸 ───────────────────────────────────────────────────────────

    function _select(key, user, auto) {
        S.sel = key;
        if (user) S.picked = key;
        var rows = _root.querySelectorAll('[data-item]');
        for (var i = 0; i < rows.length; i++) rows[i].classList.toggle('sel', rows[i].getAttribute('data-item') === key);
        if (!auto) { var r = _root.querySelector('[data-item].sel'); if (r) r.scrollIntoView({ block: 'nearest' }); }
        _renderRead(user);
    }

    /**
     * 본문 사진 — 올 때까지 그 크기만큼 회색 자리(스켈레톤)로 두었다가 오면 바로 보인다. 글자는 먼저 나온다(앱 promo.js promoImageSkeletons 와 같은 생각).
     * 예: <img data-pcsrc="/api/promo/17/img/0" width="720" height="378"> → 720:378 자리가 반짝이다가 사진
     * @param {Element} box 읽기 칸 [연계] ← _renderRead(공지) · 모양 pc_news.css .pcn-wait
     */
    function _imgs(box) {
        Array.prototype.forEach.call(box.querySelectorAll('.pcn-body img'), function (img) {
            var src = img.getAttribute('data-pcsrc');
            if (!src && img.complete && img.naturalWidth) return;
            img.classList.add('pcn-wait');
            img.addEventListener('load', function () { img.classList.remove('pcn-wait'); }, { once: true });
            img.addEventListener('error', function () { img.classList.remove('pcn-wait'); img.classList.add('pcn-fail'); }, { once: true });
            if (src) { img.removeAttribute('data-pcsrc'); img.src = api(src); }
        });
    }
    /**
     * 공지 본문에 넣은 유튜브 영상 틀만 살린다 — 그 밖의 틀(iframe)은 모두 지운다.
     * 편집기의 「동영상」 버튼이 넣는 것: <iframe class="ql-video" src="https://www.youtube.com/embed/영상번호?showinfo=0">(앱 promo.js PromoVideo)
     * 받은 틀을 그대로 쓰지 않고, 영상 번호만 뽑아 새 틀을 만든다(다른 속성 · 다른 주소가 따라 들어오지 못하게).
     * 예: src="https://www.youtube.com/embed/abcDEF12345?showinfo=0" → <iframe class="pcn-video" src="https://www.youtube.com/embed/abcDEF12345" …>
     *     src="https://evil.example/x" · srcdoc="…" → 지움
     * sandbox 에 allow-top-navigation 을 주지 않는다 — 영상 틀이 이 화면을 통째로 다른 곳으로 보내지 못하게(기사 원문 틀과 같다)
     * [연계] ← _clean / 모양 pc_news.css .pcn-video / 멈춤 hide()
     */
    function _video(n) {
        var m = /^(?:https?:)?\/\/(?:www\.)?(youtube\.com|youtube-nocookie\.com)\/embed\/([A-Za-z0-9_-]{6,20})(?:[?#&\/]|$)/i.exec(String(n.getAttribute('src') || '').trim());
        if (!m) { n.remove(); return; }
        var f = document.createElement('iframe');
        f.className = 'pcn-video';
        f.setAttribute('src', 'https://www.' + m[1].toLowerCase() + '/embed/' + m[2]);
        f.setAttribute('title', '유튜브 영상');
        f.setAttribute('loading', 'lazy');
        f.setAttribute('allow', 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen');
        f.setAttribute('allowfullscreen', '');
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation');
        f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');      // 유튜브는 어디서 틀었는지 알려 주지 않으면 재생을 막는다
        n.parentNode.replaceChild(f, n);
    }
    function _clean(html) {
        var t = document.createElement('template'); t.innerHTML = String(html || '');
        t.content.querySelectorAll('script, object, embed, style').forEach(function (n) { n.remove(); });
        t.content.querySelectorAll('iframe').forEach(_video);                       // 유튜브 영상만 남기고 나머지 틀은 지운다
        t.content.querySelectorAll('*').forEach(function (n) {
            Array.prototype.slice.call(n.attributes).forEach(function (a) { if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name); });
            if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
            // 서버 기준 주소(/api/…)로 온 사진은 화면에 넣은 뒤 _imgs 가 서버 주소를 붙여 받는다(앱이 다른 주소에서 열려도 서버로 가게)
            if (n.tagName === 'IMG' && /^\/api\//.test(n.getAttribute('src') || '')) { n.setAttribute('data-pcsrc', n.getAttribute('src')); n.removeAttribute('src'); }
        });
        return t.innerHTML;
    }

    /**
     * 검색어와 맞지 않는 글이 읽는 칸에 남아 있으면 글 맨 위에 알림 한 줄을 붙이고, 아니면 뗀다(2026-12-12 사용자 결정 10-9 (다) — 보던 글은 남기고 알림 한 줄).
     * 읽는 칸을 다시 그리지 않고 줄만 넣었다 뺀다(다시 그리면 기사 원문 · PDF 틀이 새로 불린다).
     * 예: 기사를 보다가 'zzzz' 를 검색 → 목록 「맞는 글이 없습니다.」, 읽는 칸 맨 위에 알림 / 검색어를 지움 → 알림 사라짐
     * [연계] ← _renderList · _renderRead / 모양 pc_news.css .pcn-stale
     */
    function _syncNote() {
        var box = _root.querySelector('[data-read]'), doc = box.querySelector('.pcn-doc'), old = box.querySelector('.pcn-stale');
        var r = S.q ? _rawOf(S.sel) : null;
        if (!r || !doc || _hit(r)) { if (old) old.remove(); return; }
        if (old) return;
        var n = document.createElement('p');
        n.className = 'pcn-stale'; n.setAttribute('role', 'status');
        n.innerHTML = '<i class="fa-solid fa-circle-info" aria-hidden="true"></i><span>검색한 낱말과 맞는 글이 아닙니다. 검색하기 전에 보던 글입니다.</span>';
        doc.insertBefore(n, doc.firstChild);
    }

    function _renderRead(user) { _drawRead(user); _syncNote(); }
    function _drawRead(user) {
        var box = _root.querySelector('[data-read]');
        // 목록에서 걸러져 빠진 글도 그대로 보여 준다(검색하는 사이에 공지 본문이 도착해 다시 그릴 때 보던 글이 사라지지 않게)
        var r = _rawOf(S.sel);
        if (!r) { box.innerHTML = EMPTY_READ; return; }
        if (S.cat === 'news') {
            var link = /^https?:\/\//i.test(r.link || '') ? r.link : '';
            var meta = '<div class="pcn-meta">' + _catTag(r) + '<span>' + [r.region, r.source + (r.more ? ' 외 ' + r.more + '건' : ''), r.time].filter(Boolean).map(_esc).join(' · ') + '</span>' + _vw(r.views, '펼쳐 본 횟수', 'n' + r.id) + '</div>';
            if (link && S.picked === S.sel) {
                // 시안 3 — 직접 고른 기사: 위에 요약, 아래에 언론사의 기사 원문 페이지를 그대로 띄운다(원문 주소가 없는 기사만 아래의 요약 화면 — 2026-12-12 부터 뉴스는 저절로 열지 않아, 열린 기사는 늘 직접 고른 기사다).
                //   https 화면에서는 http 주소를 틀에 넣을 수 없어, 주소만 https 로 바꿔 넣는다. 그래도 안 열리는 언론사가 있어 그때를 위한 안내 한 줄을 붙인다.
                //   (서버가 대신 받아 주는 「중계」 는 만들어 봤으나 쓰지 않기로 함 — 2026-12-09 댓글 「쓰지말자.」, 설계 기록 2-14장)
                //   sandbox 에 allow-top-navigation 을 주지 않는다 — 원문 페이지가 이 화면을 통째로 다른 곳으로 보내지 못하게
                var up = location.protocol === 'https:' && /^http:\/\//i.test(link);
                var src = up ? link.replace(/^http:/i, 'https:') : link;
                var why = up ? ' 이 언론사는 보안 연결(https)이 아니어서 아래 칸이 비어 보일 수 있습니다. 그럴 때는 [새 창에서 열기]를 눌러 주세요.' : '';
                box.innerHTML = '<div class="pcn-doc wide pcn-art"><div class="pcn-arthead"><div class="pcn-artsum">' + meta +
                    '<h1>' + _esc(r.title) + '</h1><p class="pcn-sum">' + _esc(r.summary || '') + '</p>' +
                    '<p class="pcn-note">요약은 SEA:GNAL 이 모은 것입니다. 아래는 언론사 페이지를 그대로 띄운 것입니다.' + why + '</p></div>' +
                    '<a class="pcx-btn" href="' + _esc(link) + '" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i>새 창에서 열기</a></div>' +
                    '<iframe class="pcn-pdf" title="' + _esc(r.title) + ' 기사 원문" src="' + _esc(src) + '" sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerpolicy="no-referrer"></iframe></div>';
            } else {
                box.innerHTML = '<div class="pcn-doc">' + (r.image ? '<img class="pcn-hero" alt="" referrerpolicy="no-referrer" src="' + _esc(_thumb(r.image)) + '" onerror="this.remove()">' : '') + meta +
                    '<h1>' + _esc(r.title) + '</h1><p class="pcn-sum">' + _esc(r.summary || '') + '</p>' +
                    (link ? '<a class="pcx-btn primary" href="' + _esc(link) + '" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i>기사 원문 보기</a>' : '') +
                    '<p class="pcn-note">요약은 SEA:GNAL 이 모은 것입니다. 자세한 내용은 기사 원문에서 확인하세요.</p></div>';
            }
            // 사용자가 직접 고른 기사만 「펼친 횟수」에 센다 — 앱에서 카드를 펼칠 때와 같다(처음 화면에 자동으로 띄운 첫 기사는 세지 않는다)
            if (user && !_opened[S.newsDate + r.id]) {
                _opened[S.newsDate + r.id] = 1;
                var admin = false; try { admin = localStorage.getItem('seagnal_admin_mode') === 'true'; } catch (e) { admin = false; }
                fetch(api('/api/news/' + S.newsDate + '/' + r.id + '/open' + (admin ? '?admin=true' : '')), { method: 'POST' })
                    .then(function (x) { return x.ok ? x.json() : null; })
                    .then(function (j) { if (j && typeof j.views === 'number') { r.views = j.views; _setViews('n' + r.id, j.views); } })   // 서버가 돌려준 횟수로 목록 · 읽는 칸의 숫자만 고친다(앱의 카드와 같게)
                    .catch(function () { /* 세지 못해도 읽기는 된다 */ });
            }
            return;
        }
        if (S.cat === 'notice') {
            var bd = _boardOf(r.category);
            var head = '<div class="pcn-meta"><span class="pcn-badge" style="--c:' + _esc((bd && bd.badgeColor) || '#7587a8') + '">' + _esc((bd && bd.name) || '게시판') + '</span><span>' + _esc(r.createdAt) + '</span>' + _vw(r.views, '조회수', 'p' + r.id) + '</div><h1>' + _esc(r.title) + '</h1>';
            var body = D.bodies[r.id];
            if (body == null) {
                box.innerHTML = '<div class="pcn-doc">' + head + _skBody() + '</div>';
                var key = S.sel;
                _get('/api/promo/' + r.id + '?lite=1').then(function (p) {
                    D.bodies[r.id] = p && p.content != null ? _clean(p.content) : '';
                    D.fmt[r.id] = (p && p.format) || '';
                    if (p && typeof p.views === 'number') { r.views = p.views; _setViews('p' + r.id, p.views); }   // 본문을 받으면 서버가 조회수를 올려 돌려준다 — 목록의 숫자도 맞춘다
                    if (S.sel === key) _renderRead();
                });
                return;
            }
            // md = 마크다운으로 올린 글 — 맨 처음이 소제목이면 그 소제목과 바로 아래 목록을 「요약 상자」로 그린다(앱 style.css .promo-md 와 같게)
            box.innerHTML = '<div class="pcn-doc">' + head + '<div class="pcn-body' + (D.fmt[r.id] === 'md' ? ' md' : '') + '">' + (body || '<p class="pcn-note">본문이 없습니다.</p>') + '</div></div>';
            _imgs(box);
            return;
        }
        var view = api('/api/fishcond/' + r.id + '/view'), pdf = api('/api/fishcond/' + r.id + '/pdf');
        box.innerHTML = '<div class="pcn-doc wide"><div class="pcn-meta"><span class="pcn-badge" style="--c:#38a3e6">' + _esc(r.sea || '전국') + '</span><span>' + [r.dept, r.date, r.pages ? r.pages + '쪽' : ''].filter(Boolean).map(_esc).join(' · ') + '</span>' + _vw(r.views, '조회수', 'f' + r.id) + '</div>' +
            '<h1>' + _esc(r.title) + '</h1><div class="pcx-actions"><a class="pcx-btn primary" href="' + _esc(pdf) + '" target="_blank" rel="noopener"><i class="fa-solid fa-file-arrow-down"></i>PDF 받기</a>' +
            (/^https?:\/\//i.test(r.sourceUrl || '') ? '<a class="pcx-btn" href="' + _esc(r.sourceUrl) + '" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i>국립수산과학원 원문</a>' : '') + '</div>' +
            '<iframe class="pcn-pdf" title="' + _esc(r.title) + ' 미리보기" src="' + _esc(view) + '"></iframe></div>';
    }

    // ── 키보드 ───────────────────────────────────────────────────────────

    function _onKey(e) {
        if (!_on) return;
        var t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        if (e.key === '/' && !typing) { e.preventDefault(); _root.querySelector('#pcn-q').focus(); return; }
        if (e.key === 'Escape' && typing) { t.blur(); return; }
        if (typing) return;
        // 세로선에 초점이 있으면 ← → 는 목록 폭을 16px 씩(뉴스 날짜를 넘기지 않는다 — 시안 1)
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && t && t.hasAttribute && t.hasAttribute('data-split')) {
            e.preventDefault(); _setW(_clampW(_curW() + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP))); _saveW(_listW); return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            var items = _items(); if (!items.length) return;
            e.preventDefault();
            var i = items.findIndex(function (x) { return x.key === S.sel; });
            i = i < 0 ? 0 : Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
            _select(items[i].key, true);
        }
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && S.cat === 'news') {
            var j = D.newsDates.indexOf(S.newsDate) + (e.key === 'ArrowRight' ? 1 : -1);
            if (D.newsDates[j]) { e.preventDefault(); S.newsDate = D.newsDates[j]; S.sel = ''; _refresh(); }
        }
    }

    // ── 켜고 끄기 ─────────────────────────────────────────────────────────

    /**
     * 소식 화면을 띄운다.
     * @param {string} [cat] 'notice' | 'news' | 'fish' — 왼쪽 막대의 탭이 넘겨 준다(시안 2). 넘겨 주면 윗줄의 갈래 단추를 감추고 그 탭의 화면을 보인다.
     *   넘겨 주지 않으면(막대가 아직 「소식」 하나일 때) 전처럼 윗줄의 갈래 단추로 오간다.
     *   예: PcNews.show('notice') → 공지사항 탭 · 맨 위 글이 저절로 열림 / PcNews.show('news') · PcNews.show('fish') → 그 탭 · 읽는 칸은 빈 안내(눌러야 열림)
     */
    function show(cat) {
        if (!document.body.classList.contains('pc-mode')) return;
        if (!_built) _build();
        _tabbed = cat === 'notice' || cat === 'news' || cat === 'fish';
        _root.classList.toggle('tabbed', _tabbed);
        if (_tabbed && cat !== S.cat) { S.cat = cat; S.sel = ''; S.q = ''; _root.querySelector('#pcn-q').value = ''; }      // 탭을 옮기면 고른 글 · 검색어를 비운다
        _on = true; _tabAtShow = document.body.getAttribute('data-active-tab') || '';
        document.body.classList.add('pcx-news-on');
        if (_wantW) _setW(_clampW(_wantW));      // 맞춰 둔 목록 폭 — 화면이 보인 바로 뒤에 넣는다(가려져 있는 동안 창 크기가 바뀌었어도 지금 창에 맞게)
        _refresh();
        if (window.PcShell) window.PcShell.sync();
    }
    function hide() {
        if (!_on) return;
        _on = false;
        document.body.classList.remove('pcx-news-on');
        // 다른 탭으로 가면 틀어 둔 영상을 멈춘다 — 틀을 같은 모양의 새 틀로 갈아 끼운다(앱 promo.js 가 글을 닫을 때 주소를 다시 넣는 것과 같은 뜻.
        //   주소만 다시 넣으면 화면에 안 보이는 동안에는 새로 불리지 않아 소리가 남을 수 있어, 틀째로 바꾼다). 돌아오면 처음 모습의 영상이 있다
        [].forEach.call(_root.querySelectorAll('iframe.pcn-video'), function (f) { f.parentNode.replaceChild(f.cloneNode(false), f); });
        if (window.PcShell) window.PcShell.sync();
    }
    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () {
            if (!_on) return;
            if (!document.body.classList.contains('pc-mode') || (document.body.getAttribute('data-active-tab') || '') !== _tabAtShow) hide();
        }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-active-tab'] });
    });

    // cat() — 지금 보이는 갈래('news' | 'notice' | 'fish'). 막대가 어느 탭에 불을 켤지 물을 때 쓴다
    window.PcNews = { show: show, hide: hide, isOn: function () { return _on; }, cat: function () { return S.cat; } };
})();
