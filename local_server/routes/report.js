/**
 * ============================================================================
 * 파일명: routes/report.js
 * 역할: 차단 관리 API (앱 차단·제보 차단·조석 차단 등록/목록/해제/확인).
 *       옛 「제보」 주고받기 API 는 2026-12-08 「관리자와 대화」(routes/admin_chat.js)로 바뀌며 이 파일에서 뺐다.
 *       파일 이름은 차단 목록·검사·화면이 이 이름으로 이어져 있어 그대로 둔다.
 * ============================================================================
 *
 * [설명]
 * - POST /api/blocks             → 차단 등록 (관리자)
 * - GET  /api/blocks             → 차단 목록 조회 (관리자)
 * - DELETE /api/blocks/:deviceId/:type → 차단 해제 (관리자)
 * - GET  /api/blocks/check/:deviceId  → 차단 상태 확인 (사용자용)
 * - getActiveReportBlock(deviceId) → 지금 걸린 「제보 차단」(없으면 「앱 차단」) = 관리자와 대화 제한 — routes/admin_chat.js 가 쓴다
 *
 * [연계 파일]
 * - config/server_config.js → FILES.BLOCKS 경로
 * - routes/admin_chat.js → getActiveReportBlock (제보 차단이면 대화 입력을 막는다)
 * - server.js → 매일 00:01 cleanupExpiredBlocks
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const { FILES } = require('../config/server_config');
// ★2026-12-07 관리자만 쓰는 주소(차단 등록/목록/해제)는 관리자 확인(X-Admin-Token)을 받는다.
//   그전에는 주소만 알면 누구나 남을 차단하거나 차단을 풀 수 있었다. 차단 여부 확인은 사용자가 쓰므로 열어 둔다.
//   [연계] services/admin_auth.js requireAdminToken · 화면 짝: client/js/admin/admin.js fetch 래퍼(isReportAdminApi) · 시험 scripts/test_report_admin_guard.js
const { requireAdminToken } = require('../services/admin_auth');

// ============================================================================
// 유틸리티 함수
// ============================================================================
function readJSON(filePath, defaultValue) {
    try {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    } catch (e) {
        console.error(`[Report] JSON 읽기 오류 (${filePath}):`, e.message);
    }
    return defaultValue;
}

/**
 * JSON 파일에 객체를 indent 2 로 동기 저장. 실패 시 콘솔 에러만 기록(throw 안 함).
 * 호출자가 readJSON 으로 읽고 수정 후 writeJSON 으로 저장하는 패턴.
 */
function writeJSON(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
        console.error(`[Report] JSON 쓰기 오류 (${filePath}):`, e.message);
    }
}

/**
 * 차단 목록(reportBlocks/appBlocks 2그룹) 을 FILES.BLOCKS 에서 읽기.
 * 「조석 조회 차단」(tideBlocks)은 2026-12-08 삭제 — 옛 파일에 남은 그 묶음은 읽을 때 버리고, 다음 저장 때 파일에서도 사라진다.
 */
function getBlocks() {
    const blocks = readJSON(FILES.BLOCKS, { reportBlocks: [], appBlocks: [] });
    delete blocks.tideBlocks;
    if (!Array.isArray(blocks.reportBlocks)) blocks.reportBlocks = [];
    if (!Array.isArray(blocks.appBlocks)) blocks.appBlocks = [];
    return blocks;
}

/** 차단 목록을 FILES.BLOCKS 파일에 덮어쓰기. */
function saveBlocks(blocks) {
    writeJSON(FILES.BLOCKS, blocks);
}

/**
 * 현재 시각을 KST(UTC+9) 기준 ISO 문자열로 반환 (예: "2026-04-30T15:30:00.000+09:00").
 * 신고 createdAt/updatedAt 등 타임스탬프 일관성 확보.
 */
function getKSTNow() {
    return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().replace('Z', '+09:00');
}

// ============================================================================
// 차단 등록 (POST /api/blocks)
// ============================================================================
router.post('/api/blocks', requireAdminToken, (req, res) => {
    const { deviceId, type, reason, duration } = req.body;

    if (!deviceId || !type || !reason || !duration) {
        return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
    }

    const validTypes = ['report', 'app'];
    if (!validTypes.includes(type)) {
        return res.status(400).json({ error: '유효하지 않은 차단 유형입니다.' });
    }

    // 차단 종료일 계산
    let until;
    if (duration === 'permanent') {
        until = 'permanent';
    } else {
        const durationMap = {
            '1d': 1, '7d': 7, '30d': 30, '90d': 90, '180d': 180
        };
        const days = durationMap[duration];
        if (!days) return res.status(400).json({ error: '유효하지 않은 차단 기간입니다.' });
        const endDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        until = endDate.toISOString();
    }

    const blocks = getBlocks();
    const blockKey = type === 'report' ? 'reportBlocks' : 'appBlocks';

    // 이미 차단되어 있으면 업데이트
    const existingIdx = blocks[blockKey].findIndex(b => b.deviceId === deviceId);
    const blockEntry = {
        deviceId,
        reason,
        duration,
        blockedAt: getKSTNow(),
        until
    };

    if (existingIdx !== -1) {
        blocks[blockKey][existingIdx] = blockEntry;
    } else {
        blocks[blockKey].push(blockEntry);
    }

    saveBlocks(blocks);

    console.log(`🚫 [Block] ${type} 차단 등록: ${deviceId} (${duration})`);
    res.json({ success: true });
});

