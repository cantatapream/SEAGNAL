/**
 * ============================================================================
 * 파일명: services/stats_insight.js
 * 역할: 관리자 「종합 통계」의 새 화면(요약 · 이용자의 「사용 상태」 · 이용 패턴 · 특보 반응 · 직군)에 들어갈 숫자를 **계산만** 한다.
 *       파일을 읽거나 쓰지 않는다 — 부르는 쪽(routes/usage.js)이 기록을 꺼내 넘겨주고, 오늘 날짜도 넘겨준다.
 * ----------------------------------------------------------------------------
 * [왜 따로 뒀나] (2026-12-14 사용자 「특보 이후 접속현황, 사용자 이용률 등, 직군별 이용율 등 현재보다 더 고도화된 통계시스템을 만들고 싶어」)
 *   계산을 조회 주소 안에 섞으면 시험이 서버·파일·「오늘 날짜」에 기대게 된다. 여기는 넘겨받은 값만 쓰므로
 *   시험이 날짜를 정해 놓고 돌릴 수 있다(시각 의존 시험 금지 — CLAUDE.md).
 *
 * [무엇을 하나]
 *   - status()   : 사용 상태 — 등록 폰을 「최근 30일 안에 엶 · 31~60일 · 휴면(60일 넘음)」으로 가른다 + 최근 30일 사용자
 *   - patterns() : 이용 패턴 — 얼마나 자주 쓰나(빈도 무리) · 처음 쓴 뒤 다시 오는 비율 · 몇 시에 쓰나 · 하루 사용자 추이
 *   - alerts()   : 특보 반응 — 푸시마다 받은 폰·누른 폰·앞뒤 3시간 접속 · 누르기까지 걸린 시간 · 알림 종류별
 *   - jobs()     : 직군 — 직군별 쓴 폰·건수·가장 많이 본 기능 · 직군별 이용률
 *   - widgets()  : 홈 화면 위젯 — 쓰는 폰 · 종류별 · 놓음과 지움 · 크기·글자 크기 (2026-12-29)
 *   - dayNum() / dayStr() / kstDay() : 날짜 도우미
 *
 * [낱말]
 *   - 폰 종류(kind): 'android'(안드로이드 앱) · 'ios'(아이폰·아이패드 홈 화면 앱) · 'web'(브라우저 탭·PC) — device_activity.js 와 같다.
 *     화면의 「나눠 보기」가 'all' 이면 종류를 가리지 않는다(종류를 모르는 폰도 들어간다).
 *   - 관리자 폰(seen[번호].admin)은 patterns·alerts·jobs 어디에도 넣지 않는다(시험하느라 누른 것이 섞이지 않게).
 *     status 의 「등록 폰」 막대에서는 빼지 않는다 — 구독 현황의 등록 기기 수와 같은 명단을 세기 때문이다.
 *
 * [연계]
 *  - 사용하는 파일 : 없음(순수 계산)
 *  - 나를 쓰는 곳  : routes/usage.js(GET /api/admin/stats/insight) · services/subscriber_snapshot.js(일별 기록의 use 칸)
 *  - 넘겨받는 기록 : services/device_activity.js(seen · byDevice) · services/push_open_log.js(발송 장부 · 누름 기록)
 *                    · services/usage_queue.js(기능 사용) · data/subscriptions.json(등록 명단) · 설문의 소속 응답
 *  - 화면          : client/js/admin/admin_stats_insight.js
 *  - 시험          : scripts/test_stats_insight.js
 *  - 설계 기록     : services/stats_upgrade.design.md 7장
 * ============================================================================
 */

'use strict';

const DAY_MS = 86400000;
const KST_MS = 9 * 3600000;
const RECENT_DAYS = 30;      // 「최근 30일 사용자」 — 오늘을 넣어 30일(오늘-29일 ~ 오늘)
const DORMANT_DAYS = 60;     // 휴면 = 마지막으로 연 날이 60일 넘게 지남. 사용자 확정 2026-12-14 「휴면기준 60일」(설계 기록 1장) — 바꾸려면 이 값만 고친다
const FREQ_DAILY = 20;       // 빈도 무리: 최근 30일 가운데 쓴 날 수 — 매일형 20일 이상
const FREQ_OFTEN = 8;        //   자주형 8~19일 · 가끔형 2~7일 · 한 번형 1일
const RETENTION_WEEKS = [1, 2, 4, 8];
const NEW_AFTER_DAYS = 30;   // 기록 시작 뒤 이만큼 지나서 처음 보인 폰만 「새로 온 폰」으로 본다 — 까닭은 patterns() 주석
const VISIT_WINDOW_H = 3;    // 푸시 앞뒤로 견주는 시간(시 단위)
const UNASSIGNED = '소속 미정';
const WIDGET_QUIET_DAYS = 7; // 위젯이 놓인 폰은 하루 한 번 소식을 보낸다. 이만큼 소식이 없으면 「쓰는 폰」에서 뺀다 — 없으면: 앱을 통째로 지운 폰(지웠다고 알리지 못한다)이 영원히 남는다
const WIDGET_KEEP_DAYS = 90; // 「일주일 뒤에도 남음」은 이만큼 안에 놓아 7일이 지난 위젯으로 낸다(기록은 widget_installs.js KEEP_DAYS 만 남는다)
const WIDGET_LOW = 29, WIDGET_MID = 51;   // 위젯 높이가 화면 높이의 몇 %인가 — 29 미만 낮음(2칸쯤) · 51 미만 중간(3~4칸쯤) · 그 이상 높음(5칸 이상쯤)

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** 날짜 글자를 「1970-01-01 부터 며칠째」 숫자로. 예: dayNum('1970-01-02') → 1 · dayNum('엉뚱') → NaN
 * @param {string} s - 'YYYY-MM-DD'  @returns {number}
 * [연계] ← 이 파일의 모든 계산 — 날짜끼리 빼기 위해 */
