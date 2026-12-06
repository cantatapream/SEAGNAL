// ============================================================================
// Google Cloud Storage 자동 백업 모듈 (Free Tier: us-west1)
// ============================================================================
//
// [Lazy Require 적용 — 시작 속도 최적화]
//   `@google-cloud/storage` SDK 는 require 만 해도 약 7초가 걸리는 무거운 모듈이다.
//   매일 자정 cron 에서만 사용하는데 require 를 파일 상단에서 하면
//   서버 startup 마다 7초가 추가되어 fly.io 의 health check 가 실패하는 원인이 된다.
//   → 모듈을 함수 내부에서 require ("lazy require") 하여 첫 호출 시점에만 로딩되도록 한다.
//   Node.js 의 require 는 캐시되므로 두 번째 호출부터는 즉시 반환된다.
//
// [연계]
//   - server.js → const cloudBackup = require('./cloud_backup')
//                 cron.schedule(..., () => cloudBackup.performBackup())
//   - cron 호출 시점(매일 KST 00:05)에 첫 require 가 일어나며 사용자 응답에는 영향 없음.
//   - (2026-12-06) 백업이 끝나면 오래된 날짜 폴더의 **게시물 사본(promo.json)만** 지워 최근 30일치만 남긴다 — pruneOldBackups.
//     사용자 「30일치로 하자」 → 「게시물에 대해서만 30일 백업해줘 나머지는 그대로 유지하고」.
//     방문자·설문·구독자·공지·조회수 등 나머지 사본은 날짜와 상관없이 전부 남는다(지우는 코드 없음).
//     게시물 파일만 사진이 들어 있어 크다(2026-12 약 9.5MB/일) — 종전에는 날마다 쌓이기만 했다(무료 한도 5GB — routes/admin.js storage-usage).
//     화면: 관리자 → 저장소 → Google Cloud Storage 카드의 「게시물 사본」 줄(routes/admin.js 가 버킷을 직접 세어 보여 준다).
//     시험: scripts/test_backup_prune.js
// ============================================================================

const path = require('path');
const fs = require('fs');

// 백업 봇 인증키 경로
const KEY_FILE_PATH = path.join(__dirname, '..', 'secrets', 'serviceAccountKey_Backup.json');
const BUCKET_NAME = 'seagnal-server-backup'; // 사용자 버킷 이름
const DATA_DIR = path.join(__dirname, 'data');
// 게시물 사본(promo.json)을 남겨 둘 날짜 수 — 사용자 확정 2026-12-06 「30일치로 하자」·「게시물에 대해서만」
const KEEP_DAYS = 30;

/**
 * 오늘(KST)의 백업 폴더 이름. 예: backupFolderName(new Date('2026-12-05T15:05:00Z')) → 'backup_20261206'
 * @param {Date} [now]
 * @returns {string}
 * [연계] ← uploadFile(올릴 자리) · performBackup(정리 기준일)
 */
function backupFolderName(now = new Date()) {
    const kstDate = new Date(now.getTime() + (9 * 60 * 60 * 1000));
    return `backup_${kstDate.toISOString().split('T')[0].replace(/-/g, '')}`;
}

// ============================================================================
// Bucket 인스턴스 lazy 초기화
// ============================================================================
// 첫 호출 시 @google-cloud/storage 를 require 하고 Storage / bucket 인스턴스를
// 만든 뒤 캐시한다. 인증키 파일이 없거나 초기화에 실패하면 null 을 캐시하여
// 이후 호출들이 즉시 no-op 이 되도록 한다.
let _bucket = null;            // 캐시된 bucket 인스턴스
let _bucketInitDone = false;   // 첫 초기화 시도가 끝났는지 여부

/**
 * GCS bucket 인스턴스 lazy init + 캐시.
 * 환경변수(BUCKET 키 등) 미설정이거나 SDK 미설치 시 null 반환 → 호출자가 backup skip.
 *
 * [멱등성] _bucketInitDone 플래그로 1회만 초기화.
 */
function getBucket() {
    if (_bucketInitDone) return _bucket;
    _bucketInitDone = true;

    if (!fs.existsSync(KEY_FILE_PATH)) {
        console.warn('⚠️ 백업용 인증키 파일(serviceAccountKey_Backup.json)이 없습니다. 클라우드 백업이 비활성화됩니다.');
        return null;
    }

    try {
        // [Lazy Require] 무거운 SDK 를 첫 호출 시점에 로딩 (~7초 1회).
        // 이후 호출은 Node 내부 모듈 캐시로 즉시 반환됨.
        const { Storage } = require('@google-cloud/storage');
        const storage = new Storage({
            keyFilename: KEY_FILE_PATH,
            projectId: require(KEY_FILE_PATH).project_id
        });
        _bucket = storage.bucket(BUCKET_NAME);
        console.log(`📦 Google Cloud Backup 초기화 완료 (Bucket: ${BUCKET_NAME})`);
    } catch (e) {
        console.error('⚠️ Google Cloud Backup 초기화 실패:', e.message);
        _bucket = null;
    }
    return _bucket;
}

