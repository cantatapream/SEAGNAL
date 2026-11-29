'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/test_promo_lite.js
 * 역할  : 공지 게시글 「가볍게 보내기」 검사 — 목록은 본문 없이 · 글은 사진을 「주소 + 가로·세로」로 바꿔 글자만 먼저 · 사진은 따로 · 고치기용 원본.
 *         사진 크기 읽기(PNG·JPEG·GIF·WebP)를 그림 파일 머리만으로 확인한다.
 * 사용자 확정(2026-11-29): 「게시글 창이 켜질때까지 가운데 로딩스피너 … 사진 그 크기만큼의 영역은 스켈레톤 … 텍스트는 먼저」 ·
 *   「검색해서 본문이 필요하진 않아. 그냥 제목, 날짜 정도만 있어도 되는데」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/promo_images.js · routes/content.js(목록·사진·원본 — 시험 자료는 dataCache.promo 에 넣는다, 파일은 쓰지 않는다)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh 의 SUITES
 * [로드 순서] 해당 없음(단독 실행: node local_server/scripts/test_promo_lite.js)
 * ============================================================================
 */
const assert = require('assert'), express = require('express');
const P = require('../services/promo_images');

let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); console.log('  ✅ ' + name); pass++; } catch (e) { console.log('  ❌ ' + name + ' — ' + (e && e.message)); fail++; } }

// 그림 파일 머리만 만든다(크기 읽기는 머리만 본다)
const png = (w, h) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const jpeg = (w, h) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14), Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]),
    Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03]), Buffer.alloc(12)]);
