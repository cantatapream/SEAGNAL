/**
 * ============================================================================
 * 파일명: routes/cctv_relay.js
 * 역할  : 암호화 안 된(http) CCTV 영상을 우리 서버가 대신 받아 앱에 넘겨 준다(중계).
 *         앱·웹은 https 라 http 영상을 직접 틀면 브라우저가 막는다 → 앱은 우리 서버(https)에만 묻고,
 *         우리 서버가 기관 영상 서버(http)에서 받아 그대로 돌려준다. 저장하지 않는다.
 *         2026-12-09 사용자 「② 우리 서버가 영상을 받아 넘겨 주기 (중계) 이거한번 해보자.」
 *
 *   ★아무 주소나 받아 주지 않는다(남이 우리 서버를 심부름꾼으로 쓰지 못하게) — ORIGINS 의 기관·주소 앞부분만.
 *     주소는 `/api/cctv-relay/<기관>/<기관 서버의 경로>` 꼴이다. 예:
 *       /api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/100001/0/0
 *         → http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/100001/0/0
 *   ★재생목록(.m3u8)은 안의 주소를 전부 이 중계 주소로 바꿔 쓴다 — 조각 영상도 중계로 받게.
 *   ★같은 조각을 여러 명이 보면 한 번만 받는다 — 동시에 오면 같은 요청을 나눠 쓰고(inflight),
 *     조각은 SEG_TTL_MS 동안, 재생목록은 LIST_TTL_MS 동안 메모리에 둔다(총량 MAX_CACHE_BYTES 넘으면 오래된 것부터 버림).
 *   ★독립 검토(2026-12-09)로 조인 것 — 같은 제주 서버 안에서도 아무 주소나 받지 않는다:
 *     ①처음 주소는 카메라 재생목록 꼴(entry)이면서 **우리 목록(cctv1.js)에 있는 카메라**만(entryPaths — 2026-12-09 독립 검토: 목록 밖 번호도 받던 것),
 *       그 밖은 우리가 최근 바꿔 쓴 재생목록에 실제로 나온 주소만(seen)
 *     ②경로의 %2f·%5c·%2e·%25(두 번 감싼 「..」 등)는 거절 ③기관이 준 형식이 영상이 아니면 내용 형식을 바꿔 내보냄(+nosniff)
 *     ④동시에 기관에 가는 요청 MAX_INFLIGHT 개까지 ⑤본문은 받는 중에 크기를 세다 넘으면 끊음 ⑥실패 답도 잠깐 기억(NEG_TTL_MS)
 *     ⑦다른 사이트에서 가져다 쓰지 못하게 이 경로는 CORS 머리글을 뗀다(앱은 우리 서버 주소에서 열린다 — capacitor.config.json server.url)
 *   ⚠운영 서버(도쿄)에서 기관 서버가 열리는지는 배포 뒤에 확인한다(거제는 도쿄에서 접속 시간 초과였다).
 *     안 열리면 이 경로가 502 를 주고, 앱은 지금처럼 「새 창」 안내로 돌아간다(cctv4.js).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : GET /api/cctv-relay/:org/* (이 파일)
 *  - 나를 쓰는 곳  : client/js/ocean-map/cctv/cctv1.js jeju·ongjin·jeju_etc.streamUrl → cctv4.js _initCctvHlsPlayer(HLS.js) · server.js 등록 · scripts/test_cctv_relay.js
 * [로드 순서] require 부작용 없음(타이머 없음).
 * ============================================================================
 */
'use strict';
const express = require('express');
const router = express.Router();

