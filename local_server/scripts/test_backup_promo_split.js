/**
 * ============================================================================
 * 파일명: local_server/scripts/test_backup_promo_split.js
 * 역할  : 매일 백업에서 게시물 파일(promo.json)만 「글은 날마다 · 사진은 한 번만」 나눠 올리고, 아무것도 지우지 않는 것(cloud_backup.js backupPromoSplit)을 고정한다.
 *         사용자 「혹시 지우지 않고 고밀도로 압축해서 보관하는 방법은 있니?」 → 「2로」(2026-12-06). 백업은 되살릴 수 있어야 백업이므로
 *         「되살리면 원본과 바이트까지 같다」를 가운데에 둔다. 실제 구글 저장소·실제 푸시 없이(가짜 버킷·가짜 푸시·임시 폴더).
 *   A. 나누기·합치기 — 다시 합치면 원래 글자열 · 같은 사진은 한 번만 · 사진이 없으면 그대로 · 표식의 사진이 없으면 던짐 · 마구잡이 글자열 300개
 *   B. 올리기 — 사진 먼저, 글 나중 · 버킷에 있는 사진은 다시 안 올림 · 새 사진만 더 올림 · 통째 사본은 안 올림 · 아무것도 안 지움 · 잠깐의 오류는 한 번 더
 *   C. 되살리기 — 원본 파일과 바이트까지 같다 · 글을 지운 뒤에도 옛 날짜는 옛 내용으로 · 옛 방식(통째) 날짜도 · 사진이 없거나 내용이 다르면 던짐
 *   D. 어긋날 때 — 다시 합친 것이 원본과 다르면(깨진 글자 · 글 속에 표식 꼴) · 사진/글/목록 올리기가 실패하면 → 글은 안 올리고 종전처럼 통째로 + 관리자 푸시
 *   E. performBackup — 다른 파일은 종전 그대로 · 온전하지 않은 날 푸시 「백업 확인 필요」 · 온전한 날 푸시 없음 · 푸시가 던져도 백업은 끝남
 *   F. 화면 — 관리자 → 저장소 카드의 「게시물 사본」 줄(정상 · 아직 없음 · 통째가 더 최근 · 최근 백업에 없음 · 이틀 넘게 멈춤 · 옛 서버) · 서버가 그 값을 버킷에서 센다
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : local_server/cloud_backup.js · local_server/scripts/restore_promo_backup.js · client/js/admin/admin_collect.js(vm 으로 읽음)
 *                    · local_server/routes/admin.js · local_server/server.js(소스 확인)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_backup_promo_split.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), zlib = require('zlib'), crypto = require('crypto');
const B = require('../cloud_backup');
const { restoreTo } = require('./restore_promo_backup');
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
/** 시험 동안 서버 로그를 끈다. @param {function} fn @returns {function} [연계] ← 아래 사례 */
const quiet = (fn) => async () => { const o = { log: console.log, warn: console.warn, error: console.error }; console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { Object.assign(console, o); } };
/** 글자열의 sha256. @param {string} s @returns {string} [연계] ← 아래 사례 */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** 사진 하나(data URI). 예: img('a', 40) → 'data:image/jpeg;base64,…' (seed 마다 내용이 다르다) @param {string} seed @param {number} [bytes] @returns {string} [연계] ← 아래 사례 */
const img = (seed, bytes = 600) => 'data:image/jpeg;base64,' + crypto.createHash('sha512').update(seed).digest().toString('base64').repeat(Math.ceil(bytes / 88)).slice(0, bytes).replace(/=+$/, '') + '==';
/** 게시물 파일 글자열. 예: promoText([{ id: 1, content: '<img src="' + img('a') + '">' }]) @param {object[]} posts @returns {string} [연계] ← 아래 사례 */
const promoText = (posts) => JSON.stringify(posts, null, 2);
const A1 = img('a'), A2 = img('b'), A3 = img('c');
const POSTS = [{ id: 1, title: '첫 글', content: `![](${A1})\n본문 가나다 <img src="${A2}"> 끝` }, { id: 2, title: '둘째', content: `같은 사진 다시 ![](${A1})`, thumb: A2 }, { id: 3, title: '사진 없음', content: '글만' }];

