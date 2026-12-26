/**
 * ============================================================================
 * 파일명: local_server/routes/admin_light.js
 * 역할  : 관리자 센터 「가벼운 입구」 화면을 내준다 — GET /admin.html.
 *         관리자 앱(감시자 화면의 관리 탭·알림)에서 이 주소를 열면 지도·특보 화면 없이 관리자 센터만 바로 뜬다.
 *         화면 글자는 services/admin_light_page.js 가 client/index2.html 에서 골라 만든다(파일로 두지 않는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/admin_light_page.js(화면 만들기) · services/packed_body.js(한 번 눌러 두고 그대로 보내기) · config/server_config.js(staticRoot)
 *  - 서버 API      : GET /admin.html  (화면 열쇠는 주소 뒤 ?admin=<열쇠> — 화면 쪽 client/js/admin/admin_light_entry.js 가 읽는다)
 *                    머리말 Content-Security-Policy: frame-ancestors 'self' <감시자 주소> — 관리자 앱 안에 틀로 띄울 수 있는 곳(2026-12-16)
 *                    만들다 실패하면 500 과 까닭 한 줄(빈 화면으로 넘어가지 않는다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(app.use) · 검사 scripts/test_admin_light_entry.js
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관. client/ 에 admin.html 파일이 없으므로 정적 파일 처리 뒤 어디에 달아도 된다.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { staticRoot } = require('../config/server_config');
const lightPage = require('../services/admin_light_page');
const packedBody = require('../services/packed_body');

const router = express.Router();

// 눌러 둔 화면과 그것을 만든 재료의 표식(lightPage.fromDisk 의 key). 재료가 바뀌면 다시 누른다.
let packed = null, packedKey = '';

/**
 * 이 화면을 「틀(iframe) 안에」 띄워도 되는 곳을 정한다 — 우리 서버 자신과 관리자 앱(감시자) 주소뿐.
 * 왜(관리자 앱 마-0 길 1 · 사용자 「만들어 권고대로」 2026-12-16): 관리자 앱 아래 탭 「관리」 자리에 관리자 센터를 그대로 띄운다.
 *   그 전에는 이 표시가 없어 아무 사이트나 관리자 센터 화면을 틀 안에 띄울 수 있었다(남의 화면 위에 겹쳐 누르게 하는 속임수에 쓰일 수 있다).
 * 감시자 주소는 환경 값 WATCHDOG_URL(fly.toml [env]) — 없거나 주소 꼴이 아니면 우리 서버 자신만.
 * 예: frameAncestors('https://seagnal-watchdog.seagnal-admin.workers.dev/') → "frame-ancestors 'self' https://seagnal-watchdog.seagnal-admin.workers.dev"
 *     frameAncestors('') → "frame-ancestors 'self'"
 * @param {string} [watchdogUrl] 기본은 process.env.WATCHDOG_URL @returns {string} Content-Security-Policy 머리말 값
 * [연계] ← GET /admin.html · scripts/test_admin_light_entry.js / 짝: 관리자 앱 쪽 틀(watchdog/ — 본 스레드 몫)
 */
function frameAncestors(watchdogUrl = process.env.WATCHDOG_URL || '') {
    let origin = '';
    try { const u = new URL(String(watchdogUrl)); if (u.protocol === 'https:') origin = u.origin; } catch (e) { origin = ''; }   // 주소 꼴이 아니면 우리 서버 자신만
    return "frame-ancestors 'self'" + (origin ? ' ' + origin : '');
}

/**
 * 가벼운 입구 화면을 보낸다. 첫 화면(GET /)과 같이 브라우저가 보관하지 않게 한다 — 스크립트 줄의 ?v= 가 배포마다 바뀌므로
 * 옛 화면을 보관하면 옛 스크립트를 부른다. 검색 엔진에도 싣지 않는다(X-Robots-Tag).
 * 예: GET /admin.html?admin=report.chat → 200 text/html(관리자 센터만 싣는 화면)
 * [연계] ← 관리자 앱(watchdog 관리 탭·알림) · client/sw.js(이 주소는 보관하지 않고 늘 서버에 묻는다 — BLACKLIST_EXACT)
 *        → services/admin_light_page.js fromDisk
 */
router.get('/admin.html', (req, res) => {
    let page;
    try { page = lightPage.fromDisk(staticRoot); }
    catch (e) {
        console.error('[admin_light] 가벼운 입구 화면을 만들지 못했다:', e && e.message);
        return res.status(500).type('text/plain; charset=utf-8').send('관리자 센터 화면을 만들지 못했습니다: ' + (e && e.message));
    }
    if (!packed || packedKey !== page.key) { packed = packedBody.pack(page.html); packedKey = page.key; }
    packedBody.send(req, res, packed, {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Robots-Tag': 'noindex, nofollow',
        'Content-Security-Policy': frameAncestors(),   // 우리 서버와 관리자 앱 안에서만 틀로 띄울 수 있다(이 화면 하나에만 — 다른 페이지는 그대로)
        'Content-Type': 'text/html; charset=utf-8',
    });
});

module.exports = router;
module.exports.frameAncestors = frameAncestors;
