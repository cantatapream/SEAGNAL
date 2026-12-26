/**
 * ============================================================================
 * 파일명: js/promo.js
 * 역할: 홍보 게시판 (렌더링, 검색, 파일첨부, 관리자 편집)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : image_compress.js(compressImageToJpeg/blobToDataURL), markdown_import.js(noticeMarkdown.toHtml — 마크다운 불러오기), promo_comment5.js(loadPromoComments), admin.js(showUnifiedLoginModal·adminAuthenticated), admin/pagination_helper.js
 *  - 서버 API      : /api/promo(/*) — 글은 ?lite=1(사진은 /api/promo/:id/img/:n 따로) · 고치기는 /api/promo/:id/full (2026-11-29), /api/boards, /api/comments/counts, /api/reactions(/counts), /api/upload, /api/upload-file
 *  - 마크업        : index2.html #promo-list(-pagination), #promo-detail-modal, #promo-editor-modal, #promo-attachment-list 등 (#promo-tabs-container 알약 필터는 2026-11-21 없앰 — renderPromoTabs 는 그 칸이 없으면 아무것도 안 한다)
 *  - 뉴스·공지·어황(2026-11-21): updateNewBadges 가 공지 24시간 새 글 여부를 notice/hub/notice_hub.js(window.NoticeHub.setNoticeNew)로 넘긴다 — 하단 탭 N 은 그쪽이 단다
 *  - 시작 화면(2026-12-26): hideSplash 가 js/splash/splash_water.js(window.SplashWater.finish)에 끝내기를 맡긴다 — 물이 차올랐다 걷힌 뒤 #splash-screen 을 떼어 낸다
 *  - 나를 쓰는 곳  : 자체 초기화 및 탭/검색 시 renderPromoPosts 호출; admin_trigger.js·댓글 파일들이 promo 전역·상세보기 참조
 * ============================================================================
 *
 * [설명]
 * - renderPromoPosts(): 홍보 게시판 목록 렌더링
 * - handleFileUpload(): 파일 업로드 처리
 * - renderAttachmentList(): 첨부파일 목록
 * - DOMContentLoaded #2: 스플래시 화면, 관리자 트리거, 네이티브 앱 감지
 *
 * [로딩 순서] 12번째 (admin_trigger.js 이후)
 * ============================================================================
 */

// ============================================================================
// [신규] 홍보정보 게시판 기능
// ============================================================================

// 전역 변수
let promoQuillEditor = null;
let currentEditingPromoId = null;
let currentAttachments = []; // [New] 현재 편집 중인 게시글의 첨부파일 목록
let promoEditorFormat = null; // 'md' = 마크다운으로 불러온 글 — 저장 때 format 으로 보내고, 보기·편집기에 단계별 간격·크기(style.css .promo-md)를 건다(2026-10-20)

/** 마크다운 글이면 단계별 간격·글자 크기(style.css .promo-md)를 켠다. 예: setPromoMd(el, 'md') @param {Element} el @param {string|null} format @returns {void} [연계] ← openPromoDetail·openPromoEditor·importPromoMarkdown */
function setPromoMd(el, format) { if (el) el.classList.toggle('promo-md', format === 'md'); }
/**
 * 유튜브 쇼츠 주소를 게시글 안에서 재생되는 주소(embed)로 바꾼다. 쇼츠가 아니면 그대로 돌려준다.
 * 예: 'https://www.youtube.com/shorts/abcDEF12345?si=x' → 'https://www.youtube.com/embed/abcDEF12345?showinfo=0'
 *     'https://www.youtube.com/watch?v=…' → 그대로(이 주소는 Quill 이 이미 embed 로 바꿔 준다)
 * @param {string} url - 편집기 「동영상」 버튼에 넣은 주소
 * @returns {string}
 * [연계] ← registerPromoVideoFormat(PromoVideo.sanitize) — 「동영상」 버튼으로 넣는 iframe 주소를 정할 때
 * [왜] 2026-11-19: Quill 1.3.6 은 watch·youtu.be 주소만 embed 로 바꾸고 쇼츠 주소는 그대로 넣는다.
 *      유튜브는 쇼츠 주소를 다른 사이트 안에서 띄우는 것을 막아(x-frame-options: SAMEORIGIN) 빈 칸이 됐다.
 */
function promoYoutubeEmbedUrl(url) {
    const m = String(url || '').trim().match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]+)/);
    return m ? 'https://www.youtube.com/embed/' + m[1] + '?showinfo=0' : url;
}

/**
 * 편집기 「동영상」(필름 모양) 버튼이 쓰는 형식을 쇼츠 주소도 재생되게 바꿔 등록한다(한 번만).
 * 예: openPromoEditor 가 new Quill 직전에 부른다 → 이후 쇼츠 주소를 넣어도 재생 화면이 들어간다
 * @returns {void}
 * [연계] ← openPromoEditor(Quill 초기화 직전) / → promoYoutubeEmbedUrl · Quill.import('formats/video')
 *        Quill 의 Video.create 가 src 를 정할 때 sanitize 를 부르므로 그 자리에서 바꾼다.
 */
function registerPromoVideoFormat() {
    if (registerPromoVideoFormat.done || typeof Quill === 'undefined') return;
    const BaseVideo = Quill.import('formats/video');
    class PromoVideo extends BaseVideo {
        static sanitize(url) { return super.sanitize(promoYoutubeEmbedUrl(url)); }
    }
    Quill.register(PromoVideo, true);
    registerPromoVideoFormat.done = true;
}
/**
 * 링크 주소를 고친다 — 앞뒤 공백을 지우고, 「naver.com」처럼 주소 형식(https:// 등)이 없으면 https:// 를 붙인다.
 * 예: ' naver.com ' → 'https://naver.com' · 'https://a.kr/x' → 그대로 · 'mailto:a@b.kr' → 그대로 · '' → ''
 * @param {string} url  @returns {string}
 * [연계] ← enablePromoLinkWithoutSelection(선택 없이 넣는 링크)
 * [왜] 형식이 없으면 브라우저가 우리 서버 안의 주소(seagnal-server.fly.dev/naver.com)로 읽는다.
 */
function promoNormalizeLinkUrl(url) {
    const u = String(url || '').trim();
    if (!u) return '';
    return /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : 'https://' + u;
}

/**
 * 사슬 모양 「링크」 버튼을 **글자를 선택하지 않고 눌러도** 주소 입력 팝업이 뜨게 한다.
 * 예: 커서만 둔 채 링크 버튼 → 팝업에 'naver.com' 입력 → 저장 → 본문에 「https://naver.com」 링크 글자가 들어간다
 *     글자를 선택하고 누르면 → 종전과 같이 그 글자에 링크를 건다(Quill 원본 동작)
 * @param {object} quill - 게시글 편집기(Quill) 객체
 * @returns {void}
 * [연계] ← openPromoEditor(편집기를 처음 만들 때 한 번) / → promoNormalizeLinkUrl · quill.theme.tooltip(Quill snow 의 주소 팝업)
 * [왜] 2026-11-19 사용자 지적: Quill 1.3.6 snow 의 링크 버튼은 선택이 없으면 아무 반응도 하지 않아 고장처럼 보였다.
 *      팝업은 원본 것을 그대로 쓰고(edit('link')), 「저장」 때 선택이 없던 경우만 주소를 링크 글자로 넣는다.
 */
function enablePromoLinkWithoutSelection(quill) {
    const tooltip = quill.theme && quill.theme.tooltip;
    if (!tooltip) return;
    let insertAt = null;   // 선택 없이 링크 버튼을 눌렀을 때의 커서 자리(이 값이 있을 때만 아래 save 가 끼어든다)
    const originalHandler = quill.getModule('toolbar').handlers.link;
    quill.getModule('toolbar').addHandler('link', function (value) {
        const range = quill.getSelection(true);
        if (value && range && range.length === 0) {
            insertAt = range.index;
            tooltip.edit('link', '');
            return;
        }
        insertAt = null;
        originalHandler.call(this, value);   // 선택이 있으면 원본 그대로
    });
    const originalSave = tooltip.save.bind(tooltip);
    tooltip.save = function () {
        if (insertAt !== null && !this.linkRange && this.root.getAttribute('data-mode') === 'link') {
            const at = insertAt, url = promoNormalizeLinkUrl(this.textbox.value);
            insertAt = null;
            if (url) {
                quill.insertText(at, url, 'link', url, 'user');
                quill.setSelection(at + url.length, 0, 'user');
            }
            this.textbox.value = '';
            this.hide();
            return;
        }
        insertAt = null;
        originalSave();
    };
}

let _boardsCache = []; // 게시판 목록 캐시
let _commentCounts = {}; // 게시글별 댓글 수 캐시 { "postId": count }
let _reactionCounts = {}; // 게시글별 리액션 수 캐시 { "postId": { heartCount, thumbsCount, wowCount } }

// [New] 첨부파일 목록 렌더링
function renderAttachmentList() {
    const listEl = document.getElementById('promo-attachment-list');
    if (!listEl) return;

    if (currentAttachments.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; color:#64748b; font-size:0.85rem; padding:10px;">첨부된 파일이 없습니다</div>';
        return;
    }

    listEl.innerHTML = currentAttachments.map((file, idx) => `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:rgba(255,255,255,0.05); border-radius:6px; border:1px solid rgba(255,255,255,0.1);">
            <div style="display:flex; align-items:center; gap:8px; overflow:hidden;">
                <i class="fa-solid ${getFileIcon(file.originalName)}" style="color:#4fc3f7;"></i>
                <span style="font-size:0.85rem; color:#e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${file.originalName}</span>
                <span style="font-size:0.75rem; color:#64748b;">(${formatFileSize(file.size || 0)})</span>
            </div>
            <button onclick="removeAttachment(${idx})" style="background:rgba(239,68,68,0.2); border:none; color:#f87171; width:24px; height:24px; border-radius:4px; cursor:pointer; font-size:0.8rem;">
                <i class="fa-solid fa-times"></i>
            </button>
        </div>
    `).join('');
}

