/**
 * ============================================================================
 * 파일명: routes/usage.js
 * 역할: 사용량 통계(Usage Analytics) 수집/조회 API
 * ============================================================================
 *
 * [설명]
 *   - POST /api/usage         → 클라이언트가 기능 사용을 보고(단건/다건). 즉시 200. (기능 키·기기 번호 검사 2026-12-14)
 *   - POST /api/push-open     → 푸시 알림을 누른 화면이 발송 번호(sid)를 보고. 즉시 200. (2026-12-14)
 *   - POST /api/app-event     → 튜토리얼 대목 · 관심해역 · 머문 시간을 보고. 즉시 200. (2026-12-14 4단계)
 *   - GET  /api/stats/usage   → 관리자 대시보드용 집계 조회 (일/월/연 + 소속별). 관리자 열쇠 필요 · 관리자 폰 제외(2026-12-14)
 *   - GET  /api/stats/affiliations · /api/stats/usage/csv · POST /api/stats/usage/image → 관리자 열쇠(또는 CSV 는 내려받기 표)
 *   - GET  /api/admin/stats/insight → 종합 통계 새 화면용 숫자(사용 상태 · 이용 패턴 · 특보 반응 · 직군 · 처음 설정 과정 · 관심해역 · 머문 시간). 관리자 열쇠 필요 (2026-12-14)
 *
 * [소속 소급 재분류]
 *   사용량은 services/usage_queue.js 에 deviceId 단위로만 저장된다(소속 미저장).
 *   조회 시점에 설문(data/surveys.json + survey_responses_*.json)에서
 *   "소속" 질문 응답을 읽어 deviceId → 소속 매핑을 만들고, 소속별로 합산한다.
 *   → 나중에 설문에 답하면 과거 사용 기록까지 자동으로 새 소속으로 재분류됨.
 *
 * [연계 파일]
 *   - services/usage_queue.js  → 메모리 큐 + 5초 비동기 flush
 *   - services/device_activity.js → 기기 번호 검사 · 「그 폰이 언제 왔나」·시간대 기록 · 관리자 폰 목록 (2026-12-14)
 *   - services/push_open_log.js → 푸시 누름 기록(발송 번호별 「어느 폰이 몇 초 뒤에 눌렀나」) (2026-12-14)
 *   - services/app_events.js → 튜토리얼 대목 · 폰별 관심해역 · 머문 시간 기록 (2026-12-14 4단계)
 *   - services/widget_installs.js → 폰마다 놓인 홈 화면 위젯 기록 (2026-12-29)
 *   - services/stats_insight.js → 새 화면용 숫자 계산(파일을 읽지 않는 순수 계산 — 기록은 이 파일이 꺼내 넘긴다) (2026-12-14)
 *   - services/subscriber_audit.js → 등록 명단 읽기 · 줄의 묶음(ANDROID/iOS) 가르기 (2026-12-14)
 *   - services/admin_auth.js   → 조회 주소의 관리자 열쇠·내려받기 표 확인 (2026-12-14)
 *   - config/server_config.js  → DATA_DIR
 *   - server.js                → app.use(require('./routes/usage'))
 *   - js/utils.js              → window.trackUsage / trackUsageMany 가 POST /api/usage 호출
 *   - js/admin_collect.js      → renderUsageStatsContent() 가 GET /api/stats/usage 호출
 *   - js/admin/admin_stats_insight.js → 종합 통계 새 화면이 GET /api/admin/stats/insight 호출 (2026-12-14)
 *   - client/js/shared/utils/usage_keys.js → CSV 의 기능 한글 이름표(화면과 공용)
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/server_config');
const usageQueue = require('../services/usage_queue');
const deviceActivity = require('../services/device_activity');
const pushOpenLog = require('../services/push_open_log');
const appEvents = require('../services/app_events');
const widgetInstalls = require('../services/widget_installs');
const statsInsight = require('../services/stats_insight');
// 기능 키 → 한글 이름표. 관리자 화면(admin_collect.js)과 같은 파일을 쓴다(2026-09-10 한 장으로 통합).
// [2026-12-14] 수집 창구(POST /api/usage)가 받는 기능 키의 목록으로도 쓴다 — 이름표에 없는 키는 UNKNOWN_FEATURE 로 센다.
const USAGE_CSV_LABELS = require('../../client/js/shared/utils/usage_keys.js');
// 관리자 열쇠 문지기 — 부를 때 불러온다(routes/push.js 와 같은 꼴: 시험이 admin_auth 를 임시 것으로 바꿔 끼울 수 있게)
const requireAdmin = (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next);
const requireAdminOrTicket = (req, res, next) => require('../services/admin_auth').requireAdminTokenOrTicket(req, res, next);

// 서버 부팅 시 1회: 디스크에서 초기 상태 로드 + 5초 flush 타이머 시작 (idempotent).
usageQueue.init();
deviceActivity.init();
appEvents.init();
widgetInstalls.init();

// 이름표에 없는 기능 키가 오면 이 한 칸에 센다. 버리지 않는 까닭: 조용히 버리면 「새 기능에 이름표를 안 붙였다」와
// 「아무도 안 썼다」가 화면에서 같아 보인다 — 관리자 화면의 「이름표 없음」 묶음에 건수가 보이게 한다.
const UNKNOWN_FEATURE = '_unknown';
// 「화면 이동」 키(아래 탭 누름 — usage_keys.js 'tab.…')의 앞말. 정보를 본 것이 아니라 자리를 옮긴 것이라
// 종전 합계(총 정보제공 건수·기능별·소속별·추이)에는 넣지 않고 byNav 로 따로 준다.
const NAV_PREFIX = 'tab.';

// ============================================================================
// 소속 카테고리 (표시 순서 우선; 실제 응답값에서 동적 도출하되 아래 순서 우선)
// ============================================================================
const AFFILIATION_ORDER = [
    '해양경찰',
    '어업종사자',
    '레저스포츠 활동자',
    '해양수산부',
    '해군',
    '지방자치단체',
    '공공기관',
    '기타(낚시객 등)',
    '소속 미정'
];
const UNASSIGNED = '소속 미정';

// ============================================================================
// deviceId → 소속 매핑 (설문 응답 기반, 조회 시점 계산 + 수 분 TTL 캐시)
// ============================================================================
let _affCache = null;       // { map: {deviceId: 소속}, builtAt: ms }
const AFF_CACHE_TTL_MS = 3 * 60 * 1000; // 3분

function _safeReadJson(filePath, fallback) {
    try {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        }
    } catch (e) { /* 무시 */ }
    return fallback;
}

