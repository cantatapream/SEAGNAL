/**
 * ============================================================================
 * 파일명: services/admin_auth.js
 * 역할 : 관리자 비밀번호 검증 + 토큰 기반 인증 (Phase 4-A 보안 강화)
 * ============================================================================
 *
 * [왜 이 파일이 생겼는가]
 *   기존 동작:
 *     - 클라이언트 코드(index2.html, admin.js)에 비밀번호가 하드코딩되어 있음
 *     - 서버 admin API는 누구나 호출 가능 (인증 미들웨어 0건)
 *     → 누구나 점검 모드 토글 가능 / 비밀번호 소스 보기로 노출
 *   변경 후 (이 모듈 도입):
 *     - 비밀번호는 환경변수(ADMIN_PASSWORD)에만 존재, 코드에 노출 0
 *     - 로그인 성공 시 랜덤 토큰 발급 → 이후 모든 admin API 호출에 토큰 필요
 *     - 토큰 없으면 401 거부 → 서비스 마비 공격 차단
 *
 * [주요 함수]
 *   verifyPassword(password)              비밀번호 일치 여부만 검증 (점검 우회용)
 *   issueToken(password, longTerm)        비밀번호 검증 후 토큰 발급
 *   verifyToken(token)                    토큰 유효성 (만료 포함) 검증
 *   requireAdminToken (Express 미들웨어)  X-Admin-Token 헤더 검증
 *   issueDownloadTicket()                 파일 내려받기용 「한 번 쓰는 표」 발급 (2026-12-14)
 *   requireAdminTokenOrTicket (미들웨어)  열쇠 또는 내려받기 표 검증 — 통계 CSV 주소용
 *
 * [토큰 만료 정책]
 *   기본(longTerm=false): 24시간 — 일반 admin 작업
 *   장기(longTerm=true) : 30일   — "비밀번호 저장" 체크 사용자
 *
 * [메모리 관리]
 *   토큰은 서버 메모리에만 보관 (Map<token, expiresAt>).
 *   서버 재시작 시 모든 토큰 무효 → admin들 재로그인 필요 (의도).
 *   1시간마다 만료된 토큰 자동 청소 (메모리 누수 방지).
 *
 * [연계]
 *   - routes/admin.js : 본 모듈의 미들웨어와 헬퍼 사용
 *   - .env / Fly.io secrets : ADMIN_PASSWORD 값 보관
 *   - js/admin.js : 클라이언트가 /api/admin/login 호출 후 X-Admin-Token 사용
 *
 * [초보자 안내]
 * "토큰(Token)" 은 손목띠 같은 거예요. 입구(로그인)에서 비밀번호 확인하고
 * 채워주면, 안에서는 손목띠만 보이면 통과. 손목띠는 일정 시간 후 풀려요.
 * 비밀번호를 매번 들고 다니지 않아도 되어 보안과 편의가 모두 좋아집니다.
 * ============================================================================
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ============================================================================
// 환경변수에서 비밀번호 로드 (서버 시작 시 1회)
// ============================================================================
//
// .env 파일에 ADMIN_PASSWORD=... 형태로 정의되어 있어야 함.
// Fly.io 배포 시: `fly secrets set ADMIN_PASSWORD=<값>` 로 등록.
//
// 안전 가드:
//   - 환경변수 미설정 시 비어있는 문자열 → 어떤 입력으로도 인증 실패
//     (코드에 비밀번호 fallback 을 두면 보안 회귀가 됨)
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!ADMIN_PASSWORD) {
    console.warn('[admin_auth] ⚠ ADMIN_PASSWORD 환경변수가 설정되지 않았습니다. 모든 admin 로그인이 실패합니다.');
}

// ============================================================================
// 상수
// ============================================================================

// 짧은 만료 (일반 admin 작업): 24시간
const TOKEN_TTL_SHORT_MS = 24 * 60 * 60 * 1000;

// 긴 만료 ("비밀번호 저장" 체크 사용자): 30일
const TOKEN_TTL_LONG_MS = 30 * 24 * 60 * 60 * 1000;

// 만료 토큰 청소 주기: 1시간마다 1회
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

// ============================================================================
// 토큰 디스크 영속화 — Fly.io 볼륨 활용 (data/admin_tokens.json)
// ============================================================================
//
// [왜 디스크 저장이 필요한가]
//   기존: 토큰을 서버 메모리(Map)에만 저장 → 배포로 서버 재시작 시 모든 토큰
//         무효 → 사용자가 "비밀번호 저장(30일)" 체크해도 매 배포마다 재로그인.
//   개선: data/admin_tokens.json 에 동기화. Fly.io 의 mount 된 볼륨이므로
//         컨테이너 재시작에도 데이터 유지 → 진짜 30일 자동 로그인 동작.
//
// [보안]
//   - 토큰 파일은 .gitignore 에 추가하여 git 추적 차단.
//   - Fly.io 볼륨은 같은 앱 내에서만 접근 가능 (외부 노출 없음).
//   - 토큰 자체는 256bit 무작위라 파일이 유출되어도 추측 불가.
//
// [동시성]
//   토큰 발급/만료는 자주 일어나지 않으므로 단순 atomic write 패턴 충분:
//   임시 파일에 쓰고 rename 으로 교체 → 도중에 크래시 나도 옛 파일 보존.

const TOKENS_FILE = path.join(__dirname, '..', 'data', 'admin_tokens.json');
const TOKENS_FILE_TMP = TOKENS_FILE + '.tmp';

// ============================================================================
// 토큰 저장소 — 서버 메모리 (디스크와 양방향 동기화)
// ============================================================================
//
// key   : 토큰 문자열 (64자 hex)
// value : { expiresAt: number(timestamp ms) }
//
// Map 사용 이유:
//   - O(1) 조회
//   - 키 추가/삭제 추적 용이
//   - 만료 일괄 처리 시 entries() 순회
const tokens = new Map();

// ============================================================================
// 헬퍼: 비밀번호 일치 검증
// ============================================================================

/**
 * 입력 비밀번호가 ENV의 ADMIN_PASSWORD 와 일치하는지 검증.
 *
 * [타이밍 공격 방어]
 *   단순 === 비교는 문자열 길이/일치 위치에 따라 시간이 미세하게 달라져
 *   원격 공격자가 추론을 시도할 수 있음. crypto.timingSafeEqual 로 상수
 *   시간 비교 → 입력 길이에 따른 부수 정보 누출 차단.
 *
 *   주의: 길이가 다르면 timingSafeEqual 는 예외를 던지므로,
 *         사전에 같은 길이로 패딩 후 비교 후 길이도 함께 검사.
 *
 * @param {string} input 사용자가 보낸 비밀번호
 * @returns {boolean} 일치 여부
 */