// [New] 파일 아이콘 결정
function getFileIcon(filename) {
    const ext = (filename || '').split('.').pop().toLowerCase();
    const icons = {
        'xlsx': 'fa-file-excel', 'xls': 'fa-file-excel',
        'hwp': 'fa-file-lines',
        'pdf': 'fa-file-pdf',
        'doc': 'fa-file-word', 'docx': 'fa-file-word',
        'ppt': 'fa-file-powerpoint', 'pptx': 'fa-file-powerpoint',
        'zip': 'fa-file-zipper', 'rar': 'fa-file-zipper'
    };
    return icons[ext] || 'fa-file';
}

// [New] 파일 크기 포맷
function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

// [New] 첨부파일 제거
window.removeAttachment = function (index) {
    currentAttachments.splice(index, 1);
    renderAttachmentList();
};

// [New] 파일 업로드 핸들러
async function handleFileUpload(files) {
    const statusEl = document.getElementById('promo-file-upload-status');
    if (statusEl) statusEl.style.display = 'block';

    for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);

        try {
            const res = await fetch(CONFIG.API_BASE + '/api/upload-file', {
                method: 'POST',
                body: formData
            });
            const data = await res.json();

            if (data.success || data.url) {
                currentAttachments.push({
                    url: data.url,
                    filename: data.filename,
                    originalName: data.originalName || file.name,
                    size: data.size || file.size,
                    type: data.type || file.type
                });
            } else {
                alert('파일 업로드 실패: ' + (data.error || '알 수 없는 오류'));
            }
        } catch (e) {
            // console.error('파일 업로드 오류:', e);
            alert('파일 업로드 중 오류가 발생했습니다.');
        }
    }

    if (statusEl) statusEl.style.display = 'none';
    renderAttachmentList();
}

