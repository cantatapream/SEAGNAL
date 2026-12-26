/**
 * ============================================================================
 * 파일명: watchdog/src/report.mjs
 * 역할  : 감시자가 쌓아 둔 기록(시간대별 응답 시간 · 나쁜 구간 · 서버 다시 시작 · 경고부터 끝까지의 「일」)을
 *         사람이 읽는 「정리」로 바꾼다 — 하루 정리 · 한 주 정리 · 몇 시간 정리 · 일 정리.
 *         관리자 앱의 [분석]·[브리핑]·[기록] 탭과 정기 브리핑 알림이 이 파일이 만든 문장을 그대로 쓴다.
 *         네트워크를 쓰지 않는 순수 함수다(검사 test_watchdog_logic 이 시간만 넣어 가며 돌린다).
 *         3단계(2026-12-16): 서버가 알려 준 값으로 감시 항목 8가지(checks) · 「살펴볼 것」의 서버 항목 · 브리핑 줄(dayLines · weekLines)도 만든다.
 *         ⚠여기서 만드는 것은 「보고」뿐이다. 경고할지·전용 CPU 로 올릴지는 logic.mjs 가 바깥에서 잰 응답 시간만으로 정한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : src/logic.mjs(kst · span · cost · sec) · src/traffic.mjs(서버가 알려 준 접속·요청·알림 — 있으면 정리에 붙인다)
 *  - 서버 API      : 없음(core.mjs 가 GET /api/report 로 내보낸다)
 *  - 마크업        : watchdog/public/index.html 의 분석·브리핑·기록 탭
 *  - 나를 쓰는 곳  : watchdog/src/core.mjs(tick 의 정기 브리핑 · afterwards 의 일 정리 · /api/report) · local_server/scripts/test_watchdog_logic.js
 * [로드 순서] ES 모듈. 앱(index2.html)과 무관.
 * [설계 문서] watchdog/DESIGN.md 「주기 분석과 브리핑」(사용자 원문 · 브리핑 종류 · 아직 못 넣은 것) · 「3단계 — 서버 값 받기」
 * ============================================================================
 */
import { kst, span, cost, sec, won, monthMin, feeOver, restWords } from './logic.mjs';
import { dayTraffic, trafficLine, rangeTraffic, weekTraffic, STALE_MIN, KNOWN_MIN, num } from './traffic.mjs';