function verifyPassword(input) {
    if (typeof input !== 'string') return false;
    if (!ADMIN_PASSWORD) return false;          // ENV 미설정 → 항상 실패

    // 길이 다르면 즉시 false (timingSafeEqual 는 동일 길이 버퍼만 받음)
    if (input.length !== ADMIN_PASSWORD.length) {
        // 길이가 달라도 일관된 비교 시간을 흉내내기 위해 더미 비교 수행
        try {
            const a = Buffer.from(input.padEnd(ADMIN_PASSWORD.length, '\0'));
            const b = Buffer.from(ADMIN_PASSWORD);
            crypto.timingSafeEqual(a, b);
        } catch (_) { /* 무시 */ }
        return false;
    }

    try {
        return crypto.timingSafeEqual(
            Buffer.from(input),
            Buffer.from(ADMIN_PASSWORD)
        );
    } catch (_) {
        return false;
    }
}

// ============================================================================
// 디스크 입출력 — 토큰 영속화
// ============================================================================

/**
 * 메모리 Map 의 현재 상태를 data/admin_tokens.json 에 atomic 하게 저장.
 *
 * [atomic write 패턴]
 *   1) tmp 파일에 먼저 씀
 *   2) tmp 를 실제 파일명으로 rename (원자적 교체)
 *   → 도중 크래시가 나도 옛 파일이 그대로 남아 자료 손실 방지.
 *
 * [실패 시]
 *   조용히 로그만 남기고 무시. 토큰 동작 자체는 메모리만으로도 유지됨.
 *   다음 발급/청소 시 다시 시도.
 */