// 1. 게시글 목록 불러오기
async function loadPromoPosts() {
    const container = document.getElementById('promo-list');
    if (!container) return;

    // 로딩 스피너 표시 — 보이는 목록이 있으면 그대로 두고 새 목록이 오면 바꾼다(탭에 들어올 때마다 목록 → 빈 화면 → 목록으로 깜빡이던 것, 2026-12-26)
    if (!container.querySelector('.promo-item')) container.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 0; color: #94a3b8;">
            <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 2rem; color: #38bdf8; margin-bottom: 15px;"></i>
            <div style="font-size: 0.95rem;">게시글을 불러오는 중입니다...</div>
        </div>
    `;

    try {
        // 게시판 목록, 게시글, 댓글 수, 리액션 수를 병렬 로드
        const [promoRes, boardsRes, countsRes, reactionsRes] = await Promise.all([
            fetch(CONFIG.API_BASE + '/api/promo?lite=1'),   // 목록은 제목·날짜 등만(본문·사진 제외 — 2026-11-28, 본문은 글을 열 때 받는다)
            fetch(CONFIG.API_BASE + '/api/boards'),
            fetch(CONFIG.API_BASE + '/api/comments/counts'),
            fetch(CONFIG.API_BASE + '/api/reactions/counts')
        ]);
        if (!promoRes.ok) throw new Error('API 오류');
        const posts = await promoRes.json();
        const boards = await boardsRes.json();
        _commentCounts = countsRes.ok ? await countsRes.json() : {};
        _reactionCounts = reactionsRes.ok ? await reactionsRes.json() : {};

        // 게시판 캐시 업데이트 및 탭 렌더링
        _boardsCache = boards || [];
        renderPromoTabs(_boardsCache);

        updateNewBadges(posts); // [New] 뱃지 업데이트
        renderPromoPosts(posts);
    } catch (e) {
        // console.error('게시글 로드 실패:', e);
        container.innerHTML = `
            <div class="promo-empty">
                <i class="fa-solid fa-clipboard-list"></i>
                <p>게시글을 불러올 수 없습니다.</p>
            </div>
        `;
    }
}

// 게시판 탭 버튼 동적 렌더링
function renderPromoTabs(boards) {
    const tabsContainer = document.getElementById('promo-tabs-container');
    if (!tabsContainer) return;

    // "전체" 버튼은 항상 유지, 나머지는 동적 생성
    let html = `<button class="promo-tab-btn ${currentPromoCategory === 'ALL' ? 'active' : ''}" onclick="filterPromo('ALL')">전체</button>`;
    boards.forEach(board => {
        html += `<button class="promo-tab-btn ${currentPromoCategory === board.id ? 'active' : ''}" onclick="filterPromo('${board.id}')">${board.name}</button>`;
    });
    tabsContainer.innerHTML = html;
}

/**
 * 게시글 시각 글자를 한국 시각으로 읽는다(휴대폰 시간대와 무관하게).
 * 예: promoKstMs('2026.11.21 08:00') → 2026-11-20T23:00Z 의 ms · '2026. 11. 21. 오후 3:05' 도 읽는다 · 못 읽으면 NaN
 * 왜: 서버 createdAt 은 한국 시각 글자다. new Date() 로 읽으면 휴대폰 현지 시각으로 해석돼, 한국보다 서쪽 시간대(예: 베트남 시각 휴대폰)에서는
 *     새 공지가 「미래 글」로 보여 N 이 안 붙고 「처음 칸」 규칙(24시간 안 공지면 공지사항부터)이 틀렸다(별도 에이전트 검토 2026-11-21, 실행으로 재현).
 * @param {string} str @returns {number}
 * [연계] ← updateNewBadges · renderPromoPosts(목록 N) · notice/hub/notice_hub.js hasRecent(window.promoKstMs)
 */
function promoKstMs(str) {
    const m = String(str || '').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D+?(?:(오전|오후)\s*)?(\d{1,2}):(\d{2})/);
    if (!m) return NaN;
    let h = +m[5];
    if (m[4] === '오후' && h !== 12) h += 12;
    if (m[4] === '오전' && h === 12) h = 0;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], h - 9, +m[6]);
}
window.promoKstMs = promoKstMs;

// 24시간 이내 새 게시글 체크 및 뱃지 표시
function updateNewBadges(posts) {
    // 뉴스·공지·어황 탭(2026-11-21): 공지가 없을 때도 「새 글 없음」을 알려야 처음 칸(오늘의 뉴스)이 바로 정해진다
    if (!posts || posts.length === 0) { if (window.NoticeHub) window.NoticeHub.setNoticeNew(false); return; }

    const now = new Date();
    const ONE_DAY = 24 * 60 * 60 * 1000; // 24시간 (ms)

    // 카테고리별 새 글 유무 상태 (동적 게시판 지원)
    const hasNew = { 'ALL': false };
    _boardsCache.forEach(b => { hasNew[b.id] = false; });

    posts.forEach(post => {
        let postDateStr = post.createdAt;
        if (!postDateStr) return;

        const postMs = promoKstMs(postDateStr);   // 한국 시각으로(휴대폰 시간대와 무관 — 2026-11-21)

        if (!isNaN(postMs)) {
            const diff = now.getTime() - postMs;
            if (diff >= 0 && diff < ONE_DAY) {
                hasNew['ALL'] = true;
                if (hasNew.hasOwnProperty(post.category)) {
                    hasNew[post.category] = true;
                }
            }
        }
    });

    // 1. 메인 탭 뱃지 — 뉴스·공지·어황 탭(2026-11-21)부터는 notice/hub/notice_hub.js 가 세 칸(뉴스·공지·어황)을 합쳐 단다.
    //    여기서는 공지 24시간 새 글 여부만 넘긴다(그 값으로 「처음 보일 칸」도 정한다 — 사용자 「최근 1일 내 공지사항이 있다면 공지사항 부터」).
    const mainTabBtn = window.NoticeHub ? null : document.querySelector('.main-tabs .tab-btn[data-target="promo-section"]');
    if (window.NoticeHub) window.NoticeHub.setNoticeNew(!!hasNew['ALL']);
    if (mainTabBtn) {
        const existingBadge = mainTabBtn.querySelector('.new-badge');
        if (existingBadge) existingBadge.remove();

        if (hasNew['ALL']) {
            const badge = document.createElement('span');
            badge.className = 'new-badge';
            badge.textContent = 'N';
            // [버튼 내부에 .tab-btn-label 이 있으면 그 안쪽에 인라인 삽입]
            //  index2 하단 메인탭은 아이콘+라벨 2단(flex column) 구조라, 뱃지를
            //  버튼 직접 자식으로 append 하면 3번째 자식으로 세로 추가되어
            //  탭 높이가 증가 → 하단 잘림 발생. 라벨 span 안으로 넣으면 라벨
            //  텍스트 옆에 인라인으로 붙어 탭 높이가 변하지 않음.
            //  index1 은 라벨 span 이 없는 단순 텍스트 버튼 → 기존 경로 유지.
            const labelEl = mainTabBtn.querySelector('.tab-btn-label');
            if (labelEl) {
                labelEl.appendChild(badge);
            } else {
                mainTabBtn.appendChild(badge);
            }
        }
    }

    // 2. 카테고리 필터 버튼 뱃지 업데이트 (동적 게시판 지원)
    const categoryBtns = document.querySelectorAll('.promo-tabs .promo-tab-btn');
    // 순서: 전체(0), 그 다음은 _boardsCache 순서대로
    const mapping = ['ALL', ..._boardsCache.map(b => b.id)];

    categoryBtns.forEach((btn, index) => {
        if (index >= mapping.length) return;
        const category = mapping[index];

        const existingBadge = btn.querySelector('.new-badge');
        if (existingBadge) existingBadge.remove();

        if (hasNew[category]) {
            const badge = document.createElement('span');
            badge.className = 'new-badge';
            badge.textContent = 'N';
            btn.appendChild(badge);
        }
    });
}

// 2. 게시글 목록 렌더링
let allPromoPosts = []; // 전체 게시글 원본 데이터 저장
let currentPromoCategory = 'ALL'; // 현재 선택된 카테고리
let currentSearchKeyword = ''; // 현재 검색어
const PROMO_ITEMS_PER_PAGE = 10; // 페이지당 게시글 수
let currentPromoPage = 1; // 현재 페이지

/**
 * 홍보 게시글 목록을 화면에 렌더링.
 *
 * [입력] posts (선택) — 처음 로드 시 전역 allPromoPosts 에 저장.
 *        후속 호출(필터/검색/페이지 변경) 에서는 인자 없이 호출하여
 *        기존 allPromoPosts 를 재사용.
 *
 * [필터링/검색]
 *   - 카테고리 필터
 *   - 검색어 (currentSearchKeyword)
 *   - 페이지네이션 (PROMO_ITEMS_PER_PAGE 단위)
 *
 * [연계] currentPromoPage / currentSearchKeyword / 카테고리 필터 변경 시
 *        이 함수를 다시 호출하여 화면 갱신.
 *
 * @param {Array<Object>=} posts - 게시글 배열 (최초 1회만 전달)
 */
function renderPromoPosts(posts) {
    // 렌더링 시 전역 변수 업데이트 (최초 로드 시)
    if (posts) allPromoPosts = posts;

    // 필터링 및 검색 로직 적용
    let displayPosts = allPromoPosts.filter(post => {
        // 1. 카테고리 필터
        if (currentPromoCategory !== 'ALL' && post.category !== currentPromoCategory) return false;
        // 2. 검색 필터 — 제목만(사용자 확정 2026-11-28 「검색은 제목만」: 목록이 본문을 받지 않게 됐다)
        if (currentSearchKeyword) {
            const keyword = currentSearchKeyword.toLowerCase();
            return (post.title || '').toLowerCase().includes(keyword);
        }
        return true;
    });

    // 정렬 로직: 중요(Pinned) 게시글 상단 고정, 그 외는 최신순
    displayPosts.sort((a, b) => {
        // 둘 다 Pinned이면 날짜 비교
        if (a.isPinned && b.isPinned) return new Date(b.createdAt) - new Date(a.createdAt);
        // a만 Pinned이면 a가 먼저
        if (a.isPinned) return -1;
        // b만 Pinned이면 b가 먼저
        if (b.isPinned) return 1;
        // 둘 다 아니면 날짜 비교 (최신순)
        return new Date(b.createdAt) - new Date(a.createdAt);
    });

    // [추가] 페이지네이션 로직 적용
    const totalItems = displayPosts.length;
    const totalPages = Math.ceil(totalItems / PROMO_ITEMS_PER_PAGE);

    // 페이지 범위 보정
    if (currentPromoPage < 1) currentPromoPage = 1;
    if (currentPromoPage > totalPages && totalPages > 0) currentPromoPage = totalPages;

    const startIndex = (currentPromoPage - 1) * PROMO_ITEMS_PER_PAGE;
    const endIndex = startIndex + PROMO_ITEMS_PER_PAGE;
    const paginatedPosts = displayPosts.slice(startIndex, endIndex);

    const container = document.getElementById('promo-list');
    const paginationContainer = document.getElementById('promo-pagination'); // [추가]
    if (!container) return;

    if (!paginatedPosts || paginatedPosts.length === 0) {
        container.innerHTML = `
            <div class="promo-empty">
                <i class="fa-solid fa-clipboard-list"></i>
                <p>조건에 맞는 게시글이 없습니다.</p>
            </div>
        `;
        if (paginationContainer) paginationContainer.innerHTML = ''; // 빈 목록이면 페이지네이션 숨김
        return;
    }

    // 날짜 포맷 헬퍼 (함수 내부 이동: "yyyy.MM.dd HH:mm" 형태)
    function formatPromoDate(dateStr) {
        if (!dateStr) return '';
        const match = dateStr.match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(오전|오후)\s*(\d{1,2}):(\d{2})/);
        if (match) {
            const [, year, month, day, ampm, hour, minute] = match;
            let h = parseInt(hour);
            if (ampm === '오후' && h !== 12) h += 12;
            if (ampm === '오전' && h === 12) h = 0;
            return `${year}.${month.padStart(2, '0')}.${day.padStart(2, '0')} ${String(h).padStart(2, '0')}:${minute}`;
        }
        // 기본적으로 날짜 형식이 이미 "YYYY.MM.DD HH:mm"으로 오는지 확인
        // 만약 서버에서 "YYYY.MM.DD HH:mm"으로 준다면 그대로 사용
        return dateStr;
    }

    // 카테고리 뱃지 생성 헬퍼 (동적 게시판 지원)
    function getCategoryBadge(category, isPinned) {
        if (currentPromoCategory !== 'ALL') return ''; // 개별 탭에서는 표시 X

        const board = _boardsCache.find(b => b.id === category);
        if (board) {
            const color = board.badgeColor || '#94a3b8';
            return `<span class="promo-badge" style="background:${_hexToRgba(color, 0.1)}; color:${color}; border:1px solid ${_hexToRgba(color, 0.6)}; box-shadow:0 0 8px ${_hexToRgba(color, 0.4)};">${board.badgeText}</span>`;
        }

        // 매칭되는 게시판이 없는 경우 (기본 회색)
        return `<span class="promo-badge promo-badge-gray">${category || '기타'}</span>`;
    }

    // 색상 변환 헬퍼 (프론트용)
    function _hexToRgba(hex, alpha) {
        if (!hex) return `rgba(148,163,184,${alpha})`;
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        return `rgba(${r},${g},${b},${alpha})`;
    }

    const now = new Date();
    const ONE_DAY = 24 * 60 * 60 * 1000;

    container.innerHTML = paginatedPosts.map(post => {
        const isPinnedClass = post.isPinned ? 'pinned-post' : '';
        const badgeHtml = getCategoryBadge(post.category, post.isPinned);
        const pinIcon = post.isPinned ? '<i class="fa-solid fa-thumbtack" style="color:#ff5252; margin-right:4px;"></i>' : '';

        // [New] 24시간 이내 새 글 뱃지 (리스트용)
        let newBadgeHtml = '';
        if (post.createdAt) {
            const pMs = promoKstMs(post.createdAt);   // 한국 시각으로(휴대폰 시간대와 무관 — 2026-11-21)
            if (!isNaN(pMs) && (now.getTime() - pMs) >= 0 && (now.getTime() - pMs) < ONE_DAY) {
                newBadgeHtml = '<span class="new-badge" style="vertical-align: middle; margin-left: 6px;">N</span>';
            }
        }

        // 카테고리 미지정 데이터 보정
        const category = post.category || 'PROMO';

        const commentCount = _commentCounts[String(post.id)] || 0;
        const commentCountHtml = '<span class="promo-item-comment-count">[' + commentCount + ']</span>';

        const rc = _reactionCounts[String(post.id)] || { heartCount: 0, thumbsCount: 0, wowCount: 0 };
        const reactionHtml = `<span class="promo-item-reactions">`
            + `<span class="promo-item-reaction-chip">❤️ ${rc.heartCount}</span>`
            + `<span class="promo-item-reaction-chip">👍 ${rc.thumbsCount}</span>`
            + `<span class="promo-item-reaction-chip">😮 ${rc.wowCount}</span>`
            + `</span>`;

        return `
        <div class="promo-item ${isPinnedClass}" onclick="openPromoDetail(${post.id})">
            <div class="promo-item-title">
                ${badgeHtml}
                ${pinIcon}
                ${escapeHtml(post.title)}${newBadgeHtml}${commentCountHtml}
            </div>
            <div class="promo-item-meta nhub-right">
                ${reactionHtml}
                <span class="promo-item-views"><i class="fa-regular fa-eye"></i> ${post.views || 0}</span>
                <span class="promo-item-date">${formatPromoDate(post.createdAt)}</span>
            </div>
        </div>
        `;
    }).join('');

    renderPagination(totalPages); // [추가] 페이지네이션 버튼 렌더링
}

// [추가] 페이지네이션 UI 렌더링 함수
function renderPagination(totalPages) {
    const container = document.getElementById('promo-pagination');
    if (!container) return;

    if (totalPages <= 1) {
        container.innerHTML = '';
        return;
    }

    let html = '';

    // 이전 버튼
    if (currentPromoPage > 1) {
        html += `<button class="pagination-btn" onclick="changePromoPage(${currentPromoPage - 1})"><i class="fa-solid fa-chevron-left"></i></button>`;
    }

    // 페이지 번호 (최대 5개 표시 예시: 1 2 3 4 5)
    // 간단하게 구현: 전체 다 보여주되 너무 많으면 스크롤 등 (여기서는 전체 표시하되 스타일로 조정)
    // 혹은 현재 페이지 주변만 표시하는 로직 추가 가능
    for (let i = 1; i <= totalPages; i++) {
        if (i === currentPromoPage) {
            html += `<button class="pagination-btn active">${i}</button>`;
        } else {
            html += `<button class="pagination-btn" onclick="changePromoPage(${i})">${i}</button>`;
        }
    }

    // 다음 버튼
    if (currentPromoPage < totalPages) {
        html += `<button class="pagination-btn" onclick="changePromoPage(${currentPromoPage + 1})"><i class="fa-solid fa-chevron-right"></i></button>`;
    }

    container.innerHTML = html;
}

// [추가] 페이지 변경 핸들러
window.changePromoPage = function (page) {
    currentPromoPage = page;
    renderPromoPosts();
    // 페이지 이동 시 목록 상단으로 스크롤은 선택 사항 (필요 시 구현)
    // document.getElementById('promo-list').scrollIntoView({ behavior: 'smooth' });
};

// 2-1. 카테고리 필터링 함수 (동적 게시판 지원)
window.filterPromo = function (category) {
    currentPromoCategory = category;
    currentPromoPage = 1;

    // 탭 UI 업데이트: onclick에서 전달된 카테고리 ID로 매칭
    document.querySelectorAll('.promo-tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    // 전체 탭 또는 동적 게시판 탭 활성화
    const btns = document.querySelectorAll('.promo-tab-btn');
    const mapping = ['ALL', ..._boardsCache.map(b => b.id)];
    const idx = mapping.indexOf(category);
    if (idx >= 0 && btns[idx]) btns[idx].classList.add('active');

    renderPromoPosts();
};

// 2-2. 검색 함수
window.searchPromo = function () {
    const input = document.getElementById('promo-search-input');
    if (input) {
        currentSearchKeyword = input.value.trim();
        currentPromoPage = 1;
        renderPromoPosts();
    }
}

// 3. 게시글 상세 보기 열기
/**
 * 게시글을 받는 동안 화면 가운데에 도는 표시를 띄우고(창은 글이 오면 연다), 그 사이 다른 곳을 눌리지 않게 막는다.
 * 예: promoOpenSpinner(true) → 가운데 스피너 · promoOpenSpinner(false) → 지움
 * @param {boolean} on [연계] ← openPromoDetail · style.css .promo-open-spinner
 * [왜] 2026-11-29 사용자 「게시글을 눌렀을 때 게시글 창이 켜질때까지 가운데 로딩스피너가 돌다가 게시글이 로딩되면 켜지도록」 — 종전엔 받는 동안 아무 표시가 없었다.
 */
function promoOpenSpinner(on) {
    let el = document.getElementById('promo-open-spinner');
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'promo-open-spinner'; el.className = 'promo-open-spinner'; el.setAttribute('role', 'status'); el.setAttribute('aria-label', '게시글을 불러오는 중');
    el.innerHTML = '<div class="box"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i></div>';
    document.body.appendChild(el);
}

/**
 * 본문 사진 자리를 사진이 올 때까지 그 크기만큼 회색 자리(스켈레톤)로 보인다 — 오면 바로 사진.
 * 서버가 사진에 가로·세로(width·height)를 적어 보내므로(?lite=1) 자리가 실제 사진 크기와 같다. 크기를 모르는 바깥 주소 사진은 16:9 자리.
 * 예: <img data-pimg="0" width="720" height="378"> → 자리 720:378 비율로 회색이 반짝이다가 사진
 * @param {HTMLElement} contentEl [연계] ← openPromoDetail · style.css .pimg-wait
 * [왜] 2026-11-29 사용자 「사진 그 크기만큼의 영역은 스켈레톤으로 표시되다 로딩되면 바로 표출 … 텍스트는 먼저 나오고」(종전: 크기와 상관없는 150px 상자 + 「이미지를 불러오는 중입니다...」)
 */
function promoImageSkeletons(contentEl) {
    contentEl.querySelectorAll('img').forEach((img) => {
        if (img.complete && img.naturalWidth) return;   // 이미 받아 둔 사진
        img.classList.add('pimg-wait');
        if (!img.getAttribute('width') || !img.getAttribute('height')) img.classList.add('pimg-nosize');
        const done = () => img.classList.remove('pimg-wait', 'pimg-nosize');
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', () => {
            img.classList.remove('pimg-wait'); img.classList.add('pimg-fail');
            console.warn('[게시판] 본문 사진을 못 받음:', img.getAttribute('src'));
        }, { once: true });
    });
}

let promoOpening = 0;   // 지금 받는 중인 차례 — 받는 사이 다른 글을 누르면 나중에 누른 글만 연다(창을 닫아도 차례를 넘겨 늦게 온 글이 열리지 않게)
const PROMO_OPEN_TIMEOUT_MS = 15000;   // 이만큼 지나도 글이 안 오면 그만두고 알린다 — 가운데 표시가 화면을 덮고 있으니 망이 멈추면 앱 전체가 막힌다(검토 지적 2026-11-29)
window.openPromoDetail = async function (postId) {
    const modal = document.getElementById('promo-detail-modal');
    if (!modal) return;
    const my = ++promoOpening;
    promoOpenSpinner(true);
    // 뉴스·공지·어황 탭(2026-11-21): 공지 팝업의 「게시글로 이동」·딥링크로 글을 열면 아래 칸도 공지사항으로(닫았을 때 뉴스가 보이지 않게 — 검토 지적)
    if (window.NoticeHub && typeof window.NoticeHub.pick === 'function') window.NoticeHub.pick('notice');

    try {
        // 상세 조회 API 호출 (조회수 자동 증가)
        // 관리자 기기이면 ?admin=true를 붙여서 하루 1회만 조회수 증가하도록 함
        const isAdmin = localStorage.getItem('seagnal_admin_mode') === 'true';
        // lite=1: 본문 속 사진(base64)을 「사진 주소 + 크기」로 바꿔 글자만 먼저 받는다(서버 services/promo_images.js — 글 하나 최대 1.3MB → 수 KB)
        const promoUrl = CONFIG.API_BASE + '/api/promo/' + postId + '?lite=1' + (isAdmin ? '&admin=true' : '');
        const ctl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctl ? setTimeout(() => ctl.abort(), PROMO_OPEN_TIMEOUT_MS) : null;
        let res;
        try { res = await fetch(promoUrl, ctl ? { signal: ctl.signal } : undefined); } finally { if (timer) clearTimeout(timer); }
        if (my !== promoOpening) return;   // 받는 사이 다른 글을 눌렀거나 창을 닫았다(뒤로가기)
        if (!res.ok) {
            promoOpenSpinner(false);
            alert('게시글을 불러올 수 없습니다.');
            return;
        }
        const post = await res.json();
        if (my !== promoOpening) return;
        // 사진 주소는 서버 기준(/api/promo/…)으로 온다 — 앱이 다른 주소에서 열려도 서버로 가게 붙인다
        if (CONFIG.API_BASE) post.content = String(post.content || '').replace(/src="\/api\/promo\//g, 'src="' + CONFIG.API_BASE + '/api/promo/');

        // 목록의 조회수는 받은 글의 값으로 그 줄만 고친다(2026-11-28 — 종전에는 글을 열 때마다 목록 전체를 다시 받았다)
        const listed = allPromoPosts.find(p => String(p.id) === String(post.id));
        if (listed) { listed.views = post.views; renderPromoPosts(); }

        document.getElementById('promo-detail-title').textContent = post.title;
        document.getElementById('promo-detail-date').textContent = post.createdAt;
        document.getElementById('promo-detail-views').textContent = post.views || 0;

        // 리액션 영역 삽입 (날짜/조회수 행 다음)
        _initPromoReactions(post.id);

        const contentEl = document.getElementById('promo-detail-content');
        contentEl.innerHTML = post.content;
        setPromoMd(contentEl, post.format);   // 마크다운 글만 단계별 간격·크기

        // [New] 첨부파일 표시 (전용 컨테이너 사용 및 극소형 레이아웃)
        const attachmentContainer = document.getElementById('promo-detail-attachments');
        if (attachmentContainer) {
            attachmentContainer.innerHTML = ''; // 초기화
            if (post.attachments && post.attachments.length > 0) {
                const attachmentHtml = `
                    <div style="margin: 5px 15px 15px; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 8px; border: 1px solid rgba(255,255,255,0.05); max-width: 400px;">
                        <div style="font-size: 0.75rem; color: #64748b; margin-bottom: 8px; display: flex; align-items: center; gap: 5px;">
                            <i class="fa-solid fa-paperclip"></i>
                            <span style="font-weight: 600;">첨부파일 (${post.attachments.length})</span>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            ${post.attachments.map(file => `
                                <a href="${file.url}" download="${file.originalName}" target="_blank" 
                                   style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(255,255,255,0.03); border-radius: 6px; text-decoration: none; border: 1px solid rgba(255,255,255,0.05); transition: background 0.2s;">
                                    <i class="fa-solid ${getFileIcon(file.originalName)}" style="color: #4fc3f7; font-size: 1rem;"></i>
                                    <div style="flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 15px;">
                                        <span style="font-size: 0.85rem; color: #e2e8f0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${file.originalName}</span>
                                        <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                                            <span style="font-size: 0.75rem; color: #64748b;">${formatFileSize(file.size || 0)}</span>
                                            <i class="fa-solid fa-download" style="color: #4fc3f7; font-size: 0.85rem;"></i>
                                        </div>
                                    </div>
                                </a>
                            `).join('')}
                        </div>
                    </div>
                `;
                attachmentContainer.innerHTML = attachmentHtml;
            }
        }


        promoImageSkeletons(contentEl);   // 사진 자리는 그 크기만큼 스켈레톤 → 오면 바로 사진(글자는 먼저)

        promoOpenSpinner(false);
        modal.classList.remove('hidden');
        bindPromoDetailKeyboardFit();   // 댓글 입력 때 키보드가 떠도 창이 보이는 화면 안에 들어오게(2026-11-19)
        // 몸통(본문·댓글)만 스크롤된다 — 다른 글을 열면 맨 위부터(2026-11-19, 제목 머리·댓글 입력칸은 고정)
        const scrollEl = document.getElementById('promo-detail-scroll');
        if (scrollEl) scrollEl.scrollTop = 0;
        // 마크다운 글: 줄 끝 2~3글자 넘침을 그 줄 글자 간격으로 맞춘다(shared/ui/text_fit.js — 칸이 보인 뒤에 재야 해서 여기,
        //   글꼴이 늦게 오거나 폭이 바뀌면 그 파일이 다시 맞춘다). 편집기 칸에는 걸지 않는다.
        if (post.format === 'md' && window.textFit) window.textFit(contentEl, 'p, li, h2, h3, blockquote');

        // 댓글 섹션 렌더링: promo_comment.js의 함수 호출
        // allowComments 여부와 관계없이 loadPromoComments가 내부에서 판단하여 표시
        if (typeof loadPromoComments === 'function') {
            loadPromoComments(post.id, post.allowComments || false);
        }
    } catch (e) {
        console.warn('[게시판] 게시글 열기 실패:', e && e.message);
        if (my === promoOpening) { promoOpenSpinner(false); alert('게시글을 불러올 수 없습니다.'); }
    }
};

/**
 * 게시글 상세 창을 **지금 실제로 보이는 화면**(visualViewport — 키보드를 뺀 나머지) 안에 맞춘다.
 * 예: 댓글 입력창을 눌러 키보드가 화면 아래 절반을 덮으면 → 창이 위 절반 안에 들어가고, 제목(머리)·댓글 입력(발)은
 *     그대로 보이며 가운데 본문 칸만 줄어든다. 키보드가 내려가면 원래대로.
 * @returns {void}
 * [연계] ← bindPromoDetailKeyboardFit(visualViewport resize·scroll) / style.css #promo-detail-modal.promo-kb-open
 * [왜] 2026-11-19 사용자 지적: 댓글 입력창을 누르면 머리가 위로 밀려 올라가고 본문이 휴대폰 상태표시줄 밑까지 넘어갔다.
 *      키보드가 뜨면 이 앱의 웹 화면은 「보이는 화면」만 줄고 전체 화면 크기는 그대로라, 화면 전체 기준으로 가운데 놓인 창이
 *      키보드 뒤로 들어가고 브라우저가 입력창을 보이려고 화면을 위로 밀었다. AI 챗봇 채팅 창(ai_chat.js fitChat)과 같은 방식.
 */
function fitPromoDetailToViewport() {
    const modal = document.getElementById('promo-detail-modal');
    const vv = window.visualViewport;
    if (!modal || !vv) return;
    modal.style.top = vv.offsetTop + 'px';
    modal.style.height = vv.height + 'px';
    // 키보드가 떠 있으면(보이는 높이가 전체보다 100px 넘게 작음) 아래 여백을 줄여 댓글 입력이 키보드 바로 위에 붙게 한다
    modal.classList.toggle('promo-kb-open', window.innerHeight - vv.height > 100);
}

/** 상세 창이 열려 있는 동안 키보드(보이는 화면 크기·위치 변화)를 따라가게 한다. 두 번 불러도 한 번만 건다.
 * 예: openPromoDetail 끝에서 부른다 → 댓글 입력창을 누르면 fitPromoDetailToViewport 가 돈다
 * @returns {void}
 * [연계] ← openPromoDetail / → fitPromoDetailToViewport · 해제는 unbindPromoDetailKeyboardFit(closePromoDetail) */
function bindPromoDetailKeyboardFit() {
    const vv = window.visualViewport;
    if (!vv || bindPromoDetailKeyboardFit.on) return;
    bindPromoDetailKeyboardFit.on = true;
    vv.addEventListener('resize', fitPromoDetailToViewport);
    vv.addEventListener('scroll', fitPromoDetailToViewport);
    fitPromoDetailToViewport();
}

/** 키보드 따라가기를 끄고 창 위치를 원래(style.css 의 .modal — 화면 전체)로 되돌린다.
 * 예: closePromoDetail 이 부른다
 * @returns {void}
 * [연계] ← closePromoDetail / ↔ bindPromoDetailKeyboardFit */
function unbindPromoDetailKeyboardFit() {
    const vv = window.visualViewport;
    if (vv && bindPromoDetailKeyboardFit.on) {
        vv.removeEventListener('resize', fitPromoDetailToViewport);
        vv.removeEventListener('scroll', fitPromoDetailToViewport);
    }
    bindPromoDetailKeyboardFit.on = false;
    const modal = document.getElementById('promo-detail-modal');
    if (modal) { modal.style.top = ''; modal.style.height = ''; modal.classList.remove('promo-kb-open'); }
}

// 4. 게시글 상세 보기 닫기 (YouTube 영상 정지 포함)
window.closePromoDetail = function () {
    const modal = document.getElementById('promo-detail-modal');
    unbindPromoDetailKeyboardFit();
    // 받는 중에 닫으면(뒤로가기 — core/backbutton.js 가 열기 직후 PopupStack 에 넣는다) 가운데 표시를 지우고 차례를 넘겨, 늦게 온 글이 저절로 열리지 않게(검토 지적 2026-11-29)
    promoOpening++; promoOpenSpinner(false);
    if (modal) {
        // YouTube iframe 정지 (src 초기화로 영상 중단)
        const iframes = modal.querySelectorAll('iframe');
        iframes.forEach(iframe => {
            const src = iframe.src;
            iframe.src = ''; // 먼저 비우고
            iframe.src = src; // 다시 설정 (재생 중단됨)
        });
        modal.classList.add('hidden');
        // [New] 첨부파일 영역 초기화
        const attachmentContainer = document.getElementById('promo-detail-attachments');
        if (attachmentContainer) attachmentContainer.innerHTML = '';
        // 댓글 섹션 초기화
        const commentsContainer = document.getElementById('promo-detail-comments');
        if (commentsContainer) commentsContainer.innerHTML = '';
        // 리액션 영역 초기화
        const reactionsWrap = document.getElementById('promo-detail-reactions');
        if (reactionsWrap) reactionsWrap.innerHTML = '';
        // 아래 고정 댓글 입력칸·가이드라인 단추도 비운다(다음 글에서 다시 그린다 — 2026-11-19 index2.html 로 옮김)
        ['comment-input-area', 'comment-guideline-slot'].forEach((id) => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
    }
};

// 5. HTML 이스케이프 (XSS 방지)
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ============================================================================
// [관리자] 홍보 게시판 관리 기능
// ============================================================================
// 통합 관리자(unified-admin-modal) > "게시판 관리" 탭 > "게시글 관리" 서브탭에서
// 사용. 별도 오렌지 팝업(showPromoManagementModal) 은 제거됨.

/**
 * 마크다운(.md) 파일을 읽어 편집기 본문에 채운다 — 저장은 하지 않는다(관리자가 눈으로 보고 고친 뒤 [저장], 사용자 결정 2026-10-20).
 * 제목 칸이 비어 있으면 파일 맨 처음 「# 제목」을 제목으로. 본문이 이미 있으면 바꿀지 먼저 묻는다. 넣지 못한 사진·크기 초과는 알린다.
 * 예: importPromoMarkdown(File('2026-10-20_패치노트.md')) → 제목 「10월 패치노트」 + 본문(글·사진) 채움
 * @param {File} file - .md 파일 @returns {Promise<void>}
 * [연계] ← openPromoEditor [마크다운 파일 불러오기] / → markdown_import.js window.noticeMarkdown.toHtml · Quill clipboard.dangerouslyPasteHTML · 저장 한도 5MB(server_config express.json)
 */
async function importPromoMarkdown(file) {
    if (!window.noticeMarkdown || !promoQuillEditor) { alert('마크다운 불러오기를 준비하지 못했습니다. 새로고침 후 다시 시도해 주세요.'); return; }
    const text = await file.text();
    const r = window.noticeMarkdown.toHtml(text);
    if (!r.html) { alert('파일에서 본문을 찾지 못했습니다.'); return; }
    if (promoQuillEditor.getText().trim() && !confirm('지금 본문을 마크다운 파일 내용으로 바꿀까요?')) return;
    promoQuillEditor.clipboard.dangerouslyPasteHTML(r.html);
    promoEditorFormat = 'md'; setPromoMd(promoQuillEditor.root, 'md');   // 저장 때 format:'md' — 게시판에서 단계별 간격·크기
    const titleEl = document.getElementById('promo-editor-title');
    if (titleEl && !titleEl.value.trim() && r.title) titleEl.value = r.title;
    const notes = [];
    if (r.warnings.length) notes.push('넣지 못한 사진 ' + r.warnings.length + '장:\n- ' + r.warnings.join('\n- '));
    if (promoQuillEditor.root.innerHTML.length > 4.5 * 1024 * 1024) notes.push('본문이 4.5MB 를 넘어 저장이 안 될 수 있습니다(한도 5MB) — 사진을 줄여 주세요.');
    if (notes.length) alert(notes.join('\n\n'));
}

// 8. 새 글 작성 에디터 열기
window.openPromoEditor = async function (editData = null) {
    // 기존 모달 닫기
    const adminModal = document.getElementById('admin-modal');
    if (adminModal) adminModal.classList.add('hidden');
    const unifiedModal = document.getElementById('unified-admin-modal');
    if (unifiedModal) unifiedModal.style.display = 'none'; // 편집 중에는 잠깐 숨김

    currentEditingPromoId = editData ? editData.id : null;

    // 에디터 모달 생성
    let editorModal = document.getElementById('promo-editor-modal');
    if (!editorModal) {
        const html = `
            <div id="promo-editor-modal" class="modal">
                <div class="modal-content promo-editor-modal-content">
                    <div class="modal-header">
                        <h3 id="promo-editor-header-title"><i class="fa-solid fa-pen-to-square"></i> 새 글 작성</h3>
                        <!-- 댓글 허용 여부 토글: 관리자가 게시글 작성/수정 시 댓글 기능 on/off 결정 -->
                        <label id="promo-editor-comment-toggle-wrap" style="display:flex; align-items:center; gap:6px; cursor:pointer; padding:4px 10px; background:rgba(79,195,247,0.1); border:1px solid rgba(79,195,247,0.3); border-radius:20px; margin-right:8px; white-space:nowrap;">
                            <i class="fa-solid fa-comment-dots" style="color:#4fc3f7; font-size:0.85rem;"></i>
                            <span style="font-size:0.8rem; color:#4fc3f7; font-weight:600;">댓글 허용</span>
                            <div class="comment-toggle-switch">
                                <input type="checkbox" id="promo-editor-allow-comments" style="display:none;">
                                <span class="comment-toggle-slider"></span>
                            </div>
                        </label>
                        <button class="modal-close" onclick="closePromoEditor()">&times;</button>
                    </div>
                    <div class="promo-editor-body">
                        <div style="display:flex; gap:10px; margin-bottom:15px;">
                            <select id="promo-editor-category" style="flex:1; padding:12px; background:#0f172a; border:1px solid rgba(255,255,255,0.1); border-radius:8px; color:#fff; font-size:1rem;">
                                <!-- 게시판 옵션은 동적으로 채워짐 -->
                            </select>
                            <label style="display:flex; align-items:center; gap:8px; padding:0 15px; background:rgba(255,82,82,0.1); border:1px solid rgba(255,82,82,0.3); border-radius:8px; cursor:pointer;">
                                <input type="checkbox" id="promo-editor-pinned">
                                <span style="font-size:0.9rem; color:#ff8a80; font-weight:600;"><i class="fa-solid fa-thumbtack"></i> 상단 고정</span>
                            </label>
                        </div>
                        <input type="text" id="promo-editor-title" class="promo-editor-title-input" placeholder="제목을 입력하세요">
                        <!-- 마크다운(.md) 불러오기 — 글·사진만 편집기에 채운다(바로 저장하지 않음). 규칙: 저장소 NOTICE.md · markdown_import.js -->
                        <div style="display:flex; justify-content:flex-end; margin:-6px 0 8px;">
                            <label style="cursor:pointer; padding:6px 12px; background:rgba(255,171,64,0.12); border:1px solid rgba(255,171,64,0.4); border-radius:6px; font-size:0.8rem; color:#ffab40;">
                                <i class="fa-brands fa-markdown" style="margin-right:4px;"></i>마크다운 파일 불러오기
                                <input type="file" id="promo-md-input" style="display:none;" accept=".md,.markdown,text/markdown,text/plain">
                            </label>
                        </div>
                        <div id="promo-quill-editor"></div>
                        <!-- 이미지 업로드 진행률 표시 -->
                        <div id="promo-upload-progress" style="display:none; margin-top:10px; background:rgba(255,255,255,0.1); border-radius:4px; overflow:hidden; position:relative; height:24px; border:1px solid rgba(255,255,255,0.2);">
                            <div id="promo-upload-bar" style="width:0%; height:100%; background:linear-gradient(90deg, #4caf50, #8bc34a); transition:width 0.1s linear;"></div>
                            <div id="promo-upload-text" style="position:absolute; top:0; left:0; width:100%; height:100%; display:flex; align-items:center; justify-content:center; font-size:0.85rem; color:#fff; font-weight:600; text-shadow:0 1px 2px rgba(0,0,0,0.5);">0%</div>
                        </div>
                        <!-- [New] 첨부파일 영역 -->
                        <div id="promo-attachment-section" style="margin-top:15px; padding:15px; background:rgba(0,0,0,0.2); border-radius:8px; border:1px dashed rgba(255,255,255,0.2);">
                            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
                                <span style="font-size:0.9rem; color:#94a3b8;"><i class="fa-solid fa-paperclip" style="margin-right:6px;"></i>첨부파일</span>
                                <label style="cursor:pointer; padding:6px 12px; background:rgba(79,195,247,0.2); border:1px solid rgba(79,195,247,0.4); border-radius:6px; font-size:0.8rem; color:#4fc3f7;">
                                    <i class="fa-solid fa-plus" style="margin-right:4px;"></i>파일 추가
                                    <input type="file" id="promo-file-input" style="display:none;" multiple accept=".xlsx,.xls,.hwp,.pdf,.doc,.docx,.ppt,.pptx,.zip">
                                </label>
                            </div>
                            <div id="promo-attachment-list" style="display:flex; flex-direction:column; gap:8px;">
                                <!-- 첨부된 파일 목록이 여기에 표시됨 -->
                            </div>
                            <div id="promo-file-upload-status" style="display:none; margin-top:10px; padding:8px; background:rgba(255,255,255,0.05); border-radius:4px; font-size:0.85rem; color:#aaa; text-align:center;">
                                <i class="fa-solid fa-spinner fa-spin"></i> 파일 업로드 중...
                            </div>
                        </div>
                    </div>
                    <div class="promo-editor-footer">
                        <button class="promo-btn-cancel" onclick="closePromoEditor()">취소</button>
                        <button class="promo-btn-save" onclick="savePromoPost()"><i class="fa-solid fa-check"></i> 저장</button>
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', html);
        editorModal = document.getElementById('promo-editor-modal');
        document.getElementById('promo-md-input').addEventListener('change', function () { const f = this.files && this.files[0]; this.value = ''; if (f) importPromoMarkdown(f); });
    }

    editorModal.classList.remove('hidden');

    // 댓글 허용 토글 슬라이더 인터랙션 등록 (promo_comment5.js)
    if (typeof initCommentToggleListener === 'function') {
        setTimeout(initCommentToggleListener, 0);
    }

    // Quill 에디터 초기화 (한 번만)
    if (!promoQuillEditor) {
        registerPromoVideoFormat();   // 「동영상」 버튼에 쇼츠 주소를 넣어도 재생되게(2026-11-19)
        promoQuillEditor = new Quill('#promo-quill-editor', {
            theme: 'snow',
            placeholder: '내용을 입력하세요...',
            modules: {
                toolbar: [
                    [{ 'header': [1, 2, 3, false] }],
                    ['bold', 'italic', 'underline', 'strike'],
                    [{ 'color': [] }, { 'background': [] }],
                    [{ 'align': [] }],
                    [{ 'list': 'ordered' }, { 'list': 'bullet' }],
                    ['link', 'image', 'video'],
                    ['clean']
                ]
            }
        });

        // ═══════════════════════════════════════════════════════════════
        // [자동 이미지 압축] paste / drop / 이미지 파일 선택 시 이미지를
        //   JPEG 500KB 이하로 자동 축소하여 본문 크기를 제어한다.
        //   Base64 인라인 방식은 유지(본문 HTML 안에 data:image/jpeg 삽입).
        //   js/image_compress.js 의 compressImageToJpeg / blobToDataURL 사용.
        //   서버 body limit(5MB) 범위 내에서 게시글당 수 장 이미지 허용.
        // ═══════════════════════════════════════════════════════════════

        // 공통 유틸: 이미지 파일/블롭 → 압축 → 에디터 커서 위치에 삽입
        async function _insertCompressedImage(file) {
            try {
                if (!window.compressImageToJpeg || !window.blobToDataURL) {
                    // 압축 유틸이 로드되지 않은 경우 원본 삽입 (fallback)
                    const dataUrl = await new Promise((r) => {
                        const fr = new FileReader();
                        fr.onload = () => r(fr.result);
                        fr.readAsDataURL(file);
                    });
                    const range = promoQuillEditor.getSelection(true);
                    promoQuillEditor.insertEmbed(range.index, 'image', dataUrl);
                    return;
                }
                const blob = await window.compressImageToJpeg(file, {
                    maxWidth: 1600,
                    targetBytes: 500 * 1024,
                    minQuality: 0.5,
                    initialQuality: 0.85
                });
                const dataUrl = await window.blobToDataURL(blob);
                const range = promoQuillEditor.getSelection(true) || { index: promoQuillEditor.getLength() };
                promoQuillEditor.insertEmbed(range.index, 'image', dataUrl);
                promoQuillEditor.setSelection(range.index + 1, 0);
            } catch (err) {
                alert('이미지 삽입 실패: ' + (err && err.message ? err.message : '알 수 없는 오류'));
            }
        }

        // (a) 클립보드 붙여넣기(paste) 훅: Quill Clipboard matcher
        //     이미지 타입이 있으면 기본 동작(Delta 변환)을 막고 자체 삽입.
        const editorRoot = promoQuillEditor.root;
        editorRoot.addEventListener('paste', function (e) {
            const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
            if (!items) return;
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (it.kind === 'file' && it.type && it.type.indexOf('image/') === 0) {
                    const file = it.getAsFile();
                    if (file) {
                        e.preventDefault();
                        _insertCompressedImage(file);
                        return;
                    }
                }
            }
            // 이미지 아니면 기본 동작 유지 (텍스트/HTML 붙여넣기)
        });

        // (b) 드래그 드롭 훅
        editorRoot.addEventListener('drop', function (e) {
            if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
            const file = e.dataTransfer.files[0];
            if (!file.type || file.type.indexOf('image/') !== 0) return;
            e.preventDefault();
            _insertCompressedImage(file);
        });

        // (c) 툴바 이미지 버튼 핸들러:
        //     종전에는 /api/upload 로 파일 업로드 후 URL 삽입.
        //     사용자 요구(500KB 이하 자동 압축 + base64 인라인) 에 맞춰 동일
        //     _insertCompressedImage 경로로 통일 → 붙여넣기/드롭/버튼 전부
        //     같은 압축·삽입 로직 사용.
        promoQuillEditor.getModule('toolbar').addHandler('image', function () {
            const input = document.createElement('input');
            input.setAttribute('type', 'file');
            input.setAttribute('accept', 'image/*');
            input.click();

            input.onchange = async () => {
                const file = input.files[0];
                if (!file) return;
                await _insertCompressedImage(file);
            };
        });

        // 링크 버튼: 글자를 선택하지 않고 눌러도 주소 입력 팝업이 뜨게(2026-11-19)
        enablePromoLinkWithoutSelection(promoQuillEditor);

        // [참고] 아래는 이전 /api/upload 경로 (미사용).
        //        향후 이미지를 URL 참조 방식으로 재전환할 때 복원.
        if (false) {
            promoQuillEditor.getModule('toolbar').addHandler('__unused_legacy_image_upload', function () {
                const input = document.createElement('input');
                input.setAttribute('type', 'file');
                input.setAttribute('accept', 'image/*');
                input.click();

                input.onchange = async () => {
                    const file = input.files[0];
                    if (!file) return;

                    const formData = new FormData();
                    formData.append('file', file);

                // Progress Bar 요소
                const progressContainer = document.getElementById('promo-upload-progress');
                const progressBar = document.getElementById('promo-upload-bar');
                const progressText = document.getElementById('promo-upload-text');

                progressContainer.style.display = 'block';
                progressBar.style.width = '0%';
                progressText.innerText = '준비 중...';

                // XHR 사용 (진행률 추적)
                const xhr = new XMLHttpRequest();
                xhr.open('POST', CONFIG.API_BASE + '/api/upload', true);

                xhr.upload.onprogress = function (e) {
                    if (e.lengthComputable) {
                        const percentComplete = Math.floor((e.loaded / e.total) * 100);
                        progressBar.style.width = percentComplete + '%';
                        progressText.innerText = `이미지 업로드 중: ${percentComplete}%`;
                    }
                };

                xhr.onload = function () {
                    if (xhr.status === 200) {
                        const data = JSON.parse(xhr.responseText);
                        if (data.url) {
                            const range = promoQuillEditor.getSelection(true);
                            promoQuillEditor.insertEmbed(range.index, 'image', data.url);
                        }
                    } else {
                        // console.error('업로드 실패:', xhr.statusText);
                        alert('이미지 업로드에 실패했습니다.');
                    }
                    // 완료 후 숨김 (잠시 후)
                    setTimeout(() => {
                        progressContainer.style.display = 'none';
                    }, 500);
                };

                xhr.onerror = function () {
                    // console.error('업로드 네트워크 오류');
                    alert('이미지 업로드 중 네트워크 오류가 발생했습니다.');
                    progressContainer.style.display = 'none';
                };

                xhr.send(formData);
            };
        });
        } // end if (false) — legacy upload 경로
    }

    // 카테고리 드롭다운 동적 채우기
    const categorySelect = document.getElementById('promo-editor-category');
    if (categorySelect) {
        try {
            const bRes = await fetch(CONFIG.API_BASE + '/api/boards');
            const boards = await bRes.json();
            categorySelect.innerHTML = boards.map(b =>
                `<option value="${b.id}">${b.name}</option>`
            ).join('');
        } catch (e) {
            // 게시판 로드 실패 시 캐시 사용
            if (_boardsCache.length > 0) {
                categorySelect.innerHTML = _boardsCache.map(b =>
                    `<option value="${b.id}">${b.name}</option>`
                ).join('');
            }
        }
    }

    // 수정 모드라면 기존 데이터 채우기
    document.getElementById('promo-editor-header-title').innerHTML = editData
        ? '<i class="fa-solid fa-pen-to-square"></i> 글 수정'
        : '<i class="fa-solid fa-pen-to-square"></i> 새 글 작성';
    document.getElementById('promo-editor-title').value = editData ? editData.title : '';
    document.getElementById('promo-editor-category').value = editData ? (editData.category || (_boardsCache[0] && _boardsCache[0].id) || 'PROMO') : (_boardsCache[0] && _boardsCache[0].id) || 'PROMO';
    document.getElementById('promo-editor-pinned').checked = editData ? (editData.isPinned || false) : false;
    // 댓글 허용 토글: 수정 시 기존 설정값 반영, 신규 시 기본 false
    const allowCommentsInput = document.getElementById('promo-editor-allow-comments');
    if (allowCommentsInput) {
        allowCommentsInput.checked = editData ? (editData.allowComments || false) : false;
        // 토글 슬라이더 시각적 상태 업데이트
        const slider = allowCommentsInput.nextElementSibling;
        if (slider) slider.style.background = allowCommentsInput.checked ? '#4fc3f7' : 'rgba(255,255,255,0.15)';
    }
    promoQuillEditor.root.innerHTML = editData ? editData.content : '';
    promoEditorFormat = editData && editData.format === 'md' ? 'md' : null; setPromoMd(promoQuillEditor.root, promoEditorFormat);

    // [New] 첨부파일 초기화
    currentAttachments = editData && editData.attachments ? [...editData.attachments] : [];
    renderAttachmentList();

    // [New] 파일 선택 이벤트 핸들러 등록
    const fileInput = document.getElementById('promo-file-input');
    if (fileInput) {
        fileInput.value = ''; // 초기화
        fileInput.onchange = (e) => {
            if (e.target.files && e.target.files.length > 0) {
                handleFileUpload(e.target.files);
            }
        };
    }
};

