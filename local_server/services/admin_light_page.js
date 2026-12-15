/**
 * ============================================================================
 * 파일명: local_server/services/admin_light_page.js
 * 역할  : 관리자 센터 「가벼운 입구」(/admin.html) 화면을 **평소 앱 화면 파일(client/index2.html)에서 골라 내어** 만든다.
 *         평소 앱은 스크립트 180여 개와 지도·특보 화면을 다 받은 뒤에야 관리자 센터가 열린다. 가벼운 입구는 그 가운데
 *         관리자 센터가 쓰는 파일만 같은 순서·같은 캐시 번호(?v=)로 싣는다. 관리자 코드를 따로 한 벌 더 두지 않으므로
 *         관리자 센터에 기능이 더해지면 여기에도 그대로 따라온다.
 * 사용자 2026-12-15: 「그 과정 없이 그 관리자 센터만 바로 들어가서 볼 수 있게」 · 「가벼운 입구 방식으로 하고 그럼에도 불구하고 거기서 표출되는 정보는 그대로 반영이 되는 거지」
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 읽는 파일     : client/index2.html(스타일·스크립트 줄의 원본) · client/js/admin/admin_light_entry.js(가벼운 입구에만 싣는 시작 파일)
 *  - 서버 API      : 없음(화면 글자만 만든다) — 내보내는 곳은 routes/admin_light.js 의 GET /admin.html
 *  - 나를 쓰는 곳  : routes/admin_light.js · scripts/test_admin_light_entry.js(목록 대조·화면 비교)
 *  - 문서          : client/js/admin/admin_light_entry.guide.md(파일을 더할 때 고칠 곳)
 * [로드 순서] 서버 코드(require 로 로드) — index2.html 과 무관.
 * ============================================================================
 * [싣는 것을 정하는 규칙 — 여기 한 곳]
 *   ① 스타일: index2.html 의 <style> 과 <link rel="stylesheet"> 를 **전부**, 문서에 나온 순서대로(모양이 평소 앱과 같아야 한다).
 *   ② 관리자 폴더(js/admin/) 스크립트: index2.html 에 있는 것을 **전부** — 새 관리자 파일은 index2.html 에 넣는 순간 여기에도 실린다.
 *      빼는 것은 ADMIN_SKIP 뿐이다(까닭을 옆에 적는다).
 *   ③ 그 밖의 스크립트: OUTSIDE 에 적힌 것만. 관리자 화면이 다른 폴더의 함수를 새로 쓰게 되면 여기에 한 줄 더한다 —
 *      빠뜨리면 scripts/test_admin_light_entry.js 가 「가벼운 입구에 없는 이름」으로 잡는다.
 *   ④ 순서와 ?v= 는 손으로 적지 않는다 — index2.html 의 그 줄을 글자 그대로 옮긴다.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 가벼운 입구에만 있는 시작 파일(index2.html 에는 없다). 맨 끝에 싣는다.
const ENTRY = 'js/admin/admin_light_entry.js';

// 관리자 폴더에 있지만 싣지 않는 파일.
const ADMIN_SKIP = {
    'js/admin/admin_trigger.js': '평소 앱 머리글·점검 화면·연결 끊김 창에 붙는 파일 — 그 마크업이 가벼운 입구에 없다',
};

// 관리자 폴더 밖에서 싣는 파일(경로는 index2.html 의 src 에서 ?v= 와 맨 앞 빗금을 뗀 것). 옆 글은 「관리자 화면의 무엇이 쓰는가」.
const OUTSIDE = {
    'assets/vendor/quill/quill.min.js': '게시판 관리 글쓰기 편집기',
    'assets/vendor/chartjs/chart.umd.min.js': '종합 통계 그래프',
    'assets/vendor/chartjs/chartjs-plugin-datalabels.min.js': '종합 통계 그래프의 숫자 표시',
    'js/core/zone_split.js': '구역 이름 바꿔 보여 주기(ZoneSplit.displayName)',
    'auto_refresh.js': '5분마다·화면으로 돌아올 때 특보 자료를 다시 받는다(fetchAllData — 가벼운 입구에서는 특보만 받는다)',
    'capacitor-plugins.js': '앱 기능 연결 — 위치 권한 표시 · 알림 창(showCustomPopup) · 앱 업데이트 진단',
    'js/core/config.js': 'CONFIG(서버 주소) · SUB_REGION_ZONES · getMainRegion',
    'js/shared/utils/utils.js': 'appState(받아 둔 특보) · formatDate · trackUsage',
    'js/forecast/alerts/data.js': '특보 받아오기(refreshAlertData) — 「실시간 특보 알림 관리」가 appState.alerts 를 읽는다',
    'js/location-alert/location_alert_core.js': '위치 기반 탭',
    'js/location-alert/location_alert_background.js': '위치 기반 탭',
    'js/location-alert/location_alert_runtime.js': '위치 기반 탭',
    'js/forecast/outlook/marine_forecast.js': '통보문 글 꾸미기(renderMarineMarkup)',
    'js/notice/board/image_compress.js': '사진 줄이기(게시글 · 관리자와 대화 사진)',
    'js/notice/board/markdown_import.js': '게시글 마크다운 불러오기',
    'js/notice/board/promo.js': '게시판 관리 글쓰기·고치기·지우기(openPromoEditor 등)',
    'js/notice/comments/promo_comment1.js': 'isAdminMode · 별명 낱말표(신고 화면)',
    'js/shared/utils/usage_keys.js': '사용량 통계의 기능 이름표',
    'js/engagement/report_user.js': '대화·신고 N 뱃지(updateReportBadge) · 관리자와 대화 창',
    'js/push/web_push.js': '특보 관리 → 직접 발송의 「웹 푸시 시험」 칸(WebPushTest.renderAdminPanel)',
    'js/push/push_open.js': '화면 열쇠(?admin=)로 그 화면까지 열기 · 클로드 탭',
    'js/push/alert_push.js': '특보 관리의 알림 발송 화면(renderAlertAdminContent)',
    'js/core/backbutton.js': '뒤로가기로 창 닫기(PopupStack)',
    'js/ocean-map/cctv/cctv1.js': '자료 현황의 CCTV 제공처 목록(CCTV_PROVIDERS)',
    'js/ai-chat/ai_chat.js': 'AI 탭 → AI 챗봇(관리자 검토 방 포함)',
};

/**
 * 스크립트 src 를 견줄 수 있는 꼴로 줄인다(?v= 와 맨 앞 ./ · / 를 뗀다).
 * 예: plainSrc('js/admin/admin.js?v=Claude_20261215') → 'js/admin/admin.js' · plainSrc('/assets/vendor/quill/quill.min.js') → 'assets/vendor/quill/quill.min.js'
 * @param {string} src @returns {string}
 * [연계] ← build(이 파일) · scripts/test_admin_light_entry.js(같은 꼴로 견준다)
 */
