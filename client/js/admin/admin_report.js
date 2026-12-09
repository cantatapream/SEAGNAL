/**
 * ============================================================================
 * 파일명: js/admin/admin_report.js
 * 역할: 관리자 제보·신고 탭(하위탭 [관리자와 대화]·[댓글 신고]) + 사용자 차단 창 + 차단 관리 탭
 *       (옛 「기능 제보」 목록·상세·답변은 2026-12-08 「관리자와 대화」로 바뀌어 지웠다 — 대화 화면은 admin_chat.js)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : notice/comments/promo_comment1.js(_NICKNAME_ADJECTIVES/_NICKNAME_NOUNS 전역 재사용), admin/pagination_helper.js,
 *                    admin/admin_chat.js(renderAdminChatList — 관리자와 대화 패널)
 *  - 서버 API      : /api/admin-chat/pending-count, /api/comment-reports(/*), /api/blocks(/*), /api/comments/*, /api/admin/comment-author/:id
 *  - 마크업        : 이 파일이 그리는 #report-panel-chat(안은 admin_chat.js), #comment-report-list, #block-list, #block-user-modal 등
 *  - 나를 쓰는 곳  : admin.js ('제보 관리'/'차단 관리' 탭 → renderUnifiedReportContent/renderUnifiedBlockContent)
 *                    admin_chat.js (_reportDisplayName · _blockReportUser · _setAdminChatBadge/_refreshAdminChatBadge)
 * ============================================================================
 *
 * [설명]
 * - renderUnifiedReportContent(body): 제보·신고 탭 렌더링
 * - renderUnifiedBlockContent(body): 차단 관리 탭 렌더링
 *
 * [로딩 순서] admin_survey.js 이후 · admin_chat.js 보다 먼저
 * ============================================================================
 */