// 기관별 영상 서버 — origin 과 허용 경로 앞부분. 여기 없는 곳은 받지 않는다.
const ORIGINS = {
    // 제주 재해위험지구 CCTV(bangjae.jeju.go.kr 재해위험지구 화면의 영상 주소, 2026-12-08 확인)
    // ⚠영상 조각은 /media/api/v1/ts/<해시>_N 에서 준다(운영 서버에서 처음 받아 보고 확인, 2026-12-09) — 그래서 앞부분은 /media/api/v1/.
    //   처음 주소는 entry(우리 목록 카메라)만, 그다음은 재생목록에 나온 주소만 받으므로 앞부분을 넓혀도 받는 범위는 그대로 좁다.
    jeju: { origin: 'http://59.8.86.94:8080', prefix: '/media/api/v1/', entry: /^\/media\/api\/v1\/hls\/vurix\/192871\/\d{6}\/0\/0$/ },
    // 옹진군 재난 CCTV 영상 서버(Wowza — 바다타임 지점별 화면의 영상 주소, 2026-12-09). 처음 주소는 …/live/<번호>.stream/playlist.m3u8
    ongjin: { origin: 'http://218.148.169.193:1935', prefix: '/live/', entry: /^\/live\/\d{1,4}\.stream\/playlist\.m3u8$/ },
    // 옹진군 둘째 영상 서버(같은 Wowza — 47곳이 이 서버에 있다. 바다타임 지점별 화면 88곳의 원래 주소로 확인, 2026-12-09:
    //   .193 41곳 · .194 47곳). .193 으로 물으면 404 라 앱 안 재생이 안 됐다. 어느 번호가 어느 서버인지는 cctv1.js ongjin.streamUrl 이 정한다.
    ongjinb: { origin: 'http://218.148.169.194:1935', prefix: '/live/', entry: /^\/live\/\d{1,4}\.stream\/playlist\.m3u8$/ },
    // 제주공항·서귀포항·성산일출봉 영상 서버(운영 기관 미확인 — 바다타임 지점 화면의 주소, 2026-12-09 사용자 「원래 링크로 반영」)
    jejust: { origin: 'http://123.140.197.51', prefix: '/stream/', entry: /^\/stream\/\d{1,3}\/play\.m3u8$/ },
    // 부산시 안전ON 해안·해양 CCTV(2026-12-09 사용자 「허가증 받아줘」). 부산시가 2026-12-08 배포로 영상 앞에 「재생 허가증」(쿠키)을 요구한다:
    //   POST https://safecity.busan.go.kr/api/hls/session.do (부산시 주소에서 온 요청만 200) → hls_md5·hls_expires 쿠키(10분, SameSite=Strict)
    //   → 그 쿠키를 달아야 :30443/play/hls/<번호>/index.m3u8 를 준다. 앱 안에 끼운 화면(iframe)에선 쿠키가 안 붙어 재생이 막혔다.
    //   ⚠운영 서버(도쿄)에서 :30443 이 열리는지·허가증이 돌려지는지는 배포 뒤에 확인한다(작업 컴퓨터는 443 밖 포트가 막혀 못 봤다).
    busan: {
        origin: 'https://safecity.busan.go.kr:30443', prefix: '/play/hls/', entry: /^\/play\/hls\/00-8\d{2}-\d{4}\/index\.m3u8$/,
        session: { url: 'https://safecity.busan.go.kr/api/hls/session.do', origin: 'https://safecity.busan.go.kr' }
    }
};

/**
 * 중계 주소를 기관 서버 주소로 — 작동현황 점검(services/cctv_status.js)이 원래 주소에 직접 묻는 데 쓴다.
 * 예: upstreamOfRelay('/api/cctv-relay/ongjin/live/32.stream/playlist.m3u8') → 'http://218.148.169.193:1935/live/32.stream/playlist.m3u8'
 * @param {string} relay @returns {?string} 받아 줄 수 없는 주소면 null [연계] ← services/cctv_status.js checkItem
 */
function upstreamOfRelay(relay) {
    const m = String(relay).match(/^\/api\/cctv-relay\/([a-z]+)(\/[^?]*)$/);
    const u = m && upstreamOf(m[1], m[2], '');
    return u ? u.href : null;
}
const TIMEOUT_MS = 15000;
const SEG_TTL_MS = 60000, LIST_TTL_MS = 1000, NEG_TTL_MS = 5000, SEEN_TTL_MS = 120000;
const MAX_INFLIGHT = 32, MAX_SEEN = 5000;
// 내보내도 되는 내용 형식 — 그 밖(text/html 등)은 octet-stream 으로 바꾼다(우리 주소에서 남의 HTML 이 돌지 않게)
const SAFE_CT = /^(application\/(vnd\.apple\.mpegurl|x-mpegurl|octet-stream)|video\/(mp2t|mp4|iso\.segment)|audio\/[a-z0-9.+-]+)(;|$)/i;
const MAX_CACHE_BYTES = 64 * 1024 * 1024, MAX_BODY_BYTES = 16 * 1024 * 1024, MAX_REDIRECTS = 3;
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

