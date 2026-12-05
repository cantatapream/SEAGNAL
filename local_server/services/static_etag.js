/**
 * ============================================================================
 * 파일명: services/static_etag.js
 * 역할: 정적 파일의 ETag(브라우저가 "이 파일 안 바뀌었죠?" 물을 때 견주는 표시)를 **파일 내용**으로 만든다.
 *       (초보자용: 배포해도 내용이 그대로인 파일은 "그대로야(304)" 한마디만 돌려주게 하는 표시)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-05 — 원문] 「바뀐 파일만 받도록 검토해줘」 · 「다시 한번 더 검토해보고 진행해줘.」
 * [왜] express 기본 ETag 는 「크기+만든 시각(mtime)」이다. 배포(도커 빌드)마다 모든 파일의 mtime 이 빌드 시각으로
 *      바뀌어(운영 실측 2026-12-05: Last-Modified 가 전부 배포 시각), 내용이 그대로인 파일도 전부 다시 내려갔다.
 * [규칙]
 *  - 표시는 **원본 파일**(x.js) 내용의 sha1 — 미리 눌러 둔 x.js.br·x.js.gz 로 응답할 때도 원본의 해시를 쓴다.
 *    (없으면: 서버가 켜진 직후엔 눌러 둔 파일이 아직 없어 원본으로 답하고 조금 뒤 .br 로 답하는데,
 *     표시가 서로 달라 배포마다 같은 파일을 두 번 다시 받는다.) 그래서 약한 표시(W/"…")로 낸다.
 *  - ★눌러 둔 파일이 원본보다 **낡았으면**(mtime 이 원본보다 앞) 원본 해시를 쓰지 않는다 → null(기본 표시).
 *    (없으면: 본문은 옛 내용(.br)인데 표시는 새 원본의 해시가 된다. 그 뒤 .br 이 다시 만들어져도 표시는 그대로라,
 *     옛 본문을 받아 둔 휴대폰은 "그대로야"만 듣고 원본이 또 바뀔 때까지 옛 파일을 쓴다 — 2026-12-05 독립 검토가 재현.)
 *    「낡았다」의 기준은 build-gzip.js 가 다시 누를지 정하는 기준(mtime 비교)과 같다.
 *  - 같은 파일(경로·크기·mtime)은 한 번만 읽는다. 파일이 실행 중에 바뀌면 mtime 이 달라져 다시 읽는다.
 *  - MAX_BYTES 보다 크거나 읽지 못하면 null → express 기본 표시가 그대로 쓰인다.
 * [연계]
 *  - 나를 쓰는 곳: server.js STATIC_GZIP_OPTS.serveStatic.setHeaders
 *  - 짝: 같은 옵션의 lastModified:false — fresh@0.5.2 는 If-None-Match 가 맞아도 If-Modified-Since 를 또 견줘서,
 *        Last-Modified(=배포 시각)를 내보내면 내용 표시가 같아도 「바뀜」으로 판정한다.
 *  - 시험: local_server/scripts/test_sw_cache_keep.js
 * [로드 순서] require 로 쓰는 함수 하나(메모만 가진다).
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');

/** 이보다 큰 원본은 읽지 않는다(바이트).
 *  없으면: 첫 요청 때 동기로 통째 읽어 해시하므로 수십 MB 파일 하나가 서버 전체를 잠깐 멈춘다(가장 큰 것 tide_data_2027.js 17.5MB 가 첫 요청 때 약 33ms — 2026-12-05 실측). */
const MAX_BYTES = 32 * 1024 * 1024;

const _memo = new Map();   // 원본 경로 → { size, mtimeMs, tag }

/**
 * 내용 기준 ETag. 예: contentEtag('/app/client/style.css.br') → 'W/"c-3f2a9c0e11b2d4a7c001"' (style.css 의 해시)
 * @param {string} filePath - 실제로 응답하는 파일(끝에 .br/.gz 가 붙어 있을 수 있다)
 * @returns {string|null} 못 만들면 null(호출부는 아무것도 안 정한다 → express 기본 표시)
 */
function contentEtag(filePath) {
    try {
        const src = filePath.replace(/\.(gz|br)$/i, '');
        const st = fs.statSync(src);
        if (!st.isFile() || st.size > MAX_BYTES) return null;
        if (src !== filePath && fs.statSync(filePath).mtimeMs < st.mtimeMs) return null;   // 눌러 둔 파일이 원본보다 낡음
        const m = _memo.get(src);
        if (m && m.size === st.size && m.mtimeMs === st.mtimeMs) return m.tag;
        const tag = 'W/"c-' + crypto.createHash('sha1').update(fs.readFileSync(src)).digest('hex').slice(0, 20) + '"';
        _memo.set(src, { size: st.size, mtimeMs: st.mtimeMs, tag: tag });
        return tag;
    } catch (e) {
        return null;
    }
}

module.exports = { contentEtag, MAX_BYTES };