const MIN = 60000, HOUR = 3600000, DAY = 86400000, WD = ['일', '월', '화', '수', '목', '금', '토'];
const p2 = (n) => String(n).padStart(2, '0');
const hm = (t) => kst(t).hm.slice(6);                                    // '13:02'
const weekday = (day) => new Date(day + 'T00:00:00Z').getUTCDay();       // 0=일 … 6=토
const dayLabel = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))} (${WD[weekday(day)]})`;
export const BRIEFS = ['daily', 'twice', 'weekly', 'hours', 'none'];
export const EVERY = [1, 2, 3, 4, 6, 8, 12];   // 「몇 시간마다」로 고를 수 있는 값 — 24 를 나누어떨어지게 해서 날마다 같은 시각에 온다
export const FEES = [0, 5, 10, 20];             // 이번 달 추가 요금 알림 기준(달러)으로 고를 수 있는 값 — 0 = 받지 않음. 기본 10(사용자 결정 2026-12-16 「10달러」)
/**
 * 설정 「알림 종류」에서 「울림 / 목록에만」을 고를 수 있는 서버 알림 묶음(고른 기능 4-21). 우리 앱 서버가 /api/push 본문의 group 칸에 싣는다(local_server/services/admin_push.js adminGroupFor — chat·claude·warn·data·etc).
 * 모르는 값이면 「그 밖」이다. urgent:true 가 실린 서버 알림과 묶음 칸이 아예 없는 서버 알림은 설정과 상관없이 늘 울린다(아래 ALWAYS 의 특보 쪽 — core.mjs /api/push).
 * alias = 서버가 이름을 한글로 보내도 받는다(옛 이름도 받아 둔다 — DESIGN.md 「고른 기능 1단계」).
 * [연계] ← kindOf · setPrefs · core.mjs /api/state(화면이 이 목록으로 스위치를 그린다)
 */
export const KINDS = [
    { id: 'ask', name: '문의', sub: '새 문의 · 댓글 신고', alias: ['문의', 'inquiry', 'chat'] },
    { id: 'claude', name: '클로드', sub: '클로드 답변 · 작업 실패', alias: ['클로드'] },
    { id: 'warn', name: '특보 — 급하지 않은 것', sub: '빈 통보문 감지 · 수집 완료', alias: ['특보', 'advisory', 'warning'] },
    { id: 'data', name: '자료와 저장 공간', sub: '너울 수집 실패 · 저장 공간 80%', alias: ['자료', '자료와 저장 공간', '저장 공간', 'storage'] },
    { id: 'etc', name: '그 밖', sub: '법령 개정 감지 · 새벽 점검 완료 (묶음 표시가 없는 서버 알림은 늘 울립니다)', alias: ['그 밖', '기타', 'other'] },
];
/** 끌 수도 「목록에만」으로 돌릴 수도 없는 알림 9가지(디자인 보고서 「제가 정한 것」 표 그대로). 화면의 자물쇠 줄이 이 글을 그대로 쓴다 [연계] → core.mjs /api/state → public/index.html */
export const ALWAYS = ['서버 경고와 허가 요청', '매일 9시 「감시 정상」 · 안 오면 감시자가 멈춘 것', '감시가 쉬었다 돌아옴', '전용 CPU 하루 넘게', '특보 자료가 새로 안 들어옴', '못 나간 특보 알림',
    '점검 모드로 특보 알림이 막힘', '방재기상플랫폼 로그인 실패 · 자식 해역 특보 갱신 멈춤', '통보문 확인 필요 · 통보문 수집 실패'];
/** 서버가 보낸 묶음 이름을 KINDS 의 id 로. 예: kindOf('문의') → 'ask' · kindOf('claude') → 'claude' · kindOf(undefined) → 'etc' @param {*} k @returns {string} [연계] ← core.mjs /api/push */
export function kindOf(k) { const x = String(k == null ? '' : k).trim(), hit = KINDS.find((o) => o.id === x || o.alias.includes(x)); return hit ? hit.id : 'etc'; }

/** 시간대 통계 여러 칸을 하나로 더한다. 예: sum([{n:60,okN:60,sum:1800,max:90,slow:0,down:0}]) → { n:60, avg:30, max:90, slow:0, down:0 } @param {Array<object|undefined>} list @returns {{n:number,avg:number|null,max:number,slow:number,down:number}} [연계] ← dayReport · rangeLine · weekReport */
function sum(list) {
    const t = { n: 0, okN: 0, sum: 0, max: 0, slow: 0, down: 0 };
    for (const b of list) if (b) { t.n += b.n; t.okN += b.okN; t.sum += b.sum; t.max = Math.max(t.max, b.max); t.slow += b.slow; t.down += b.down; }
    return { n: t.n, avg: t.okN ? Math.round(t.sum / t.okN) : null, max: t.max, slow: t.slow, down: t.down };
}
/** 응답 시간 두 값을 한 구절로. 예: speed({avg:30,max:800}) → '평균 응답 0.03초 · 가장 느렸던 응답 0.80초' · 한 번도 답이 없었으면 '응답한 적이 없습니다' [연계] ← 정리 문장들 */
const speed = (t) => (t.avg == null ? '응답한 적이 없습니다' : `평균 응답 ${sec(t.avg)}초 · 가장 느렸던 응답 ${sec(t.max)}초`);
/** 느림·장애 횟수를 한 구절로(1분에 한 번 재므로 횟수를 분으로 읽는다). 예: bad({slow:3,down:2}) → '느림 3분 · 장애 2분' [연계] ← 정리 문장들 */
const bad = (t) => `느림 ${t.slow}분 · 장애 ${t.down}분`;
/** 가장 느린 값 앞에 붙일 말 — 답이 없던 때가 섞여 있으면 「답이 온 것 가운데」라고 밝힌다(답이 없던 쪽이 더 나빴는데 그 값이 최악처럼 읽히지 않게). [연계] ← spanText · incidentReport */
const slowest = (down) => (down ? '답이 온 것 가운데 가장 느린 값' : '가장 느린 값');
/** 나쁜 구간 하나를 문장으로. 예: '13:00~13:06 응답이 나빴습니다 — 7분(느림 4분 · 장애 3분), 답이 온 것 가운데 가장 느린 값 4.2초' [연계] ← dayReport */
const spanText = (x) => `${hm(x.from)}~${x.open ? '지금' : hm(x.to)} 응답이 나빴습니다 — ${x.n}분(느림 ${x.n - x.down}분 · 장애 ${x.down}분)${x.max ? `, ${slowest(x.down)} ${sec(x.max)}초` : ''}`;
/** 끝난 구간과 지금 이어지는 구간을 한 줄로 세운다. [연계] ← dayReport · incidentReport */
const allSpans = (s) => [...s.spans, ...(s.bad && s.bad.n >= 2 ? [{ ...s.bad, open: true }] : [])];

/** 그때 다시 시작한 까닭(짧은 말). 예: why(s, at) → '새 버전 배포' · 모르면 '' [연계] ← dayReport · bootsNote */
const WHY_SHORT = { deploy: '새 버전 배포', same: '같은 버전 그대로 다시 뜸', grade: '감시자가 등급을 바꿈', restart: '손으로 다시 시작' };
const why = (s, at) => WHY_SHORT[(s.bootWhy || {})[at]] || '';
/**
 * 다시 시작한 때들의 까닭을 알림 문장에 붙일 괄호 한 구절로.
 * 예: bootsNote(s, [at]) → '(새 버전 배포)' · 여럿이면 '(새 버전 배포 2 · 같은 버전 그대로 다시 뜸 1)' · 까닭을 하나도 모르면 ''
 * @param {object} s @param {number[]} ats 다시 시작한 때들 @returns {string}
 * [연계] ← dayReport(→ dayLine) · rangeLine · weekReport
 */
function bootsNote(s, ats) {
    const names = ats.map((at) => why(s, at) || '까닭 모름'), kinds = [...new Set(names)];
    if (kinds.every((k) => k === '까닭 모름')) return '';
    return `(${kinds.length === 1 ? kinds[0] : kinds.map((k) => `${k} ${names.filter((x) => x === k).length}`).join(' · ')})`;
}

/**
 * 하루 정리를 만든다.
 * 예: dayReport(s, '2026-12-15', now, cfg).headline → '하루 내내 정상이었습니다'(30분 넘게 못 잰 날은 '잰 동안은 정상이었습니다' · 오늘이면 '오늘 잰 동안은 정상입니다') · .hours[13] → { avg:30, max:800, n:60, slow:0, down:0 }
 * @param {object} s 감시자 상태 @param {string} day 'YYYY-MM-DD'(한국 날짜) @param {number} now @param {object} cfg @param {object} [srv] 서버가 알려 준 자료(traffic.mjs — 없으면 응답 시간만으로 만든다)
 * @returns {object} { day, label, today, headline, n, avg, max, maxHour, slow, down, missing, hours[24], spans[], boots[], lines[], facts[], traffic }
 *   hours = 시간대별 값(잰 적이 없는 시간은 null) · spans = 나쁜 구간 문장 · lines = 그날 있었던 일을 시간 순서로 · facts = 브리핑에 쓰는 문장들
 *   traffic = 그날의 접속·요청·알림(traffic.mjs dayTraffic) — 그 문장들은 facts 와 lines 에도 들어간다
 * [연계] ← report · dayLine · weekReport / → index.html 분석 탭(하루 시간표 · 있었던 일) · 브리핑 탭(매일)
 */
export function dayReport(s, day, now, cfg, srv) {
    const buckets = Array.from({ length: 24 }, (_, h) => s.stats[`${day}T${p2(h)}`]), t = sum(buckets), today = kst(now).day === day;
    const hours = buckets.map((b) => (b ? { avg: b.okN ? Math.round(b.sum / b.okN) : null, max: b.max, n: b.n, slow: b.slow, down: b.down } : null));
    const maxHour = t.max ? buckets.findIndex((b) => b && b.max === t.max) : -1;
    // 이 날 재었어야 할 횟수(1분에 한 번) — 모자란 만큼은 「잰 기록이 없는 시간」이다. 조용한 것과 못 잰 것이 같아 보이지 않게 따로 말한다
    const expected = today ? Math.floor(((now + 9 * HOUR) % DAY) / MIN) + 1 : 1440, missing = Math.max(0, expected - t.n);
    // 자정을 넘긴 구간은 걸친 두 날 모두에 보인다(시작한 날에만 두면 다음 날은 「장애 10분」이라면서 구간 문장이 없다)
    const spans = allSpans(s).filter((x) => kst(x.from).day === day || kst(x.to).day === day), boots = s.boots.filter((at) => kst(at).day === day);
    const up = s.incidents.filter((i) => i.up && kst(i.to).day === day).reduce((a, i) => a + i.up, 0);
    const headline = !t.n ? '잰 기록이 없습니다' : t.slow + t.down ? `${bad(t)}이 있었습니다` : today ? (missing > 30 ? '오늘 잰 동안은 정상입니다' : '오늘은 지금까지 정상입니다') : missing > 30 ? '잰 동안은 정상이었습니다' : '하루 내내 정상이었습니다';
    const facts = [];
    if (t.n) facts.push(speed(t) + (maxHour >= 0 ? `(${maxHour}시대)` : ''));
    facts.push(...spans.map(spanText));
    if (boots.length) facts.push(`서버가 ${boots.length}번 다시 시작했습니다(${boots.map((at) => hm(at) + (why(s, at) ? ' ' + why(s, at) : '')).join(', ')}).`);
    // 새 버전을 올리며 다시 시작하던 때(그 앞 10분)의 느림·장애는 따로 짚는다 — 새 버전을 올린 날마다 「장애가 있었다」로만 읽히지 않게. 숨기지는 않는다(위 숫자에 그대로 들어 있다).
    // 까닭이 「새 버전 배포」로 확인된 다시 시작만 짚는다 — 장애 때문에 등급을 올려 생긴 재시작이나 서버가 스스로 다시 뜬 경우는 장애가 먼저라서 「다시 시작하던 때」라고 하지 않는다.
    const eased = boots.filter((at) => (s.bootBad || {})[at]);
    if (eased.length) facts.push(`위 느림·장애 가운데 ${eased.reduce((a, at) => a + s.bootBad[at], 0)}분은 새 버전을 올리며 서버가 다시 시작하던 때(${eased.map(hm).join(', ')} 앞 10분)에 있었습니다.`);
    if (up) facts.push(`전용 CPU 를 ${span(up)} 썼고 추가 요금은 ${cost(up, cfg)}입니다.`);
    if (t.n && missing > 30) facts.push(`⚠약 ${span(missing)} 동안은 잰 기록이 없습니다(감시자가 쉬었거나 감시를 시작하기 전입니다).`);
    const traffic = dayTraffic(srv, day);
    facts.push(...traffic.facts);
    const lines = [...spans.map((x) => ({ at: x.from, text: spanText(x) })), ...s.log.filter((e) => kst(e.at).day === day).map((e) => ({ at: e.at, text: e.text.slice(6) })), ...traffic.lines]
        .sort((a, b) => a.at - b.at).map((x) => x.text);
    return { day, label: dayLabel(day), today, headline, ...t, maxHour, missing, hours, spans: spans.map(spanText), boots: boots.map(hm), bootsNote: bootsNote(s, boots), lines, facts, traffic };
}

/** 하루 정리를 알림 한 줄로. 예: '하루 내내 정상이었습니다. 평균 응답 0.03초 · 가장 느렸던 응답 0.80초(13시대). 서버 다시 시작 2번. 접속 1,830번(가장 붐빈 13시대 420번).' @param {object} r dayReport 의 결과 @returns {string} [연계] ← briefs / → traffic.trafficLine */
export function dayLine(r) {
    return `${r.headline}.${r.n ? ` ${speed(r)}${r.maxHour >= 0 ? `(${r.maxHour}시대)` : ''}.` : ''}${r.boots.length ? ` 서버 다시 시작 ${r.boots.length}번${r.bootsNote}.` : ''}${r.n && r.missing > 30 ? ` ⚠잰 기록이 없는 시간 약 ${span(r.missing)}.` : ''}${trafficLine(r.traffic)}`;
}

/**
 * 방금 끝난 몇 시간을 알림 한 줄로(「몇 시간마다」 브리핑).
 * 예: rangeLine(s, <15:00>, 3, cfg, srv) → '12~15시: 정상. 평균 응답 0.03초 · 가장 느렸던 응답 0.40초. 접속 310번 · 요청 12,400건.'
 * @param {object} s @param {number} end 구간이 끝나는 정각(ms) @param {number} n 몇 시간 @param {object} cfg @param {object} [srv] 서버가 알려 준 자료 @returns {string}
 * [연계] ← briefs / → traffic.rangeTraffic
 */
export function rangeLine(s, end, n, cfg, srv) {
    const keys = Array.from({ length: n }, (_, i) => kst(end - (n - i) * HOUR).hourKey), t = sum(keys.map((k) => s.stats[k]));
    const bootAts = s.boots.filter((at) => at >= end - n * HOUR && at < end), boots = bootAts.length, missing = n * 60 - t.n;
    const head = `${kst(end - n * HOUR).hour}~${kst(end - 1).hour + 1}시`;
    if (!t.n) return `${head}: ⚠잰 기록이 없습니다(감시자가 쉬었습니다).`;
    return `${head}: ${t.slow + t.down ? bad(t) : '정상'}. ${speed(t)}.${boots ? ` 서버 다시 시작 ${boots}번${bootsNote(s, bootAts)}.` : ''}${missing > 10 ? ` ⚠잰 기록이 없는 시간 약 ${span(missing)}.` : ''}${rangeTraffic(srv, end, n)}`;
}

/**
 * 한 주 정리를 만든다(끝 날을 포함해 거꾸로 7일).
 * 예: weekReport(s, '2026-12-15', now, cfg).title → '12/9 (수) ~ 12/15 (화)' · .grid[6].slots[4] → { avg:30, bad:0 } (12~15시)
 * @param {object} s @param {string} endDay 마지막 날 'YYYY-MM-DD' @param {number} now @param {object} cfg @param {object} [srv] 서버가 알려 준 자료
 * @returns {object} { title, headline, facts[], rows[{label,avg,max,slow,down,n,visits}], grid[{label,slots[8]}], visits } — slots 는 3시간씩 묶은 평균(잰 적 없으면 null)
 *   visits = 요일 × 3시간 칸의 접속 수(traffic.mjs weekTraffic) · rows 의 visits = 그날 접속 수(자료가 없으면 null)
 * [연계] ← report · briefs(월요일) / → index.html 분석 탭(한 주) · 브리핑 탭(한 주)
 */
export function weekReport(s, endDay, now, cfg, srv) {
    const end = Date.parse(endDay + 'T00:00:00Z'), days = Array.from({ length: 7 }, (_, i) => new Date(end - (6 - i) * DAY).toISOString().slice(0, 10));
    const rs = days.map((d) => dayReport(s, d, now, cfg, srv)), visits = weekTraffic(srv, days, days.map(dayLabel)), t = sum(days.flatMap((d) => Array.from({ length: 24 }, (_, h) => s.stats[`${d}T${p2(h)}`])));
    const grid = days.map((d) => ({ label: dayLabel(d), slots: Array.from({ length: 8 }, (_, i) => { const x = sum([0, 1, 2].map((j) => s.stats[`${d}T${p2(i * 3 + j)}`])); return x.n ? { avg: x.avg, bad: x.slow + x.down } : null; }) }));
    // 가장 나빴던 3시간 칸 — 재긴 했는데 한 번도 답이 없던 칸(avg 가 null)이 가장 나쁘다. 그 칸을 건너뛰고 「평균 0.04초가 가장 느렸다」고 하지 않는다
    let worst = null;
    grid.forEach((g) => g.slots.forEach((x, i) => { const v = x ? (x.avg == null ? Infinity : x.avg) : -1; if (x && (!worst || v > worst.v)) worst = { v, avg: x.avg, text: `${g.label} ${i * 3}~${i * 3 + 3}시` }; }));
    const inWeek = (at) => at >= end - 6 * DAY - 9 * HOUR && at < end + DAY - 9 * HOUR, incs = s.incidents.filter((i) => inWeek(i.to)), up = incs.reduce((a, i) => a + i.up, 0);
    const live = !!s.inc && s.inc.from < end + DAY - 9 * HOUR;   // 아직 끝나지 않은 일 — 이것을 빼면 경고 중·전용 CPU 사용 중인데 「일은 없었습니다」라고 말한다
    const bootAts = s.boots.filter(inWeek), boots = bootAts.length, empty = rs.filter((r) => !r.n).length, top = rs.filter((r) => r.n && r.max === t.max)[0];
    const facts = [];
    if (t.n) {
        facts.push(speed(t) + (top && top.maxHour >= 0 ? `(${top.label} ${top.maxHour}시대)` : '') + '.');
        if (worst) facts.push(`응답이 가장 나빴던 시간대는 ${worst.text}입니다(${worst.avg == null ? '한 번도 답이 없었습니다' : `평균 ${sec(worst.avg)}초`}).`);
        if (incs.length) facts.push(`경고가 나거나 등급을 바꾼 일이 ${incs.length}번 끝났습니다. 전용 CPU ${span(up)}, 추가 요금 ${cost(up, cfg)}.`);
        if (live) facts.push('지금 진행 중인 일이 1번 있습니다(경고 중이거나 전용 CPU 사용 중).');
        if (!incs.length && !live) facts.push('경고가 나거나 등급을 바꾼 일은 없었습니다.');
        if (boots) facts.push(`서버가 ${boots}번 다시 시작했습니다${bootsNote(s, bootAts)}.`);
    }
    if (empty) facts.push(`⚠7일 가운데 ${empty}일은 잰 기록이 없습니다(감시를 시작하기 전이거나 감시자가 쉬었습니다).`);
    if (visits.fact) facts.push(visits.fact);
    return {
        title: `${rs[0].label} ~ ${rs[6].label}`, headline: !t.n ? '이 기간에는 잰 기록이 없습니다' : t.slow + t.down ? `${bad(t)}이 있었습니다` : '잰 동안은 내내 정상이었습니다', facts,
        rows: rs.map((r) => ({ label: r.label, n: r.n, avg: r.avg, max: r.max, slow: r.slow, down: r.down, visits: r.traffic.visits.some((v) => v != null) ? r.traffic.totalVisits : null })), grid, visits,
    };
}

/**
 * 「일」 하나(경고부터 정상으로 돌아올 때까지, 또는 손으로 올렸다 내릴 때까지)를 정리한다.
 * 예: incidentReport(s, s.incidents[0], now, cfg) → { title:'12/15 13:00 ~ 14:40 · 응답 장애', summary:'처음 나빠진 때부터 마무리까지 1시간 40분이고, 그 가운데 응답이 나빴던 시간은 8분입니다. 전용 CPU 1시간 30분, 추가 요금 약 0.10달러(약 140원).', lines:['13:02 서버 응답 장애 — 경고 보냄 (3분째)', …] }
 * @param {object} s @param {{from:number,to?:number,kind:string,up?:number}} inc to 가 없으면 진행 중 @param {number} now @param {object} cfg
 * @returns {{title:string, summary:string, lines:string[], open:boolean, from:number, to:number}} lines = 그 사이의 기록 줄(시간 순서) · from/to = 시작·끝 때(진행 중이면 to = now — 화면의 8일 띠가 그 일이 걸친 날을 가른다)
 * [연계] ← report · core.afterwards(「일 정리」 알림) / → index.html 브리핑 탭(일이 생겼을 때)
 */
export function incidentReport(s, inc, now, cfg) {
    const open = !inc.to, to = inc.to || now, raised = inc.kind.endsWith('올림'), name = raised ? inc.kind : `응답 ${inc.kind}`;
    const spans = allSpans(s).filter((x) => x.to >= inc.from && x.from <= to), max = Math.max(0, ...spans.map((x) => x.max));
    const badMin = spans.reduce((a, x) => a + x.n, 0), down = spans.reduce((a, x) => a + x.down, 0);
    const end = open ? '진행 중' : kst(to).day === kst(inc.from).day ? hm(to) : kst(to).hm;
    const tail = open ? '아직 끝나지 않았습니다.' : inc.up ? `전용 CPU ${span(inc.up)}, 추가 요금 ${cost(inc.up, cfg)}.` : '등급은 바꾸지 않았습니다.';
    // 길이는 「일」(경고~마무리 · 올림~내림)의 길이다. 응답이 나빴던 시간은 따로 말한다 — 안 그러면 올려 둔 1시간이 「장애가 1시간 이어졌다」로 읽힌다
    const length = raised ? `올린 때부터 내릴 때까지 ${span((to - inc.from) / MIN)}입니다.` : `처음 나빠진 때부터 마무리까지 ${span((to - inc.from) / MIN)}이고, 그 가운데 응답이 나빴던 시간은 ${badMin}분입니다.`;
    return {
        open, from: inc.from, to, title: `${kst(inc.from).hm} ~ ${end} · ${name}`,
        summary: `${length}${max ? ` ${slowest(down)} ${sec(max)}초.` : ''} ${tail}`,
        lines: s.log.filter((e) => e.at >= inc.from && e.at <= to).map((e) => e.text.slice(6)),
    };
}

/**
 * 정기 브리핑을 「할 일」에 보탠다 — 설정(s.prefs.brief)에 따라 매일 아침 알림에 어제 정리를 붙이거나, 따로 알림을 만든다.
 *  · daily  매일 09시 「감시 정상」에 어제 정리 한 줄          · twice  거기에 더해 21시 뒤 첫 확인 때 「오늘 정리」
 *  · weekly 월요일 09시 「감시 정상」에 지난 한 주 정리         · hours  N시간마다 정각 뒤 첫 확인 때 방금 끝난 N시간 정리
 *  · none   정리는 보내지 않는다(앱 화면에서만 본다)
 * ⚠매일 09시 「감시 정상」 자체는 어떤 설정에서도 나간다 — 그것은 브리핑이 아니라 「감시자가 살아 있다」는 신호라서, 끄면 감시자가 죽은 것과 서버가 멀쩡한 것이 같아 보인다.
 * 예: brief='hours'·every=3 이고 15:00 이 되면 → acts 에 { t:'push', title:'3시간 정리', body:'12~15시: 정상. …', open:'/#analysis', slot:'brief', calm:true } (open = 알림을 눌렀을 때 열 화면)
 *   slot = 알림 자리(새 정리가 앞의 것을 덮는다) · calm = 그 구간에 느림·장애가 없었다 — 「살펴볼 것」까지 없으면 applyLooks 가 「목록에만」으로 돌린다(설정 「별일 없으면 울리지 않기」)
 * @param {object} s 상태(보낸 표식 s.briefed 를 고친다) @param {Array} acts logic.step 이 돌려준 할 일(이 함수가 보탠다) @param {number} now @param {object} cfg @param {object} [srv] 서버가 알려 준 자료(있으면 접속·요청을 한 구절 붙인다)
 * [연계] ← core.tick(step 바로 뒤) / → dayLine · rangeLine · weekReport
 */
export function briefs(s, acts, now, cfg, srv) {
    const t = kst(now), p = s.prefs, daily = acts.find((a) => a.daily), yesterday = kst(now - DAY).day;
    // 3단계: 서버가 알려 준 일(끝내 못 나감 · 끊긴 특보 · 갑자기 꺼짐)은 「어제」 정리 끝에 · 처리할 것은 본문 둘째 줄(첫 줄은 applyLooks 가 넣는 살펴볼 것 — 디자인 보고서 「9시 알림 본문」)
    //   「자료 없음」 · 「나갔는지 모름」 줄은 알림에 붙이지 않는다(화면 카드에는 있다 — 서버 값을 아직 받지 않는 동안 매일 같은 줄이 붙지 않게)
    const srvTail = (lines) => lines.filter((x) => !/^특보 알림이 나갔는지 모름|자료 없음$/.test(x.text)).map((x) => ` ${x.text}.`).join('');
    // 어제 정리를 붙였으면 알림을 눌렀을 때 브리핑의 그날이 열린다(/#brief=YYYY-MM-DD — 사용자 2026-12-19 8일 띠). 붙이지 않으면 예전처럼 감시 화면(홈)
    if (daily && ['daily', 'twice', 'hours'].includes(p.brief)) { daily.body += ` · 어제: ${dayLine(dayReport(s, yesterday, now, cfg, srv))}${srvTail(dayLines(srv, yesterday, now))}`; daily.open = '/#brief=' + yesterday; }
    if (daily && p.brief === 'weekly' && weekday(t.day) === 1) { const w = weekReport(s, yesterday, now, cfg, srv); daily.body += ` · 지난 한 주(${w.title}): ${[w.headline + '.', ...w.facts].join(' ')}${srv ? srvTail(weekLines(srv, yesterday, now)) : ''}`; }
    const todo = daily && dayLines(srv, t.day, now).find((x) => x.text.startsWith('처리할 것'));
    if (todo) daily.body = `${todo.text}\n${daily.body}`;
    if (p.brief === 'twice' && t.hour >= 21 && s.briefed !== t.day) {
        s.briefed = t.day;
        const r = dayReport(s, t.day, now, cfg, srv);
        acts.push({ t: 'push', ask: false, open: '/#brief', slot: 'brief', calm: !(r.slow + r.down), title: '오늘 정리', body: dayLine(r) });
    }
    if (p.brief === 'hours') {
        const n = EVERY.includes(p.every) ? p.every : 3, slot = Math.floor(t.hour / n) * n, key = `${t.day}T${p2(slot)}/${n}`;
        if (s.briefed !== key) {
            s.briefed = key;
            const end = now - ((now + 9 * HOUR) % DAY) + slot * HOUR, line = rangeLine(s, end, n, cfg, srv);   // 그 구간이 끝난 정각(한국 시각 slot 시)
            const b = sum(Array.from({ length: n }, (_, i) => s.stats[kst(end - (n - i) * HOUR).hourKey]));   // 그 구간에 느림·장애가 있었나 — 없으면 calm(applyLooks 가 「목록에만」으로 돌릴 수 있다)
            if (daily) daily.body += ` · 방금 ${n}시간 — ${line}`; else acts.push({ t: 'push', ask: false, open: '/#analysis', slot: 'brief', calm: !(b.slow + b.down), title: `${n}시간 정리`, body: line });
        }
    }
}

// ───────── 3단계(2026-12-16) 서버가 알려 준 값 읽기 — 감시 항목(checks) · 살펴볼 것(LOOKS) · 브리핑 줄이 같이 쓴다. 판단(경고·전환)에는 쓰지 않는다 ─────────
/**
 * 특보 자료가 「새로 안 들어옴」으로 볼 시간(출처마다). 서버 코드의 기준을 그대로 쓴다(watchdog/DESIGN.md 「3단계」에 파일:줄):
 *  · bulletin(방재기상플랫폼 통보문) 10분 — 서버가 이만큼 목록을 못 받으면 앱의 특보 화면을 잠그고 통보문 기준 푸시를 멈춘다(local_server/services/bulletin_status.js STALE_MS)
 *  · mmis(기상청 MMIS) 5분 — 서버가 이만큼 이어서 못 받으면 관리자에게 수집 실패 알림을 보낸다(local_server/services/collect_fail_alert.js ITEMS.warnings.minFailMs). 둘 다 1분마다 받는다(scheduler.js 1분 마스터)
 */
export const WARN_LATE = { bulletin: 10 * MIN, mmis: 5 * MIN };
const DISK_PCT = 80;   // 저장 공간 「넘음」 기준 — 서버의 80% 알림(local_server/services/disk_usage.js WARN_PCT)과 같은 값
/** 서버 값 한 칸을 받은 지 12분 안인가(KNOWN_MIN). 예: known({ at: T }, T + 11분) → true · T + 13분 → false · known(null) → false [연계] ← checks · LOOKS · 브리핑 줄 */
const known = (x, now) => !!(x && x.at && now - x.at <= KNOWN_MIN * MIN);
/** 서버가 알려 준 일의 시각 — 오늘이면 '13:02', 아니면 '12/15 13:02'(「N분째」는 감시자가 직접 잰 것에만 쓴다 — 디자인 보고서 「제가 정한 것」) [연계] ← 서버 값 글들 */
const when = (at, now) => (kst(at).day === kst(now).day ? hm(at) : kst(at).hm);
/**
 * 특보 자료가 제때 들어오는가. 서버가 그 값을 알려 준 때(w.at)를 기준으로 잰다 — 감시자가 받아 온 뒤 흐른 몇 분을 「안 들어옴」으로 세지 않게.
 * 지금 쓰는 출처의 마지막 성공이 WARN_LATE 보다 오래면 late. 성공 기록이 없으면(서버가 막 떴다) 서버가 뜬 지 WARN_LATE 가 넘었을 때만 late(뜬 때부터) — 아니면 모름(null).
 * 예: warnFact({ source:'bulletin', bulletinOkAt:<13:02>, at:<13:20> }, srv) → { late:true, since:<13:02>, source:'bulletin', label:'통보문 기준' }
 * @param {object} w srv.warn @param {object} srv (since = 서버가 뜬 때) @returns {{late:boolean, since:number, source:string, label:string, boot?:boolean}|null} null = 모름
 * [연계] ← checks(warn) · LOOKS
 */
function warnFact(w, srv) {
    if (!w || !WARN_LATE[w.source]) return null;
    const label = w.source === 'bulletin' ? '통보문 기준' : 'MMIS 기준', ok = w.source === 'bulletin' ? w.bulletinOkAt : w.mmisOkAt, limit = WARN_LATE[w.source];
    if (ok) return { late: w.at - ok > limit, since: ok, source: w.source, label };
    const boot = Date.parse(srv.since || '');
    return Number.isFinite(boot) && w.at - boot > limit ? { late: true, since: boot, source: w.source, label, boot: true } : null;
}
/** 최근 24시간에 찾은 「다시 시작으로 끊긴 특보 알림」(찾은 때 차례). 받은 지 10분이 지나도 센다(지난 사실이다). [연계] ← LOOKS · checks(send) · report(roll) */
const cutsIn = (srv, now) => ((srv && srv.roll && srv.roll.interrupted) || []).filter((x) => now - x.foundAt < DAY);

/**
 * 감시 항목 8가지(계약 꼴 — 시안 watchlist_Watch*). 바깥에서 직접 확인한 둘(probe · fly)과 서버가 알려 준 여섯.
 * 서버가 알려 준 것은 받은 지 10분이 넘으면 「모름」이고 아랫글에 그때의 값을 남긴다(예: '20:50에는 20:38부터 새로 안 들어옴') — 그때 이상이었으면 was:'bad'(화면의 세모).
 * 한 번도 받은 적이 없으면 「아직 확인 전」 · 받았는데 서버가 그 칸을 주지 않았으면(옛 서버 · 서버가 못 셈) 「모름」. 0 이나 정상으로 적지 않는다.
 * 예: checks(s, srv, now, cfg) → { srvAt: <20:50>, list: [{ id:'probe', group:'outside', name:'서버 응답', level:'ok', text:'0.05초', sub:'' }, …] }
 * @param {object} s 감시자 상태 @param {object} [srv] 저장 칸 'srv' @param {number} now @param {object} cfg
 * @returns {{srvAt:number, list:Array<{id:string, group:'outside'|'server', name:string, level:'ok'|'bad'|'unknown', text:string, sub:string, was?:'bad'}>}}
 * [연계] ← core.mjs /api/state(checks) / → public/index.html 감시 항목 화면
 */
export function checks(s, srv, now, cfg) {
    const sv = srv || {}, list = [], add = (id, group, name, v) => list.push({ id, group, name, sub: '', ...v });
    // ① 서버 응답 — 감시자가 1분마다 직접 잰 값
    const l = s.last;
    add('probe', 'outside', '서버 응답', !l ? { level: 'unknown', text: '아직 확인 전', sub: '감시자가 아직 서버를 재지 않았습니다' }
        : now - l.at > cfg.GAP_MIN * MIN ? { level: 'unknown', text: '확인 멈춤', sub: `${when(l.at, now)}까지의 값 · ${l.ok ? sec(l.ms) + '초' : '응답 없음'}` }
            : l.level === 'ok' ? { level: 'ok', text: `${sec(l.ms)}초` }
                : { level: 'bad', text: l.ok ? `${sec(l.ms)}초 · ${l.level === 'slow' ? '느림' : '장애'}` : '응답 없음', sub: s.bad && s.bad.n ? `${l.level === 'slow' ? '느림' : '장애'} ${span(s.bad.n)}째` : '' });   // s.bad.n = 이어서 나빴던 확인 수(1분에 한 번 — 감시자가 직접 잰 것이라 「N분째」)
    // ② 서버 상태(Fly) — 감시자가 Fly 에 물어본 값(core.mjs flyMark)
    const f = s.fly, seen = f && f.seen, kind = (k) => (k === 'shared' ? '원래 등급' : k === 'performance' ? '전용 CPU' : k || '등급 모름');
    add('fly', 'outside', '서버 상태 (Fly)', !f ? { level: 'unknown', text: '아직 확인 전', sub: 'Fly 에 한 번도 물어보지 않았습니다' }
        : f.key ? { level: 'bad', text: '등급을 바꿀 수 없음', sub: `Fly 열쇠 문제 · ${when(f.at, now)} 확인` }
            : !f.ok ? { level: 'bad', text: '서버 회사(Fly)에 닿지 못함', sub: `올리기·내리기가 실패할 수 있습니다 · ${when(f.at, now)} 시도${seen ? ` · 마지막으로 읽은 것 ${when(seen.at, now)} ${seen.state === 'started' ? '켜져 있음' : seen.state}` : ''}` }
                : !seen ? { level: 'unknown', text: '서버 상태를 아직 읽지 못함', sub: `${when(f.at, now)} ${f.text}` }
                    : f.odd && s.phase !== 'up' ? { level: 'bad', text: `${seen.state === 'started' ? '켜져 있음' : seen.state} · 전용 CPU`, sub: '감시자가 올리지 않았습니다 · 스스로 안 내립니다' }
                        : { level: seen.state === 'started' ? 'ok' : 'bad', text: `${seen.state === 'started' ? '켜져 있음' : `${seen.state || '상태 모름'}`} · ${kind(seen.kind)}`, sub: seen.at < f.at ? `${when(seen.at, now)}에 읽은 값` : '' });
    // ③ 서버 자료 받아 오기 — 감시자가 10분마다 받아 오는 일 자체
    add('pull', 'server', '서버 자료 받아 오기', !sv.tried && !sv.at && !sv.err ? { level: 'unknown', text: '아직 확인 전', sub: '10분마다 받아 옵니다' }
        : !sv.at ? { level: 'bad', text: '한 번도 못 받음', sub: sv.err || '까닭이 기록되지 않았습니다' }
            : sv.err || now - sv.at > STALE_MIN * MIN ? { level: 'bad', text: `${when(sv.at, now)}부터 못 받음`, sub: sv.err || '까닭이 기록되지 않았습니다' }
                : { level: 'ok', text: `${when(sv.at, now)}에 받음` });
    /** 서버가 알려 준 칸 하나 — 받은 적 없음 · 칸 없음 · 10분 넘음을 먼저 가르고, 아니면 judge 의 판정. [연계] ← checks 안 */
    const fromSrv = (id, name, x, judge) => {
        if (!sv.at) return add(id, 'server', name, { level: 'unknown', text: '아직 확인 전' });
        if (!x || !x.at) return add(id, 'server', name, { level: 'unknown', text: '모름', sub: '서버가 이 값을 주지 않았습니다' });
        const v = judge(x);
        if (!known(x, now)) return add(id, 'server', name, { level: 'unknown', text: '모름', sub: `${when(x.at, now)}에는 ${v.text}`, ...(v.level === 'bad' ? { was: 'bad' } : {}) });
        add(id, 'server', name, v);
    };
    // ④ 특보 자료 받아 오기
    fromSrv('warn', '특보 자료 받아 오기', sv.warn, (w) => {
        const x = warnFact(w, sv);
        if (!x) return { level: 'unknown', text: '모름', sub: w.source ? '서버가 막 떠서 아직 받은 기록이 없습니다' : '서버가 어느 출처로 받는지 알려 주지 않았습니다' };
        return x.late ? { level: 'bad', text: `${x.boot ? '서버가 뜬 ' : ''}${when(x.since, now)}부터 새로 안 들어옴`, sub: x.source === 'bulletin' ? '통보문 기준 · 앱의 특보 화면이 잠겨 있습니다' : 'MMIS 기준 · 서버가 1분마다 다시 받는 중' }
            : { level: 'ok', text: `${x.label} ${when(x.since, now)}에 받음` };
    });
    // ⑤ 특보 알림 발송(출석부) — 급한 것부터 하나
    fromSrv('send', '특보 알림 발송', sv.roll, (r) => {
        const m = r.maint, p = r.pending, cuts = cutsIn(sv, now), d = r.dropped;
        if (m && m.on && m.blockedN > 0) return { level: 'bad', text: `점검 모드로 막힘 ${num(m.blockedN)}건`, sub: `${m.since ? when(m.since, now) + '부터 · ' : ''}켜 둔 동안 특보 알림이 나가지 않습니다` };
        if (p && p.n > 0) return { level: 'bad', text: `못 나간 알림 ${num(p.n)}건`, sub: `${p.oldest ? when(p.oldest, now) + '부터 · ' : ''}${m && m.on ? '점검 모드를 꺼야 다시 보냅니다' : '서버가 다시 보내는 중'}` };
        if (cuts.length) return { level: 'bad', text: `다시 시작으로 끊긴 알림 ${cuts.length}건`, sub: `${when(cuts[cuts.length - 1].at, now)} · 다 나갔는지 모릅니다` };
        const st = (r.sending || []).filter((x) => x.stale);   // 30분 넘게 안 끝난 「보내는 중」 — 보내다 예외로 멈춘 것일 수 있다(검토 M2)
        if (st.length) return { level: 'bad', text: `보내다 멈춘 듯한 알림 ${st.length}건`, sub: `${when(Math.min(...st.map((x) => x.at)), now)}부터 보내는 중 · 30분 넘게 안 끝남` };
        if (d && d.n > 0) return { level: 'bad', text: `끝내 못 나간 알림 ${num(d.n)}건`, sub: `${d.last ? when(d.last, now) + '에 버림 · ' : ''}24시간 넘게 못 보냈습니다` };
        if (m && m.on) return { level: 'bad', text: '점검 모드 켜짐', sub: `${m.since ? when(m.since, now) + '부터 · ' : ''}켜 둔 동안 특보 알림이 나가지 않습니다` };
        if (!p || !m || !d) return { level: 'unknown', text: '모름', sub: '서버가 다시 보낼 것 · 점검 모드를 읽지 못했습니다' };
        const day = kst(now).day, cut = sv.pushFrom && Date.parse(day + 'T00:00:00+09:00') < sv.pushFrom;
        return { level: 'ok', text: '다시 보낼 것 없음', sub: Array.isArray(sv.pushes) && !sv.pushErr && !cut ? `오늘 ${num(sv.pushes.filter((x) => kst(x.at).day === day).length)}번 보냄` : '' };
    });
    // ⑥ 관리자 알림 넘기기 — 서버가 뜬 뒤로 센 값(마지막 실패는 그 뒤에 성공할 때까지 남는다 — traffic.absorb)
    fromSrv('relay', '관리자 알림 넘기기', sv.relay && { ...sv.relay, at: sv.at }, (r) => {
        const x = r.lastFail;
        if (x && x.at >= r.lastOk) return { level: 'bad', text: `${when(x.at, now)}에 못 넘김`, sub: `「${x.title}」 알림 · ${r.lastOk ? `${when(r.lastOk, now)} 뒤로 성공 없음` : '서버가 뜬 뒤 성공 없음'}` };
        return r.lastOk ? { level: 'ok', text: `${when(r.lastOk, now)}에 넘김` } : { level: 'ok', text: '넘긴 알림 없음', sub: '서버가 뜬 뒤로' };
    });
    // ⑦ 자료 수집 — 지금 연달아 실패 중인 자료
    fromSrv('gaps', '자료 수집', sv.gaps, (g) => {
        if (!g.list) return { level: 'unknown', text: '모름', sub: '서버가 끊긴 자료를 세지 못했습니다' };
        if (!g.list.length) return { level: 'ok', text: '끊긴 것 없음' };
        const xs = [...g.list].sort((a, b) => (a.since || Infinity) - (b.since || Infinity));
        return { level: 'bad', text: `${xs.length}가지 끊김`, sub: `${xs[0].name}${xs[0].since ? ` ${when(xs[0].since, now)}부터` : ''}${xs.length > 1 ? ` · 외 ${xs.length - 1}가지` : ''}` };
    });
    // ⑧ 저장 공간
    fromSrv('disk', '저장 공간', sv.disk, (d) => (d.pct >= DISK_PCT ? { level: 'bad', text: `${d.pct}%`, sub: `${DISK_PCT}%를 넘음` } : { level: 'ok', text: `${d.pct}%` }));
    return { srvAt: sv.at || 0, list };
}

/**
 * 「살펴볼 것」 — 9시 알림 제목의 N가지와 본문 첫 줄(고른 기능 4-14·나-5). 사람이 손을 대야 할 수 있는 것만 고른다.
 * 항목마다 검사 함수 하나다(LOOKS) — 늘릴 때는 이 배열에 함수 하나를 더하면 된다. 함수는 (s, srv, now, cfg, more) 를 받아 항목 하나 또는 null 을 돌려준다.
 * level = 'red'(지금 알림·등급 변경이 막혀 있다) · 'yellow'(알아 둘 것). 빨강이 먼저, 같은 색 안에서는 배열 순서다.
 * ⚠서버가 알려 준 값(srv)은 「받아 오기가 멈췄다 · 서버가 알림을 넘기지 못했다」를 말할 때만 쓴다 — 경고·전환 판단에는 쓰지 않는다.
 * 예: lookItems(s, srv, now, cfg, { devices: 0 }) → [{ level:'red', text:'알림 받는 휴대폰이 없습니다', sub:'설정 맨 위 [이 휴대폰에서 알림 켜기]' }]
 * @param {object} s 상태 @param {object} [srv] 저장 칸 'srv'(없으면 서버 쪽 두 항목은 건너뛴다) @param {number} now @param {object} cfg
 * @param {{devices?:number}} [more] devices = 알림 받는 휴대폰 수(저장 칸 'subs' — 모르면 그 항목은 건너뛴다)
 * @returns {Array<{level:'red'|'yellow', text:string, sub:string}>}
 * [연계] ← core.judge(9시 알림 · 정리 브리핑) · core /api/state(looks — 화면용) / → applyLooks
 */
export function lookItems(s, srv, now, cfg, more = {}) {
    const out = [];
    for (const f of LOOKS) { const x = f(s, srv || null, now, cfg, more); if (x) out.push(x); }
    return [...out.filter((x) => x.level === 'red'), ...out.filter((x) => x.level !== 'red')];
}
const LOOKS = [
    // ── 서버가 알려 준 것(3단계 · 시안 home_Rows 의 빨강 차례: 지금 안전 정보가 안 가는 것부터). 받은 지 10분 안의 값만 — 낡았으면 아래 「서버 요약을 … 받지 못했습니다」가 대신 말한다 ──
    // 특보 자료가 새로 안 들어온다(기준 시간은 WARN_LATE — 서버 코드에서 정함)
    (s, srv, now) => {
        const w = srv && known(srv.warn, now) ? warnFact(srv.warn, srv) : null;
        if (!w || !w.late) return null;
        return w.source === 'bulletin' ? { level: 'red', text: `특보 통보문을 ${when(w.since, now)}부터 못 받음`, sub: '앱의 특보 화면이 잠겨 있습니다' }
            : { level: 'red', text: `특보 자료가 ${when(w.since, now)}부터 새로 안 들어옴`, sub: `앱의 특보는 ${when(w.since, now)} 것 · 서버가 1분마다 다시 받는 중` };
    },
    // 점검 모드로 특보 알림이 막혔다(막힌 것이 있을 때 — 없으면 아래 노란 줄)
    (s, srv, now) => {
        const m = srv && known(srv.roll, now) && srv.roll.maint;
        return m && m.on && m.blockedN > 0 ? { level: 'red', text: `점검 모드 ${m.since ? when(m.since, now) + '부터' : '켜짐'} · 막힌 알림 ${num(m.blockedN)}건`, sub: '켜 둔 동안 특보 알림이 나가지 않습니다(최근 24시간에 막힌 수)' } : null;
    },
    // 못 나가 다시 보내려고 기다리는 특보 알림
    (s, srv, now) => {
        const r = srv && known(srv.roll, now) ? srv.roll : null, p = r && r.pending;
        if (!p || !(p.n > 0)) return null;
        return { level: 'red', text: `못 나간 특보 알림 ${num(p.n)}건${p.oldest ? ` · ${when(p.oldest, now)}부터` : ''}`, sub: r.maint && r.maint.on ? '점검 모드를 꺼야 다시 보냅니다' : '기다리면 됩니다 · 서버가 다시 보내는 중' };
    },
    // 보내는 도중 서버가 꺼진 특보 알림 — 24시간 빨간 줄. 받은 지 10분이 지나도 남는다(지난 사실이다) · 사람이 끄는 길은 없다(디자인 보고서 「안전에서 나온 것」)
    (s, srv, now) => {
        const xs = cutsIn(srv, now);
        if (!xs.length) return null;
        const last = xs[xs.length - 1];
        return { level: 'red', text: `다시 시작으로 끊긴 특보 알림 · ${when(last.at, now)}${xs.length > 1 ? ` 외 ${xs.length - 1}건` : ''}`,
            sub: xs.every((x) => x.stale) ? '다시 시작 전에 이미 멈춰 있었을 수도 있습니다 · 다 나갔는지 모릅니다' : '다 나갔는지 모릅니다 · 특보 알림 발송에서 확인' };
    },
    // 알림 받는 휴대폰이 0대 — 이 알림도 아무 데도 가지 않는다. 화면에는 보인다
    (s, srv, now, cfg, m) => (m.devices === 0 ? { level: 'red', text: '알림 받는 휴대폰이 없습니다', sub: '설정 맨 위 [이 휴대폰에서 알림 켜기]' } : null),
    // Fly 열쇠가 없거나 받아 주지 않는다(401·403) — 경고가 나도 등급을 바꿀 수 없다
    (s) => (s.fly && s.fly.key ? { level: 'red', text: '등급을 바꿀 수 없음 · Fly 열쇠 문제', sub: `${kst(s.fly.at).hm} ${s.fly.text}` } : null),
    // 24시간 넘게 못 보내 끝내 버린 특보 알림(최근 24시간 — 서버 출석부)
    (s, srv, now) => {
        const d = srv && known(srv.roll, now) && srv.roll.dropped;
        return d && d.n > 0 ? { level: 'red', text: `끝내 못 나간 특보 알림 ${num(d.n)}건`, sub: `${d.last ? `${when(d.last, now)}에 마지막으로 버림 · ` : ''}24시간 넘게 못 보냈습니다(최근 24시간)` } : null;
    },
    // 이번 달 요금이 알림 기준을 넘었다 — 그 달이 끝날 때까지 계속 적는다(사용자 결정 2026-12-16)
    (s, srv, now, cfg) => (feeOver(s, now) ? { level: 'yellow', text: `이번 달 요금 알림 기준 ${s.prefs.fee}달러를 넘었습니다`, sub: `이번 달 ${won(monthMin(s, now), cfg)}(어림) · ${kst(s.fee.at).hm}에 넘음` } : null),
    // Fly 는 전용 CPU 라는데 감시자는 올리지 않았다(누가 직접 올렸거나 되돌리기가 안 된 것) — 요금이 감시자 어림 밖에서 나간다
    (s) => (s.fly && s.fly.odd && s.phase !== 'up' ? { level: 'yellow', text: '감시자가 올리지 않았는데 전용 CPU 입니다', sub: `${kst(s.fly.at).hm} Fly 에 물어본 값 · 이 시간은 요금 어림에 들어가지 않습니다` } : null),
    // 서버 요약(접속·요청)을 오래 못 받았다 — 정리 브리핑의 접속·요청이 빠진다
    (s, srv, now) => {
        if (!srv || !srv.tried) return null;
        if (!srv.at) return { level: 'yellow', text: '서버 요약을 한 번도 받지 못했습니다', sub: srv.err || '까닭이 기록되지 않았습니다' };
        // 서버 항목은 받은 지 KNOWN_MIN 이 넘으면 위에서 빠지므로 이 줄도 같은 때 뜬다 — 그 사이 「살펴볼 것」이 조용해지지 않게(3단계 합친 뒤 고침: 전에는 25분이라 15분 동안 비었다)
        return now - srv.at > KNOWN_MIN * MIN ? { level: 'yellow', text: `서버 요약을 ${when(srv.at, now)} 뒤로 받지 못했습니다`, sub: `${kst(srv.at).hm} 마지막으로 받음${srv.err ? ` · ${srv.err}` : ''}` } : null;
    },
    // 서버가 관리자 알림을 감시자에게 넘기지 못했다(마지막 실패가 마지막 성공보다 뒤) — 문의 알림 등이 안 왔을 수 있다
    (s, srv) => {
        const r = srv && srv.relay, f = r && r.lastFail;
        return f && f.at >= r.lastOk ? { level: 'yellow', text: '서버 알림 넘기기 실패', sub: `${kst(f.at).hm} 「${f.title}」 — ${f.why}` } : null;
    },
    // ── 서버가 알려 준 것(노랑 — 시안 home_Rows 의 차례) ──
    // 점검 모드가 켜져 있다(막힌 알림은 아직 없음)
    (s, srv, now) => {
        const m = srv && known(srv.roll, now) && srv.roll.maint;
        return m && m.on && !(m.blockedN > 0) ? { level: 'yellow', text: `점검 모드 ${m.since ? when(m.since, now) + '부터' : '켜짐'} · 막힌 알림 없음`, sub: '켜 둔 동안 특보 알림이 나가지 않습니다' } : null;
    },
    // 30분 넘게 안 끝난 「보내는 중」 특보 알림 — 보내다 멈춘 것일 수 있다(검토 M2 · 표식은 서버가 다시 뜰 때까지 남는다)
    (s, srv, now) => {
        const xs = srv && known(srv.roll, now) && Array.isArray(srv.roll.sending) ? srv.roll.sending.filter((x) => x.stale) : [];
        if (!xs.length) return null;
        const old = xs.reduce((a, x) => (x.at < a.at ? x : a));
        return { level: 'yellow', text: `보내다 멈춘 듯한 특보 알림 ${xs.length}건 · ${when(old.at, now)}부터`, sub: `${old.label ? `「${old.label}」 · ` : ''}30분 넘게 안 끝남 · 특보 알림 발송에서 확인` };
    },
    // 지금 끊겨 있는 자료(수집이 연달아 실패 중) — 서버가 관리자에게 알린 것(notified · 자료별 알림 기준을 넘은 것)만. 기준 전의 잠깐 실패는 감시 항목 화면에만(검토 M1)
    (s, srv, now) => {
        const g = srv && known(srv.gaps, now) && srv.gaps.list && srv.gaps.list.filter((x) => x.notified);
        if (!g || !g.length) return null;
        const xs = [...g].sort((a, b) => (a.since || Infinity) - (b.since || Infinity)), at = (x) => (x.since ? ` ${when(x.since, now)}` : '');
        return xs.length === 1 ? { level: 'yellow', text: `${xs[0].name}${at(xs[0])}${xs[0].since ? '부터' : ''} 끊김`, sub: xs[0].reason || '' }
            : { level: 'yellow', text: `끊긴 자료 ${xs.length}가지${xs[0].since ? ` · ${when(xs[0].since, now)}부터` : ''}`, sub: xs.slice(0, 3).map((x) => `${x.name}${at(x)}`).join(' · ') + (xs.length > 3 ? ` 외 ${xs.length - 3}가지` : '') };
    },
    // 저장 공간 80% 넘음(서버의 알림 기준과 같은 값 — local_server/services/disk_usage.js WARN_PCT)
    (s, srv, now) => {
        const d = srv && known(srv.disk, now) ? srv.disk : null;
        return d && d.pct >= DISK_PCT ? { level: 'yellow', text: `저장 공간 ${d.pct}% · ${DISK_PCT}% 넘음`, sub: '관리자 센터 「저장소」에서 봅니다' } : null;
    },
    // 지난 24시간에 감시가 쉬었다 — 그 사이 일은 모른다
    (s, srv, now) => {
        const rs = (s.rests || []).filter((r) => r.to > now - DAY);
        return rs.length ? { level: 'yellow', text: `감시가 ${restWords(rs[rs.length - 1], now)} 쉬었습니다${rs.length > 1 ? ` 외 ${rs.length - 1}번` : ''}`, sub: '그 사이 서버를 확인하지 못했습니다(지난 24시간)' } : null;
    },
];

/**
 * 「살펴볼 것」을 알림에 반영한다.
 *  · 매일 9시 알림 — 제목 「감시 정상 · 살펴볼 것 N가지」(0이면 「감시 정상」 그대로), 본문 첫 줄은 가장 급한 것 하나(사용자 결정 2026-12-16)
 *  · 별일 없는 정리 브리핑(calm) — 설정 「별일 없으면 울리지 않기」(prefs.hush)가 켜져 있고 살펴볼 것도 없으면 only(울리지 않고 목록에만)
 * 예: applyLooks(acts, [{text:'알림 받는 휴대폰이 없습니다'}], s) → 9시 알림 title '감시 정상 · 살펴볼 것 1가지', body '알림 받는 휴대폰이 없습니다\n감시자가 살아 있습니다. …'
 * @param {Array} acts 할 일(고친다) @param {Array} looks lookItems 의 결과 @param {object} s @returns {void}
 * [연계] ← core.judge(briefs 뒤) / → core.notify(only 면 휴대폰을 깨우지 않는다)
 */
export function applyLooks(acts, looks, s) {
    for (const a of acts) {
        if (a.t !== 'push') continue;
        if (a.daily) { if (looks.length) { a.title = `감시 정상 · 살펴볼 것 ${looks.length}가지`; a.body = `${looks[0].text}\n${a.body}`; } }
        else if (a.slot === 'brief' && a.calm && s.prefs.hush && !looks.length) a.only = true;
    }
}

/** 알림 설정을 한 줄로(저장했을 때의 답 · 기록). 예: '정리 브리핑 매일 아침 9시 · 별일 없으면 울리지 않음 · 일이 끝난 뒤 보고 울림 · 서버 다시 시작 목록에만 · 요금 알림 10달러' @param {object} p s.prefs @param {string} text setPrefs 가 돌려준 주기 글 @returns {string} [연계] ← core /api/prefs */
export function prefsText(p, text) {
    const only = (p.only || []).map((id) => (KINDS.find((k) => k.id === id) || {}).name).filter(Boolean);
    return `정리 브리핑 ${text}${p.hush ? ' · 별일 없으면 울리지 않음' : ''} · 일이 끝난 뒤 보고 ${p.after ? '울림' : '목록에만'} · 서버 다시 시작 ${p.boot ? '울림' : '목록에만'}${p.deploy === false ? ' · 새 버전 올리기 실패 목록에만' : ''} · 요금 알림 ${p.fee ? p.fee + '달러' : '받지 않음'}${only.length ? ` · 목록에만: ${only.join(', ')}` : ''}`;
}

/**
 * 브리핑 설정을 바꾼다(모르는 값은 버리고 지금 값을 둔다). 화면은 바꾼 칸 하나만 보낸다.
 * 주기(brief·every)가 실제로 바뀐 순간에는 지금 구간을 이미 보낸 것으로 쳐서, 다음 정각부터 온다 — 안 그러면 바꾸자마자 지난 구간의 정리가 바로 온다.
 * 다른 칸(일이 끝난 뒤 보고 · 다시 시작 알림)만 바꿨을 때는 그 표식을 건드리지 않는다 — 건드리면 정각 직후에 체크 하나 바꾼 것으로 그 구간 정리가 사라진다.
 * 예: setPrefs(s, { brief:'hours', every:6 }, now) → s.prefs = { brief:'hours', every:6, after:true, boot:false, hush:true, fee:10, only:[] } · 돌려주는 값 { changed:true, text:'6시간마다' }
 *     setPrefs(s, { mute:{ kind:'ask', on:true } }, now) → s.prefs.only = ['ask'] (문의 알림은 울리지 않고 목록에만) · setPrefs(s, { fee:20 }, now) → 요금 알림 기준 20달러
 * @param {object} s @param {object} body 화면이 보낸 값 { brief?, every?, after?, boot?, deploy?, hush?, fee?, mute?:{kind,on} } @param {number} now
 * @returns {{changed:boolean, text:string}} changed = 무엇이든 실제로 바뀌었나 · text = 지금 주기를 말로
 * [연계] ← core.handle(POST /api/prefs)
 */
export function setPrefs(s, body, now) {
    const p = s.prefs, t = kst(now), before = JSON.stringify(p), cycle = `${p.brief}/${p.every}`;
    if (BRIEFS.includes(body.brief)) p.brief = body.brief;
    if (typeof body.every === 'number' && EVERY.includes(body.every)) p.every = body.every;
    if (typeof body.after === 'boolean') p.after = body.after;
    if (typeof body.boot === 'boolean') p.boot = body.boot;
    if (typeof body.deploy === 'boolean') p.deploy = body.deploy;   // 새 버전이 올라가지 못했을 때(고른 기능 4-26)
    if (typeof body.hush === 'boolean') p.hush = body.hush;
    if (typeof body.fee === 'number' && FEES.includes(body.fee)) p.fee = body.fee;
    // 묶음 하나를 「목록에만」(on:true) · 「울림」(on:false)으로. KINDS 에 없는 것(늘 울리는 것 · 모르는 이름)은 받지 않는다
    const m = body.mute;
    if (m && typeof m === 'object' && typeof m.on === 'boolean' && KINDS.some((k) => k.id === m.kind)) {
        const set = new Set((p.only || []).filter((x) => x !== m.kind)); if (m.on) set.add(m.kind);
        p.only = KINDS.map((k) => k.id).filter((id) => set.has(id));
    }
    if (cycle !== `${p.brief}/${p.every}`) {
        if (p.brief === 'hours') s.briefed = `${t.day}T${p2(Math.floor(t.hour / p.every) * p.every)}/${p.every}`;
        if (p.brief === 'twice' && t.hour >= 21) s.briefed = t.day;
    }
    return { changed: before !== JSON.stringify(p), text: { daily: '매일 아침 9시', twice: '하루 두 번(9시 · 21시)', weekly: '일주일에 한 번(월요일 9시)', hours: `${p.every}시간마다`, none: '받지 않음(앱 화면에서만)' }[p.brief] };
}

/** 홈 그래프 말풍선의 사건을 이만큼까지만 싣는다(최근 것부터). 넘치면 marks().from 이 「이보다 앞의 일은 모름」을 알린다 — 없으면 배포·알림이 쏟아진 주에 /api/report 가 끝없이 커진다 */
export const MARKS_MAX = 150;
/** 다시 시작한 까닭(말풍선의 긴 말). 「같은 버전」은 새 버전을 올린 것이 아니라고 밝힌다 — 사용자가 「배포 때문에 느려졌나」를 묻는 자리라서 [연계] ← marks */
const WHY_LONG = { deploy: '새 버전 배포', same: '같은 버전 그대로 다시 뜸(새 버전을 올린 것이 아님)', grade: '감시자가 등급을 바꿈' };
/**
 * 홈 그래프의 말풍선과 작은 표시에 쓸 「그때 있었던 일」 목록을 만든다(최근 7일). 감시자가 이미 가진 기록과, 서버가 10분마다 알려 준 시간별 값만 쓴다 — 새로 모으는 것은 없다.
 *  · ev = 사건 { at, k, t, to? } — k(종류): deploy(새 버전 배포로 다시 시작) · boot(그 밖의 다시 시작 — 까닭은 t 에) · alert(경고 — 이때부터 나빠짐) · calm(등급을 바꾸지 않고 정상으로 돌아옴)
 *        · up(전용 CPU 로 올림) · down(원래 등급으로 되돌림) · rest(감시가 쉼 — to 까지) · span(느림·장애가 이어진 구간 — to 까지) · push(서버가 앱 사용자에게 보낸 알림 — 서버가 알려 준 값)
 *    올린 때: 경고 없이 올린 일은 그 일의 시작(= 올린 때) · 경고를 거쳐 올린 일은 「되돌린 때 − 쓴 분」(분 단위로 반올림된 값이라 1분 안쪽으로 어긋날 수 있다) · 지금 올려 둔 것은 올린 때 그대로
 *  · load = 서버가 알려 준 시간별 값 { h(1970년부터 센 시간 수), v(접속 수), r(요청 수), q(3초 넘은 요청 수), m(요청 수를 받아 온 분 수) } — 그 시간 전체의 값이다. 모르는 칸은 null(0 과 섞지 않는다).
 *    서버 쪽 값이 늘면(예: 무거웠던 기능) 이 함수의 load 칸 하나와 화면(index.html LOAD_SAY) 한 줄을 더하면 된다.
 *  · from = 이때부터의 일은 다 실었다. 목록이 넘쳐(MARKS_MAX · 감시자 목록의 LIST_MAX · 서버 알림의 넘침) 앞의 일이 빠졌으면 그 때 — 화면은 그보다 앞을 「모름」으로 적는다.
 *  · loadAt = 서버 값을 마지막으로 받은 때(받은 적이 없으면 0 — 화면이 「아직 받지 못함」과 「그 시간 값 없음」을 가른다)
 * ⚠보여 주기에만 쓴다. 경고·전환 판단에는 쓰지 않는다(서버 값은 서버가 멈추면 같이 끊긴다).
 * 예: marks(s, now, cfg, srv).ev → [{ at: <08:20>, k: 'deploy', t: '서버 다시 시작 — 새 버전 배포 · 그 앞 10분에 느림·장애 3분' }, …]
 * @param {object} s 감시자 상태 @param {number} now @param {object} cfg @param {object} [srv] 서버가 알려 준 자료(저장 칸 'srv')
 * @returns {{from:number, ev:Array<{at:number,k:string,t:string,to?:number}>, load:Array<object>, loadAt:number}}
 * [연계] ← report(→ core.mjs GET /api/report 의 marks) / → public/index.html spark(작은 표시) · tipText(말풍선)
 */
export function marks(s, now, cfg, srv, hrs) {
    const start = now - 7 * DAY, ev = [], cuts = [start];
    const add = (at, k, t, to) => { if ((to || at) > start && at <= now) ev.push(to ? { at, k, t, to } : { at, k, t }); };
    const full = (list) => list.length >= cfg.LIST_MAX;   // 감시자 목록이 가득 찼으면 그보다 앞의 것은 밀려났을 수 있다
    for (const at of s.boots) {
        const w = (s.bootWhy || {})[at], bad = (s.bootBad || {})[at];
        add(at, w === 'deploy' ? 'deploy' : 'boot', `서버 다시 시작 — ${WHY_LONG[w] || '까닭 모름'}${bad ? ` · 그 앞 10분에 느림·장애 ${bad}분` : ''}`);
    }
    if (full(s.boots)) cuts.push(s.boots[0]);
    for (const i of [...s.incidents, ...(s.inc ? [{ ...s.inc, open: true }] : [])]) {
        const alerted = i.kind === '느림' || i.kind === '장애';
        if (alerted) add(i.from, 'alert', `경고 — 응답 ${i.kind}(이때부터 나빠짐)${i.open ? ' · 지금도 진행 중' : ''}`);
        if (i.open) continue;
        if (i.up) {
            add(alerted ? i.to - i.up * MIN : i.from, 'up', `전용 CPU 로 올림${alerted ? '' : `(${i.kind})`}`);
            add(i.to, 'down', `원래 등급으로 되돌림 — 전용 CPU ${span(i.up)} 사용`);
        } else if (alerted) add(i.to, 'calm', '응답이 정상으로 돌아옴 — 경고 풀림(등급은 바꾸지 않음)');
    }
    if (full(s.incidents)) cuts.push(s.incidents[0].from);
    if (s.phase === 'up') add(s.upAt, 'up', `전용 CPU 로 올림(${s.upBy === 'auto' ? '자동' : '손으로'}) · 지금도 사용 중`);
    for (const x of allSpans(s)) add(x.from, 'span', `응답이 나빴음 — ${x.n}분(느림 ${x.n - x.down}분 · 장애 ${x.down}분)${x.max ? `, ${slowest(x.down)} ${sec(x.max)}초` : ''}`, x.open ? Math.max(x.to, x.from + 1) : x.to);
    if (full(s.spans)) cuts.push(s.spans[0].from);
    for (const r of s.rests || []) add(r.from, 'rest', '감시가 쉼 — 그 사이 서버를 확인하지 못함', r.to);
    const sv = srv || {};
    // 알림 제목은 30자까지만(말풍선 한 줄 · 답 크기 — 서버가 준 제목은 60자까지 받아 둔다)
    for (const x of sv.pushes || []) add(x.at, 'push', `서버가 알림 「${x.title.length > 30 ? x.title.slice(0, 30) + '…' : x.title}」 ${num(x.count)}명에게 보냄${x.missed ? `(못 받은 기기 ${num(x.missed)})` : ''}`);
    if (sv.pushFrom) cuts.push(sv.pushFrom);
    ev.sort((a, b) => a.at - b.at);
    if (ev.length > MARKS_MAX) { ev.splice(0, ev.length - MARKS_MAX); cuts.push(ev[0].at); }
    // 서버가 알려 준 시간별 값 — 칸 이름은 한국 시각의 「YYYY-MM-DDTHH」. r·q 는 그 시간에 요청 수를 받아 온 분(m)이 있을 때만 안다
    // 3단계: 서버가 시간마다 알려 준 값(hrs.h — 감시자가 날마다 쌓아 둔 것)이 있는 시간에는 err · cut · top · lagMax · cpuBusy · cpuSteal 을 더 싣는다(그 시간 칸이 있을 때만 · null = 모름).
    //   그 칸만 있는 시간(접속·요청 수를 못 받은 시간)도 싣는다 — v·r·q 는 null(모름)
    const sh = (hrs && hrs.h) || {};
    const load = [...new Set([...Object.keys(sv.hours || {}), ...Object.keys(sh)])].map((k) => ({ k, h: Date.parse(k + ':00:00+09:00') / HOUR, ...((sv.hours || {})[k] || {}) })).filter((h) => h.h * HOUR > start - HOUR)
        .sort((a, b) => a.h - b.h).map((h) => {
            const x = sh[h.k], row = { h: h.h, v: h.v == null ? null : h.v, r: h.m > 0 ? h.r : null, q: h.m > 0 ? h.q : null, m: Math.round(h.m || 0) };
            if (x) { Object.assign(row, { err: x.err ?? null, cut: x.cut ?? null, top: x.top ?? null, lagMax: x.lagMax ?? null }); if (x.cpuBusy != null) row.cpuBusy = x.cpuBusy; if (x.cpuSteal != null) row.cpuSteal = x.cpuSteal; }
            return row;
        });
    return { from: Math.max(...cuts), ev, load, loadAt: sv.at || 0 };
}

/**
 * 관리자 앱의 분석·브리핑·기록 탭이 쓰는 자료를 한 번에 만든다.
 * 예: report(s, now, cfg).days[0].label → '12/15 (화)'(오늘) · .week.title · .incidents[0].title · .log[0] → 가장 최근 기록 줄
 * @param {object} s @param {number} now @param {object} cfg @param {object} [srv] 서버가 알려 준 자료(core 가 저장 칸 'srv' 에서 읽어 넘긴다)
 * @returns {{days:object[], week:object, incidents:object[], log:string[]}} days = 오늘부터 거꾸로, 잰 기록이 있는 가장 오래된 날까지(오늘은 늘 넣는다)
 * [연계] ← core.handle(GET /api/report) / → index.html
 */
export function report(s, now, cfg, srv, hrs) {
    // 오늘부터 거꾸로, 잰 기록이 있는 가장 오래된 날까지. 그 사이에 통째로 못 잰 날은 빼지 않는다(빼면 「그날은 못 쟀다」는 사실이 목록에서 사라진다)
    const all = Array.from({ length: 8 }, (_, i) => dayReport(s, kst(now - i * DAY).day, now, cfg, srv)), today = kst(now).day;
    let last = 0; all.forEach((r, i) => { if (r.n) last = i; });
    const days = all.slice(0, last + 1);
    return {
        days, week: weekReport(s, today, now, cfg, srv),
        incidents: [...(s.inc ? [s.inc] : []), ...s.incidents.slice().reverse()].map((i) => incidentReport(s, i, now, cfg)),
        log: s.log.slice().reverse().map((e) => e.text),
        marks: marks(s, now, cfg, srv, hrs),   // 홈 그래프의 말풍선과 작은 표시(최근 7일) — 이미 1분에 한 번 받아 가는 이 답에 싣는다(상태 답은 15초마다라 무겁게 하지 않는다)
        ...srvReport(srv, now, hrs),
        // 브리핑 카드에 붙는 줄(시안 watchlist_Brief*) — 날마다 · 한 주. 줄 = { text, sub }
        briefs: { days: Object.fromEntries(days.map((r) => [r.day, dayLines(srv, r.day, now)])), week: weekLines(srv, today, now) },
    };
}

/**
 * /api/report 에 싣는 서버 값(3단계 · 계약 꼴 — /home/user/stage3/BRIEF.md 「서로 맞출 자료 꼴」). 모르는 것은 null(0 이 아니다).
 *  · roll = 특보 알림 발송 출석부. known = 받은 지 10분 안. 받은 적이 없거나 서버가 출석부를 못 만들었으면 sending · pending · dropped · maint 가 null. interrupted = 최근 24시간
 *  · srvHours · screen = 감시자가 쌓은 8일치(서버는 26시간만 든다) — 칸이 없는 시간은 모름
 *  · warn · apps · disk 의 at = 감시자가 받은 때 · boot.at = 서버가 켜진 때 · gaps = 끊긴 자료 목록(받은 때는 marks.loadAt)
 * 예: srvReport(srv, now, hrs).roll → { at:<20:50>, known:true, sending:[], pending:{n:0,oldest:null}, dropped:{n:0,last:null}, maint:{on:false,…}, interrupted:[] }
 * @param {object} [srv] @param {number} now @param {{h:object,s:object}} [hrs] core.mjs hourDays 가 읽은 날짜별 칸 @returns {object}
 * [연계] ← report / → public/index.html 특보 알림 발송 · 분석(서버 속 사정 · 화면 오류) · 브리핑
 */
function srvReport(srv, now, hrs) {
    const sv = srv || {}, r = sv.roll, from = kst(now - 192 * HOUR).hourKey, cut = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k > from).sort());
    return {
        roll: { at: (r && r.at) || 0, known: known(r, now), sending: r ? r.sending : null, pending: r ? r.pending : null, dropped: r ? r.dropped : null, maint: r ? r.maint : null,
            interrupted: cutsIn(sv, now).map((x) => ({ at: x.at, label: x.label, foundAt: x.foundAt, stale: x.stale })) },
        srvHours: cut(hrs && hrs.h), screen: cut(hrs && hrs.s),
        boot: sv.boot || null, apps: sv.apps || null, disk: sv.disk || null, gaps: sv.gaps ? sv.gaps.list : null, warn: sv.warn || null,
    };
}

/**
 * 하루 브리핑 카드에 붙는 서버 쪽 줄(시안 watchlist_BriefSend · BriefTodo). 일이 있을 때만 줄이 생긴다.
 *  · 오늘: 처리할 것 N건(가장 오래된 것 · 몇 시 값) · 못 나간 특보 알림(받은 지 10분 안일 때)
 *  · 그날: 끝내 못 나간 특보 알림(최근 24시간 출석부 — 마지막으로 버린 때가 그날이면) · 다시 시작으로 끊긴 특보 알림 · 서버가 갑자기 꺼졌다 켜짐
 *  · 서버 자료를 한 번도 못 받은 날: 「특보 알림이 나갔는지 모름」(0 번이라고 하지 않는다)
 * 예: dayLines(srv, '2026-12-16', now) → [{ text:'처리할 것 3건 · 문의 답장 2 · 정하실 것 1', sub:'가장 오래된 것 12/14 09:10부터 · 08:50 값' }]
 * @param {object} [srv] @param {string} day 한국 날짜 @param {number} now @returns {Array<{text:string, sub:string}>}
 * [연계] ← report(briefs.days) · briefs(9시 알림 「어제」)
 */
export function dayLines(srv, day, now) {
    const sv = srv || {}, out = [], today = day === kst(now).day, r = sv.roll;
    if (today && known(sv.todo, now)) {   // 낡은 값을 지금 것처럼 적지 않는다(검토 L2)
        const t = sv.todo, parts = [['문의 답장', t.inquiry], ['정하실 것', t.decide], ['통보문 확인', t.bulletin], ['댓글 신고', t.report]], n = parts.reduce((a, [, v]) => a + (v || 0), 0), unk = parts.filter(([, v]) => v == null).map(([k]) => k);
        if (n) out.push({ text: `처리할 것 ${num(n)}건 · ${parts.filter(([, v]) => v > 0).map(([k, v]) => `${k} ${num(v)}`).join(' · ')}`, sub: `${t.oldest ? `가장 오래된 것 ${when(t.oldest, now)}부터 · ` : ''}${hm(t.at)} 값${unk.length ? ` · ${unk.join('·')} 모름` : ''}` });
    }
    if (today && known(r, now) && r.pending && r.pending.n > 0) out.push({ text: `못 나간 특보 알림 ${num(r.pending.n)}건${r.pending.oldest ? ` · ${when(r.pending.oldest, now)}부터` : ''}`, sub: `서버 값 ${hm(r.at)}` });
    if (r && r.dropped && r.dropped.n > 0 && r.dropped.last && kst(r.dropped.last).day === day) out.push({ text: `끝내 못 나간 특보 알림 ${num(r.dropped.n)}건`, sub: `최근 24시간 · 마지막으로 버린 때 ${hm(r.dropped.last)} · 서버 값 ${when(r.at, now)}` });
    const cuts = ((r && r.interrupted) || []).filter((x) => kst(x.at).day === day);
    if (cuts.length) out.push({ text: `다시 시작으로 끊긴 특보 알림 ${cuts.length}건 · ${cuts.map((x) => hm(x.at)).join(', ')}`, sub: '다 나갔는지 모릅니다' });
    const sudden = (sv.boots || []).filter((b) => b.last === 'sudden' && kst(b.at).day === day);
    if (sudden.length) out.push({ text: `서버가 갑자기 꺼졌다 켜짐 · ${sudden.map((b) => hm(b.at)).join(', ')}`, sub: '정상 종료 표시 없이 다시 켜졌습니다' });
    if (!dayTraffic(srv, day).have) out.push({ text: '특보 알림이 나갔는지 모름 — 서버 자료를 못 받은 날', sub: '' });
    return out;
}

/**
 * 한 주 브리핑 카드에 붙는 서버 쪽 줄(시안 watchlist_BriefWeek). 옛 버전 앱 한 줄(자료가 없으면 「자료 없음」 — 0대라고 적지 않는다) · 갑자기 꺼짐 · 다시 시작으로 끊긴 특보 알림.
 * 예: weekLines(srv, '2026-12-15', now) → [{ text:'옛 버전 앱을 쓰는 휴대폰 41대 · 5%', sub:'최근 7일에 앱을 연 812대 가운데 · 최신 2.4.1 · 08:50 값' }]
 * @param {object} [srv] @param {string} endDay 마지막 날 @param {number} now @returns {Array<{text:string, sub:string}>} [연계] ← report(briefs.week) · briefs(월요일 9시)
 */
export function weekLines(srv, endDay, now) {
    const sv = srv || {}, a = sv.apps, out = [], start = Date.parse(endDay + 'T00:00:00+09:00') - 6 * DAY, end = start + 7 * DAY, inWeek = (at) => at >= start && at < end;
    out.push(a ? { text: `옛 버전 앱을 쓰는 휴대폰 ${num(a.old)}대${a.total ? ` · ${Math.round((a.old / a.total) * 100)}%` : ''}`, sub: `최근 7일에 앱을 연 ${num(a.total)}대 가운데 · 최신 ${a.latest}${a.unknown ? ` · 버전 모름 ${num(a.unknown)}대` : ''} · ${when(a.at, now)} 값` }
        : { text: '옛 버전 앱을 쓰는 휴대폰 자료 없음', sub: '' });
    const sudden = (sv.boots || []).filter((b) => b.last === 'sudden' && inWeek(b.at)).length, cuts = ((sv.roll && sv.roll.interrupted) || []).filter((x) => inWeek(x.at)).length;
    if (sudden) out.push({ text: `서버가 갑자기 꺼졌다 켜짐 ${sudden}번`, sub: '감시자가 받아 둔 서버 켜짐 기록으로 셈' });
    if (cuts) out.push({ text: `다시 시작으로 끊긴 특보 알림 ${cuts}건`, sub: '다 나갔는지 모릅니다' });
    return out;
}
