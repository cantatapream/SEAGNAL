/**
 * ============================================================================
 * 파일명: local_server/routes/admin_chat.js
 * 역할  : 「관리자와 대화」(사용자 ↔ 관리자 1:1 채팅) 서버. 옛 「제보」를 대신한다(2026-12-08 사용자 확정).
 *         사용자(기기)마다 대화방 하나 · 글과 사진(한 번에 3장, 장당 100KB 이하) · 읽음/안 읽음 ·
 *         종료(관리자 정리용 — 사용자가 다시 쓰면 다시 열림) · 새 메시지 푸시(관리자 쪽은 읽은 뒤 첫 메시지만) · 30일 지난 사진 자동 정리(글은 보관) ·
 *         기기 비밀 열쇠(X-Chat-Secret) · 대화방 삭제 · 보낸 곳 이름표(앱·모바일 웹·PC 웹 — SOURCES).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : config/server_config.js(DATA_DIR·UPLOAD_DIR·FILES) · services/atomic_write.js(파일 안전 저장)
 *                    services/admin_auth.js(requireAdminToken) · services/admin_push.js(관리자 기기 푸시)
 *                    services/firebase_admin_lazy.js(사용자 푸시) · routes/report.js(getActiveReportBlock — 제보 차단 여부)
 *  - 서버 API      : 사용자 — GET /api/admin-chat/room · GET /api/admin-chat/unread · POST /api/admin-chat/messages
 *                    관리자 — GET /api/admin-chat/rooms · GET /api/admin-chat/rooms/:key · POST /api/admin-chat/rooms/:key/messages
 *                             POST /api/admin-chat/rooms/:key/close · POST …/reset-secret(기기 열쇠 초기화) · GET /api/admin-chat/pending-count
 *                             DELETE /api/admin-chat/rooms/:key (대화방 통째 삭제 — 글·사진·열쇠)
 *                    공용   — GET /api/admin-chat/image/:file (사진 — 이름에 대화방 열쇠+무작위 24자)
 *  - 데이터 파일   : data/admin_chat/rooms/<열쇠>.json (사람마다 파일 하나) · data/uploads/admin_chat/<열쇠>_<무작위>.jpg
 *                    data/admin_chat/_migrated_reports.json (옛 reports.json 을 옮겼다는 표시 — 옛 파일은 그대로 둔다)
 *  - 나를 쓰는 곳  : server.js(app.use · 매일 00:01 cleanupOldChatPhotos) · client/js/engagement/report_user.js(사용자 화면)
 *                    client/js/admin/admin_chat.js(관리자 화면) · 시험 local_server/scripts/test_admin_chat.js
 * [로드 순서] server.js 가 routes/report.js 다음에 붙인다(차단 확인 함수를 쓰므로).
 * ============================================================================
 *
 * [읽음의 뜻]
 *   대화방마다 userReadSeq(사용자가 본 마지막 번호) · adminReadSeq(관리자가 본 마지막 번호)를 둔다.
 *   메시지 번호(seq)가 그 값 이하면 상대가 읽은 것이다. 대화방을 「보고 있는 동안」의 확인(markRead=1)이 값을 올린다.
 *
 * [동시에 쓰기] Node 는 한 줄로 돌고 파일 읽기·쓰기가 모두 동기라, 한 요청의 「읽고-고치고-쓰기」 사이에
 *   다른 요청이 끼지 않는다. 쓰기는 임시 파일에 쓴 뒤 바꿔 끼운다(atomic_write — 쓰는 도중 꺼져도 옛 파일이 남는다).
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { DATA_DIR, UPLOAD_DIR, FILES } = require('../config/server_config');
const { writeFileAtomic } = require('../services/atomic_write');
const { requireAdminToken } = require('../services/admin_auth');
const { getAdmin } = require('../services/firebase_admin_lazy');
const { getActiveReportBlock } = require('./report');

let sendAdminPush = null;
// 「닿았나」까지 보는 발송(평소 앱 0대여도 관리자 앱으로 닿았으면 「보냈다」 — 관리자 앱 4-27, 2026-12-16). 종전 sendAdminPush 는 평소 앱 수만 세서,
//   평소 앱에 관리자 기기가 없으면 관리자 앱으로는 갔는데도 「못 갔다」로 보고 글마다 다시 울렸다.
try { sendAdminPush = require('../services/admin_push').sendAdminPushReached; } catch (e) { /* 관리자 푸시 서비스가 없으면 보내지 않는다 */ }

const CHAT_DIR = path.join(DATA_DIR, 'admin_chat');
const ROOMS_DIR = path.join(CHAT_DIR, 'rooms');
const IMAGE_DIR = path.join(UPLOAD_DIR, 'admin_chat');
const MIGRATION_MARK = path.join(CHAT_DIR, '_migrated_reports.json');
for (const d of [ROOMS_DIR, IMAGE_DIR]) { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); }

const MAX_TEXT = 1000;                 // 메시지 한 개 글자 수 (옛 제보 내용 한도와 같다)
const MAX_IMAGES = 3;                  // 한 번에 보낼 사진 (사용자 확정 — 전체 장수 제한은 없다)
const MAX_IMAGE_BYTES = 100 * 1024;    // 사진 한 장 (사용자 확정 100KB — 화면이 먼저 줄이고 서버가 한 번 더 막는다)
const TOPICS = ['오류 제보', '기능 건의', '기타 문의'];
// 어디서 보냈나(사용자 확정 2026-12-10 「pc에서 1:1 문의준것과 휴대폰 웹 브라우져에서 문의준것 그리고 앱을 통해 문의준것에 대한 구분이
// 되었으면 좋겠는데 관리자 페이지에서」). 화면(report_user.js chatSource)이 정해 보낸다 — 앱 = 우리 안드로이드 앱 안, mobile = 휴대폰·태블릿 브라우저,
// pc = 컴퓨터 브라우저. 사용자가 보내는 값이라 꾸밀 수 있다 — 관리자가 알아보는 이름표일 뿐 어떤 판단에도 쓰지 않는다.
// 이 기능 전 화면·옛 제보에서 옮긴 글은 값이 없다(모름 — 이름표를 안 붙인다).
const SOURCES = ['app', 'ios', 'mobile', 'pc'];   // ios = 아이폰·아이패드(사파리 탭·홈 화면 아이콘 — 사용자 확정 2026-12-12)
// 보관(사용자 확정 2026-12-08 — 옛 「1년 보관」(2026-09-09)을 대화에는 쓰지 않는다):
//   「1년 지우는 규칙을 적용하지 말자. 단 우리 대화 내용을 서버에 저장하는데 서버에 용량 고려하여 텍스트만 계속 유지
//    저장하고 텍스트 이외의 사진파일은 30일간 보관 후 사진파일은 서버에서 날리자」
//   → 글은 지우지 않는다. 사진만 메시지 시각에서 30일이 지나면 파일을 지우고, 메시지에는 지운 장수(imagesExpired)만 남긴다.
const PHOTO_KEEP_DAYS = 30;
const RATE_WINDOW_MS = 60 * 1000, RATE_MAX = 10;   // 도배 막기 — 1분에 10개까지
const webPushPersonal = require('../services/web_push_personal');
const USER_PUSH_URL = 'https://seagnal-server.fly.dev/?popup=admin_chat';

