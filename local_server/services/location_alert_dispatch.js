/**
 * ============================================================================
 * services/location_alert_dispatch.js — 위치기반 특보: 깨우는 신호 디스패치 (④)
 * ============================================================================
 * 설계 문서: 00_docs/LOCATION_BASED_ALERT_DESIGN.md (§5 방식 A)
 *
 * 특보 변화 시, 동의(활성)한 단말에 **데이터 전용(조용한) FCM 메시지**로 현재
 * "활성 특보 스냅샷"을 보낸다. 단말은 이 스냅샷 + 내장 폴리곤 + 단말 저장 위치로
 * 직접 판정하여 맞춤 경고(로컬 알림)를 띄운다. (위치는 서버로 오지 않음)
 *
 * 스냅샷: { zones: { [구역명]: {tier, warnType?, event?, efTime?, forecast?} } }
 *   - 단말은 자기 구역명으로 조회 + 전체 맵으로 '최근접 무특보/주의보 구역' tier 판정.
 *   - 구역명에 없는 구역 = 무특보. ★구역은 절대 빼지 않는다(BUG A — 특보 해역을 무특보로 오판정).
 *   - [축약 2026-10-15] 단말이 안 읽는 level·ynTime·generatedAt 은 싣지 않고, 단말 기본값과 같은
 *     warnType '풍랑'·event 'active'·forecast null 은 생략, efTime 은 단말이 쓰는 경우(예비 또는
 *     event≠active)에만 싣는다. 단말(Java LocationAlertDecider·JS location_alert_runtime)의 기본값이
 *     같아 판정·문구가 글자까지 같다 — 검사: scripts/test_location_dispatch_reliability.js [5][6].
 *     사용자 결정(2026-10-15): "①②둘 다, 서버만, 앱 업데이트 없음".
 * 발송 신뢰성(2026-10-15): 토큰 ≤500개씩 나눠 보냄(fcm_multicast_chunked) · 이력 count=실제 성공수 ·
 *   성공 0이면 지문을 저장하지 않아 다음 주기(크롤러 1분)에 다시 보낸다 · 발송마다 요약 로그 1줄.
 *
 * 순수 부분(buildSnapshot/selectTargetTokens/buildDataMessage)은 테스트로 검증.
 * 실제 전송 sendFn / 동의자 getConsents 는 주입 가능(테스트 시 mock).
 * 노출 범위(2026-11-19): 보낼 대상은 location_alert_store.getTargetConsents() — 관리자 센터 「위치 기반」 탭의
 *   노출 범위(일반 공개/관리자만/모두 비노출)로 거른 동의 기기. 숨겨진 대상에게는 보내지 않는다.
 *   검사: scripts/test_location_alert_exposure.js
 * 옛 구역 이름(2026-12-06): 보내는 데이터에는 분할 전 이름(제주도남쪽바깥먼바다·서해중부안쪽먼바다·서해중부바깥먼바다) 칸도 덧붙인다(withOldNames)
 *   — 안드로이드 기기 안의 도형이 분할 전 44구역이라 앱이 꺼진 상태의 판정이 옛 이름으로 특보를 찾는다. 지문·발송 이력은 덧붙이기 전 그대로.
 * 점검 모드(2026-09-10): push_sender.isPushBlocked() 가 true(점검 중 + 푸시 차단)면 보내지 않는다
 *   — opts.isPushBlocked 로 주입 가능. 검사: scripts/test_maintenance_tree.js
 * ★발송 스위치(2026-12-14): 지금은 **꺼져 있다** — dispatchOnLatest 가 아무것도 보내지 않는다(사용자: "발송이 되지 않도록 해줘. 지금
 *   사용하지 않고 있는 기능이야."). 다시 켜려면 서버 환경값 LOCATION_ALERT_DISPATCH=on (Fly: `fly secrets set LOCATION_ALERT_DISPATCH=on -a seagnal-server`).
 *   코드는 그대로 둔다. 태풍 반경 신호(typhoon_radius_dispatch)는 다른 길이라 이 스위치와 무관하다. 검사: scripts/test_location_dispatch_reliability.js [3]
 * ============================================================================
 */
'use strict';
const path = require('path');
const fs = require('fs');
const core = require('../../client/js/location-alert/location_alert_core.js'); // classifyTier 재사용