function plainSrc(src) { return String(src || '').split(/[?#]/)[0].replace(/^\.?\//, ''); }

/**
 * 그 스크립트를 가벼운 입구에 싣는가.
 * 예: wanted('js/admin/admin_chat.js') → true · wanted('js/admin/admin_trigger.js') → false · wanted('js/ocean-map/map/ocean_map.js') → false
 * @param {string} p plainSrc 를 거친 경로 @returns {boolean}
 * [연계] ← build(이 파일)
 */
function wanted(p) {
    if (p.indexOf('js/admin/') === 0) return !Object.prototype.hasOwnProperty.call(ADMIN_SKIP, p);
    return Object.prototype.hasOwnProperty.call(OUTSIDE, p);
}

/**
 * index2.html 글자에서 가벼운 입구 화면을 만든다.
 * 예: build(index2 글자, 'a1b2c3d4') → { html:'<!DOCTYPE html>…', scripts:['assets/vendor/quill/quill.min.js', …, 'js/admin/admin_light_entry.js'],
 *                                        styles: 23, missing: [] }
 * @param {string} indexHtml client/index2.html 의 글자
 * @param {string} [entryVer] 시작 파일(ENTRY)의 캐시 번호 — 없으면 ?v= 를 붙이지 않는다
 * @returns {{html:string, scripts:string[], styles:number, missing:string[]}}
 *          scripts = 실은 스크립트(순서대로, ?v= 뗀 경로) · styles = 실은 <style>·<link> 수 · missing = OUTSIDE 에 적혔는데 index2.html 에 없는 파일
 * [연계] ← routes/admin_light.js(GET /admin.html) · scripts/test_admin_light_entry.js
 *   주석(<!-- -->)과 스크립트 덩어리를 통째로 한 토막씩 읽는다 — 주석 안의 예시 태그나 스크립트 글자 안의 '<link' 를 진짜 태그로 잘못 집지 않게.
 */
function build(indexHtml, entryVer) {
    const src = String(indexHtml || '');
    const head = [], body = [], scripts = [];
    let styles = 0, viewport = '';
    const token = /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*>|<meta\b[^>]*>/gi;
    let m;
    while ((m = token.exec(src))) {
        const t = m[0];
        if (t.indexOf('<!--') === 0) continue;
        if (/^<meta/i.test(t)) { if (/name="viewport"/i.test(t)) viewport = t; continue; }
        if (/^<style/i.test(t)) { head.push(t); styles++; continue; }
        if (/^<link/i.test(t)) {
            if (/rel="stylesheet"/i.test(t)) { head.push(t); styles++; }
            else if (/rel="(?:icon|apple-touch-icon)"/i.test(t)) head.push(t);
            continue;
        }
        const attrs = m[1] || '';
        if (/type="importmap"/i.test(attrs)) { head.push(t); continue; }   // capacitor-plugins.js(모듈)가 '@capacitor/…' 를 찾는 표 — 없으면 그 파일이 통째로 안 읽힌다
        const s = /\bsrc="([^"]+)"/i.exec(attrs);
        if (!s) continue;   // 안쪽 스크립트(시작 화면·점검 화면·서비스 워커 등록 등)는 평소 앱 것이다
        const p = plainSrc(s[1]);
        if (!wanted(p)) continue;
        body.push(t); scripts.push(p);
    }
    const missing = Object.keys(OUTSIDE).filter((p) => scripts.indexOf(p) < 0);
    scripts.push(ENTRY);
    const html = [
        '<!DOCTYPE html>',
        '<!-- 관리자 센터 가벼운 입구 — 서버가 client/index2.html 에서 골라 만든다(local_server/services/admin_light_page.js). 이 글자를 파일로 두지 않는다. -->',
        '<html lang="ko">',
        '<head>',
        '<meta charset="UTF-8">',
        viewport || '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">',
        '<meta name="robots" content="noindex, nofollow">',
        '<title>SEAGNAL 관리자 센터</title>',
        // 평소 앱과 같은 갈래를 타게 한다(config.js 등이 이 값이 'index2' 인지 본다). 가벼운 입구라는 표시는 __ADMIN_LIGHT__ 다.
        "<script>window.__SEAGNAL_PAGE = 'index2'; window.__ADMIN_LIGHT__ = " + JSON.stringify({ missing: missing }).replace(/</g, '\\u003c') + ';</script>',
        head.join('\n'),
        '</head>',
        '<body>',
        body.join('\n'),
        '<script src="' + ENTRY + (entryVer ? '?v=' + encodeURIComponent(entryVer) : '') + '"></script>',
        '</body>',
        '</html>',
        '',
    ].join('\n');
    return { html: html, scripts: scripts, styles: styles, missing: missing };
}

// 앞서 만든 화면(fromDisk 가 쓴다). 두 파일이 바뀌면 버리고 새로 만든다.
let memo = null;

/**
 * 디스크의 index2.html 로 가벼운 입구 화면을 만든다. 두 파일(index2.html · 시작 파일)이 그대로면 앞서 만든 것을 다시 쓴다.
 * 예: fromDisk('/app/client') → { html, scripts, styles, missing, key:'1765…:475503:1765…:5123' }
 * @param {string} staticRoot client 폴더
 * @returns {{html:string, scripts:string[], styles:number, missing:string[], key:string}}
 * [연계] ← routes/admin_light.js. 같은지는 두 파일의 고친 시각·크기로 본다 — 배포로 파일이 바뀌면 다음 요청에서 새로 만든다(보관 시간은 두지 않는다).
 *   시작 파일의 ?v= 는 그 파일 내용의 해시 앞 8자리다(내용이 바뀌면 번호가 바뀐다).
 */
function fromDisk(staticRoot) {
    const idxPath = path.join(staticRoot, 'index2.html'), entryPath = path.join(staticRoot, ENTRY);
    const a = fs.statSync(idxPath), b = fs.statSync(entryPath);
    const key = [staticRoot, a.mtimeMs, a.size, b.mtimeMs, b.size].join(':');
    if (memo && memo.key === key) return memo;
    const ver = crypto.createHash('sha1').update(fs.readFileSync(entryPath)).digest('hex').slice(0, 8);
    memo = Object.assign(build(fs.readFileSync(idxPath, 'utf8'), ver), { key: key });
    return memo;
}

module.exports = { build, fromDisk, plainSrc, ENTRY, ADMIN_SKIP, OUTSIDE };