/**
 * 가짜 버킷 — 이름 → 내용(Buffer). 한 일을 ops 에 순서대로 적는다(['save', 이름] · ['upload', 이름] · ['delete', 이름]).
 * 예: fakeBucket({ 'backup_20261206/promo.json': Buffer.from('[]') }, { failSave: (n) => n.startsWith('promo_images/') })
 * @param {Object<string, Buffer>} [init] @param {{failSave?: function(string, number), failUpload?: function, failList?: boolean|function(number)}} [opt] 둘째 인자 = 그 이름의 몇 번째 시도인지
 * @returns {{getFiles: function, upload: function, file: function, names: function, get: function, ops: Array}} [연계] ← 아래 사례
 */
function fakeBucket(init = {}, opt = {}) {
    const live = new Map(Object.entries(init)), ops = [], queries = [], tries = {};
    return {
        ops, queries, names: () => [...live.keys()].sort(), get: (n) => live.get(n), set: (n, b) => live.set(n, b),
        getFiles: async (q) => { queries.push(q); tries.list = (tries.list || 0) + 1; if (opt.failList === true || (opt.failList && opt.failList(tries.list))) throw new Error('list denied'); return [[...live.keys()].filter((n) => !q || !q.prefix || n.startsWith(q.prefix)).map((name) => ({ name }))]; },
        upload: async (file, o) => { if (opt.failUpload && opt.failUpload(o.destination)) throw new Error('upload failed'); ops.push(['upload', o.destination]); live.set(o.destination, fs.readFileSync(file)); },
        file: (name) => ({
            save: async (buf) => { tries[name] = (tries[name] || 0) + 1; if (opt.failSave && opt.failSave(name, tries[name])) throw new Error('save failed'); ops.push(['save', name]); live.set(name, Buffer.from(buf)); },
            exists: async () => [live.has(name)],
            download: async () => { if (!live.has(name)) { const e = new Error('No such object: ' + name); e.code = 404; throw e; } return [live.get(name)]; },
            delete: async () => { ops.push(['delete', name]); live.delete(name); },
        }),
    };
}
/** 임시 자료 폴더. 예: dataDir({ 'promo.json': '[]' }) @param {Object<string, string|Buffer>} files @returns {string} [연계] ← 아래 사례 */
const dataDir = (files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-promo-')); for (const [n, body] of Object.entries(files)) fs.writeFileSync(path.join(d, n), body); return d; };
const rm = (d) => fs.rmSync(d, { recursive: true, force: true });
const NOW = B.backupFolderName(), SLIM = NOW + '/promo_slim.json.gz', WHOLE = NOW + '/promo.json';
const imgName = (uri) => 'promo_images/' + sha(uri) + '.txt.gz';

(async () => {
    // ── A. 나누기·합치기 ──
    await check('A1 나누면 글에는 사진이 없고 표식만 · 같은 사진은 한 번만 · 다시 합치면 원래 글자열과 같다', () => {
        const text = promoText(POSTS), { slim, images } = B.splitPromo(text);
        assert.ok(!/base64,/.test(slim) && /promoimg:sha256-[0-9a-f]{64}/.test(slim)); assert.equal(images.size, 2);
        assert.deepStrictEqual([...images.keys()].sort(), [sha(A1), sha(A2)].sort()); assert.equal(images.get(sha(A1)), A1);
        assert.equal(B.joinPromo(slim, images), text); assert.ok(slim.length < text.length / 2); JSON.parse(slim);
    });
    await check('A2 사진이 없는 글은 그대로다 · 빈 글자열도', () => {
        for (const t of ['[]', '', promoText([POSTS[2]])]) { const { slim, images } = B.splitPromo(t); assert.equal(slim, t); assert.equal(images.size, 0); assert.equal(B.joinPromo(slim, images), t); }
    });
    await check('A3 표식의 사진이 없으면 던진다 — 사진이 빠진 채로 되살리지 않는다', () => {
        const { slim, images } = B.splitPromo(promoText(POSTS)); images.delete(sha(A1));
        assert.throws(() => B.joinPromo(slim, images), /사진이 없다/);
    });
    await check('A4 마구잡이 글자열 300개(사진 · 표식 꼴 · 한글 · 역슬래시 · 따옴표 · 줄바꿈이 섞임) — 표식 꼴이 원래 글에 없으면 언제나 다시 합친 것이 원본과 같다', () => {
        let seed = 12345; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
        const bits = () => [img('r' + rnd(7), 20 + rnd(300)), 'data:image/png;base64,', 'data:image/svg+xml;base64,PHN2Zz4=', 'base64,AAAA', '한글 🙂', '\\/', '\\"', '"', '\n', 'data:image/webp;base64,UklGR/+9==', '=', '/', 'promoimg:', 'sha256-', ' '][rnd(15)];
        for (let i = 0; i < 300; i++) {
            let t = ''; for (let k = rnd(30); k >= 0; k--) t += bits();
            const { slim, images } = B.splitPromo(t); assert.equal(B.joinPromo(slim, images), t, JSON.stringify(t).slice(0, 200));
        }
    });

    // ── B. 올리기 ──
    const text = promoText(POSTS);
    await check('B1 처음 — 사진 2장을 promo_images/<sha256>.txt.gz 로, 그다음 글을 오늘 폴더 promo_slim.json.gz 로(사진이 먼저) · 통째 사본은 안 올린다 · 압축을 풀면 그 내용', quiet(async () => {
        const d = dataDir({ 'promo.json': text }), b = fakeBucket(), r = await B.backupPromoSplit(b, d);
        assert.deepStrictEqual(r, { status: 'ok', images: 2, added: 2 }); assert.deepStrictEqual(b.queries, [{ prefix: 'promo_images/' }], '버킷 전체가 아니라 사진 자리만 훑는다');
        assert.deepStrictEqual(b.names(), [SLIM, imgName(A1), imgName(A2)].sort()); assert.deepStrictEqual(b.ops[b.ops.length - 1], ['save', SLIM]); assert.ok(b.ops.every((o) => o[0] === 'save'));
        assert.equal(zlib.gunzipSync(b.get(imgName(A1))).toString(), A1); assert.equal(zlib.gunzipSync(b.get(SLIM)).toString(), B.splitPromo(text).slim);
        rm(d);
    }));
    await check('B2 다음 날 같은 내용 — 사진은 다시 안 올리고(0장) 글만 올린다 · 글 하나에 새 사진이 붙으면 그 1장만 더', quiet(async () => {
        const d = dataDir({ 'promo.json': text }), b = fakeBucket(); await B.backupPromoSplit(b, d); b.ops.length = 0;
        let r = await B.backupPromoSplit(b, d); assert.deepStrictEqual(r, { status: 'ok', images: 2, added: 0 }); assert.deepStrictEqual(b.ops, [['save', SLIM]]);
        fs.writeFileSync(path.join(d, 'promo.json'), promoText(POSTS.concat([{ id: 4, content: `<img src="${A3}">` }]))); b.ops.length = 0;
        r = await B.backupPromoSplit(b, d); assert.deepStrictEqual(r, { status: 'ok', images: 3, added: 1 }); assert.deepStrictEqual(b.ops, [['save', imgName(A3)], ['save', SLIM]]);
        rm(d);
    }));
    await check('B3 게시물 파일이 없으면 건너뛴다(skip) · 사진이 하나도 없는 파일도 글만 올린다', quiet(async () => {
        let d = dataDir({}), b = fakeBucket(); assert.deepStrictEqual(await B.backupPromoSplit(b, d), { status: 'skip' }); assert.equal(b.ops.length, 0); rm(d);
        d = dataDir({ 'promo.json': '[]' }); b = fakeBucket(); assert.deepStrictEqual(await B.backupPromoSplit(b, d), { status: 'ok', images: 0, added: 0 }); assert.deepStrictEqual(b.names(), [SLIM]); rm(d);
    }));
    await check('B4 아무것도 지우지 않는다 — cloud_backup.js 에 지우는 호출(.delete( · deleteFiles)이 없고, 백업을 여러 번 돌려도 지운 것이 0', quiet(async () => {
        const src = fs.readFileSync(path.join(__dirname, '../cloud_backup.js'), 'utf8'); assert.ok(!/\.delete\s*\(|deleteFiles|pruneOldBackups|KEEP_DAYS/.test(src));
        const old = { 'backup_20200101/promo.json': Buffer.from('[1]'), 'backup_20200101/visitors.json': Buffer.from('{}'), ['promo_images/' + 'f'.repeat(64) + '.txt.gz']: zlib.gzipSync('x') };
        const d = dataDir({ 'promo.json': text, 'visitors.json': '{"a":1}' }), b = fakeBucket(old);
        for (let i = 0; i < 3; i++) await B.performBackup({ bucket: b, dataDir: d, push: async () => {} });
        assert.ok(!b.ops.some((o) => o[0] === 'delete')); for (const n of Object.keys(old)) assert.ok(b.get(n).equals(old[n]), n + ' 그대로');
        rm(d);
    }));

    await check('B5 잠깐의 오류(목록 · 사진 · 글 요청이 각각 첫 번째만 실패)는 한 번 더 해 봐서 그대로 나눠 올린다 — 통째 사본도 푸시도 없다(구글 SDK 는 올리기 뒤 자동 재시도를 꺼 둔다)', quiet(async () => {
        const d = dataDir({ 'promo.json': text }), b = fakeBucket({}, { failList: (t) => t === 1, failSave: (n, t) => t === 1 }), pushes = [];
        const r = await B.performBackup({ bucket: b, dataDir: d, push: async (...a) => { pushes.push(a); } });
        assert.deepStrictEqual([r.promo, r.problem, pushes.length], [{ status: 'ok', images: 2, added: 2 }, '', 0]); assert.deepStrictEqual(b.names(), [SLIM, imgName(A1), imgName(A2)].sort());
        assert.equal((await B.restorePromo(b, NOW)).toString(), text); rm(d);
    }));

    // ── C. 되살리기 ──
    await check('C1 되살리면 원본 파일과 바이트까지 같다 — 도구(restore_promo_backup.js)는 새 파일로만 쓰고 이미 있는 파일은 덮어쓰지 않는다', quiet(async () => {
        const raw = Buffer.from('﻿' + text + '\r\n'), d = dataDir({ 'promo.json': raw }), b = fakeBucket(); await B.backupPromoSplit(b, d);
        assert.ok((await B.restorePromo(b, NOW)).equals(raw));
        const out = path.join(d, 'restored.json'); assert.deepStrictEqual(await restoreTo(b, NOW, out), { bytes: raw.length, posts: null }); assert.ok(fs.readFileSync(out).equals(raw));
        await assert.rejects(restoreTo(b, NOW, out), /EEXIST/); await assert.rejects(restoreTo(b, 'promo_images', path.join(d, 'x.json')), /backup_YYYYMMDD/);
        fs.writeFileSync(path.join(d, 'promo.json'), text); await B.backupPromoSplit(b, d); assert.deepStrictEqual(await restoreTo(b, NOW, path.join(d, 'r2.json')), { bytes: Buffer.byteLength(text), posts: 3 });
        rm(d);
    }));
    await check('C2 글을 지우거나 고친 뒤에도 옛 날짜는 옛 내용으로 되살아난다 — 사진은 한 번 올리면 남는다', quiet(async () => {
        const d = dataDir({ 'promo.json': text }), b = fakeBucket(); await B.backupPromoSplit(b, d);
        b.set('backup_20261101/promo_slim.json.gz', b.get(SLIM));                                   // 옛 날짜의 글(사진 A1·A2 를 가리킨다)
        const later = promoText([POSTS[2], { id: 9, content: `![](${A3})` }]); fs.writeFileSync(path.join(d, 'promo.json'), later); await B.backupPromoSplit(b, d);
        assert.equal((await B.restorePromo(b, 'backup_20261101')).toString(), text); assert.equal((await B.restorePromo(b, NOW)).toString(), later);
        assert.ok(b.get(imgName(A1)) && b.get(imgName(A2)) && b.get(imgName(A3)));
        rm(d);
    }));
    await check('C3 옛 방식(통째 promo.json 만 있는 날짜)도 그대로 되살린다 · 둘 다 없는 날짜는 던진다', async () => {
        const b = fakeBucket({ 'backup_20261101/promo.json': Buffer.from(text), 'backup_20261102/visitors.json': Buffer.from('{}') });
        assert.equal((await B.restorePromo(b, 'backup_20261101')).toString(), text); await assert.rejects(B.restorePromo(b, 'backup_20261102'), /게시물 사본이 없다/);
    });
    await check('C4 사진이 버킷에 없거나 · 내용이 이름(sha256)과 다르면 던진다 — 틀린 사진을 넣어 되살리지 않는다', quiet(async () => {
        const d = dataDir({ 'promo.json': text }), b = fakeBucket(); await B.backupPromoSplit(b, d);
        const keep = b.get(imgName(A1)); b.set(imgName(A1), zlib.gzipSync(A3)); await assert.rejects(B.restorePromo(b, NOW), /사진 내용이 이름과 다르다/);
        b.set(imgName(A1), keep); assert.equal((await B.restorePromo(b, NOW)).toString(), text);
        const b2 = fakeBucket({ [SLIM]: b.get(SLIM), [imgName(A2)]: b.get(imgName(A2)) }); await assert.rejects(B.restorePromo(b2, NOW), /No such object/);
        rm(d);
    }));

    // ── D. 어긋날 때 → 통째로 + 푸시 ──
    /** performBackup 한 번. @param {Object<string, string|Buffer>} files @param {object} [opt] fakeBucket 옵션 @returns {Promise<{r: object, b: object, pushes: Array}>} [연계] ← 아래 사례 */
    const run = async (files, opt) => { const d = dataDir(files), b = fakeBucket({}, opt), pushes = []; const r = await B.performBackup({ bucket: b, dataDir: d, push: async (...a) => { pushes.push(a); } }); rm(d); return { r, b, pushes, files }; };
    /** 「나누기 실패 → 통째로 올림 + 푸시 1통 + 글(slim)은 안 올림」을 확인. @param {{r: object, b: object, pushes: Array, files: object}} x @param {RegExp} why @returns {void} [연계] ← 아래 사례 */
    const fellBack = ({ r, b, pushes, files }, why) => {
        assert.equal(r.promo.status, 'fail'); assert.ok(why.test(r.promo.error), r.promo.error); assert.ok(!b.names().includes(SLIM), '글은 안 올라간다');
        assert.ok(b.get(WHOLE).equals(Buffer.from(files['promo.json'])), '통째 사본이 원본과 같다'); assert.equal(pushes.length, 1);
        assert.ok(/백업 확인 필요/.test(pushes[0][0]) && /나눠 올리지 못해 통째로 올렸음/.test(pushes[0][1]) && pushes[0][2].kind === 'backup_incomplete', pushes[0][1]);
    };
    await check('D1 다시 합친 것이 원본과 다르면 나눠 올리지 않는다 — 깨진 글자(UTF-8 이 아닌 바이트) · 원래 글 속에 표식 꼴이 있음 → 통째로 + 푸시 「백업 확인 필요」', quiet(async () => {
        fellBack(await run({ 'promo.json': Buffer.concat([Buffer.from(text), Buffer.from([0xff, 0xfe, 0x80])]), 'visitors.json': '{}' }), /원본과 다르다/);
        fellBack(await run({ 'promo.json': promoText([{ id: 1, content: 'promoimg:sha256-' + 'a'.repeat(64) + ' ' + A1 }]) }), /사진이 없다/);
        const d = dataDir({ 'promo.json': Buffer.from([0xff, 0xfe]) }), b = fakeBucket({ 'backup_20261101/promo.json': Buffer.from([0xff, 0xfe]) }); assert.ok((await B.restorePromo(b, 'backup_20261101')).equals(Buffer.from([0xff, 0xfe]))); rm(d);
    }));
    await check('D2 사진 올리기 · 글 올리기 · 사진 목록 조회가 실패하면 → 글(slim)은 버킷에 없고 통째 사본 + 푸시 — 사진이 빠진 글이 올라가지 않는다', quiet(async () => {
        fellBack(await run({ 'promo.json': text }, { failSave: (n) => n === imgName(A2) }), /save failed/);   // 두 번 다 실패(계속되는 오류)
        fellBack(await run({ 'promo.json': text }, { failSave: (n) => n === SLIM }), /save failed/);
        fellBack(await run({ 'promo.json': text, 'visitors.json': '{}' }, { failList: true }), /list denied/);
    }));
    await check('D3 나누기도 통째 올리기도 실패하면 「올리기 실패 1건」으로 푸시 1통', quiet(async () => {
        const { r, b, pushes } = await run({ 'promo.json': text, 'visitors.json': '{}' }, { failList: true, failUpload: (n) => n === WHOLE });
        assert.deepStrictEqual([r.ok, r.failed, pushes.length], [1, 1, 1]); assert.ok(/올리기 실패 1건/.test(pushes[0][1])); assert.ok(!b.names().includes(SLIM) && !b.names().includes(WHOLE));
    }));

    // ── E. performBackup ──
    await check('E0 backupFolderName — 한국 시각 날짜(15:05 UTC = 다음 날 00:05 KST)', () => { assert.equal(B.backupFolderName(new Date('2026-12-05T15:05:00Z')), 'backup_20261206'); assert.equal(B.backupFolderName(new Date('2026-12-05T14:59:00Z')), 'backup_20261205'); assert.ok(/^backup_\d{8}$/.test(NOW)); });
    await check('E1 온전한 날 — 게시물은 나눠서, 다른 파일(방문자 · 조회수 · 설문 응답)은 종전처럼 통째로 · 푸시 없음 · 오늘 폴더에 통째 promo.json 은 없다', quiet(async () => {
        const { r, b, pushes } = await run({ 'promo.json': text, 'visitors.json': '{"a":1}', 'promo_views.json': '{"1":3}', 'survey_responses_1.json': '[1]', 'not_a_target.json': '{}' });
        assert.deepStrictEqual([r.ok, r.failed, r.problem, pushes.length], [4, 0, '', 0]); assert.deepStrictEqual(r.promo, { status: 'ok', images: 2, added: 2 });
        assert.deepStrictEqual(b.names(), [SLIM, NOW + '/visitors.json', NOW + '/promo_views.json', NOW + '/survey_responses_1.json', imgName(A1), imgName(A2)].sort());
        assert.equal(b.get(NOW + '/visitors.json').toString(), '{"a":1}');
    }));
    await check('E2 다른 파일 올리기가 실패하면 푸시 「백업 확인 필요」 1통(게시물은 나눠 올라감) · 올릴 파일이 하나도 없어도 1통 · 게시물 파일만 없는 날은 푸시 없음', quiet(async () => {
        let x = await run({ 'promo.json': text, 'visitors.json': '{}' }, { failUpload: (n) => n.endsWith('/visitors.json') });
        assert.deepStrictEqual([x.r.ok, x.r.failed, x.pushes.length], [1, 1, 1]); assert.ok(/올리기 실패 1건/.test(x.pushes[0][1]) && x.b.names().includes(SLIM));
        x = await run({}); assert.deepStrictEqual([x.r.ok, x.r.failed, x.pushes.length], [0, 0, 1]); assert.ok(/올린 파일이 없음/.test(x.pushes[0][1]));
        x = await run({ 'visitors.json': '{}' }); assert.deepStrictEqual([x.r.ok, x.r.failed, x.r.promo.status, x.pushes.length], [1, 0, 'skip', 0]);
    }));
    await check('E3 푸시가 던져도 백업은 끝난다 · 인증키가 없으면(버킷 없음) 아무 일도 안 한다', quiet(async () => {
        const d = dataDir({}), r = await B.performBackup({ bucket: fakeBucket(), dataDir: d, push: async () => { throw new Error('fcm down'); } }); assert.equal(r.problem, '올린 파일이 없음');
        assert.equal(await B.performBackup({ bucket: null, dataDir: d }), undefined); rm(d);
        assert.ok(/cloudBackup\.performBackup\(\)/.test(fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8')), 'server.js 가 매일 부른다');
    }));

    // ── F. 화면(admin_collect.js 를 vm 으로 — 가짜 document. test_disk_usage 와 같은 방식) ──
    const src = fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_collect.js'), 'utf8');
    const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, appendChild() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
    const ctx = { console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: el, body: el(), head: el() }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { userAgent: 'node' }, location: { href: '', search: '', hash: '' }, CONFIG: { API_BASE: '' }, fetch: async () => ({ ok: false, json: async () => ({}) }), alert() {}, confirm: () => false };
    ctx.window = ctx; ctx.addEventListener = () => {}; vm.createContext(ctx); vm.runInContext(src, ctx);
    await check('F1 저장소 카드 「게시물 사본」 줄 — 정상은 보통 글 · 아직 한 번도 안 됨 / 통째가 더 최근 / 최근 백업에 게시물 사본이 없음 은 주황 경고 · 옛 서버(값 없음)면 줄 없음', () => {
        const base = { available: true, storage: { used: 100, limit: 1000 }, fileCount: 390, latestBackup: '2026-12-07' };
        let h = ctx._renderGcsCard({ ...base, promoSlimLatest: '2026-12-07', promoWholeLatest: '2026-12-06', promoImages: 99 });
        assert.ok(/data-gcs-promo="ok"/.test(h) && /게시물 사본 — 글은 매일 · 사진 99장은 한 번만 저장 · 마지막 저장 2026-12-07 · 지우지 않고 전부 보관/.test(h) && !/⚠/.test(h), h.slice(-600));
        h = ctx._renderGcsCard({ ...base, promoSlimLatest: '', promoWholeLatest: '2026-12-07', promoImages: 0 });
        assert.ok(/data-gcs-promo="warn"/.test(h) && /fa-triangle-exclamation" aria-hidden="true"><\/i> 게시물 사본이 아직 새 방식/.test(h) && /통째 사본 마지막 날짜 2026-12-07/.test(h) && /#fbbf24/.test(h));
        h = ctx._renderGcsCard({ ...base, promoSlimLatest: '2026-12-05', promoWholeLatest: '2026-12-07', promoImages: 99 });
        assert.ok(/data-gcs-promo="warn"/.test(h) && /나눠 저장하지 못해 통째로 저장했습니다\(통째 저장 2026-12-07 · 마지막 나눠 저장 2026-12-05\)/.test(h));
        h = ctx._renderGcsCard({ ...base, promoSlimLatest: '2026-12-05', promoWholeLatest: '2026-12-01', promoImages: 99 });
        assert.ok(/data-gcs-promo="warn"/.test(h) && /최근 백업\(2026-12-07\)에 게시물 사본이 없습니다 — 마지막 저장 2026-12-05/.test(h));
        h = ctx._renderGcsCard({ ...base, latestBackup: '2026-12-01', promoSlimLatest: '2026-12-01', promoWholeLatest: '', promoImages: 99, promoSlimAgeDays: 5 });   // 백업이 아예 멈춤(독립 검토: 이것이 「정상」으로 보였다)
        assert.ok(/data-gcs-promo="warn"/.test(h) && /게시물 사본이 5일째 저장되지 않았습니다/.test(h) && /마지막 저장 2026-12-01/.test(h));
        for (const age of [0, 1]) assert.ok(/data-gcs-promo="ok"/.test(ctx._renderGcsCard({ ...base, promoSlimLatest: '2026-12-07', promoWholeLatest: '', promoImages: 99, promoSlimAgeDays: age })), '오늘·어제 것은 정상');
        h = ctx._renderGcsCard(base); assert.ok(!/data-gcs-promo/.test(h) && /최근 백업/.test(h));
        assert.ok(!/data-gcs-promo/.test(ctx._renderGcsCard({ available: true, error: 'x' })));
    });
    await check('F2 서버가 그 값을 버킷 파일 이름에서 직접 센다(promoBackupStatus) — 오늘보다 뒤 날짜 · 꼴이 다른 이름은 안 센다 · routes/admin.js 가 그것을 쓴다', () => {
        const h = (c) => 'promo_images/' + c.repeat(64) + '.txt.gz';
        const names = ['backup_20261207/promo_slim.json.gz', 'backup_20261205/promo_slim.json.gz', 'backup_20261206/promo.json', 'backup_20261201/promo.json', 'backup_99991231/promo.json', 'backup_20261208/promo_slim.json.gz',
            'backup_20261207/promo_views.json', 'x/backup_20261207/promo.json', 'backup_20261207/promo.json.bak', h('a'), h('b'), 'promo_images/short.txt.gz', 'promo_images/' + 'a'.repeat(64) + '.txt'];
        assert.deepStrictEqual(B.promoBackupStatus(names, 'backup_20261207'), { promoSlimLatest: '2026-12-07', promoWholeLatest: '2026-12-06', promoImages: 2, promoSlimAgeDays: 0 });
        assert.deepStrictEqual(B.promoBackupStatus([], 'backup_20261207'), { promoSlimLatest: '', promoWholeLatest: '', promoImages: 0, promoSlimAgeDays: null });
        assert.equal(B.promoBackupStatus(['backup_20261130/promo_slim.json.gz'], 'backup_20261207').promoSlimAgeDays, 7, '달을 넘겨도 날 수로'); assert.equal(B.promoBackupStatus(['backup_20261231/promo_slim.json.gz'], 'backup_20270101').promoSlimAgeDays, 1);
        assert.ok(/\.\.\.require\('\.\.\/cloud_backup'\)\.promoBackupStatus\(files\.map\(\(f\) => f\.name\)\)/.test(fs.readFileSync(path.join(__dirname, '../routes/admin.js'), 'utf8')));
    });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
