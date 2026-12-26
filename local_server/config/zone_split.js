'use strict';
/**
 * ============================================================================
 * 파일명: local_server/config/zone_split.js
 * 역할  : 기상청 해상 특보구역 개편(2026-11-26)의 「언제부터·무엇이 무엇으로」를 한 군데에 둔다.
 *         「제주도남쪽바깥먼바다」 1개가 동경 126°17'40" 선을 경계로
 *         「제주도남서쪽바깥먼바다」(서쪽)·「제주도남동쪽바깥먼바다」(동쪽) 2개로 나뉜다(구역 44 → 45).
 *         ★지금은 **늘 적용**이다 — 운영 서버가 2026-11-25 에 전환을 마쳤고(관리자 알림 전달까지 확인), 「전환을 기다리는 장치」는 2026-12-14 에 걷어냈다
 *           (상태 파일 data/zone_split_state.json · 전환 감지 observe/activate · ZONE_SPLIT_FORCE·ZONE_SPLIT_AT · GET /api/zone-split · 관리자 전환 알림).
 *           사용자 2026-12-14(원문): 「과거 전환되기 전 준비단계에서 만든 것으로 현재는 모두 반영 되었으니 이제 코드 내부에서 삭제해도될것같은데」 「전체를 정리하자」
 *           걷어낸 까닭 하나 더: 상태 파일이 사라지면(볼륨 사고·새 환경) 옛 1구역으로 되돌아가던 길이 없어진다.
 *         아래 2026-11-22·24 의 「언제 전환하나」 확정 사항은 **지난 기록**이다(그때 그렇게 전환했다).
 * 사용자 확정 2026-11-22(원문):
 *   「위 내용은 모두 26일자부터 자동 적용될 수 있도록 설계해야해. 당장 오늘부터 위처럼 작동하도록 만드는게 아니라.」
 *   「제주도남쪽바깥먼바다는 이제 제주도남서쪽바깥먼바다와 제주도남동쪽바깥먼바다로 구분되고 이 두구역 모두 해당되는 경우에서는
 *     제주도남쪽바깥먼바다라고 칭하면 두구역 모두 해당되는 것으로 보아야 함.」
 *   「제주도먼바다라고 표현하는 경우에도 … 총 4구역이 모두 포함」 · 「제주도전해상의 경우 앞바다와 위 제주도먼바다 모든 해역이 모두 포함」
 *   「푸시는 26일부터는 보내지 말것. 인덱스 페이지 메인화면과, 특보구역(해양종합정보탭에서) 대해서만 표출」 — 이 두 구역(옛 이름 포함)에만 해당, 다른 구역 푸시는 정상.
 *   「26일부터는 … 통보문 mmis가 아닌 통보문 기준으로 표출」 — 이 두 구역만. 나머지는 MMIS.
 * 사용자 확정 2026-11-24(원문) — 전환을 시각이 아니라 MMIS 가 새 구역을 쓰기 시작하는 때로, 특보는 MMIS 로, 푸시도 연다:
 *   「특보도 mmis로 바꾸어서 보자. 푸시도 열고 기상버튼 등 해당버튼은 회색으로 비활성화상태로 두자.」 「부이버튼은 활성화해줘」
 *   「기존 남쪽바깥먼바다 구독자는 해당 2개해역을 그대로 이어받아 푸시받을수있도록」
 *   「특보가 살아있는 동안에는 그 해역에 대해서 특보 정보를 바꿀 수가 없다고 했거든 … 실질적으로 남서쪽, 남동쪽 바깥 먼바다로 전환돼서
 *     MMIS에서 표출하는 그 시점에 그걸 인식해서 UI를 변경하고, 그 시점에 그 남서쪽과 남동쪽으로 나눠서 특보를 보내고자 하는 거야.」
 *   「전환시점을 mmis에서 새로운 구역 신호줄때와 내일 남쪽바깥먼바다에 특보가 없을때 1개로 나누어서 하는건 어때」
 *   기상청 회신(사용자 전달 2026-11-24): 옛 S1324020 폐지 · 남동쪽 S1324120 · 남서쪽 S1324220 · 예보코드 남서쪽 12B10421 · 남동쪽 12B10422.
 *   ※ 2026-11-22 의 「이 두 구역은 통보문 기준 표출·푸시 차단」은 위 지시로 대체됐다(코드에서 걷어냄).
 * [옛 이름·옛 코드가 와도] MMIS 가 옛 코드(S1324020)로 특보를 주거나 통보문이 옛 이름으로 적으면 그 특보 = 새 두 구역 모두의 특보로 읽는다
 *   (marine_warning_crawler._foldOldSplitZone · 이 파일 splitNames). 이 규칙은 남긴다 — 「전환 대기」가 아니라 「옛 이름 읽기」다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 없음
 *  - 나를 쓰는 곳  : marine_warning_crawler(구역 뼈대·옛 코드 접기) ·
 *                   analysis/bulletin_survey/lifecycle_check(통보문 해역 해석) · config/zone_group_map(묶음 사전) ·
 *                   services/push_helpers(구독 계층) · routes/weather(/api/warn-zones 분할본) · 검사 test_zone_split
 *  - 화면 쪽 짝    : client/js/core/zone_split.js (같은 이름 — 둘을 함께 고친다)
 *  - 저장·환경변수 : 없음(2026-12-14 걷어냄 — 운영 볼륨에 남은 data/zone_split_state.json 과 ZONE_SPLIT_* 값은 이제 아무도 읽지 않는다)
 * [2차 개편 — 2026-11-28 반영] 서해중부 먼바다 2 → 4 · 남해동부 먼바다 2 → 3 (기상청 2026-11-26 시행)
 *   MMIS 가 이미 새 코드로 특보를 준다(2026-11-28 실측: 서해중부 새 4코드 풍랑주의보 00:00 발표 — 우리 표에 없어 버려지고 있었다).
 *   그래서 1차(제주)가 처음에 그랬던 것과 달리 「전환 대기」가 없었다 — 이 파일의 SPLIT2_* 는 늘 적용된다(제주도 2026-12-14 부터 같다).
 *   · 서해중부안쪽먼바다(S1252010 폐지) → 서해중부북쪽안쪽먼바다(S1252110)·서해중부남쪽안쪽먼바다(S1252210)
 *   · 서해중부바깥먼바다(S1252020 폐지) → 서해중부북쪽바깥먼바다(S1252120)·서해중부남쪽바깥먼바다(S1252220)
 *   · 남해동부안쪽먼바다(S1312010 폐지) → 남해동부안쪽먼바다(S1312030, 이름 그대로·넓이 줄어듦)·남해동부중간먼바다(S1312040)
 *     ★이름이 그대로라 「옛 이름 = 둘」 규칙을 이름에 걸 수 없다(새로 고른 사람이 「안쪽만」을 골라도 중간이 따라붙는다).
 *       그래서 옛 구독만 이어받는다: 서버는 새 앱 표시(zoneSchema:2)가 없는 구독(legacyExpand), 화면은 기기마다 한 번만(client zone_split.js).
 *   사용자 확정 2026-11-28(원문): 「바로시작」「이어받기 그대로」「전남광주 이름 변경」
 *     「우리가 제주도 남쪽 바깥 먼바다를 분할하면서 했던 과정을 모두 거쳐야 된다는 거야. 면밀히 살펴가지고 오류가 없도록 해줘.」
 *   ※ 전남 앞바다 5곳의 「전남광주…」 개명(코드 그대로)은 화면에 보이는 이름만 바꾼다(DISPLAY_RENAME) — 내부 이름·구독 열쇠는 그대로.
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const OLD = '제주도남쪽바깥먼바다';
const NEW_WEST = '제주도남서쪽바깥먼바다';
const NEW_EAST = '제주도남동쪽바깥먼바다';
const NEW = [NEW_WEST, NEW_EAST];
// 기상청 회신(2026-11-24): 옛 코드는 폐지, 새 코드 둘. MMIS 코드표(marine_warning_crawler.MMIS_CODE_TO_NAME)와 같다.
const OLD_CODE = 'S1324020';
const NEW_CODES = { S1324220: NEW_WEST, S1324120: NEW_EAST };
// ── 2차 개편(늘 적용 — 파일 머리 [2차 개편]) ──
const SPLIT2 = {
    '서해중부안쪽먼바다': ['서해중부북쪽안쪽먼바다', '서해중부남쪽안쪽먼바다'],
    '서해중부바깥먼바다': ['서해중부북쪽바깥먼바다', '서해중부남쪽바깥먼바다'],
};
// 폐지된 옛 남해동부안쪽(S1312010) 코드로 온 특보만 이 이름표로 읽는다(새 코드 S1312030 은 이름이 같은 「남해동부안쪽먼바다」) — 옛 넓이 = 안쪽+중간.
const OLD_INNER_SE = '남해동부안쪽먼바다(옛구역)';
SPLIT2[OLD_INNER_SE] = ['남해동부안쪽먼바다', '남해동부중간먼바다'];
const SPLIT2_NEW_CODES = {
    S1252110: '서해중부북쪽안쪽먼바다', S1252120: '서해중부북쪽바깥먼바다',
    S1252210: '서해중부남쪽안쪽먼바다', S1252220: '서해중부남쪽바깥먼바다',
    S1312030: '남해동부안쪽먼바다', S1312040: '남해동부중간먼바다',
};
const SPLIT2_OLD_CODES = { S1252010: '서해중부안쪽먼바다', S1252020: '서해중부바깥먼바다', S1312010: OLD_INNER_SE };
// 「수정 진행 중」 카드(해구기상·윈디·종합정보 회색, 시정·평균 「-」) — 넓이가 바뀐 구역 전부(이름이 같은 남해동부안쪽 포함)
//   2026-12-05 비움 — 시정 칸 매핑·윈디·대표 해구·지도 이동 좌표를 새 경계로 채웠다(화면 짝 client/js/core/zone_split.js 와 같게).
//   (비우기 전: ['서해중부북쪽안쪽먼바다', '서해중부북쪽바깥먼바다', '서해중부남쪽안쪽먼바다', '서해중부남쪽바깥먼바다', '남해동부안쪽먼바다', '남해동부중간먼바다'])
const SPLIT2_PENDING = [];
// 옛 앱이 저장한 구독의 이어받기(이름이 그대로인 구역만 — 사라진 이름은 SPLIT2 가 늘 바꾼다)
const SPLIT2_LEGACY = { '남해동부안쪽먼바다': ['남해동부안쪽먼바다', '남해동부중간먼바다'] };
// 화면에 보이는 이름만 바꾼다(코드 S1231300 등 그대로 — 기상청이 「전남」→「전남광주」로 이름만 바꿨다. 2026-11-28 MMIS 실측)
const DISPLAY_RENAME = {
    '전남북부서해앞바다': '전남광주북부서해앞바다', '전남중부서해앞바다': '전남광주중부서해앞바다',
    '전남남부서해앞바다': '전남광주남부서해앞바다', '전남서부남해앞바다': '전남광주서부남해앞바다',
    '전남동부남해앞바다': '전남광주동부남해앞바다',
};
// 표에 「자기 칸」으로 있는 이름만 본다 — 일반 객체라 'constructor'·'__proto__' 같은 이름이 오면 Object 의 것이 잡힌다.
//   없으면: 누구나 부를 수 있는 /api/subscribe 에 그런 이름 하나만 올라와도 발송 묶음 전체가 예외로 멈춘다(독립 검토 2026-11-28 재현).
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');

/**
 * 구역 이름 목록에서 옛 이름을 새 두 이름으로 바꾼다(순서 유지·중복 없음).
 * 예: splitNames(['제주도남쪽바깥먼바다', '제주도남동쪽안쪽먼바다']) → ['제주도남서쪽바깥먼바다', '제주도남동쪽바깥먼바다', '제주도남동쪽안쪽먼바다']
 * @param {Iterable<string>} names
 *     2차 개편: splitNames(['서해중부안쪽먼바다']) → ['서해중부북쪽안쪽먼바다', '서해중부남쪽안쪽먼바다']
 * @returns {string[]} 바꿀 이름이 없으면 그대로(복사본)
 * [연계] ← lifecycle_check.expand · zone_group_map · push_helpers — 「제주도남쪽바깥먼바다 = 두 구역 모두」를 한 규칙으로
 */
