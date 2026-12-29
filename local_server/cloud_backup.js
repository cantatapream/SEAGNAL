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
//   - (2026-12-06) 게시물 파일(promo.json)만 **글과 사진을 나눠** 올린다 — backupPromoSplit. 아무것도 지우지 않는다.
//     사용자 원문: 「혹시 지우지 않고 고밀도로 압축해서 보관하는 방법은 있니?」 → 「2로」(= 사진은 한 번만 · 글은 매일).
//     까닭(실측 2026-12-06, 운영 자료 9,493,743바이트): 98.0% 가 글 속 사진 99장(data:image…base64)이고 사진은 한 번 올리면 안 바뀌는데,
//       종전에는 같은 사진을 날마다 통째로 다시 올렸다. 통째 압축은 약 34% 만 줄지만(사진은 이미 압축된 것),
//       사진을 빼면 글 부분은 187,114바이트 → gzip 53,908바이트다.
//     올리는 꼴: promo_images/<사진 글자열의 sha256>.txt.gz (처음 한 번만) + backup_YYYYMMDD/promo_slim.json.gz (매일 — 사진 자리에 표식).
//     되살리기: restorePromo(버킷, 'backup_YYYYMMDD') — 손으로는 scripts/restore_promo_backup.js.
//     안전: 올리기 전에 다시 합쳐 원본 파일과 **바이트까지 같은지** 본다. 다르거나 올리다 실패하면 종전처럼 통째로(promo.json) 올리고 관리자에게 푸시.
//     방문자·설문·구독자·공지·조회수 등 나머지 파일은 종전 그대로(통째로, 날마다).
//     화면: 관리자 → 저장소 → Google Cloud Storage 카드의 「게시물 사본」 줄(routes/admin.js 가 버킷을 직접 세어 보여 준다).
//     시험: scripts/test_backup_promo_split.js
// ============================================================================

const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');

// 백업 봇 인증키 경로
const KEY_FILE_PATH = path.join(__dirname, '..', 'secrets', 'serviceAccountKey_Backup.json');
const BUCKET_NAME = 'seagnal-server-backup'; // 사용자 버킷 이름
const DATA_DIR = path.join(__dirname, 'data');
// 게시물 속 사진을 한 번만 올려 두는 자리 — promo_images/<sha256>.txt.gz
const PROMO_IMAGE_DIR = 'promo_images';
// 글 속에 통째로 들어 있는 사진(data URI). JSON 문자열 안에서 base64 글자가 끊기지 않는 데까지.
const PROMO_IMAGE_RE = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+\/=]+/g;
// 사진을 뺀 자리에 남기는 표식. 예: promoimg:sha256-9f86d0…(64자)
const PROMO_TOKEN_RE = /promoimg:sha256-([0-9a-f]{64})/g;

/**
 * 오늘(KST)의 백업 폴더 이름. 예: backupFolderName(new Date('2026-12-05T15:05:00Z')) → 'backup_20261206'
 * @param {Date} [now]
 * @returns {string}
 * [연계] ← uploadFile · backupPromoSplit(올릴 자리) / routes/admin.js storage-usage(오늘보다 뒤 날짜를 안 세려고)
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
 * @returns {Promise<'ok'|'skip'|'fail'>} 올림 / 대상 없음 / 실패 — performBackup 이 세어 실패가 있으면 관리자에게 알린다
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
 * 게시물 파일 글자열에서 사진을 빼고 표식을 남긴다. 예: splitPromo('[{"c":"<img src=\\"data:image/png;base64,AAAA\\">"}]')
 *   → { slim: '[{"c":"<img src=\\"promoimg:sha256-…\\">"}]', images: Map{ '…' → 'data:image/png;base64,AAAA' } }
 * 같은 사진이 여러 번 나와도 images 에는 한 번만 들어간다(이름이 내용의 sha256 이라서).
 * @param {string} text promo.json 의 글자열
 * @returns {{slim: string, images: Map<string, string>}}
 * [연계] → joinPromo(거꾸로) ← backupPromoSplit
 */
function splitPromo(text) {
    const images = new Map();
    const slim = text.replace(PROMO_IMAGE_RE, (uri) => {
        const hash = crypto.createHash('sha256').update(uri).digest('hex');
        images.set(hash, uri);
        return 'promoimg:sha256-' + hash;
    });
    return { slim, images };
}

/**
 * splitPromo 의 거꾸로 — 표식 자리에 사진을 도로 넣는다. 표식의 사진이 없으면 던진다(빠진 채로 되살리지 않는다).
 * 예: joinPromo(slim, images) === 원래 글자열
 * @param {string} slim @param {Map<string, string>} images
 * @returns {string}
 * [연계] ← backupPromoSplit(올리기 전 확인) · restorePromo(되살리기)
 */
