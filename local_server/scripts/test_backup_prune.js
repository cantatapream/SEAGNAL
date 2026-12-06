/**
 * ============================================================================
 * 파일명: local_server/scripts/test_backup_prune.js
 * 역할  : 매일 백업 뒤 오래된 게시물 사본(promo.json)만 지워 최근 30일치를 남기는 것(cloud_backup.js pruneOldBackups)을 고정한다.
 *         사용자 「30일치로 하자」·「게시물에 대해서만 30일 백업해줘 나머지는 그대로 유지하고」(2026-12-06). ⚠지운 사본은 되돌릴 수 없으므로 「지우면 안 되는 경우」를 행마다 1:1 로 본다.
 *         실제 구글 저장소·실제 푸시 없이(가짜 버킷·가짜 푸시·임시 폴더).
 *   A. 무엇을 지우나 — 게시물 사본이 든 날짜를 최신순으로 세어 30번째 뒤의 promo.json 만 · 30개 이하면 0 · 백업이 멈췄던 기간이 있어도 남은 게시물 사본은 30개
 *      · 같은 날짜의 다른 파일(방문자·설문·구독자·조회수 …)은 날짜와 상관없이 전부 남는다
 *   B. 무엇을 안 지우나 — 오늘의 게시물 사본이 없으면 0 · backup_YYYYMMDD/promo.json 꼴이 아닌 것 · 오늘보다 뒤 날짜 · 못 지운 파일이 있어도 나머지는 계속
 *      · 이미 없는 파일(404)은 실패가 아님 · 잠깐의 오류는 한 번 더 지워 봄
 *   C. performBackup — 올리기가 하나라도 실패하면 정리 안 함 · 하나도 못 올리면 정리 안 함 · 게시물 파일이 없거나 비었거나 깨졌으면 정리 안 함
 *      (이 셋은 관리자 푸시 「백업 확인 필요」) · 운영 앱이 아니면 정리 안 함(푸시 없음) · 정리가 실패하면 푸시 「백업 정리 실패」 · 성공하면 푸시 없음
 *   D. 화면 — 관리자 → 저장소 카드의 「게시물 사본」 줄(30 이하 보통 · 넘으면 경고 · 옛 서버 값 없음이면 빈 줄) · 서버가 그 값을 버킷에서 센다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : local_server/cloud_backup.js · client/js/admin/admin_collect.js(vm 으로 읽음) · local_server/routes/admin.js(소스 확인)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_backup_prune.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const B = require('../cloud_backup');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
/** n 일 전(기준 2026-12-06)의 폴더 이름. 예: day(0) → 'backup_20261206', day(1) → 'backup_20261205' @param {number} n @returns {string} [연계] ← 아래 사례 */
const day = (n) => 'backup_' + new Date(Date.UTC(2026, 11, 6) - n * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
const TODAY = day(0);
/**
 * 가짜 버킷. names = 처음 들어 있는 파일 이름들. 지운 이름은 gone 에, 올린 이름은 버킷에 더해진다.
 * 예: fakeBucket(['backup_20261206/promo.json'], { failDelete: (n) => n.endsWith('x.json') })
 * @param {string[]} names @param {{failDelete?: function, failUpload?: function, failList?: boolean}} [opt]
 * @returns {{getFiles: function, upload: function, names: function, gone: string[]}} [연계] ← 아래 사례
 */
function fakeBucket(names, opt = {}) {
    let live = names.slice(); const gone = [], tries = {}, delOpts = [];
    return {
        gone, delOpts, names: () => live.slice(),
        getFiles: async () => { if (opt.failList) throw new Error('list denied'); return [live.map((name) => ({ name, delete: async (o) => { delOpts.push(o); tries[name] = (tries[name] || 0) + 1; if (opt.failDelete && opt.failDelete(name, tries[name])) throw new Error('delete denied'); live = live.filter((x) => x !== name); gone.push(name); } }))]; },
        upload: async (file, o) => { if (opt.failUpload && opt.failUpload(o.destination)) throw new Error('upload failed'); if (!live.includes(o.destination)) live.push(o.destination); },
    };
}
/** days 일치(0=오늘 … days-1) 폴더마다 파일 둘. 예: filesFor(3) → 6개 이름 @param {number} days @param {number} [from] @returns {string[]} [연계] ← 아래 사례 */
const filesFor = (days, from = 0) => { const out = []; for (let i = from; i < from + days; i++) out.push(day(i) + '/promo.json', day(i) + '/subscriptions.json'); return out; };
const quiet = (fn) => async () => { const o = { log: console.log, warn: console.warn, error: console.error }; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { Object.assign(console, o); } };

(async () => {
    /** 게시물 사본이 아닌 이름만. 예: others(['a/promo.json','a/subscriptions.json']) → ['a/subscriptions.json'] @param {string[]} names @returns {string[]} [연계] ← 아래 사례 */
    const others = (names) => names.filter((n) => !n.endsWith('/promo.json')).sort();
    /** 버킷에 게시물 사본이 남은 날짜들(최신 먼저). @param {{names: function}} b @returns {string[]} [연계] ← 아래 사례 */
    const promoDays = (b) => b.names().filter((n) => /^backup_\d{8}\/promo\.json$/.test(n)).map((n) => n.split('/')[0]).sort().reverse();
    await check('A1 35일치(오늘 포함) → 가장 오래된 5일치의 게시물 사본(promo.json)만 지운다 · 그 날짜의 다른 파일(구독자 등)과 최근 30일치는 그대로', async () => {
        const all = filesFor(35), b = fakeBucket(all), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual(r, { kept: 30, prunedFolders: 5, deleted: 5, failed: 0 });
        assert.deepStrictEqual(b.gone, [34, 33, 32, 31, 30].map((i) => day(i) + '/promo.json'), '오래된 것부터, 게시물 사본만');
        assert.deepStrictEqual(others(b.names()), others(all), '게시물 사본이 아닌 것은 35일치 전부 남는다'); assert.equal(others(all).length, 35);
        assert.deepStrictEqual(promoDays(b), Array.from({ length: 30 }, (_, i) => day(i)));
    });
    await check('A2 게시물 사본이 30일치 이하(30 · 1)면 아무것도 안 지운다 · 기본 남길 수는 30', async () => {
        assert.equal(B.KEEP_DAYS, 30);
        for (const n of [30, 1]) { const b = fakeBucket(filesFor(n)), r = await B.pruneOldBackups(b, { today: TODAY }); assert.deepStrictEqual([r.deleted, r.prunedFolders, r.kept, b.gone.length], [0, 0, n, 0]); }
    });
    await check('A3 「30일」은 달력이 아니라 게시물 사본 수 — 백업이 60일 멈췄다 오늘 다시 돌아도 남은 게시물 사본은 30개(옛 29 + 오늘)', async () => {
        const all = [TODAY + '/promo.json'].concat(filesFor(40, 61)), b = fakeBucket(all), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual([r.kept, r.prunedFolders, r.deleted], [30, 11, 11]);
        const left = promoDays(b); assert.equal(left.length, 30); assert.ok(left.includes(TODAY) && left.includes(day(61)) && left.includes(day(89)) && !left.includes(day(90)), '가장 최근 옛 사본 29개가 남는다');
        assert.deepStrictEqual(others(b.names()), others(all));
    });
    await check('A4 「30개」는 게시물 사본이 든 날짜만 센다 — 게시물 사본 없이 다른 파일만 있는 날짜가 끼어 있어도 게시물 사본 30개가 남는다', async () => {
        const noPromo = []; for (let i = 1; i <= 10; i++) noPromo.push(day(i) + '/visitors.json');           // 최근 10일은 게시물 사본이 없던 날
        const all = [TODAY + '/promo.json'].concat(noPromo, filesFor(35, 11)), b = fakeBucket(all), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual([r.kept, r.prunedFolders, r.deleted], [30, 6, 6]); assert.equal(promoDays(b).length, 30); assert.deepStrictEqual(others(b.names()), others(all));
    });
    await check('B1 오늘의 게시물 사본이 버킷에 없으면(오늘 백업이 안 올라감) 아무것도 안 지운다 — 오늘 폴더에 다른 파일만 있어도', async () => {
        for (const extra of [[], [TODAY + '/visitors.json', TODAY + '/promo_views.json']]) {
            const b = fakeBucket(filesFor(40, 1).concat(extra)), r = await B.pruneOldBackups(b, { today: TODAY });
            assert.deepStrictEqual([r.deleted, r.prunedFolders, r.skipped, b.gone.length], [0, 0, 'no_today_backup', 0]);
        }
    });
    await check('B2 backup_YYYYMMDD/promo.json 꼴이 아닌 것은 건드리지도 세지도 않는다 — 다른 폴더 · 더 깊은 경로 · 날짜가 8자리 숫자가 아닌 것 · 비슷한 이름(promo_views.json · promo.json.bak · xpromo.json)', async () => {
        const odd = ['manual/promo.json', 'backup_20200101', 'backup_2020/promo.json', 'backup_202001011/promo.json', 'backup_2020010a/promo.json', 'x/backup_20200101/promo.json', 'old_backup_20200101/promo.json', 'backup_20200101.json', 'BACKUP_20200101/promo.json',
            'backup_20200101/promo_views.json', 'backup_20200101/promo.json.bak', 'backup_20200101/xpromo.json', 'backup_20200101/sub/promo.json', 'backup_20200101/PROMO.JSON', 'backup_20200101/surveys.json', 'backup_20200101/survey_responses_1.json', 'backup_20200101/visitors.json'];
        const all = filesFor(35).concat(odd), b = fakeBucket(all), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual([r.kept, r.prunedFolders, r.deleted], [30, 5, 5]); for (const o of odd) assert.ok(b.names().includes(o), o + ' 남아 있어야');
    });
    await check('B3 오늘보다 뒤 날짜의 게시물 사본은 지우지 않고 30개에도 안 센다', async () => {
        const future = ['backup_20261207/promo.json', 'backup_99991231/promo.json'], b = fakeBucket(filesFor(31).concat(future)), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual([r.kept, r.prunedFolders, r.deleted], [30, 1, 1]); assert.deepStrictEqual(b.gone, [day(30) + '/promo.json']); for (const f of future) assert.ok(b.names().includes(f));
    });
    await check('B4 사본 하나를 계속 못 지워도 나머지는 지우고, 못 지운 수와 까닭을 돌려준다', async () => {
        const b = fakeBucket(filesFor(33), { failDelete: (n) => n === day(31) + '/promo.json' }), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual(r, { kept: 30, prunedFolders: 3, deleted: 2, failed: 1, error: 'delete denied' }); assert.ok(b.names().includes(day(31) + '/promo.json'));
    });
    await check('B5 잠깐의 오류(첫 시도만 실패)는 한 번 더 지워 봐서 실패로 남기지 않는다', async () => {
        const b = fakeBucket(filesFor(33), { failDelete: (n, t) => t === 1 }), r = await B.pruneOldBackups(b, { today: TODAY });
        assert.deepStrictEqual(r, { kept: 30, prunedFolders: 3, deleted: 3, failed: 0 }); assert.equal(promoDays(b).length, 30);
    });
    await check('B6 지울 때마다 「이미 없으면 넘어가기」(ignoreNotFound)를 준다 — 사람이 먼저 지웠거나 두 곳이 함께 돌아도 「정리 실패」 푸시가 안 가게', async () => {
        const b = fakeBucket(filesFor(32)); await B.pruneOldBackups(b, { today: TODAY });
        assert.equal(b.delOpts.length, 2); assert.ok(b.delOpts.every((o) => o && o.ignoreNotFound === true));
        const sdk = fs.readFileSync(path.join(__dirname, '../node_modules/@google-cloud/storage/build/cjs/src/nodejs-common/service-object.js'), 'utf8');
        assert.ok(/err\.code === 404 && ignoreNotFound/.test(sdk), '설치된 SDK 가 그 옵션을 실제로 받는다');
    });

    // ── performBackup — 임시 자료 폴더 + 가짜 버킷 + 가짜 푸시. 폴더 이름은 실제 오늘(KST)이라 「오늘」을 backupFolderName() 으로 맞춘다 ──
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-prune-'));
    for (const f of ['promo.json', 'subscriptions.json', 'survey_responses_1.json']) fs.writeFileSync(path.join(tmp, f), '[{"id":1}]');
    const PROD = 'seagnal-server';
    const now = B.backupFolderName(), olds = (n) => { const out = []; for (let i = 1; i <= n; i++) out.push('backup_' + String(20000100 + i) + '/promo.json', 'backup_' + String(20000100 + i) + '/visitors.json'); return out; };   // 옛 날짜 폴더 n개(backup_20000101 …) — 게시물 사본 + 다른 파일 하나씩
    await check('C0 backupFolderName — 한국 시각 날짜(15:05 UTC = 다음 날 00:05 KST)', () => { assert.equal(B.backupFolderName(new Date('2026-12-05T15:05:00Z')), 'backup_20261206'); assert.equal(B.backupFolderName(new Date('2026-12-05T14:59:00Z')), 'backup_20261205'); assert.ok(/^backup_\d{8}$/.test(now)); });
    await check('C1 운영 앱에서 올리기가 모두 되고 게시물 파일이 멀쩡하면 정리한다(옛 34 + 오늘 = 35 → 오래된 5일치의 게시물 사본만 지움 · 그 날짜의 다른 파일은 남음) · 푸시 없음', quiet(async () => {
        const b = fakeBucket(olds(34)), pushes = [], r = await B.performBackup({ bucket: b, dataDir: tmp, appName: PROD, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.ok, r.failed], [3, 0]); assert.deepStrictEqual(r.prune, { kept: 30, prunedFolders: 5, deleted: 5, failed: 0 }); assert.equal(pushes.length, 0);
        assert.ok(b.names().includes(now + '/promo.json') && b.names().includes(now + '/survey_responses_1.json') && !b.names().includes('backup_20000101/promo.json') && b.names().includes('backup_20000106/promo.json'));
        assert.ok(b.names().includes('backup_20000101/visitors.json') && b.names().includes('backup_20000105/visitors.json'), '옛 날짜의 다른 파일은 남는다'); assert.deepStrictEqual(b.gone, [1, 2, 3, 4, 5].map((i) => 'backup_2000010' + i + '/promo.json'));
    }));
    await check('C2 올리기가 하나라도 실패하면 오래된 사본을 지우지 않는다(오늘 사본이 온전하지 않다) · 푸시 「백업 확인 필요」 1통', quiet(async () => {
        const b = fakeBucket(olds(40), { failUpload: (d) => d.endsWith('/survey_responses_1.json') }), pushes = [], r = await B.performBackup({ bucket: b, dataDir: tmp, appName: PROD, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.ok, r.failed, r.prune.skipped, b.gone.length, pushes.length], [2, 1, 'backup_incomplete', 0, 1]);
        assert.ok(/백업 확인 필요/.test(pushes[0][0]) && /올리기 실패 1건/.test(pushes[0][1]) && /지우지 않았습니다/.test(pushes[0][1]) && pushes[0][2].kind === 'backup_incomplete');
    }));
    await check('C3 올릴 파일이 하나도 없으면(자료 폴더가 빔) 지우지 않는다 · 푸시 1통', quiet(async () => {
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-empty-')), b = fakeBucket(olds(40).concat([now + '/promo.json'])), pushes = [], r = await B.performBackup({ bucket: b, dataDir: empty, appName: PROD, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.ok, r.failed, r.prune.skipped, b.gone.length, pushes.length], [0, 0, 'backup_incomplete', 0, 1]); fs.rmSync(empty, { recursive: true, force: true });
    }));
    await check('C3b 올리기는 「성공」했어도 게시물 파일이 빈 껍데기면 지우지 않는다 — 0바이트 · [] · {} · 깨진 JSON · 파일 없음 · 다른 파일 하나만 있는 폴더 / 구독자 파일이 비어도 게시물 파일이 멀쩡하면 정리한다(지우는 것이 게시물 사본뿐)', quiet(async () => {
        const cases = [['promo.json', '', /promo\.json 을 읽을 수 없음/], ['promo.json', '[]', /promo\.json 이 비어 있음/], ['promo.json', '[{"a":', /promo\.json 을 읽을 수 없음/], ['promo.json', '{}', /promo\.json 이 비어 있음/], ['promo.json', null, /promo\.json 없음/]];
        for (const [name, body, why] of cases) {
            const d = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-core-')); for (const f of ['promo.json', 'subscriptions.json', 'visitors.json']) fs.writeFileSync(path.join(d, f), '[{"id":1}]');
            if (body === null) fs.unlinkSync(path.join(d, name)); else fs.writeFileSync(path.join(d, name), body);
            const b = fakeBucket(olds(40)), pushes = [], r = await B.performBackup({ bucket: b, dataDir: d, appName: PROD, push: async (...a) => { pushes.push(a); } });
            assert.deepStrictEqual([r.failed, r.prune.skipped, b.gone.length, pushes.length], [0, 'backup_incomplete', 0, 1], name + ' ' + body); assert.ok(r.ok >= 2 && why.test(pushes[0][1]) && /게시물 사본은 지우지 않았습니다/.test(pushes[0][1]), pushes[0][1]);
            fs.rmSync(d, { recursive: true, force: true });
        }
        const sub = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-sub-')); fs.writeFileSync(path.join(sub, 'promo.json'), '[{"id":1}]'); fs.writeFileSync(path.join(sub, 'subscriptions.json'), '[]');
        const bs = fakeBucket(olds(40)), ps = [], rs = await B.performBackup({ bucket: bs, dataDir: sub, appName: PROD, push: async (...a) => { ps.push(a); } });
        assert.deepStrictEqual([rs.ok, rs.prune.prunedFolders, bs.gone.length, ps.length], [2, 11, 11, 0]); fs.rmSync(sub, { recursive: true, force: true });
        const one = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-one-')); fs.writeFileSync(path.join(one, 'visitors.json'), '');   // 독립 검토가 재현한 꼴: 0바이트 파일 하나만
        const b = fakeBucket(olds(40)), r = await B.performBackup({ bucket: b, dataDir: one, appName: PROD, push: async () => {} }); assert.deepStrictEqual([r.ok, r.prune.skipped, b.gone.length], [1, 'backup_incomplete', 0]); fs.rmSync(one, { recursive: true, force: true });
    }));
    await check('C3c 운영 앱(seagnal-server)이 아니면 올리기만 하고 지우지 않는다 · 푸시 없음 — 스테이징 · 이름 없음(로컬에 인증키가 있는 경우)', quiet(async () => {
        for (const appName of ['seagnal-staging', undefined, '']) {
            const b = fakeBucket(olds(40)), pushes = [], r = await B.performBackup({ bucket: b, dataDir: tmp, appName, push: async (...a) => { pushes.push(a); } });
            assert.deepStrictEqual([r.ok, r.failed, r.prune.skipped, b.gone.length, pushes.length], [3, 0, 'not_production', 0, 0], String(appName));
        }
        // 운영이 아닌 곳은 오늘 백업이 온전하지 않아도 푸시 없이 조용히 건너뛴다(독립 검토: 「운영 확인」보다 「온전한가」를 먼저 봐서 스테이징에서도 푸시가 가던 것)
        const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-stg-')); fs.writeFileSync(path.join(bad, 'promo.json'), '[]');
        for (const [dataDir, opt] of [[bad, {}], [tmp, { failUpload: (d) => d.endsWith('/promo.json') }]]) {
            const b = fakeBucket(olds(40), opt), pushes = [], r = await B.performBackup({ bucket: b, dataDir, appName: 'seagnal-staging', push: async (...a) => { pushes.push(a); } });
            assert.deepStrictEqual([r.prune.skipped, b.gone.length, pushes.length], ['not_production', 0, 0]);
        }
        fs.rmSync(bad, { recursive: true, force: true });
    }));
    await check('C4 지우기가 실패하면(권한 없음 등) 관리자 푸시 1통 — 조용히 쌓이지 않게 · 목록 조회가 실패해도 1통 · 푸시가 던져도 백업은 끝난다', quiet(async () => {
        let pushes = [], b = fakeBucket(olds(34), { failDelete: () => true }), r = await B.performBackup({ bucket: b, dataDir: tmp, appName: PROD, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.prune.deleted, r.prune.failed, pushes.length], [0, 5, 1]); assert.ok(/백업 정리 실패/.test(pushes[0][0]) && /delete denied/.test(pushes[0][1]) && pushes[0][2].kind === 'backup_prune');
        pushes = []; b = fakeBucket(olds(34), { failList: true }); r = await B.performBackup({ bucket: b, dataDir: tmp, appName: PROD, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.ok, r.prune.failed, pushes.length], [3, 1, 1]); assert.ok(/list denied/.test(pushes[0][1]));
        r = await B.performBackup({ bucket: fakeBucket(olds(34), { failDelete: () => true }), dataDir: tmp, appName: PROD, push: async () => { throw new Error('fcm down'); } }); assert.equal(r.ok, 3);
    }));
    await check('C5 인증키가 없으면(버킷 없음) 아무 일도 안 한다', async () => { assert.equal(await B.performBackup({ bucket: null, dataDir: tmp }), undefined); });
    fs.rmSync(tmp, { recursive: true, force: true });

    // ── 화면(admin_collect.js 를 vm 으로 — 가짜 document. test_disk_usage 와 같은 방식) ──
    const src = fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_collect.js'), 'utf8');
    const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
    const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, body: el(), head: el() }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { userAgent: 'node' }, location: { href: '', search: '', hash: '' }, CONFIG: { API_BASE: '' }, fetch: async () => ({ ok: false, json: async () => ({}) }), alert() {}, confirm: () => false };
    ctx.window = ctx; ctx.addEventListener = () => {}; vm.createContext(ctx); vm.runInContext(src, ctx);
    await check('D1 저장소 카드 「게시물 사본」 줄 — 30일치 이하면 보통 글 · 넘으면 주황 경고(정리가 아직 안 됨) · 옛 서버(값 없음)면 줄 없음', () => {
        const base = { available: true, storage: { used: 100, limit: 1000 }, fileCount: 390, latestBackup: '2026-12-06' };
        let h = ctx._renderGcsCard({ ...base, backupDays: 30, oldestBackup: '2026-11-07', keepDays: 30 });
        assert.ok(/data-gcs-keep="ok"/.test(h) && /게시물 사본 30일치 · 가장 오래된 날짜 2026-11-07 · 30일치만 남기고 자동 정리\(나머지 자료는 전부 보관\)/.test(h), h.slice(-600));
        h = ctx._renderGcsCard({ ...base, backupDays: 248, oldestBackup: '2026-04-02', keepDays: 30 });
        assert.ok(/data-gcs-keep="over"/.test(h) && /⚠ 게시물 사본 248일치/.test(h) && /2026-04-02/.test(h) && /#fbbf24/.test(h));
        h = ctx._renderGcsCard(base); assert.ok(!/data-gcs-keep/.test(h) && /최근 백업/.test(h));
        assert.ok(!/data-gcs-keep/.test(ctx._renderGcsCard({ available: true, error: 'x' })));
    });
    await check('D2 서버(routes/admin.js storage-usage)가 게시물 사본이 남은 날짜 수를 버킷에서 직접 센다(정리와 같은 꼴 backup_YYYYMMDD/promo.json) — backupDays · oldestBackup · keepDays(cloud_backup.js 의 30)', () => {
        const a = fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8');
        assert.ok(/const dated = \/\^backup_\(\\d\{8\}\)\\\/promo\\\.json\$\/\.exec\(file\.name\);\s*if \(dated && dated\[1\] <= todayFolderDate\) backupDates\.add\(dated\[1\]\);/.test(a), '날짜 폴더 세기(정리와 같은 기준 — 오늘보다 뒤는 안 셈)');
        assert.ok(/const todayFolderDate = require\('\.\.\/cloud_backup'\)\.backupFolderName\(\)\.slice\('backup_'\.length\);/.test(a));
        assert.ok(/backupDays: backupDates\.size,/.test(a) && /oldestBackup: oldestDate \?/.test(a) && /keepDays: require\('\.\.\/cloud_backup'\)\.KEEP_DAYS/.test(a));
        assert.ok(/cloudBackup\.performBackup\(\)/.test(fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8')), 'server.js 가 매일 부른다');
    });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
