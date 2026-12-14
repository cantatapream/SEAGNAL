/**
 * bulletin_admin_decide.js — 통보문 「관리자 확인 필요」 건을 관리자가 보고, 결정해, 특보현황에 반영하게 한다.
 *
 * 무엇을 하나(초보자용):
 *   참고사항 AI 해석이 「관리자 확인 필요」로 넘긴 건을 목록으로 만들고, 건마다 통보문 원문과 관련 구역의 생애주기 표를 보여 준다.
 *   관리자가 구역·조치·일시를 고르면 미리보기(구역별 지금 → 반영 뒤, 나갈 푸시)를 만들고, [반영]하면 그 결정을 파일에 쌓는다.
 *   쌓인 결정은 통보문 기준 계산(bulletin_status.compute)이 「결정한 시각에 들어온 통보문」처럼 차례에 끼워 읽는다 — 그 뒤에 온 통보문이 이긴다.
 *   푸시는 따로 보내지 않는다. 결정이 상태를 바꾸면 다음 분에 bulletin_live 가 평소대로 차이를 보고 보낸다.
 *
 * 사용자 확정(원문): 2026-11-30 「관리자가 판단하여 결정한 경우 그 결정을 반영할 수 있는 기능이 디자인되어야함」
 *   「해역을 선택하고 해제, 발효 등 선택할 수 있도록, 일자, 시간은 통보문 내용에 적혀있는것을 선택하도록 목록화하고 … 그 외라면 시간을 직접 선택」
 *   2026-12-01 「4-2」(조치는 처음부터 전부) · 「5-1」(푸시 없이는 뺌) · 「6-3」(시간대·정확한 시각 둘 다) · 「7-1」(없는 특보 새로 만들기는 안 넣음).
 *   설계: services/bulletin_admin_decide.design.md
 *
 * [연계]
 *  - 사용 파일     : services/bulletin_status.js(compute·msKor·itemTimes·parseYebiList·read) · bulletin_ai_live.js(entries·candidates) · bulletin_watch.js(bulletins) ·
 *                    bulletin_push.js(diffToGroups·timeKey) · push_helpers.js(generateMessage) · bulletin_ai_trial.js(namedParents) · admin_push.js(sendAdminPush) ·
 *                    analysis/bulletin_survey/lifecycle_check.js(PARENTS·childrenOf) · office_zones.json
 *  - 서버 API      : routes/bulletin_watch.js GET /api/admin/bulletin-decide/list · GET …/item · POST …/preview · POST …/apply · POST …/dismiss · POST …/undo (관리자 토큰만)
 *  - 저장          : data/bulletin_admin_decisions.json(쌓기만 한다 — 결정 · 되돌림 · 반영 안 함 · 알림 기록)
 *  - 호출처        : services/bulletin_status.run(active) · services/bulletin_live.js(recomputeAt — active) · scheduler.js(notifyNew) · routes/bulletin_watch.js
 *  - 검사          : scripts/test_bulletin_admin_decide.js
 *
 * [로드 순서] 서버 모듈 — bulletin_status.run · routes/bulletin_watch.js 가 require.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const LC = require('../analysis/bulletin_survey/lifecycle_check');

const FILE = path.join(__dirname, '..', 'data', 'bulletin_admin_decisions.json');
const AUTO = ['예비취소', '해제예고변경', '해제예고연장', '정확해제시각'];   // 결정 대상 = 자동 반영 종류(사용자 2026-11-30 「이 것은 네 권장대로」) — 그 밖(안내 등)은 「참고」로 접어 둔다
const ACTIONS = ['예비취소', '해제', '해제예고', '발효시각', '발표취소'];
// 「해제예고」를 시간대로 고를 때의 여덟 칸 — 이름 = 통보문 [내용] 칸의 「해제 예고:」 글자 그대로, 값 = 그 시간대가 끝나는 시.
//   사용자 2026-12-11 「1, 2 권장대로」: 통보문 3년 치(2024~2026) 해제 예고 5,197줄이 전부 이 3시간 여덟 가지였다(design.md §11.8).
//   종전에는 6시간 네 칸(「밤(18시~24시)」)이라 통보문이 쓰는 꼴(「밤(21시~24시)」)을 고를 수 없었다. 화면(admin_bulletin_decide.js BANDS)과 이름이 같아야 한다 — test_bulletin_decide_ui 가 지킨다.
const BANDS = { '새벽(00시~03시)': 3, '새벽(03시~06시)': 6, '아침(06시~09시)': 9, '오전(09시~12시)': 12, '낮(12시~15시)': 15, '늦은 오후(15시~18시)': 18, '저녁(18시~21시)': 21, '밤(21시~24시)': 24 };
const FAR_MS = 10 * 86400e3;       // 고른 일시가 이보다 멀면 거절 — 없으면: 날짜를 잘못 골라 열흘 넘게 뒤의 「해제」가 전원에게 나간다(달 없는 「D일」 글자도 가까운 앞날로만 읽힌다)
const NOTIFY_TRIES = 3;            // 관리자 푸시를 못 보냈을 때 다시 해 보는 횟수(1분 간격) — 없으면: 기기 등록이 잠깐 비었을 때 생긴 건은 영영 알림이 없다
const PAST_MS = 60e3;              // 「지금」으로 고른 값이 화면에서 서버까지 오는 틈 — 이보다 더 지난 일시는 거절
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
const KST = (s) => Date.parse(String(s).slice(0, 19).replace(' ', 'T') + '+09:00');
const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const parentOf = (x) => (LC.PARENTS.has(x) ? x : [...LC.PARENTS].find((p) => LC.childrenOf(p).includes(x)));
const SECTIONS = { 6: [['t2', '해당 구역'], ['t3', '발효 시각'], ['t4', '내용'], ['t6', '특보 발효현황'], ['t7', '예비특보 발효현황'], ['other', '참고사항']], 7: [['t4', '예비특보 현황'], ['other', '참고사항']] };

const DAY_WORDS = { 오늘: 0, 내일: 1, 모레: 2, 글피: 3, 그글피: 4 };
const PERIOD_WORDS = ['늦은오후', '새벽', '아침', '오전', '낮', '오후', '저녁', '밤'];   // 통보문 [내용] 칸의 「해제 예고:」에 22개월 동안 나온 낱말 7 + 「오후」. 「늦은오후」를 「오후」보다 먼저 본다

/**
 * 해제 예고 글자에서 「며칠 · 몇 시~몇 시 · 시간대 낱말」을 꺼낸다. 그 셋 말고 **글자가 하나라도 남으면 null**(같다고 보지 않는다).
 * 예: whenOf('8일 새벽(03시~06시)') → { day:8, hours:'3-6', word:'새벽' }
 *     whenOf('8일 새벽(03~06시)')   → { day:8, hours:'3-6', word:'새벽' }      ← 참고사항이 흔히 쓰는 짧은 꼴
 *     whenOf('내일 밤(21~24시)', 12월 7일 16시) → { day:8, hours:'21-24', word:'밤' }   ← 날짜 없이 적은 꼴은 통보문 입력 날로 센다
 *     whenOf('내일(29일) 새벽', …)   → { day:29, hours:null, word:'새벽' }      ← 숫자 날짜가 있으면 그것을 쓴다
 *     whenOf('11월 30일 늦은 오후', 2024-11-29 16시) → { day:30, hours:null, word:'늦은오후' } · whenOf('7일(목) 오전(09~12시)', 2024-11-05 16시) → { day:7, hours:'9-12', word:'오전' }
 *       ← 날에 붙은 달·요일은 **그 통보문 무렵의 실제 달력과 맞을 때만** 뗀다(사용자 2026-12-11 「추천대로 하자」 — design §11.11).
 *         통보문 입력 날부터 처음 오는 「D일」의 달·요일과 견준다(12월 20일 통보문의 「1월 8일」은 맞고, 12월 7일 통보문의 「1월 8일」은 안 맞는다 — 처음 오는 8일은 12월 8일).
 *         안 맞거나, 함께 적힌 오늘·내일·모레가 그 날이 아니거나, 입력 시각을 모르면 종전대로 null.
 *         없으면: 3년 치 참고사항의 해제 예고 문장 83개 재현에서 앱과 같은 시각인데 이 꼴이라 「결정 대기」 + 관리자 푸시가 된 것이 8건이었다.
 * null 이 되는 것(독립 검토 2026-12-08 이 재현 — 전부 「같다」로 잘못 접히던 꼴):
 *   · 날이 둘(「8일 밤에서 9일」「내일부터 모레까지」) · 시간대 낱말이 둘(「새벽에서 오전」) · 시 범위가 둘
 *   · 남는 글자 — 정확한 시각(「오후(15시)」「15:00」) · 꼬리말(「새벽 이후」「새벽부터」「새벽까지」) · 달력과 안 맞는 달·요일(12월 초의 「1월 8일」 · 목요일이 아닌 「7일(목)」)
 *   · 날짜 없는 「오늘·내일」인데 통보문 입력이 23:50~00:59 — 없으면: 자정에 발표되는 통보문은 「오늘」을 전날 기준으로도 당일 기준으로도 적어
 *     (22개월 통보문의 「오늘·내일(N일)」 59회 가운데 입력 날 기준 34 · 아님 25 — 그 밖 시간은 646회 가운데 643회가 입력 날 기준)
 *     한쪽으로 세면 실제로 바뀐 해제 예고가 「이미 반영됨」으로 접혀 관리자 알림이 안 간다.
 * @param {string} text  @param {number} [baseMs] 그 통보문의 입력 시각(「오늘·내일」을 날짜로 바꿀 때만 쓴다)
 * @returns {{day:number, hours:string|null, word:string|null}|null}
 * [연계] ← sameWhen(이 파일)
 */