function joinPromo(slim, images) {
    return slim.replace(PROMO_TOKEN_RE, (token, hash) => {
        if (!images.has(hash)) throw new Error('사진이 없다: ' + hash);
        return images.get(hash);
    });
}

/**
 * 게시물 파일(promo.json)을 글과 사진으로 나눠 올린다 — 사진은 버킷에 아직 없는 것만, 글은 오늘 폴더에.
 * 예: 사진 99장 중 버킷에 97장이 있으면 2장 + backup_20261207/promo_slim.json.gz 만 올린다 → { status: 'ok', images: 99, added: 2 }
 * 순서: ①나눈 것을 다시 합쳐 원본 파일과 바이트까지 같은지 확인(다르면 올리지 않고 fail) ②사진 ③글.
 *   글이 올라가 있으면 그 글이 가리키는 사진은 모두 올라가 있다(사진이 먼저다 — 단, 버킷의 사진을 누가 지우거나 바꾸지 않는 한.
 *   이미 있는 사진은 이름만 보고 믿는다. 내용이 어긋난 것은 되살릴 때 restorePromo 가 sha256 으로 잡아 던진다).
 * 버킷 요청(목록·사진·글)은 실패하면 한 번 더 해 본다 — 구글 SDK 는 올리기(save·upload)를 한 번 하고 나면 그 Storage 의
 *   자동 재시도(autoRetry)를 꺼 둔 채 되돌리지 않는다(@google-cloud/storage 7.19 file.js save · 독립 검토가 재현, 내가 다시 돌려 확인).
 *   서버는 Storage 를 하나만 만들어 계속 쓰므로, 한 번 더 안 해 보면 잠깐의 통신 오류 한 번에 그날은 통째 사본 + 푸시가 된다.
 *   같은 이름에 같은 내용을 다시 올리는 것이라 두 번 해도 해롭지 않다.
 * @param {object} bucket GCS 버킷(getFiles({prefix}) · file(이름).save(버퍼, 옵션))
 * @param {string} dataDir
 * @returns {Promise<{status:'ok'|'skip'|'fail', images?:number, added?:number, error?:string}>} skip = 게시물 파일이 없음
 * [연계] ← performBackup(fail 이면 종전처럼 통째로 올린다) / 되살리기 restorePromo / 시험 scripts/test_backup_promo_split.js
 */
async function backupPromoSplit(bucket, dataDir) {
    const filePath = path.join(dataDir, 'promo.json');
    if (!fs.existsSync(filePath)) return { status: 'skip' };
    try {
        const raw = fs.readFileSync(filePath);
        const { slim, images } = splitPromo(raw.toString('utf8'));
        if (!Buffer.from(joinPromo(slim, images), 'utf8').equals(raw)) throw new Error('나눈 것을 다시 합치니 원본과 다르다');

        /** 한 번 실패하면 한 번 더. @param {function} fn @returns {Promise<*>} [연계] ← 바로 아래 버킷 요청 셋 */
        const twice = async (fn) => { try { return await fn(); } catch (e) { return await fn(); } };
        const [files] = await twice(() => bucket.getFiles({ prefix: PROMO_IMAGE_DIR + '/' }));
        const have = new Set(files.map((f) => f.name));
        const save = { resumable: false, contentType: 'application/gzip', metadata: { cacheControl: 'private, max-age=0' } };
        let added = 0;
        for (const [hash, uri] of images) {
            const name = `${PROMO_IMAGE_DIR}/${hash}.txt.gz`;
            if (have.has(name)) continue;
            await twice(() => bucket.file(name).save(zlib.gzipSync(uri), save));
            added++;
        }
        const destination = `${backupFolderName()}/promo_slim.json.gz`;
        await twice(() => bucket.file(destination).save(zlib.gzipSync(slim), save));
        console.log(`✅ [Backup] promo.json -> ${destination} (글) + 사진 ${images.size}장 중 새로 올린 것 ${added}장`);
        return { status: 'ok', images: images.size, added };
    } catch (e) {
        console.error('❌ [Backup] 게시물을 글·사진으로 나눠 올리기 실패:', e && e.message);
        return { status: 'fail', error: String((e && e.message) || e).slice(0, 200) };
    }
}

