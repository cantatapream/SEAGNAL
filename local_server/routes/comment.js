/**
 * ============================================================================
 * 파일명: routes/comment.js
 * 역할: 게시글 댓글 시스템 API (댓글 CRUD)
 * ============================================================================
 *
 * [설명]
 * - GET  /api/comments             → 댓글 목록 조회 (?postId=xxx, ?admin=true)
 * - POST /api/comments             → 댓글/답글 등록
 * - PATCH /api/comments/:id        → 댓글 수정 (본인 or 관리자)
 * - DELETE /api/comments/:id       → 댓글 삭제 (soft delete, 원문 보존)
 * - DELETE /api/comments/:id/permanent → 영구 삭제 (관리자만)
 *
 * [관리자 확인] ★2026-12-08 「관리자」는 관리자 열쇠(X-Admin-Token)가 맞을 때만이다 — isAdminRequest().
 *   종전에는 요청이 스스로 적어 보낸 표시(?admin=true · 본문 isAdmin · authorType:'admin')를 그대로 믿어,
 *   주소만 알면 누구나 지운 댓글 원문을 읽고·남의 댓글을 고치고·지우고·영구 삭제하고·「관리자」 배지로 글을 쓸 수 있었다.
 *   열쇠가 없거나 틀리면 거절하지 않고 **일반 사용자로** 처리한다(목록은 그대로 뜨고, 고치기·지우기는 본인 댓글만 — 기기 번호 확인).
 *   화면은 admin/admin.js 의 fetch 래퍼(isCommentApi)가 /api/comments… 에 열쇠를 붙인다. 시험 scripts/test_comment_admin_guard.js
 *
 * [데이터 구조] data/comments.json
 * {
 *   id: string,           // "c_타임스탬프_랜덤"
 *   postId: string,       // 게시글 ID (promo.json의 id)
 *   parentId: string|null,// null=최상위댓글, 댓글ID=답글
 *   authorType: string,   // "user" | "admin"
 *   deviceId: string,     // 기기 식별자 (사용자 구분용)
 *   nickname: string,     // 닉네임 (관리자는 "관리자")
 *   content: string,      // 현재 댓글 내용
 *   isSecret: boolean,    // 비밀 댓글 여부 (작성자+관리자만 내용 열람 가능)
 *   isDeleted: boolean,   // soft delete 여부
 *   deletedBy: string|null, // null | "user" | "admin"
 *   originalContent: string|null, // 삭제 전 원문 (관리자 원문 보기용)
 *   isEdited: boolean,    // 수정 여부
 *   createdAt: string,    // "YYYY.MM.DD HH:mm"
 *   updatedAt: string     // "YYYY.MM.DD HH:mm"
 * }
 *
 * [연계 파일]
 * - config/server_config.js → DATA_DIR 경로
 * - server.js → app.use()로 이 라우터 등록
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');
const adminAuth = require('../services/admin_auth');

// 댓글 데이터 파일 경로
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');

// ============================================================================
// 내부 헬퍼 함수
// ============================================================================

/**
 * 댓글 JSON 파일에서 전체 댓글 목록을 읽어온다.
 * 파일이 없거나 파싱 오류 시 빈 배열 반환.
 */
function getComments() {
    try {
        if (!fs.existsSync(COMMENTS_FILE)) return [];
        const raw = fs.readFileSync(COMMENTS_FILE, 'utf8');
        return JSON.parse(raw || '[]');
    } catch (e) {
        console.error('[comment] 댓글 파일 읽기 실패:', e);
        return [];
    }
}

/**
 * 댓글 목록 전체를 JSON 파일에 저장한다.
 * @param {Array} comments - 저장할 댓글 배열
 */
function saveComments(comments) {
    fs.writeFileSync(COMMENTS_FILE, JSON.stringify(comments, null, 2), 'utf8');
}

/**
 * 한국 표준시(KST) 기준 현재 시각을 "YYYY.MM.DD HH:mm" 형식으로 반환한다.
 */