// ============================================================================
// 차단 목록 조회 (GET /api/blocks)
// ============================================================================
router.get('/api/blocks', requireAdminToken, (req, res) => {
    const blocks = getBlocks();
    const { type } = req.query;

    if (type) {
        const blockKey = type === 'report' ? 'reportBlocks' : (type === 'app' ? 'appBlocks' : null);
        return res.json((blockKey && blocks[blockKey]) || []);
    }

    res.json(blocks);
});

// ============================================================================
// 차단 해제 (DELETE /api/blocks/:deviceId/:type)
// ============================================================================
router.delete('/api/blocks/:deviceId/:type', requireAdminToken, (req, res) => {
    const { deviceId, type } = req.params;
    const validTypes = ['report', 'app'];
    if (!validTypes.includes(type)) {
        return res.status(400).json({ error: '유효하지 않은 차단 유형입니다.' });
    }

    const blocks = getBlocks();
    const blockKey = type === 'report' ? 'reportBlocks' : 'appBlocks';
    const before = blocks[blockKey].length;
    blocks[blockKey] = blocks[blockKey].filter(b => b.deviceId !== deviceId);

    if (blocks[blockKey].length === before) {
        return res.status(404).json({ error: '해당 차단 정보를 찾을 수 없습니다.' });
    }

    saveBlocks(blocks);

    console.log(`✅ [Block] ${type} 차단 해제: ${deviceId}`);
    res.json({ success: true });
});

// ============================================================================
// 차단 상태 확인 - 사용자용 (GET /api/blocks/check/:deviceId)
// ============================================================================
router.get('/api/blocks/check/:deviceId', (req, res) => {
    const { deviceId } = req.params;
    const blocks = getBlocks();
    const now = new Date();

    const isActive = (block) => block.until === 'permanent' || new Date(block.until) > now;

    const reportBlock = blocks.reportBlocks.find(b => b.deviceId === deviceId && isActive(b));
    const appBlock = blocks.appBlocks.find(b => b.deviceId === deviceId && isActive(b));

    res.json({
        reportBlocked: !!reportBlock,
        appBlocked: !!appBlock,
        appBlockReason: appBlock ? appBlock.reason : null,
        appBlockUntil: appBlock ? appBlock.until : null
    });
});

/**
 * 지금 걸려 있는 「제보 차단」을 돌려준다(기간이 지난 것은 없는 셈). 「앱 차단」도 대화를 막는다 — 앱 전체를 못 쓰는
 * 기기가 서버로 직접 보내는 글을 받지 않게(옛 제보 접수도 앱 차단을 막았다 · 독립 검토 2026-12-08). 제보 차단을 먼저 본다.
 * 예: getActiveReportBlock('dev_x') → { deviceId:'dev_x', reason:'도배', until:'permanent', … } · 없으면 null
 * @param {string} deviceId @returns {object|null}
 * [연계] ← routes/admin_chat.js blockOf (관리자와 대화 입력 잠금·관리자 목록 표시) — 판정은 /api/blocks/check 와 같은 규칙
 */
function getActiveReportBlock(deviceId) {
    const now = new Date();
    const blocks = getBlocks(), hit = (b) => b && b.deviceId === deviceId && (b.until === 'permanent' || new Date(b.until) > now);
    return (blocks.reportBlocks || []).find(hit) || (blocks.appBlocks || []).find(hit) || null;
}

// 만료된 차단 자동 해제
function cleanupExpiredBlocks() {
    const blocks = getBlocks();
    const now = new Date();
    let cleaned = 0;

    ['reportBlocks', 'appBlocks'].forEach(key => {
        const before = blocks[key].length;
        blocks[key] = blocks[key].filter(b =>
            b.until === 'permanent' || new Date(b.until) > now
        );
        cleaned += before - blocks[key].length;
    });

    if (cleaned > 0) {
        saveBlocks(blocks);
        console.log(`🧹 [Block] 만료 차단 ${cleaned}건 자동 해제`);
    }
    return cleaned;
}

module.exports = router;
module.exports.cleanupExpiredBlocks = cleanupExpiredBlocks;
module.exports.getActiveReportBlock = getActiveReportBlock;