window.closePromoEditor = function () {
    const modal = document.getElementById('promo-editor-modal');
    if (modal) modal.classList.add('hidden');
    const unifiedModal = document.getElementById('unified-admin-modal');
    if (unifiedModal) unifiedModal.style.display = 'flex'; // 다시 표시
    currentEditingPromoId = null;
};

// 9. 게시글 저장
window.savePromoPost = async function () {
    const title = document.getElementById('promo-editor-title').value.trim();
    const content = promoQuillEditor.root.innerHTML;

    if (!title) {
        alert('제목을 입력해주세요.');
        return;
    }
    if (!content || content === '<p><br></p>') {
        alert('내용을 입력해주세요.');
        return;
    }

    const category = document.getElementById('promo-editor-category').value;
    const isPinned = document.getElementById('promo-editor-pinned').checked;
    // 댓글 허용 여부: 에디터 팝업의 토글 체크박스 상태 읽기
    const allowCommentsEl = document.getElementById('promo-editor-allow-comments');
    const allowComments = allowCommentsEl ? allowCommentsEl.checked : false;

    const postData = {
        title: title,
        content: content,
        category: category,
        isPinned: isPinned,
        allowComments: allowComments,  // 댓글 허용 여부
        attachments: currentAttachments, // [New] 첨부파일 배열
        format: promoEditorFormat || undefined   // 'md' = 마크다운 글(단계별 간격·크기)
    };
    if (currentEditingPromoId) {
        postData.id = currentEditingPromoId;
    }

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/promo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(postData)
        });
        const result = await res.json();

        if (result.success) {
            alert(currentEditingPromoId ? '게시글이 수정되었습니다.' : '게시글이 등록되었습니다.');
            closePromoEditor();
            loadPromoPosts(); // 목록 새로고침
            // (A) 통합 관리자 게시글 관리 탭이 열려있다면 캐시 무효화 + 1페이지로 리셋
            if (window.__postMgmt && typeof window.__postMgmt.invalidateCache === 'function') {
                window.__postMgmt.invalidateCache();
            }
            if (typeof loadUnifiedPromoList === 'function') {
                // 모듈-로컬 _postMgmtPage 는 외부 접근 불가 → onchange 와 같은 패턴으로
                // 검색/필터 변경 후 호출 시점에도 page 가 1로 보정되도록 helper 의 첫 진입에서
                // 검사하지만, 명시적으로도 리셋: filter 셀렉터 변경과 동일하게 통보.
                if (window.__postMgmt && typeof window.__postMgmt.resetPage === 'function') {
                    window.__postMgmt.resetPage();
                }
                loadUnifiedPromoList();
            }
        } else if (res.status === 401) {
            // 관리자 로그인(서버 열쇠)이 없거나 만료 — 저장은 관리자만(routes/content.js, 2026-12-06). 편집기는 닫지 않는다(쓰던 글 그대로).
            //   배포 전부터 켜 둔 앱(메모리의 옛 admin.js 는 열쇠를 안 붙인다)에서도 날 수 있다 → 「앱을 닫았다 다시 열기」도 함께 알린다.
            alert('관리자 확인이 되지 않아 저장하지 못했습니다(로그인 만료 또는 앱이 방금 업데이트됨).\n쓰던 글은 그대로 있습니다. 본문을 복사해 둔 뒤, 앱을 닫았다 다시 열고 관리자 로그인을 한 다음 저장해 주세요.');
        } else {
            alert('저장 실패: ' + (result.error || '알 수 없는 오류'));
        }
    } catch (e) {
        // console.error('저장 오류:', e);
        alert('서버 오류로 저장에 실패했습니다.');
    }
};

