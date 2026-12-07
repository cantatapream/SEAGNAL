/**
 * ============================================================================
 * 파일명: local_server/scripts/restore_promo_backup.js
 * 역할  : 구글 저장소 백업에서 어느 날짜의 게시물 파일(promo.json)을 되살려 **새 파일로** 내려받는다.
 *         (2026-12-06) 게시물 사본은 글(날마다)과 사진(한 번만)으로 나뉘어 올라가므로, 버킷에서 파일 하나만 받아서는 되살릴 수 없다 — 이 도구가 합쳐 준다.
 *         서버 자료(data/promo.json)는 건드리지 않는다. 받은 파일을 넣을지는 사람이 정한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : local_server/cloud_backup.js (getBucket · restorePromo)
 *  - 필요한 것     : 백업 인증키 secrets/serviceAccountKey_Backup.json (운영 서버에만 있다)
 *  - 나를 쓰는 곳  : 사람이 손으로(운영 서버 안에서). 설명 client/js/admin/README.md 「게시물 사본은 글과 사진을 나눠 올린다」
 * [로드 순서] 독립 실행: node local_server/scripts/restore_promo_backup.js backup_20261207 /tmp/promo_20261207.json
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const B = require('../cloud_backup');

/**
 * 한 날짜의 게시물 사본을 되살려 outPath 에 쓴다. outPath 가 이미 있으면 덮어쓰지 않고 던진다.
 * 예: restoreTo(bucket, 'backup_20261207', '/tmp/promo.json') → { bytes: 9493743, posts: 60 }
 * @param {object} bucket @param {string} folder 예: 'backup_20261207' @param {string} outPath
 * @returns {Promise<{bytes: number, posts: number|null}>} posts = 글 수(JSON 배열이 아니면 null)
 * [연계] → cloud_backup.js restorePromo / 시험 scripts/test_backup_promo_split.js
 */
async function restoreTo(bucket, folder, outPath) {
    if (!/^backup_\d{8}$/.test(folder)) throw new Error('날짜 폴더는 backup_YYYYMMDD 꼴이어야 한다: ' + folder);
    const buf = await B.restorePromo(bucket, folder);
    fs.writeFileSync(outPath, buf, { flag: 'wx' });   // wx = 이미 있으면 실패(덮어쓰지 않는다)
    let posts = null;
    try { const j = JSON.parse(buf.toString('utf8')); if (Array.isArray(j)) posts = j.length; } catch (e) { /* 원본이 JSON 이 아니어도 그대로 되살린다 */ }
    return { bytes: buf.length, posts };
}

module.exports = { restoreTo };

if (require.main === module) {
    const [folder, outPath] = process.argv.slice(2);
    if (!folder || !outPath) { console.error('쓰는 법: node local_server/scripts/restore_promo_backup.js backup_YYYYMMDD <받을 파일 경로>'); process.exit(2); }
    const bucket = B.getBucket();
    if (!bucket) { console.error('백업 인증키가 없어 버킷에 접속할 수 없다(secrets/serviceAccountKey_Backup.json).'); process.exit(1); }
    restoreTo(bucket, folder, outPath)
        .then((r) => { console.log(`되살림: ${folder} → ${outPath} (${r.bytes}바이트${r.posts === null ? '' : ' · 글 ' + r.posts + '편'})`); })
        .catch((e) => { console.error('되살리기 실패:', e && e.message); process.exit(1); });
}