// ============================================================================
// 저장 — 사람마다 파일 하나
// ============================================================================

/**
 * 기기 번호로 대화방 열쇠(파일 이름)를 만든다. 기기 번호는 사용자가 보내는 글이라 파일 이름에 그대로 쓰지 않는다.
 * 예: roomKey('dev_1712_ab12') → 'c3f1…'(24자 16진수)
 * @param {string} deviceId @returns {string}
 * [연계] ← 모든 사용자 API · migrateReportsOnce — 같은 기기는 늘 같은 열쇠
 */
function roomKey(deviceId) {
    return crypto.createHash('sha256').update(String(deviceId)).digest('hex').slice(0, 24);
}

/** 열쇠가 우리가 만든 꼴(24자 16진수)인지. 경로 장난(../)을 막는다. @param {string} key @returns {boolean} */
function isKey(key) { return typeof key === 'string' && /^[0-9a-f]{24}$/.test(key); }

/**
 * 기기 비밀 열쇠 확인(사용자 확정 2026-12-08 「해야하지 않을까?」 — 기기 번호만으로는 남의 방이 열렸다).
 * 화면이 처음 한 번 만든 무작위 글(X-Chat-Secret, 그 기기 브라우저에만 저장)을 늘 함께 보낸다. 서버에는 그 해시만 둔다.
 * 그 방에 아직 열쇠가 없으면(새 방 · 옛 제보에서 옮긴 방 · 이 기능 전에 만든 방) 처음 연 기기의 열쇠가 그 방 열쇠가 된다.
 * 예: chatSecretHash(req) → 'ab12…'(64자) · 열쇠가 없거나 꼴이 틀리면 null
 * @param {import('express').Request} req @returns {string|null}
 * [연계] ← 사용자 API 셋(room · unread · messages) · 화면 짝 client/js/engagement/report_user.js chatHeaders
 */
function chatSecretHash(req) {
    const s = req.get('X-Chat-Secret') || '';
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(s)) return null;
    return crypto.createHash('sha256').update(s).digest('hex');
}

/**
 * 이 요청이 이 방의 주인 기기인지 본다. 아니면 응답을 보내고 false.
 * 방에 열쇠가 아직 없으면 이 요청의 열쇠를 등록할 수 있게 room.secretHash 를 채운다(저장은 부른 쪽이).
 * 예: if (!ownsRoom(req, res, room)) return;  → 열쇠 없음 400 · 다른 열쇠 403
 * @param {import('express').Request} req @param {import('express').Response} res @param {object|null} room
 * @returns {boolean} [연계] ← GET room · GET unread · POST messages
 */
function ownsRoom(req, res, room) {
    const hash = chatSecretHash(req);
    if (!hash) { res.status(400).json({ error: '기기 열쇠가 없어요. 앱을 다시 열어 주세요.', code: 'CHAT_SECRET_REQUIRED' }); return false; }
    if (room && room.secretHash) {
        const a = Buffer.from(room.secretHash, 'hex'), b = Buffer.from(hash, 'hex');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            res.status(403).json({ error: '이 기기에서는 이 대화방을 열 수 없어요.', code: 'CHAT_SECRET_MISMATCH' });
            return false;
        }
    } else if (room) room.secretHash = hash;
    return true;
}

/** 대화방 파일 경로. @param {string} key @returns {string} */
function roomPath(key) { return path.join(ROOMS_DIR, key + '.json'); }

/**
 * 대화방 하나를 읽는다. 없거나 깨졌으면 null.
 * 예: loadRoom('c3f1…') → { deviceId, messages:[…], … }
 * @param {string} key @returns {object|null}
 * [연계] ← 모든 API · → summarize(목록 칸)
 */
function loadRoom(key) {
    try {
        const p = roomPath(key);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
        console.error('[AdminChat] 대화방 읽기 실패', key, e.message);
        return null;
    }
}

/**
 * 대화방을 저장하고 목록 칸(요약)도 새로 맞춘다. 메시지가 하나도 없으면 파일을 지운다.
 * @param {string} key @param {object} room
 * [연계] ← 메시지 보내기·읽음·종료·정리·이관 / → summaries(관리자 목록이 파일을 매번 다 읽지 않게)
 */
function saveRoom(key, room) {
    if (!room.messages || room.messages.length === 0) {
        try { fs.unlinkSync(roomPath(key)); } catch (e) { /* 없으면 그만 */ }
        if (summaries) summaries.delete(key);
        return;
    }
    room.updatedAt = nowKST();
    writeFileAtomic(roomPath(key), JSON.stringify(room, null, 2), 'utf8');
    if (summaries) summaries.set(key, summarize(key, room));
}

/** 새 대화방 꼴. @param {string} deviceId @returns {object} */
function newRoom(deviceId) {
    return { roomId: crypto.randomBytes(8).toString('hex'), deviceId, nickname: null, status: 'open', createdAt: nowKST(), updatedAt: nowKST(), closedAt: null,
        seq: 0, userReadSeq: 0, adminReadSeq: 0, messages: [] };
}

/**
 * 방 고유 번호 — 방을 지우고 다시 만들면 바뀐다. 사용자 화면이 「내가 보던 방이 지워지고 새 방이 생겼다」를 알아채는 데 쓴다
 * (번호가 줄었는지만 보면 새 방 번호가 옛 화면 번호를 따라잡은 뒤에는 못 알아챘다 — 독립 검토 2026-12-08).
 * 이 값이 생기기 전에 만든 방(옛 제보 이관 포함)은 만든 시각을 대신 쓴다. 방이 없으면 null.
 * 예: roomIdOf({ roomId:'a1b2…' }) → 'a1b2…' · roomIdOf({ createdAt:'2026-12-01T…' }) → '2026-12-01T…'
 * @param {object|null} room @returns {string|null} [연계] ← roomView · POST messages / → report_user.js sameRoom
 */