// XSS 방지용 이스케이프
function escapeHTML(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// 제보 작성자 표시명: 저장된 닉네임 우선, 없으면(구 제보) deviceId 로부터
// 결정론적 해양 닉네임 생성 (댓글과 동일한 단어 목록 — promo_comment1.js 전역 재사용)
// [연계] ← admin_chat.js _name (관리자와 대화 목록·대화방의 이름)
function _reportDisplayName(report) {
    if (report && report.nickname) return report.nickname;
    var adjs = (typeof _NICKNAME_ADJECTIVES !== 'undefined') ? _NICKNAME_ADJECTIVES
        : ['파란', '깊은', '맑은', '넓은', '잔잔한', '거센', '투명한', '청명한', '푸른', '고요한', '빛나는', '신비한', '용감한', '씩씩한', '빠른'];
    var nouns = (typeof _NICKNAME_NOUNS !== 'undefined') ? _NICKNAME_NOUNS
        : ['돌고래', '오징어', '해파리', '고래', '문어', '상어', '갈치', '참치', '가오리', '복어', '성게', '전복', '소라', '조개', '불가사리', '해마', '물개', '갈매기', '바닷가재', '대게'];
    var id = (report && report.deviceId) ? String(report.deviceId) : '';
    var h = 0;
    for (var i = 0; i < id.length; i++) { h = (h * 31 + id.charCodeAt(i)) >>> 0; }
    var adj = adjs[h % adjs.length];
    var noun = nouns[Math.floor(h / adjs.length) % nouns.length];
    var num = String(h % 1000).padStart(3, '0');
    return adj + noun + num;
}

/**
 * 제보 관리·차단 관리 탭이 같이 쓰는 단추·카드 모양을 한 번만 붙인다.
 * 예: _ensureReportAdminStyles() → <style id="report-admin-styles"> 가 없으면 head 에 붙인다.
 * @returns {void}
 * [연계] ← renderUnifiedReportContent · renderUnifiedBlockContent.
 *   종전에는 제보 관리 탭만 붙여서, 차단 관리 탭을 먼저 열면 필터 단추가 브라우저 기본 회색 단추로 보였다(2026-12-08 사용자 지적).
 */
function _ensureReportAdminStyles() {
    if (!document.getElementById('report-admin-styles')) {
        const style = document.createElement('style');
        style.id = 'report-admin-styles';
        style.textContent = `
            .report-filter-btn { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#94a3b8; padding:6px 14px; border-radius:6px; font-size:0.75rem; cursor:pointer; transition:all 0.2s; }
            .report-filter-btn.active { background:rgba(59,130,246,0.2); border-color:#3b82f6; color:#60a5fa; }
            .report-item { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:12px; cursor:pointer; transition:background 0.2s; }
            .report-item:hover { background:rgba(255,255,255,0.06); }
            .report-subtab-btn { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); color:#94a3b8; padding:8px 16px; border-radius:8px; font-size:0.8rem; cursor:pointer; transition:all 0.2s; flex:1; }
            .report-subtab-btn.active { background:rgba(59,130,246,0.2); border-color:#3b82f6; color:#60a5fa; font-weight:600; }
        `;
        document.head.appendChild(style);
    }
}

// ============================================================================
// 1. 제보·신고 탭 렌더링 (하위탭: [관리자와 대화] / [댓글 신고])
// ============================================================================

let _currentReportSubTab = 'chat'; // 'chat' | 'comment'
// [D-2] 직전 서브탭 기억 — 메인 제보 관리 탭에서 다른 메뉴로 갔다가 돌아왔을 때
// 마지막으로 보던 서브탭을 그대로 복원한다. 첫 진입(null)이면 기본 'chat'.
// (페이지는 이전 PR 정책대로 1로 리셋되지만, 어느 서브탭을 보고 있었는지는 보존)
let _lastReportSubTab = null;

/**
 * 제보·신고 탭을 그린다 — 하위탭 [관리자와 대화](admin_chat.js 가 그린다) / [댓글 신고].
 * 예: renderUnifiedReportContent(document.getElementById('unified-admin-body'))
 * @param {Element} body 관리자 창 본문
 * @returns {Promise<void>}
 * [연계] ← admin.js switchUnifiedAdminTab('report') / → window.renderAdminChatList(admin_chat.js) · _loadCommentReportList · _refreshAdminChatBadge
 */
window.renderUnifiedReportContent = async function (body) {
    // [D-2] 진입 시 복원 대상 결정 — 직전 기억이 있으면 그 탭, 없으면 'chat'.
    const initialTab = (_lastReportSubTab === 'chat' || _lastReportSubTab === 'comment')
        ? _lastReportSubTab
        : 'chat';
    const isChat = initialTab === 'chat';
    body.innerHTML = `
        <div style="padding:15px;">
            <!-- 하위탭 선택 -->
            <div style="display:flex;gap:6px;margin-bottom:14px;">
                <button id="report-subtab-chat" class="report-subtab-btn${isChat ? ' active' : ''}"
                        onclick="window._switchReportSubTab('chat')">
                    <i class="fa-solid fa-comments"></i> 관리자와 대화
                    <span id="admin-chat-badge" style="display:none;background:#ef4444;color:#fff;font-size:0.6rem;padding:1px 5px;border-radius:8px;margin-left:3px;"></span>
                </button>
                <button id="report-subtab-comment" class="report-subtab-btn${isChat ? '' : ' active'}"
                        onclick="window._switchReportSubTab('comment')">
                    <i class="fa-solid fa-flag"></i> 댓글 신고
                    <span id="comment-report-badge" style="display:none;background:#ef4444;color:#fff;font-size:0.6rem;padding:1px 5px;border-radius:8px;margin-left:3px;"></span>
                </button>
            </div>

            <!-- 관리자와 대화 패널 (admin_chat.js 가 목록·대화방을 그린다) -->
            <div id="report-panel-chat" style="display:${isChat ? 'block' : 'none'};"></div>

            <!-- 댓글 신고 패널 -->
            <div id="report-panel-comment" style="display:${isChat ? 'none' : 'block'};">
                <div id="comment-report-list-wrapper">
                    <div id="comment-report-list" style="display:flex;flex-direction:column;gap:8px;">
                        <div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>
                    </div>
                    <div id="comment-report-pagination" class="pagination"></div>
                </div>
            </div>
        </div>
    `;

    _ensureReportAdminStyles();

    // [D-2] 진입 시 서브탭 상태를 복원한 값으로 동기화. (직전 기억 → 그 탭, 없으면 chat)
    _currentReportSubTab = initialTab;
    _lastReportSubTab = initialTab;
    // [탭 재진입 리셋] 메인 제보 관리 탭 첫 진입 시 댓글 신고는 1페이지로 리셋.
    _commentReportPage = 1;
    // 대화 목록은 보이는 패널에만 그린다 — 그린 칸이 있는 동안 5초마다 새로 받기 때문(admin_chat.js).
    if (isChat && typeof window.renderAdminChatList === 'function') {
        window.renderAdminChatList(document.getElementById('report-panel-chat'));
    }
    window._refreshAdminChatBadge();
    await _loadCommentReportList();
};

/**
 * 하위탭을 바꾼다. 대화 탭을 떠나면 그 패널을 비워 대화 목록·대화방의 5초 확인을 멈춘다.
 * 예: _switchReportSubTab('comment')
 * @param {'chat'|'comment'} tab
 * [연계] ← 하위탭 단추(onclick) / → window.renderAdminChatList(admin_chat.js) · _loadCommentReportList
 */
window._switchReportSubTab = function(tab) {
    const chatPanel = document.getElementById('report-panel-chat');
    if (tab === 'chat') {
        if (chatPanel && typeof window.renderAdminChatList === 'function') window.renderAdminChatList(chatPanel);
    } else if (tab === 'comment') {
        // 대화 패널을 비운다 — admin_chat.js 의 5초 확인은 자기가 그린 칸이 사라지면 멈춘다.
        if (chatPanel) chatPanel.innerHTML = '';
        // [탭 재진입 리셋] 서브탭 전환 시 해당 탭 페이지를 1로 리셋.
        _commentReportPage = 1;
        // 댓글 신고는 페이지가 바뀌면 재 fetch 가 필요하므로 명시적으로 호출.
        if (typeof _loadCommentReportList === 'function') {
            _loadCommentReportList();
        }
    }
    _currentReportSubTab = tab;
    // [D-2] 사용자가 명시적으로 선택한 서브탭을 기억 → 다음 탭 재진입 시 복원에 사용.
    _lastReportSubTab = tab;
    document.getElementById('report-panel-chat').style.display = tab === 'chat' ? 'block' : 'none';
    document.getElementById('report-panel-comment').style.display = tab === 'comment' ? 'block' : 'none';
    document.getElementById('report-subtab-chat').classList.toggle('active', tab === 'chat');
    document.getElementById('report-subtab-comment').classList.toggle('active', tab === 'comment');
};

/**
 * 「관리자와 대화」 하위탭 숫자를 그린다 — 안 읽은 사용자 메시지가 있는 대화방 수.
 * 예: _setAdminChatBadge(3) → 하위탭에 빨간 3 · _setAdminChatBadge(0) → 숨김
 * @param {number} count
 * [연계] ← _refreshAdminChatBadge · admin_chat.js(목록을 받을 때마다)
 */
window._setAdminChatBadge = function (count) {
    const badge = document.getElementById('admin-chat-badge');
    if (!badge) return;
    badge.textContent = count > 0 ? String(count) : '';
    badge.style.display = count > 0 ? 'inline' : 'none';
};

/**
 * 「관리자와 대화」 하위탭 숫자를 서버에서 받아 맞춘다.
 * 예: await _refreshAdminChatBadge()  // GET /api/admin-chat/pending-count → { count: 3 }
 * @returns {Promise<void>}
 * [연계] ← renderUnifiedReportContent · admin_chat.js(대화방을 열어 읽음 처리한 뒤) / → routes/admin_chat.js pending-count
 */
window._refreshAdminChatBadge = async function () {
    try {
        const res = await fetch(CONFIG.API_BASE + '/api/admin-chat/pending-count');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        window._setAdminChatBadge(data.count || 0);
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). 숫자를 못 받으면 0 처럼 보인다 — 목록 화면은 따로 못 받았다고 띄운다.
        console.warn('[관리자] 관리자와 대화 숫자 조회 실패:', e && e.message);
    }
};