/**
 * 기관 서버 주소가 받아 줄 수 있는 곳인가. 경로의 「..」 등은 URL 로 정규화한 뒤 본다.
 * 예: allowed('jeju', 'http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/100001/0/0') → URL · 다른 서버나 앞부분이 다르면 null
 * @param {string} org @param {string} href @returns {?URL} [연계] ← upstreamOf · rewritePlaylist · fetchUpstream(넘겨받은 주소)
 */
function allowed(org, href) {
    const o = ORIGINS[org];
    if (!o) return null;
    let u;
    try { u = new URL(href); } catch (e) { return null; }
    return u.origin === o.origin && u.pathname.startsWith(o.prefix) ? u : null;
}

/**
 * 중계 주소의 나머지 경로(+물음표 뒤)를 기관 서버 주소로.
 * 예: upstreamOf('jeju', '/media/api/v1/hls/vurix/192871/100001/0/0', '') → URL(http://59.8.86.94:8080/media/…/0/0)
 * @param {string} org @param {string} rest - '/'로 시작 @param {string} search - '?…' 또는 '' @returns {?URL} [연계] ← 라우트
 */
function upstreamOf(org, rest, search) {
    const o = ORIGINS[org];
    if (!o) return null;
    return allowed(org, o.origin + rest + (search || ''));
}

/**
 * 본문을 받으면서 크기를 센다 — 넘으면 끊고 null(다 받은 뒤 재면 그동안 메모리에 다 쌓인다).
 * @param {object} r - fetch 응답 @param {number} max @returns {Promise<?Buffer>} [연계] ← fetchUpstream
 */
async function readCapped(r, max) {
    const len = Number(r.headers.get('content-length'));
    if (len > max) { try { r.body && r.body.cancel(); } catch (e) { /* 이미 닫힘 */ } return null; }
    if (!r.body || !r.body.getReader) { const b = Buffer.from(await r.arrayBuffer()); return b.length > max ? null : b; }
    const reader = r.body.getReader(), parts = [];
    let n = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > max) { try { await reader.cancel(); } catch (e) { /* 이미 닫힘 */ } return null; }
        parts.push(Buffer.from(value));
    }
    return Buffer.concat(parts);
}

/** 기관 서버 주소 → 우리 중계 주소. @param {string} org @param {URL} u @returns {string} [연계] ← rewritePlaylist */
function relayPath(org, u) { return '/api/cctv-relay/' + org + u.pathname + u.search; }

/**
 * 재생목록 안의 주소(주석이 아닌 줄 · URI="…")를 전부 중계 주소로 바꾼다. 상대 주소는 base 기준으로 푼다.
 * 받아 줄 수 없는 주소는 그대로 둔다(앱에서 그 조각은 안 나온다 — 받아 주는 범위를 넓히지 않는다).
 * 예: base …/192871/100001/0/0, 줄 'chunk_5.ts' → '/api/cctv-relay/jeju/media/api/v1/hls/vurix/192871/100001/0/chunk_5.ts'
 * @param {string} org @param {string} text @param {string} base - 그 재생목록을 실제로 받은 주소
 * @param {Function} [onMap] - 바꿔 쓴 기관 주소(href)마다 불림 → createRelay 가 「받아도 되는 주소」로 기억 @returns {string} [연계] ← createRelay.handle
 */
function rewritePlaylist(org, text, base, onMap) {
    const map = (uri) => {
        let abs;
        try { abs = new URL(uri, base); } catch (e) { return uri; }
        const ok = allowed(org, abs.href);
        if (ok && onMap) onMap(ok.href);
        return ok ? relayPath(org, ok) : uri;
    };
    return String(text).split(/\r?\n/).map((line) => {
        const t = line.trim();
        if (!t) return line;
        if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (m, u) => 'URI="' + map(u) + '"');
        return map(t);
    }).join('\n');
}

