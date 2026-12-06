/**
 * ============================================================================
 * 파일명: routes/content.js
 * 역할: 공지사항, 홍보 게시판, 파일 업로드 API 라우트
 * ============================================================================
 *
 * [설명]
 * 이 파일은 콘텐츠 관련 CRUD(생성/조회/수정/삭제) API를 관리합니다.
 * - 공지사항: GET/POST /api/notice, GET/POST /api/notices, DELETE /api/notice/:id
 * - 홍보 게시판: GET/POST /api/promo, GET /api/promo/:id, DELETE /api/promo/:id
 *   (2026-11-29) GET /api/promo/:id?lite=1 — 글을 열 때 본문 속 사진(base64)을 「사진 주소 + 가로·세로」로 바꿔 글자만 먼저(services/promo_images.js)
 *   · GET /api/promo/:id/img/:n — 그 사진 파일 · GET /api/promo/:id/full — 고치기용 원본(조회수 안 올림)
 * - 파일 업로드: POST /api/upload (이미지), POST /api/upload-file (문서)
 * - (2026-12-06) 위의 쓰기(POST·DELETE) 10곳은 전부 관리자만 — requireContentAdmin(X-Admin-Token). 읽기(GET)는 누구나.
 *
 * [연계 파일]
 * - services/cache_manager.js → dataCache.notice, dataCache.promo 캐시 업데이트
 * - services/upload_manager.js → upload(이미지), uploadFile(문서) 미들웨어
 * - config/server_config.js → DATA_DIR 경로
 * - services/admin_auth.js → requireAdminToken(쓰기 주소의 관리자 확인) · 화면 짝: client/js/admin/admin.js fetch 래퍼
 * - server.js → app.use()로 이 라우터 등록
 *
 * [초보자를 위한 안내]
 * 공지사항은 관리자가 작성하여 앱 상단에 팝업으로 표시되는 알림입니다.
 * 홍보 게시판은 관련 기관/단체의 홍보 글을 게시하는 공간입니다.
 * 파일 업로드는 이미지(jpg, png 등)와 문서(엑셀, 한글, PDF)를 지원합니다.
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');
const { dataCache } = require('../services/cache_manager');
const { upload } = require('../services/upload_manager');
const { writeFileAtomic } = require('../services/atomic_write');
const promoImages = require('../services/promo_images');
// 이 파일의 「쓰기」 주소는 전부 관리자만(2026-12-06) — 게시글 · 팝업 공지 · 게시판 종류 · 파일 올리기.
//   종전에는 확인이 없어 주소만 알면 누구나 글·공지를 쓰고 고치고 지우고 파일을 올릴 수 있었다. 읽기(GET)는 그대로 누구나.
//   화면은 admin/admin.js 의 fetch 래퍼가 이 주소들의 POST·DELETE 에 X-Admin-Token 을 붙인다(푸시 발송 routes/push.js 와 같은 방식).
const { requireAdminToken } = require('../services/admin_auth');
/**
 * 이 파일의 쓰기 주소(게시글·팝업 공지·게시판 종류·파일 올리기) 앞에 서는 관리자 확인. 열쇠가 맞으면 통과, 아니면 401(파일은 건드리지 않는다).
 * 열쇠가 **아예 없이** 온 요청은 대개 「배포 전부터 켜져 있던 앱」이다 — 메모리에 남은 옛 admin.js 는 이 주소에
 * 열쇠를 안 붙인다. 그 화면은 서버 글귀를 그대로 띄우므로(promo.js 「저장 실패: …」·「삭제 실패: …」)
 * 여기서 「앱을 닫았다 다시 열기」를 알려 준다. 다시 열면 풀린다 — index2.html 은 서비스워커가 건드리지 않고
 * (client/sw.js BLACKLIST_EXACT) 늘 서버 것을 받아, 새 ?v= 번호의 새 admin.js 를 싣는다.
 * (처음에는 「배포 뒤 첫 실행에 서비스워커가 옛 화면을 준다」고 적었으나 틀렸다 — 두 번째 독립 검토가 sw.js 로 바로잡음.)
 * ⚠파일 올리기 주소에서는 multer(upload.single) **앞에** 둔다 — 뒤에 두면 거절하기 전에 파일이 이미 저장된다.
 * 예: 열쇠 없는 POST /api/promo → 401 { error: '… 앱을 완전히 닫았다 다시 연 뒤 …', code: 'ADMIN_AUTH_REQUIRED' }
 * @param {import('express').Request} req @param {import('express').Response} res @param {function} next
 * @returns {void}
 * [연계] ← 아래 쓰기 주소 10곳(POST·DELETE) / → services/admin_auth.js requireAdminToken / 시험 scripts/test_promo_admin_guard.js
 */