function roomIdOf(room) { return room ? (room.roomId || room.createdAt || null) : null; }

/** 현재 시각(KST ISO 문자열, 예 "2026-12-08T12:45:00.000+09:00") — 옛 제보 기록과 같은 꼴. @returns {string} */
function nowKST() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00'); }

/**
 * 관리자 목록에 보일 한 줄 요약을 만든다.
 * 예: summarize(k, room) → { key, deviceId, nickname, preview:'통영이요!', unreadForAdmin:1, needsReply:true, source:'app', … }
 * @param {string} key @param {object} room @returns {object}
 * [연계] ← saveRoom · loadSummaries / → GET /api/admin-chat/rooms · pending-count
 *   「답장 필요」= 진행 중이고 마지막 말이 사용자 것. 「안 읽음」= 관리자가 아직 안 본 사용자 메시지 수.
 */
function summarize(key, room) {
    const msgs = room.messages || [];
    const last = msgs[msgs.length - 1] || null;
    let topic = null, images = 0, source = null;
    for (const m of msgs) {
        if (m.topic) topic = m.topic;
        if (m.from === 'user' && m.source) source = m.source;   // 마지막으로 알려진 보낸 곳(목록 이름표)
        images += (m.images || []).length;
    }
    const unread = unreadForAdmin(room);
    // 답장을 기다린 때 = 관리자가 마지막으로 말한 뒤 사용자의 첫 글 시각(관리자 앱 「처리할 것」의 「가장 오래된 것이 언제부터」 — 2026-12-16)
    let waitSince = null;
    for (let i = msgs.length - 1; i >= 0 && msgs[i].from === 'user'; i--) waitSince = msgs[i].at || waitSince;
    return {
        key, deviceId: room.deviceId, nickname: room.nickname || null, status: room.status || 'open',
        lastSeq: room.seq || 0, lastAt: last ? last.at : room.updatedAt, lastFrom: last ? last.from : null,
        preview: last ? previewOf(last) : '', firstAt: msgs[0] ? msgs[0].at : room.createdAt,
        unreadForAdmin: unread, needsReply: (room.status || 'open') === 'open' && !!last && last.from === 'user',
        waitSince, topic, source, messageCount: msgs.length, imageCount: images
    };
}

/** 메시지 미리보기 글. 예: 사진만 2장 → '[사진 2장]'. @param {object} m @returns {string} */
function previewOf(m) {
    const t = (m.text || '').replace(/\s+/g, ' ').trim();
    if (t) return t.length > 60 ? t.slice(0, 60) + '…' : t;
    const n = (m.images || []).length;
    if (n) return '[사진 ' + n + '장]';
    return m.imagesExpired ? '[사진 ' + m.imagesExpired + '장 — 보관 기간 지남]' : '';
}

// 관리자 목록용 요약 모음 — 첫 사용 때 파일을 한 번 다 읽고, 그 뒤로는 saveRoom 이 맞춘다(쓰는 곳이 이 파일 하나뿐).
let summaries = null;

/** 요약 모음을 돌려준다(처음이면 대화방 파일을 다 읽어 만든다). @returns {Map<string,object>} [연계] ← 관리자 목록·건수 */
function loadSummaries() {
    if (summaries) return summaries;
    const map = new Map();
    for (const f of fs.readdirSync(ROOMS_DIR)) {
        if (!/^[0-9a-f]{24}\.json$/.test(f)) continue;
        const key = f.slice(0, 24), room = loadRoom(key);
        if (room) map.set(key, summarize(key, room));
    }
    summaries = map;
    return summaries;
}

/**
 * 제보 차단이 걸려 있으면 그 기간을 돌려준다.
 * 예: blockOf('dev_x') → { until: '2026-12-31T…' } · 차단 없음 → null
 * @param {string} deviceId @returns {{until:string, reason:string}|null}
 * [연계] → routes/report.js getActiveReportBlock (차단 목록은 그 파일이 관리한다)
 */
function blockOf(deviceId) {
    const b = getActiveReportBlock(deviceId);
    return b ? { until: b.until, reason: b.reason } : null;
}

/**
 * 사용자 화면에 줄 차단 정보 — 해제일만 준다. 차단 사유는 관리자만 본다(방이 없는 기기 번호로 물으면 열쇠 검사 없이 답하므로,
 * 사유를 주면 남의 차단 사유가 샜다 — 독립 검토 2026-12-08. 공개 /api/blocks/check 도 제보 차단 사유는 주지 않는다).
 * 예: userBlockOf('dev_x') → { until:'permanent' } · 없으면 null
 * @param {string} deviceId @returns {{until:string}|null} [연계] ← GET room · POST messages (화면은 해제일만 쓴다)
 */
function userBlockOf(deviceId) {
    const b = blockOf(deviceId);
    return b ? { until: b.until } : null;
}

/**
 * 관리자가 아직 안 읽은 사용자 메시지 수.
 * 예: adminReadSeq 4 · 사용자 메시지 5·6 → 2
 * @param {object} room @returns {number} [연계] ← summarize(목록 숫자 · pending-count)
 */
function unreadForAdmin(room) {
    return (room.messages || []).filter((m) => m.from === 'user' && m.seq > (room.adminReadSeq || 0)).length;
}

/** 대화방을 화면에 줄 꼴로 바꾼다(after 번호 다음 메시지만). @param {object} room @param {number} after @returns {object} */
function roomView(room, after) {
    const msgs = (room.messages || []).filter((m) => m.seq > after);
    return { roomId: roomIdOf(room), status: room.status || 'open', lastSeq: room.seq || 0, userReadSeq: room.userReadSeq || 0,
        adminReadSeq: room.adminReadSeq || 0, messages: msgs };
}

// ============================================================================
// 사진 받기 — 메모리로 받아 검사한 뒤 우리가 이름을 붙여 저장
// ============================================================================
const upload = multer({
    storage: multer.memoryStorage(),
    // busboy 는 크기가 한도에 「닿으면」 자른다 → 1바이트 더 줘야 딱 100KB(102,400바이트)가 통과하고 그보다 크면 막힌다.
    limits: { fileSize: MAX_IMAGE_BYTES + 1, files: MAX_IMAGES },
    fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif)$/.test(file.mimetype))
}).array('images', MAX_IMAGES);