/**
 * 단일 파일 업로드 함수
 * 로컬 data/ 폴더에 있는 파일을 클라우드 버킷의 backup_YYYYMMDD/ 경로로 업로드한다.
 * 인증키가 없거나 대상 파일이 없으면 조용히 종료한다.
 * @param {string} fileName 예: 'promo.json'
 * @param {object} [bucket] 시험용 주입(기본: 실제 버킷)
 * @param {string} [dataDir] 시험용 주입(기본: data/)
 * @returns {Promise<'ok'|'skip'|'fail'>} 올림 / 대상 없음 / 실패 — performBackup 이 「실패가 있으면 오래된 사본을 지우지 않는다」에 쓴다
 */
async function uploadFile(fileName, bucket = getBucket(), dataDir = DATA_DIR) {
    if (!bucket) return 'skip';

    const filePath = path.join(dataDir, fileName);
    if (!fs.existsSync(filePath)) {
        // console.log(`ℹ️ 백업 대상 파일 없음: ${fileName}`);
        return 'skip';
    }

    try {
        // 클라우드 저장 경로: backup_YYYYMMDD/filename.json
        const dateFolder = backupFolderName();
        const destination = `${dateFolder}/${fileName}`;

        await bucket.upload(filePath, {
            destination: destination,
            metadata: {
                cacheControl: 'private, max-age=0',
            },
        });

        console.log(`✅ [Backup] ${fileName} -> ${destination} 업로드 성공`);
        return 'ok';
    } catch (e) {
        console.error(`❌ [Backup] ${fileName} 업로드 실패:`, e.message);
        return 'fail';
    }
}

/**
 * 오래된 **게시물 사본**(`backup_YYYYMMDD/promo.json`)을 지워 최근 keep 개(기본 30일치)만 남긴다. ⚠지운 사본은 되돌릴 수 없다.
 *
 * 지우는 것: 이름이 정확히 `backup_YYYYMMDD/promo.json` 인 파일 중, 날짜를 최신순으로 세어 keep 번째 뒤의 것.
 * 안 지우는 것(안전 조건):
 *  - **게시물 사본이 아닌 것은 전부** — 같은 날짜 폴더의 방문자·설문·구독자·공지·조회수(promo_views.json) 등은 날짜와 상관없이 남는다.
 *  - 오늘의 게시물 사본이 버킷 목록에 실제로 보이지 않으면 아무것도 지우지 않는다(오늘 백업이 안 올라간 날).
 *  - 「30일」은 달력이 아니라 **게시물 사본이 든 날짜의 개수**다 — 백업이 한동안 멈췄다 다시 돌아도 남은 사본이 30개 밑으로 줄지 않는다.
 *  - `backup_YYYYMMDD/promo.json` 꼴이 아닌 것(다른 폴더·더 깊은 경로·날짜 자리가 8자리 숫자가 아닌 것)과 오늘보다 뒤 날짜는 건드리지도 세지도 않는다.
 *  - 파일 하나를 못 지워도 나머지는 계속 지우고, 못 지운 수를 돌려준다(부르는 쪽이 관리자에게 알린다).
 *  - 이미 없는 파일(404 — 사람이 먼저 지웠거나 두 곳이 동시에 돎)은 실패로 세지 않는다(ignoreNotFound).
 *  - 못 지운 것만 끝에 한 번 더 지워 본다. 잠깐의 통신 오류로 「정리 실패」 푸시가 가지 않게.
 *    (종전 주석 「구글 SDK 는 삭제를 다시 시도하지 않는다」는 소스 한 곳만 읽고 쓴 말이라 지웠다 — 진짜 SDK(7.19)를 가짜 서버에 물려 500 을 주면
 *     삭제 한 번에 요청이 4번 간다(실측 2026-12-06). 왜 다시 시도하는지는 끝까지 확인하지 못했다. 한 번 더 지워 보는 것은 있어도 해롭지 않아 둔다.)
 * 예: 게시물 사본이 35일치(오늘 포함) → 가장 오래된 5일치의 promo.json 만 지움 → { kept: 30, prunedFolders: 5, deleted: 5, failed: 0 }
 * @param {object} bucket GCS 버킷(getFiles() → [파일들], 파일.name · 파일.delete())
 * @param {{keep?: number, today?: string}} [opt] today 예: 'backup_20261206'
 * @returns {Promise<{kept:number, prunedFolders:number, deleted:number, failed:number, skipped?:string, error?:string}>}
 * [연계] ← performBackup(백업이 실패 없이 끝난 뒤에만) / 시험 scripts/test_backup_prune.js / 화면 routes/admin.js storage-usage(보관 일수)
 */