const _WEATHER_ALERTS_FILE = path.join(__dirname, '..', 'data', 'weather_alerts.json');
const _HISTORY_FILE = path.join(__dirname, '..', 'data', 'custom_push_history.json');
const RANK = { none: 0, prelim: 1, advisory: 2, severe: 3 };

// 위치기반 발송을 관리자 '실시간 특보 알림 관리 > 발송 이력'(tab:'location') + 누적 집계에 기록.
function _zoneSummary(snapshot) {
    const names = Object.keys((snapshot && snapshot.zones) || {});
    if (!names.length) return '';
    const tierLabel = (t) => t === 'severe' ? '경보' : (t === 'advisory' ? '주의보' : (t === 'prelim' ? '예비특보' : ''));
    const parts = names.slice(0, 5).map((z) => {
        const s = snapshot.zones[z] || {};
        // 스냅샷은 '풍랑'을 생략해 싣는다(단말 기본값) → 이력 문구는 기본값을 채워 종전과 같게.
        return z + '(' + (s.warnType || '풍랑') + tierLabel(s.tier) + ')';
    });
    return parts.join(', ') + (names.length > 5 ? ' 외 ' + (names.length - 5) + '개' : '');
}

function recordHistory(snapshot, count) {
    try {
        let history = [];
        try { const a = JSON.parse(fs.readFileSync(_HISTORY_FILE, 'utf8')); if (Array.isArray(a)) history = a; } catch (_) { history = []; }
        const kst = new Date(Date.now() + 9 * 3600 * 1000);
        const timeStr = kst.toISOString().replace('T', ' ').substring(2, 16).replace(/-/g, '.');
        history.unshift({
            id: Date.now() + Math.floor(Math.random() * 1000),
            time: timeStr,
            title: '📍 [위치기반] 해상특보 안전 경보 발송',
            content: _zoneSummary(snapshot) || '활성 특보 해역에 위치기반 경보 신호 발송',
            target: '', count: count || 0, status: 'sent',
            type: 'auto', tab: 'location', tmRef: '',
        });
        if (history.length > 500) history = history.slice(0, 500);
        fs.mkdirSync(path.dirname(_HISTORY_FILE), { recursive: true });
        fs.writeFileSync(_HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
        try { require('./push_counter').incrementSend(count || 0); } catch (_) { /* 집계 실패 무시 */ }
    } catch (e) {
        console.error('[LocationAlertDispatch] 이력 기록 실패(무시):', e && e.message);
    }
}

function _tierOfOne(w) {
    return core.classifyTier([{ type: w.warnType, level: w.level }]);
}

/**
 * 활성 특보 레코드 배열 → 스냅샷.
 * @param activeWarnings [{ zone(구역명), warnType('풍랑'..), level('예비'|'주의보'|'경보'),
 *                          event('publish'|'active'), efTime, ynTime }]
 */
function buildSnapshot(activeWarnings, now) {
    const byZone = {};
    for (const w of (activeWarnings || [])) {
        if (!w || !w.zone) continue;
        (byZone[w.zone] = byZone[w.zone] || []).push(w);
    }
    const zones = {};
    for (const z of Object.keys(byZone)) {
        const ws = byZone[z];
        const tier = core.classifyTier(ws.map(w => ({ type: w.warnType, level: w.level })));
        // 대표(가장 높은 tier) 항목으로 표시 필드 구성
        const rep = ws.slice().sort((a, b) => RANK[_tierOfOne(b)] - RANK[_tierOfOne(a)])[0];
        // [축약 2026-10-15] FCM data 4096B 한도 때문에 단말이 안 쓰는 값은 싣지 않는다(구역은 그대로).
        //   단말 읽기(둘 다 확인): Java LocationAlertDecider.optStr(z,"warnType","풍랑")·("event","active")·
        //   ("efTime","") / JS runtime decideAlert `z.warnType || '풍랑'`·`z.event || 'active'`·`z.efTime || ''`.
        //   efTime 을 문구에 쓰는 곳은 buildMessage 의 예비(tier prelim)와 event≠active(발효 예정)뿐이다.
        //   level·ynTime·generatedAt 은 단말 어디에서도 읽지 않는다(Java·JS grep).
        const warnType = rep.warnType || '풍랑';
        const event = rep.event || 'active';
        const zone = { tier };
        if (warnType !== '풍랑') zone.warnType = warnType;
        if (event !== 'active') zone.event = event;
        if (rep.efTime && (tier === 'prelim' || event !== 'active')) zone.efTime = rep.efTime;
        zones[z] = zone;
        // 예측 기상(최악) 주입. 데모 override(레코드가 forecast 직접 보유) 우선,
        //   없으면 서버측 구역별 계산. 어떤 경우에도 throw 흡수(줄 생략 허용).
        let fc = null;
        if (rep && rep.forecast && typeof rep.forecast === 'object') {
            fc = rep.forecast;
        } else {
            // ws 중 forecast 를 가진 레코드가 있으면 사용
            const withFc = ws.find(w => w && w.forecast && typeof w.forecast === 'object');
            if (withFc) fc = withFc.forecast;
            else {
                try { fc = require('../services/location_alert_forecast').worstForZone(z); }
                catch (_) { fc = null; }
            }
        }
        if (fc) zones[z].forecast = fc; // 없으면 생략 — 단말은 없음/null 을 똑같이 '예측 줄 없음'으로 처리
    }
    return { zones };
}

/** 동의(활성) 레코드 → 중복 제거된 토큰 배열. */
function selectTargetTokens(consents) {
    const seen = new Set();
    const out = [];
    for (const c of (consents || [])) {
        if (c && c.agreed && c.token && !seen.has(c.token)) { seen.add(c.token); out.push(c.token); }
    }
    return out;
}

/** FCM 데이터 전용 메시지(알림 표시 없음 — 단말이 판정 후 로컬 알림). 값은 문자열.
 *  단말은 항상 진짜 백그라운드 GPS(POS_KEY)로 판정한다.
 *  크기 경고는 여기서 찍지 않고 dispatchWake 의 발송 요약 1줄에 함께 싣는다(주기당 로그 1줄). */
// FCM 데이터 메시지 페이로드 한도 4096B. 넘어도 구역은 빼지 않는다(BUG A 재유발 금지) — 로그로만 알린다.
const _FCM_DATA_LIMIT_BYTES = 4096;
const _FCM_DATA_WARN_BYTES = 3800;

/** data 맵의 키+값 바이트 합. ⚠FCM 이 한도를 세는 정확한 방식은 확인하지 않았다 — 키+값 합으로 어림. */
function _dataBytes(data) {
    let n = 0;
    for (const k of Object.keys(data || {})) n += Buffer.byteLength(k, 'utf8') + Buffer.byteLength(String(data[k]), 'utf8');
    return n;
}

/**
 * 보내기 직전, 분할 전 구역 이름으로도 찾을 수 있게 옛 이름 칸을 덧붙인 스냅샷을 돌려준다(받은 것은 바꾸지 않는다).
 * 예: withOldNames({zones:{'서해중부북쪽안쪽먼바다':{tier:'advisory'}}}).zones['서해중부안쪽먼바다'] → {tier:'advisory'}
 * 왜: 안드로이드 기기 안에 든 도형(android/app/src/main/assets/warn_zones.geojson)은 분할 전 44구역이다. 앱이 완전히 꺼진 상태에서는
 *   네이티브(LocationAlertDecider)가 그 도형으로 「내 구역 이름」을 정해 스냅샷에서 찾는데, 스냅샷에는 새 이름만 있어 「특보 없음」으로 끝났다.
 * 사용자 확정 2026-12-06(원문): 「서버에서 옛 이름도 함께 보내기: 앱 업데이트 없이 바로 됩니다. 다만 옛 구역이 둘로 나뉜 곳은 한쪽에만 특보가 있어도
 *   옛 구역 전체에 알림이 갑니다(조금 넓게 알림) 진행하고, 나머지는 추후과제로 남겨두자」
 * 규칙: 옛 이름 칸 = 그 옛 구역에서 갈라진 새 구역들 가운데 **가장 높은 단계**의 칸. 단계가 같으면 발효 중인 쪽, 그것도 같으면 발효 시각이 이른 쪽
 *   (_betterForOld — 없으면: 한쪽이 이미 발효 중인데 옛 도형 단말이 「발효 예정」이라는 약한 문구를 받는다, 독립 검토 2026-12-06 재현). 예측 문구(forecast)는 싣지 않는다 —
 *   두 구역 중 어느 쪽 예측인지 옛 구역으로는 말할 수 없고, 전 해역 특보 때 이미 4096B 한도를 넘나드는 데이터를 더 키우지 않으려고(단말은 없으면 예측 줄을 생략한다).
 *   같은 이름이 이미 있으면(전환 전 제주처럼 그 이름이 지금 구역인 때) 건드리지 않는다.
 * ⚠안 다루는 것(추후과제): 남해동부 — 옛 「남해동부안쪽먼바다」 도형은 새 「남해동부중간먼바다」까지 덮는데 이름이 새 안쪽 구역과 같아 덧붙일 옛 이름이 없다
 *   (옛 도형으로 중간 구역에 있는 단말은 안쪽 구역의 특보로 판정된다). 앱에 새 도형을 넣어야 풀린다.
 * @param {{zones:Object}} snapshot buildSnapshot 결과  @returns {{zones:Object}}
 * [연계] ← dispatchWake(이 파일) / → config/zone_split.oldNamesOf · 단말 LocationAlertDecider.lookupZone(Java)·location_alert_runtime.decideAlert(JS — 이름으로만 찾아 남는 칸은 무해)
 */
function withOldNames(snapshot) {
    const zones = (snapshot && snapshot.zones) || {};
    const oldNamesOf = require('../config/zone_split').oldNamesOf;
    const add = {};
    for (const z of Object.keys(zones)) {
        for (const o of oldNamesOf(z)) {
            if (zones[o]) continue;
            if (add[o] && !_betterForOld(zones[z], add[o])) continue;
            add[o] = Object.assign({}, zones[z]); delete add[o].forecast;
        }
    }
    return Object.keys(add).length ? { zones: Object.assign({}, zones, add) } : snapshot;
}

/**
 * 옛 이름 칸의 대표로 a 가 b 보다 나은가 — 단계 높은 쪽 → 같으면 발효 중인 쪽 → 같으면 발효 시각이 이른 쪽. 다 같으면 false(먼저 든 것을 둔다).
 * 예: _betterForOld({tier:'advisory'}, {tier:'advisory', event:'publish', efTime:'2026.12.07 09:00'}) → true (발효 중이 발효 예정을 이긴다)
 * @param {{tier:string, event?:string, efTime?:string}} a  @param {{tier:string, event?:string, efTime?:string}} b  @returns {boolean}
 * [연계] ← withOldNames(이 파일). event 가 없으면 발효 중이다(buildSnapshot 이 'active' 는 싣지 않는다). 모르는 단계는 0 으로 친다.
 */
function _betterForOld(a, b) {
    const rank = (RANK[a.tier] || 0) - (RANK[b.tier] || 0);
    if (rank) return rank > 0;
    const active = (x) => (!x.event || x.event === 'active');
    if (active(a) !== active(b)) return active(a);
    return !!(a.efTime && b.efTime && a.efTime < b.efTime);
}

function buildDataMessage(snapshot) {
    const snapStr = JSON.stringify(snapshot);
    const data = {
        type: 'location_alert_wake',
        v: '1',
        snapshot: snapStr,
    };
    return {
        data,
        android: { priority: 'high' },
    };
}

/** 기본 전송: firebase-admin 데이터 메시지(멀티캐스트, 토큰 ≤500개씩). firebase 미구성/실패는 흡수.
 *  항상 숫자 successCount 를 돌려준다(미구성·예외 = 0). 로그는 여기서 찍지 않는다(dispatchWake 요약 1줄). */
async function _defaultSendFn(tokens, message) {
    try {
        const { getAdmin } = require('./firebase_admin_lazy');
        const admin = getAdmin();
        if (!admin || !admin.apps || admin.apps.length === 0) {
            return { ok: false, reason: 'no_admin', successCount: 0, failureCount: 0, errorCodes: {} };
        }
        return await require('./fcm_multicast_chunked').sendMulticastChunked(admin.messaging(), tokens, message);
    } catch (e) {
        console.error('[LocationAlertDispatch] send 실패:', e && e.message);
        return { ok: false, reason: e && e.message, successCount: 0, failureCount: tokens.length, errorCodes: { send_threw: tokens.length } };
    }
}

/**
 * 활성 특보 → 동의 단말에 깨우는 신호 전송.
 * @param activeWarnings 위 buildSnapshot 입력 형식
 * @param opts { sendFn, getConsents, now } (테스트 주입용)
 */
async function dispatchWake(activeWarnings, opts = {}) {
    // [점검 모드] 관리자가 "푸시 알림 차단"을 켠 점검 중에는 위치기반 깨우기도 보내지 않는다
    //   — 특보 푸시(push_sender)·태풍(typhoon_notifier)과 같은 규칙(사용자 확정 2026-09-10).
    //   종전엔 이 경로만 점검 설정을 안 봐서 점검 중에도 나갔다. 테스트는 opts.isPushBlocked 로 주입.
    const isPushBlocked = opts.isPushBlocked || (() => require('../push_sender').isPushBlocked());
    if (isPushBlocked()) return { sent: 0, targets: 0, reason: 'push_blocked_maintenance' };
    const snapshot = buildSnapshot(activeWarnings, opts.now);
    if (!snapshot.zones || Object.keys(snapshot.zones).length === 0) {
        return { sent: 0, targets: 0, reason: 'no_active_zones' };
    }
    const getConsents = opts.getConsents || (() => require('./location_alert_store').getTargetConsents()); // 노출 범위로 거른 대상(2026-11-19)
    const tokens = selectTargetTokens(getConsents());
    if (tokens.length === 0) return { sent: 0, targets: 0, reason: 'no_targets' };

    const sendFn = opts.sendFn || _defaultSendFn;
    let message = buildDataMessage(withOldNames(snapshot));   // 옛 이름 칸은 보내는 데이터에만 — 지문(dispatchOnLatest)·이력은 snapshot 그대로
    // 옛 이름 칸 때문에 4096B 한도를 넘게 되면(안 붙이면 안 넘는 때만) 붙이지 않는다. 없으면: 덧붙인 150~290B 가 한도를 넘겨 발송 전체가 실패하는
    //   구간이 생긴다(독립 검토 2026-12-06 실측: 특보 구역 33개일 때 4,039B → 4,192B). 안 붙여도 넘는 때는 종전대로 그대로 보낸다(구역은 빼지 않는다).
    if (_dataBytes(message.data) > _FCM_DATA_LIMIT_BYTES) {
        const plain = buildDataMessage(snapshot);
        if (_dataBytes(plain.data) <= _FCM_DATA_LIMIT_BYTES) message = plain;
    }
    const result = await sendFn(tokens, message);
    // [2026-10-15] 실제 성공 수만 센다 — 결과에 숫자 successCount 가 없으면(예외·미구성) 0.
    //   종전엔 tokens.length 로 채워 "못 보냈는데 보낸 것처럼" 이력이 남을 수 있었다.
    const successCount = (result && Number.isFinite(result.successCount)) ? result.successCount : 0;
    const failureCount = (result && Number.isFinite(result.failureCount)) ? result.failureCount : (tokens.length - successCount);
    _logSendSummary(tokens.length, result, message, snapshot, successCount);
    // 발송 이력 + 누적 집계 기록(관리자 '실시간 특보 알림 관리'). 테스트는 opts.record===false 로 생략.
    //   opts.recordFailure===false(dispatchOnLatest 가 같은 상황의 재시도 때 넘김)면 성공 0 이력은 생략 —
    //   매 주기 0건 이력이 쌓이지 않게. opts.recordHistory 는 테스트 주입용.
    if (opts.record !== false && (successCount > 0 || opts.recordFailure !== false)) {
        (opts.recordHistory || recordHistory)(snapshot, successCount);
    }
    // sent = 실제 성공 수(종전: 대상 수). dispatchOnLatest 는 sent>0 일 때만 지문을 저장한다.
    return { sent: successCount, targets: tokens.length, failed: failureCount, snapshot, result };
}

/** 발송 1회 = 로그 1줄. 대상·성공·실패·실패코드(코드별 건수)·데이터 크기. 토큰 값은 남기지 않는다.
 *  [연계] ← dispatchWake / → fcm_multicast_chunked.formatSendSummary */
function _logSendSummary(targets, result, message, snapshot, successCount) {
    try {
        const summary = require('./fcm_multicast_chunked').formatSendSummary(targets, result);
        const zoneCount = Object.keys((snapshot && snapshot.zones) || {}).length;
        const bytes = _dataBytes(message && message.data);
        let size = ' · 데이터 ' + bytes + 'B(구역 ' + zoneCount + '개)';
        if (bytes > _FCM_DATA_LIMIT_BYTES) size += ' ⚠FCM 4096B 한도 초과 — 구역은 빼지 않고 그대로 보냄(BUG A 방지)';
        else if (bytes > _FCM_DATA_WARN_BYTES) size += ' ⚠4096B 한도 근접';
        const line = '[LocationAlertDispatch] 발송 결과 — ' + summary + size
            + (successCount > 0 ? '' : ' · 성공 0 → 지문 미저장, 다음 주기에 재시도');
        if (successCount > 0) console.log(line); else console.warn(line);
    } catch (_) { /* 로그 문자열 조립 실패는 발송 결과에 영향 없다 — 발송·이력은 이미 처리됐다 */ }
}

/**
 * weather_alerts 트리 → 활성 특보 레코드 추출.
 * 실제 구조(empty_tree.json/report_alert_processor 확인): 지역별 중첩 트리.
 *   말단 구역 노드(키=구역명)에 current(발효중)·upcoming(예비/발표예정)이 **객체 또는 null**.
 *   필드: wrnTp(종류 예:'풍랑'), wrnLvl(등급 '주의보'|'경보'|'예비'), tmEf(발효시각·범위형 포함), tmCc(해제예정).
 *   children(연안/평수 자식)도 동일 형태 — 함께 순회하되 device는 메인 구역명만 매칭.
 * ★디스크의 weather_alerts.json 은 맨 위가 `{ updatedAt, …, previous, current }` 감싸개다
 *   (services/weather_alerts_tree.js writeTrees — 통보문 기준 bulletin_live 가 쓴다). 예전엔 감싸개째 순회해 'current' 키를
 *   말단 필드로 건너뛰고 **previous(직전 주기) 트리만** 읽었다 → 위치 알림이 약 2주기(약 2분) 전
 *   상황으로 나갔다(2026-10-15 독립 리뷰 발견·재현, 사용자 「진행」). 감싸개면 current 트리만 본다.
 * 예: extractActiveWarnings({previous:{…}, current:{'남해':{'남해동부먼바다':{current:{wrnLvl:'경보'}}}}})
 *     → [{zone:'남해동부먼바다', level:'경보', event:'active', …}]
 */
function extractActiveWarnings(tree) {
    if (tree && typeof tree === 'object' && 'previous' in tree && 'current' in tree) tree = tree.current;
    const out = [];
    const LEAF_KEYS = ['current', 'upcoming', 'history', 'children', 'missingCount'];
    function emit(zoneName, node) {
        const cur = node.current;
        if (cur && typeof cur === 'object') {
            out.push({
                zone: zoneName, warnType: cur.wrnTp || '풍랑', level: cur.wrnLvl || '주의보',
                event: 'active', efTime: cur.tmEf || null, ynTime: cur.tmCc || null,
            });
        }
        const up = node.upcoming;
        if (up && typeof up === 'object') {
            out.push({
                zone: zoneName, warnType: up.wrnTp || '풍랑', level: up.wrnLvl || '예비',
                event: 'publish', efTime: up.tmEf || null, ynTime: up.tmCc || null,
            });
        }
    }
    function walk(node, keyName) {
        if (!node || typeof node !== 'object') return;
        const isZoneNode = ('current' in node) || ('upcoming' in node) || ('history' in node);
        if (isZoneNode && keyName) emit(keyName, node);
        // children 맵(자식 구역)
        if (node.children && typeof node.children === 'object') {
            for (const k of Object.keys(node.children)) walk(node.children[k], k);
        }
        // 그 외 지역 하위 키 재귀(말단 필드 제외)
        for (const k of Object.keys(node)) {
            if (LEAF_KEYS.includes(k)) continue;
            const v = node[k];
            if (v && typeof v === 'object') walk(v, k);
        }
    }
    walk(tree, null);
    return out;
}

// 변화 감지용 — 직전 발송 스냅샷 시그니처(구역:tier:event). 같은 상황이면 재발송/이력 폭주 방지.
const _SIG_FILE = path.join(__dirname, '..', 'data', 'location_alert_last_sig.json');
function _signatureOf(snapshot) {
    const zones = (snapshot && snapshot.zones) || {};
    // event 는 'active' 일 때 스냅샷에서 생략된다 → 기본값을 채워 종전 지문 문자열과 똑같이 만든다
    //   (안 그러면 배포 직후 지문이 달라져 같은 상황을 한 번 더 보낸다).
    return Object.keys(zones).sort().map((z) => z + ':' + zones[z].tier + ':' + (zones[z].event || 'active')).join('|');
}
function _readLastSig() {
    try { return (JSON.parse(fs.readFileSync(_SIG_FILE, 'utf8')) || {}).sig || ''; } catch (_) { return ''; }
}
function _writeLastSig(sig) {
    try { fs.mkdirSync(path.dirname(_SIG_FILE), { recursive: true }); fs.writeFileSync(_SIG_FILE, JSON.stringify({ sig, at: new Date().toISOString() })); } catch (_) { /* 마지막 지문 기록은 중복 발송을 줄이려는 것이다 — 못 써도 발송 자체는 정상으로 진행한다 */ }
}

// 성공 0으로 끝난 상황의 지문(프로세스 메모리). 같은 상황 재시도가 계속 실패해도 0건 이력은 1번만 남긴다.
//   서버를 다시 켜면 비워진다 → 재시작 직후 첫 실패에 0건 이력이 1건 더 남을 수 있다(단순함 우선).
let _lastFailedSig = null;

/** 디스크의 weather_alerts.json 을 읽어 dispatchWake 수행. 크롤러 hook에서 호출(가드됨).
 *  ★지금은 발송 스위치가 꺼져 있어 { sent: 0, reason: 'disabled' } 만 돌려준다(파일 머리말 「발송 스위치」).
 *  변화 감지: 직전과 동일한 활성 특보 상황이면 재발송하지 않는다(매 주기 중복 방지).
 *  [2026-10-15] 성공 0이면 지문을 저장하지 않는다 → 다음 크롤러 주기(1분)에 다시 보낸다.
 *  opts.tree / readLastSig / writeLastSig 는 테스트 주입용(저장소 data 파일을 건드리지 않게). */
async function dispatchOnLatest(opts = {}) {
    // [발송 스위치 2026-12-14] 기본 꺼짐 — 환경값 LOCATION_ALERT_DISPATCH=on 일 때만 보낸다(opts.enabled 는 테스트 주입용).
    //   없으면: 쓰지 않는 기능이 특보가 바뀔 때마다 발송을 시도하고, 전원 실패하면 1분마다 다시 시도한다(2026-12-14 운영 로그).
    const enabled = opts.enabled !== undefined ? !!opts.enabled : process.env.LOCATION_ALERT_DISPATCH === 'on';
    if (!enabled) return { sent: 0, reason: 'disabled' };
    let tree = null;
    if (opts.tree !== undefined) tree = opts.tree;
    else {
        try { tree = JSON.parse(fs.readFileSync(_WEATHER_ALERTS_FILE, 'utf8')); }
        catch (_) { return { sent: 0, reason: 'no_alerts_file' }; }
    }
    const readLastSig = opts.readLastSig || _readLastSig;
    const writeLastSig = opts.writeLastSig || _writeLastSig;
    const active = extractActiveWarnings(tree);
    const sig = _signatureOf(buildSnapshot(active));
    if (sig === readLastSig()) return { sent: 0, reason: 'unchanged' };
    const res = await dispatchWake(active, Object.assign({}, opts, { recordFailure: sig !== _lastFailedSig }));
    // 실제 1건 이상 성공했거나 활성 0건으로 정리됐을 때만 시그니처 갱신. no_targets(동의자 없음)·
    //   성공 0(전원 실패·예외·firebase 미구성)은 갱신하지 않아 다음 주기에 다시 보낸다.
    if ((res && res.sent > 0) || sig === '') { writeLastSig(sig); _lastFailedSig = null; }
    else if (res && res.targets > 0) _lastFailedSig = sig;
    return res;
}

module.exports = {
    buildSnapshot, withOldNames, selectTargetTokens, buildDataMessage,
    dispatchWake, extractActiveWarnings, dispatchOnLatest,
};