// 10. 게시글 수정 (에디터 열기)
window.editPromoPost = async function (postId) {
    try {
        // 원본 본문(사진 포함) 한 글만 받는다 — 종전엔 목록 전체(본문째 9.5MB)를 받아 찾았다(2026-11-29). 조회수는 안 올린다.
        const res = await fetch(CONFIG.API_BASE + '/api/promo/' + encodeURIComponent(postId) + '/full');
        const post = res.ok ? await res.json() : null;
        if (post && post.content != null) {
            openPromoEditor(post);
        } else {
            alert('게시글을 찾을 수 없습니다.');
        }
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **[수정] 을 눌러도 아무 일이 안 일어난다** —
        //   「게시글을 찾을 수 없습니다」 알림조차 안 뜬다.
        console.warn('[게시판] 수정할 글 불러오기 실패 — 눌러도 아무 일이 안 일어난다:', e && e.message);
    }
};

// 11. 게시글 삭제
window.deletePromoPost = async function (postId) {
    if (!confirm('정말로 이 게시글을 삭제하시겠습니까?')) return;

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/promo/' + postId, {
            method: 'DELETE'
        });
        const result = await res.json();

        if (result.success) {
            alert('삭제되었습니다.');
            // (A) 통합 관리자 게시글 관리 탭 캐시 무효화 후 재로드
            if (window.__postMgmt && typeof window.__postMgmt.invalidateCache === 'function') {
                window.__postMgmt.invalidateCache();
            }
            if (typeof loadUnifiedPromoList === 'function') loadUnifiedPromoList();
            loadPromoPosts();
        } else {
            alert('삭제 실패: ' + (result.error || '알 수 없는 오류'));
        }
    } catch (e) {
        // console.error('삭제 오류:', e);
        alert('서버 오류로 삭제에 실패했습니다.');
    }
};