// fetch race 가드: 동시 다발 fetch 시 가장 마지막 요청 응답만 적용.
// (페이지 빠른 연타 / 처리 직후 reload 등 인터리브 보호)
let _commentReportSeq = 0;

// 목록을 못 받았는가(오류 글) — 못 받은 것을 「없음」으로 그리지 않는다(2026-12-07 관리자 화면 검토).
//   전에는 서버 오류·관리자 로그인 만료 때도 「제보가 없습니다」가 떠서, 급한 제보를 못 보고 지나칠 수 있었다.
let _commentReportLoadErr = '';
let _blockLoadErr = '';

/**
 * 「불러오지 못했습니다 [다시 불러오기]」 칸.
 * 예: _loadFailHTML('차단 목록', 'HTTP 500', 'loadBlockList()') → 빨간 안내 + 버튼 HTML
 * @param {string} what 무엇을 못 받았나  @param {string} why 오류 글  @param {string} retry 다시 부를 식(onclick)
 * @returns {string} HTML
 * [연계] ← _renderCommentReportList · renderBlockList(이 파일)
 */
function _loadFailHTML(what, why, retry) {
    return `<div style="text-align:center;padding:40px 16px;color:#f87171;">
            <i class="fa-solid fa-triangle-exclamation" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
            <div style="font-weight:700;">${escapeHTML(what)}을 불러오지 못했습니다.</div>
            <div style="font-size:0.75rem;color:#94a3b8;margin-top:6px;">없는 것이 아니라 받지 못한 것입니다 (${escapeHTML(why)})</div>
            <button onclick="${retry}" style="margin-top:14px;padding:10px 18px;background:rgba(248,113,113,0.12);border:1px solid rgba(248,113,113,0.5);border-radius:8px;color:#f87171;font-weight:600;cursor:pointer;">
                <i class="fa-solid fa-rotate-right"></i> 다시 불러오기</button>
        </div>`;
}

// ============================================================================
// 댓글 신고 목록 로드 및 렌더링
// ============================================================================

let _allCommentReports = [];
// 댓글 신고 페이지네이션 상태 (1-based).
// 페이지 전환 시 fetch 를 다시 호출(서버 페이지네이션) — 클라이언트 슬라이스 X.
let _commentReportPage = 1;
const _COMMENT_REPORT_LIMIT = 20;
// 마지막 응답의 페이지네이션 메타 (pending 뱃지 계산 시 total 사용 등)
let _commentReportPagination = { page: 1, limit: _COMMENT_REPORT_LIMIT, total: 0, totalPages: 1 };

/**
 * 댓글 신고 목록을 서버에서 조회 → _renderCommentReportList 로 화면 갱신.
 *
 * [페이지네이션] ?page=&limit= 를 항상 전달하여 서버 새 포맷
 * { data, pagination } 응답을 사용한다. 라우트는 ?page= 미전달 시
 * 기존 raw array 를 그대로 응답하여 하위 호환을 유지.
 */