/**
 * 설문에서 "소속" 질문을 찾아 deviceId → 소속 매핑을 만든다.
 * 여러 설문에 소속 문항이 있으면 모두 훑되, 최신 응답이 이긴다(submittedAt/responseId 기준).
 *
 * @returns {Object} { [deviceId]: 소속문자열 }
 */
function buildAffiliationMap() {
    const now = Date.now();
    if (_affCache && (now - _affCache.builtAt) < AFF_CACHE_TTL_MS) {
        return _affCache.map;
    }

    const map = {};
    try {
        const surveys = _safeReadJson(path.join(DATA_DIR, 'surveys.json'), []);
        if (Array.isArray(surveys)) {
            surveys.forEach(survey => {
                const questions = (survey && survey.questions) || [];
                // 질문 제목에 "소속" 포함된 문항(qId) 수집
                const affQids = questions
                    .filter(q => q && typeof q.title === 'string' && q.title.indexOf('소속') !== -1)
                    .map(q => q.qId);
                if (!affQids.length) return;

                const responses = _safeReadJson(
                    path.join(DATA_DIR, `survey_responses_${survey.id}.json`), []
                );
                if (!Array.isArray(responses)) return;

                // 최신 응답이 이기도록 시간순(오래된→최신) 정렬
                const sorted = responses.slice().sort(
                    (a, b) => (a.responseId || 0) - (b.responseId || 0)
                );
                sorted.forEach(r => {
                    if (!r || !r.deviceId || !r.answers) return;
                    for (let i = 0; i < affQids.length; i++) {
                        let ans = r.answers[affQids[i]];
                        if (Array.isArray(ans)) ans = ans[0]; // 단일선택형이지만 배열일 수 있음
                        if (ans !== undefined && ans !== null && String(ans).trim() !== '') {
                            map[r.deviceId] = String(ans).trim();
                        }
                    }
                });
            });
        }
    } catch (e) {
        console.error('[usage] 소속 매핑 생성 실패:', e && e.message);
    }

    _affCache = { map, builtAt: now };
    return map;
}

/** 응답값을 표준 카테고리로 정규화 (정확히 일치하지 않으면 그대로 두되, 미정만 통일) */
function normalizeAffiliation(value) {
    if (value === undefined || value === null || String(value).trim() === '') return UNASSIGNED;
    return String(value).trim();
}

// ============================================================================
// POST /api/usage  — 수집 (단건/다건)
// ============================================================================
/**
 * body: { deviceId, feature } 또는 { deviceId, features: [...] }
 * 서버가 수신 시각으로 KST 날짜를 계산해 usageQueue 에 누적. 200 즉시 응답.
 *
 * [2026-12-14 검사] 로그인 없는 창구라 아무 글자나 보낼 수 있었다 — 받은 그대로 저장하지 않는다.
 *   - 기능 키: 이름표(usage_keys.js)에 있는 것만 그 이름으로 센다. 없는 것은 UNKNOWN_FEATURE 한 칸에 센다(건수는 남긴다).
 *   - 기기 번호: 꼴이 맞고(device_activity.isDeviceId) 오늘 새 번호 한도 안이면 그 번호로, 아니면 'anonymous' 로 센다.
 *     (종전에는 deviceId 에 '__proto__' 같은 내부 이름을 보내면 서버의 모든 객체가 오염됐다.)
 *   - 같이 적는 것: 그 폰이 오늘 왔다는 것 · 몇 시에 썼나 · 어떤 기능을 몇 시에 썼나(services/device_activity.js).
 * [연계] ← client/js/shared/utils/utils.js trackUsage()/trackUsageMany()
 */