// ============================================================================
// 리액션 기능 (❤️ 하트 / 👍 따봉 / 😮 놀람)
// ============================================================================

/**
 * 게시글 상세 모달에 리액션 버튼을 초기화하고 현재 상태를 표시한다.
 * @param {string|number} postId - 게시글 ID
 */
async function _initPromoReactions(postId) {
    const wrap = document.getElementById('promo-detail-reactions');
    if (!wrap) return;

    const deviceId = localStorage.getItem('seagnal_device_id') || '';

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/reactions'
            + '?postId=' + encodeURIComponent(postId)
            + '&deviceId=' + encodeURIComponent(deviceId));
        const data = res.ok ? await res.json() : { heartCount: 0, thumbsCount: 0, wowCount: 0, myReaction: null };
        _renderReactions(wrap, postId, data);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **반응 수가 전부 0 으로** 그려진다 — 「아무도 안 눌렀다」와 같아 보인다.
        console.warn('[게시판] 반응 조회 실패 — 전부 0 으로 그린다:', e && e.message);
        _renderReactions(wrap, postId, { heartCount: 0, thumbsCount: 0, wowCount: 0, myReaction: null });
    }
}

/**
 * 게시글 하단 리액션(❤️👍😮) 버튼 영역을 렌더링.
 *
 * [입력 data]
 *   - heartCount/thumbsCount/wowCount : 각 종류별 카운트
 *   - myReaction : 사용자의 현재 리액션 ('heart'|'thumbs'|'wow'|null)
 *
 * [동작]
 *   - 각 버튼에 active 클래스로 사용자가 누른 것 강조
 *   - 클릭 시 toggleReaction(postId, type) 호출 → 서버 갱신 후 다시 _renderReactions 호출
 *
 * [연계] toggleReaction (전역) — 버튼 onclick 핸들러
 *
 * @param {HTMLElement} wrap - 리액션이 들어갈 wrapper div
 * @param {number} postId
 * @param {Object} data
 */