/** 재생목록인가(머리글 또는 본문 첫머리). @param {string} ct @param {Buffer} buf @returns {boolean} [연계] ← 라우트 */
function isPlaylist(ct, buf) {
    return /mpegurl/i.test(ct || '') || buf.slice(0, 64).toString('utf8').replace(/^﻿/, '').trimStart().startsWith('#EXTM3U');
}

/**
 * 우리 목록(cctv1.js)의 중계 카메라 처음 주소 묶음 — '<기관><기관 서버 경로>' 꼴.
 * 예: 'ongjin/live/32.stream/playlist.m3u8' · 'jeju/media/api/v1/hls/vurix/192871/100001/0/0' · 부산 2대인 곳은 'busan/play/hls/00-800-0001/index.m3u8' 과 '…/00-800-0002/index.m3u8' 둘 다
 * @returns {Set<string>} [연계] ← createRelay 기본값 · services/cctv_status.js loadProviders(같은 읽기 방식)
 */
function entryPathsFromProviders() {
    const P = require('../services/cctv_status').loadProviders();
    const out = new Set();
    for (const key of Object.keys(P)) {
        const p = P[key];
        if (p.type !== 'hls' || typeof p.streamUrl !== 'function') continue;
        for (const it of p.items || []) {
            // 카메라가 2대인 지점(부산 8곳 — cctvId 「첫째,둘째」)은 둘 다 받는다(streamUrls). 2026-12-12 사용자 「부산 둘째 카메라 - 추가 반영」.
            //   그 전에는 첫째(streamUrl)만 넣어, 화면의 [2] 가 늘 404 「not relayed」였다(운영에서 확인).
            const urls = typeof p.streamUrls === 'function' ? p.streamUrls(it.cctvId) : [p.streamUrl(it.cctvId)];
            for (const url of urls) {
                const m = String(url).match(/^\/api\/cctv-relay\/([a-z]+)(\/.*)$/);
                if (m) out.add(m[1] + m[2]);
            }
        }
    }
    return out;
}

/**
 * 중계기를 만든다(시험에서 fetch·시계를 바꿔 끼우려고).
 * @param {object} [opt] - fetchFn · now · entries(처음 주소 묶음 Set — 없으면 cctv1.js 에서 처음 한 번 읽음) @returns {{handle:Function, stats:Function}} [연계] ← 아래 router · scripts/test_cctv_relay.js
 */