function requireContentAdmin(req, res, next) {
    if (!req.get('X-Admin-Token')) {
        return res.status(401).json({
            error: '관리자 확인이 되지 않아 처리하지 못했습니다. 앱을 완전히 닫았다 다시 연 뒤(관리자 로그인도 확인) 다시 해 주세요.',
            code: 'ADMIN_AUTH_REQUIRED'
        });
    }
    return requireAdminToken(req, res, next);
}

// ============================================================================
// 공지사항 API
// ============================================================================

// 단일 공지사항 조회
router.get('/api/notice', (req, res) => {
    if (dataCache.notice) res.json(dataCache.notice);
    else res.json({ isActive: false });
});

// 단일 공지사항 저장/수정
router.post('/api/notice', requireContentAdmin, (req, res) => {
    const newNotice = req.body;

    if (typeof newNotice.isActive !== 'boolean') {
        return res.status(400).json({ error: '잘못된 데이터 형식' });
    }

    try {
        const filePath = path.join(DATA_DIR, 'notice.json');
        fs.writeFileSync(filePath, JSON.stringify(newNotice, null, 2), 'utf8');

        // 메모리 캐시 즉시 갱신 (5초 주기 refreshCache 기다리지 않고 사용자에게 즉시 반영)
        // [참고] dataCache.lastUpdate.notice 는 이전에 Date.now() 로 set 했으나
        //   누구도 read 하지 않는 dead code 라 제거. cache_manager 의 refreshCache 가
        //   파일 mtime 으로 자동 갱신하므로 일관성에 영향 없음.
        dataCache.notice = newNotice;

        res.json({ success: true, message: '공지사항이 저장되었습니다.' });
    } catch (e) {
        console.error('공지 저장 실패:', e);
        res.status(500).json({ error: '저장 실패' });
    }
});

// 다중 공지사항 목록 조회 (활성/만료 분리)
router.get('/api/notices', (req, res) => {
    try {
        const filePath = path.join(DATA_DIR, 'notices.json');
        let notices = [];

        if (fs.existsSync(filePath)) {
            notices = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } else {
            if (dataCache.notice && dataCache.notice.isActive) {
                notices = [dataCache.notice];
            }
        }

        const now = new Date();
        const active = [];
        const expired = [];

        notices.forEach(n => {
            if (n.expiresAt) {
                const expDate = new Date(n.expiresAt.replace(' ', 'T') + ':00');
                if (isNaN(expDate.getTime())) {
                    // 날짜 파싱 실패 시 isActive 기준으로 분류
                    (n.isActive ? active : expired).push(n);
                } else if (expDate > now && n.isActive !== false) {
                    active.push(n);
                } else {
                    expired.push(n);
                }
            } else if (n.isActive) {
                active.push(n);
            } else {
                expired.push(n);
            }
        });

        res.json({ active, expired });
    } catch (e) {
        console.error('공지 목록 조회 실패:', e);
        res.json({ active: [], expired: [] });
    }
});