router.post('/api/usage', (req, res) => {
    try {
        const body = req.body || {};
        const now = new Date();
        const kstDate = new Date(now.getTime() + (9 * 60 * 60 * 1000));

        const raw = Array.isArray(body.features) ? body.features : (body.feature ? [body.feature] : []);
        const features = raw.map(f => (typeof f === 'string' && Object.prototype.hasOwnProperty.call(USAGE_CSV_LABELS, f)) ? f : UNKNOWN_FEATURE);
        if (features.length) {
            const deviceId = deviceActivity.touch({ deviceId: body.deviceId, kstDate }) ? body.deviceId : 'anonymous';
            usageQueue.applyUsageMany({ deviceId, features, kstDate });
            deviceActivity.bumpFeatureHours({ features, kstDate });
        }
        // 잘못된 본문이어도 클라이언트 동작에 영향 주지 않도록 항상 200.
        res.json({ ok: true });
    } catch (e) {
        // fire-and-forget 클라이언트와 짝을 맞추되, 서버 로그만 남김.
        console.error('[usage] 수집 실패:', e && e.message);
        res.json({ ok: false });
    }
});

// ============================================================================
// POST /api/push-open  — 푸시 알림 누름 수집 (2026-12-14)
// ============================================================================
/**
 * 푸시 알림을 눌러 들어온 화면이 그 알림의 발송 번호를 알린다.
 * 본문: { sid: '1765678901234' }   머리글: X-Device-Id · X-Client-Kind · X-App-Version · X-Client-Admin (/api/visit 과 같다 — 기기 번호를 주소에 싣지 않는다)
 *   - 장부에 없는 발송 번호면 아무것도 적지 않는다 — 접속 기록도 안 남긴다(지어낸 번호로 device_activity 의 하루 새 기기 번호 한도를 닳게 하는 길을 막는다 · 독립 검토 2026-12-14).
 *   - 아는 번호면, 누른 것도 「그 폰이 왔다」이므로 device_activity.touch 로 마지막 온 날·시간대 칸을 적는다.
 *   - 기기 번호가 꼴에 안 맞거나 없으면(저장소를 못 쓰는 폰) 번호 없는 누름으로 센다.
 *   - 보낸 기기 수를 넘는 누름은 서비스가 버린다(services/push_open_log.js recordOpen).
 *   - 화면은 답을 기다리지 않는다(fire-and-forget). 그래서 잘못된 본문이어도 늘 200 으로 답하고, 결과만 r 칸에 적는다.
 * [연계] ← client/js/push/push_tap_report.js report() · 번호를 싣는 곳: routes/push.js(/api/push-custom · /api/push-typhoon)
 */
router.post('/api/push-open', (req, res) => {
    try {
        const sid = String((req.body && req.body.sid) || '');
        if (!pushOpenLog.SID_RE.test(sid)) return res.json({ ok: false, r: 'bad' });
        if (!pushOpenLog.knows(sid)) return res.json({ ok: false, r: 'unknown' });
        const kstDate = new Date(Date.now() + (9 * 60 * 60 * 1000));
        const deviceId = req.get('X-Device-Id');
        const adminFlag = req.get('X-Client-Admin');
        const known = deviceActivity.touch({
            deviceId, kind: req.get('X-Client-Kind'), ver: req.get('X-App-Version'),
            isAdmin: adminFlag === '1' ? true : (adminFlag === '0' ? false : undefined), kstDate
        });
        const r = pushOpenLog.recordOpen({ sid, deviceId: known ? deviceId : '' });
        res.json({ ok: r === 'ok' || r === 'dup', r });
    } catch (e) {
        console.error('[push-open] 수집 실패:', e && e.message);
        res.json({ ok: false });
    }
});

// ============================================================================
// POST /api/app-event  — 튜토리얼 대목 · 관심해역 · 머문 시간 수집 (2026-12-14 4단계)
// ============================================================================
/**
 * 앱이 통계용으로 알리는 세 가지를 받는다.
 * 본문: { t:'onboard', stage:'zone' } · { t:'zones', all:true } 또는 { t:'zones', zones:['부산앞바다', …] } · { t:'dwell', sec:95, tabs:{ weather:60, ocean_map:35 } }
 * 머리글: X-Device-Id · X-Client-Kind · X-App-Version · X-Client-Admin (/api/visit · /api/push-open 과 같다 — 기기 번호를 주소에 싣지 않는다)
 *   - 기기 번호가 꼴에 안 맞거나 없으면(저장소를 못 쓰는 폰 · 하루 새 번호 한도 초과) 아무것도 적지 않는다(r:'nodevice').
 *     셋 다 「어느 폰인가」가 있어야 뜻이 있는 기록이다 — 대목·해역은 폰마다 한 줄이고, 머문 시간은 관리자 폰을 걸러야 한다.
 *   - 알린 것도 「그 폰이 왔다」이므로 device_activity.touch 로 마지막 온 날·시간대 칸을 적는다.
 *   - 머문 시간은 관리자 폰이면 적지 않는다(r:'admin') — 날짜×폰 종류로 합쳐 적어서 나중에 뺄 수 없기 때문이다.
 *     대목·해역은 폰마다 적혀 있어 조회 때 뺀다(services/stats_insight.js).
 *   - 화면은 답을 기다리지 않는다(fire-and-forget). 그래서 잘못된 본문이어도 늘 200 으로 답하고, 결과만 r 칸에 적는다.
 * [연계] ← client/js/shared/utils/app_events.js → services/app_events.js
 */