function splitNames(names) {
    const list = [...names];
    const out = [];
    for (const n of list) for (const x of (n === OLD ? NEW : (own(SPLIT2, n) ? SPLIT2[n] : [n]))) if (!out.includes(x)) out.push(x);
    return out;
}

/**
 * 옛 이름인가 — 새 이름들로 바뀌는 이름(제주 「제주도남쪽바깥먼바다」 + 2차 개편).
 * 예: isOldName('서해중부안쪽먼바다') → true · isOldName('남해동부안쪽먼바다') → false(이름이 그대로다)
 * @param {string} name
 * @returns {boolean}
 * [연계] ← lifecycle_check.expand · 검사
 */
function isOldName(name) { return name === OLD || own(SPLIT2, name); }

/**
 * 이 새 구역을 덮던 옛 이름들 — 통보문·MMIS 가 아직 옛 이름으로 적은 줄도 이 구역 것으로 읽으려고.
 * 예: oldNamesOf('서해중부북쪽안쪽먼바다') → ['서해중부안쪽먼바다'] · oldNamesOf('제주도남서쪽바깥먼바다') → ['제주도남쪽바깥먼바다'] · 그 밖 → []
 * @param {string} name
 * @returns {string[]}
 * [연계] ← routes/weather.js(📋 통보문 팝업) · services/bulletin_cancel_scanner.matchesZone
 */