function _renderReactions(wrap, postId, data) {
    const { heartCount, thumbsCount, wowCount, myReaction } = data;

    const btn = (type, emoji, count) => {
        const active = myReaction === type ? ' reaction-btn-active' : '';
        return `<button class="reaction-btn${active}" onclick="toggleReaction(${postId}, '${type}')" data-type="${type}">
            <span class="reaction-emoji">${emoji}</span>
            <span class="reaction-count">${count}</span>
        </button>`;
    };

    wrap.innerHTML = `<div class="promo-reactions">
        ${btn('heart', '❤️', heartCount)}
        ${btn('thumbs', '👍', thumbsCount)}
        ${btn('wow', '😮', wowCount)}
    </div>`;
}

window.toggleReaction = async function(postId, type) {
    const deviceId = localStorage.getItem('seagnal_device_id') || '';
    if (!deviceId) return;

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/reactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ postId: String(postId), deviceId, type })
        });
        if (!res.ok) return;
        const data = await res.json();
        const wrap = document.getElementById('promo-detail-reactions');
        if (wrap) _renderReactions(wrap, postId, data);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). **누른 반응이 화면에 안 반영된다** — 안 눌린 것처럼 보인다.
        console.warn('[게시판] 반응 새로고침 실패 — 누른 것이 화면에 안 보인다:', e && e.message);
    }
};