function getKstString() {
    const now = new Date();
    const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const yyyy = kst.getUTCFullYear();
    const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kst.getUTCDate()).padStart(2, '0');
    const hh = String(kst.getUTCHours()).padStart(2, '0');
    const min = String(kst.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

/**
 * 이 요청이 관리자 것인지 — 관리자 열쇠(X-Admin-Token)가 맞을 때만 참이다(2026-12-08).
 * 요청이 적어 보낸 ?admin=true · isAdmin · authorType 은 「관리자로 해 달라」는 뜻일 뿐, 이 답이 참일 때만 따른다.
 * 예: 열쇠 없음·틀린 열쇠 → false / 관리자 로그인으로 받은 열쇠 → true
 * @param {import('express').Request} req
 * @returns {boolean}
 * [연계] ← 아래 GET·POST·PATCH·DELETE·영구 삭제 / → services/admin_auth.js verifyToken(routes/location_alert.js 와 같은 방식)
 *        화면 짝: client/js/admin/admin.js fetch 래퍼 isCommentApi
 */
function isAdminRequest(req) {
    try { return adminAuth.verifyToken(req.get('X-Admin-Token') || ''); } catch (_) { return false; } // 확인 실패 = 관리자 아님
}

/** 관리자 표시는 있는데 열쇠가 안 맞아 거절할 때 덧붙이는 글 — 배포 전부터 켜 둔 옛 화면(열쇠를 안 붙임)·로그인 만료를 알려 준다. */
const ADMIN_RETRY_HINT = ' (관리자라면: 관리자 확인이 되지 않았습니다. 앱을 완전히 닫았다 다시 연 뒤(관리자 로그인도 확인) 다시 해 주세요.)';

/**
 * 댓글 고유 ID를 생성한다.
 * 형식: "c_타임스탬프_랜덤4자리"
 */
function generateCommentId() {
    const rand = Math.floor(Math.random() * 9000) + 1000;
    return `c_${Date.now()}_${rand}`;
}

// ============================================================================
// 댓글 목록 조회
// ============================================================================

/**
 * GET /api/comments?postId=xxx[&admin=true]
 *
 * 특정 게시글의 댓글 목록을 반환한다.
 * - 일반 사용자: 삭제된 댓글의 원문(originalContent)은 포함되지 않음
 * - 관리자(?admin=true + 맞는 X-Admin-Token): 삭제된 댓글의 originalContent 포함하여 반환
 *   (열쇠가 없거나 틀리면 일반 사용자와 똑같이 준다 — 거절하지 않는다, 2026-12-08)
 *
 * 반환 데이터는 createdAt 오름차순(오래된 순)으로 정렬된다.
 */
router.get('/api/comments', (req, res) => {
    const { postId, admin } = req.query;
    if (!postId) {
        return res.status(400).json({ error: 'postId가 필요합니다.' });
    }

    const isAdmin = admin === 'true' && isAdminRequest(req);   // 열쇠가 맞을 때만(2026-12-08)
    const comments = getComments();

    // 요청한 기기 ID (비밀 댓글 열람 권한 판별용)
    const requestDeviceId = req.query.deviceId || '';

    // 해당 게시글의 댓글만 필터링
    let postComments = comments.filter(c => String(c.postId) === String(postId));

    // 시간순(오래된 순) 정렬
    postComments.sort((a, b) => new Date(a.createdAt.replace(/\./g, '-')) - new Date(b.createdAt.replace(/\./g, '-')));

    // 일반 사용자에게는 원문 정보 및 비밀 댓글 내용 제어
    if (!isAdmin) {
        postComments = postComments.map(c => {
            if (c.isDeleted) {
                // 삭제된 댓글은 원문 숨김
                const { originalContent, ...safe } = c;
                return safe;
            }
            // 비밀 댓글: 작성자 본인이 아니면 내용 숨김
            if (c.isSecret && c.deviceId !== requestDeviceId) {
                return { ...c, content: '__SECRET__' }; // 클라이언트에서 "비밀 댓글입니다." 처리
            }
            return c;
        });
    }

    // ★2026-12-08 기기 번호(deviceId)는 내보내지 않는다 — 누구나 부르는 목록이라, 그 번호 하나로 남의
    //   「관리자와 대화」 방을 읽고·대신 쓰고·읽음 처리할 수 있었다(대화 주소는 기기 번호만 자격으로 본다 · 독립 검토 재현).
    //   화면은 「내 댓글인가」만 알면 되므로 그 답(isMine)만 붙인다. 관리자는 작성자 기기를 /api/admin/comment-author 로 받는다.
    //   [연계] client/js/notice/comments/promo_comment2.js renderCommentItem · routes/admin_chat.js
    res.json(postComments.map(({ deviceId, ...rest }) => ({ ...rest, isMine: !!requestDeviceId && deviceId === requestDeviceId })));
});

// ============================================================================
// 댓글 등록
// ============================================================================

/**
 * POST /api/comments
 * Body: { postId, parentId?, authorType, deviceId, nickname, content }
 *
 * 새 댓글 또는 답글을 등록한다.
 * - parentId 없음 → 최상위 댓글
 * - parentId 있음 → 해당 댓글의 답글 (관리자만 가능하도록 클라이언트에서 제한)
 * - authorType 'admin'(관리자 배지)은 관리자 열쇠가 맞을 때만 — 아니면 'user' 로 저장한다(2026-12-08)
 */
router.post('/api/comments', (req, res) => {
    const { postId, parentId, authorType, deviceId, nickname, content, isSecret } = req.body;

    // 필수값 검증
    if (!postId || !deviceId || !nickname || !content || !content.trim()) {
        return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
    }

    // 내용 길이 제한 (최대 500자)
    if (content.trim().length > 500) {
        return res.status(400).json({ error: '댓글은 500자 이내로 작성해주세요.' });
    }

    const comments = getComments();

    // parentId가 있으면 해당 댓글이 존재하는지 확인
    if (parentId) {
        const parent = comments.find(c => c.id === parentId);
        if (!parent) {
            return res.status(404).json({ error: '답글을 달 댓글을 찾을 수 없습니다.' });
        }
    }

    const now = getKstString();
    const newComment = {
        id: generateCommentId(),
        postId: String(postId),
        parentId: parentId || null,
        authorType: (authorType === 'admin' && isAdminRequest(req)) ? 'admin' : 'user',   // "user" | "admin" — 관리자 배지는 열쇠가 맞을 때만
        deviceId: String(deviceId),
        nickname: nickname,
        content: content.trim(),
        isSecret: isSecret === true || isSecret === 'true', // 비밀 댓글 여부
        isDeleted: false,
        deletedBy: null,
        originalContent: null,
        isEdited: false,
        createdAt: now,
        updatedAt: now
    };

    comments.push(newComment);
    saveComments(comments);

    res.json({ success: true, comment: newComment });
});

// ============================================================================
// 댓글 수정
// ============================================================================

/**
 * PATCH /api/comments/:id
 * Body: { content, deviceId, isAdmin? }
 *
 * 댓글 내용을 수정한다.
 * - 사용자: deviceId가 일치해야만 수정 가능 (본인 댓글)
 * - 관리자: isAdmin=true 이고 관리자 열쇠가 맞으면 deviceId 검증 없이 수정 가능(열쇠가 안 맞으면 사용자와 같다)
 * 수정 후 isEdited=true, updatedAt 갱신
 */
router.patch('/api/comments/:id', (req, res) => {
    const { id } = req.params;
    const { content, deviceId } = req.body;
    const askedAdmin = !!req.body.isAdmin, isAdmin = askedAdmin && isAdminRequest(req);   // 열쇠가 맞을 때만(2026-12-08)

    if (!content || !content.trim()) {
        return res.status(400).json({ error: '수정할 내용이 필요합니다.' });
    }
    if (content.trim().length > 500) {
        return res.status(400).json({ error: '댓글은 500자 이내로 작성해주세요.' });
    }

    const comments = getComments();
    const idx = comments.findIndex(c => c.id === id);

    if (idx === -1) {
        return res.status(404).json({ error: '댓글을 찾을 수 없습니다.' });
    }

    const comment = comments[idx];

    // 삭제된 댓글은 수정 불가
    if (comment.isDeleted) {
        return res.status(400).json({ error: '삭제된 댓글은 수정할 수 없습니다.' });
    }

    // 권한 검증: 관리자가 아니면 deviceId가 일치해야 함
    if (!isAdmin && comment.deviceId !== String(deviceId)) {
        return res.status(403).json({ error: '수정 권한이 없습니다.' + (askedAdmin ? ADMIN_RETRY_HINT : '') });
    }

    comments[idx] = {
        ...comment,
        content: content.trim(),
        isEdited: true,
        updatedAt: getKstString()
    };

    saveComments(comments);
    res.json({ success: true, comment: comments[idx] });
});

// ============================================================================
// 댓글 삭제 (soft delete)
// ============================================================================

/**
 * DELETE /api/comments/:id
 * Body: { deviceId, isAdmin? }  (deletedBy 는 보내도 쓰지 않는다 — 2026-12-08)
 *
 * 댓글을 소프트 삭제한다. 실제로 제거하지 않고 isDeleted=true로 표시.
 * - originalContent: 삭제 전 원문을 보존 (관리자 원문 보기용)
 * - deletedBy: "user" 또는 "admin" → 화면에 다른 메시지 표시 (서버가 정한다 — 관리자 확인이 되면 admin, 아니면 user · 2026-12-08)
 * - 사용자: deviceId 일치 시만 가능
 * - 관리자: isAdmin=true 이고 관리자 열쇠가 맞으면 무조건 가능(열쇠가 안 맞으면 사용자와 같다)
 */
router.delete('/api/comments/:id', (req, res) => {
    const { id } = req.params;
    const { deviceId } = req.body;   // deletedBy 는 받지 않는다 — 사용자가 「관리자가 삭제」로 적어 보내던 틈(2026-12-08)
    const askedAdmin = !!req.body.isAdmin, isAdmin = askedAdmin && isAdminRequest(req);   // 열쇠가 맞을 때만(2026-12-08)

    const comments = getComments();
    const idx = comments.findIndex(c => c.id === id);

    if (idx === -1) {
        return res.status(404).json({ error: '댓글을 찾을 수 없습니다.' });
    }

    const comment = comments[idx];

    // 이미 삭제된 댓글
    if (comment.isDeleted) {
        return res.status(400).json({ error: '이미 삭제된 댓글입니다.' });
    }

    // 권한 검증
    if (!isAdmin && comment.deviceId !== String(deviceId)) {
        return res.status(403).json({ error: '삭제 권한이 없습니다.' + (askedAdmin ? ADMIN_RETRY_HINT : '') });
    }

    // soft delete: 원문 보존, 삭제 표시
    comments[idx] = {
        ...comment,
        isDeleted: true,
        deletedBy: isAdmin ? 'admin' : 'user',
        originalContent: comment.content, // 원문 보존
        content: '',                       // 본문 비움
        updatedAt: getKstString()
    };

    saveComments(comments);
    res.json({ success: true });
});

// ============================================================================
// 댓글 수 일괄 조회 (게시글 목록 표시용)
// ============================================================================

/**
 * GET /api/comments/counts
 *
 * 전체 게시글의 댓글 수를 { "postId": count } 형식으로 반환한다.
 * 삭제 여부 관계없이 해당 postId에 속한 모든 댓글 수를 집계.
 */
router.get('/api/comments/counts', (req, res) => {
    const comments = getComments();
    const counts = {};
    comments.forEach(c => {
        const pid = String(c.postId);
        counts[pid] = (counts[pid] || 0) + 1;
    });
    res.json(counts);
});

// ============================================================================
// 댓글 영구 삭제 (관리자 전용)
// ============================================================================

/**
 * DELETE /api/comments/:id/permanent
 * Body: { isAdmin: true } + 헤더 X-Admin-Token(관리자 열쇠 — 2026-12-08부터 이것이 자격이다)
 *
 * soft-delete된 댓글을 완전히 제거한다.
 * 해당 댓글에 달린 답글도 함께 제거한다.
 * - 관리자만 사용 가능
 * - isDeleted=true인 댓글에만 허용 (먼저 soft-delete 후 영구 삭제)
 */
router.delete('/api/comments/:id/permanent', (req, res) => {
    const { id } = req.params;
    if (!isAdminRequest(req)) {   // 본문 isAdmin 은 보지 않는다 — 열쇠가 맞아야 한다(2026-12-08)
        return res.status(403).json({ error: '관리자만 영구 삭제할 수 있습니다.' + ADMIN_RETRY_HINT });
    }

    const comments = getComments();
    const idx = comments.findIndex(c => c.id === id);

    if (idx === -1) {
        return res.status(404).json({ error: '댓글을 찾을 수 없습니다.' });
    }

    const comment = comments[idx];

    if (!comment.isDeleted) {
        return res.status(400).json({ error: '영구 삭제는 이미 삭제된 댓글에만 가능합니다.' });
    }

    // 해당 댓글과 그 답글을 모두 제거
    const filtered = comments.filter(c => c.id !== id && c.parentId !== id);
    saveComments(filtered);

    res.json({ success: true });
});

module.exports = router;