function createRelay(opt = {}) {
    const fetchFn = opt.fetchFn || ((u, o) => fetch(u, o));
    const now = opt.now || Date.now;
    let entries = opt.entries || null;
    const cache = new Map();      // href → {at, ttl, status, ct, buf, finalHref}
    const inflight = new Map();   // href → Promise
    const seen = new Map();       // 최근 바꿔 쓴 재생목록에 나온 기관 주소 href → 기억한 시각
    let cacheBytes = 0, upstreamCount = 0, servedBytes = 0;
    let sess = null, sessInflight = null;   // 부산 재생 허가증 {cookie, until} · 받는 중인 요청(여럿이 동시에 와도 한 번만)

    /**
     * 기관이 요구하는 재생 허가증(쿠키)을 받아 둔다 — 만료 1분 전까지 재사용. 허가증이 필요 없는 기관은 ''.
     * 예: sessionCookie('busan') → 'hls_md5=…; hls_expires=1796824564'
     * @param {string} org @param {boolean} [force] - true 면 새로 받는다(상대가 403·410 으로 거절했을 때) @returns {Promise<string>} [연계] ← fetchUpstream
     */
    async function sessionCookie(org, force) {
        const o = ORIGINS[org];
        if (!o || !o.session) return '';
        if (!force && sess && sess.until > now()) return sess.cookie;
        if (!sessInflight) {
            sessInflight = (async () => {
                const r = await fetchFn(o.session.url, { method: 'POST', headers: { 'User-Agent': UA, Origin: o.session.origin }, signal: AbortSignal.timeout(TIMEOUT_MS) });
                try { r.body && r.body.cancel(); } catch (e) { /* 본문 없음 */ }
                if (r.status !== 200) throw new Error('허가증 ' + r.status);
                const list = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
                const pick = (n) => { for (const c of list) { const m = String(c).match(new RegExp('^' + n + '=([^;]+)')); if (m) return m[1]; } return null; };
                const md5 = pick('hls_md5'), exp = pick('hls_expires');
                if (!md5 || !exp) throw new Error('허가증 쿠키 없음');
                sess = { cookie: 'hls_md5=' + md5 + '; hls_expires=' + exp, until: Math.min(Number(exp) * 1000, now() + 540000) - 60000 };
                return sess.cookie;
            })().finally(() => { sessInflight = null; });
        }
        return sessInflight;
    }

    /** 오래된 것·넘친 것 버리기. @returns {void} */
    function trim() {
        for (const [k, v] of cache) {
            if (now() - v.at > v.ttl || cacheBytes > MAX_CACHE_BYTES) { cache.delete(k); cacheBytes -= v.buf.length; }
        }
    }

    /** 바꿔 쓴 주소를 기억(오래된 것·넘친 것 버림). @param {string} href @returns {void} */
    function remember(href) {
        seen.delete(href); seen.set(href, now());
        for (const [k, at] of seen) { if (now() - at > SEEN_TTL_MS || seen.size > MAX_SEEN) seen.delete(k); else break; }
    }

    /**
     * 받아도 되는 요청인가 — 카메라 재생목록 꼴(물음표 없음)이거나, 최근 바꿔 쓴 재생목록에 나온 주소.
     * 예: …/192871/100001/0/0 → true · …/192871/아무거나.ts(재생목록에 안 나옴) → false
     * @param {string} org @param {URL} u @returns {boolean} [연계] ← 라우트(아니면 404)
     */
    function permitted(org, u) {
        const o = ORIGINS[org];
        if (o && o.entry && !u.search && o.entry.test(u.pathname)) {
            if (!entries) entries = entryPathsFromProviders();
            if (entries.has(org + u.pathname)) return true;
        }
        const at = seen.get(u.href);
        return at !== undefined && now() - at <= SEEN_TTL_MS;
    }

    /**
     * 기관 서버에서 한 번 받는다. 넘겨주기(3xx)는 받아 줄 수 있는 주소일 때만 따라간다.
     * @param {string} org @param {URL} u @returns {Promise<{status:number, ct:string, buf:Buffer, finalHref:string}>}
     */
    async function fetchUpstream(org, u) {
        let cur = u, renewed = false;
        for (let i = 0; i <= MAX_REDIRECTS; i++) {
            upstreamCount++;
            const cookie = await sessionCookie(org);
            const r = await fetchFn(cur.href, { headers: cookie ? { 'User-Agent': UA, Cookie: cookie } : { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
            // 허가증이 만료·거부됐으면(403·410) 한 번만 새로 받아 다시 묻는다
            if ((r.status === 403 || r.status === 410) && ORIGINS[org].session && !renewed) {
                renewed = true;
                try { r.body && r.body.cancel(); } catch (e) { /* 본문 없음 */ }
                await sessionCookie(org, true);
                i--; continue;
            }
            if (r.status >= 300 && r.status < 400) {
                try { r.body && r.body.cancel(); } catch (e) { /* 본문 없음 */ }
                const loc = r.headers.get('location');
                const next = loc && allowed(org, new URL(loc, cur).href);
                if (!next) return { status: 502, ct: 'text/plain', buf: Buffer.from('redirect not allowed'), finalHref: cur.href };
                cur = next; continue;
            }
            const buf = await readCapped(r, MAX_BODY_BYTES);
            if (!buf) return { status: 502, ct: 'text/plain', buf: Buffer.from('too large'), finalHref: cur.href };
            return { status: r.status, ct: r.headers.get('content-type') || '', buf, finalHref: cur.href };
        }
        return { status: 502, ct: 'text/plain', buf: Buffer.from('too many redirects'), finalHref: cur.href };
    }

    /**
     * 한 요청 처리 — 캐시 → 진행 중 요청 나눠 쓰기 → 새로 받기. 재생목록이면 안의 주소를 바꿔 쓴다.
     * @param {string} org @param {URL} u @returns {Promise<{status:number, ct:string, body:Buffer}>}
     */
    async function handle(org, u) {
        trim();
        const key = u.href;
        let hit = cache.get(key);
        if (!hit) {
            if (!inflight.has(key)) {
                if (inflight.size >= MAX_INFLIGHT) return { status: 503, ct: 'text/plain', body: Buffer.from('busy') };
                inflight.set(key, fetchUpstream(org, u).then((r) => {
                    const pl = r.status === 200 && isPlaylist(r.ct, r.buf);
                    const ok = r.status === 200;
                    const v = { at: now(), ttl: !ok ? NEG_TTL_MS : pl ? LIST_TTL_MS : SEG_TTL_MS, status: r.status, ct: r.ct, buf: ok ? r.buf : Buffer.alloc(0), finalHref: r.finalHref, pl };
                    cache.set(key, v); cacheBytes += v.buf.length;   // 실패 답도 NEG_TTL_MS 동안 기억 — 죽은 서버를 요청마다 두드리지 않게
                    trim();
                    return v;
                }).finally(() => inflight.delete(key)));
            }
            hit = await inflight.get(key);
        }
        if (hit.status !== 200) return { status: hit.status >= 400 && hit.status < 600 ? hit.status : 502, ct: 'text/plain', body: Buffer.from('upstream ' + hit.status) };
        const body = hit.pl ? Buffer.from(rewritePlaylist(org, hit.buf.toString('utf8'), hit.finalHref, remember)) : hit.buf;
        servedBytes += body.length;
        return { status: 200, ct: hit.pl ? 'application/vnd.apple.mpegurl' : (SAFE_CT.test(hit.ct) ? hit.ct : 'application/octet-stream'), body };
    }

    /** 운영 확인용 숫자(기관 서버에 간 횟수 · 내보낸 양 · 캐시). @returns {object} */
    function stats() { return { upstreamCount, servedBytes, cacheEntries: cache.size, cacheBytes }; }
    return { handle, stats, permitted };
}

const relay = createRelay();

// GET /api/cctv-relay/:org/* — 기관 서버 경로를 그대로 이어 붙인다.
// 경로는 express 가 한 번 푼 params 가 아니라 원래 주소에서 잘라 쓴다(두 번 감싼 %252e 가 %2e 로 풀려 기관에 가지 않게).
router.get(/^\/api\/cctv-relay\/([a-z]+)(\/.*)$/, async (req, res) => {
    const org = req.params[0];
    res.removeHeader('Access-Control-Allow-Origin');   // 다른 사이트가 가져다 쓰지 못하게(앱은 같은 주소)
    res.set('X-Content-Type-Options', 'nosniff');
    const q = req.originalUrl.indexOf('?');
    const rawPath = q >= 0 ? req.originalUrl.slice(0, q) : req.originalUrl;
    const rest = rawPath.slice(('/api/cctv-relay/' + org).length);
    if (/%(2f|5c|2e|25)|\\/i.test(rest)) return res.status(404).send('not relayed');
    const u = upstreamOf(org, rest, q >= 0 ? req.originalUrl.slice(q) : '');
    if (!u || !relay.permitted(org, u)) return res.status(404).send('not relayed');
    try {
        const r = await relay.handle(org, u);
        res.set('Cache-Control', 'no-store');
        res.status(r.status).type(r.ct).send(r.body);
    } catch (e) {
        const why = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && (e.name || e.message)) || '알 수 없음');
        console.warn('[cctv_relay] ' + org + ' 받기 실패 — ' + why);
        res.status(502).set('Cache-Control', 'no-store').type('text/plain').send('upstream failed: ' + why);
    }
});

// GET /api/cctv-relay-stats — 운영에서 통신량을 보려는 숫자(카메라·주소는 담지 않는다)
router.get('/api/cctv-relay-stats', (req, res) => res.json({ ok: true, ...relay.stats() }));

module.exports = router;
module.exports.upstreamOfRelay = upstreamOfRelay;
module.exports._test = { allowed, upstreamOf, rewritePlaylist, isPlaylist, createRelay, entryPathsFromProviders, ORIGINS };