// 다중 공지사항 저장/수정
router.post('/api/notices', requireContentAdmin, (req, res) => {
    const newNotice = req.body;

    try {
        const filePath = path.join(DATA_DIR, 'notices.json');
        let notices = [];

        if (fs.existsSync(filePath)) {
            notices = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        const existingIdx = notices.findIndex(n => String(n.id) === String(newNotice.id));
        if (existingIdx >= 0) {
            notices[existingIdx] = newNotice;
        } else {
            notices.unshift(newNotice);
        }

        fs.writeFileSync(filePath, JSON.stringify(notices, null, 2), 'utf8');

        if (newNotice.isActive) {
            const singlePath = path.join(DATA_DIR, 'notice.json');
            fs.writeFileSync(singlePath, JSON.stringify(newNotice, null, 2), 'utf8');
            dataCache.notice = newNotice;
        }

        res.json({ success: true });
    } catch (e) {
        console.error('공지 저장 실패:', e);
        res.status(500).json({ error: '저장 실패' });
    }
});

// 공지사항 삭제
router.delete('/api/notice/:id', requireContentAdmin, (req, res) => {
    const id = req.params.id; // 문자열 그대로 유지 (타입 불일치 방지)

    try {
        const filePath = path.join(DATA_DIR, 'notices.json');
        let notices = [];

        if (fs.existsSync(filePath)) {
            notices = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        notices = notices.filter(n => String(n.id) !== String(id));
        fs.writeFileSync(filePath, JSON.stringify(notices, null, 2), 'utf8');

        // 현재 활성 공지(notice.json / dataCache)가 삭제 대상이면 함께 정리
        if (dataCache.notice && String(dataCache.notice.id) === String(id)) {
            dataCache.notice = { isActive: false };
            const singlePath = path.join(DATA_DIR, 'notice.json');
            fs.writeFileSync(singlePath, JSON.stringify({ isActive: false }, null, 2), 'utf8');
        }

        res.json({ success: true });
    } catch (e) {
        console.error('공지 삭제 실패:', e);
        res.status(500).json({ error: '삭제 실패' });
    }
});

// ============================================================================
// 게시판(카테고리) 관리 API
// ============================================================================

// 게시판 목록 조회
router.get('/api/boards', (req, res) => {
    if (dataCache.boards) res.json(dataCache.boards);
    else {
        // 파일에서 직접 로드 시도
        const filePath = path.join(DATA_DIR, 'boards.json');
        if (fs.existsSync(filePath)) {
            try {
                const boards = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                dataCache.boards = boards;
                res.json(boards);
            } catch (e) {
                res.json([]);
            }
        } else {
            res.json([]);
        }
    }
});

// 게시판 저장 (추가/수정)
router.post('/api/boards', requireContentAdmin, (req, res) => {
    const boardData = req.body;
    if (!boardData.name) {
        return res.status(400).json({ error: '게시판 이름은 필수입니다.' });
    }

    try {
        const filePath = path.join(DATA_DIR, 'boards.json');
        let boards = [];

        if (fs.existsSync(filePath)) {
            boards = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        if (boardData.id) {
            // 수정
            const index = boards.findIndex(b => b.id === boardData.id);
            if (index !== -1) {
                boards[index] = { ...boards[index], ...boardData };
            } else {
                return res.status(404).json({ error: '게시판을 찾을 수 없습니다.' });
            }
        } else {
            // 신규: ID는 대문자 영문으로 생성
            const newId = 'BOARD_' + Date.now();
            const maxOrder = boards.reduce((max, b) => Math.max(max, b.sortOrder || 0), 0);
            const newBoard = {
                id: newId,
                name: boardData.name,
                badgeText: boardData.badgeText || boardData.name.substring(0, 2),
                badgeColor: boardData.badgeColor || '#94a3b8',
                sortOrder: maxOrder + 1,
                isDefault: false,
                createdAt: new Date().toISOString()
            };
            boards.push(newBoard);
        }

        fs.writeFileSync(filePath, JSON.stringify(boards, null, 2), 'utf8');
        dataCache.boards = boards;
        // dataCache.lastUpdate.boards 는 dead code 로 제거 (refreshCache 가 mtime 으로 자동 갱신)

        res.json({ success: true, boards });
    } catch (e) {
        console.error('게시판 저장 실패:', e);
        res.status(500).json({ error: '저장 실패' });
    }
});

// 게시판 순서 일괄 변경
router.post('/api/boards/reorder', requireContentAdmin, (req, res) => {
    const { order } = req.body; // [{ id, sortOrder }, ...]
    if (!Array.isArray(order)) {
        return res.status(400).json({ error: '올바른 순서 데이터가 필요합니다.' });
    }

    try {
        const filePath = path.join(DATA_DIR, 'boards.json');
        let boards = [];

        if (fs.existsSync(filePath)) {
            boards = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        order.forEach(item => {
            const board = boards.find(b => b.id === item.id);
            if (board) board.sortOrder = item.sortOrder;
        });

        boards.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));

        fs.writeFileSync(filePath, JSON.stringify(boards, null, 2), 'utf8');
        dataCache.boards = boards;
        // dataCache.lastUpdate.boards 는 dead code 로 제거 (refreshCache 가 mtime 으로 자동 갱신)

        res.json({ success: true, boards });
    } catch (e) {
        console.error('게시판 순서 변경 실패:', e);
        res.status(500).json({ error: '순서 변경 실패' });
    }
});

// 게시판 삭제
router.delete('/api/boards/:id', requireContentAdmin, (req, res) => {
    const id = req.params.id;

    try {
        const filePath = path.join(DATA_DIR, 'boards.json');
        let boards = [];

        if (fs.existsSync(filePath)) {
            boards = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        const target = boards.find(b => b.id === id);
        if (!target) {
            return res.status(404).json({ error: '게시판을 찾을 수 없습니다.' });
        }

        // 해당 게시판에 속한 게시글 수 확인
        const promoPath = path.join(DATA_DIR, 'promo.json');
        let posts = [];
        if (fs.existsSync(promoPath)) {
            posts = JSON.parse(fs.readFileSync(promoPath, 'utf8'));
        }
        const postsInBoard = posts.filter(p => p.category === id);
        if (postsInBoard.length > 0) {
            return res.status(400).json({
                error: `이 게시판에 ${postsInBoard.length}개의 게시글이 있습니다. 게시글을 먼저 삭제하거나 다른 게시판으로 이동해주세요.`
            });
        }

        boards = boards.filter(b => b.id !== id);
        fs.writeFileSync(filePath, JSON.stringify(boards, null, 2), 'utf8');
        dataCache.boards = boards;
        // dataCache.lastUpdate.boards 는 dead code 로 제거 (refreshCache 가 mtime 으로 자동 갱신)

        res.json({ success: true });
    } catch (e) {
        console.error('게시판 삭제 실패:', e);
        res.status(500).json({ error: '삭제 실패' });
    }
});

// ============================================================================
// 홍보 게시판 API
// ============================================================================

// ----------------------------------------------------------------------------
// 공지 조회수 — promo.json 과 따로 둔다(2026-11-28)
//   왜: 종전에는 글을 열 때마다 promo.json 전체(운영 9.5MB — 본문 속 사진 base64)를 읽고, 조회수 1 을 올려 전체를 다시 썼다.
//       동기식이라 그동안 서버가 다른 요청을 못 받았고, 공지가 쌓일수록 길어졌다. 사용자 「조회수만 작은 파일에 따로 … 반영해줘」.
//   promo_views.json = { count: { <글 id>: 조회수 }, adminDay: { <글 id>: 'YYYY-MM-DD'(관리자가 마지막으로 센 KST 날) } } — 글 60개면 수 KB.
//   옮겨 오기: 이 파일에 아직 없는 글은 promo.json 의 views·adminViewDate 를 이어받는다(따로 옮기는 작업 없음). promo.json 의 views 는 더 고치지 않는다.
//   [연계] ← GET /api/promo(목록 — 조회수를 여기 값으로 바꿔 보냄) · GET /api/promo/:id(조회수 +1) · cloud_backup.js(매일 백업 목록)
// ----------------------------------------------------------------------------
const PROMO_VIEWS_FILE = 'promo_views.json';
/** 조회수 파일을 읽는다(없거나 깨졌으면 빈 꼴). 작아서 매번 읽는다(서버 밖에서 바뀌어도 바로 맞는다). @returns {{count:object, adminDay:object}} */
function readPromoViews() {
    let v = null;
    try { v = JSON.parse(fs.readFileSync(path.join(DATA_DIR, PROMO_VIEWS_FILE), 'utf8')); } catch (e) { v = null; }   // 처음엔 파일이 없다 — 빈 꼴로 시작
    if (!v || typeof v !== 'object') v = {};
    if (!v.count || typeof v.count !== 'object') v.count = {};
    if (!v.adminDay || typeof v.adminDay !== 'object') v.adminDay = {};
    return v;
}
/** 글의 조회수 — 조회수 파일에 있으면 그 값, 없으면 promo.json 의 옛 값. 예: promoViewsOf({id:1, views:5}, {count:{1:9}}) → 9 */
function promoViewsOf(post, views) {
    const c = views.count[String(post && post.id)];
    return typeof c === 'number' ? c : ((post && post.views) || 0);
}
/** 목록에 조회수 파일의 값을 입혀 새 배열로(원본 캐시는 건드리지 않는다). */
function withPromoViews(posts) {
    const views = readPromoViews();
    return posts.map(p => ({ ...p, views: promoViewsOf(p, views) }));
}

// 게시글 목록 조회
// - 기본(쿼리 없음): 일반 사용자 홍보 게시판(promo.js)이 자체적으로 client-side
//   slice 로 페이지네이션 하므로 기존처럼 raw 배열을 그대로 반환 (하위호환).
// - ?page= 있을 때만: 최신순 정렬 + { data, pagination } 새 포맷 (관리자 모달 전용).
router.get('/api/promo', (req, res) => {
    const all = Array.isArray(dataCache.promo) ? dataCache.promo : [];

    if (req.query.page != null) {
        // 최신순 정렬: 항목별 단일 정렬 키 산출(id 우선, 없으면 createdAt → epoch)
        // 후 키 역순 비교. 한쪽에만 id 가 있는 혼합 데이터에서도 일관된 결과.
        const keyOf = p => (p && p.id != null)
            ? p.id
            : new Date((p && p.createdAt) || 0).getTime();
        const sorted = withPromoViews(all).sort((a, b) => keyOf(b) - keyOf(a));
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const rawLimit = parseInt(req.query.limit, 10) || 15;
        const limit = Math.min(200, Math.max(1, rawLimit));
        const total = sorted.length;
        const totalPages = Math.max(1, Math.ceil(total / limit));
        const offset = (page - 1) * limit;
        return res.json({
            data: sorted.slice(offset, offset + limit),
            pagination: { page, limit, total, totalPages }
        });
    }

    // ?lite=1 (2026-11-28): 목록 화면·새 글 N 확인용 — 제목·분류·날짜·고정·조회수만 보낸다(본문·첨부 제외).
    //   왜: 본문에 사진이 base64 로 들어 있어 목록 전체가 9.5MB(운영 60개, 98% 가 사진)였고, 공지가 쌓일수록 목록이 느려졌다.
    //   본문은 글을 열 때 GET /api/promo/:id 로 받는다. 관리자 화면들은 본문이 필요해 종전대로 lite 없이 부른다.
    //   [연계] ← client/js/notice/board/promo.js loadPromoPosts · notice/hub/notice_hub.js refreshBadges · admin/admin_collect.js initPromoBadges
    if (req.query.lite != null) {
        return res.json(withPromoViews(all).map(p => ({
            id: p.id, title: p.title, category: p.category, isPinned: p.isPinned,
            createdAt: p.createdAt, views: p.views
        })));
    }

    // 기존 동작: raw array (일반 사용자 화면 호환)
    res.json(withPromoViews(all));
});

// 게시글 상세 조회 (조회수 증가)
// - 글은 메모리 캐시(dataCache.promo — cache_manager 가 파일이 바뀌면 다시 읽고, 저장·삭제가 바로 바꿔 넣는다)에서 꺼낸다.
// - 조회수는 promo_views.json 에만 쓴다(위 「공지 조회수」 — 2026-11-28, 종전에는 promo.json 9.5MB 를 매번 읽고 다시 썼다).
router.get('/api/promo/:id', (req, res) => {
    const id = req.params.id;
    try {
        let posts = Array.isArray(dataCache.promo) ? dataCache.promo : null;
        if (!posts) {   // 서버가 막 떠서 캐시가 아직 비었을 때만 파일에서
            const filePath = path.join(DATA_DIR, 'promo.json');
            posts = fs.existsSync(filePath) ? (JSON.parse(fs.readFileSync(filePath, 'utf8') || '[]')) : [];
        }

        const post = posts.find(p => String(p.id) === String(id));
        if (!post) {
            return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });
        }

        // 조회수 증가 로직
        // - 관리자 기기(?admin=true)인 경우: 하루에 1회만 조회수 증가
        //   → 해당 게시글을 관리자가 오늘 이미 셌으면 증가하지 않음
        // - 일반 사용자인 경우: 기존과 동일하게 매번 +1
        const isAdmin = req.query.admin === 'true';
        const now = new Date();
        const kstDate = new Date(now.getTime() + (9 * 60 * 60 * 1000));
        const todayStr = kstDate.toISOString().split('T')[0];

        const views = readPromoViews(), key = String(post.id);
        let count = promoViewsOf(post, views);
        const adminDay = views.adminDay[key] || post.adminViewDate;   // 옛 기록(promo.json adminViewDate)도 이어받는다
        if (!(isAdmin && adminDay === todayStr)) {
            count += 1;
            views.count[key] = count;
            if (isAdmin) views.adminDay[key] = todayStr;   // 관리자 조회 날짜 기록 (하루 1회 제한용, 화면에는 표시되지 않음)
            try {
                writeFileAtomic(path.join(DATA_DIR, PROMO_VIEWS_FILE), JSON.stringify(views), 'utf8');
            } catch (e) {
                console.warn('[공지] 조회수 저장 실패 — 글은 보여 주되 이번 조회는 안 세어진다:', e && e.message);
            }
        }

        // ?lite=1 — 본문 안 사진을 「주소 + 가로·세로」로 바꿔 글자만 먼저 보낸다(앱 게시글 창 — 사진은 따로 받는 동안 그 크기만큼 스켈레톤, 2026-11-29)
        if (req.query.lite === '1') return res.json({ ...post, views: count, content: promoImages.lite(post.id, post.content) });
        res.json({ ...post, views: count });
    } catch (e) {
        console.error('상세 조회 실패:', e);
        res.status(500).json({ error: '서버 오류' });
    }
});

/**
 * 게시글 본문 안 n번째 사진 파일. 예: GET /api/promo/1795180541833/img/0?v=1a2b3c4d → image/jpeg
 * v(사진 지문)가 주소에 들어 있어 사진이 바뀌면 주소가 바뀐다 — 그래서 오래 저장해 둬도 된다(1일).
 * [연계] ← services/promo_images.lite 가 만든 주소 · client promo.js 게시글 창
 */
router.get('/api/promo/:id/img/:n', (req, res) => {
    const all = Array.isArray(dataCache.promo) ? dataCache.promo : [];
    const post = all.find(p => p && String(p.id) === String(req.params.id));
    const n = parseInt(req.params.n, 10);
    const im = post && Number.isInteger(n) && n >= 0 ? promoImages.nth(post.content, n) : null;
    if (!im) return res.status(404).json({ error: '사진을 찾을 수 없습니다.' });
    // 주소의 v 가 지금 사진과 다르면(그 사이 글이 고쳐져 사진 순서가 바뀜) 저장하지 않게 — 옛 주소에 새 사진이 하루 동안 남지 않게(검토 지적 2026-11-29)
    const fresh = !req.query.v || String(req.query.v) === im.v;
    res.set('Cache-Control', fresh ? 'public, max-age=86400' : 'no-store').type(im.mime).send(im.buf);
});

/** 고치기용 원본 본문 — 조회수를 올리지 않는다(종전 [수정]은 목록의 본문을 썼는데 목록에서 본문을 뺐다). [연계] ← client promo.js editPromoPost */
router.get('/api/promo/:id/full', (req, res) => {
    const all = Array.isArray(dataCache.promo) ? dataCache.promo : [];
    const post = all.find(p => p && String(p.id) === String(req.params.id));
    if (!post) return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });
    res.set('Cache-Control', 'no-store').json(post);
});