async function _loadCommentReportList(depth = 0) {
    // [F-1] 재귀 depth 가드: 빈 페이지 폴백 시 자기 자신을 재호출하는 경로가 있는데,
    // 비정상 응답(예: totalPages 가 NaN/0 인데 total > 0) 에서 무한 루프가 될 수 있다.
    // 정상 흐름에서 재귀는 최대 1회 (현재 페이지 > totalPages → 마지막 페이지로 재요청)
    // 이므로 depth>1 이면 즉시 차단.
    if (depth > 1) return;
    // race 가드: 페이지 빠른 클릭 / 처리 후 reload 인터리브에서 오래된 응답 폐기.
    const myReq = ++_commentReportSeq;
    // 응답에서 받아온 전체 pending 카운트 (페이지와 무관하게 뱃지에 사용)
    let pendingTotalFromServer = null;
    try {
        const url = CONFIG.API_BASE
            + '/api/comment-reports?page=' + _commentReportPage
            + '&limit=' + _COMMENT_REPORT_LIMIT;
        const res = await fetch(url);
        if (myReq !== _commentReportSeq) return; // race: 폐기
        if (res.ok) {
            const result = await res.json();
            if (myReq !== _commentReportSeq) return;
            // 공용 normalize 로 raw array / { data, pagination } 두 포맷 통합 처리.
            // [방어 코드] raw array fallback: 현재 admin 호출자는 항상 ?page= 동반이라
            // 신 포맷이지만, 외부/legacy 호출자 대비 분기 자체는 유지.
            const norm = (window.PaginationHelper && typeof window.PaginationHelper.normalize === 'function')
                ? window.PaginationHelper.normalize(result)
                : (Array.isArray(result)
                    ? { items: result, pagination: null }
                    : { items: Array.isArray(result && result.data) ? result.data : [], pagination: (result && result.pagination) || null });
            _allCommentReports = norm.items;
            if (norm.pagination) {
                _commentReportPagination = norm.pagination;
            } else {
                // raw array → 페이지네이션 없음으로 간주, 클라이언트에서 totalPages 계산
                _commentReportPagination = {
                    page: 1, limit: _COMMENT_REPORT_LIMIT,
                    total: norm.items.length,
                    totalPages: Math.max(1, Math.ceil(norm.items.length / _COMMENT_REPORT_LIMIT))
                };
            }
            // 서버 응답에 pendingTotal 가 있으면 그대로 사용 — 페이지 슬라이스 기반
            // 클라이언트 filter 카운트보다 정확.
            if (result && typeof result === 'object' && typeof result.pendingTotal === 'number') {
                pendingTotalFromServer = result.pendingTotal;
            }
            _commentReportLoadErr = '';
        } else {
            throw new Error('HTTP ' + res.status);
        }
    } catch (e) {
        if (myReq !== _commentReportSeq) return;
        // ★조용히 넘어가지 않는다 (3-44). 「신고가 없다」와 「못 받았다」를 화면에서 가른다(_loadFailHTML).
        console.warn('[관리자] 댓글 신고 목록 조회 실패:', e && e.message);
        _allCommentReports = [];
        _commentReportPagination = { page: 1, limit: _COMMENT_REPORT_LIMIT, total: 0, totalPages: 1 };
        _commentReportLoadErr = (e && e.message) || '알 수 없는 오류';
    }
    if (myReq !== _commentReportSeq) return;

    // [빈 결과 가드] total === 0 이면 다음 진입을 위해 1페이지로 명시적 리셋.
    if (_commentReportPagination.total === 0) {
        _commentReportPage = 1;
    }

    // 데이터 변동으로 현재 페이지가 totalPages 초과한 경우 마지막 가능한 페이지로 재요청
    // (1 페이지가 아니라 사용자 위치 보존)
    if (_commentReportPagination.total > 0
        && _commentReportPage > _commentReportPagination.totalPages) {
        _commentReportPage = Math.max(1, _commentReportPagination.totalPages);
        return _loadCommentReportList(depth + 1);
    }

    _renderCommentReportList(pendingTotalFromServer);
}

/**
 * _commentReports 배열을 카드로 #comment-report-list 에 렌더.
 * 신고된 댓글 본문/작성자/처리 버튼.
 *
 * [페이지네이션] 현재 페이지의 항목만 _allCommentReports 에 들어있으므로
 * 슬라이스 없이 그대로 렌더하고, 페이지 버튼은 공용 helper 로 그려준다.
 */