function saveTokensToDisk() {
    try {
        const obj = {};
        for (const [token, entry] of tokens.entries()) {
            obj[token] = { expiresAt: entry.expiresAt };
        }
        fs.writeFileSync(TOKENS_FILE_TMP, JSON.stringify(obj), 'utf8');
        fs.renameSync(TOKENS_FILE_TMP, TOKENS_FILE);
    } catch (e) {
        console.warn('[admin_auth] 토큰 디스크 저장 실패:', e && e.message);
    }
}

/**
 * 서버 시작 시 1회 호출. data/admin_tokens.json 에서 토큰 복원.
 *
 * [동작]
 *   - 파일이 없거나 깨졌으면 빈 Map 으로 시작 (안전 폴백)
 *   - 만료된 토큰은 로드하지 않음 (자연 청소)
 *   - 정상 토큰만 메모리 Map 에 적재 → 배포 후에도 자동 로그인 유지
 */
function loadTokensFromDisk() {
    try {
        if (!fs.existsSync(TOKENS_FILE)) {
            return;       // 첫 배포 등 — 빈 상태로 시작
        }
        const raw = fs.readFileSync(TOKENS_FILE, 'utf8');
        const obj = JSON.parse(raw);
        const now = Date.now();
        let loaded = 0;
        let expired = 0;
        for (const token of Object.keys(obj)) {
            const entry = obj[token];
            if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now) {
                tokens.set(token, { expiresAt: entry.expiresAt });
                loaded++;
            } else {
                expired++;
            }
        }
        if (loaded + expired > 0) {
            console.log(`[admin_auth] 디스크에서 토큰 복원: 유효 ${loaded} / 만료 ${expired}`);
        }
        // 만료 토큰을 정리한 새 상태를 다시 저장 (디스크 청소)
        if (expired > 0) saveTokensToDisk();
    } catch (e) {
        console.warn('[admin_auth] 토큰 디스크 로드 실패 (빈 상태로 시작):', e && e.message);
    }
}

// 서버 시작 시 1회 — 모듈 로드 즉시 실행
loadTokensFromDisk();

// ============================================================================
// 토큰 발급 / 검증
// ============================================================================

/**
 * 비밀번호를 받아 검증 후 토큰을 발급.
 *
 * @param {string} password 사용자가 보낸 비밀번호
 * @param {boolean} longTerm true 면 30일, false 면 24시간 만료
 * @returns {{ token: string, expiresAt: number } | null}
 *          성공 시 토큰+만료시각, 실패 시 null
 */
function issueToken(password, longTerm) {
    if (!verifyPassword(password)) return null;

    // 64자 hex 토큰. 256비트 무작위 → 무차별 대입 사실상 불가.
    const token = crypto.randomBytes(32).toString('hex');
    const ttl = longTerm ? TOKEN_TTL_LONG_MS : TOKEN_TTL_SHORT_MS;
    const expiresAt = Date.now() + ttl;

    tokens.set(token, { expiresAt });
    saveTokensToDisk();   // [영속화] 발급 즉시 디스크 동기화
    return { token, expiresAt };
}

/**
 * 토큰이 유효한지(존재 + 만료 안 됨) 검증.
 *
 * 만료 토큰을 만나면 즉시 제거 (지연 청소).
 *
 * @param {string} token X-Admin-Token 헤더 값
 * @returns {boolean}
 */
function verifyToken(token) {
    if (typeof token !== 'string' || token.length === 0) return false;
    const entry = tokens.get(token);
    if (!entry) return false;
    if (entry.expiresAt < Date.now()) {
        tokens.delete(token);    // 만료된 토큰 즉시 제거
        saveTokensToDisk();      // [영속화] 만료 정리 즉시 반영
        return false;
    }
    return true;
}

// ============================================================================
// 주기적 청소 — 만료된 토큰을 메모리에서 일괄 제거
// ============================================================================
//
// verifyToken 에서 지연 청소도 하지만, 한 번 발급된 후 verify 호출 없는
// 토큰은 영원히 메모리에 남을 수 있음. 1시간 단위 일괄 청소로 보강.
setInterval(() => {
    const now = Date.now();
    let removed = 0;
    for (const [token, entry] of tokens.entries()) {
        if (entry.expiresAt < now) {
            tokens.delete(token);
            removed++;
        }
    }
    if (removed > 0) {
        console.log(`[admin_auth] 만료 토큰 ${removed} 개 청소 완료. 잔여: ${tokens.size}`);
        saveTokensToDisk();   // [영속화] 정기 청소 결과 반영
    }
}, CLEANUP_INTERVAL_MS);