function whenOf(text, baseMs) {
    const s = norm(text), REL = /그글피|글피|모레|내일|오늘/g, RANGE = /\((\d{1,2})시?~(\d{1,2})시\)/g;
    const days = [...new Set([...s.matchAll(/(\d{1,2})일/g)].map((m) => +m[1]))], rels = s.match(REL) || [];
    if (days.length > 1 || rels.length > 1) return null;
    let day = days.length ? days[0] : null;
    if (day == null) {
        if (!rels.length || !(baseMs > 0)) return null;
        const t = new Date(baseMs + 9 * 3600e3), min = t.getUTCHours() * 60 + t.getUTCMinutes();
        if (min < 60 || min >= 23 * 60 + 50) return null;   // 자정 발표 무렵 — 「오늘」이 어느 날인지 정할 수 없다(위 주석)
        day = new Date(baseMs + 9 * 3600e3 + DAY_WORDS[rels[0]] * 86400e3).getUTCDate();
    }
    const ranges = [...s.matchAll(RANGE)];
    if (ranges.length > 1) return null;
    let left = s.replace(RANGE, '');
    // 날에 붙은 달(「11월30일」)·요일(「7일(목)」) — 실제 달력과 맞을 때만 뗀다. 안 맞으면 그 글자가 남아 아래에서 null 이 된다.
    //   달력 날짜 = 통보문 입력 날부터 처음 오는 「D일」(해제 예고는 앞날이다 — 어제부터 찾으면 12월 2일 통보문의 「12월 1일」이 맞는 것으로 읽힌다).
    //   「모레(12월 1일)」처럼 오늘·내일·모레가 함께 있으면 그 날도 같아야 한다(독립 검토 2026-12-11: 달·요일만 맞으면 「모레(11월 30일(일))」(모레는 5일)이 같다고 접혔다).
    const mons = [...new Set([...s.matchAll(/(?<!\d)(\d{1,2})월\d{1,2}일/g)].map((m) => +m[1]))], wds = [...new Set([...s.matchAll(/\d{1,2}일\(([월화수목금토일])\)/g)].map((m) => m[1]))];
    if ((mons.length || wds.length) && days.length && baseMs > 0 && mons.length <= 1 && wds.length <= 1) {
        const at = (k) => new Date(baseMs + 9 * 3600e3 + k * 86400e3); let d = null; for (let k = 0; k <= 31 && !d; k++) if (at(k).getUTCDate() === day) d = at(k);
        const relOk = !rels.length || at(DAY_WORDS[rels[0]]).toISOString().slice(0, 10) === (d && d.toISOString().slice(0, 10));
        if (d && relOk && (!mons.length || d.getUTCMonth() + 1 === mons[0]) && (!wds.length || '일월화수목금토'[d.getUTCDay()] === wds[0])) left = left.replace(/(?<!\d)\d{1,2}월(?=\d{1,2}일)/g, '').replace(/(\d{1,2}일)\([월화수목금토일]\)/g, '$1');
    }
    left = left.replace(/\(\d{1,2}일\)|\d{1,2}일/g, '').replace(REL, ''); const words = [];
    for (const p of PERIOD_WORDS) if (left.includes(p)) { words.push(p); left = left.split(p).join(''); }
    if (words.length > 1 || left) return null;
    return { day, hours: ranges.length ? `${+ranges[0][1]}-${+ranges[0][2] === 0 ? 24 : +ranges[0][2]}` : null, word: words[0] || null };
}

/**
 * 지금 화면의 해제 예고(clr)와 AI 가 읽은 「바뀐 시각」이 같은 시간대인가 — 글자 꼴이 달라도 날·시가 같으면 같다.
 * 예: sameWhen('8일 새벽(03시~06시)', '8일 새벽(03~06시)', ms) → true(사용자 2026-12-08 부산청 제12-20호 — 종전: 글자가 달라 「결정 대기」 + 관리자 푸시)
 *     sameWhen('8일 밤(21시~24시)', '내일 밤(21~24시)', 12월 7일 16시) → true · sameWhen('29일 새벽(03시~06시)', '내일(29일) 새벽', …) → true
 *     sameWhen('8일 새벽(00시~06시)', '8일 새벽(03~06시)', ms) → false(시가 다르다) · sameWhen('8일 오후(12시~18시)', '8일 오후(15시)', ms) → false(정확한 시각)
 * 규칙: 날이 같고 ①AI 글자에 시 범위가 있으면 화면의 범위와 같다 ②없으면 시간대 낱말이 같다(「내일(29일) 새벽」). 화면 쪽에 범위가 없고 AI 쪽에만 있으면 같다고 보지 않는다.
 * 어느 한쪽이라도 읽지 못하면(whenOf 가 null) 같다고 보지 않는다 — 그 건은 종전대로 관리자에게 간다.
 * @param {string} clr 화면 상태의 해제 예고 글자  @param {string} text AI 가 읽은 시간_후  @param {number} baseMs 그 통보문 입력 시각
 * @returns {boolean}
 * [연계] ← sameClr(이 파일 — 「이미 반영됨」 판정 · 화면 비교 칸) · test_bulletin_admin_decide
 */
function sameWhen(clr, text, baseMs) {
    const a = whenOf(clr), b = whenOf(text, baseMs);
    if (!a || !b || a.day !== b.day) return false;
    if (b.hours) return a.hours === b.hours;
    return !!b.word && a.word === b.word;
}

/**
 * 「오늘(11일) 13시」「13시 10분」「29일 06시 40분」처럼 **정확한 시각만** 적은 글자를 실제 시각(ms)으로 바꾼다. 그 밖의 글자가 하나라도 있으면 null.
 * 사용자 2026-12-11 「이거 제대로 반영된건가?」(강원청 제12-30호): 참고사항 「오늘(11일) 13시에 해제」와 앱의 「2026년 12월 11일 13시 00분」이 같은 시각인데
 *   글자가 달라 「다름」으로 알렸다(push.timeKey 는 두 글자를 서로 다른 열쇠로 만들고, whenOf 는 정확한 시각을 읽지 않는다).
 * 예: exactMs('오늘(11일) 13시', 12월 11일 11:02) → 12월 11일 13:00 · exactMs('13시 10분', 12월 11일 11:02) → 12월 11일 13:10
 *     exactMs('29일 06시 40분', 10월 29일 06:44) → 10월 29일 06:40(입력 몇 분 앞) · exactMs('11일 밤', …) → null · exactMs('13시경', …) → null
 * 읽는 법(통보문 3년 치 2024~2026 의 「N시를 기해 해제」 93구절이 전부 이 세 꼴 — design.md §11.9):
 *   · 숫자 날짜(「11일」「오늘(11일)」「12월 11일」)가 있으면 입력 날의 하루 앞 ~ 열흘 뒤 가운데 그 날짜인 날(한 달은 28일 이상이라 하나뿐이다).
 *   · 「오늘·내일·모레」만 있으면 입력 날에서 센다 — 입력이 23:50~00:59 면 null(whenOf 와 같은 까닭: 자정 무렵의 「오늘」은 어느 날인지 정할 수 없다).
 *   · 날짜가 없으면(「13시」) 입력 1시간 앞 ~ 23시간 뒤 가운데 그 시·분인 때. 없으면: 날짜 없는 「13시」가 다른 날 13시와도 같다고 읽힌다
 *     (3년 치 해제 항목 3,137개의 해제 시각은 전부 입력 11분 앞 ~ 4시간 1분 뒤였다 — 통보문이 해제 시각 몇 분 뒤에 입력되는 일이 119번).
 * @param {string} text  @param {number} baseMs 그 통보문의 입력 시각  @returns {number|null}
 * [연계] ← sameClr(이 파일) · test_bulletin_admin_decide
 */