// 12. 탭 전환 시 게시글 로드 및 관리자 인증 (15회 클릭)
document.addEventListener('DOMContentLoaded', async function () {
    // [New] 네이티브 스플래시(=검정화면) 종료 -> 웹 스플래시 시작
    if (window.hideNativeSplash) {
        // 약간의 딜레이를 주어 흰색 플래시를 완전히 방지할 수도 있음
        setTimeout(() => window.hideNativeSplash(), 100);
    }

    let unifiedAdminClickCount = 0;
    let unifiedAdminClickTimer = null;

    // [New] Capacitor 네이티브 환경 감지 (앱 접속 시 스플래시 스킵)
    const isNativeApp = window.Capacitor && window.Capacitor.isNativePlatform();

    // ── 스플래시 화면 제거 ──
    // [2026-12-26 새 시작 화면] 자료를 다 불러오면(fetchAllData 성공/실패) js/splash/splash_water.js 에
    // 「끝내도 된다」고 알린다(window.SplashWater.finish). 그쪽이 가운데 로고 선이 다 그려졌는지 보고
    // 물을 차올렸다가 걷은 뒤, 여기서 넘긴 함수로 시작 화면을 떼어 낸다.
    // 사용자 원문: 「100%가 되면 첫 빛 도중이라도 바로 물을 올리기」 · 「새판 3.8초가 좋겠다. 확정할게.」
    //
    // [대체 경로] 그 스크립트가 못 떴으면(window.SplashWater 없음 · active=false) 종전처럼 0.8초에 걸쳐 흐려지며 사라진다.
    // 아래 animReady 는 옛 글자 제목(.splash-title)의 등장 애니메이션을 기다리던 조건이다. 새 화면에는 그 요소가
    // 없어 곧바로 충족된다(로고가 다 그려질 때까지 기다리는 일은 splash_water.js 가 맡는다).
    //
    // [연계]
    // - js/splash/splash_water.js → window.SplashWater.finish(cb) · active
    // - index2.html → #splash-screen / splash.css → .fade-out(대체 경로)

    let dataReady = false;  // fetchAllData() 완료 여부
    let animReady = false;  // (옛 화면) 스플래시 애니메이션 완료 여부
    let splashHidden = false; // 중복 호출 방지 플래그

    // 스플래시 화면을 실제로 제거하는 함수
    const hideSplash = () => {
        const splash = document.getElementById('splash-screen');
        if (splash) {
            const removeSplash = () => {
                splash.remove();
                document.body.classList.remove('loading');
            };
            // 새 시작 화면: 물이 차올랐다 걷힌 뒤에 떼어 낸다
            if (window.SplashWater && window.SplashWater.active) {
                window.SplashWater.finish(removeSplash);
                return;
            }
            // 대체 경로: 자연스러운 페이드 아웃
            splash.classList.add('fade-out');
            setTimeout(removeSplash, 800); // splash.css의 transition 시간(0.8s)과 일치
        }
    };

    // 두 조건 모두 충족되었는지 확인하고, 충족되면 스플래시 제거
    const tryHideSplash = () => {
        if (dataReady && animReady && !splashHidden) {
            splashHidden = true;
            hideSplash();
        }
    };

    // (옛 화면) 스플래시 타이틀(.splash-title) 애니메이션 완료 감지 — 새 시작 화면에는 이 요소가 없어 else 로 간다
    const splashTitle = document.querySelector('.splash-title');
    if (splashTitle) {
        splashTitle.addEventListener('animationend', function onAnimEnd() {
            splashTitle.removeEventListener('animationend', onAnimEnd);
            animReady = true;
            tryHideSplash();
        });
    } else {
        // 스플래시 타이틀 요소가 없는 경우 (새 시작 화면 · 점검 모드로 스플래시 숨김)
        animReady = true;
    }

    // 안전장치: 3초 후에도 animationend가 발생하지 않으면 강제 완료 처리
    // (브라우저 호환성 문제나 CSS 로드 실패 등 예외 상황 대비)
    setTimeout(() => {
        if (!animReady) {
            animReady = true;
            tryHideSplash();
        }
    }, 3000);

    // 1. 데이터 로딩 대기
    try {
        await fetchAllData();
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). 앱은 뜨지만 **자료가 빈 채로** 뜬다 —
        //   「자료가 없다」와 「못 받았다」가 구분되지 않았다.
        console.warn('[게시판] 첫 자료 불러오기 실패 — 빈 화면으로 시작한다:', e && e.message);
    }

    // 2. 데이터 로딩 완료 → 조건 1 충족
    dataReady = true;
    tryHideSplash();

    // [New] 푸시 알림 파라미터 확인 및 팝업 표시
    // checkForPushPopup 제거됨 (fix_popup_logic.js 이관)

    // === [New] 헤더 15회 클릭 시 통합 관리자 센터 진입 ===
    const headerContent = document.querySelector('.header-content');
    if (headerContent) {
        headerContent.addEventListener('click', function (e) {
            // 사용자 클릭만 카운트
            const isUserClick = e.detail > 0 || e.isTrusted;
            if (!isUserClick) return;

            unifiedAdminClickCount++;
            clearTimeout(unifiedAdminClickTimer);
            unifiedAdminClickTimer = setTimeout(() => { unifiedAdminClickCount = 0; }, 3000);

            // 관리자 모드: 10회 클릭으로 비밀번호 없이 진입
            const isAdminMode = localStorage.getItem('seagnal_admin_mode') === 'true';
            const threshold = isAdminMode ? 10 : 15;

            if (unifiedAdminClickCount >= threshold) {
                unifiedAdminClickCount = 0;
                // ★2026-11-20 관리자 모드라도 서버 열쇠(로그인 토큰)가 없으면 비밀번호를 받는다 — 푸시 발송·발송 기록 삭제가
                //   관리자 확인을 받게 되어(routes/push.js), 열쇠 없이 들어가면 화면은 열려도 발송·삭제가 401 로 막힌다(독립 검토 A).
                //   getStoredAdminToken 은 admin.js(이 파일보다 뒤에 로드되지만 클릭 시점에는 있다)의 전역 함수.
                const hasServerKey = typeof getStoredAdminToken === 'function' && !!getStoredAdminToken();
                if (isAdminMode && hasServerKey) {
                    // 관리자 모드: 비밀번호 없이 바로 진입
                    adminAuthenticated.api = true;
                    adminAuthenticated.notice = true;
                    adminAuthenticated.promo = true;
                    adminAuthenticated.alert = true;
                    showUnifiedAdminModal('alert');
                } else {
                    // 일반 모드(또는 관리자 모드인데 서버 열쇠가 없음): 비밀번호 입력 필요
                    showUnifiedLoginModal('alert', '통합 관리자 인증', 'fa-user-shield');
                }
            }
        });
    }

    // 공지 탭을 누르면 목록을 받는 일은 switchMainTab(forecast/alerts/marine.js)이 한다 — 여기서도 받으면 탭 한 번에 두 번 받았다(2026-11-28 삭제).
});