// ============================================================================
// Express 미들웨어 — 보호된 admin 라우트에 적용
// ============================================================================

/**
 * X-Admin-Token 헤더를 검증하는 미들웨어.
 *
 * 사용:
 *   router.use('/api/admin', requireAdminToken);   // 또는
 *   router.get('/api/admin/foo', requireAdminToken, handler);
 *
 * 예외 라우트(로그인 / 점검 우회 검증) 는 이 미들웨어 적용 전에 등록해야 함.
 *
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
function requireAdminToken(req, res, next) {
    const token = req.get('X-Admin-Token') || req.get('x-admin-token') || '';
    if (verifyToken(token)) {
        return next();
    }
    return res.status(401).json({
        error: '관리자 인증이 필요합니다. 다시 로그인하세요.',
        code: 'ADMIN_AUTH_REQUIRED'
    });
}

// ============================================================================
// 내려받기 표 — 관리자가 파일(CSV)을 내려받을 때 한 번만 쓰는 짧은 표 (2026-12-14)
// ============================================================================
//
// [왜 필요한가]
//   통계 CSV 는 앱(WebView) 안에서 못 받아 시스템 브라우저로 주소를 연다(admin_collect.js _usageOpenDownloadUrl).
//   브라우저로 여는 주소에는 머리글(X-Admin-Token)을 붙일 수 없다. 그렇다고 관리자 열쇠를 주소에 적으면
//   30일짜리 열쇠가 브라우저 방문 기록에 남는다. 그래서 「5분 안에 한 번만 쓰는 표」를 따로 준다.
//
// 표는 서버 메모리에만 둔다(서버가 다시 뜨면 사라진다 — 다시 누르면 된다).
const DOWNLOAD_TICKET_TTL_MS = 5 * 60 * 1000;   // 없으면: 쓰지 않은 표가 주소에 남아 언제든 통계 파일을 받을 수 있다
const downloadTickets = new Map();              // 표 → 만료 시각(ms)

/**
 * 내려받기 표를 하나 만든다. 관리자 열쇠가 확인된 뒤(/api/admin/download-ticket)에만 부른다.
 * 예: issueDownloadTicket() → 'a3f0…'(48자) — 5분 안에 한 번 쓸 수 있다
 * @returns {string}
 * [연계] ← routes/admin.js POST /api/admin/download-ticket ← client/js/admin/admin_collect.js(CSV 내보내기)
 */
function issueDownloadTicket() {
    const now = Date.now();
    for (const [t, exp] of downloadTickets.entries()) { if (exp < now) downloadTickets.delete(t); }
    const ticket = crypto.randomBytes(24).toString('hex');
    downloadTickets.set(ticket, now + DOWNLOAD_TICKET_TTL_MS);
    return ticket;
}

/**
 * 관리자 열쇠(머리글)나 내려받기 표(주소의 ?ticket=) 가운데 하나가 맞아야 지나가는 문지기. 표는 쓰는 순간 지운다.
 * 예: router.get('/api/stats/usage/csv', requireAdminTokenOrTicket, handler)
 * @param {import('express').Request}  req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 * [연계] ← routes/usage.js(/api/stats/usage/csv) · routes/stats.js(/api/stats/visitors/csv)
 */
function requireAdminTokenOrTicket(req, res, next) {
    const ticket = req.query && typeof req.query.ticket === 'string' ? req.query.ticket : '';
    if (ticket && downloadTickets.has(ticket)) {
        const exp = downloadTickets.get(ticket);
        downloadTickets.delete(ticket);
        if (exp >= Date.now()) return next();
    }
    return requireAdminToken(req, res, next);
}

// ============================================================================
// 운영자 헬프: 현재 등록된 토큰 개수 조회 (디버깅용, 토큰 자체 노출 안 함)
// ============================================================================
function getActiveTokenCount() {
    return tokens.size;
}

module.exports = {
    verifyPassword,
    issueToken,
    verifyToken,
    requireAdminToken,
    issueDownloadTicket,
    requireAdminTokenOrTicket,
    getActiveTokenCount,
    // 외부에서 만료 정책 확인용 (테스트, 로그)
    TOKEN_TTL_SHORT_MS,
    TOKEN_TTL_LONG_MS,
};