/**
 * multer 를 돌리고, 오류를 사람이 읽는 글로 바꿔 400 으로 답한다.
 * @param {object} req @param {object} res @param {function} next
 * [연계] ← POST 메시지 두 곳
 */
function receive(req, res, next) {
    upload(req, res, (err) => {
        if (!err) return next();
        if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: '사진 한 장은 100KB 이하만 보낼 수 있어요.' });
        if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: '사진은 한 번에 3장까지 보낼 수 있어요.' });
        console.error('[AdminChat] 사진 받기 오류', err.message);
        return res.status(400).json({ error: '사진을 받지 못했어요.' });
    });
}

/** 받은 사진을 저장하고 파일 이름 목록을 돌려준다. @param {string} key @param {Array} files @returns {string[]} */
function storeImages(key, files) {
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
    return (files || []).map((f) => {
        const name = key + '_' + crypto.randomBytes(12).toString('hex') + (ext[f.mimetype] || '.jpg');
        fs.writeFileSync(path.join(IMAGE_DIR, name), f.buffer);
        return name;
    });
}

/** 사진 파일들을 지운다(없으면 넘어간다). @param {string[]} names */
function deleteImages(names) {
    for (const n of names || []) {
        if (!/^[0-9a-f]{24}_[0-9a-f]{24}\.(jpg|png|webp|gif)$/.test(String(n))) continue;   // 우리가 붙인 이름 꼴만(경로 장난 막기)
        try { fs.unlinkSync(path.join(IMAGE_DIR, n)); } catch (e) { /* 이미 없음 */ }
    }
}

/**
 * 메시지 하나를 대화방에 붙인다. 종료된 방이면 다시 연다(사용자 확정: 다시 쓰면 다시 열림).
 * 보낸 쪽이 자기 메시지는 본 것이므로 보낸 쪽의 읽음 번호도 올린다.
 * @param {object} room @param {'user'|'admin'} from @param {string} text @param {string[]} images @param {string|null} topic @param {'app'|'mobile'|'pc'|null} [source] 보낸 곳(사용자 메시지만)
 * @returns {object} 붙인 메시지
 * [연계] ← POST 메시지 두 곳 · migrateReportsOnce(이관은 직접 붙인다)
 */
function appendMessage(room, from, text, images, topic, source) {
    room.seq = (room.seq || 0) + 1;
    const msg = { seq: room.seq, from, text: text || '', images: images || [], at: nowKST() };
    if (topic) msg.topic = topic;
    if (source) msg.source = source;
    room.messages.push(msg);
    if (from === 'user') room.userReadSeq = room.seq; else room.adminReadSeq = room.seq;
    if (room.status === 'closed') { room.status = 'open'; room.closedAt = null; }
    return msg;
}

// 관리자 푸시를 보내는 중인 방(열쇠) — 응답을 기다리는 사이 같은 방 알림을 또 보내지 않는다
const pushingRooms = new Set();