function oldNamesOf(name) {
    const out = [];
    if (NEW.includes(name)) out.push(OLD);
    for (const [o, list] of Object.entries(SPLIT2)) if (o !== OLD_INNER_SE && list.includes(name) && !out.includes(o)) out.push(o);
    return out;
}

/** 「수정 진행 중」 카드인가 — SPLIT2_PENDING 에 든 구역(2026-12-05 부터 비어 늘 false · 제주 두 구역 조건도 걷어냄). 예: isPendingZone('남해동부중간먼바다') → false [연계] ← 검사(화면 짝은 client zone_split.isPending) */
function isPendingZone(name) { return SPLIT2_PENDING.includes(name); }

/** 화면에 보일 이름(전남 → 전남광주 개명). 예: displayName('전남북부서해앞바다') → '전남광주북부서해앞바다' · 그 밖은 그대로 [연계] ← 푸시 문구(push_sender) · 검사 */
function displayName(name) { return own(DISPLAY_RENAME, name) ? DISPLAY_RENAME[name] : name; }
//   글 안의 「전남광주…앞바다」(새 이름) → 내부 이름(「전남…앞바다」). 글자 사이 띄어쓰기는 있어도 된다. 줄바꿈은 건너지 않는다(두 줄을 한 줄로 합치지 않게).
const _SHOWN_RE = Object.entries(DISPLAY_RENAME).map(([inner, shown]) => [new RegExp(shown.split('').join('[ \\t]*'), 'g'), inner]);
/**
 * 글 안에 든 새 표시 이름을 내부 이름으로 바꾼다 — 통보문·참고사항이 옛 이름으로 쓰든 새 이름으로 쓰든 같은 해역으로 읽히게.
 * 예: innerText('전남광주북부서해앞바다(평수구역 제외)') → '전남북부서해앞바다(평수구역 제외)' · innerText('전남북부서해앞바다') → 그대로 · innerText('전남광주통합시(영암)') → 그대로(육상 이름)
 * 왜: 내부 이름·구독 열쇠는 옛 꼴(「전남북부서해앞바다」)이다. 2026-11-30 현재 기상청 통보문도 바다 이름은 옛 꼴로 쓰지만(11-28 뒤 14건 확인),
 *     통보문이 새 꼴(「전남광주북부서해앞바다」)을 쓰기 시작하면 해역 풀이(lifecycle_check.expand)가 못 읽어 그 해역 특보가 통째로 빠진다
 *     — 통보문 기준으로 운영 중이라 화면·푸시에서 사라진다. 사용자 2026-11-30 「옛이름이건 현 이름이건 어느것이 나와도 적용되게」.
 * @param {string} text  @returns {string}
 * [연계] ← analysis/bulletin_survey/lifecycle_check.expand · services/bulletin_ai_trial(resolveZones·namedParents) · services/bulletin_escalation(해역 이름 풀기)
 */
