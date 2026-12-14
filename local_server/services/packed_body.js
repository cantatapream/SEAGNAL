/**
 * ============================================================================
 * 파일명: services/packed_body.js
 * 역할: 큰 응답 본문을 「한 번만 눌러(압축해) 두고」 요청마다 그것을 그대로 보낸다.
 *       종전에는 같은 본문을 요청이 올 때마다 새로 눌렀다(compression 미들웨어).
 * ----------------------------------------------------------------------------
 * [왜 있나] 2026-12-14 13시 접속 몰림 장애 뒤 — 육지 마스크(routes/ocean1.js land-mask)·해구 예보
 *   (routes/weather.js marine-zone-forecasts)에 이미 쓰던 방식을 첫 화면·특보구역 도형·시정 묶음에도 쓴다
 *   (사용자 「좋아 모두 진행하자」). 본문이 「언제 바뀌는지」는 부르는 쪽이 안다 — 바뀌면 pack() 을 다시 부른다.
 *   그래서 이 파일은 보관 시간을 두지 않는다(낡은 본문을 내보낼 길이 없다).
 * [연계]
 *  - 나를 쓰는 곳 : routes/health.js(GET /) · services/warn_zones_split.js(/api/warn-zones)
 *                   services/vsby_smallzone.js(/api/vsby-smallzone/zones)
 *  - 검사         : scripts/test_packed_body.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 */
'use strict';

const zlib = require('zlib');
const crypto = require('crypto');

/**
 * 본문 글자를 받아 원본·gzip·brotli 세 벌과 내용 표식(ETag)을 만든다.
 * 예: pack('{"a":1}') → { raw:<Buffer>, gzip:<Buffer>, br:<Buffer>, etag:'W/"p-3f2a…"' }
 * @param {string} text 응답 본문
 * @returns {{raw:Buffer, gzip:Buffer|null, br:Buffer|null, etag:string}}
 * [연계] ← 위 [나를 쓰는 곳] / → send(이 파일). 눌러 두기가 실패하면 그 벌은 null — send 가 원본을 보낸다.
 *   누르는 세기는 routes/weather.js getZoneForecastsResponse 와 같다(gzip 9 · brotli 5 — 만드는 시간이 짧고 크기는 거의 같다).
 */
function pack(text) {
    const raw = Buffer.from(String(text), 'utf8');
    let gzip = null, br = null;
    try {
        gzip = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
        br = zlib.brotliCompressSync(raw, { params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
            [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
        } });
    } catch (e) {
        console.error('[packed_body] 눌러 두기 실패 — 원본으로 보낸다:', e && e.message);
        gzip = null; br = null;
    }
    const etag = 'W/"p-' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20) + '"';
    return { raw, gzip, br, etag };
}

/**
 * 눌러 둔 본문을 보낸다. 받는 쪽이 이미 같은 내용을 갖고 있으면(If-None-Match) 본문 없이 304 로 답한다.
 * 예: send(req, res, packed, { 'Content-Type': 'application/json; charset=utf-8' })
 * @param {object} req express 요청 (accept-encoding · if-none-match 를 본다)
 * @param {object} res express 응답
 * @param {{raw:Buffer, gzip:Buffer|null, br:Buffer|null, etag:string}} packed pack() 결과
 * @param {object} [headers] 함께 붙일 머리말(Content-Type 등)
 * [연계] ← 위 [나를 쓰는 곳]. Content-Encoding 을 직접 붙이므로 compression 미들웨어는 다시 누르지 않는다
 *   (config/server_config.js 주석의 「이미 인코딩된 응답」).
 */
function send(req, res, packed, headers) {
    if (headers) res.set(headers);
    res.set('ETag', packed.etag);
    res.vary('Accept-Encoding');
    if (req.fresh) return res.status(304).end();
    const accept = String(req.headers['accept-encoding'] || '');
    let buf = packed.raw;
    if (packed.br && takes(accept, 'br')) { buf = packed.br; res.set('Content-Encoding', 'br'); }
    else if (packed.gzip && takes(accept, 'gzip')) { buf = packed.gzip; res.set('Content-Encoding', 'gzip'); }
    res.set('Content-Length', String(buf.length));
    return res.end(buf);
}

/**
 * 받는 쪽이 그 압축 방식을 받겠다고 했는가 — 이름이 있고 「q=0」(받지 않겠다)이 아니면 받는 것이다. 대소문자는 가리지 않는다.
 * 예: takes('gzip, deflate, br', 'br') → true · takes('gzip, br;q=0', 'br') → false · takes('GZIP', 'gzip') → true
 * @param {string} accept Accept-Encoding 머리말 값
 * @param {string} name 'br' 또는 'gzip'
 * @returns {boolean}
 * [연계] ← send(이 파일). [왜] 이름만 찾으면 거부한 방식(br;q=0)으로 보내게 된다(2026-12-14 독립 검토 지적).
 */
function takes(accept, name) {
    const m = new RegExp('(?:^|,)\\s*' + name + '\\s*(?:;\\s*q=([0-9.]+))?\\s*(?=,|$)', 'i').exec(accept);
    return !!m && (m[1] === undefined || parseFloat(m[1]) > 0);
}

module.exports = { pack, send };