async function pruneOldBackups(bucket, { keep = KEEP_DAYS, today = backupFolderName() } = {}) {
    const [files] = await bucket.getFiles();
    const byFolder = new Map();
    for (const f of files) {
        const m = /^(backup_\d{8})\/promo\.json$/.exec(f.name);
        if (!m || m[1] > today) continue;
        if (!byFolder.has(m[1])) byFolder.set(m[1], []);
        byFolder.get(m[1]).push(f);
    }
    const folders = [...byFolder.keys()].sort().reverse();   // 최신 먼저
    if (!byFolder.has(today)) return { kept: folders.length, prunedFolders: 0, deleted: 0, failed: 0, skipped: 'no_today_backup' };
    const doomed = folders.slice(keep).reverse();             // 가장 오래된 것부터 지운다
    let deleted = 0, failed = 0, error;
    let todo = [].concat(...doomed.map((folder) => byFolder.get(folder)));
    for (let round = 0; round < 2 && todo.length; round++) {   // 1회째 + 못 지운 것만 한 번 더
        const again = []; failed = 0; error = undefined;
        for (const f of todo) {
            try { await f.delete({ ignoreNotFound: true }); deleted++; } catch (e) { again.push(f); failed++; error = String((e && e.message) || e).slice(0, 200); }
        }
        todo = again;
    }
    return Object.assign({ kept: Math.min(folders.length, keep), prunedFolders: doomed.length, deleted, failed }, error ? { error } : {});
}

// 「오늘의 게시물 사본이 쓸 만한가」를 가르는 파일 — 운영에서는 늘 내용이 있다. 지우는 것이 게시물 사본뿐이라 이것만 본다.
const CORE_FILES = ['promo.json'];

/**
 * 서버 자료 폴더의 핵심 파일이 멀쩡한지 본다. 멀쩡하면 '' , 아니면 까닭 한 줄.
 * 올리기가 「성공」해도 올린 내용이 빈 껍데기일 수 있다 — 디스크가 꽉 차 0바이트로 잘린 날, 볼륨이 안 붙어 자료 폴더가 빈 날.
 * 그런 날에도 옛 사본을 지우면 30일 뒤에는 좋은 사본이 하나도 안 남는다(독립 검토가 0바이트 파일 하나로 재현) → 그런 날은 지우지 않는다.
 * 예: promo.json 이 '[]' → 'promo.json 이 비어 있음' · 없음 → 'promo.json 없음' · 내용 있음 → ''
 * @param {string} dataDir
 * @returns {string}
 * [연계] ← performBackup(정리 전) / 시험 scripts/test_backup_prune.js
 */
function coreDataProblem(dataDir) {
    for (const name of CORE_FILES) {
        const file = path.join(dataDir, name);
        if (!fs.existsSync(file)) return `${name} 없음`;
        let v; try { v = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return `${name} 을 읽을 수 없음(깨짐)`; }
        const n = Array.isArray(v) ? v.length : (v && typeof v === 'object' ? Object.keys(v).length : 0);
        if (!n) return `${name} 이 비어 있음`;
    }
    return '';
}

/**
 * 전체 데이터 백업 실행 (주요 파일)
 * server.js 의 cron 에서 매일 KST 00:05 에 호출됨.
 * 오래된 게시물 사본 정리(pruneOldBackups — promo.json 만, 최근 30일치만 남김)는 아래가 모두 맞을 때만 한다:
 *   ① 운영 앱(FLY_APP_NAME === 'seagnal-server') — 같은 인증키를 가진 다른 환경(스테이징·수동 배포)이 운영 사본을 지우지 않게
 *   ② 올리기가 하나도 실패하지 않았고 하나 이상 올라감  ③ 핵심 파일이 멀쩡함(coreDataProblem)
 * ①이 아니면 조용히 건너뛴다(운영이 아니니 알릴 일이 아니다 — ②③이 틀어져 있어도 푸시 없음. ①을 가장 먼저 본다).
 * 운영인데 ②③이 아니면 정리를 건너뛰고 관리자에게 푸시 「백업 확인 필요」 — 백업이 온전하지 않은 날이 조용히 이어지지 않게.
 * 정리가 실패해도(지울 권한 없음 등) 푸시 「백업 정리 실패」.
 * @param {{bucket?: object, dataDir?: string, push?: function, appName?: string}} [deps] 시험용 주입. 기본: 실제 버킷 · data/ · services/admin_push.js sendAdminPush · FLY_APP_NAME
 * @returns {Promise<{ok:number, failed:number, prune?:object}|undefined>} 인증키가 없으면 undefined
 */