function _renderCommentReportList(pendingTotalFromServer) {
    const container = document.getElementById('comment-report-list');
    if (!container) return;

    // [I-4] 페이지네이션 컨테이너 조회 — 정적 wrapper(#comment-report-list-wrapper) 의 자식.
    // _renderCommentReportList 는 container.innerHTML 만 갱신하므로 형제 페이지네이션은 보존된다.
    // (이전에 있던 동적 생성 fallback 분기는 정적 wrapper 도입 후 도달 불가 dead path 라 제거)
    const ensurePaginationEl = () => document.getElementById('comment-report-pagination');
    if (_commentReportLoadErr) {
        container.innerHTML = _loadFailHTML('댓글 신고 목록', _commentReportLoadErr, '_loadCommentReportList()');
        const pe = ensurePaginationEl();
        if (pe) pe.innerHTML = '';
        return;
    }

    // 댓글 신고 뱃지 업데이트.
    // 서버 응답의 pendingTotal (페이지와 무관한 전체 pending 카운트) 을 우선 사용.
    // 누락(legacy/raw array) 시에만 현재 페이지 슬라이스 기반 filter 카운트로 fallback.
    const badge = document.getElementById('comment-report-badge');
    if (badge) {
        const count = (typeof pendingTotalFromServer === 'number')
            ? pendingTotalFromServer
            : _allCommentReports.filter(r => r.status === 'pending').length;
        badge.textContent = count > 0 ? String(count) : '';
        badge.style.display = count > 0 ? 'inline' : 'none';
    }

    const total = _commentReportPagination.total != null
        ? _commentReportPagination.total
        : _allCommentReports.length;

    if (total === 0) {
        container.innerHTML = `<div style="text-align:center;padding:50px;color:#64748b;"><i class="fa-solid fa-flag" style="font-size:2rem;margin-bottom:10px;display:block;"></i><div>신고된 댓글이 없습니다.</div></div>`;
        const pagEl = ensurePaginationEl();
        pagEl.innerHTML = '';
        return;
    }

    const statusLabel = { pending: '<i class="fa-solid fa-circle" aria-hidden="true"></i> 대기중', deleted: '<i class="fa-solid fa-trash" aria-hidden="true"></i> 삭제됨', blocked: '<i class="fa-solid fa-ban" aria-hidden="true"></i> 차단', ignored: '<i class="fa-regular fa-circle" aria-hidden="true"></i> 무시', done: '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> 처리완료' };
    const statusColor = { pending: '#f87171', deleted: '#94a3b8', blocked: '#fb923c', ignored: '#64748b', done: '#4ade80' };

    container.innerHTML = _allCommentReports.map(r => {
        const sl = statusLabel[r.status] || r.status;
        const sc = statusColor[r.status] || '#94a3b8';
        const dateStr = r.createdAt || '';
        const isPending = r.status === 'pending';
        return `
        <div class="report-item" style="${isPending ? 'border-color:rgba(239,68,68,0.3);' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;">
                <span style="background:rgba(239,68,68,0.1);color:#f87171;padding:2px 8px;border-radius:4px;font-size:0.7rem;">${escapeHTML(r.reason)}</span>
                <span style="font-size:0.65rem;color:${sc};">${sl} · ${dateStr}</span>
            </div>
            <div style="color:#94a3b8;font-size:0.75rem;margin-bottom:6px;">
                신고 대상: <span style="color:#e2e8f0;font-weight:600;">${escapeHTML(r.commentNickname)}</span>
            </div>
            <div style="color:#cbd5e1;font-size:0.8rem;background:rgba(0,0,0,0.2);padding:8px;border-radius:6px;margin-bottom:10px;white-space:pre-wrap;word-break:break-all;">${escapeHTML(r.commentContent || '(내용 없음)')}</div>
            ${isPending ? `
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
                <button onclick="window._processCommentReport('${r.id}', 'deleted')"
                        style="background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.3);color:#f87171;padding:5px 10px;border-radius:5px;font-size:0.72rem;cursor:pointer;">
                    <i class="fa-solid fa-trash-can"></i> 댓글 삭제 후 처리
                </button>
                <button onclick="window._processCommentReport('${r.id}', 'blocked')"
                        style="background:rgba(251,146,60,0.15);border:1px solid rgba(251,146,60,0.3);color:#fb923c;padding:5px 10px;border-radius:5px;font-size:0.72rem;cursor:pointer;">
                    <i class="fa-solid fa-ban"></i> 작성자 차단
                </button>
                <button onclick="window._processCommentReport('${r.id}', 'ignored')"
                        style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:#94a3b8;padding:5px 10px;border-radius:5px;font-size:0.72rem;cursor:pointer;">
                    <i class="fa-solid fa-eye-slash"></i> 무시
                </button>
                <button onclick="window._processCommentReport('${r.id}', 'done')"
                        style="background:rgba(74,222,128,0.1);border:1px solid rgba(74,222,128,0.3);color:#4ade80;padding:5px 10px;border-radius:5px;font-size:0.72rem;cursor:pointer;">
                    <i class="fa-solid fa-check"></i> 처리완료
                </button>
            </div>
            ` : `<div style="font-size:0.7rem;color:#64748b;">처리됨: ${r.processedAt || ''}</div>`}
        </div>`;
    }).join('');

    // 페이지네이션 UI 렌더 (공용 helper) — 제보 관리 탭과 동일 패턴
    const pagEl = ensurePaginationEl();
    if (typeof window.renderStandardPagination === 'function') {
        const curPage = _commentReportPagination.page || _commentReportPage;
        const totalPages = _commentReportPagination.totalPages || 1;
        window.renderStandardPagination(pagEl, curPage, totalPages, (page) => {
            _commentReportPage = page;
            _loadCommentReportList().then(() => {
                // 페이지 전환 시 목록 상단으로 스크롤.
                // container 가 스크롤러 자체일 수 있어 scrollIntoView 는 no-op 가능 →
                // 자체 scrollTop 을 0 으로 (alert_push 와 동일 패턴).
                if (typeof container.scroll === 'function') {
                    container.scroll({ top: 0, behavior: 'smooth' });
                } else {
                    container.scrollTop = 0;
                }
            });
        });
    }
}

