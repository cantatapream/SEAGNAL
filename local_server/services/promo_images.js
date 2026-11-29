'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/promo_images.js
 * 역할  : 공지 게시글 본문 안에 통째로 들어 있는 사진(data:image/...;base64)을 본문에서 빼고, 그 자리에 사진 주소와 가로·세로 크기만 남긴다.
 *         그러면 게시글 글자는 바로 오고, 사진은 따로 받는 동안 화면이 그 크기만큼 자리(스켈레톤)를 잡아 둘 수 있다.
 * 사용자 확정(2026-11-29): 「게시글을 눌렀을 때 … 가운데 로딩스피너가 돌다가 게시글이 로딩되면 켜지도록」 ·
 *   「사진영역이 로딩이 안되었다면 사진 그 크기만큼의 영역은 스켈레톤으로 표시되다 로딩되면 바로 표출 … 텍스트는 먼저 나오고」
 *   실측(운영 2026-11-28): 사진 있는 글 21개 중 19개가 사진을 본문 안에 base64 로 담고 있어 글 하나가 최대 1.3MB.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음(crypto 만)
 *  - 나를 쓰는 곳  : routes/content.js(GET /api/promo/:id?lite=1 · GET /api/promo/:id/img/:n) · 검사 scripts/test_promo_lite.js
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const crypto = require('crypto');

// <img ... src="data:image/png;base64,....." ...> — 큰따옴표·작은따옴표 둘 다
const IMG_RE = /<img\b[^>]*?\bsrc\s*=\s*(["'])data:(image\/[a-z0-9.+-]+);base64,([^"']*)\1[^>]*>/gi;

/**
 * 사진 파일 앞부분에서 가로·세로를 읽는다(그림을 다 풀지 않는다). PNG·JPEG·GIF·WebP.
 * 예: imgSize(pngBuffer) → { w: 780, h: 1688 } · 모르는 형식 → null
 * @param {Buffer} b @returns {{w:number,h:number}|null}
 */
function imgSize(b) {
    if (!b || b.length < 24) return null;
    if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.toString('ascii', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
        const kind = b.toString('ascii', 12, 16);
        if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
        if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
        if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
        return null;
    }
    if (b[0] === 0xff && b[1] === 0xd8) {   // JPEG — 프레임 머리(SOF0~SOF15, DHT·DAC·JPG 제외)를 찾는다
        let i = 2;
        while (i + 9 < b.length) {
            if (b[i] !== 0xff) { i++; continue; }
            const m = b[i + 1];
            if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
            const len = b.readUInt16BE(i + 2);
            if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
            i += 2 + len;
        }
    }
    return null;
}

/** 본문 안 base64 사진들을 차례대로 꺼낸다. @param {string} html @returns {Array<{tag:string, mime:string, b64:string}>} */
function dataImages(html) {
    const out = [];
    String(html || '').replace(IMG_RE, (tag, q, mime, b64) => { out.push({ tag, mime: mime.toLowerCase(), b64 }); return tag; });
    return out;
}

/**
 * 본문의 base64 사진을 「사진 주소 + 크기」로 바꾼 가벼운 본문을 만든다.
 * 예: lite(17, '<p>글</p><img src="data:image/png;base64,iVBOR…" alt="지도">')
 *   → '<p>글</p><img src="/api/promo/17/img/0?v=1a2b3c4d" alt="지도" width="780" height="1688" data-pimg="0" loading="lazy" decoding="async">'
 *   v = 사진 내용의 지문(글을 고쳐 사진이 바뀌면 주소도 바뀐다 — 휴대폰이 옛 사진을 계속 보여 주지 않게).
 * 바깥 주소 사진(<img src="https://…">)은 그대로 둔다(원래도 따로 받는다).
 * @param {string|number} id @param {string} html @returns {string}
 * [연계] ← routes/content.js GET /api/promo/:id?lite=1
 */
function lite(id, html) {
    let n = 0;
    return String(html || '').replace(IMG_RE, (tag, q, mime, b64) => {
        const k = n++;
        const buf = Buffer.from(b64.slice(0, 120000), 'base64');   // 크기는 앞부분에 있다(JPEG 머리가 길어도 넉넉히 약 90KB)
        const size = imgSize(buf);
        const v = crypto.createHash('sha1').update(b64).digest('hex').slice(0, 8);
        const rest = tag.replace(/^<img\b/i, '').replace(/\s*\/?>$/, '')
            .replace(/\s*\bsrc\s*=\s*(["'])data:[^"']*\1/i, '')
            .replace(/\s*\b(width|height|loading|decoding|data-pimg)\s*=\s*(["'])[^"']*\2/gi, '');
        return '<img src="/api/promo/' + encodeURIComponent(String(id)) + '/img/' + k + '?v=' + v + '"' + rest
            + (size ? ' width="' + size.w + '" height="' + size.h + '"' : '') + ' data-pimg="' + k + '" loading="lazy" decoding="async">';
    });
}

/**
 * 본문의 n번째 base64 사진을 파일로 돌려준다. 예: nth(html, 0) → { mime:'image/png', buf:<Buffer> } · 없으면 null
 * @param {string} html @param {number} n @returns {{mime:string, buf:Buffer}|null}
 * [연계] ← routes/content.js GET /api/promo/:id/img/:n
 */
function nth(html, n) {
    const im = dataImages(html)[n];
    return im ? { mime: im.mime, buf: Buffer.from(im.b64, 'base64') } : null;
}

module.exports = { imgSize, lite, nth, dataImages };
