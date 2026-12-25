/**
 * ============================================================================
 * 파일명: local_server/services/api_key_expiry.js
 * 역할  : 앱이 쓰는 외부 API 키의 만료일이 30일 안으로 다가오면 매일 오전 10시(KST)에 관리자 휴대폰으로 푸시 1통을 보낸다.
 *         여러 키가 겹치면 한 통에 묶는다. 만료일을 새 날짜로 고칠 때까지 만료 뒤에도 매일 보낸다.
 * ----------------------------------------------------------------------------
 * [사용자 원문 2026-12-25]
 *   「앱에서 api가 만료되기 한달전부터 하루에 한번씩 10시에 푸시알림이 나타나도록 해줘. 푸시알림 안을 만들어볼래 ?」
 *   아래 셋은 사용자 말이 아니라 구현하며 정한 것이다: 「한 달」 = 30일 · 받는 사람 = 관리자 · 만료 뒤에도 계속 보냄
 *   (멈추면 연장하지 않았는데도 「이상 없음」처럼 보인다 — CLAUDE.md 결정로그 「상태를 사건처럼 다루지 않는다」).
 *
 *   받는 사람은 뒤이어 사용자가 확정했다: 「관리자에게만 보내는 것임.」
 *   「그 api 탭에서 일자를 갱신할 수 있도록 하는 기능도 넣었으면 좋겠어. 갱신되면 더이상 푸시알림이 안와도되니까 .」
 *
 * [연장했을 때] setExpiry(id, 새 날짜)로 갱신한다. 새 날짜는 운영 볼륨(data/api_key_expiry.json)에 남아 재기동·배포 뒤에도 유지되고,
 *   처음 목록(config)보다 먼저 쓰인다. 새 날짜가 30일 넘게 남았으면 다음 10시부터 알림이 멈춘다.
 *   실제 키의 만료일을 홈페이지에서 자동으로 읽어 오지는 않는다 — 적힌 날짜만 본다.
 *
 * [연계]
 *  - 사용하는 파일 : config/api_key_expiry.json(처음 목록 — 키 값은 없다) · data/api_key_expiry.json(갱신한 날짜) · services/admin_push.js sendAdminPush
 *  - 서버 API      : 없음(관리자 센터 API 탭이 list·setExpiry 를 부르는 주소는 그 탭 작업에서 만든다)
 *  - 마크업        : 없음(알림을 누르면 관리자 센터 → API 설정 — admin_push.js adminScreenFor)
 *  - 나를 쓰는 곳  : server.js cron 매일 10:00 KST
 *  - 검사          : scripts/test_api_key_expiry.js
 * [로드 순서] require 부작용 없음.
 * ============================================================================
 */
'use strict';
const fs = require('fs'),
    path = require('path');
const { DATA_DIR } = require('../config/server_config');
const { items: BASE } = require('../config/api_key_expiry.json');

const DAY = 86400000,
    WARN_DAYS = 30,
    FILE = process.env.API_KEY_EXPIRY_FILE || path.join(DATA_DIR, 'api_key_expiry.json');

/** 갱신한 날짜를 읽는다. 예: { mtis: { expires: '2029-01-11', updatedAt: '…' } }. 파일이 없으면 {}. 깨졌으면 던진다. @returns {object} [연계] ← list · setExpiry */
function readUpdates() {
    return fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
}

/**
 * 지금 만료일 목록. 처음 목록에 갱신한 날짜를 덮어 돌려준다.
 * 갱신 파일이 깨졌으면 처음 목록으로 센다 — 알림이 조용히 멈추는 것보다 한 번 더 가는 편이 낫다.
 * 예: list()[0] → { id:'mtis', name:'해양교통안전공단(MTIS)', expires:'2027-01-11', use:'…', issuer:'…', updatedAt:null }
 * @returns {Array<{id:string, name:string, expires:string, use:string, issuer:string, updatedAt:string|null}>}
 * [연계] ← buildMessage · 관리자 센터 API 탭
 */
function list() {
    let up = {};
    try { up = readUpdates(); } catch (e) { console.error('[ApiKeyExpiry] 갱신한 만료일을 읽지 못해 처음 목록으로 셈:', e.message); }
    return BASE.map((it) => ({ ...it, updatedAt: null, ...up[it.id] }));
}