window._processCommentReport = async function(id, status, _blockDone, _commentId) {
    const labels = { deleted: '댓글 삭제 후 처리', blocked: '작성자 차단', ignored: '무시', done: '처리완료' };
    // 「작성자 차단」은 먼저 실제 차단을 등록한다(2026-12-07 — 전에는 댓글만 지우고 차단은 하지 않았다).
    //   작성자 기기 번호를 서버에서 받아 차단 창을 띄우고, 차단이 등록된 뒤에 이 함수가 다시 불려(_blockDone) 댓글 삭제·신고 처리를 잇는다.
    //   차단 창을 취소하면 아무것도 바뀌지 않는다(신고는 대기 상태 그대로).
    if (status === 'blocked' && !_blockDone) {
        const rep0 = _allCommentReports.find(r => r.id === id);
        if (!rep0 || !rep0.commentId) { alert('이 신고에는 댓글 정보가 없어 작성자를 차단할 수 없습니다.'); return; }
        try {
            const ar = await fetch(CONFIG.API_BASE + '/api/admin/comment-author/' + encodeURIComponent(rep0.commentId));
            const aj = await ar.json().catch(() => ({}));
            if (!ar.ok || !aj.deviceId) throw new Error(aj.error || ('HTTP ' + ar.status));
            window._blockReportUser(aj.deviceId, { fromComment: true, onDone: () => window._processCommentReport(id, 'blocked', true, rep0.commentId) });
        } catch (e) {
            alert('작성자 기기를 찾지 못해 차단하지 못했습니다 — ' + e.message + '\n(아무것도 바뀌지 않았습니다.)');
        }
        return;
    }
    if (!_blockDone && !confirm(`"${labels[status]}"로 처리하시겠습니까?`)) return;

    // 댓글 삭제 처리인 경우: 먼저 해당 댓글을 소프트 삭제
    if (status === 'deleted') {
        const report = _allCommentReports.find(r => r.id === id);
        if (report && report.commentId) {
            try {
                await fetch(CONFIG.API_BASE + '/api/comments/' + report.commentId, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ isAdmin: true, deletedBy: 'admin' })
                });
            } catch (e) {
                // ★조용히 넘어가지 않는다 (3-44). 보통은 **이미 지워진 것**이라 정상이다.
                //   다만 망 오류일 때도 똑같이 조용해서 **안 지워졌는데 지운 줄 알게 된다.**
                console.warn('[관리자] 연결 글 삭제 요청 실패(이미 지워졌거나 망 오류):', e && e.message);
            }
        }
    }

    // 차단 처리인 경우: 차단은 위에서 이미 등록됐다(_blockDone) — 여기서는 신고된 댓글을 지운다.
    //   댓글 번호는 차단 창을 띄울 때 붙잡아 둔 것(_commentId)을 쓴다 — 창이 떠 있는 사이 목록이 다시 받아져 비면
    //   댓글은 안 지우고 신고만 「처리됨」이 되던 틈을 막는다(독립 검토 2026-12-07).
    if (status === 'blocked') {
        const report = _commentId ? { commentId: _commentId } : _allCommentReports.find(r => r.id === id);
        if (report && report.commentId) {
            try {
                await fetch(CONFIG.API_BASE + '/api/comments/' + report.commentId, {
                    method: 'DELETE',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ isAdmin: true, deletedBy: 'admin' })
                });
            } catch (e) {
                // ★조용히 넘어가지 않는다 (3-44). **안 지워졌는데 지운 줄 알게 된다.**
                console.warn('[관리자] 연결 글 삭제 요청 실패:', e && e.message);
            }
        }
    }

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/comment-reports/' + id + '/status', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status })
        });
        if (res.ok) {
            await _loadCommentReportList();
            // 헤더 봉투 뱃지 갱신
            if (typeof window.updateReportBadge === 'function') window.updateReportBadge();
        } else {
            alert('처리 실패: 서버가 거절했습니다 (HTTP ' + res.status + ')' + (_blockDone ? '\n차단은 이미 등록됐습니다 — 신고만 대기 상태로 남았습니다.' : ''));
        }
    } catch (e) { alert('처리 실패: ' + e.message + (_blockDone ? '\n차단은 이미 등록됐습니다 — 신고만 대기 상태로 남았습니다.' : '')); }
};

// ============================================================================
// 3. 사용자 차단 모달
// ============================================================================
/**
 * 사용자 차단 창을 띄운다.
 * 예: _blockReportUser('abc123', { onDone: fn }) → 관리자와 대화 대화방에서(기본 「제보 차단」 — 이것이 대화 입력을 막는다 · 등록되면 fn)
 *     _blockReportUser('abc123', { fromComment: true, onDone: fn }) → 댓글 신고에서(기본 「앱 차단」 · 차단이 등록되면 fn 을 부른다)
 * @param {string} deviceId 차단할 기기  @param {{fromComment?:boolean, onDone?:Function}} [opt]
 * [연계] ← admin_chat.js 대화방 [차단] · _processCommentReport('…','blocked') / → _confirmBlockUser → POST /api/blocks
 */