function exactMs(text, baseMs) {
    const m = /^(?:(오늘|내일|모레)(?:\((\d{1,2})일\))?|(?:(\d{1,2})월)?(\d{1,2})일(?:\([월화수목금토일]\))?)?(\d{1,2})시(?:(\d{1,2})분)?$/.exec(norm(text));
    if (!m || !(baseMs > 0)) return null;
    const h = +m[5], mi = +(m[6] || 0), D = m[2] || m[4]; if (h > 24 || mi > 59) return null;
    const kst = (ms) => new Date(ms + 9 * 3600e3), at = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h - 9, mi);
    if (D) {
        for (let k = -1; k <= 10; k++) { const d = kst(baseMs + k * 86400e3); if (d.getUTCDate() === +D && (!m[3] || d.getUTCMonth() + 1 === +m[3])) return at(d); }
        return null;
    }
    if (m[1]) { const t = kst(baseMs), min = t.getUTCHours() * 60 + t.getUTCMinutes(); return min < 60 || min >= 23 * 60 + 50 ? null : at(kst(baseMs + DAY_WORDS[m[1]] * 86400e3)); }
    const t = at(kst(baseMs)); return t < baseMs - 3600e3 ? t + 86400e3 : t;
}

let _oz = null;
const officeZones = () => (_oz = _oz || JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'office_zones.json'), 'utf8')));

/**
 * 결정 기능을 만든다. 검사에서는 파일·관찰기·AI 기록·시계·관리자 푸시를 바꿔 끼운다.
 * 예: createDecide({ file:'/tmp/d.json', watch:{ bulletins:() => [] }, ai:{ entries:() => [], candidates:() => [] }, now:() => 0 }).items() → []
 * @returns {{active, items, detail, preview, apply, dismiss, undo, notifyNew, head}}
 * [연계] ← module.exports(실제) · test_bulletin_admin_decide
 */