router.post('/api/app-event', (req, res) => {
    try {
        const body = (req.body && typeof req.body === 'object') ? req.body : {};
        const t = body.t;
        if (t !== 'onboard' && t !== 'zones' && t !== 'dwell') return res.json({ ok: false, r: 'bad' });
        const kstDate = new Date(Date.now() + (9 * 60 * 60 * 1000));
        const deviceId = req.get('X-Device-Id');
        const adminFlag = req.get('X-Client-Admin');
        const known = deviceActivity.touch({
            deviceId, kind: req.get('X-Client-Kind'), ver: req.get('X-App-Version'),
            isAdmin: adminFlag === '1' ? true : (adminFlag === '0' ? false : undefined), kstDate
        });
        if (!known) return res.json({ ok: false, r: 'nodevice' });
        let r;
        if (t === 'onboard') r = appEvents.recordStage({ deviceId, stage: body.stage, kstDate });
        else if (t === 'zones') r = appEvents.recordZones({ deviceId, all: body.all, zones: body.zones, kstDate });
        else {
            const who = deviceActivity.peek(deviceId) || { kind: '', admin: false };
            r = who.admin ? 'admin' : appEvents.recordDwell({ kind: who.kind, sec: body.sec, tabs: body.tabs, kstDate });
        }
        res.json({ ok: r === 'ok' || r === 'dup' || r === 'same', r });
    } catch (e) {
        console.error('[app-event] 수집 실패:', e && e.message);
        res.json({ ok: false });
    }
});

// ============================================================================
// POST /api/widget-state  — 홈 화면 위젯 목록 수집 (2026-12-29)
// ============================================================================
/**
 * 안드로이드 앱이 「지금 이 폰에 놓인 위젯 목록」을 알린다(놓거나 지우거나 크기를 바꿨을 때 · 하루 한 번).
 * 본문: { font:'medium', sw:360, sh:800, ws:[{ i:7, c:'WarnWidgetProvider', w:350, h:452 }] }   머리글: X-Device-Id
 *   - 앱을 연 적 있는 폰(device_activity 가 아는 번호)만 받는다 — 지어낸 번호로 기록을 늘리지 못하게. 모르는 번호면 r:'nodevice'(폰은 다음에 다시 보낸다).
 *   - ★device_activity.touch 를 부르지 않는다 — 위젯이 저절로 보내는 것이라 「앱에 왔다」가 아니다. 부르면 앱을 안 여는 폰도 날마다 온 것으로 적혀 방문·휴면 통계가 틀어진다.
 *   - 다른 수집 창구와 같이 늘 200 으로 답하고 결과만 r 칸에 적는다.
 * [연계] ← android …/widgetstats/WidgetStatsJob.java → services/widget_installs.js
 */
router.post('/api/widget-state', (req, res) => {
    try {
        const deviceId = req.get('X-Device-Id');
        if (!deviceId || !deviceActivity.peek(deviceId)) return res.json({ ok: false, r: 'nodevice' });
        const now = Date.now();
        const r = widgetInstalls.record({ deviceId, body: req.body, kstDate: new Date(now + (9 * 60 * 60 * 1000)), now });
        res.json({ ok: r !== 'bad', r });
    } catch (e) {
        console.error('[widget-state] 수집 실패:', e && e.message);
        res.json({ ok: false });
    }
});

// ============================================================================
// GET /api/stats/usage  — 조회 (집계)
// ============================================================================
/**
 * 쿼리:
 *   period      = daily | monthly | yearly  (기본 daily)
 *   start, end  = YYYY-MM-DD (없으면 전체 범위)
 *   affiliation = 소속명 콤마구분 복수 (없거나 '전체' 포함이면 전체)
 *
 * 응답:
 *   {
 *     period, start, end, affiliation,
 *     affiliationOrder: [...],            // 표시 순서
 *     trend: [{ bucket, total }],         // 기간 추이 (선택 소속 기준)
 *     byAffiliation: { 소속: total },     // 소속 분포(도넛)
 *     byFeature: { featureKey: total },   // 기능별 누적(선택 소속 기준)
 *     byNav: { 'tab.…': total },          // 화면 이동(탭 누름) — 위·아래 합계에 들어가지 않는다(2026-12-14)
 *     totalEvents,                        // 총 정보제공 건수(선택 소속 기준)
 *     topFeature: { key, count },         // 최다 기능
 *     deviceCount, assignedDeviceCount, unassignedDeviceCount,
 *     excludedAdminDevices                // 통계에서 뺀 관리자 폰 수(2026-12-14 — 관리자 폰의 사용은 위 숫자 어디에도 들어가지 않는다)
 *   }
 */