window._blockReportUser = function (deviceId, opt) {
    const existing = document.getElementById('block-user-modal');
    if (existing) existing.remove();
    const fromComment = !!(opt && opt.fromComment);
    window._blockAfterOk = (opt && typeof opt.onDone === 'function') ? opt.onDone : null;
    // ★2026-12-08 기기 ID 는 사용자가 보내는 아무 글이나 될 수 있다(서버가 모양을 보지 않는다 — routes/admin_chat.js).
    //   종전에는 그 글을 화면 글과 [차단] 단추의 onclick 안에 그대로 끼워 넣어, 따옴표가 든 기기 ID 로 방을 만들면
    //   관리자가 [차단]을 누를 때 관리자 화면에서 그 글이 코드로 실행될 수 있었다. → 화면 글은 이스케이프하고,
    //   단추는 기기 ID 를 글로 끼우지 않고 여기 담아 둔 값을 읽는다.
    window._blockTargetId = deviceId;

    const modal = document.createElement('div');
    modal.id = 'block-user-modal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:10001;background:rgba(0,0,0,0.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;';

    modal.innerHTML = `
        <div style="background:#1e2435;border-radius:12px;padding:20px;max-width:350px;width:90%;box-shadow:0 10px 25px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.08);">
            <h3 style="color:#fff;margin:0 0 15px;font-size:1rem;display:flex;align-items:center;gap:8px;">
                <i class="fa-solid fa-ban" style="color:#ef4444;"></i> 사용자 차단
            </h3>
            <div style="color:#64748b;font-size:0.7rem;margin-bottom:12px;">기기 ID: ${escapeHTML(String(deviceId).substring(0, 20))}...</div>

            <div style="margin-bottom:12px;">
                <label style="display:block;font-size:0.75rem;color:#94a3b8;margin-bottom:4px;">차단 유형</label>
                <select id="block-type" style="width:100%;padding:8px;background:#0f172a;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:0.85rem;box-sizing:border-box;">
                    <option value="report">대화 차단</option>
                    <option value="app" ${fromComment ? 'selected' : ''}>앱 차단</option>
                </select>
                ${fromComment ? '<div style="font-size:0.7rem;color:#f0b35a;margin-top:4px;">댓글 쓰기까지 막는 것은 「앱 차단」뿐입니다(그 기기는 다음에 앱을 열 때부터 앱 전체를 못 씁니다). 「대화 차단」은 관리자와 대화만 막습니다. 차단이 등록되면 신고된 댓글도 지웁니다.</div>' : ''}
            </div>

            <div style="margin-bottom:12px;">
                <label style="display:block;font-size:0.75rem;color:#94a3b8;margin-bottom:4px;">차단 사유</label>
                <input type="text" id="block-reason" placeholder="차단 사유를 입력하세요"
                       style="width:100%;padding:8px;background:#0f172a;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:0.85rem;box-sizing:border-box;">
            </div>

            <div style="margin-bottom:15px;">
                <label style="display:block;font-size:0.75rem;color:#94a3b8;margin-bottom:4px;">차단 기간</label>
                <select id="block-duration" style="width:100%;padding:8px;background:#0f172a;border:1px solid #334155;border-radius:6px;color:#e2e8f0;font-size:0.85rem;box-sizing:border-box;">
                    <option value="1d">1일</option>
                    <option value="7d">7일</option>
                    <option value="30d">1개월</option>
                    <option value="90d">3개월</option>
                    <option value="180d">6개월</option>
                    <option value="permanent">영구</option>
                </select>
            </div>

            <div style="display:flex;gap:10px;">
                <button onclick="window._blockAfterOk = null; if (window.PopupStack) window.PopupStack.remove('block-user-modal'); document.getElementById('block-user-modal').remove();"
                        style="flex:1;padding:10px;background:rgba(255,255,255,0.05);border:none;border-radius:6px;color:#aaa;cursor:pointer;">취소</button>
                <button onclick="window._confirmBlockUser(window._blockTargetId)"
                        style="flex:1;padding:10px;background:#ef4444;border:none;border-radius:6px;color:#fff;font-weight:600;cursor:pointer;">차단</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    // 휴대폰 뒤로가기로 이 창이 닫히게 한다 — 전에는 뒤쪽 창만 닫히고 이 창이 남아, 다른 화면 위에서 [차단]이 눌릴 수 있었다(독립 검토 2026-12-07).
    try {
        if (window.PopupStack) window.PopupStack.push('block-user-modal', function () { window._blockAfterOk = null; const m = document.getElementById('block-user-modal'); if (m) m.remove(); });
    } catch (e) { /* 없어도 된다 */ }
};

window._confirmBlockUser = async function (deviceId) {
    const type = document.getElementById('block-type').value;
    const reason = document.getElementById('block-reason').value.trim();
    const duration = document.getElementById('block-duration').value;

    if (!reason) { alert('차단 사유를 입력해주세요.'); return; }

    try {
        const res = await fetch(CONFIG.API_BASE + '/api/blocks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ deviceId, type, reason, duration })
        });
        if (res.ok) {
            alert('차단이 등록되었습니다.');
            if (window.PopupStack) window.PopupStack.remove('block-user-modal');
            document.getElementById('block-user-modal').remove();
            // 댓글 신고에서 온 차단이면 이어서 댓글 삭제·신고 처리(_processCommentReport)
            const after = window._blockAfterOk; window._blockAfterOk = null;
            if (typeof after === 'function') after();
        } else {
            const data = await res.json();
            alert(data.error || '차단 등록 실패');
        }
    } catch (e) { alert('서버 오류: ' + e.message); }
};

// ============================================================================
// 4. 차단 관리 탭 렌더링
// ============================================================================
window.renderUnifiedBlockContent = async function (body) {
    _ensureReportAdminStyles();
    body.innerHTML = `
        <div style="padding:15px;">
            <div id="block-filter-tabs" style="display:flex;gap:6px;margin-bottom:15px;flex-wrap:wrap;">
                <button class="report-filter-btn active" data-bfilter="all" onclick="window._filterBlocks('all')">전체</button>
                <button class="report-filter-btn" data-bfilter="report" onclick="window._filterBlocks('report')">대화 차단</button>
                <button class="report-filter-btn" data-bfilter="app" onclick="window._filterBlocks('app')">앱 차단</button>
            </div>

            <div id="block-list" style="display:flex;flex-direction:column;gap:8px;">
                <div style="text-align:center;padding:40px;color:#64748b;"><i class="fa-solid fa-circle-notch fa-spin"></i> 로딩 중...</div>
            </div>
        </div>
    `;

    await loadBlockList();
};

let _allBlocks = { reportBlocks: [], appBlocks: [] };
let _currentBlockFilter = 'all';

/**
 * 차단 목록을 서버에서 조회 → renderBlockList 로 화면 갱신.
 * 관리자 차단 관리 탭 진입 + 차단 추가/해제 후 다시 호출.
 */
async function loadBlockList() {
    try {
        const res = await fetch(CONFIG.API_BASE + '/api/blocks');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        _allBlocks = await res.json();
        _blockLoadErr = '';
    } catch (e) {
        // ★조용히 넘어가지 않는다 (3-44). 「차단된 것이 없다」와 「못 받았다」를 화면에서 가른다(_loadFailHTML).
        console.warn('[관리자] 차단 목록 조회 실패:', e && e.message);
        _allBlocks = { reportBlocks: [], appBlocks: [] };
        _blockLoadErr = (e && e.message) || '알 수 없는 오류';
    }
    renderBlockList();
}

/**
 * _blocks 배열을 카드로 #block-list 에 렌더.
 * 사용자별 차단 사유, 등록 일시, 해제 버튼 표시.
 */
function renderBlockList() {
    const container = document.getElementById('block-list');
    if (!container) return;
    if (_blockLoadErr) { container.innerHTML = _loadFailHTML('차단 목록', _blockLoadErr, 'loadBlockList()'); return; }

    // 모든 차단을 통합 리스트로 변환
    let items = [];
    if (_currentBlockFilter === 'all' || _currentBlockFilter === 'report') {
        items = items.concat((_allBlocks.reportBlocks || []).map(b => ({ ...b, type: '대화 차단', typeKey: 'report' })));
    }
    if (_currentBlockFilter === 'all' || _currentBlockFilter === 'app') {
        items = items.concat((_allBlocks.appBlocks || []).map(b => ({ ...b, type: '앱 차단', typeKey: 'app' })));
    }

    if (items.length === 0) {
        container.innerHTML = `
            <div style="text-align:center;padding:50px;color:#64748b;">
                <i class="fa-solid fa-shield-halved" style="font-size:2rem;margin-bottom:10px;display:block;"></i>
                <div>차단된 사용자가 없습니다.</div>
            </div>`;
        return;
    }

    container.innerHTML = items.map(b => {
        const now = new Date();
        let remainText;
        if (b.until === 'permanent') {
            remainText = '<span style="color:#ef4444;">영구</span>';
        } else {
            const untilDate = new Date(b.until);
            if (untilDate <= now) {
                remainText = '<span style="color:#22c55e;">만료됨</span>';
            } else {
                const diffMs = untilDate - now;
                const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
                if (diffDays < 1) {
                    remainText = '<span style="color:#fbbf24;">오늘 자정 해제</span>';
                } else {
                    remainText = `<span style="color:#fbbf24;">${diffDays}일 남음</span>`;
                }
            }
        }

        const typeColor = b.typeKey === 'app' ? '#ef4444' : '#f59e0b';

        return `
            <div class="report-item" style="display:flex;align-items:center;gap:10px;">
                <div style="flex:1;min-width:0;">
                    <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;">
                        <span style="background:${typeColor}22;color:${typeColor};padding:2px 6px;border-radius:4px;font-size:0.65rem;font-weight:600;">${b.type}</span>
                        ${remainText}
                    </div>
                    <div style="color:#e2e8f0;font-size:0.8rem;margin-bottom:2px;">${escapeHTML(String(b.deviceId).substring(0, 25))}...</div>
                    <div style="color:#64748b;font-size:0.7rem;">사유: ${b.reason || '-'}</div>
                </div>
                <button data-dev="${escapeHTML(b.deviceId)}" onclick="window._unblockUser(this.dataset.dev, '${b.typeKey}')"
                        style="background:rgba(34,197,94,0.15);border:1px solid rgba(34,197,94,0.3);color:#4ade80;padding:6px 10px;border-radius:6px;font-size:0.7rem;cursor:pointer;flex-shrink:0;">
                    해제
                </button>
            </div>
        `;
    }).join('');
}

window._filterBlocks = function (filter) {
    _currentBlockFilter = filter;
    document.querySelectorAll('#block-filter-tabs .report-filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.bfilter === filter);
    });
    renderBlockList();
};

window._unblockUser = async function (deviceId, type) {
    if (!confirm('이 사용자의 차단을 해제하시겠습니까?')) return;
    try {
        const res = await fetch(CONFIG.API_BASE + '/api/blocks/' + encodeURIComponent(deviceId) + '/' + type, {
            method: 'DELETE'
        });
        if (res.ok) {
            alert('차단이 해제되었습니다.');
            await loadBlockList();
        } else {
            alert('차단을 해제하지 못했습니다 (서버 응답 ' + res.status + '). 차단은 그대로입니다.');
        }
    } catch (e) { alert('해제 실패: ' + e.message); }
};