function createDecide({ file = FILE, watch = require('./bulletin_watch'), ai = require('./bulletin_ai_live'), status = require('./bulletin_status'), push = require('./bulletin_push'),
    helpers = require('./push_helpers'), trial = require('./bulletin_ai_trial'), adminPush = (t, b, d) => require('./admin_push').sendAdminPush(t, b, d), now = () => Date.now() } = {}) {
    /** 기록 전부. 파일이 없으면 빈 것, **있는데 못 읽으면 던진다**(「결정 없음」으로 계산하면 모든 결정이 한꺼번에 풀린다). */
    const load = () => {
        if (!fs.existsSync(file)) return { records: [] };
        let j; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error('관리자 결정 파일을 읽지 못했다(' + file + '): ' + (e && e.message)); }
        if (!j || !Array.isArray(j.records)) throw new Error('관리자 결정 파일 꼴이 깨졌다: ' + file);
        return j;
    };
    const append = (rec) => { const j = load(); j.records.push(rec); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(j)); fs.renameSync(file + '.tmp', file); return rec; };

    /**
     * 그 시각에 살아 있는 결정(결정한 시각 ≤ ms 이고 그때까지 되돌리지 않은 것), 결정한 순서.
     * 예: active(Date.now()) → [{ id:'d1', at:1796…, office:'대전청', units:['천수만평수구역'], action:'예비취소' }]
     * @param {number} ms  @returns {Array<{id, at, office, units:string[], action, timeMs?, timeText?, key}>}
     * [연계] → bulletin_status.compute(decisions) ← bulletin_status.run · bulletin_live.recomputeAt
     */
    function active(ms) {
        const recs = load().records, undone = new Set(recs.filter((r) => r.type === 'undo' && r.at <= ms).map((r) => r.id));
        return recs.filter((r) => r.type === 'decide' && r.at <= ms && !undone.has(r.id)).sort((a, b) => a.at - b.at);
    }

    const keyOfEvent = (d, e) => d.code + ':' + sha([e.종류, e.해역표현, e.근거문장, e.시간_전 || '', e.시간_후 || ''].join('|')).slice(0, 10);   // 같은 문장에서 시각만 다른 사건 둘이 한 건으로 뭉치지 않게(독립 검토 2026-12-01)
    const bulletinOf = (d) => watch.bulletins().find((b) => b && b.code === d.code && b.result && b.result.tmIn === d.tmIn) || watch.bulletins().find((b) => b && b.code === d.code);
    /** 건과 관련된 단위 — 근거 문장·해역 표현에 이름이 나온 큰 해역과 딸린 구역. 못 찾으면 그 관서 해역 전부. */
    function relatedUnits(it) {
        const own = (officeZones()[it.office] || []).filter((p) => LC.PARENTS.has(p));
        let ps = [];
        try { ps = trial.namedParents(String(it.근거문장 || '') + '\n' + String(it.해역표현 || ''), it.office).filter((p) => own.includes(p)); } catch (e) { console.warn('[관리자 결정] 관련 해역 풀이 실패 — 그 관서 해역 전부로:', e && e.message); }
        const guess = ps.length > 0;
        return { guess, units: (guess ? ps : own).flatMap((p) => [p, ...LC.childrenOf(p)]) };
    }
    /**
     * 글에 적힌 바다 이름을 낱말마다 풀어 본다 — 큰 해역 이름 그대로뿐 아니라 묶음 이름·줄인 이름(「동해중부앞바다」「동해중부먼바다」)도.
     * 바다 낱말(앞바다·먼바다·해상·평수구역·연안바다)로 끝나는 낱말을 규칙 풀이(resolveZones)에 넣는다. 앞에 붙은 다른 글자는 한 글자씩 떼며 본다(bulletin_ai_live 의 구역 판독 검사와 같은 방법).
     * 예: seaNames('동해중부앞바다와 동해중부먼바다의 풍랑특보는 오늘(11일) 13시에 해제', '강원청')
     *     → { parents:['강원북부앞바다','강원중부앞바다','강원남부앞바다','동해중부안쪽먼바다','동해중부바깥먼바다'], unknown:[] }
     *     seaNames('동해남부남쪽해상의 풍랑특보는 …', '부산청') → { parents:[], unknown:['동해남부남쪽해상'] }   ← 바다 이름 같은데 풀지 못한 낱말
     * 「해상」「먼바다」처럼 바다 낱말만 있는 낱말(「해상 안전에 유의」)은 이름이 아니라 세지 않는다.
     * @param {string} text  @param {string} office  @returns {{parents:string[], unknown:string[]}}
     * [연계] ← items(it.outside — 문장이 자기 구역 밖의 바다도 말하는지)
     */
    function seaNames(text, office) {
        const parents = new Set(), unknown = [];
        for (const m of String(text || '').matchAll(/([가-힣·.]*)(앞바다|먼바다|전해상|해상|평수구역|연안바다)/g)) {
            if (!m[1]) continue;
            const tk = norm(m[0]); let z = null;
            for (let i = 0; i + 3 < tk.length && !(z && z.length); i++) { try { z = trial.resolveZones(tk.slice(i), { office }); } catch (e) { z = null; } }
            if (z && z.length) for (const x of z) parents.add(parentOf(x) || x); else unknown.push(tk);
        }
        return { parents: [...parents], unknown };
    }
    /** 단위의 지금 상태를 한 줄로. 예: '풍랑주의보 발효 중 · 해제 예정 30일 밤(21시~24시)' */
    function describe(z, ms) {
        if (!z) return '특보 없음';
        if (z.kind === 'yebi') return `${z.type} 예비특보 · ${z.tmEf || ''}`.trim();
        const head = `${z.type}${z.level} ` + (z.efMs > ms ? `발표(발효 예정 ${z.tmEf})` : '발효 중');
        return head + (z.clr ? ` · 해제 예정 ${z.clr}` : '') + (z.next ? ` · 다음 ${z.next.type}${z.next.level}(발효 예정 ${z.next.tmEf})` : '') + (z.upYebi ? ` · 다가오는 예비 ${z.upYebi.tmEf || ''}` : '') + (z.derived ? ' · 일부 해역만' : '');
    }
    /**
     * 이 건이 그 구역에서 아직 손댈 수 있는 상태가 남아 있나 — 예비취소는 예비(다가오는 예비 포함), 그 밖은 정식 특보.
     * 그 상태의 근거가 이 통보문보다 새것이면 새 통보문이 정리한 것이라 아니다.
     * 예: isLive({종류:'해제예고변경', inMs:100}, {kind:'formal', inMs:90}) → true · 구역 상태가 없으면 false
     * [연계] ← items(건 상태) · compareOf(화면 비교 칸)
     */
    const isLive = (it, z) => !!z && (it.종류 === '예비취소' ? (z.kind === 'yebi' ? (z.inMs || 0) <= it.inMs : !!z.upYebi && (z.upYebi.inMs || 0) <= it.inMs) : (z.kind === 'formal' && (z.inMs || 0) <= it.inMs));
    /**
     * 그 구역의 지금 해제 예정이 통보문이 말한 시각(시간_후)과 같은가 — 같으면 앱은 이미 통보문대로다.
     * AI 가 「16일 밤」처럼 괄호 없이 적어도(통보문은 「16일 밤(18시~24시)」) · 글자 꼴만 다른 같은 시간대(「(03~06시)」「내일 밤(21~24시)」 — sameWhen, 2026-12-08)도 같다고 본다.
     * 앱이 정확한 해제 시각(z.relMs)을 쥐고 있고 AI 글자도 정확한 시각이면 실제 시각으로 견준다(「오늘(11일) 13시」 = 「2026년 12월 11일 13시 00분」 — exactMs, 2026-12-11).
     * 예비취소와 시각이 없는 건은 견줄 것이 없어 false.
     * [연계] ← items(「이미 반영됨」) · compareOf
     */
    const sameClr = (it, z) => it.종류 !== '예비취소' && !!it.시간_후 && (push.timeKey(z.clr) === push.timeKey(it.시간_후) || (norm(it.시간_후).length >= 3 && norm(z.clr).startsWith(norm(it.시간_후))) || sameWhen(z.clr, it.시간_후, it.inMs)
        || (z.relMs > 0 && exactMs(it.시간_후, it.inMs) === z.relMs));
    /**
     * 화면 맨 위 비교 칸의 자료 — 통보문이 말하는 것 · 구역별 지금 앱 상태 · 같은지.
     * 사용자 2026-12-08: 「지금 앱이 통보문 기준으로 어떻게 반영되어 있는데 지금 어떤 부분이 문제가 있다라고 나에게 이야기하는구나 라고 판단할 수 있잖아」
     * 예: compareOf({종류:'해제예고변경', 시간_후:'8일 새벽(03~06시)', units:['남해동부앞바다'], inMs}, zones, ms)
     *     → { says:'해제 예정 → 8일 새벽(03~06시)', was:null(바뀌기 전 시각 — AI 가 읽었을 때만), rows:[{ unit:'남해동부앞바다', now:'풍랑주의보 발효 중 · 해제 예정 8일 새벽(03시~06시)', same:true }], verdict:'same' }
     * rows[].same: true 같다 · false 다르다 · null 견줄 것이 없다(그 구역에 이 통보문으로 손댈 특보가 없다 — 건 상태 판정에서도 빠지는 구역).
     * rows[].other: true = 같은 통보문의 다른 건이 맡은 구역(it.others — claimOf) · 이 건은 견주지 않는다(same:null). 화면은 「다른 건」으로 적는다.
     * rows[].outside: true = 문장이 말하지 않은 구역(it.outside — items) · 견주지 않는다(same:null). 화면은 「견주지 않음」으로 적는다.
     * verdict: 'same' 견줄 구역이 있고 전부 같다(= 건 상태 「이미 반영됨」과 같은 조건) · 'diff' 다른 구역이 있다 · 'none' 견줄 구역이 없다 · 'unknown' 자동 반영 종류가 아니라 기계가 견주지 않는다.
     * @param {object} it 건  @param {object} zones 지금 구역 상태  @param {number} ms 지금  @returns {{says:string, was:string|null, rows:Array, verdict:string}}
     * [연계] ← detail → 화면 admin_bulletin_decide.js cmpHtml · renderFoot(같거나 견줄 것이 없으면 [조치 필요 없음] 버튼을 그리지 않는다)
     */
    function compareOf(it, zones, ms) {
        const says = it.종류 === '예비취소' ? '예비특보를 없앤다(취소)' : it.시간_후 ? `해제 예정 → ${it.시간_후}` : String(it.종류 || '');
        const oth = new Set(it.others || []), out = new Set(it.outside || []);
        const rows = it.units.map((u) => { const z = zones[u], lv = it.auto && !oth.has(u) && !out.has(u) && isLive(it, z); const row = { unit: u, now: describe(z, ms), same: lv ? sameClr(it, z) : null }; if (oth.has(u)) row.other = true; else if (out.has(u)) row.outside = true; return row; });
        const cmp = rows.filter((r) => r.same !== null);
        return { says, was: it.종류 !== '예비취소' && it.시간_후 && it.시간_전 ? it.시간_전 : null, rows, verdict: !it.auto ? 'unknown' : !cmp.length ? 'none' : cmp.every((r) => r.same) ? 'same' : 'diff' };
    }
    /** 그 단위에서 지금 고를 수 있는 조치. 예: 예비 → ['예비취소'] · 발효 중 → ['해제','해제예고'] */
    function allowed(z, ms) {
        if (!z || z.derived) return [];
        if (z.kind === 'yebi') return ['예비취소'];
        const a = z.efMs > ms ? ['발효시각', '발표취소', '해제예고'] : ['해제', '해제예고'];
        if (!(z.efMs > ms) && z.next && z.next.efMs > ms) a.push('발효시각', '발표취소');
        if (z.upYebi) a.push('예비취소');
        return a;
    }

    /**
     * 사건 하나가 「자기 것」으로 맡은 구역 — AI 구역 판독이 고른 구역, 없으면 규칙이 풀어 본 구역(큰 해역이면 딸린 구역까지). 풀지 못한 사건은 [].
     * 예: ownUnits({ zones:['경북북부앞바다'] }) → ['경북북부앞바다', '경북북부앞바다중연안바다']
     * [연계] ← items(suggest — 화면이 처음 체크해 둘 구역) · claimOf
     */
    const ownUnits = (e) => { const zp = e.구역판독 || {}; return [...new Set((Array.isArray(zp.units) && zp.units.length ? zp.units : (e.zones || []).flatMap((p) => (LC.PARENTS.has(p) ? [p, ...LC.childrenOf(p)] : [p]))).map(norm))]; };
    /** 견주는 것이 같은 종류끼리만 구역을 나눈다 — 예비취소는 예비특보를, 나머지 자동 반영 종류는 해제 예정 시각을 견준다. */
    const famOf = (k) => (k === '예비취소' ? 'yebi' : 'clr');
    /**
     * 같은 통보문의 다른 사건(형제)이 「이 구역은 내가 견준다」고 맡은 구역 — 그 사건이 **스스로 건이 되어 실제로 견주는** 구역만이다(자기 구역 ∩ 자기 관련 구역).
     *   사용자 2026-12-10: 「통보문 하나 안에 참고사항으로 3개가 들어가 있거든. … 지금 각각 연장하겠다고 나왔거든」 — 대구청 제12-31호 한 문장에 해역 셋·시각 셋.
     *   AI 는 해역마다 사건을 따로 냈는데(셋 다 검사 통과), 건마다 「문장에 나온 해역 전부」를 자기 시각 하나와 견줘 셋 다 「다름」 → 「⚠ 통보문 확인 필요」가 잘못 나갔다(앱은 이미 통보문대로였다).
     *   맡는 사건 = 자동 반영 종류이고 판정이 **「후보」(검사 통과)** 인 것만. 맡는 구역 = 검사를 통과한 구역(AI 구역 판독이 「통과」면 그 구역, 아니면 규칙이 푼 해역 + 딸린 구역).
     *   「확인필요」 사건은 맡지 않는다 — 그 사건의 구역(특히 검사에서 떨어진 AI 구역 판독)은 믿을 수 없다. 없으면: AI 가 한 사건을 빠뜨리고 다른 사건에 그 구역을 잘못 붙였는데
     *   앱의 옛 시각이 우연히 그 사건의 시각과 같으면 아무 건도 「결정 대기」가 되지 않는다(독립 검토 2026-12-10 재현). 확인필요 사건이 있으면 어차피 관리자에게 알림이 간다.
     *   자동 반영 종류가 아닌 사건(참고)도 맡지 않는다 — 건이 되어도 기계가 견주지 않는다.
     *   이미 덧씌워져 건이 되지 않는 사건(items 의 applied)은 **실제로 덧씌워진 구역만** 맡는다 — 덧씌워지지 않은 나머지 구역은 아무 건도 견주지 않게 되므로 넘기지 않는다.
     *   그래서: 관련 구역마다 「어느 건이 자기 시각과 견준다」 또는 「그 사건의 시각으로 이미 덧씌워졌다」 둘 중 하나가 늘 남는다.
     * 예: claimOf({ office:'대구청', ho:'제12-31호' }, { 종류:'해제예고연장', 판정:'후보', zones:['경북북부앞바다'], 근거문장:'…', 해역표현:'경북북부앞바다' }, st) → ['경북북부앞바다', '경북북부앞바다중연안바다']
     * @param {object} d 통보문 판독 한 건  @param {object} e 그 안의 사건  @param {object} st 지금 통보문 기준 상태(aiApplied)  @returns {string[]}
     * [연계] ← items(it.others)
     */
    function claimOf(d, e, st) {
        if (!AUTO.includes(e.종류) || e.판정 !== '후보') return [];
        const own = ownUnits((e.구역판독 || {}).결과 === '통과' ? e : { zones: e.zones }); if (!own.length) return [];
        const rel = relatedUnits({ office: d.office, 근거문장: e.근거문장, 해역표현: e.해역표현 }).units, mine = own.filter((u) => rel.includes(u));
        const hit = (st.aiApplied || []).filter((x) => x.office === d.office && x.ho === d.ho && x.종류 === e.종류 && (e.zones || []).some((u) => u === x.unit || parentOf(x.unit) === u));
        return hit.length ? mine.filter((u) => hit.some((x) => x.unit === u)) : mine;
    }

    /**
     * 확인 필요 건 목록(최신 먼저). state: '결정 대기' | '결정함' | '지나감' | '이미 반영됨' | '반영 안 함' | '참고'.
     * 예: items() → [{ key:'KTKO…:ab12cd34ef', office:'대전청', ho:'제11-6호', 종류:'예비취소', 근거문장:'…', 까닭:'…', state:'결정 대기', units:[…] }]
     * @returns {Array<object>}
     * [연계] ← routes/bulletin_watch GET /api/admin/bulletin-decide/list · notifyNew
     */
    function items() {
        const ms = now(), recs = load().records, st = status.read() || { zones: {} };
        const undone = new Set(recs.filter((r) => r.type === 'undo').map((r) => r.id));
        const out = [];
        for (const d of ai.entries()) {
            if (!d.ok) continue;
            let claims = null;   // 이 통보문의 사건마다 맡은 구역(claimOf) — 건이 하나라도 생길 때만 푼다
            (d.events || []).forEach((e, ei) => {
                //   「후보」(검사 통과)인데 실제로는 덧씌워지지 않은 사건도 건으로 본다 — 같은 통보문의 본문이 그 구역을 적고 있으면 규칙이 이겨 덧씌워지지 않는데,
                //   그대로 두면 관리자 목록에도 없어 아무 데도 안 보인다(독립 검토 2026-12-01). 덧씌워졌거나 이미 그 상태면 아래 판정에서 「지나감·이미 반영됨」으로 접힌다.
                const applied = e.판정 === '후보' && (st.aiApplied || []).some((x) => x.office === d.office && x.ho === d.ho && x.종류 === e.종류 && (e.zones || []).some((u) => u === x.unit || parentOf(x.unit) === u));
                if (e.판정 !== '확인필요' && !(e.판정 === '후보' && !applied)) return;
                const it = { key: keyOfEvent(d, e), code: d.code, office: d.office, rpt: d.rpt, ho: d.ho, tmIn: d.tmIn, inMs: d.inMs, 종류: e.종류, 해역표현: e.해역표현, 시간_전: e.시간_전 || null, 시간_후: e.시간_후 || null, 근거문장: e.근거문장, 까닭: e.판정 === '후보' ? '검사는 통과했으나 덧씌워지지 않았다(그 구역의 근거가 같은 통보문이거나 더 새 통보문이다)' : e.까닭, auto: AUTO.includes(e.종류) };
                const rel = relatedUnits(it); it.units = rel.units; it.guess = rel.guess;
                //   suggest = 화면이 처음에 체크해 둘 구역 — AI 구역 판독이 고른 구역, 없으면 규칙이 풀어 본 구역(큰 해역이면 딸린 구역까지). 관련 구역 밖의 것은 뺀다. 없으면 빈 것(관리자가 직접 고른다).
                it.suggest = ownUnits(e).filter((u) => it.units.includes(u)); it.zoneAi = (e.구역판독 || {}).결과 || null;
                //   others = 같은 통보문의 다른 사건이 맡아 견주는 구역(이 건 자신이 맡은 구역은 빼지 않는다) — 이 건은 그 구역을 자기 시각과 견주지 않는다(claimOf 머리말).
                //   이 건이 자기 구역을 하나도 못 풀었으면(suggest 가 빈 것) 종전대로 전부 견준다 — 어느 구역 이야기인지 모르는 건이 조용히 「지나감」으로 접히지 않게.
                //   units(관리자가 고를 수 있는 구역)는 줄이지 않는다 — 판정에서만 뺀다.
                if (it.auto && it.suggest.length) {
                    claims = claims || d.events.map((x) => ({ fam: famOf(x.종류), units: claimOf(d, x, st) }));
                    const taken = new Set(claims.filter((c, j) => j !== ei && c.fam === famOf(e.종류)).flatMap((c) => c.units));
                    it.others = it.units.filter((u) => taken.has(u) && !it.suggest.includes(u));
                } else it.others = [];
                //   outside = 문장이 말하지 않은 구역 — 근거 문장에서 큰 해역 이름을 못 찾아 units 가 관서 전부로 넓어졌는데(rel.guess 가 false) 이 사건은 자기 구역을 풀었을 때, 그 밖의 구역.
                //   사용자 2026-12-11(강원청 제12-30호): 「동해중부앞바다의 풍랑특보는 오늘(11일) 13시에 해제」 — 묶음 이름이라 namedParents 가 못 찾아 먼바다 다섯 곳(해제 예정 12일 밤)까지 「다름」으로 나왔다.
                //   검사를 통과한 사건(판정 「후보」)만이다 — 「확인필요」 사건의 구역은 믿지 않는다(claimOf 머리말과 같은 까닭). 구역도 claimOf 와 같이 고른다(AI 구역 판독은 「통과」일 때만).
                //   units 는 줄이지 않는다(관리자는 계속 고를 수 있고, 화면 비교 칸에 「견주지 않음」으로 보인다) — 판정에서만 뺀다.
                //   문장이 자기 구역 밖의 바다도 말하면 빼지 않는다(종전대로 관서 전부) — 문장·해역 표현에 적힌 바다 이름(seaNames — 묶음 이름 포함)이 전부 자기 구역 안이고, 풀지 못한 바다 낱말이 없을 때만 뺀다.
                //   없으면: 「동해중부앞바다와 동해중부먼바다의 풍랑특보는 13시에 해제」에서 AI 가 앞바다만 사건으로 내면 먼바다(앱은 12일 밤)가 조용히 「이미 반영됨」이 된다(독립 검토 2026-12-11 재현).
                //   그래도 남는 것: 바다 이름 없이 다른 해역을 가리키는 글(「그 밖의 해역」)은 알아보지 못한다.
                let trusted = !rel.guess && it.auto && e.판정 === '후보' ? ownUnits((e.구역판독 || {}).결과 === '통과' ? e : { zones: e.zones }).filter((u) => it.units.includes(u)) : [];
                if (trusted.length) { const sea = seaNames(String(it.근거문장 || '') + '\n' + String(it.해역표현 || ''), it.office); if (sea.unknown.length || sea.parents.some((p) => it.units.includes(p) && !trusted.includes(p))) trusted = []; }
                it.outside = trusted.length ? it.units.filter((u) => !trusted.includes(u)) : [];
                const mine = recs.filter((r) => r.key === it.key);
                const dec = mine.filter((r) => r.type === 'decide' && !undone.has(r.id)).pop();
                if (dec) { it.state = '결정함'; it.decision = { id: dec.id, at: dec.at, action: dec.action, units: dec.units, timeMs: dec.timeMs || null, timeText: dec.timeText || null, applied: (st.adminApplied || []).filter((x) => x.id === dec.id) }; }
                else if (mine.some((r) => r.type === 'dismiss')) it.state = '반영 안 함';
                else if (!it.auto) it.state = '참고';
                else {
                    // 이 건이 아직 손댈 수 있는 상태가 남아 있나 — 예비취소는 예비(다가오는 예비 포함), 그 밖은 정식 특보. 그 상태의 근거가 이 통보문보다 새것이면 새 통보문이 정리한 것이다.
                    const live = it.units.filter((u) => !it.others.includes(u) && !it.outside.includes(u)).map((u) => st.zones[u]).filter((z) => isLive(it, z));
                    if (!live.length) it.state = '지나감';
                    else if (live.every((z) => sameClr(it, z))) it.state = '이미 반영됨';
                    else it.state = '결정 대기';
                }
                it.notified = mine.filter((r) => r.type === 'notified').pop() || null;
                it.notifyTries = mine.filter((r) => r.type === 'notifyTry').length;
                out.push(it);
            });
        }
        return out.sort((a, b) => (b.inMs || 0) - (a.inMs || 0));
    }

    /** 목록 머리 — 마지막 점검이 언제·어떻게 끝났나(조용한 것과 멈춘 것을 가른다). [연계] ← routes list */
    function head() {
        const ents = ai.entries(), st = status.read();
        const lastAt = ents.map((d) => d.at).filter(Boolean).sort().pop() || null;
        const failed = ents.filter((d) => !d.ok).map((d) => ({ office: d.office, ho: d.ho, tmIn: d.tmIn, tries: d.tries || 0, error: d.error || '' }));
        let notifyFailed = 0; try { notifyFailed = items().filter((x) => x.state === '결정 대기' && ((x.notified && /못 보냄/.test(x.notified.result)) || (!x.notified && x.notifyTries > 0))).length; } catch (e) { console.warn('[관리자 결정] 알림 실패 수를 못 셈:', e && e.message); }
        return { now: now(), notifyFailed, aiLastAt: lastAt, aiRead: ents.filter((d) => d.ok).length, aiFailed: failed, aiOff: ai.enabled === false, statusAt: st ? st.updatedAt : null, listsOkMs: st ? st.listsOkMs || 0 : 0, stale: !st || !(now() - (st.listsOkMs || 0) < status.STALE_MS) };
    }

    /** 통보문 글에서 그 단위를 말하는 줄. [연계] ← detail */
    function linesFor(b, u) {
        const p = parentOf(u), short = u === p ? null : norm(u).replace(norm(p) + '중', ''), out = [];
        //   짧은 이름이 그 관서에서 하나뿐일 때만 그 이름만으로 줄을 잡는다 — 「연안바다」「평수구역」처럼 흔한 이름은 다른 큰 해역의 줄이 딸려 온다(독립 검토 2026-12-01)
        const sibs = (officeZones()[b.office] || []).flatMap((x) => LC.childrenOf(x).map((k) => norm(k).replace(norm(x) + '중', '')));
        const lone = !!short && sibs.filter((x) => x === short).length === 1;
        for (const [k, label] of SECTIONS[b.rpt] || []) for (const l of LC.lines(b.result[k])) { const n = norm(require('../config/zone_split').innerText(l)); if (n.includes(norm(p)) || (lone && n.includes(short))) out.push(`[${label}] ${l.trim()}`); }
        return out;
    }
    /** 그 통보문까지만 넣고 다시 계산한 상태(결정·AI 후보는 넣지 않는다 — 통보문만으로 읽은 상태). */
    const stateAt = (() => { const memo = new Map(); return (ms) => { if (!memo.has(ms)) memo.set(ms, status.compute(watch.bulletins().filter((b) => b && b.result && KST(b.result.tmIn) <= ms), ms + 1, [], []).zones); return memo.get(ms); }; })();

    /** 그 통보문에서 읽은 일시(고를 수 있는 목록). exact = 정확한 시각(ms 있음) · text = 통보문 글자 그대로. */
    function timesOf(b, it) {
        const out = [], r = b.result, seen = new Set();
        const add = (o) => { if (o.ms && o.ms < now() - PAST_MS) return;   // 이미 지난 정확한 시각은 고를 수 없다(서버가 거절한다) — 목록에 올리지 않는다
            const k = (o.ms || '') + '|' + norm(o.text); if (!seen.has(k)) { seen.add(k); out.push(o); } };
        if (b.rpt === '6') { const { ef, clr } = status.itemTimes(r); for (const [n, t] of Object.entries(ef)) add({ ms: t.ms, text: t.text, from: `발효 시각 칸 (${n})` }); for (const [n, t] of Object.entries(clr)) add({ text: t, from: `내용 칸 (${n}) 해제 예고` }); }
        else for (const e of status.parseYebiList(r.t4, r.tmFc)) add({ text: e.tmEf, from: `예비특보 현황 — ${e.unit}` });
        if (it.시간_후) add({ text: it.시간_후, from: 'AI 가 읽은 「바뀐 시각」' });
        if (it.시간_전) add({ text: it.시간_전, from: 'AI 가 읽은 「바뀌기 전 시각」' });
        return out;
    }

    /**
     * 건 하나의 화면 자료 — 통보문 원문 · 관련 구역별 지금 상태·고를 수 있는 조치·생애주기 표 · 고를 수 있는 일시.
     * 예: detail('KTKO…:ab12') → { item, sections:[{label,text}], units:[{unit, now:'…', actions:[…], rows:[{time, ho, act, lines, state, mine}]}], times:[…] }
     * @param {string} key  @returns {object|null}
     * [연계] ← routes GET /api/admin/bulletin-decide/item
     */
    function detail(key) {
        const it = items().find((x) => x.key === key); if (!it) return null;
        const ms = now(), st = status.read() || { zones: {}, trails: {} }, all = watch.bulletins().filter((b) => b && b.result);
        const b = bulletinOf(it);
        const find = (e) => all.find((x) => x.rpt === e.rpt && x.office === e.office && x.result.t1Title === e.ho && KST(x.result.tmIn) === e.inMs);
        const units = it.units.map((u) => {
            const z = st.zones[u], trail = ((st.trails || {})[u] || {}).list || [];
            let src = trail.map((e) => ({ b: find(e), act: e.act })).filter((x) => x.b);
            //   지금 특보가 없는 구역은 발자취가 없다 — 보관 중인 같은 관서 통보문 가운데 이 구역을 말한 최근 것 여섯
            if (!src.length) src = all.filter((x) => x.office === it.office && linesFor(x, u).length).sort((x, y) => KST(y.result.tmIn) - KST(x.result.tmIn)).slice(0, 6).reverse().map((x) => ({ b: x, act: '' }));
            if (b && !src.some((x) => x.b.code === b.code && x.b.result.tmIn === b.result.tmIn)) src.push({ b, act: '' });
            const rows = src.sort((x, y) => KST(x.b.result.tmIn) - KST(y.b.result.tmIn)).map(({ b: x, act }) => { const t = KST(x.result.tmIn); return { time: String(x.result.tmIn).slice(0, 16), office: x.office, ho: (x.rpt === '7' ? '예비 ' : '특보 ') + x.result.t1Title, act, lines: linesFor(x, u), state: describe(stateAt(t)[u], t + 1), mine: !!b && x.code === b.code && x.result.tmIn === b.result.tmIn }; });
            return { unit: u, parent: parentOf(u), isParent: LC.PARENTS.has(u), now: describe(z, ms), actions: allowed(z, ms), rows };
        });
        return { item: it, sections: b ? (SECTIONS[b.rpt] || []).map(([k, label]) => ({ label, text: LC.lines(b.result[k]).join('\n') })).filter((x) => x.text) : [], units, compare: compareOf(it, st.zones, ms), times: b ? timesOf(b, it) : [], bands: Object.keys(BANDS), nowMs: ms };
    }

    /** 고른 내용 검사 → 결정 꼴. 틀리면 { error }. */
    function build(p, ms) {
        const it = items().find((x) => x.key === (p && p.key)); if (!it) return { error: '그 건을 찾을 수 없습니다(통보문이 바뀌었을 수 있습니다). 목록을 다시 불러오세요.' };
        if (!ACTIONS.includes(p.action)) return { error: '조치를 고르세요.' };
        const units = [...new Set((Array.isArray(p.units) ? p.units : []).map(String))];
        if (!units.length) return { error: '해역을 하나 이상 고르세요.' };
        const own = (officeZones()[it.office] || []).filter((x) => LC.PARENTS.has(x) && !require('../config/zone_split').isOldName(x)).flatMap((x) => [x, ...LC.childrenOf(x)]);
        if (!units.every((u) => own.includes(u))) return { error: '그 관서의 지금 해역이 아닌 것이 들어 있습니다.' };
        const d = { type: 'decide', key: it.key, office: it.office, units, action: p.action, basis: { code: it.code, ho: it.ho, inMs: it.inMs } };
        const tm = p.timeMs == null || p.timeMs === '' ? null : Number(p.timeMs);
        if (tm != null && (!Number.isFinite(tm) || tm < ms - PAST_MS || tm > ms + FAR_MS)) return { error: '일시가 이미 지났거나 열흘보다 멉니다. 다시 고르세요.' };
        if (p.action === '해제') { if (tm != null) d.timeMs = tm; }
        else if (p.action === '발효시각') { if (tm == null) return { error: '발효 시각을 고르세요.' }; d.timeMs = tm; }
        else if (p.action === '해제예고') {
            if (tm != null) d.timeText = status.msKor(tm);
            else if (p.band) {   // 시간대로 고름 — 날짜(YYYY-MM-DD) + BANDS 의 여덟 이름 가운데 하나(그 밖 이름 — 옛 「밤」·「constructor」 — 은 거절)
                const m = String(p.band.date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), name = String(p.band.name || ''), endH = Object.prototype.hasOwnProperty.call(BANDS, name) ? BANDS[name] : 0;
                if (!m || !endH) return { error: '날짜와 시간대를 고르세요.' };
                const day = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00+09:00`);
                //   없는 날짜(12-32 · 02-31)는 거절 — 날짜를 다시 글자로 바꿔 같아야 한다(없으면: 「32일 밤」이 푸시로 나간다 — 독립 검토 재현)
                if (!Number.isFinite(day) || new Date(day + 9 * 3600e3).toISOString().slice(0, 10) !== `${m[1]}-${m[2]}-${m[3]}`) return { error: '없는 날짜입니다.' };
                const end = day + endH * 3600e3;
                if (end <= ms) return { error: '그 시간대는 이미 지났습니다.' };
                if (end > ms + FAR_MS) return { error: '날짜가 열흘보다 멉니다.' };
                d.timeText = `${+m[3]}일 ${name}`;
            } else if (p.timeText && String(p.timeText).trim()) {
                //   글자는 그 통보문에서 읽어 목록으로 보인 것만 받는다(임의 글자는 안 받는다 — 없으면: 오타 한 번이 「해제예정 : 내일 폭풍 예정」으로 전원에게 나간다)
                const b = bulletinOf(it), okText = b ? timesOf(b, it).filter((x) => !x.ms).map((x) => norm(x.text)) : [];
                if (!okText.includes(norm(p.timeText))) return { error: '통보문에 적힌 일시 목록에서 고르거나, 직접 고르기를 쓰세요.' };
                d.timeText = String(p.timeText).trim();
            } else return { error: '바꿀 해제 예정 시각을 고르세요.' };
        }
        return { it, d };
    }
    //   sig = 미리보기 때의 「고른 구역의 상태 + 조치 + 일시」 — 미리보기한 것과 다른 조치·일시·구역으로는 반영되지 않는다(독립 검토 2026-12-01)
    const sigOf = (zones, d) => sha(JSON.stringify([d.units.map((u) => [u, zones[u] || null]), d.action, d.timeMs || null, d.timeText || null]));

    /**
     * 미리보기 — 지금 상태와, 이 결정을 지금 넣었을 때의 상태를 견줘 구역별 변화와 나갈 푸시를 낸다. 저장하지 않는다.
     * 예: preview({ key, units:['천수만평수구역'], action:'예비취소' }) → { ok:true, units:[{unit, before, after, applied, what}], pushes:[{title, body}], notes:[…], sig }
     * @param {{key:string, units:string[], action:string, timeMs?:number, timeText?:string, band?:{date,name}}} p  @returns {object}
     * [연계] ← routes POST /api/admin/bulletin-decide/preview · apply(이 파일)
     */
    function preview(p) {
        const ms = now(), built = build(p, ms); if (built.error) return { ok: false, error: built.error };
        const d = Object.assign({ id: 'preview', at: ms }, built.d), list = watch.bulletins(), cur = active(ms);
        let cands = []; try { cands = ai.enabled === false ? [] : ai.candidates(); } catch (e) { console.warn('[관리자 결정] AI 후보를 못 읽어 규칙만으로 미리보기:', e && e.message); }
        const before = status.compute(list, ms, cands, cur);
        if (d.action === '발효시각' || d.action === '발표취소') {
            //   그 구역의 「발효 전 특보」를 낸 통보문을 결정에 적어 둔다(계산은 그 통보문의 항목을 고쳐 읽는다 — bulletin_status.patchItems)
            const srcs = {};
            for (const u of d.units) { const z = before.zones[u], t = z && z.kind === 'formal' ? (z.efMs > ms ? z : (z.next && z.next.efMs > ms ? z.next : null)) : null; if (t) srcs[u] = { ho: t.ho, inMs: t.issueMs || t.inMs }; }
            d.srcs = srcs; built.d.srcs = srcs;
        }
        const after = status.compute(list, ms, cands, cur.concat(d));
        const applied = after.adminApplied.filter((x) => x.id === 'preview');
        const units = d.units.map((u) => { const a = applied.find((x) => x.unit === u) || { ok: false, what: '걸리지 않는다' }; return { unit: u, before: describe(before.zones[u], ms), after: describe(after.zones[u], ms), applied: !!a.ok, what: a.what }; });
        let groups = []; try { groups = push.diffToGroups(before.zones, ms, after.zones, ms).groups; } catch (e) { return { ok: false, error: '바뀜을 계산하지 못했습니다: ' + (e && e.message) }; }
        //   딸린 구역만 바뀌는 묶음(child_* · 모든 줄이 childState.childOnly — 추가 발효·일부 해제·딸린 구역만 격상·격하 등)은 「딸린 구역 알림」을 켠 사용자에게만 나간다 — 그 문구로 보인다(showChildZones)
        const pushes = groups.map((g) => { try { const m = helpers.generateMessage(Object.assign({}, g, { showChildZones: true })); return { title: m.title, body: m.body, childOnly: /^child_/.test(g.templateId) || g.items.every((i) => i.childState && i.childState.childOnly === true) }; } catch (e) { return { title: `${g.templateId} ${g.typeName || ''}${g.level || ''}`, body: g.items.map((i) => i.zones[0]).join(', ') }; } });
        const notes = [], st = status.read();
        if (!applied.some((x) => x.ok)) notes.push('고른 해역 어디에도 걸리지 않습니다 — 반영할 수 없습니다.');
        if (d.action === '해제' && d.timeMs && d.timeMs > ms) notes.push(`${status.msKor(d.timeMs)} 에 「해제」 푸시가 한 번 더 나갑니다(지금은 해제 예정 시각이 바뀝니다).`);
        if (d.action === '예비취소') notes.push('예비특보 취소는 그 관서의 다음 예비특보 목록이 올 때까지의 조치입니다. 다음 목록이 그 구역을 다시 적으면 예비특보가 되살아납니다.');
        if (d.action === '발표취소' || (d.action === '해제' && applied.some((x) => /발효 전/.test(x.what)))) notes.push('발효 전 특보의 취소는 푸시 문구가 「해제」로 나갑니다.');
        if (d.action === '발표취소') notes.push('발표 취소한 특보보다 먼저 나온 예비특보가 있으면 그것도 함께 없어집니다(예비특보로 되돌아가지 않습니다 — 같은 예비 목록에 적힌 다른 시간대의 예비도 함께). 그 뒤에 온 예비특보 목록이 다시 적은 예비는 그대로 보입니다.');   // 2026-12-06 — 계산: bulletin_status.patchItems 의 dropped
        const left = d.units.filter((u) => LC.PARENTS.has(u)).flatMap((u) => LC.childrenOf(u).filter((k) => !d.units.includes(k) && after.zones[k]));
        if (left.length && ['해제', '발표취소'].includes(d.action)) notes.push(`딸린 구역이 남습니다(${left.join(', ')}) — 큰 해역 카드가 「일부 해역만」으로 남습니다.`);
        if (!st || !(ms - (st.listsOkMs || 0) < status.STALE_MS)) notes.push('지금은 통보문 목록을 못 받아 화면이 잠긴 상태입니다 — 잠금이 풀린 뒤 반영됩니다.');
        try { if (!require('./warning_source').isBulletin()) notes.push('지금은 MMIS 기준이라 이 결정은 사용자 화면·푸시에 나가지 않습니다.'); } catch (e) { console.warn('[관리자 결정] 특보 기준을 못 읽음:', e && e.message); }
        if (pushes.some((x) => x.childOnly)) notes.push('딸린 구역만 바뀌는 알림은 「딸린 구역(특정관리해역) 알림」을 켠 사용자에게만 나갑니다.');
        if (!pushes.length && applied.some((x) => x.ok)) notes.push('이 결정으로 나가는 푸시는 없습니다(화면만 바뀝니다).');
        const out = { ok: true, units, pushes, notes, sig: sigOf(before.zones, d), canApply: applied.some((x) => x.ok), decision: { action: d.action, timeMs: d.timeMs || null, timeText: d.timeText || null } };
        Object.defineProperty(out, 'built', { value: built.d, enumerable: false });   // 반영이 같은 결정을 그대로 쓰게(응답 JSON 에는 안 나간다)
        return out;
    }

    /**
     * 반영 — 미리보기 때와 상태가 같을 때만 결정을 쌓는다. 실제 화면·푸시는 다음 분 계산에서 나간다.
     * 예: apply({ key, units:[…], action:'예비취소', sig }) → { ok:true, id:'d…' } | { ok:false, error:'…' }
     * [연계] ← routes POST /api/admin/bulletin-decide/apply
     */
    function apply(p) {
        const pv = preview(p); if (!pv.ok) return pv;
        if (!pv.canApply) return { ok: false, error: '고른 해역 어디에도 걸리지 않습니다.' };
        if (!p.sig || p.sig !== pv.sig) return { ok: false, error: '미리보기 뒤에 상태가 바뀌었습니다. 미리보기를 다시 확인하세요.', changed: true };
        const ms = now();
        const rec = append(Object.assign({ id: 'd' + ms.toString(36) + sha(JSON.stringify(p)).slice(0, 4), at: ms }, pv.built));
        return { ok: true, id: rec.id, at: rec.at };
    }
    /** 반영 안 함 — 목록에서 내린다. [연계] ← routes POST …/dismiss */
    function dismiss(key) { if (!items().some((x) => x.key === key)) return { ok: false, error: '그 건을 찾을 수 없습니다.' }; append({ type: 'dismiss', key, at: now() }); return { ok: true }; }
    /** 되돌리기 — 그 결정이 다음 계산부터 빠진다(되돌아가며 생기는 차이도 푸시가 된다). [연계] ← routes POST …/undo */
    function undo(id) {
        const recs = load().records, d = recs.find((r) => r.type === 'decide' && r.id === id);
        if (!d) return { ok: false, error: '그 결정을 찾을 수 없습니다.' };
        if (recs.some((r) => r.type === 'undo' && r.id === id)) return { ok: false, error: '이미 되돌린 결정입니다.' };
        append({ type: 'undo', id, key: d.key, at: now() }); return { ok: true };
    }

    /**
     * 「결정 대기」 건이 새로 생기면 관리자에게 푸시 한 번(건마다 한 번 — 파일에 기억해 서버가 다시 켜져도 되풀이하지 않는다).
     * 결정 파일이 아직 없으면(이 기능을 처음 켠 때) 지금 있는 건은 알리지 않고 기준선으로만 적는다.
     * @returns {Promise<{sent:number, baseline?:boolean}>}
     * [연계] ← scheduler.js(매분, 통보문 기준 계산 뒤) / → admin_push.sendAdminPush
     */
    let notifying = false;
    async function notifyNew() {
        if (notifying) return { sent: 0, busy: true };   // 관리자 푸시가 1분 넘게 걸려도 같은 건을 두 번 보내지 않게
        notifying = true;
        try {
            const first = !fs.existsSync(file), todo = items().filter((x) => x.state === '결정 대기' && !x.notified);
            let sent = 0;
            for (const it of todo) {
                if (first) { append({ type: 'notified', key: it.key, at: now(), result: '기준선(알리지 않음)' }); continue; }
                let ok = false, result = '';
                try { const r = await adminPush('⚠ 통보문 확인 필요', `${it.office} ${it.ho} · ${it.종류} — ${String(it.근거문장 || '').replace(/\s+/g, ' ').slice(0, 80)}`, { url: '/', kind: 'bulletin-decide', key: it.key }); ok = !!(r && r.sent); result = ok ? `보냄 ${r.sent}대` + (r.failed ? ` · 실패 ${r.failed}대` : '') : '등록된 관리자 기기가 없거나 전송 실패'; }
                catch (e) { result = '전송 실패: ' + String((e && e.message) || e).slice(0, 80); console.warn('[관리자 결정] 관리자 푸시 실패:', e && e.message); }
                //   못 보낸 건은 다음 분에 다시 — NOTIFY_TRIES 번까지. 다 못 보내면 「못 보냄」으로 적어 두고 목록 머리에 수를 보인다(조용히 묻히지 않게)
                if (ok) { sent++; append({ type: 'notified', key: it.key, at: now(), result }); }
                else if (it.notifyTries + 1 >= NOTIFY_TRIES) append({ type: 'notified', key: it.key, at: now(), result: `못 보냄(${NOTIFY_TRIES}번 시도) — ${result}` });
                else append({ type: 'notifyTry', key: it.key, at: now(), result });
            }
            if (first && !todo.length) append({ type: 'notified', key: '', at: now(), result: '기준선(건 없음)' });
            return { sent, baseline: first };
        } finally { notifying = false; }
    }

    return { active, items, head, detail, preview, apply, dismiss, undo, notifyNew };
}

let real = null;
const get = () => (real = real || createDecide());
module.exports = {
    FILE, AUTO, ACTIONS, BANDS, createDecide, whenOf, sameWhen, exactMs,
    active: (ms) => get().active(ms), items: () => get().items(), head: () => get().head(), detail: (k) => get().detail(k), preview: (p) => get().preview(p), apply: (p) => get().apply(p),
    dismiss: (k) => get().dismiss(k), undo: (id) => get().undo(id), notifyNew: () => get().notifyNew(),
};
