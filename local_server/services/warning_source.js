'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/warning_source.js
 * 역할  : 해상 특보(화면·푸시)를 어느 자료로 낼지 정해 두는 스위치 — 'mmis'(해양기상정보포털, 종전) 또는 'bulletin'(방재기상플랫폼 통보문).
 *         관리자 [통보문] 화면에서 바꾸고, 서버를 다시 켜도 이어진다. 파일이 없으면 'mmis'(종전 그대로).
 * 사용자 확정 2026-11-30(원문): 「지금부터는 우리가 통보문 방식으로 전환을 하고자 해 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」
 * 스위치로 둔 까닭: 통보문 기준에 문제가 생기면 배포 없이 바로 MMIS 로 되돌리려고. 없으면: 되돌리려면 코드를 고쳐 다시 배포해야 하고 그동안 틀린 푸시가 계속 나간다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 저장          : data/warning_source.json — { source, at, by }
 *  - 서버 API      : 없음(routes/bulletin_watch.js 의 GET·POST /api/admin/warning-source 가 부른다)
 *  - 나를 쓰는 곳  : marine_warning_crawler.run(통보문 기준이면 그림자로) · services/bulletin_live.tick(통보문 기준일 때만 보낸다) ·
 *                   services/bulletin_compare(MMIS 쪽 파일 고르기) · routes/bulletin_watch.js
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const FILE = process.env.WARNING_SOURCE_FILE || path.join(__dirname, '..', 'data', 'warning_source.json');
let cache = null, cacheMtime = -1;

/**
 * 지금 설정을 읽는다(파일이 바뀌었을 때만 다시 읽는다).
 * 예: get() → { source:'mmis' }  ·  (전환 뒤) { source:'bulletin', at:'2026-12-01T01:00:00.000Z', by:'admin' }
 * @returns {{source:'mmis'|'bulletin', at?:string, by?:string}}
 * [연계] ← isBulletin · routes/bulletin_watch.js
 */
function get() {
    let m = 0;
    try { m = fs.statSync(FILE).mtimeMs; } catch (_) { cache = { source: 'mmis' }; cacheMtime = -1; return cache; }
    if (cache && m === cacheMtime) return cache;
    try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); cache = { source: j && j.source === 'bulletin' ? 'bulletin' : 'mmis', at: j && j.at, by: j && j.by }; }
    catch (e) { console.warn('[특보 기준] 설정 파일을 못 읽어 MMIS 기준으로 둔다:', e && e.message); cache = { source: 'mmis' }; }
    cacheMtime = m;
    return cache;
}

/** 통보문 기준인가. 예: isBulletin() → false */
const isBulletin = () => get().source === 'bulletin';

/**
 * 기준을 바꾼다.
 * 예: set('bulletin', 'admin') → { source:'bulletin', at:'…', by:'admin' }
 * @param {'mmis'|'bulletin'} source  @param {string} [by] 누가
 * @returns {{source, at, by}}
 * [연계] ← routes/bulletin_watch.js POST /api/admin/warning-source
 */
function set(source, by) {
    if (source !== 'mmis' && source !== 'bulletin') throw new Error("source 는 'mmis' 또는 'bulletin'");
    const v = { source, at: new Date().toISOString(), by: by || 'admin' };
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(v)); fs.renameSync(FILE + '.tmp', FILE);
    cache = null;
    return v;
}

module.exports = { get, set, isBulletin, FILE };