function computeUsageAggregation(query) {
    const req = { query };   // 기존 본문의 req.query.* 참조를 그대로 유지하기 위한 shim
        const period = ['daily', 'monthly', 'yearly'].indexOf(req.query.period) !== -1
            ? req.query.period : 'daily';
        const start = req.query.start || '';
        const end = req.query.end || '';
        // 소속 복수선택: 콤마구분 문자열을 받아 '전체'/빈값 제외한 배열 → Set.
        // Set 이 비면(=전체 선택 또는 미지정) 필터 미적용.
        const affList = String(req.query.affiliation || '')
            .split(',')
            .map(s => s.trim())
            .filter(s => s !== '' && s !== '전체');
        const affSet = affList.length ? new Set(affList) : null;

        const snapshot = usageQueue.getStatsSnapshot();   // { date: { deviceId: { feature: count } } }
        const affMap = buildAffiliationMap();             // { deviceId: 소속 }
        // [2026-12-14] 관리자 폰은 통계에서 뺀다 — 시험하느라 누른 것이 사용자 사용량에 섞였다.
        //   어느 폰이 관리자 폰인지는 /api/visit 머리글(X-Client-Admin)로 안다(services/device_activity.js).
        const adminSet = deviceActivity.adminDeviceSet();
        const excludedAdmin = {};                         // 조회 범위 안에서 실제로 빠진 관리자 폰

        // ── 집계 누적기 ──
        const trendMap = {};          // bucket -> total (선택 소속 기준)
        const trendByFeatureMap = {}; // feature -> { bucket -> total } (선택 소속 기준, 기능별 추이용)
        const byAffiliation = {};     // 소속 -> total (선택 날짜범위 적용, 소속 필터는 미적용)
        const byFeature = {};         // feature -> total (선택 소속 기준)
        const byNav = {};             // 「화면 이동」 키 -> total (선택 소속 기준 · 위 합계들과 따로)
        let totalEvents = 0;          // 선택 소속 기준 총 건수
        const deviceSet = {};         // 등장 deviceId 집합 (날짜필터 적용)

        function bucketOf(dateStr) {
            if (period === 'monthly') return dateStr.substring(0, 7);   // YYYY-MM
            if (period === 'yearly') return dateStr.substring(0, 4);    // YYYY
            return dateStr;                                             // YYYY-MM-DD
        }

        Object.keys(snapshot).forEach(dateStr => {
            if (start && dateStr < start) return;
            if (end && dateStr > end) return;
            const byDevice = snapshot[dateStr] || {};
            const bucket = bucketOf(dateStr);

            Object.keys(byDevice).forEach(deviceId => {
                if (adminSet.has(deviceId)) { excludedAdmin[deviceId] = true; return; }
                const aff = normalizeAffiliation(affMap[deviceId]);
                const all = byDevice[deviceId] || {};
                // 「화면 이동」 키는 따로 모으고(byNav), 아래 합계에는 넣지 않는다.
                const features = {};
                const navOfDevice = {};
                Object.keys(all).forEach(fk => { (fk.indexOf(NAV_PREFIX) === 0 ? navOfDevice : features)[fk] = all[fk]; });
                // 기기 수도 종전 뜻 그대로 — 탭만 누른 폰은 세지 않는다.
                if (Object.keys(features).length || !Object.keys(navOfDevice).length) deviceSet[deviceId] = aff;

                let deviceTotal = 0;
                Object.keys(features).forEach(fk => {
                    deviceTotal += features[fk] || 0;
                });

                // 소속 분포(도넛)는 항상 전체(필터 미적용 분포)로 집계
                byAffiliation[aff] = (byAffiliation[aff] || 0) + deviceTotal;

                // 선택 소속 필터(복수): 추이/기능별/총건수는 필터 적용
                if (affSet && !affSet.has(aff)) return;

                Object.keys(navOfDevice).forEach(fk => { byNav[fk] = (byNav[fk] || 0) + (navOfDevice[fk] || 0); });
                trendMap[bucket] = (trendMap[bucket] || 0) + deviceTotal;
                totalEvents += deviceTotal;
                Object.keys(features).forEach(fk => {
                    const c = features[fk] || 0;
                    byFeature[fk] = (byFeature[fk] || 0) + c;
                    if (!trendByFeatureMap[fk]) trendByFeatureMap[fk] = {};
                    trendByFeatureMap[fk][bucket] = (trendByFeatureMap[fk][bucket] || 0) + c;
                });
            });
        });

        // 추이를 bucket 오름차순 배열로
        const buckets = Object.keys(trendMap).sort();
        const trend = buckets.map(b => ({ bucket: b, total: trendMap[b] }));

        // 기능별 추이: 각 기능을 전체 bucket 축에 정렬(빠진 구간은 0) → 클라이언트 멀티라인용
        const trendByFeature = {};
        Object.keys(trendByFeatureMap).forEach(fk => {
            const m = trendByFeatureMap[fk];
            trendByFeature[fk] = buckets.map(b => ({ bucket: b, total: m[b] || 0 }));
        });

        // 최다 기능
        let topFeature = { key: null, count: 0 };
        Object.keys(byFeature).forEach(fk => {
            if (byFeature[fk] > topFeature.count) topFeature = { key: fk, count: byFeature[fk] };
        });

        // 소속 분포를 표시 순서로 정렬한 배열도 함께 제공
        const affKeys = Object.keys(byAffiliation);
        affKeys.sort((a, b) => {
            const ia = AFFILIATION_ORDER.indexOf(a);
            const ib = AFFILIATION_ORDER.indexOf(b);
            const oa = ia === -1 ? AFFILIATION_ORDER.length : ia;
            const ob = ib === -1 ? AFFILIATION_ORDER.length : ib;
            if (oa !== ob) return oa - ob;
            return a.localeCompare(b);
        });
        const affiliationDistribution = affKeys.map(k => ({ name: k, total: byAffiliation[k] }));

        // 기기 수 통계 (날짜필터 범위 내 등장 기기 기준)
        let assignedDeviceCount = 0;
        let unassignedDeviceCount = 0;
        Object.keys(deviceSet).forEach(d => {
            if (deviceSet[d] === UNASSIGNED) unassignedDeviceCount++;
            else assignedDeviceCount++;
        });

        return {
            period,
            start,
            end,
            affiliation: affSet ? affList.join(', ') : '전체',
            affiliationOrder: AFFILIATION_ORDER,
            trend,
            trendByFeature,
            byAffiliation,
            affiliationDistribution,
            byFeature,
            byNav,
            totalEvents,
            topFeature,
            deviceCount: Object.keys(deviceSet).length,
            assignedDeviceCount,
            unassignedDeviceCount,
            excludedAdminDevices: Object.keys(excludedAdmin).length   // 통계에서 뺀 관리자 폰 수(2026-12-14)
        };
}