function dayNum(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS) : NaN;
}

/** dayNum 의 반대. 예: dayStr(1) → '1970-01-02'
 * @param {number} n  @returns {string}
 * [연계] ← patterns(추이·다시 오는 비율의 「언제부터」) */
function dayStr(n) {
    return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** 시각(밀리초)이 KST 로 어느 날인가. 예: kstDay(Date.UTC(2026, 11, 13, 15, 0)) → '2026-12-14'
 * @param {number} ms  @returns {string}
 * [연계] ← status(구독 줄의 updatedAt) · alerts(발송 시각) · routes/usage.js(오늘) */
function kstDay(ms) {
    return new Date(ms + KST_MS).toISOString().slice(0, 10);
}

/** 날짜로 바꿀 수 있는 시각(밀리초)인가. 예: _validMs(Date.now()) → true · _validMs(1e20) → false · _validMs('x') → false
 * @param {*} ms  @returns {boolean}
 * [연계] ← status(등록 줄의 updatedAt) · alerts(발송 시각) — 깨진 값 한 줄 때문에 kstDay 가 예외를 던져 조회 전체가 500 이 되지 않게(독립 검토 2026-12-14) */
function _validMs(ms) {
    return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 - KST_MS;
}

/** 이 폰을 통계에 넣나 — 기록에 있고, 관리자 폰이 아니고, 고른 종류와 맞나.
 * 예: _inPool(seen, 'dev_1', 'ios') → seen.dev_1.kind === 'ios' 이고 admin 이 아니면 true
 * @param {object} seen  @param {string} id  @param {string} kind - 'all'|'android'|'ios'|'web'  @returns {boolean}
 * [연계] ← patterns · alerts */
function _inPool(seen, id, kind) {
    if (!own(seen, id)) return false;
    const r = seen[id];
    if (!r || r.admin === true) return false;
    return kind === 'all' || r.kind === kind;
}

/** 기록을 시작한 날(가장 이른 「처음 온 날」)과 오늘까지 며칠째인가.
 * 예: recordInfo({ a:{first:'2026-12-10'}, b:{first:'2026-12-12'} }, '2026-12-14') → { start:'2026-12-10', days:5 }
 * @param {object} seen  @param {string} today  @returns {{start:string|null, days:number}} 기록이 없으면 { start:null, days:0 }
 * [연계] ← routes/usage.js — 화면이 「기록 시작 N일째」를 적는 데 쓴다(작은 숫자를 「사용자가 적다」로 읽지 않게) */
function recordInfo(seen, today) {
    let min = NaN;
    Object.keys(seen || {}).forEach((id) => {
        const f = dayNum(seen[id] && seen[id].first);
        if (!Number.isNaN(f) && (Number.isNaN(min) || f < min)) min = f;
    });
    if (Number.isNaN(min)) return { start: null, days: 0 };
    return { start: dayStr(min), days: Math.max(1, dayNum(today) - min + 1) };
}

/**
 * 사용 상태 — 등록 폰(알림 등록 명단)을 마지막으로 연 때에 따라 셋으로 가른다. 그리고 「최근 30일 사용자」를 낸다.
 * 예: status({ today:'2026-12-14', subs:[{type:'fcm',token:'t1',deviceId:'dev_1',updatedAt:…12-10…}], seen:{}, platformOf, subId })
 *     → { all:{registered:1,d30:1,d60:0,dormant:0,unknown:0}, android:{…같음}, ios:{registered:0,…},
 *         recent30:{ total:1, registered:1, unregistered:0, android:1, ios:0 }, rows:1, noDeviceId:0, adminRegistered:0, web30:0, unknownKind30:0 }
 * @param {object} p
 * @param {string} p.today - 'YYYY-MM-DD'(KST)
 * @param {object[]} p.subs - 등록 명단(subscriptions.json)
 * @param {object} p.seen - device_activity 의 기기별 기록
 * @param {function} p.platformOf - subscriber_audit.platformOf (줄 → 'android'|'ios'|'other')
 * @param {function} p.subId - subscriber_audit.subId (줄의 고유값)
 * @returns {object}
 * [연계] ← routes/usage.js · subscriber_snapshot.js
 * [기준]
 *   - 같은 폰의 등록 줄 여러 개는 한 대로 본다(deviceId 로 묶는다 — countSubscribers 의 「실제 수신자」와 같은 묶음 방식).
 *   - 마지막으로 연 날 = 「새 기록의 마지막 온 날」과 「등록 줄의 마지막 갱신 시각」 가운데 더 최근 것.
 *     앱은 열릴 때마다 구독 정보를 다시 보내므로 갱신 시각이 곧 마지막으로 연 때다 → 등록 폰은 새 기록이 쌓이기 전부터 가를 수 있다.
 *   - 둘 다 없는 줄은 휴면으로 넘기지 않고 unknown 으로 따로 센다(「기록 없음」과 「안 씀」이 같아 보이지 않게).
 *   - 최근 30일 사용자 = 등록 폰 가운데 최근 30일 안에 연 폰 + 등록 없이 앱으로 쓰는 폰(새 기록에 있고 명단에 그 번호가 없는 android·ios 폰, 관리자 폰 제외).
 *     ⚠등록 줄에 폰 번호가 없으면(noDeviceId) 그 폰이 새 기록에도 있을 때 두 번 세어진다 — 화면이 그 줄 수를 함께 보인다.
 */
function status({ today, subs, seen, platformOf, subId }) {
    const t = dayNum(today);
    const S = seen || {};
    const mk = () => new Map();                       // 폰 열쇠 → 마지막으로 연 날(숫자) · 모르면 NaN
    const maps = { all: mk(), android: mk(), ios: mk() };
    const subDeviceIds = new Set();
    let noDeviceId = 0;

    (subs || []).forEach((s, idx) => {
        if (!s) return;
        const id = typeof s.deviceId === 'string' && s.deviceId ? s.deviceId : '';
        if (id) subDeviceIds.add(id); else noDeviceId++;
        const sid = id ? null : subId(s);
        const key = id ? 'd:' + id : (sid ? 'i:' + sid : '#' + idx);   // 번호도 고유값도 없는 줄끼리 한 대로 뭉치지 않게 줄 자리로 가른다
        let last = _validMs(s.updatedAt) ? dayNum(kstDay(s.updatedAt)) : NaN;
        if (id && own(S, id)) {
            const seenLast = dayNum(S[id] && S[id].last);
            if (!Number.isNaN(seenLast) && (Number.isNaN(last) || seenLast > last)) last = seenLast;
        }
        const plat = platformOf(s);
        [maps.all, own(maps, plat) && plat !== 'all' ? maps[plat] : null].forEach((m) => {
            if (!m) return;
            const prev = m.get(key);
            if (prev === undefined || Number.isNaN(prev) || (!Number.isNaN(last) && last > prev)) m.set(key, last);
        });
    });

    const fin = (m) => {
        const out = { registered: m.size, d30: 0, d60: 0, dormant: 0, unknown: 0 };
        m.forEach((last) => {
            if (Number.isNaN(last)) { out.unknown++; return; }
            const age = t - last;
            if (age < RECENT_DAYS) out.d30++;
            else if (age < DORMANT_DAYS) out.d60++;
            else out.dormant++;
        });
        return out;
    };
    const all = fin(maps.all), android = fin(maps.android), ios = fin(maps.ios);
    let adminRegistered = 0;   // 등록 폰 가운데 관리자 폰 — 등록 폰 막대에서는 빼지 않으므로(구독 현황과 같은 명단) 화면이 몇 대인지 알린다
    subDeviceIds.forEach((id) => { if (own(S, id) && S[id] && S[id].admin === true) adminRegistered++; });

    const unreg = { android: 0, ios: 0 };
    let web30 = 0, unknownKind30 = 0;
    Object.keys(S).forEach((id) => {
        const r = S[id];
        if (!r || r.admin === true) return;
        const last = dayNum(r.last);
        if (Number.isNaN(last) || t - last >= RECENT_DAYS) return;
        if (r.kind === 'android' || r.kind === 'ios') { if (!subDeviceIds.has(id)) unreg[r.kind]++; }
        else if (r.kind === 'web') web30++;
        else unknownKind30++;
    });
    const unregistered = unreg.android + unreg.ios;

    return {
        all, android, ios,
        recent30: {
            total: all.d30 + unregistered, registered: all.d30, unregistered,
            android: android.d30 + unreg.android, ios: ios.d30 + unreg.ios
        },
        rows: (subs || []).length,   // 등록 줄 수(구독 현황의 「등록 기기」) — registered(폰 수)와 다르면 같은 폰의 줄이 여럿이라는 뜻
        noDeviceId,                  // 폰 번호가 없는 등록 줄 수
        adminRegistered,             // 등록 폰에 들어 있는 관리자 폰 수(「등록 없이 쓰는 폰」에서는 관리자 폰을 뺀다)
        web30,                       // 최근 30일 안에 브라우저·PC 로 본 기기(위 숫자에 안 들어감)
        unknownKind30,               // 최근 30일 안에 왔지만 종류를 모르는 기기(위 숫자에 안 들어감)
        dormantDays: DORMANT_DAYS
    };
}

/** 기기마다 「쓴 날」 모음을 만든다. 예: _daysByDevice(byDevice, seen, 'all') → Map{ 'dev_1' → Set{20801, 20803} }
 * @param {object} byDevice - 날짜 → 기기 → 시 → 요청 수  @param {object} seen  @param {string} kind
 * @returns {Map<string, Set<number>>}
 * [연계] ← patterns */
function _daysByDevice(byDevice, seen, kind) {
    const out = new Map();
    Object.keys(byDevice || {}).forEach((date) => {
        const n = dayNum(date);
        if (Number.isNaN(n)) return;
        const day = byDevice[date] || {};
        Object.keys(day).forEach((id) => {
            if (!_inPool(seen, id, kind)) return;
            let set = out.get(id);
            if (!set) out.set(id, set = new Set());
            set.add(n);
        });
    });
    return out;
}

/**
 * 이용 패턴 — 얼마나 자주 쓰나 · 다시 오는 비율 · 몇 시에 쓰나 · 하루 사용자 추이. 전부 새 기록(device_activity)으로 낸다.
 * 예: patterns({ today:'2026-12-14', days:30, kind:'all', seen, byDevice })
 *     → { freq:{daily:1,often:0,sometimes:2,once:5,total:8}, retention:[{weeks:1,cohort:0,back:0,readyDay:'2027-01-25'},…],
 *         hours:[0,0,…24칸], daily:[{date:'2026-11-15', n:null}, …, {date:'2026-12-14', n:8}] }
 * @param {object} p
 * @param {string} p.today  @param {number} p.days - 추이·시간대를 볼 기간(일)  @param {string} p.kind
 * @param {object} p.seen  @param {object} p.byDevice
 * @returns {{freq:object, retention:object[], hours:number[], daily:object[]}}
 * [연계] ← routes/usage.js
 * [기준]
 *   - 빈도 무리는 늘 「최근 30일」로 낸다(기간을 바꿔도 같다) — 매일형 20일 이상 같은 기준이 30일에 맞춘 것이라서다.
 *   - 다시 오는 비율: 「새로 온 폰」 = 기록 시작 30일 뒤부터 처음 보인 폰. 기록을 시작한 첫 30일에 처음 보인 폰은
 *     대부분 원래 쓰던 사람이라 넣으면 비율이 부풀기 때문이다. 그 폰이 처음 온 날로부터 k주 뒤의 7일 안에 다시 왔으면 「다시 옴」.
 *     아직 k주가 지나지 않은 폰은 넣지 않는다. 낼 수 있는 폰이 0대면 cohort:0 — 화면이 readyDay(가장 이른 날)를 적는다.
 *     ⚠한계(독립 검토 2026-12-14): 30일 넘게 쉬다 온 원래 사용자, 앱을 다시 깔거나 저장소를 지워 번호를 새로 받은 폰도 「새로 온 폰」으로 들어간다.
 *       앞쪽은 비율을 올리고 뒤쪽(옛 번호는 다시 오지 않는다)은 내린다 — 어느 쪽이 큰지는 재 보지 못했다. 화면이 이 한계를 적는다.
 *   - 시간대: 기간 안에서 「그 시(時)에 쓴 폰 수」를 날마다 세어 더한 값(같은 폰이 다른 날 같은 시에 쓰면 날 수만큼).
 *   - 하루 사용자: 기록 시작 전 날은 0 이 아니라 null(「0명」이 아니라 「기록 없음」).
 */
function patterns({ today, days, kind, seen, byDevice }) {
    const t = dayNum(today);
    const S = seen || {}, B = byDevice || {};
    const active = _daysByDevice(B, S, kind);
    const start = dayNum(recordInfo(S, today).start);

    const freq = { daily: 0, often: 0, sometimes: 0, once: 0, total: 0 };
    active.forEach((set) => {
        let n = 0;
        set.forEach((d) => { if (d <= t && t - d < RECENT_DAYS) n++; });
        if (!n) return;
        freq.total++;
        if (n >= FREQ_DAILY) freq.daily++;
        else if (n >= FREQ_OFTEN) freq.often++;
        else if (n >= 2) freq.sometimes++;
        else freq.once++;
    });

    // 시간대 기록은 최근 180일만 남는다(device_activity.js KEEP_DAYS). 처음 온 날이 남아 있는 가장 이른 날보다 앞인 폰은
    // 그 뒤 며칠이 지워졌을 수 있어 견주지 않는다 — 지운 날을 「안 왔다」로 읽으면 비율이 실제보다 낮아진다.
    let oldest = NaN;
    Object.keys(B).forEach((date) => { const n = dayNum(date); if (!Number.isNaN(n) && !(n >= oldest)) oldest = n; });
    const retention = RETENTION_WEEKS.map((k) => {
        const row = { weeks: k, cohort: 0, back: 0, readyDay: Number.isNaN(start) ? null : dayStr(start + NEW_AFTER_DAYS + 7 * k + 6) };
        if (Number.isNaN(start)) return row;
        active.forEach((set, id) => {
            const f = dayNum(S[id].first);
            if (Number.isNaN(f) || f < start + NEW_AFTER_DAYS || f < oldest || f + 7 * k + 6 > t) return;
            row.cohort++;
            for (let d = f + 7 * k; d <= f + 7 * k + 6; d++) { if (set.has(d)) { row.back++; break; } }
        });
        return row;
    });

    const hours = new Array(24).fill(0);
    const daily = [];
    for (let d = t - days + 1; d <= t; d++) {
        const date = dayStr(d);
        if (Number.isNaN(start) || d < start) { daily.push({ date, n: null }); continue; }
        const day = own(B, date) ? (B[date] || {}) : {};
        let n = 0;
        Object.keys(day).forEach((id) => {
            if (!_inPool(S, id, kind)) return;
            n++;
            Object.keys(day[id] || {}).forEach((h) => { const i = parseInt(h, 10); if (i >= 0 && i < 24) hours[i]++; });
        });
        daily.push({ date, n });
    }
    return { freq, retention, hours, daily };
}

/** 한 시각의 앞 또는 뒤 몇 시간 동안 온 폰 수(시 단위 칸으로 센다).
 * 예: _devicesInHours(byDevice, seen, Date.UTC(2026,11,14,5,20), 0, 3) → 14·15·16시(KST) 칸에 하나라도 있는 폰 수
 * @param {object} byDevice  @param {object} seen  @param {number} atMs - 기준 시각  @param {number} from - 기준 시(時)에서 몇 칸 떨어진 데서 시작(음수=앞)  @param {number} count - 칸 수
 * @returns {number}
 * [연계] ← alerts */
function _devicesInHours(byDevice, seen, atMs, from, count) {
    const base = Math.floor((atMs + KST_MS) / 3600000);   // KST 기준 「몇 번째 시」
    const ids = new Set();
    for (let i = 0; i < count; i++) {
        const slot = base + from + i;
        const date = dayStr(Math.floor(slot / 24));
        const hour = String(((slot % 24) + 24) % 24).padStart(2, '0');
        const day = own(byDevice, date) ? (byDevice[date] || {}) : {};
        Object.keys(day).forEach((id) => {
            if (_inPool(seen, id, 'all') && day[id] && own(day[id], hour)) ids.add(id);
        });
    }
    return ids.size;
}

/**
 * 특보 반응 — 푸시마다 몇 대가 받았고 몇 대가 눌렀나, 푸시 앞뒤로 접속이 얼마나 달라졌나.
 * 예: alerts({ today:'2026-12-14', days:30, now, sends:{ '1765…':{at,count:100,missed:2,tid:'publish',alert:'풍랑주의보'} },
 *              opensOf: sid => ({ d:{ dev_1:42 }, anon:1 }), seen, byDevice })
 *     → { sends:[{ sid:'1765…', at, tid:'publish', alert:'풍랑주의보', count:100, missed:2, opened:1, anon:1, capFilled:false, before:3, after:9 }],
 *         delay:{ m5:1, m30:0, later:0, total:1 }, byType:[{ tid:'publish', sends:1, count:100, opened:1 }], unfinished:0 }
 * @param {object} p
 * @param {string} p.today  @param {number} p.days  @param {number} p.now - 지금(밀리초)
 * @param {object} p.sends - push_open_log.getSends()  @param {function} p.opensOf - push_open_log.getOpens
 * @param {object} p.seen  @param {object} p.byDevice
 * @returns {{sends:object[], delay:object, byType:object[], unfinished:number}}
 * [연계] ← routes/usage.js
 * [기준] (2단계 독립 검토가 화면 쪽에 넘긴 것 — 설계 기록 6-8)
 *   - 마무리 기록(count)이 없는 발송은 목록에 넣지 않고 unfinished 로만 센다(받은 폰 수를 몰라 비율을 낼 수 없다).
 *   - 누른 폰 = 기기 번호가 있는 누름만, 관리자 폰 제외, 받은 폰 수를 넘으면 받은 폰 수로 맞춘다. 번호 없는 누름(anon)은 따로 준다(새로 고치면 또 세어져 비율에 못 넣는다).
 *   - capFilled = 기록이 한도(받은 폰 + 못 받은 폰)까지 찼다 — 누가 지어낸 번호로 채웠을 수 있으니 화면이 표시한다.
 *   - before/after = 발송한 시(時)를 넣어 뒤 3칸 · 그 앞 3칸에 온 폰 수(시 단위라 발송한 시의 발송 전 접속도 after 에 들어간다 — 화면이 「시 단위」라고 적는다).
 *     뒤 3칸이 아직 다 지나지 않았으면 after:null.
 *     앞 3칸이 기록을 시작한 날(또는 그 전)에 걸치면 before:null — 그날은 기록이 하루 중간에 시작돼 앞 시간이 비어 있을 수 있다(독립 검토 2026-12-14).
 */
function alerts({ today, days, now, sends, opensOf, seen, byDevice }) {
    const t = dayNum(today);
    const S = seen || {}, B = byDevice || {};
    const rows = [];
    const delay = { m5: 0, m30: 0, later: 0, total: 0 };
    const types = Object.create(null);   // 알림 종류가 '__proto__' 같은 이름이어도 한 칸으로 세게(독립 검토 2026-12-14)
    const startDay = dayNum(recordInfo(S, today).start);
    let unfinished = 0;

    Object.keys(sends || {}).forEach((sid) => {
        const s = sends[sid];
        if (!s || !_validMs(s.at)) return;
        const age = t - dayNum(kstDay(s.at));
        if (age < 0 || age >= days) return;
        if (!Number.isFinite(s.count)) { unfinished++; return; }
        const missed = Number.isFinite(s.missed) ? s.missed : 0;
        const o = opensOf(sid) || {};
        const d = (o.d && typeof o.d === 'object') ? o.d : {};
        const ids = Object.keys(d);
        let opened = 0;
        ids.forEach((id) => {
            if (own(S, id) && S[id] && S[id].admin === true) return;
            opened++;
            const sec = Number(d[id]) || 0;
            if (sec <= 300) delay.m5++; else if (sec <= 1800) delay.m30++; else delay.later++;
            delay.total++;
        });
        const shown = Math.min(opened, s.count);
        const afterDone = Math.floor((s.at + KST_MS) / 3600000) + VISIT_WINDOW_H <= Math.floor((now + KST_MS) / 3600000);
        rows.push({
            sid, at: s.at, src: s.src || '', tid: s.tid || '', alert: s.alert || '', title: s.title || '',
            count: s.count, missed, opened: shown, anon: Number.isFinite(o.anon) ? o.anon : 0,
            capFilled: s.count + missed > 0 && ids.length >= s.count + missed,
            // 앞 3칸이 기록을 시작한 날에 걸치면(또는 그 전이면) 견주지 않는다 — 그날은 기록이 하루 중간에 시작돼 앞 시간이 비어 있을 수 있다
            before: (Number.isNaN(startDay) || dayNum(kstDay(s.at - VISIT_WINDOW_H * 3600000)) <= startDay) ? null : _devicesInHours(B, S, s.at, -VISIT_WINDOW_H, VISIT_WINDOW_H),
            after: afterDone ? _devicesInHours(B, S, s.at, 0, VISIT_WINDOW_H) : null
        });
        const key = s.tid || '';
        const ty = types[key] || (types[key] = { tid: key, sends: 0, count: 0, opened: 0 });
        ty.sends++; ty.count += s.count; ty.opened += shown;
    });

    rows.sort((a, b) => b.at - a.at);
    const byType = Object.keys(types).map((k) => types[k]).sort((a, b) => b.count - a.count);
    return { sends: rows, delay, byType, unfinished };
}

/**
 * 직군 — 직군별로 몇 대가 얼마나 썼고 무엇을 가장 많이 봤나, 설문에 답한 폰 가운데 기간 안에 쓴 폰의 비율.
 * 예: jobs({ today:'2026-12-14', days:30, kind:'all', seen, byDevice, usage:{ '2026-12-14':{ dev_1:{ 'ocean.wind':3 } } },
 *            affMap:{ dev_1:'해양경찰', dev_2:'해양경찰' }, navPrefix:'tab.' })
 *     → { rows:[{ name:'해양경찰', devices:1, events:3, top:'ocean.wind' }], rate:[{ name:'해양경찰', respondents:2, used:1 }], respondents:2 }
 * @param {object} p
 * @param {string} p.today  @param {number} p.days  @param {string} p.kind
 * @param {object} p.seen  @param {object} p.byDevice
 * @param {object} p.usage - usage_queue.getStatsSnapshot() (날짜 → 기기 → 기능 → 건수)
 * @param {object} p.affMap - 기기 → 소속(설문 응답)
 * @param {string} p.navPrefix - 「화면 이동」 키 앞말('tab.') — 건수에 넣지 않는다(routes/usage.js 의 합계와 같은 기준)
 * @returns {{rows:object[], rate:object[], respondents:number}}
 * [연계] ← routes/usage.js
 * [기준]
 *   - kind 가 'all' 이면 종류를 가리지 않는다(새 기록에 없는 옛 폰도 넣는다 — 기능 사용 기록은 새 기록보다 먼저 쌓였다). 그 밖에는 새 기록의 종류가 맞는 폰만.
 *   - 「쓴 폰」 = 기간 안에 기능을 1건이라도 쓴 폰(탭만 누른 폰은 아니다). 설문에 답하지 않은 폰은 '소속 미정' 한 줄로 모은다.
 *   - 이용률의 「썼다」 = 기간 안에 기능 사용 기록이 있거나 새 기록에 온 날이 있다. 설문에 답한 폰만 견준다(소속 미정은 모수(전체 수)를 알 수 없어 뺀다).
 */
function jobs({ today, days, kind, seen, byDevice, usage, affMap, navPrefix }) {
    const t = dayNum(today);
    const S = seen || {}, B = byDevice || {}, U = usage || {}, A = affMap || {};
    const ok = (id) => {
        if (id === 'anonymous') return false;
        if (own(S, id) && S[id] && S[id].admin === true) return false;
        return kind === 'all' || (own(S, id) && S[id] && S[id].kind === kind);
    };
    const inWindow = (date) => { const n = dayNum(date); return !Number.isNaN(n) && n <= t && t - n < days; };
    const affOf = (id) => (own(A, id) && String(A[id]).trim()) ? String(A[id]).trim() : UNASSIGNED;

    const groups = Object.create(null);   // 소속 이름은 설문에 사람이 적은 글 — '__proto__' 같은 이름이어도 한 줄로 세게(독립 검토 2026-12-14)
    const usedIds = new Set();
    Object.keys(U).forEach((date) => {
        if (!inWindow(date)) return;
        const day = U[date] || {};
        Object.keys(day).forEach((id) => {
            if (!ok(id)) return;
            usedIds.add(id);
            const feats = day[id] || {};
            const name = affOf(id);
            Object.keys(feats).forEach((f) => {
                if (navPrefix && f.indexOf(navPrefix) === 0) return;
                const c = Number(feats[f]) || 0;
                if (c <= 0) return;
                const g = groups[name] || (groups[name] = { name, ids: new Set(), events: 0, feats: Object.create(null) });
                g.ids.add(id); g.events += c;
                g.feats[f] = (g.feats[f] || 0) + c;
            });
        });
    });
    Object.keys(B).forEach((date) => {
        if (!inWindow(date)) return;
        Object.keys(B[date] || {}).forEach((id) => { if (ok(id)) usedIds.add(id); });
    });

    const rows = Object.keys(groups).map((k) => {
        const g = groups[k];
        let top = null, topN = 0;
        Object.keys(g.feats).forEach((f) => { if (g.feats[f] > topN) { top = f; topN = g.feats[f]; } });
        return { name: g.name, devices: g.ids.size, events: g.events, top };
    }).sort((a, b) => (a.name === UNASSIGNED) - (b.name === UNASSIGNED) || b.devices - a.devices);

    const rateMap = Object.create(null);
    let respondents = 0;
    Object.keys(A).forEach((id) => {
        if (!ok(id)) return;
        const name = affOf(id);
        if (name === UNASSIGNED) return;
        respondents++;
        const r = rateMap[name] || (rateMap[name] = { name, respondents: 0, used: 0 });
        r.respondents++;
        if (usedIds.has(id)) r.used++;
    });
    const rate = Object.keys(rateMap).map((k) => rateMap[k]).sort((a, b) => b.respondents - a.respondents);
    return { rows, rate, respondents };
}

/** 관리자 폰인가(새 기록 기준). @param {object} S @param {string} id @returns {boolean} [연계] ← funnel · zonesAll */
function _isAdmin(S, id) { return own(S, id) && !!S[id] && S[id].admin === true; }

/**
 * 처음 설정 과정(튜토리얼) — 대목마다 몇 대가 거기까지 갔나.
 * 예: funnel({ onboard:{ dev_1:{ start:'2026-12-14', zone:'2026-12-14' }, dev_2:{ start:'2026-12-15' } }, seen, stages:['start','zone','done'] })
 *     → { stages:[{ id:'start', n:2 }, { id:'zone', n:1 }, { id:'done', n:0 }], devices:2, since:'2026-12-14' }
 * @param {object} p
 * @param {object} p.onboard - app_events.getOnboard() (기기 → 대목 → 처음 온 날짜)
 * @param {object} p.seen  @param {string[]} p.stages - 대목 차례(app_events.STAGES)
 * @returns {{stages:{id:string,n:number}[], devices:number, since:string|null}}
 * [연계] ← routes/usage.js
 * [기준] 관리자 폰은 뺀다. 날짜 꼴이 아닌 값은 세지 않는다. since = 가장 이른 기록 날짜(이 기록을 시작한 날 — 그 전에 튜토리얼을 마친 폰은 없다).
 *   ⚠'push' 대목은 알림 허용을 물어야 하는 폰에만 나온다 — 그 줄이 앞뒤보다 적은 것은 이탈이 아니다(화면이 적는다).
 */
function funnel({ onboard, seen, stages }) {
    const S = seen || {}, O = onboard || {};
    const counts = Object.create(null);
    (stages || []).forEach((id) => { counts[id] = 0; });
    let devices = 0, since = NaN;
    Object.keys(O).forEach((id) => {
        const row = O[id];
        if (!row || typeof row !== 'object' || _isAdmin(S, id)) return;
        let any = false;
        (stages || []).forEach((st) => {
            const n = own(row, st) ? dayNum(row[st]) : NaN;
            if (Number.isNaN(n)) return;
            counts[st]++; any = true;
            if (!(n >= since)) since = n;
        });
        if (any) devices++;
    });
    return { stages: (stages || []).map((id) => ({ id, n: counts[id] })), devices, since: Number.isNaN(since) ? null : dayStr(since) };
}

/**
 * 관심해역(모든 폰) — 최근 30일 안에 온 폰 가운데 해역을 고른 폰이 몇 대이고, 해역마다 몇 대가 골랐나.
 * 예: zonesAll({ today:'2026-12-14', zones:{ dev_1:{ z:['부산앞바다'], at:'2026-12-14' }, dev_2:{ all:true, at:'2026-12-14' } }, seen, all:['부산앞바다','울산앞바다'] })
 *     → { devices:2, picked:1, notPicked:1, counts:[{ zone:'부산앞바다', n:1 }, { zone:'울산앞바다', n:0 }] }
 * @param {object} p
 * @param {string} p.today  @param {object} p.zones - app_events.getZones()  @param {object} p.seen
 * @param {string[]} p.all - 해역 이름 전부(app_events.allZones()) — 아무도 안 고른 해역도 0 으로 보이게
 * @returns {{devices:number, picked:number, notPicked:number, counts:{zone:string,n:number}[]}}
 * [연계] ← routes/usage.js
 * [기준] 대상 = 새 기록에 있고 최근 30일 안에 온 폰(관리자 폰 제외) 중 관심해역 기록이 있는 폰. 오래 안 온 폰의 옛 선택은 넣지 않는다.
 *   notPicked = 전부 켜 둔 폰(고르지 않음) — 해역별 수에는 넣지 않는다(넣으면 모든 해역이 똑같이 커져 차이가 안 보인다).
 *   counts 는 고른 폰이 많은 순(같으면 all 의 차례).
 */
function zonesAll({ today, zones, seen, all }) {
    const t = dayNum(today);
    const S = seen || {}, Z = zones || {};
    const counts = Object.create(null);
    (all || []).forEach((z) => { counts[z] = 0; });
    let picked = 0, notPicked = 0;
    Object.keys(Z).forEach((id) => {
        const row = Z[id];
        if (!row || typeof row !== 'object' || !own(S, id) || !S[id] || S[id].admin === true) return;
        const last = dayNum(S[id].last);
        if (Number.isNaN(last) || t - last >= RECENT_DAYS || last > t) return;
        if (row.all === true) { notPicked++; return; }
        if (!Array.isArray(row.z)) return;
        picked++;
        new Set(row.z).forEach((z) => { if (z in counts) counts[z]++; });
    });
    const order = (all || []);
    return {
        devices: picked + notPicked, picked, notPicked,
        counts: order.map((zone, i) => ({ zone, n: counts[zone], i })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => ({ zone: x.zone, n: x.n }))
    };
}

/**
 * 머문 시간 — 기간 안에 「한 번 열어 얼마나 머물렀나」.
 * 예: dwell({ today:'2026-12-14', days:7, kind:'all', dwell:{ '2026-12-14':{ android:{ n:2, sec:200, b:[0,2,0,0,0], tabs:{ weather:150 } } } }, tabs:['weather','ocean_map'] })
 *     → { n:2, sec:200, buckets:[0,2,0,0,0], tabs:[{ id:'weather', sec:150 }, { id:'ocean_map', sec:0 }], since:'2026-12-14' }
 * @param {object} p
 * @param {string} p.today  @param {number} p.days  @param {string} p.kind - 'all' 이면 종류를 합친다
 * @param {object} p.dwell - app_events.getDwell() (날짜 → 폰 종류 → { n, sec, b, tabs })
 * @param {string[]} p.tabs - 탭 차례(app_events.DWELL_TABS)
 * @returns {{n:number, sec:number, buckets:number[], tabs:{id:string,sec:number}[], since:string|null}}
 * [연계] ← routes/usage.js
 * [기준] n = 화면이 보였다가 가려진 횟수(앱을 한 번 열었다 내린 것이 1). 평균 = sec ÷ n 은 화면이 낸다.
 *   한 번이 1시간을 넘으면 1시간으로 줄여 적혀 있다(app_events.js DWELL_CAP_SEC). since = 가장 이른 기록 날짜(기간과 관계없이).
 */
function dwell({ today, days, kind, dwell: D, tabs }) {
    const t = dayNum(today);
    const out = { n: 0, sec: 0, buckets: [0, 0, 0, 0, 0], tabs: [], since: null };
    const tabSec = Object.create(null);
    (tabs || []).forEach((id) => { tabSec[id] = 0; });
    let since = NaN;
    const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    Object.keys(D || {}).forEach((date) => {
        const n = dayNum(date);
        if (Number.isNaN(n)) return;
        if (!(n >= since)) since = n;
        if (n > t || t - n >= days) return;
        const day = D[date] || {};
        Object.keys(day).forEach((k) => {
            if (kind !== 'all' && k !== kind) return;
            const c = day[k];
            if (!c || typeof c !== 'object') return;
            out.n += num(c.n); out.sec += num(c.sec);
            if (Array.isArray(c.b)) for (let i = 0; i < out.buckets.length; i++) out.buckets[i] += num(c.b[i]);
            if (c.tabs && typeof c.tabs === 'object') Object.keys(c.tabs).forEach((id) => { if (id in tabSec) tabSec[id] += num(c.tabs[id]); });
        });
    });
    out.tabs = (tabs || []).map((id) => ({ id, sec: tabSec[id] }));
    out.since = Number.isNaN(since) ? null : dayStr(since);
    return out;
}

/**
 * 홈 화면 위젯(안드로이드) — 몇 대가 무엇을 쓰고, 언제 놓고 지웠나.
 * 예: widgets({ today:'2027-01-12', days:7, data:{ start:'2027-01-11', at:1, dev:{ dev_1:{ last:'2027-01-12', font:'medium', ws:[{ i:7, k:'warn', a:'2027-01-11', h:57, full:true }] } } }, seen:{ dev_1:{ kind:'android', last:'2027-01-12' } } })
 *     → { start:'2027-01-11', days:2, at:1, devices:1, count:1, users:1, kinds:{ warn:1 }, groups:{ warn:1 }, both:0, sizes:[0,0,1], sized:1, full:1, fonts:{ small:0, medium:1, large:0 },
 *         added:1, removed:0, kept:null, quiet:0, today:1, daily:[…{ date:'2027-01-11', n:1, add:1, del:0 }, …] }
 * @param {object} p
 * @param {string} p.today  @param {number} p.days
 * @param {{start:string|null, at:number, dev:object}} p.data - widget_installs.get()
 * @param {object} p.seen - device_activity 의 기기별 기록(관리자 폰 빼기 · 안드로이드 30일 사용자)
 * @returns {object}
 * [연계] ← routes/usage.js → 화면 admin_stats_insight.js drawWidgets
 * [기준]
 *   - 쓰는 폰 = 그날 놓여 있는 위젯이 있고, 마지막 소식에서 WIDGET_QUIET_DAYS 일이 안 지난 폰(관리자 폰 제외). 지난 날짜도 지금 아는 것으로 다시 계산한다.
 *   - kinds·groups 는 폰 수다(한 폰에 같은 종류가 둘이어도 1). 합치면 devices 보다 클 수 있다. added·removed·count 는 위젯 개수다.
 *   - 놓은 날 지운 것도 놓음 1·지움 1로 센다. 앱을 통째로 지운 폰은 「지움」이 아니라 quiet(소식 끊김)로 빠진다.
 *   - kept = 놓은 지 7일이 지난 위젯 중 7일 넘게 남아 있던 것 { n, of }. 그 사이 소식이 끊긴 폰의 것은 알 수 없어 견주지 않는다. 견줄 것이 없으면 null.
 *   - daily 의 n 은 기록 시작 전이면 null(0 과 가른다).
 */
function widgets({ today, days, data, seen }) {
    const t = dayNum(today), S = seen || {}, D = data || {}, start = dayNum(D.start);
    const phones = Object.keys(D.dev || {}).filter((id) => own(S, id) && !_isAdmin(S, id)).map((id) => {
        const r = D.dev[id];
        return { id, last: dayNum(r.last), font: r.font, ws: r.ws.map((w) => ({ k: w.k, a: dayNum(w.a), z: w.z ? dayNum(w.z) : Infinity, h: w.h, full: w.full })) };
    });
    const onDay = (p, d) => (d - p.last < WIDGET_QUIET_DAYS ? p.ws.filter((w) => w.a <= d && d < w.z) : []);
    const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
    const out = {
        start: D.start || null, days: Number.isNaN(start) ? 0 : Math.max(1, t - start + 1), at: D.at || 0,
        devices: 0, count: 0, users: 0, kinds: {}, groups: {}, both: 0, sizes: [0, 0, 0], sized: 0, full: 0, fonts: { small: 0, medium: 0, large: 0 },
        added: 0, removed: 0, kept: null, quiet: 0, today: 0, daily: []
    };
    // 비율의 바탕 = 최근 30일 안에 앱을 연 안드로이드 폰 + 앱은 안 열고 위젯만 쓰는 폰(빼면 비율이 100% 를 넘을 수 있다)
    const users = new Set(Object.keys(S).filter((id) => _inPool(S, id, 'android') && t - dayNum(S[id].last) < RECENT_DAYS));
    let keptN = 0, keptOf = 0;
    phones.forEach((p) => {
        const ws = onDay(p, t);
        if (ws.length) users.add(p.id);
        if (!ws.length) { if (t - p.last >= WIDGET_QUIET_DAYS && p.ws.some((w) => w.z === Infinity)) out.quiet++; }
        else {
            out.devices++; out.count += ws.length;
            if (p.last === t) out.today++;
            if (own(out.fonts, p.font)) out.fonts[p.font]++;
            const kinds = new Set(ws.map((w) => w.k)), groups = new Set(ws.map((w) => w.k.replace(/\d+$/, '')));
            kinds.forEach((k) => inc(out.kinds, k));
            groups.forEach((g) => inc(out.groups, g));
            if (groups.has('warn') && (groups.has('graph') || groups.has('text'))) out.both++;
            ws.forEach((w) => {
                if (!(w.h > 0)) return;
                out.sized++;
                out.sizes[w.h < WIDGET_LOW ? 0 : (w.h < WIDGET_MID ? 1 : 2)]++;
                if (w.full) out.full++;
            });
        }
        p.ws.forEach((w) => {
            if (t - w.a < 7 || t - w.a >= WIDGET_KEEP_DAYS + 7) return;
            const gone = w.z - w.a < 7;
            if (!gone && p.last - w.a < 7) return;   // 7일이 되기 전에 소식이 끊겼다 — 남았는지 모른다
            keptOf++; if (!gone) keptN++;
        });
    });
    out.users = users.size;
    if (keptOf) out.kept = { n: keptN, of: keptOf };
    for (let d = t - days + 1; d <= t; d++) {
        const row = { date: dayStr(d), n: null, add: 0, del: 0 };
        if (d >= start) {
            row.n = 0;
            phones.forEach((p) => {
                if (onDay(p, d).length) row.n++;
                p.ws.forEach((w) => { if (w.a === d) row.add++; if (w.z === d) row.del++; });
            });
            out.added += row.add; out.removed += row.del;
        }
        out.daily.push(row);
    }
    return out;
}

module.exports = {
    dayNum, dayStr, kstDay, recordInfo, status, patterns, alerts, jobs, funnel, zonesAll, dwell, widgets,
    RECENT_DAYS, DORMANT_DAYS, FREQ_DAILY, FREQ_OFTEN, RETENTION_WEEKS, NEW_AFTER_DAYS, VISIT_WINDOW_H, UNASSIGNED
};