function innerText(text) { let s = String(text == null ? '' : text); for (const [re, inner] of _SHOWN_RE) s = s.replace(re, inner); return s; }

/**
 * 한 구독자의 구역 목록 — 옛 앱이 저장한 구독이면 이름이 그대로인 개편 구역을 새 넓이만큼 넓힌다(사용자 「이어받기 그대로」).
 *   「남해동부안쪽먼바다」만 해당(옛 넓이 = 지금 안쪽 + 중간). 옛 앱 구독 = 새 앱 표시(zoneSchema:2 — client/capacitor-plugins.js 가 보낸다)가 없는 구독.
 *   새 앱이 저장한 구독은 고른 그대로 둔다(안쪽만 고른 사람에게 중간을 붙이지 않는다). 처음엔 「개편 코드가 켜진 시각」으로 갈랐는데,
 *   배포 순간 열려 있던 옛 화면이 다시 구독하면 시각이 새로워져 중간이 빠졌다 → 앱이 직접 알리는 표시로 바꿨다(독립 검토 2026-11-28).
 * 예: legacyExpand({zones:['남해동부안쪽먼바다']}) → ['남해동부안쪽먼바다','남해동부중간먼바다']
 *     legacyExpand({zones:['남해동부안쪽먼바다'], zoneSchema: 2}) → ['남해동부안쪽먼바다']
 * @param {{zones?: string[], zoneSchema?: number}} sub 구독 한 줄(routes/push.js SUBS_FILE)
 * @returns {string[]}
 * [연계] ← routes/push.js(발송 대상 고르기·구독자 통계) — expandToMinorZones 에 넘기기 전에
 */
function legacyExpand(sub) {
    const zones = (sub && Array.isArray(sub.zones)) ? sub.zones : [];
    if (!zones.length || (sub && sub.zoneSchema >= 2)) return zones;
    const out = [];
    for (const z of zones) for (const x of (own(SPLIT2_LEGACY, z) ? SPLIT2_LEGACY[z] : [z])) if (!out.includes(x)) out.push(x);
    return out;
}

module.exports = { OLD, NEW, NEW_WEST, NEW_EAST, OLD_CODE, NEW_CODES, splitNames,
    SPLIT2, SPLIT2_NEW_CODES, SPLIT2_OLD_CODES, SPLIT2_PENDING, SPLIT2_LEGACY, OLD_INNER_SE, DISPLAY_RENAME,
    isOldName, oldNamesOf, isPendingZone, displayName, innerText, legacyExpand };