/**
 * 키 하나의 만료일을 새 날짜로 바꿔 저장한다. 모르는 id·없는 날짜·저장 실패는 던진다(부르는 쪽이 화면에 알린다).
 * 예: setExpiry('mtis', '2029-01-11') → { id:'mtis', expires:'2029-01-11', updatedAt:'2026-12-26T01:00:00.000Z', … }
 * @param {string} id @param {string} expires - 'YYYY-MM-DD' @returns {object} 바뀐 항목
 * [연계] ← 관리자 센터 API 탭(관리자 인증은 부르는 주소가 확인한다)
 */
function setExpiry(id, expires) {
    if (!BASE.some((it) => it.id === id)) throw new Error('모르는 API 키: ' + id);
    const ms = /^\d{4}-\d{2}-\d{2}$/.test(expires) ? Date.parse(expires) : NaN;
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== expires) throw new Error('날짜 형식이 맞지 않음: ' + expires);
    const up = readUpdates(), tmp = FILE + '.tmp';
    up[id] = { expires, updatedAt: new Date().toISOString() };
    fs.writeFileSync(tmp, JSON.stringify(up, null, 1));
    fs.renameSync(tmp, FILE);
    return list().find((it) => it.id === id);
}

/**
 * 만료일까지 남은 날 수를 한국 날짜로 센다. 만료 당일은 0, 지났으면 음수.
 * 예: daysLeft('2027-01-11', 2026-12-26 10:00 KST) → 16
 * @param {string} expires - 'YYYY-MM-DD' @param {number} now - ms @returns {number}
 * [연계] ← buildMessage
 */
function daysLeft(expires, now) {
    const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
    return (Date.parse(expires) - Date.parse(today)) / DAY;
}

/** 남은 날 수를 말로 바꾼다. 예: 16 → '16일 전' · 0 → '오늘' · -3 → '3일 지남'. @param {number} n @returns {string} [연계] ← buildMessage */
function when(n) {
    return n > 0 ? n + '일 전' : n === 0 ? '오늘' : -n + '일 지남';
}

/**
 * 오늘 보낼 푸시 한 통을 만든다. 30일 안으로 남았거나 지난 키가 없으면 null.
 * 예: MTIS 하나만 16일 남음 → { title: '🔑 API 키 만료 16일 전', body: '해양교통안전공단(MTIS) · 2027-01-11 만료\n연장하지 않으면 멈추는 곳: …' }
 * @param {number} now - ms @param {Array<{name:string, expires:string, use:string}>} [items]
 * @returns {{title:string, body:string}|null}
 * [연계] ← notify · scripts/test_api_key_expiry.js
 */
function buildMessage(now, items = list()) {
    // 만료일을 아직 모르는 키(expires null)는 뺀다 — setExpiry 로 날짜를 넣으면 그때부터 대상이 된다.
    const due = items.filter((it) => it.expires).map((it) => ({ ...it, left: daysLeft(it.expires, now) }))
        .filter((it) => it.left <= WARN_DAYS)
        .sort((a, b) => a.left - b.left);
    if (!due.length) return null;
    const first = due[0];
    if (due.length === 1) {
        return {
            title: '🔑 API 키 ' + (first.left > 0 ? '만료 ' + when(first.left) : first.left === 0 ? '오늘 만료' : '만료됨 (' + when(first.left) + ')'),
            body: first.name + ' · ' + first.expires + ' 만료\n' +
                (first.left < 0 ? '연장하지 않았다면 멈춘 곳: ' : '연장하지 않으면 멈추는 곳: ') + first.use,
        };
    }
    return {
        title: '🔑 API 키 ' + due.length + '개 만료 임박 (가장 빠른 것 ' + when(first.left) + ')',
        body: due.map((it) => '· ' + it.name + ': ' + it.expires + ' (' + when(it.left) + ')').join('\n'),
    };
}

/**
 * 오늘 알릴 키가 있으면 관리자 푸시를 보낸다. 운영(FLY_ALLOC_ID)에서만 실제로 보내고, 개발은 콘솔 한 줄.
 * 예: await notify() → true(보냄) · false(알릴 키 없음 또는 개발 환경)
 * @param {number} [now] - ms @returns {Promise<boolean>}
 * [연계] ← server.js cron(매일 10:00 KST) / → admin_push.sendAdminPush(평소 앱과 관리자 앱 두 길)
 */
async function notify(now = Date.now()) {
    const msg = buildMessage(now);
    console.log('[ApiKeyExpiry] ' + (msg ? msg.title : '30일 안에 만료되는 API 키 없음'));
    if (!msg || !process.env.FLY_ALLOC_ID) return false;
    await require('./admin_push').sendAdminPush(msg.title, msg.body, { kind: 'api_key_expiry' });
    return true;
}

module.exports = { notify, buildMessage, daysLeft, list, setExpiry, WARN_DAYS };