/**
 * 어느 날짜의 게시물 사본을 원래 promo.json 내용으로 되살린다(버킷에서 읽기만 한다 — 서버 자료는 안 건드린다).
 * 예: restorePromo(bucket, 'backup_20261207') → 그날 promo.json 과 바이트까지 같은 Buffer
 * 그 날짜에 나눠 올린 글(promo_slim.json.gz)이 있으면 사진을 받아 합치고, 없고 통째 사본(promo.json — 옛 방식·나눠 올리기 실패한 날)이 있으면 그것을 준다.
 * 받은 사진은 이름(sha256)과 내용이 맞는지 확인한다 — 어긋나면 던진다.
 * @param {object} bucket GCS 버킷(file(이름).exists() · file(이름).download())
 * @param {string} folder 예: 'backup_20261207'
 * @returns {Promise<Buffer>}
 * [연계] ← scripts/restore_promo_backup.js(손으로 되살리기) / 시험 scripts/test_backup_promo_split.js
 */
async function restorePromo(bucket, folder) {
    const slimFile = bucket.file(`${folder}/promo_slim.json.gz`);
    if (!(await slimFile.exists())[0]) {
        const whole = bucket.file(`${folder}/promo.json`);
        if (!(await whole.exists())[0]) throw new Error(`${folder} 에 게시물 사본이 없다`);
        return (await whole.download())[0];
    }
    const slim = zlib.gunzipSync((await slimFile.download())[0]).toString('utf8');
    const images = new Map();
    for (const hash of new Set(Array.from(slim.matchAll(PROMO_TOKEN_RE), (m) => m[1]))) {
        const uri = zlib.gunzipSync((await bucket.file(`${PROMO_IMAGE_DIR}/${hash}.txt.gz`).download())[0]).toString('utf8');
        if (crypto.createHash('sha256').update(uri).digest('hex') !== hash) throw new Error('사진 내용이 이름과 다르다: ' + hash);
        images.set(hash, uri);
    }
    return Buffer.from(joinPromo(slim, images), 'utf8');
}

/**
 * 버킷 파일 이름들에서 게시물 사본의 현재 모습을 센다(관리자 → 저장소 카드용).
 * 예: promoBackupStatus(['backup_20261207/promo_slim.json.gz', 'backup_20261206/promo.json', 'promo_images/<64자>.txt.gz'], 'backup_20261207')
 *   → { promoSlimLatest: '2026-12-07', promoWholeLatest: '2026-12-06', promoImages: 1, promoSlimAgeDays: 0 }
 * 통째 사본이 더 최근이면 나눠 올리기가 안 되고 있는 것이다(화면이 주황 경고로 바꾼다). 오늘보다 뒤 날짜 폴더는 안 센다.
 * promoSlimAgeDays = 마지막으로 나눠 올린 날에서 오늘까지 며칠(없으면 null). 2 이상이면 백업이 하루 넘게 안 돈 것이다
 *   (00:05 전에는 어제 것이 마지막이라 1 까지는 정상) — 백업이 아예 멈춘 것이 화면에서 「정상」으로 보이지 않게.
 * @param {string[]} names 버킷의 파일 이름들
 * @param {string} [today] 예: 'backup_20261207'
 * @returns {{promoSlimLatest: string, promoWholeLatest: string, promoImages: number, promoSlimAgeDays: number|null}} 날짜는 'YYYY-MM-DD', 없으면 ''
 * [연계] ← routes/admin.js storage-usage → client/js/admin/admin_collect.js _renderGcsPromoLine
 */
function promoBackupStatus(names, today = backupFolderName()) {
    const todayDate = today.slice('backup_'.length);
    let slim = '', whole = '', promoImages = 0;
    for (const name of names) {
        const m = /^backup_(\d{8})\/(promo_slim\.json\.gz|promo\.json)$/.exec(name);
        if (m && m[1] <= todayDate) {
            if (m[2] === 'promo.json') { if (m[1] > whole) whole = m[1]; } else if (m[1] > slim) slim = m[1];
        }
        if (/^promo_images\/[0-9a-f]{64}\.txt\.gz$/.test(name)) promoImages++;
    }
    const ymd = (d) => (d ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '');
    const utc = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
    return { promoSlimLatest: ymd(slim), promoWholeLatest: ymd(whole), promoImages, promoSlimAgeDays: slim ? Math.round((utc(todayDate) - utc(slim)) / 86400000) : null };
}

/**
 * 전체 데이터 백업 실행 (주요 파일)
 * server.js 의 cron 에서 매일 KST 00:05 에 호출됨. **아무것도 지우지 않는다.**
 * 게시물 파일(promo.json)만 글·사진으로 나눠 올리고(backupPromoSplit), 그것이 실패하면 종전처럼 통째로 올린다.
 * 오늘 백업이 온전하지 않으면(올리기 실패 · 올린 파일 없음 · 게시물을 나눠 올리지 못함) 관리자에게 푸시 「백업 확인 필요」
 *   — 백업이 온전하지 않은 날이 조용히 이어지지 않게(고쳐질 때까지 참인 상태라 날마다 알린다).
 *   푸시는 관리자 기기가 등록돼 있을 때만 닿는다(sendAdminPush 는 보낼 곳이 없어도 던지지 않는다) — 화면(저장소 카드 줄)이 두 번째 길이다.
 * @param {{bucket?: object, dataDir?: string, push?: function}} [deps] 시험용 주입. 기본: 실제 버킷 · data/ · services/admin_push.js sendAdminPush
 * @returns {Promise<{ok:number, failed:number, promo:object, problem:string}|undefined>} 인증키가 없으면 undefined
 */