// 게시글 저장/수정 — 관리자만(X-Admin-Token, 없거나 틀리면 401 · 파일은 건드리지 않는다)
router.post('/api/promo', requireContentAdmin, (req, res) => {
    const postData = req.body;
    if (!postData.title || !postData.content) {
        return res.status(400).json({ error: '제목과 내용은 필수입니다.' });
    }

    try {
        const filePath = path.join(DATA_DIR, 'promo.json');
        let posts = [];

        if (fs.existsSync(filePath)) {
            const fileContent = fs.readFileSync(filePath, 'utf8');
            if (fileContent) posts = JSON.parse(fileContent);
        }

        // KST 시간 포맷 헬퍼
        const getKstString = () => {
            const now = new Date();
            const kstOffset = 9 * 60 * 60 * 1000;
            const kstDate = new Date(now.getTime() + kstOffset);
            const yyyy = kstDate.getUTCFullYear();
            const mm = String(kstDate.getUTCMonth() + 1).padStart(2, '0');
            const dd = String(kstDate.getUTCDate()).padStart(2, '0');
            const hh = String(kstDate.getUTCHours()).padStart(2, '0');
            const min = String(kstDate.getUTCMinutes()).padStart(2, '0');
            return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
        };

        if (postData.id) {
            // 수정
            const index = posts.findIndex(p => String(p.id) === String(postData.id));
            if (index !== -1) {
                posts[index] = {
                    ...posts[index],
                    ...postData,
                    category: postData.category || posts[index].category || 'PROMO',
                    isPinned: postData.isPinned !== undefined ? postData.isPinned : (posts[index].isPinned || false),
                    // 댓글 허용 여부: 명시적으로 전달된 경우에만 업데이트, 그 외 기존값 유지
                    allowComments: postData.allowComments !== undefined ? postData.allowComments : (posts[index].allowComments !== undefined ? posts[index].allowComments : false),
                    attachments: postData.attachments || posts[index].attachments || [],
                    // 마크다운 글 표시(2026-10-20): 'md' 만 받는다 — 안 보내면 기존값 유지(...posts[index])
                    format: postData.format === 'md' ? 'md' : posts[index].format,
                    updatedAt: getKstString()
                };
            } else {
                return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });
            }
        } else {
            // 신규
            const newPost = {
                id: Date.now(),
                title: postData.title,
                content: postData.content,
                category: postData.category || 'PROMO',
                isPinned: postData.isPinned || false,
                // 댓글 허용 여부: 기본값 false (관리자가 명시적으로 켜야 활성화)
                allowComments: postData.allowComments || false,
                attachments: postData.attachments || [],
                // 마크다운으로 불러온 글이면 'md' — 화면이 단계별 간격·글자 크기를 건다(style.css .promo-md, 2026-10-20)
                ...(postData.format === 'md' ? { format: 'md' } : {}),
                createdAt: getKstString(),
                updatedAt: getKstString(),
                views: 0
            };
            posts.unshift(newPost);
        }

        fs.writeFileSync(filePath, JSON.stringify(posts, null, 2), 'utf8');

        dataCache.promo = posts;
        // dataCache.lastUpdate.promo 는 dead code 로 제거 (refreshCache 가 mtime 으로 자동 갱신)

        res.json({ success: true, message: '게시글이 저장되었습니다.' });
    } catch (e) {
        console.error('게시글 저장 실패:', e);
        res.status(500).json({ error: '저장 실패' });
    }
});