const gif = (w, h) => { const b = Buffer.alloc(24); b.write('GIF89a', 0, 'ascii'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };
const webpX = (w, h) => { const b = Buffer.alloc(32); b.write('RIFF', 0, 'ascii'); b.write('WEBP', 8, 'ascii'); b.write('VP8X', 12, 'ascii'); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; };
const uri = (mime, buf) => 'data:' + mime + ';base64,' + buf.toString('base64');

(async () => {
    console.log('① 사진 크기 읽기(머리만)');
    await check('PNG 720×1688', () => assert.deepStrictEqual(P.imgSize(png(720, 1688)), { w: 720, h: 1688 }));
    await check('JPEG 720×378(APP0 다음 DQT 를 건너뛰고 SOF0)', () => assert.deepStrictEqual(P.imgSize(jpeg(720, 378)), { w: 720, h: 378 }));
    await check('GIF 300×200 · WebP(VP8X) 1200×630', () => { assert.deepStrictEqual(P.imgSize(gif(300, 200)), { w: 300, h: 200 }); assert.deepStrictEqual(P.imgSize(webpX(1200, 630)), { w: 1200, h: 630 }); });
    await check('모르는 형식·짧은 자료는 null', () => { assert.strictEqual(P.imgSize(Buffer.from('hello world, not an image file')), null); assert.strictEqual(P.imgSize(Buffer.alloc(3)), null); });

    console.log('② 가벼운 본문 — 사진을 주소 + 크기로');
    const A = uri('image/jpeg', jpeg(720, 378)), B = uri('image/png', png(780, 1688));
    const html = '<p>첫 문단</p><p><img src="' + A + '" alt="지도"></p><p>가운데</p><img alt="카드" src=\'' + B + '\' width="10"><img src="https://res.cloudinary.com/x/a.jpg">';
    const L = P.lite(17, html);
    await check('base64 가 본문에서 빠지고 글자는 그대로', () => { assert.ok(!/base64/.test(L), L); assert.ok(/첫 문단/.test(L) && /가운데/.test(L)); });
    await check('사진마다 주소(/api/promo/17/img/n?v=지문) + 실제 가로·세로 + alt 유지 · 옛 width 는 버림', () => {
        const t = L.match(/<img[^>]*>/g);
        assert.ok(/src="\/api\/promo\/17\/img\/0\?v=[0-9a-f]{8}"/.test(t[0]) && /width="720" height="378"/.test(t[0]) && /alt="지도"/.test(t[0]), t[0]);
        assert.ok(/img\/1\?v=/.test(t[1]) && /width="780" height="1688"/.test(t[1]) && /alt="카드"/.test(t[1]) && !/width="10"/.test(t[1]), t[1]);
    });
    await check('바깥 주소 사진은 그대로(원래도 따로 받는다)', () => assert.ok(/<img src="https:\/\/res\.cloudinary\.com\/x\/a\.jpg">/.test(L), L));
    await check('사진이 바뀌면 주소(v)도 바뀐다 — 휴대폰이 옛 사진을 계속 보여 주지 않게', () => {
        const v1 = P.lite(17, '<img src="' + A + '">').match(/v=([0-9a-f]+)/)[1], v2 = P.lite(17, '<img src="' + uri('image/jpeg', jpeg(721, 378)) + '">').match(/v=([0-9a-f]+)/)[1];
        assert.notStrictEqual(v1, v2);
    });
    await check('alt 안에 「>」가 있어도 태그가 깨지지 않는다(검토 지적 — 종전엔 alt 가 잘리고 본문에 글자가 드러났다)', () => {
        const out = P.lite(5, '<img src="' + A + '" alt="a>b"><p>뒤</p>');
        assert.ok(/^<img src="\/api\/promo\/5\/img\/0\?v=[0-9a-f]{8}" alt="a>b" width="720" height="378"[^>]*><p>뒤<\/p>$/.test(out), out);
    });
    await check('svg 사진은 서버 주소로 내보내지 않는다(본문에 그대로) · 번호도 세지 않는다', () => {
        const svg = uri('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
        const h2 = '<img src="' + svg + '"><img src="' + A + '">';
        const out = P.lite(6, h2);
        assert.ok(out.includes(svg) && /img\/0\?v=/.test(out) && !/img\/1\?v=/.test(out), out.slice(0, 200));
        assert.strictEqual(P.nth(h2, 0).mime, 'image/jpeg'); assert.strictEqual(P.nth(h2, 1), null);
    });
    await check('nth: n번째 사진 파일(종류·바이트) · 없는 번호는 null', () => {
        const x = P.nth(html, 1); assert.strictEqual(x.mime, 'image/png'); assert.deepStrictEqual(P.imgSize(x.buf), { w: 780, h: 1688 });
        assert.strictEqual(P.nth(html, 2), null);
    });

    console.log('③ 서버 길(routes/content.js) — 시험 자료는 메모리에만');
    const { dataCache } = require('../services/cache_manager');
    dataCache.promo = [{ id: 17, title: '사진 있는 글', createdAt: '2026.11.29 10:00', views: 4, category: 'patch', content: html, format: 'md' }, { id: 18, title: '글만', createdAt: '2026.11.28 09:00', views: 1, content: '<p>짧은 글</p>' }];
    const app = express(); app.use(require('../routes/content'));
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
        await check('목록 GET /api/promo — 본문(content) 없이 분류·제목·날짜·조회 수는 그대로', async () => {
            const j = await (await fetch(base + '/api/promo')).json();
            assert.strictEqual(j.length, 2); assert.ok(j.every((p) => !('content' in p)), JSON.stringify(j));
            assert.deepStrictEqual([j[0].title, j[0].createdAt, j[0].views, j[0].category], ['사진 있는 글', '2026.11.29 10:00', 4, 'patch']);
        });
        await check('목록 쪽 나눔(?page=1) 도 본문 없이', async () => {
            const j = await (await fetch(base + '/api/promo?page=1&limit=5')).json();
            assert.ok(j.data.length === 2 && j.data.every((p) => !('content' in p)));
        });
        await check('사진 GET /api/promo/17/img/0 — 그 사진 파일 · 하루 저장 허용', async () => {
            const v0 = P.lite(17, html).match(/img\/0\?v=([0-9a-f]+)/)[1];
            const r = await fetch(base + '/api/promo/17/img/0?v=' + v0); const b = Buffer.from(await r.arrayBuffer());
            assert.strictEqual(r.status, 200); assert.ok(/image\/jpeg/.test(r.headers.get('content-type'))); assert.ok(/max-age=86400/.test(r.headers.get('cache-control')));
            assert.deepStrictEqual(P.imgSize(b), { w: 720, h: 378 });
        });
        await check('주소의 v 가 지금 사진과 다르면(그 사이 글이 고쳐짐) 저장 금지 — 옛 주소에 새 사진이 하루 남지 않게(검토 지적)', async () => {
            const v = P.lite(17, html).match(/img\/0\?v=([0-9a-f]+)/)[1];
            assert.ok(/max-age=86400/.test((await fetch(base + '/api/promo/17/img/0?v=' + v)).headers.get('cache-control')));
            assert.strictEqual((await fetch(base + '/api/promo/17/img/0?v=deadbeef')).headers.get('cache-control'), 'no-store');
        });
        await check('없는 사진·없는 글·이상한 번호는 404', async () => {
            for (const u of ['/api/promo/17/img/9', '/api/promo/99/img/0', '/api/promo/17/img/-1', '/api/promo/18/img/0']) assert.strictEqual((await fetch(base + u)).status, 404, u);
        });
        await check('고치기용 원본 GET /api/promo/17/full — 사진 들어간 원본 본문 · 조회 수는 안 오른다', async () => {
            const j = await (await fetch(base + '/api/promo/17/full')).json();
            assert.strictEqual(j.content, html); assert.strictEqual(dataCache.promo[0].views, 4);
            assert.strictEqual((await fetch(base + '/api/promo/99/full')).status, 404);
        });
    } finally { server.close(); }

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);   // cache_manager 의 타이머가 남아 있어도 끝낸다
})().catch((e) => { console.error(e); process.exit(1); });