async function performBackup({ bucket = getBucket(), dataDir = DATA_DIR, push = (t, b, d) => require('./services/admin_push').sendAdminPush(t, b, d) } = {}) {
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
        'promo.json',             // [2026-12-06] 글·사진으로 나눠 올린다(아래) — 나누기에 실패한 날만 통째로
        'promo_views.json',       // [추가 2026-11-28] 공지 조회수 — promo.json 과 따로 둔다(routes/content.js)
        'surveys.json',
        'subscriptions.json',     // [추가] 푸시 구독자(토큰) — 핵심 자산. 기존 미백업이라 손상 시 복구불가였음.
        'subscriber_stats.json',  // [추가] 구독자 수 추이(일별 집계) — 통계 보존.
        'subscriber_events.json', // [추가] 구독/해지/만료 일별 카운트 — 통계 보존.
        'custom_push_history.json', // [추가 2026-12-14] 푸시 발송 기록 — 「특보 뒤 접속」 통계의 기준 시각. 백업이 없어 볼륨이 상하면 되살릴 수 없었다.
        'push_counter.json',      // [추가 2026-12-14] 누적 발송 횟수·건수(services/push_counter.js)
        'device_seen.json',       // [추가 2026-12-14] 기기별 마지막 접속일·폰 종류·앱 버전(services/device_activity.js)
        'usage_hours.json',       // [추가 2026-12-14] 시간대별 사용 기록(services/device_activity.js)
        'push_send_log.json',     // [추가 2026-12-14] 푸시 발송 장부 — 발송마다 한 줄, 지우지 않는다(services/push_open_log.js)
        'onboard_stages.json',    // [추가 2026-12-14] 튜토리얼에서 폰마다 어디까지 갔나(services/app_events.js)
        'device_zones.json',      // [추가 2026-12-14] 폰마다 고른 관심해역 — 알림 등록을 안 한 폰도(services/app_events.js)
        'dwell_time.json',        // [추가 2026-12-14] 머문 시간 — 날짜×폰 종류 합계(services/app_events.js)
        'widget_installs.json'    // [추가 2026-12-29] 폰마다 놓인 홈 화면 위젯(services/widget_installs.js)
    ];

    let promo = { status: 'skip' };
    for (const file of targetFiles) {
        if (file === 'promo.json') {
            promo = await backupPromoSplit(bucket, dataDir);
            if (promo.status === 'ok') { ok++; continue; }
            if (promo.status === 'skip') continue;
            // fail → 아래에서 종전처럼 통째로 올린다(오늘 사본이 아예 없는 것보다 낫다)
        }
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
    // 푸시 누름 기록 (push_opens_<YYYY-MM>.json — 달마다 한 파일, services/push_open_log.js) 동적 백업 [추가 2026-12-14]
    try {
        const pushOpenFiles = fs.readdirSync(dataDir)
            .filter(f => /^push_opens_\d{4}-\d{2}\.json$/.test(f));
        for (const file of pushOpenFiles) {
            count(await uploadFile(file, bucket, dataDir));
        }
    } catch (e) {
        failed++;
        console.error('❌ [Backup] 푸시 누름 기록 백업 실패:', e.message);
    }
    console.log(`✨ [Daily Backup] 모든 백업 작업 완료 — 올림 ${ok} · 실패 ${failed}`);

    const problem = failed > 0 ? `올리기 실패 ${failed}건`
        : (ok === 0 ? '올린 파일이 없음'
            : (promo.status === 'fail' ? `게시물을 글·사진으로 나눠 올리지 못해 통째로 올렸음(${promo.error})` : ''));
    if (problem) {
        console.warn(`⚠️ [Backup] 오늘 백업이 온전하지 않다(${problem} · 올림 ${ok} · 실패 ${failed})`);
        try { await push('백업 확인 필요', `오늘 백업이 온전하지 않습니다(${problem}). 서버 자료와 관리자 → 저장소를 확인하세요.`, { kind: 'backup_incomplete' }); }
        catch (e) { console.error('[Backup] 관리자 푸시 실패:', e && e.message); }
    }
    return { ok, failed, promo, problem };
}

module.exports = {
    performBackup,
    backupPromoSplit,
    restorePromo,
    promoBackupStatus,
    splitPromo,
    joinPromo,
    backupFolderName,
    getBucket
};