// 도배 막기 — 기기마다 최근 1분 보낸 시각
const recentSends = new Map();
/** 1분에 10개를 넘으면 true. @param {string} deviceId @returns {boolean} */
function tooFast(deviceId) {
    const now = Date.now(), list = (recentSends.get(deviceId) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (list.length >= RATE_MAX) { recentSends.set(deviceId, list); return true; }
    list.push(now); recentSends.set(deviceId, list);
    // 1분 지난 기기는 지운다 — 안 지우면 기기 번호 수만큼 계속 쌓인다(독립 검토). 100개 넘을 때만 훑는다.
    if (recentSends.size > 100) for (const [k, v] of recentSends) if (!v.length || now - v[v.length - 1] >= RATE_WINDOW_MS) recentSends.delete(k);
    return false;
}

// ============================================================================
// 사용자 API (기기 번호로 자기 대화방만)
// ============================================================================

/**
 * 내 대화방을 받는다. after 다음 메시지만 준다(5초 확인 때 새 것만). markRead=1 이면 관리자 메시지를 읽은 것으로 남긴다.
 * 예: GET /api/admin-chat/room?deviceId=dev_1&after=12&markRead=1 → { messages:[…13~], adminReadSeq:12, blocked:null, … }
 * [연계] ← client/js/engagement/report_user.js (방을 열 때·보고 있는 동안 5초마다)
 */
router.get('/api/admin-chat/room', (req, res) => {
    const deviceId = req.query.deviceId;
    if (typeof deviceId !== 'string' || !deviceId) return res.status(400).json({ error: 'deviceId 필요' });
    const after = Math.max(0, parseInt(req.query.after, 10) || 0);
    const key = roomKey(deviceId);
    const room = loadRoom(key);
    const claimed = room && !room.secretHash;
    if (!ownsRoom(req, res, room)) return;
    const blocked = userBlockOf(deviceId);
    if (!room) return res.json({ roomId: null, status: 'open', lastSeq: 0, userReadSeq: 0, adminReadSeq: 0, messages: [], blocked });
    const mark = req.query.markRead === '1' && (room.userReadSeq || 0) < (room.seq || 0);
    if (mark) room.userReadSeq = room.seq;
    if (mark || claimed) saveRoom(key, room);
    res.json(Object.assign(roomView(room, after), { blocked }));
});

/**
 * 안 읽은 관리자 메시지 수 — 위쪽 편지 단추 숫자.
 * 예: GET /api/admin-chat/unread?deviceId=dev_1 → { count: 2 }
 * [연계] ← report_user.js (앱을 켤 때·앱으로 돌아올 때·앱을 보는 중 푸시가 올 때)
 */
router.get('/api/admin-chat/unread', (req, res) => {
    const deviceId = req.query.deviceId;
    if (typeof deviceId !== 'string' || !deviceId) return res.status(400).json({ error: 'deviceId 필요' });
    const key = roomKey(deviceId), room = loadRoom(key);
    const claimed = room && !room.secretHash;
    if (!ownsRoom(req, res, room)) return;
    if (!room) return res.json({ count: 0 });
    if (claimed) saveRoom(key, room);   // 앱을 켤 때 이 숫자를 세므로, 옮겨 온 방은 여기서 주인 기기 열쇠가 붙는다
    const count = room.messages.filter((m) => m.from === 'admin' && m.seq > (room.userReadSeq || 0)).length;
    res.json({ count });
});

/**
 * 사용자가 메시지를 보낸다(글·사진 최대 3장·주제). 차단이면 403, 너무 빠르면 429.
 * 예: POST multipart { deviceId, nickname, text:'통영이요', topic:'오류 제보', images[] } → { success:true, message:{seq:5,…} }
 * [연계] ← report_user.js 보내기 / → sendAdminPush(관리자 휴대폰에 알림)
 */
router.post('/api/admin-chat/messages', receive, (req, res) => {
    const { deviceId, nickname } = req.body || {};
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    const topic = TOPICS.includes(req.body.topic) ? req.body.topic : null;
    const source = SOURCES.includes(req.body.source) ? req.body.source : null;   // 모르는 값은 버린다(모름으로 둔다)
    if (typeof deviceId !== 'string' || !deviceId) return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
    const key = roomKey(deviceId);
    const room = loadRoom(key) || newRoom(deviceId);
    if (!ownsRoom(req, res, room)) return;
    if (!text && !(req.files || []).length) return res.status(400).json({ error: '보낼 내용이 없어요.' });
    if (text.length > MAX_TEXT) return res.status(400).json({ error: '메시지는 1000자까지 보낼 수 있어요.' });
    const blocked = userBlockOf(deviceId);
    if (blocked) return res.status(403).json({ error: '관리자와 대화가 제한된 상태입니다.', blocked });
    if (tooFast(deviceId)) return res.status(429).json({ error: '너무 빨리 보내고 있어요. 잠시 뒤에 다시 보내 주세요.' });

    if (typeof nickname === 'string' && nickname.trim()) room.nickname = nickname.trim().slice(0, 40);
    const msg = appendMessage(room, 'user', text, storeImages(key, req.files), topic, source);
    saveRoom(key, room);

    // 관리자 푸시 도배 막기(사용자 확정 2026-12-08 「추천대로」 — ⓑ 그 방에 관리자가 아직 안 읽은 메시지가 있으면 건너뛴다).
    // 「관리자가 마지막으로 읽은 뒤로 이 방 알림이 한 번이라도 실제로 갔는가」로 판단한다(adminNotifiedSeq > adminReadSeq 면 이미 감).
    // 관리자가 그 방을 열어 읽거나 답하면(adminReadSeq 가 오른다) 다음 메시지부터 다시 알린다.
    // 알림이 실제로 못 갔으면(평소 앱·관리자 앱 둘 다 0대·오류·서버 막 켜짐) 표시를 안 남겨 다음 메시지가 다시 시도한다 — 첫 알림 하나를 잃으면
    // 그 방이 관리자가 열 때까지 조용해지던 것을 막는다(독립 검토 2026-12-08). 옛 제보에서 옮겨 와 안 읽음이 이미 있는 방도 첫 새 메시지는 알린다.
    // 보내는 중(pushingRooms)에 또 오면 건너뛴다 — 몰아 보낼 때 응답을 기다리는 사이 여러 번 울리지 않게.
    if (sendAdminPush && !((room.adminNotifiedSeq || 0) > (room.adminReadSeq || 0)) && !pushingRooms.has(key)) {
        const who = room.nickname || '사용자';
        pushingRooms.add(key);
        Promise.resolve()
            .then(() => sendAdminPush('💬 관리자와 대화', who + ': ' + previewOf(msg), { type: 'admin_chat', key }))
            .then((r) => {
                if (!r || !r.delivered) return;   // 평소 앱에도 관리자 앱에도 닿지 않았다 — 표시를 안 남겨 다음 메시지가 다시 시도한다
                const cur = loadRoom(key);   // 기다리는 사이 바뀌었을 수 있어 다시 읽는다(삭제됐거나 지우고 새로 생긴 방이면 그만)
                if (cur && roomIdOf(cur) === roomIdOf(room) && msg.seq > (cur.adminNotifiedSeq || 0)) { cur.adminNotifiedSeq = msg.seq; saveRoom(key, cur); }
            })
            .catch((e) => console.error('[AdminChat] 관리자 푸시 실패:', e.message))
            .then(() => pushingRooms.delete(key));
    }
    res.json({ success: true, message: msg, roomId: roomIdOf(room) });
});

// ============================================================================
// 사진 보기 (사용자·관리자 공용)
// ============================================================================

/**
 * 사진 파일을 준다. 이름 앞 24자가 대화방 열쇠이고, 그 대화방의 메시지에 실린 사진만 준다.
 * 이름 뒤 24자가 무작위라 이름을 모르면 맞힐 수 없다(<img> 는 머리글을 못 붙여 이 방식을 쓴다).
 * 예: GET /api/admin-chat/image/c3f1…_9a8b….jpg
 * [연계] ← report_user.js · admin_chat.js 의 <img src>
 */
router.get('/api/admin-chat/image/:file', (req, res) => {
    const file = req.params.file;
    if (!/^[0-9a-f]{24}_[0-9a-f]{24}\.(jpg|png|webp|gif)$/.test(file)) return res.status(404).json({ error: '사진을 찾을 수 없어요.' });
    const room = loadRoom(file.slice(0, 24));
    const known = room && room.messages.some((m) => (m.images || []).includes(file));
    const p = path.join(IMAGE_DIR, file);
    if (!known || !fs.existsSync(p)) return res.status(404).json({ error: '사진을 찾을 수 없어요.' });
    res.sendFile(p);
});

// ============================================================================
// 관리자 API (관리자 열쇠 X-Admin-Token 필요)
// ============================================================================

/**
 * 대화 목록 — 마지막 메시지 최신순. 차단 여부를 함께 준다.
 * 예: GET /api/admin-chat/rooms → { rooms:[{ key, nickname, preview, unreadForAdmin, needsReply, status, blocked, … }] }
 * [연계] ← client/js/admin/admin_chat.js (목록을 보는 동안 5초마다)
 */
router.get('/api/admin-chat/rooms', requireAdminToken, (req, res) => {
    const rooms = Array.from(loadSummaries().values()).map((s) => Object.assign({}, s, { blocked: blockOf(s.deviceId) }));
    rooms.sort((a, b) => Date.parse(b.lastAt || 0) - Date.parse(a.lastAt || 0));
    res.json({ rooms });
});

/**
 * 안 읽은 사용자 메시지가 있는 대화방 수 — 관리자 모드의 편지 단추 숫자.
 * 예: GET /api/admin-chat/pending-count → { count: 3 }
 * [연계] ← report_user.js updateReportBadge(관리자 모드)
 */
router.get('/api/admin-chat/pending-count', requireAdminToken, (req, res) => {
    let count = 0;
    for (const s of loadSummaries().values()) if (s.unreadForAdmin > 0) count++;
    res.json({ count });
});

/**
 * 대화방 하나 — after 다음 메시지만. markRead=1 이면 사용자 메시지를 읽은 것으로 남긴다(사용자 화면에 「읽음」이 뜬다).
 * 예: GET /api/admin-chat/rooms/c3f1…?after=0&markRead=1 → { deviceId, nickname, messages:[…], userReadSeq, blocked, … }
 * [연계] ← admin_chat.js (방을 열 때·보고 있는 동안 5초마다)
 */
router.get('/api/admin-chat/rooms/:key', requireAdminToken, (req, res) => {
    const key = req.params.key;
    const room = isKey(key) ? loadRoom(key) : null;
    if (!room) return res.status(404).json({ error: '대화방을 찾을 수 없어요.' });
    if (req.query.markRead === '1' && (room.adminReadSeq || 0) < (room.seq || 0)) {
        room.adminReadSeq = room.seq;
        saveRoom(key, room);
    }
    const after = Math.max(0, parseInt(req.query.after, 10) || 0);
    res.json(Object.assign(roomView(room, after), { key, deviceId: room.deviceId, nickname: room.nickname || null,
        createdAt: room.createdAt, blocked: blockOf(room.deviceId), summary: summarize(key, room) }));
});

/**
 * 관리자가 답장한다(글·사진 최대 3장). sendPush 가 'true' 면 사용자 휴대폰에 푸시를 보낸다(화면 기본값 켜짐).
 * 예: POST multipart { text:'고쳐서 반영했어요', sendPush:'true', images[] } → { success:true, message, pushed:1 }
 * [연계] ← admin_chat.js 보내기 / → sendUserPush
 */
router.post('/api/admin-chat/rooms/:key/messages', requireAdminToken, receive, async (req, res) => {
    const key = req.params.key;
    const room = isKey(key) ? loadRoom(key) : null;
    if (!room) return res.status(404).json({ error: '대화방을 찾을 수 없어요.' });
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
    if (!text && !(req.files || []).length) return res.status(400).json({ error: '보낼 내용이 없어요.' });
    if (text.length > MAX_TEXT) return res.status(400).json({ error: '메시지는 1000자까지 보낼 수 있어요.' });
    const msg = appendMessage(room, 'admin', text, storeImages(key, req.files), null);
    saveRoom(key, room);
    let pushed = 0;
    if (req.body.sendPush === 'true' || req.body.sendPush === true) pushed = await sendUserPush(room.deviceId);
    res.json({ success: true, message: msg, pushed });
});

/**
 * 대화를 「종료」로 정리한다(관리자 목록 정리용). 사용자 쪽은 아무것도 막히지 않고, 누가 다시 쓰면 다시 열린다.
 * 예: POST /api/admin-chat/rooms/c3f1…/close → { success:true }
 * [연계] ← admin_chat.js [종료]
 */
/**
 * 그 방의 기기 비밀 열쇠를 지운다 — 다음에 그 방을 여는 기기가 새 주인이 된다.
 * 진짜 주인이 「이 기기에서는 대화방을 열 수 없어요」로 막혔을 때(앱 저장 정보가 일부 지워졌거나, 남이 먼저 열어 주인이 된 경우)
 * 관리자가 풀어 주는 길이다. 열쇠 말고는 아무것도 바꾸지 않는다(독립 검토 2026-12-08 — 막히면 되돌릴 길이 없었다).
 * 예: POST /api/admin-chat/rooms/c3f1…/reset-secret → { success:true, hadSecret:true }
 * [연계] ← admin_chat.js 대화방 [기기 열쇠 초기화] · ownsRoom(열쇠 없는 방은 처음 연 기기가 주인)
 */
router.post('/api/admin-chat/rooms/:key/reset-secret', requireAdminToken, (req, res) => {
    const key = req.params.key;
    const room = isKey(key) ? loadRoom(key) : null;
    if (!room) return res.status(404).json({ error: '대화방을 찾을 수 없어요.' });
    const hadSecret = !!room.secretHash;
    if (hadSecret) { delete room.secretHash; saveRoom(key, room); }
    console.log(`🔑 [AdminChat] 기기 열쇠 초기화 ${key} (있었음: ${hadSecret})`);
    res.json({ success: true, hadSecret });
});

/**
 * 대화방을 통째로 지운다 — 글·사진 파일·기기 열쇠까지(사용자 확정 2026-12-08 「삭제 넣자」).
 * 옛 제보의 [삭제]를 대신한다: 장난·스팸 방을 치우거나 사용자가 기록 삭제를 원할 때. 되돌릴 수 없다(화면이 한 번 묻는다).
 * 사용자 쪽에서는 빈 대화방이 되고, 그 사람이 다시 쓰면 새 방(번호 1부터)이 생긴다. 차단 목록은 건드리지 않는다.
 * 사진은 메시지에 적힌 것 + 이 방 열쇠로 시작하는 남은 파일까지 지운다(저장 도중 끊겨 메시지에 안 적힌 것).
 * 예: DELETE /api/admin-chat/rooms/c3f1… → { success:true, images:2 }
 * [연계] ← admin_chat.js 대화방 [삭제] · 화면 짝 report_user.js sameRoom(방 고유 번호가 바뀌면 화면을 비운다)
 */
router.delete('/api/admin-chat/rooms/:key', requireAdminToken, (req, res) => {
    const key = req.params.key;
    const room = isKey(key) ? loadRoom(key) : null;
    if (!room) return res.status(404).json({ error: '대화방을 찾을 수 없어요.' });
    const names = new Set();
    for (const m of room.messages || []) for (const n of m.images || []) names.add(n);
    try { for (const f of fs.readdirSync(IMAGE_DIR)) if (f.startsWith(key + '_')) names.add(f); } catch (e) { /* 사진 폴더 없음 */ }
    deleteImages(Array.from(names));
    try { fs.unlinkSync(roomPath(key)); } catch (e) { /* 이미 없음 */ }
    if (summaries) summaries.delete(key);
    console.log(`🗑️ [AdminChat] 대화방 삭제 ${key} (메시지 ${(room.messages || []).length}개 · 사진 ${names.size}장)`);
    res.json({ success: true, images: names.size });
});

router.post('/api/admin-chat/rooms/:key/close', requireAdminToken, (req, res) => {
    const key = req.params.key;
    const room = isKey(key) ? loadRoom(key) : null;
    if (!room) return res.status(404).json({ error: '대화방을 찾을 수 없어요.' });
    if (room.status !== 'closed') { room.status = 'closed'; room.closedAt = nowKST(); saveRoom(key, room); }
    res.json({ success: true });
});

// ============================================================================
// 사용자 휴대폰 푸시
// ============================================================================

/**
 * 그 기기에 「관리자에게서 새 메시지가 왔어요」 푸시를 보낸다. 누르면 앱이 ?popup=admin_chat 으로 열려 대화방이 뜬다.
 * 예: await sendUserPush('dev_1') → 1 (보낸 기기 수)
 * @param {string} deviceId @returns {Promise<number>}
 * [연계] ← POST 관리자 답장 / → subscriptions.json(기기 번호로 FCM 토큰 찾기 — 옛 제보 답변 푸시와 같은 방식)
 */
async function sendUserPush(deviceId) {
    // [웹 푸시 4단계 2026-12-12] 아이폰·아이패드 홈 화면 앱으로 구독한 줄에도 보낸다(사용자 「둘다 보내는게 맞아.」).
    //   앱(FCM) 쪽 준비 여부와 상관없이 먼저 **시작**하고, 앱 발송과 나란히 돈다(웹 쪽이 느려도 앱 발송을 늦추지 않는다 — 독립 검토 2026-12-12).
    //   sendToDevice 는 던지지 않는다(실패 = 0). 보낸 수는 끝에서 더한다.
    const webPending = webPushPersonal.sendToDevice(deviceId, { title: '관리자와 대화', body: '관리자에게서 새 메시지가 왔어요.', url: USER_PUSH_URL });
    const admin = getAdmin();
    if (!admin || admin.apps.length === 0) { console.warn('[AdminChat] Firebase 미초기화 — 사용자 푸시를 못 보냄'); return await webPending; }
    const subsFile = FILES.SUBSCRIPTIONS || path.join(DATA_DIR, 'subscriptions.json');
    let subs = [];
    try { if (fs.existsSync(subsFile)) subs = JSON.parse(fs.readFileSync(subsFile, 'utf8')); } catch (e) { console.error('[AdminChat] 구독 목록 읽기 실패', e.message); return await webPending; }
    let sent = 0;
    for (const s of subs) {
        if (s.deviceId !== deviceId || s.type !== 'fcm' || !s.token) continue;
        try {
            await admin.messaging().send({
                token: s.token,
                notification: { title: '관리자와 대화', body: '관리자에게서 새 메시지가 왔어요.' },
                data: { type: 'admin_chat', url: USER_PUSH_URL },
                android: { priority: 'high' },
                apns: { headers: { 'apns-priority': '10' } }
            });
            sent++;
        } catch (e) { console.error('[AdminChat] 사용자 푸시 실패:', e.message); }
    }
    return sent + await webPending;
}

// ============================================================================
// 30일 지난 사진 정리 — 글은 그대로 (server.js 가 매일 00:01 KST 에 부른다)
// ============================================================================

/**
 * 30일이 지난 사진 파일을 지운다. 글은 지우지 않는다(사용자 확정 2026-12-08 — 위 PHOTO_KEEP_DAYS).
 * 지운 메시지에는 images 를 비우고 imagesExpired(지운 장수)를 남겨 화면이 「보관 기간이 지나 지워졌어요」를 보인다.
 * 시각을 못 읽는 메시지는 건드리지 않는다(모르면 지우지 않는다).
 * 예: cleanupOldChatPhotos() → 4 (지운 사진 수)
 * @param {number} [nowMs] 시험용 기준 시각 @returns {number}
 * [연계] ← server.js 매일 정리(00:01) · 화면 report_user.js · admin_chat.js(imagesExpired 표시)
 */
function cleanupOldChatPhotos(nowMs) {
    const now = nowMs || Date.now(), limit = PHOTO_KEEP_DAYS * 24 * 3600 * 1000;
    let removed = 0;
    for (const f of fs.readdirSync(ROOMS_DIR)) {
        if (!/^[0-9a-f]{24}\.json$/.test(f)) continue;
        const key = f.slice(0, 24), room = loadRoom(key);
        if (!room) continue;
        let changed = false;
        for (const m of room.messages || []) {
            const t = Date.parse(m.at);
            if (!(m.images || []).length || !Number.isFinite(t) || now - t <= limit) continue;
            deleteImages(m.images);
            removed += m.images.length;
            m.imagesExpired = (m.imagesExpired || 0) + m.images.length;
            m.images = [];
            changed = true;
        }
        if (changed) saveRoom(key, room);
    }
    if (removed) console.log(`🧹 [AdminChat] 30일 지난 사진 ${removed}장 정리(글은 그대로)`);
    return removed;
}

// ============================================================================
// 옛 제보(reports.json) → 대화 기록 이관 — 한 번만, 옛 파일은 그대로 둔다
// ============================================================================

/**
 * 옛 제보를 기기별 대화방으로 옮긴다. 표시 파일(_migrated_reports.json)이 있으면 다시 하지 않는다.
 * 제보 한 건 = 사용자 메시지(제목+내용, 주제=카테고리, 사진) → 관리자 답변 → 사용자 추가 의견 → 관리자 추가 답변, 시각순.
 * 읽음: 사용자가 확인 안 한 답변이 있으면 그 앞까지만 「사용자가 읽음」, 관리자가 안 연 제보가 있으면 그 앞까지만 「관리자가 읽음」.
 * 상태: 답이 다 끝난(답변완료이고 추가 의견에도 답한) 기기는 종료, 아니면 진행 중.
 * 예: migrateReportsOnce() → { rooms: 12, messages: 31 }  (이미 했으면 null)
 * @returns {{rooms:number, messages:number}|null}
 * [연계] ← 이 파일이 처음 불릴 때(서버 시작) · 시험 test_admin_chat.js
 */
function migrateReportsOnce() {
    if (fs.existsSync(MIGRATION_MARK)) return null;
    const src = FILES.REPORTS;
    let reports = [];
    try { if (src && fs.existsSync(src)) reports = JSON.parse(fs.readFileSync(src, 'utf8')); } catch (e) {
        console.error('[AdminChat] 옛 제보 읽기 실패 — 이관하지 않고 다음 시작 때 다시 해 본다:', e.message);
        return null;
    }
    if (!Array.isArray(reports)) reports = [];
    const oldImgDir = path.join(UPLOAD_DIR, 'reports');
    const byDevice = new Map();
    for (const r of reports) {
        if (!r || typeof r.deviceId !== 'string' || !r.deviceId) continue;
        if (!byDevice.has(r.deviceId)) byDevice.set(r.deviceId, []);
        byDevice.get(r.deviceId).push(r);
    }
    let roomCount = 0, msgCount = 0;
    for (const [deviceId, list] of byDevice) {
        const key = roomKey(deviceId);
        const copy = (names) => (names || []).map((n) => {
            const from = path.join(oldImgDir, String(n));
            if (path.dirname(from) !== oldImgDir || !fs.existsSync(from)) return null;
            const ext = (path.extname(from).toLowerCase().match(/^\.(jpg|jpeg|png|webp|gif)$/) || [])[1];
            if (!ext) return null;
            const name = key + '_' + crypto.randomBytes(12).toString('hex') + '.' + (ext === 'jpeg' ? 'jpg' : ext);
            fs.copyFileSync(from, path.join(IMAGE_DIR, name));
            return name;
        }).filter(Boolean);
        const items = [];   // { from, text, images, topic, at, read }
        let allDone = true;
        for (const r of list) {
            const head = [r.title, r.content].filter((x) => typeof x === 'string' && x.trim()).join('\n\n');
            items.push({ from: 'user', text: head, images: copy(r.attachments), topic: TOPICS.includes(r.category) ? r.category : null, at: r.createdAt, read: !!r.isRead || r.status === '답변완료' });
            if (r.answer) items.push({ from: 'admin', text: r.answer, images: copy(r.answerAttachments), at: r.answeredAt || r.createdAt, read: !!r.answerRead });
            if (r.userComment) items.push({ from: 'user', text: r.userComment, images: [], at: r.userCommentAt || r.answeredAt || r.createdAt, read: !!r.additionalAnswer });
            if (r.additionalAnswer) items.push({ from: 'admin', text: r.additionalAnswer, images: [], at: r.additionalAnsweredAt || r.userCommentAt || r.createdAt, read: !!r.additionalAnswerRead });
            if (r.status !== '답변완료' || (r.userComment && !r.additionalAnswer)) allDone = false;
        }
        items.sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
        const room = loadRoom(key) || newRoom(deviceId);
        room.nickname = room.nickname || list.map((r) => r.nickname).filter(Boolean).pop() || null;
        let firstUnreadUser = 0, firstUnreadAdmin = 0;
        // 지난번 이관이 중간에 멈췄다면 그때 옮긴 것(migrated)은 버리고 다시 옮긴다 — 두 번 들어가지 않게.
        room.messages.filter((m) => m.migrated).forEach((m) => deleteImages(m.images));
        // 지난번에 옮긴 몫이 차지한 번호(그 뒤 대화의 번호·읽음 번호가 이만큼 밀려 있다) — 다시 매길 때 먼저 빼야
        // 읽음 번호가 메시지 수보다 커지지 않는다(독립 검토 2026-12-08: 빼지 않으면 관리자 답장 몇 개가 숫자 없이 지나갔다).
        const oldShift = room.messages.filter((m) => m.migrated).reduce((mx, m) => Math.max(mx, m.seq), 0);
        const base = room.messages.filter((m) => !m.migrated);
        room.messages = [];
        room.seq = 0;
        for (const it of items) {
            room.seq++;
            const m = { seq: room.seq, from: it.from, text: it.text || '', images: it.images, at: it.at || nowKST(), migrated: true };
            if (it.topic) m.topic = it.topic;
            room.messages.push(m);
            if (!it.read && it.from === 'admin' && !firstUnreadUser) firstUnreadUser = room.seq;
            if (!it.read && it.from === 'user' && !firstUnreadAdmin) firstUnreadAdmin = room.seq;
        }
        // 이관 전에 이미 대화가 있었다면(이관이 늦게 돈 경우) 뒤에 이어 붙인다 — 번호만 새로 매긴다.
        const shift = room.seq;
        const baseMax = base.reduce((mx, m) => Math.max(mx, m.seq - oldShift), 0);
        for (const m of base) { m.seq = m.seq - oldShift + shift; room.messages.push(m); }
        room.seq = room.messages.length ? room.messages[room.messages.length - 1].seq : 0;
        // 이어 붙인 대화 쪽 읽음 번호도 같은 만큼 옮긴다(0 아래·마지막 번호 위로 가지 않게).
        const rel = (p) => Math.min(baseMax, Math.max(0, (p || 0) - oldShift));
        room.userReadSeq = firstUnreadUser ? firstUnreadUser - 1 : shift + rel(room.userReadSeq);
        room.adminReadSeq = firstUnreadAdmin ? firstUnreadAdmin - 1 : shift + rel(room.adminReadSeq);
        if (!base.length) { room.status = allDone ? 'closed' : 'open'; room.closedAt = allDone ? nowKST() : null; room.createdAt = (items[0] && items[0].at) || room.createdAt; }
        saveRoom(key, room);
        roomCount++; msgCount += items.length;
    }
    writeFileAtomic(MIGRATION_MARK, JSON.stringify({ at: nowKST(), from: src, reports: reports.length, rooms: roomCount, messages: msgCount,
        note: '옛 reports.json 과 uploads/reports 사진은 지우지 않았다(사진은 복사).' }, null, 2), 'utf8');
    console.log(`📦 [AdminChat] 옛 제보 ${reports.length}건 → 대화방 ${roomCount}곳·메시지 ${msgCount}개로 옮김`);
    return { rooms: roomCount, messages: msgCount };
}

try { migrateReportsOnce(); } catch (e) { console.error('[AdminChat] 옛 제보 이관 실패 — 다음 시작 때 다시 해 본다:', e.message); }

/**
 * 답장을 기다리는 대화방 수와 가장 오래 기다린 때 — 관리자 앱 감시자 요약의 「처리할 것 · 문의 답장」(services/admin_todo.js).
 * 예: waitingReplies() → { n: 2, oldest: '2026-12-16T08:12:00.000+09:00' } · 없으면 { n: 0, oldest: null }
 * @returns {{n:number, oldest:string|null}} [연계] ← services/admin_todo.js / → loadSummaries(목록과 같은 「답장 필요」 판정)
 */
function waitingReplies() {
    let n = 0, oldest = null;
    for (const s of loadSummaries().values()) {
        if (!s.needsReply) continue;
        n++;
        const t = s.waitSince || s.lastAt;
        if (t && (!oldest || Date.parse(t) < Date.parse(oldest))) oldest = t;
    }
    return { n, oldest };
}

module.exports = router;
module.exports.waitingReplies = waitingReplies;
module.exports.cleanupOldChatPhotos = cleanupOldChatPhotos;
module.exports.migrateReportsOnce = migrateReportsOnce;
module.exports.roomKey = roomKey;