async function performBackup({ bucket = getBucket(), dataDir = DATA_DIR, push = (t, b, d) => require('./services/admin_push').sendAdminPush(t, b, d), appName = process.env.FLY_APP_NAME } = {}) {
    if (!bucket) return;
    let ok = 0, failed = 0;
    const count = (r) => { if (r === 'ok') ok++; else if (r === 'fail') failed++; };

    console.log('🔄 [Daily Backup] 클라우드 백업 시작...');
    const targetFiles = [
        'visitors.json',
        'visitors_stats.json',
        'usage_stats.json',
        'tidebed_config.json',
        'notice.json',
        'notices.json',
        'promo.json',
        'promo_views.json',       // [추가 2026-11-28] 공지 조회수 — promo.json 과 따로 둔다(routes/content.js)
        'surveys.json',
        'subscriptions.json',     // [추가] 푸시 구독자(토큰) — 핵심 자산. 기존 미백업이라 손상 시 복구불가였음.
        'subscriber_stats.json',  // [추가] 구독자 수 추이(일별 집계) — 통계 보존.
        'subscriber_events.json'  // [추가] 구독/해지/만료 일별 카운트 — 통계 보존.
    ];

    for (const file of targetFiles) {
        count(await uploadFile(file, bucket, dataDir));
    }

    // 설문 응답 파일들 (survey_responses_*.json) 동적 백업
    try {
        const surveyResponseFiles = fs.readdirSync(dataDir)
            .filter(f => f.startsWith('survey_responses_') && f.endsWith('.json'));
        for (const file of surveyResponseFiles) {
            count(await uploadFile(file, bucket, dataDir));
        }
    } catch (e) {
        failed++;
        console.error('❌ [Backup] 설문 응답 파일 백업 실패:', e.message);
    }
    console.log(`✨ [Daily Backup] 모든 백업 작업 완료 — 올림 ${ok} · 실패 ${failed}`);

    // 오래된 사본 정리 — 오늘 백업이 온전할 때만. 온전하지 않은 날 지우면 「쓸 수 있는 사본」이 줄어든다.
    /** 관리자 푸시(던져도 백업은 끝난다). @param {string} t @param {string} b @param {string} kind @returns {Promise<void>} [연계] ← 바로 아래 */
    const tell = async (t, b, kind) => { try { await push(t, b, { kind }); } catch (e) { console.error('[Backup] 관리자 푸시 실패:', e && e.message); } };
    let prune;
    const problem = failed > 0 ? `올리기 실패 ${failed}건` : (ok === 0 ? '올린 파일이 없음' : coreDataProblem(dataDir));
    if (appName !== 'seagnal-server') {
        console.log(`ℹ️ [Backup] 오래된 백업 정리 건너뜀 — 운영 앱이 아님(${appName || 'FLY_APP_NAME 없음'})${problem ? ' · 오늘 백업도 온전하지 않다(' + problem + ')' : ''}`);
        prune = { kept: 0, prunedFolders: 0, deleted: 0, failed: 0, skipped: 'not_production' };
    } else if (problem) {
        console.warn(`⚠️ [Backup] 오래된 백업 정리 건너뜀 — 오늘 백업이 온전하지 않다(${problem} · 올림 ${ok} · 실패 ${failed})`);
        prune = { kept: 0, prunedFolders: 0, deleted: 0, failed: 0, skipped: 'backup_incomplete', problem };
        await tell('백업 확인 필요', `오늘 백업이 온전하지 않습니다(${problem}). 오래된 게시물 사본은 지우지 않았습니다 — 서버 자료와 관리자 → 저장소를 확인하세요.`, 'backup_incomplete');
    } else {
        try {
            prune = await pruneOldBackups(bucket);
            console.log(`🧹 [Backup] 오래된 게시물 사본 정리 — 남김 ${prune.kept}일치 · 지운 날짜 ${prune.prunedFolders} · 지운 파일 ${prune.deleted} · 못 지움 ${prune.failed}${prune.skipped ? ' · 건너뜀 ' + prune.skipped : ''}`);
        } catch (e) {
            prune = { kept: 0, prunedFolders: 0, deleted: 0, failed: 1, error: String((e && e.message) || e).slice(0, 200) };
            console.error('❌ [Backup] 오래된 백업 정리 실패:', prune.error);
        }
        if (prune.failed > 0) await tell('백업 정리 실패', `오래된 게시물 사본을 지우지 못했습니다(${prune.error || '원인 모름'}). 백업 저장소가 계속 쌓입니다 — 관리자 → 저장소에서 확인하세요.`, 'backup_prune');
    }
    return { ok, failed, prune };
}

module.exports = {
    performBackup,
    pruneOldBackups,
    backupFolderName,
    KEEP_DAYS
};