// ★2026-12-14 관리자 열쇠가 있어야 한다 — 통계를 누구나 읽을 수 있었다. 화면의 fetch 래퍼(admin.js)가 열쇠를 붙인다.
router.get('/api/stats/usage', requireAdmin, (req, res) => {
    try {
        res.json(computeUsageAggregation(req.query));
    } catch (e) {
        console.error('[usage] 조회 실패:', e && e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// GET /api/stats/affiliations — 설문(소속 문항) 기반 사용자 소속(직군) 현황
//   buildAffiliationMap() = 기기별 최신 소속 응답 → 소속별 인원수로 집계.
//   설문 미응답 기기는 포함되지 않음(응답자 기준 분포).
// ============================================================================
router.get('/api/stats/affiliations', requireAdmin, (req, res) => {
    try {
        const affMap = buildAffiliationMap();   // { deviceId: 소속 }
        const counts = {};
        Object.keys(affMap).forEach(d => {
            const a = normalizeAffiliation(affMap[d]);
            counts[a] = (counts[a] || 0) + 1;
        });
        const total = Object.keys(counts).reduce((s, k) => s + counts[k], 0);
        // 인원 많은 순 정렬(동수면 표시 순서 우선)
        const distribution = Object.keys(counts)
            .map(k => ({ name: k, count: counts[k] }))
            .sort((a, b) => {
                if (b.count !== a.count) return b.count - a.count;
                const ia = AFFILIATION_ORDER.indexOf(a.name), ib = AFFILIATION_ORDER.indexOf(b.name);
                return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
            });
        res.json({ order: AFFILIATION_ORDER, distribution, totalRespondents: total });
    } catch (e) {
        console.error('[usage] 소속 현황 실패:', e && e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// GET /api/admin/stats/insight — 종합 통계 새 화면용 숫자 (2026-12-14 · 통계 고도화 3단계)
// ============================================================================
/**
 * 종합 통계의 「요약 · 이용자(사용 상태) · 이용 패턴 · 특보 반응 · 직군」 탭이 쓰는 숫자를 한 번에 준다.
 * 쿼리:
 *   days = 7 | 30 | 90  (기본 30 — 추이·시간대·푸시 목록·직군별 이용을 볼 기간. 그 밖의 값은 30 으로 본다)
 *   kind = android | ios | web  (없거나 그 밖의 값이면 전체 — 이용 패턴·직군에만 적용된다)
 * 응답: { today, days, kind, record:{start, days}, status, patterns, alerts, jobs, onboard, zones, dwell, widgets } — 각 칸의 꼴과 기준은 services/stats_insight.js 의 함수 주석
 *   - onboard(처음 설정 과정) · zones(관심해역 — 모든 폰) 는 기간·종류와 관계없이 전체, dwell(머문 시간)은 기간·종류를 따른다(4단계).
 *   - widgets(홈 화면 위젯)는 기간만 따른다 — 안드로이드에만 있다(2026-12-29).
 *   - record.start = 새 기록(device_activity)을 시작한 날. 화면이 「기록 시작 N일째」를 적는다 — 처음 30일은 숫자가 실제보다 작다.
 *   - status(사용 상태)와 alerts(특보 반응)는 kind 와 관계없이 전체다(사용 상태는 그 안에서 ANDROID·iOS 를 따로 주고, 푸시는 받은 폰을 종류별로 적어 두지 않는다).
 * [연계] ← client/js/admin/admin_stats_insight.js(관리자 열쇠는 admin.js 의 fetch 래퍼가 붙인다 — /api/admin/ 주소라 자동)
 *        → services/stats_insight.js(계산) · device_activity.js · push_open_log.js · usage_queue.js · subscriber_audit.js(기록)
 * [부하] 부를 때마다 기록 사본을 만들어 계산한다(저장해 두는 결과 없음). 관리자 화면에서 탭을 열 때만 불린다.
 */
router.get('/api/admin/stats/insight', requireAdmin, (req, res) => {
    try {
        const days = [7, 30, 90].indexOf(Number(req.query.days)) !== -1 ? Number(req.query.days) : 30;
        const kind = ['android', 'ios', 'web'].indexOf(req.query.kind) !== -1 ? req.query.kind : 'all';
        const now = Date.now();
        const today = statsInsight.kstDay(now);
        const seen = deviceActivity.getSeenSnapshot();
        const byDevice = deviceActivity.getHoursSnapshot().byDevice;
        const subscriberAudit = require('../services/subscriber_audit');
        res.json({
            today, days, kind,
            record: statsInsight.recordInfo(seen, today),
            status: statsInsight.status({ today, subs: subscriberAudit.readSubs(), seen, platformOf: subscriberAudit.platformOf, subId: subscriberAudit.subId }),
            patterns: statsInsight.patterns({ today, days, kind, seen, byDevice }),
            alerts: statsInsight.alerts({ today, days, now, sends: pushOpenLog.getSends(), opensOf: pushOpenLog.getOpens, seen, byDevice }),
            jobs: statsInsight.jobs({ today, days, kind, seen, byDevice, usage: usageQueue.getStatsSnapshot(), affMap: buildAffiliationMap(), navPrefix: NAV_PREFIX }),
            onboard: statsInsight.funnel({ onboard: appEvents.getOnboard(), seen, stages: appEvents.STAGES }),
            zones: statsInsight.zonesAll({ today, zones: appEvents.getZones(), seen, all: appEvents.allZones() }),
            dwell: statsInsight.dwell({ today, days, kind, dwell: appEvents.getDwell(), tabs: appEvents.DWELL_TABS }),
            widgets: statsInsight.widgets({ today, days, data: widgetInstalls.get(), seen })
        });
    } catch (e) {
        console.error('[usage] 종합 통계(insight) 조회 실패:', e && e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// GET /api/stats/usage/csv — CSV 다운로드 (Capacitor WebView 호환)
//   클라이언트 blob/data URL 다운로드는 앱(WebView)에서 동작하지 않으므로,
//   설문 CSV(/api/surveys/:id/csv)와 동일하게 실제 서버 URL + Content-Disposition
//   + BOM 으로 내려준다. (기능명은 한글 라벨로 표기)
// ============================================================================
// ★2026-12-14 관리자 열쇠 또는 내려받기 표(?ticket= — POST /api/admin/download-ticket)가 있어야 한다.
//   브라우저로 여는 주소라 머리글을 못 붙여서 표를 쓴다(services/admin_auth.js requireAdminTokenOrTicket).
router.get('/api/stats/usage/csv', requireAdminOrTicket, (req, res) => {
    try {
        const d = computeUsageAggregation(req.query);
        const periodLabel = d.period === 'monthly' ? '월별' : (d.period === 'yearly' ? '연별' : '일별');
        const esc = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
        const rows = [];
        rows.push(esc('SEAGNAL 사용량 통계'));
        rows.push([esc('기간 구분'), esc(periodLabel)].join(','));
        rows.push([esc('조회 범위'), esc((d.start || '') + ' ~ ' + (d.end || ''))].join(','));
        rows.push([esc('소속 필터'), esc(d.affiliation || '전체')].join(','));
        rows.push([esc('총 정보제공 건수'), esc(d.totalEvents || 0)].join(','));
        rows.push('');
        rows.push(esc('[기능별 누적]'));
        // [2026-11-23] 묶음(화면 자리) 칸을 넣고 묶음 순서 → 건수 순으로 적는다. 이름표 꼴은 「묶음 · 기능 · 한 일」(usage_keys.js).
        rows.push([esc('묶음'), esc('기능'), esc('key'), esc('건수'), esc('비중(%)')].join(','));
        const GROUPS = (USAGE_CSV_LABELS.__groups || []).concat(['이름표 없음']);
        const groupOf = k => (USAGE_CSV_LABELS[k] ? USAGE_CSV_LABELS[k].split(' · ')[0] : '이름표 없음');
        const shortOf = k => (USAGE_CSV_LABELS[k] ? USAGE_CSV_LABELS[k].split(' · ').slice(1).join(' · ') : k);
        const feat = Object.keys(d.byFeature).map(k => ({ key: k, count: d.byFeature[k] }));
        feat.sort((a, b) => (GROUPS.indexOf(groupOf(a.key)) - GROUPS.indexOf(groupOf(b.key))) || (b.count - a.count));
        const grand = feat.reduce((s, r) => s + r.count, 0) || 1;
        feat.forEach(r => rows.push([esc(groupOf(r.key)), esc(shortOf(r.key)), esc(r.key), esc(r.count), esc(((r.count / grand) * 100).toFixed(1))].join(',')));
        rows.push('');
        rows.push(esc('[묶음별 합계]'));
        rows.push([esc('묶음'), esc('건수'), esc('비중(%)')].join(','));
        GROUPS.forEach(g => {
            const sum = feat.filter(r => groupOf(r.key) === g).reduce((s, r) => s + r.count, 0);
            if (sum) rows.push([esc(g), esc(sum), esc(((sum / grand) * 100).toFixed(1))].join(','));
        });
        rows.push('');
        rows.push(esc('[소속 분포]'));
        rows.push([esc('소속'), esc('건수')].join(','));
        (d.affiliationDistribution || []).forEach(x => rows.push([esc(x.name), esc(x.total)].join(',')));
        rows.push('');
        rows.push(esc('[기간 추이]'));
        rows.push([esc('구간'), esc('건수')].join(','));
        (d.trend || []).forEach(t => rows.push([esc(t.bucket), esc(t.total)].join(',')));

        const csv = '﻿' + rows.join('\n');
        const fname = 'seagnal_usage_' + (d.affiliation || 'all') + '_' + new Date().toISOString().slice(0, 10) + '.csv';
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(fname) + '"');
        res.send(csv);
    } catch (e) {
        console.error('[usage] CSV 실패:', e && e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================================
// 이미지(PNG) 다운로드 중계 — Capacitor WebView 호환
//   클라이언트가 만든 PNG(dataURL)는 WebView 에서 <a download>/길게눌러저장이 안 되므로,
//   ① POST 로 PNG 를 서버에 잠깐 보관(토큰 발급) → ② 시스템 브라우저로 GET 토큰 URL 을 열어
//   브라우저가 파일을 받게 한다(CSV 와 동일 원리).
//   - 전역 express.json(5mb) 을 우회하려고 text/plain 으로 받는다(라우트 전용 30mb).
//   - 토큰 보관은 메모리 Map + 5분 TTL, 1회 다운로드 후 즉시 삭제.
//   - [2026-12-14] 맡기기(POST)는 관리자 열쇠가 있어야 한다 — 누구나 30MB 를 서버 메모리에 올릴 수 있었다.
//     받기(GET)는 방금 받은 한 번짜리 토큰이 열쇠라 그대로 둔다.
// ============================================================================
const _usageImgStore = new Map(); // token -> { buf, name, exp }
function _gcUsageImg() {
    const now = Date.now();
    for (const [k, v] of _usageImgStore) { if (v.exp < now) _usageImgStore.delete(k); }
}
router.post('/api/stats/usage/image', requireAdmin, express.text({ type: '*/*', limit: '30mb' }), (req, res) => {
    try {
        const png = typeof req.body === 'string' ? req.body : '';
        const name = (req.query.name || ('seagnal_' + Date.now() + '.png')).toString();
        if (png.indexOf('data:image/') !== 0) return res.status(400).json({ error: 'invalid image' });
        const b64 = png.split(',')[1] || '';
        const buf = Buffer.from(b64, 'base64');
        if (!buf.length) return res.status(400).json({ error: 'empty image' });
        _gcUsageImg();
        const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
        _usageImgStore.set(token, { buf, name, exp: Date.now() + 5 * 60 * 1000 });
        res.json({ token });
    } catch (e) {
        console.error('[usage] image POST 실패:', e && e.message);
        res.status(500).json({ error: e.message });
    }
});
router.get('/api/stats/usage/image/:token', (req, res) => {
    const item = _usageImgStore.get(req.params.token);
    if (!item || item.exp < Date.now()) {
        _usageImgStore.delete(req.params.token);
        return res.status(404).send('이미지가 만료되었거나 존재하지 않습니다.');
    }
    _usageImgStore.delete(req.params.token); // 1회 다운로드
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="' + encodeURIComponent(item.name) + '"');
    res.send(item.buf);
});

module.exports = router;