// 게시글 삭제
router.delete('/api/promo/:id', requireContentAdmin, (req, res) => {   // 관리자만(2026-12-06)
    const id = req.params.id;
    try {
        const filePath = path.join(DATA_DIR, 'promo.json');
        let posts = [];
        if (fs.existsSync(filePath)) {
            posts = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }

        const initialLength = posts.length;
        posts = posts.filter(p => String(p.id) !== String(id));

        if (posts.length === initialLength) {
            return res.status(404).json({ error: '게시글을 찾을 수 없습니다.' });
        }

        fs.writeFileSync(filePath, JSON.stringify(posts, null, 2), 'utf8');
        dataCache.promo = posts;

        res.json({ success: true, message: '삭제되었습니다.' });
    } catch (e) {
        console.error('삭제 실패:', e);
        res.status(500).json({ error: '삭제 실패' });
    }
});

// ============================================================================
// 파일 업로드 API
// ============================================================================

// 이미지 업로드
router.post('/api/upload', requireContentAdmin, upload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: '파일이 없습니다.' });
    }

    let fileUrl;
    if (req.file.path && /^https?:\/\//.test(req.file.path)) {
        fileUrl = req.file.path;
    } else {
        fileUrl = `/uploads/${req.file.filename}`;
    }

    res.json({ url: fileUrl, filename: req.file.filename, originalName: req.file.originalname });
});

// 문서 파일 업로드 (엑셀, 한글, PDF 등)
router.post('/api/upload-file', requireContentAdmin, (req, res, next) => {
    const uploadHandler = global.uploadFile || upload;
    uploadHandler.single('file')(req, res, (err) => {
        if (err) {
            console.error('파일 업로드 오류:', err);
            return res.status(500).json({ error: '파일 업로드 실패: ' + err.message });
        }

        if (!req.file) {
            return res.status(400).json({ error: '파일이 없습니다.' });
        }

        // 한글 파일명 깨짐 방지
        let originalName = req.file.originalname;
        try {
            originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
        } catch (e) {
            console.warn('파일명 인코딩 변환 실패:', e.message);
        }

        let fileUrl;
        if (req.file.path && /^https?:\/\//.test(req.file.path)) {
            fileUrl = req.file.path;
        } else {
            fileUrl = `/uploads/${req.file.filename}`;
        }

        const fileSize = req.file.size || 0;

        res.json({
            success: true,
            url: fileUrl,
            filename: req.file.filename,
            originalName: originalName,
            size: fileSize,
            type: req.file.mimetype || 'application/octet-stream'
        });
    });
});

module.exports = router;
