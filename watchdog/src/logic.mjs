/**
 * ============================================================================
 * 파일명: watchdog/src/logic.mjs
 * 역할  : 서버 바깥 감시자의 「판단」만 모은 파일. 1분마다 잰 응답 시간을 받아
 *         경고할지 · 전용 CPU 로 올릴지 · 원래대로 내릴지 · 요금이 얼마 늘었는지를 정한다.
 *         네트워크를 전혀 쓰지 않는 순수 함수라 검사(test_watchdog_logic)가 시간만 넣어 가며 그대로 돌린다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 없음
 *  - 서버 API      : 없음(실제 호출은 core.mjs 가 한다)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : watchdog/src/core.mjs(tick · 버튼) · watchdog/src/report.mjs(시각·길이·요금 문장) · local_server/scripts/test_watchdog_logic.js
 * [로드 순서] ES 모듈(import). 앱(index2.html)과 무관 — Cloudflare Worker 안에서만 돈다.
 * [설계 문서] watchdog/DESIGN.md (사용자 결정 원문 · 숫자의 까닭 · 「기다리는 동안 일어나는 일」 표)
 * ============================================================================
 */

const MIN = 60000;

// 숫자는 전부 「시작값」이다(사용자 확정 2026-12-15 — DESIGN.md 「결정 기록」). 바꿀 때는 wrangler.toml [vars] 한 줄.
export const DEFAULTS = {
    SLOW_MS: 3000,          // 첫 화면이 이보다 오래 걸리면 「느림」 — 앱 API 실측 0.5~3.5초, "3초 넘으면 기다린다고 느낀다"(slow_request_log.js 와 같은 기준)
    DOWN_MS: 8000,          // 이보다 오래 걸리거나 답이 없으면 「장애」 — 2026-12-14 장애 때 첫 화면 12~56초
    SLOW_CHECKS: 5,         // 느림이 5번(5분) 이어지면 경고
    DOWN_CHECKS: 3,         // 장애가 3번(3분) 이어지면 경고 — 한두 번 튀는 것은 알리지 않는다
    RECOVER_CHECKS: 3,      // 정상이 3번 이어지면 「풀렸다」
    AUTO_MODE: 'always',    // 답이 없을 때: always=자동 전환 · never=허가 없이는 안 바꿈 · night=23~07시에만 자동
    AUTO_AFTER_MIN: 5,      // 경고 뒤 이만큼 답이 없고 계속 나쁘면 자동 전환 (사용자 「5분 무음이면 자동 전환」). 올리는 순간에도 직전 DOWN_CHECKS 번이 연속으로 나빠야 한다
    REMIND_MIN: 5,          // 자동 전환을 안 쓰는 경우, 답이 없으면 이 간격으로 다시 알린다
    IGNORE_REASK_MIN: 30,   // 「그냥 두기」 뒤에도 이만큼 계속 나쁘면 다시 묻는다 — 없으면 한 번 누른 것으로 몇 시간짜리 장애도 다시 안 묻는다
    GRACE_MIN: 3,           // 등급을 바꾸면 서버가 재시작한다 — 그 동안의 느림으로 경고가 울리지 않게 판정을 쉰다
    VERIFY_MIN: 5,          // 올린 뒤 이만큼 지나 「올렸더니 풀렸나」를 한 번 알린다
    // ▼내리는 규칙 — 사용자 2026-12-16 00:00 「올린뒤 최소 1시간 유지보다는 안정화되었을때 다시 내리는 방안으로 할 수 있니? 안정화 시간은 10분으로 보고」
    //   + 같은 날 00:02 카드에서 「그때만 1시간 유지」를 고름(내린 뒤 30분 안에 다시 나빠져 또 올린 경우에만 길게 유지). 그 전 값은 「최소 1시간 유지 + 30분 연속 정상」(내가 정했던 값)이었다.
    STABLE_MIN: 10,         // 전용 CPU 로 올린 뒤 이만큼 연속 정상이면 원래 등급으로 되돌린다
    HOLD_MIN: 60,           // 「최소 유지」는 두 경우에만 건다(holdFor): ①되돌린 직후 다시 나빠져 또 올린 때(재발) — 없으면 「공유형이면 묶이고 전용이면 빠른」 부하에서 10여 분마다 올림·내림(서버 재시작)을 되풀이한다
                            //   ②평소에 사람이 손으로 올린 때 — 없으면 미리 올려 둔 것이 13분쯤 뒤 저절로 내려가 [올리기] 단추가 쓸모없어진다. 경고를 거쳐 처음 올린 때는 최소 유지가 없다(0분)
    RELAPSE_MIN: 30,        // 되돌린 뒤 이 안에 다시 나빠지면 「재발」로 센다 — 다음에 올릴 때 최소 유지 1시간, 또 그러면 2시간, 4시간 …
    MOVE_MIN: 10,           // 올림·내림 진행 단계(화면 게이지)를 지켜보는 시간. 이 안에 못 본 단계는 「확인 못 함」으로 남긴다 — 없으면 끝내 못 본 단계가 영영 「하는 중」으로 보인다
    GAP_MIN: 3,             // 잰 값 사이가 이보다 벌어지면 「연속」 세기를 처음부터 — 없으면 감시자가 몇 분 쉬었다 돌아와 표본 하나로 「30분 연속 정상」·「계속 나쁨」으로 친다
    // ▼감시가 쉬었다 돌아오면 알림(2026-12-16 고른 기능 나-1). GAP_MIN 과 따로 둔다 — 3분으로 알리면 예약 실행이 몇 분 빠지는 흔한 일마다 울린다.
    //   10분 = 그 사이에 장애 경고(3분 이어짐)와 자동 올림(경고 뒤 5분)이 둘 다 늦었을 수 있는 길이. 없으면 감시자가 몇 시간 쉬어도 다음 날 9시 알림이 안 와야 안다.
    RESUME_MIN: 10,
    // ▼고른 기능 2단계(2026-12-16 — DESIGN.md 「고른 기능 2단계 — 다시 시작·알림창 내리기·자동 올림 미루기」)
    // 손으로 [서버 다시 시작]이나 [내리기]를 누른 뒤에는 자동 올림을 판정 쉼(GRACE_MIN) 끝에서 이만큼 더 미룬다(사용자 승인 「3분쯤 미루기」).
    //   없으면: 경고 중에 다시 시작하면 쉬는 3분이 끝나자마자(쉬기 전부터 이어 센 「연속 나쁨」으로) 자동으로 올려 서버가 3분 사이에 또 꺼졌다 켜진다(디자인 보고서 「안전에서 나온 것」 셋째 줄)
    HAND_MIN: 3,
    // 올리거나 내리거나 다시 시작한 지 이 안에 또 바꾸려 하면 화면이 더 강하게 묻는다(막지는 않는다 — 고른 기능 4-25 · 3-1).
    //   10분 = 진행 단계를 지켜보는 시간(MOVE_MIN)과 같다 — 그 안이면 앞의 재시작이 아직 끝났는지도 모르는 채로 서버를 또 한 번 다시 시작하게 된다. 없으면 몇 초 사이에 올림·내림(재시작 두 번)을 되풀이해도 아무 말이 없다
    SOON_MIN: 10,
    EXTRA_USD_PER_HOUR: 0.0645, // 전용 2개·4GB(0.0861) − 공유 8개·2GB(0.0216) 시간당 달러. ⚠미국 기준 요금표 값이고 도쿄 값은 확인하지 못했다(DESIGN.md 「비용 계산과 기록」)
    KRW_PER_USD: 1400,      // ⚠어림값(확인하지 않았다) — 원화는 "약"으로만 보여 준다
    LOG_MAX: 200,           // 저장소 값 하나의 크기 한도 안에 넉넉히 들게
    STAT_HOURS: 192,        // 시간대별 통계를 8일치 둔다 — 「한 주 정리」가 지난 7일을 온전히 보려면 오늘까지 8일이 필요하다(한 시간에 약 80바이트)
    MINS_MAX: 60,           // 홈 화면의 「최근 60분 선」에 쓸 1분 값을 이만큼만 둔다(한 개에 약 25바이트). 보여 주기에만 쓰고 경고·전환 판단에는 쓰지 않는다
    MIN_HOURS: 48,          // 1분 값을 따로 두는 시간 수(저장 칸 'm:<시>' — 한 시간에 한 칸, 약 0.5KB). 홈 그래프의 6시간·24시간 보기에 쓴다. 24시간 보기에 하루가 필요하고 하루를 여유로 더 둔다. 없으면 저장 칸이 끝없이 는다
    LIST_MAX: 60,           // 나쁜 구간 · 서버 다시 시작 · 끝난 일 목록을 각각 이만큼만 둔다 — 없으면 상태 한 덩어리가 끝없이 커져 저장 한도를 넘는 순간 저장이 실패하고 감시가 멈춘다
};

/** 처음 상태를 만든다. 예: initialState().phase → 'normal' @returns {object} [연계] ← core.mjs(저장된 것이 없을 때) · 검사 */
export function initialState() {
    return {
        phase: 'normal',        // normal(평소) · alerted(경고하고 답을 기다림) · ignored(「그냥 두기」) · up(전용 CPU 사용 중)
        slowCount: 0, downCount: 0, okCount: 0, badRun: 0,      // badRun = 지금까지 연속으로 나빴던 횟수(느림·장애 구분 없이)
        alertKind: '', alertedAt: 0, remindedAt: 0, ignoredAt: 0, badSince: 0,
        upAt: 0, upBy: '', goodSince: 0, verified: false, longDays: 0, upWarnAt: 0, upBad: false,
        holdMin: 0, downAt: 0, graceUntil: 0, prevGuest: null, relapses: 0,
        move: null,             // 방금 한 올림·내림의 진행 — { dir, by, at(Fly 가 요청을 받은 때), boot(서버가 다시 켜진 것을 본 때), grade(Fly 에서 새 등급을 읽은 때), ok(그 뒤 첫 정상 응답) } 0 = 아직 못 봄. 화면 게이지용이고 판단에는 안 쓴다
        upTry: null, downTry: null,   // 응답을 못 받은 등급 변경 시도 — core.reconcile 이 Fly 의 실제 등급을 보고 정리한다
        daily: '', months: {}, stats: {}, log: [], last: null,
        // ── 주기 분석·브리핑용(2026-12-15 추가 — DESIGN.md 「주기 분석과 브리핑」). 경고·전환 판단에는 쓰지 않는다 ──
        bad: null, spans: [],       // 나쁜 구간: 지금 이어지는 것 하나 + 끝난 것들 { from, to, n(잰 횟수=분), down(그중 장애), max(답은 왔지만 가장 느린 값 ms) }
        started: '', boots: [],     // 서버가 말해 준 「켜진 시각」과, 그 값이 바뀐 것을 본 때(= 서버가 다시 시작한 때)들
        build: '', bootWhy: {},     // 서버가 말해 준 「버전 표식」과, 다시 시작한 때마다의 까닭 { [그때 ms]: 'deploy'(새 버전) · 'same'(같은 버전 그대로) · 'grade'(감시자가 등급을 바꿈) } — 모르면 칸이 없다
        recent: [], bootBad: {},    // 최근 10분 안에 나빴던 확인의 때들과, 새 버전을 올리며 다시 시작한 때마다 그 앞 10분에 나빴던 분 수 { [그때 ms]: 분 }
        inc: null, incidents: [],   // 경고부터 정상으로 돌아올 때까지를 「일」 하나로 묶는다: 지금 진행 중인 것 + 끝난 것들 { from, to, kind, up(전용 CPU 분) }
        // 브리핑 주기(daily·twice·weekly·hours·none) · hours 일 때 몇 시간마다 · 일이 끝난 뒤 보고 · 서버 다시 시작 알림(after·boot — false 면 울리지 않고 목록에만)
        // · hush = 별일 없는 정리 브리핑은 울리지 않고 목록에만 · fee = 이번 달 추가 요금 알림 기준(달러, 0 = 받지 않음) · only = 목록에만 둘 서버 알림 묶음(report.mjs KINDS 의 id)
        // deploy = 새 버전이 올라가지 못했을 때(고른 기능 4-26 — core /api/deploy-failed) 울림(true) · 목록에만(false)
        prefs: { brief: 'daily', every: 3, after: true, boot: false, hush: true, fee: 10, only: [], deploy: true },
        briefed: '',                // 마지막으로 보낸 정리 브리핑의 표식(저녁 정리·몇 시간마다 정리가 같은 것을 두 번 보내지 않게)
        // ── 홈 화면 「최근 60분 선」용(2026-12-15 사용자 선택 「B안 최근 60분 선」 — DESIGN.md 「홈 맨 위 — 최근 60분 선」). 경고·전환 판단에는 쓰지 않는다 ──
        mins: [],                   // 최근 60분의 1분 값 [[잰 때 ms, 응답 ms 또는 -1(답 없음)], …] — 오래된 것은 step 이 버린다
        // ── 고른 기능 1단계(2026-12-16 — DESIGN.md 「고른 기능 1단계 — 알림·설정·올려 둘 시간」) ──
        rests: [],                  // 감시가 RESUME_MIN 넘게 쉬었던 때들(지난 24시간 것만) { from(쉬기 전 마지막 확인), to(돌아온 확인) } — 홈 노란 줄 · 「살펴볼 것」
        fee: null,                  // 이번 달 요금이 알림 기준을 넘은 것을 알린 표식 { month:'2026-12', limit(그때의 기준 달러), at } — 같은 달·같은 기준이면 다시 울리지 않는다
        fly: null,                  // 마지막으로 Fly 에 물어본 결과 { at, ok, key(열쇠 문제인가), odd(감시자가 올리지 않았는데 전용인가), text } — 「살펴볼 것」 · 설정의 Fly 연결 줄
        ping: null,                 // 마지막 시험 알림 { at, n(그때 등록된 휴대폰 수) } — 도착은 등록 줄의 pong 으로 본다(core /api/notice)
        // ── 고른 기능 2단계(2026-12-16) ──
        handUntil: 0,               // 손으로 다시 시작·내리기를 누른 뒤 자동 올림을 하지 않는 때까지(ms) — 판정 쉼 끝 + HAND_MIN
        rs: null,                   // 손으로 한 서버 다시 시작의 진행 { at(Fly 가 요청을 받은 때), boot(다시 켜진 것을 본 때), ok(그 뒤 첫 정상 응답), live(Fly 에서 「켜져 있음」을 읽은 때), closed } 0 = 아직 못 봄
                                    //   · 실패면 { at, fail:'까닭' }. 화면 진행 카드와 「또 누르면 더 강하게 묻기」에만 쓰고 올림·내림 판단에는 쓰지 않는다
        downBy: '',                 // 마지막으로 내린 것이 누구였나(auto · user · notif — 알림창에서) — 「방금 내렸습니다 · 13:20에 내가 내렸습니다」
        keep: false, holdRule: 0,   // keep = 「내가 내릴 때까지」를 골라 올렸다(자동으로 내리지 않는다) · holdRule = 올릴 때 규칙(holdFor)이 정한 최소 유지 — [시간 바꾸기]가 이보다 줄이지 않는다
    };
}

/** 한국 시각의 조각을 낸다. 예: kst(Date.UTC(2026,11,15,6,3)) → { day:'2026-12-15', month:'2026-12', hour:15, hm:'12/15 15:03', hourKey:'2026-12-15T15' } @param {number} now ms @returns {object} [연계] ← 이 파일 여러 곳 */
export function kst(now) {
    const d = new Date(now + 9 * 3600000), p = (n) => String(n).padStart(2, '0');
    const day = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
    return { day, month: day.slice(0, 7), hour: d.getUTCHours(), hm: `${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`, hourKey: `${day}T${p(d.getUTCHours())}` };
}

/** 분을 사람이 읽는 길이로. 예: span(134) → '2시간 14분', span(40) → '40분' @param {number} min @returns {string} [연계] ← 알림·기록 문장 */
export function span(min) {
    const m = Math.max(0, Math.round(min)), h = Math.floor(m / 60);
    return h ? `${h}시간 ${m % 60}분` : `${m}분`;
}

/** 전용 CPU 로 쓴 분을 추가 요금 문장으로. 예: cost(134, DEFAULTS) → '약 0.14달러(약 200원)' @param {number} min @param {object} cfg @returns {string} [연계] ← 내릴 때·매일 알림·앱 화면 */
export function cost(min, cfg) {
    const usd = (min / 60) * cfg.EXTRA_USD_PER_HOUR;
    return `약 ${usd.toFixed(2)}달러(약 ${Math.round(usd * cfg.KRW_PER_USD / 10) * 10}원)`;
}
/**
 * 전용 CPU 로 쓴 분을 원화 어림 한 마디로(cost 와 같은 계산 — 화면·알림의 「1시간 약 90원(어림)」 꼴에 쓴다).
 * 예: won(60, DEFAULTS) → '약 90원' · won(1440, DEFAULTS) → '약 2,170원' · won(180, DEFAULTS) → '약 270원'
 * @param {number} min @param {object} cfg @returns {string} [연계] ← alertBody · view(hourWon·dayWon) · 요금 알림 · public/index.html 올려 둘 시간 창
 */
export function won(min, cfg) {
    const w = Math.round((min / 60) * cfg.EXTRA_USD_PER_HOUR * cfg.KRW_PER_USD / 10) * 10;
    return `약 ${String(w).replace(/\B(?=(\d{3})+$)/g, ',')}원`;
}
/** 이번 달 추가 요금(달러 숫자). 예: monthUsd(s, now, DEFAULTS) → 2.51 @param {object} s @param {number} now @param {object} cfg @returns {number} [연계] ← step(요금 알림) · view · report.lookItems */
export function monthUsd(s, now, cfg) { return (monthMin(s, now) / 60) * cfg.EXTRA_USD_PER_HOUR; }

/** 잰 값 하나를 정상/느림/장애로 나눈다. 예: level({ok:true,ms:4200}, DEFAULTS) → 'slow' @param {{ok:boolean,ms:number}} obs @param {object} cfg @returns {'ok'|'slow'|'down'} [연계] ← step */
export function level(obs, cfg) {
    if (!obs.ok || obs.ms > cfg.DOWN_MS) return 'down';
    return obs.ms > cfg.SLOW_MS ? 'slow' : 'ok';
}

/**
 * 기록에 한 줄을 남긴다(앞에 한국 시각을 붙이고, 오래된 줄은 LOG_MAX 를 넘으면 버린다).
 * 예: note(s, now, '전용 CPU 로 올림 (자동)', cfg) → s.log 끝에 { at, text:'12/15 13:08 전용 CPU 로 올림 (자동)' }
 * @param {object} s @param {number} now @param {string} text @param {object} cfg
 * [연계] ← 이 파일의 step·command·scaled · core.mjs(알림 못 보냄·Fly 시험·등급 되돌아감)
 */
export function note(s, now, text, cfg) { s.log.push({ at: now, text: `${kst(now).hm} ${text}` }); if (s.log.length > cfg.LOG_MAX) s.log.splice(0, s.log.length - cfg.LOG_MAX); }
/**
 * 알림 한 건을 「할 일」에 보탠다. more = 알림 자리와 울림(2026-12-16 고른 기능 다-1):
 *   slot = 자리 — 같은 자리의 새 알림이 휴대폰 알림창에서 앞의 것을 덮는다(public/sw.js 의 tag). alert(서버 경고 → 올림 → 풀림) · cpu(전용 CPU 하루 넘게 · 요금) · boot · daily · brief · gap · link
 *   quiet = 소리 없이 바꾼다(풀림처럼 단순한 상태 변경) · kind = 설정 「알림 종류」에서 끌 수 있는 묶음(after · boot — core.notify 가 「목록에만」으로 돌린다)
 * 새 경고와 다시 묻는 알림은 quiet 를 달지 않는다 — 덮어도 다시 울린다(sw.js renotify).
 */
function push(acts, title, body, ask, more) { acts.push({ t: 'push', title, body, ask: !!ask, ...more }); }
const ALERT = { slot: 'alert' }, CALM = { slot: 'alert', quiet: true };
// cfg.AUTO_MODE 는 probe.config 가 소문자·세 값(always·never·night) 중 하나로 맞춰 준다
function autoAllowed(now, cfg) { const h = kst(now).hour; return cfg.AUTO_MODE === 'always' || (cfg.AUTO_MODE === 'night' && (h >= 23 || h < 7)); }
/** 이 달(한국 시각) 1일 0시의 ms. 예: monthStart(<12/16 10:00 KST>) → <12/01 00:00 KST> @param {number} now @returns {number} [연계] ← monthMin · scaled(내릴 때 달을 나눔) */
export function monthStart(now) { const d = new Date(now + 9 * 60 * MIN); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 9 * 60 * MIN; }
/** 이번 달 전용 CPU 분 — 달을 넘겨 올려 둔 동안은 이 달 1일 0시부터만 센다(1단계 별도 검토 M5: 넘긴 순간 지난달 분까지 이 달로 세어 0시에 요금 알림이 잘못 울렸다) [연계] ← monthUsd · view · 매일 알림 */
export function monthMin(s, now) { return (s.months[kst(now).month] || 0) + (s.phase === 'up' ? (now - Math.max(s.upAt, monthStart(now))) / MIN : 0); }
/** 이번 달 요금이 알림 기준을 넘은 것을 이미 알렸고, 그 기준이 지금 설정 그대로인가. 예: 12월에 10달러를 넘겨 알렸고 기준이 10달러 그대로 → true @param {object} s @param {number} now @returns {boolean} [연계] ← step · view · report.lookItems */
export function feeOver(s, now) { return !!s.fee && s.fee.month === kst(now).month && s.fee.limit === s.prefs.fee && s.prefs.fee > 0; }
/** 쉬었던 구간을 「03:10~08:20」 꼴로(날이 다르면 날짜를 붙인다). 예: restWords({from, to}, now) → '03:10~08:20' · '12/15 23:50~00:20' @param {{from:number,to:number}} r @param {number} now @returns {string} [연계] ← step · view · report.lookItems */
export function restWords(r, now) {
    const a = kst(r.from), b = kst(r.to), today = kst(now).day;
    return `${a.day === today && b.day === today ? a.hm.slice(6) : a.hm}~${b.day === a.day ? b.hm.slice(6) : b.hm}`;
}

/** 시간대별 응답 시간 통계에 한 번 잰 값을 보탠다(앱의 「최근 24시간」 표). [연계] ← step */
function addStat(s, obs, lv, now, cfg) {
    const k = kst(now).hourKey, b = s.stats[k] || (s.stats[k] = { n: 0, okN: 0, sum: 0, max: 0, slow: 0, down: 0 });
    b.n++; if (obs.ok) { b.okN++; b.sum += obs.ms; b.max = Math.max(b.max, obs.ms); }
    if (lv === 'slow') b.slow++; if (lv === 'down') b.down++;
    const keys = Object.keys(s.stats).sort();
    while (keys.length > cfg.STAT_HOURS) delete s.stats[keys.shift()];
}

/** 서버가 다시 시작한 까닭을 기록 줄·알림에 적는 말. [연계] ← track (정리 문장의 짧은 말은 report.mjs WHY_SHORT) */
export const BOOT_WHY = { deploy: '새 버전 배포', same: '같은 버전 그대로 다시 뜸(새 버전을 올린 것이 아닙니다)', grade: '감시자가 등급을 바꿈', restart: '손으로 다시 시작' };

/** 목록 끝에 하나를 보태고 LIST_MAX 를 넘는 오래된 것은 버린다. 예: keep(s.boots, now, cfg) [연계] ← track · closeInc */
function keep(list, item, cfg) { list.push(item); if (list.length > cfg.LIST_MAX) list.splice(0, list.length - cfg.LIST_MAX); }

/**
 * 분석용 기록 두 가지를 쌓는다(경고·전환 판단과는 무관하다).
 *  ① 나쁜 구간 — 느림·장애가 2번 이상 이어진 구간의 시작·끝·가장 느린 값. 한 번 튄 것은 구간으로 치지 않는다(시간대별 통계의 횟수에는 들어간다).
 *  ② 서버 다시 시작 — 서버가 상태 확인 주소에서 말해 주는 「켜진 시각」이 바뀌면 다시 시작한 것이다(새 버전 올리기 · 등급 바꾸기 · 서버가 죽었다 살아남).
 *     서버가 함께 말해 주는 「버전 표식」(build)이 바뀌었는지로 까닭을 가른다 — 표식이 없는 옛 서버면 까닭 없이 「다시 시작됨」만 적는다.
 *     ⚠머신이 1대라는 전제다(지금 1대). 2대가 번갈아 답하면 켜진 시각이 서로 달라 매번 「다시 시작」으로 보인다.
 * 예: 장애 3번 뒤 정상 → s.spans 끝에 { from, to, n:3, down:3, max:0 }
 * @param {object} s @param {{ok:boolean,ms:number,started?:string,build?:string}} obs @param {string} lv @param {number} now @param {object} cfg @param {boolean} gap 감시자가 쉬었다 돌아왔나 @param {Array} acts
 * [연계] ← step / → report.mjs 가 s.spans · s.boots 를 읽어 문장으로 만든다
 */
function track(s, obs, lv, now, cfg, gap, acts) {
    if (s.bad && (lv === 'ok' || gap)) { if (s.bad.n >= 2) keep(s.spans, s.bad, cfg); s.bad = null; }
    if (lv !== 'ok') {
        const b = s.bad || (s.bad = { from: now, to: now, n: 0, down: 0, max: 0 });
        b.to = now; b.n++; if (lv === 'down') b.down++; if (obs.ok) b.max = Math.max(b.max, obs.ms);
    }
    // 최근 10분 안에 나빴던 확인의 때들 — 새 버전을 올리며 다시 시작한 것을 봤을 때, 그 앞의 느림·장애를 따로 짚는 데만 쓴다(길어야 10개)
    s.recent = [...(s.recent || []).filter((t) => t > now - 10 * MIN), ...(lv !== 'ok' ? [now] : [])];
    if (!obs.started) return;
    if (s.started && s.started !== obs.started) {
        // 까닭: 버전 표식이 바뀌었으면 새 버전을 올린 것 · 감시자가 요즘(10분 안) 등급을 바꿨거나 바꾸는 중이면 그것 · 표식이 그대로면 같은 버전으로 다시 뜬 것 · 표식을 모르면 말하지 않는다
        // 손으로 다시 시작한 뒤(MOVE_MIN 안) 처음 본 다시 시작은 그것이다 — 답은 실패였어도 Fly 에는 적용됐을 수 있어 실패한 요청도 센다(고른 기능 2단계)
        const restarted = !!s.rs && !s.rs.boot && now - s.rs.at < cfg.MOVE_MIN * MIN;
        const scaled = now < s.graceUntil || !!s.upTry || !!s.downTry || (s.upAt && now - s.upAt < 10 * MIN) || (s.downAt && now - s.downAt < 10 * MIN);
        const why = s.build && obs.build && s.build !== obs.build ? 'deploy' : restarted ? 'restart' : scaled ? 'grade' : s.build && obs.build ? 'same' : '';
        keep(s.boots, now, cfg);
        const kept = (o) => Object.fromEntries(s.boots.filter((at) => (o || {})[at]).map((at) => [at, o[at]]));   // 목록에서 밀려난 때의 것은 같이 버린다
        s.bootWhy = kept(s.bootWhy); s.bootBad = kept(s.bootBad);
        if (why) s.bootWhy[now] = why;
        if (why === 'deploy' && s.recent.length) s.bootBad[now] = s.recent.length;   // 새 버전을 올리던 앞 10분에 나빴던 분 수
        note(s, now, '서버가 다시 시작됨' + (why ? ` — ${BOOT_WHY[why]}` : ''), cfg);
        // 감시자가 방금 등급을 바꿔 생긴 재시작은 이미 알렸으니 다시 알리지 않는다
        // 설정에서 끈 경우(prefs.boot false)에도 만든다 — 울리지 않고 목록에만 남는다(core.notify 가 kind 로 가른다)
        if (now >= s.graceUntil) push(acts, '서버가 다시 시작됨', `${kst(now).hm.slice(6)} 에 서버가 다시 시작한 것을 확인했습니다${why ? `(${BOOT_WHY[why]})` : ''}. 지금 응답은 ${obs.ok ? sec(obs.ms) + '초' : '없습니다'}.`, false, { slot: 'boot', kind: 'boot' });
    }
    s.started = obs.started;
    if (obs.build) s.build = obs.build;
}

/**
 * 진행 중인 「일」을 끝난 일 목록으로 옮긴다.
 * 예: closeInc(s, now, cfg, 90) → s.incidents 끝에 { from, kind, to, up:90 } · 올렸다가 30초 만에 내려도 up 은 1(0 이면 「등급을 바꾸지 않았다」로 읽힌다)
 * @param {object} s @param {number} now @param {object} cfg @param {number|null} upMin 전용 CPU 를 쓴 분 — 올린 적이 없으면 null
 * [연계] ← step(저절로 정상) · scaled(내림) → core.afterwards 가 「일 정리」 알림을 보낸다
 */
function closeInc(s, now, cfg, upMin) { if (!s.inc) return; keep(s.incidents, { ...s.inc, to: now, up: upMin == null ? 0 : Math.max(1, Math.round(upMin)) }, cfg); s.inc = null; }

/**
 * 1분 값을 따로 두는 저장 칸의 이름 — 한 시간에 한 칸이다(상태 칸 'state' 에 넣으면 1분마다 통째로 다시 써야 해서 따로 둔다).
 * 예: minKey(Date.UTC(2026,11,15,6,3)) → 'm:499254' (1970년부터 센 시간 수 — 한국 시각의 「시」와 경계가 같다)
 * @param {number} at ms @returns {string} [연계] ← core.mjs keepMin · handle(/api/mins)
 */
export function minKey(at) { return 'm:' + Math.floor(at / (60 * MIN)); }
/**
 * 한 시간 칸에 방금 잰 값을 보탠다. 칸은 숫자를 죽 늘어놓은 것이다 — [그 시의 몇 초째, 응답 ms(답 없음은 -1), 몇 초째, 응답 ms, …] (값 하나에 약 9바이트).
 * 예: minAdd([180, 40], Date.UTC(2026,11,15,6,4,2), -1) → [180, 40, 242, -1] · 한 시간에 60개가 정상이고, 잘못 여러 번 불려도 120개까지만 둔다
 * @param {number[]|undefined} row 그 시간 칸(없으면 새로) @param {number} at ms @param {number} ms 응답 시간 또는 -1 @returns {number[]}
 * [연계] ← core.mjs keepMin / 읽는 곳 → public/index.html loadFine
 */
export function minAdd(row, at, ms) { return [...(row || []), Math.floor(at % (60 * MIN) / 1000), ms].slice(-240); }

/**
 * 1분마다 한 번: 방금 잰 값을 받아 상태를 고치고 「할 일」 목록을 돌려준다.
 * 예: 장애가 3번째 이어진 순간 → [{t:'push', title:'서버 응답 장애', ask:true}] 그리고 phase 가 'alerted'
 * @param {object} s 상태(이 함수가 고친다) @param {{ok:boolean,ms:number,started?:string}} obs 잰 값(started = 서버가 말한 켜진 시각) @param {number} now ms @param {object} cfg
 * @returns {Array} 할 일 — {t:'push',title,body,ask,daily?} · {t:'scale',dir:'up'|'down',by}
 * [연계] ← core.mjs tick / → 등급 변경은 core 가 실행한 뒤 scaled() 로 결과를 돌려준다
 */
export function step(s, obs, now, cfg) {
    const acts = [], lv = level(obs, cfg), t = kst(now);
    // 감시자가 몇 분 쉬었다 돌아왔으면(예약 실행 누락·재시작) 그 전의 「연속」은 믿지 않는다
    const gap = !!s.last && now - s.last.at > cfg.GAP_MIN * MIN;
    if (gap) Object.assign(s, { slowCount: 0, downCount: 0, okCount: 0, badRun: 0, goodSince: 0 });
    // 감시가 RESUME_MIN 넘게 쉬었다 돌아왔다 → 알림 한 건(끌 수 없음) + 기록 한 줄 + 홈 노란 줄(view.rest). 그 사이 일은 모른다고 적는다 — 쉰 동안이 「아무 일 없음」으로 읽히지 않게
    const rested = !!s.last && now - s.last.at > cfg.RESUME_MIN * MIN;
    if (rested) {
        const r = { from: s.last.at, to: now }, w = restWords(r, now);
        s.rests = [...(s.rests || []).filter((x) => x.to > now - 1440 * MIN), r];   // 24시간 안의 것만 둔다 — 쓰는 곳(홈 노란 줄 · 「살펴볼 것」)이 둘 다 지난 24시간만 본다. 지난 것은 기록 줄에 남아 있다
        note(s, now, `감시가 ${w} 쉬었습니다(약 ${span((now - r.from) / MIN)}) — 그 사이 서버를 확인하지 못했습니다`, cfg);
        push(acts, `감시가 ${w} 쉬었습니다`, `${span((now - r.from) / MIN)} 동안 서버를 확인하지 못했습니다. 지금은 다시 확인 중이고, 그 사이 일은 모릅니다. 지금 응답 ${obs.ok ? sec(obs.ms) + '초' : '없음'}.`, false, { slot: 'gap' });
    }
    s.last = { at: now, ok: obs.ok, ms: obs.ms, level: lv };
    addStat(s, obs, lv, now, cfg);
    track(s, obs, lv, now, cfg, gap, acts);
    // 홈의 「최근 60분 선」에 쓸 1분 값(보여 주기 전용). 60분보다 오래된 것은 버린다 — 감시자가 쉬었다 돌아와도 옛 값이 「최근」으로 남지 않게
    s.mins = [...(s.mins || []).filter((m) => m[0] > now - cfg.MINS_MAX * MIN), [now, obs.ok ? obs.ms : -1]].slice(-cfg.MINS_MAX);
    // 방금 한 올림·내림의 진행(화면 게이지) — 실제로 본 것만 적는다. 판단에는 쓰지 않는다. 지켜보는 시간(MOVE_MIN)이 끝나도록 못 본 단계는 기록에 한 줄 남긴다(조용히 「다 됐다」로 보이지 않게)
    const mv = s.move;
    if (mv && !mv.closed) {
        if (!mv.boot && (s.boots || []).some((at) => at > mv.at)) mv.boot = now;   // 요청한 뒤에 본 것만(같은 분에 요청보다 먼저 본 다시 시작은 세지 않는다)
        if (mv.boot && !mv.ok && lv === 'ok') mv.ok = now;
        if (now - mv.at > cfg.MOVE_MIN * MIN) {
            mv.closed = true;
            const miss = [[mv.boot, '서버가 다시 켜진 것'], [mv.ok, '다시 켜진 뒤의 정상 응답'], [mv.grade, `Fly 의 등급이 ${mv.dir === 'up' ? '전용 CPU' : '원래 등급'}로 바뀐 것`]].filter((x) => !x[0]).map((x) => x[1]);
            if (miss.length) note(s, now, `⚠${mv.dir === 'up' ? '올린' : '내린'} 뒤 ${cfg.MOVE_MIN}분 동안 확인하지 못한 것: ${miss.join(' · ')}`, cfg);
        }
    }
    // 손으로 한 서버 다시 시작의 진행(화면 카드) — 위 올림·내림 진행과 같은 방식으로 실제로 본 것만 적는다. 「Fly 에서 켜져 있음」은 core.reconcile 이 적는다
    const rs = s.rs;
    if (rs && !rs.fail && !rs.closed) {
        if (!rs.boot && (s.boots || []).some((at) => at > rs.at)) rs.boot = now;
        if (rs.boot && !rs.ok && lv === 'ok') rs.ok = now;
        if (now - rs.at > cfg.MOVE_MIN * MIN) {
            rs.closed = true;
            const miss = [[rs.boot, '서버가 다시 켜진 것'], [rs.ok, '다시 켜진 뒤의 정상 응답'], [rs.live, 'Fly 에서 「켜져 있음」']].filter((x) => !x[0]).map((x) => x[1]);
            if (miss.length) note(s, now, `⚠손으로 다시 시작한 뒤 ${cfg.MOVE_MIN}분 동안 확인하지 못한 것: ${miss.join(' · ')}`, cfg);
        }
    }

    // 이번 달 추가 요금이 설정의 기준(prefs.fee 달러)을 넘는 순간 한 번 울린다. 같은 달·같은 기준이면 다시 울리지 않고, 달이 바뀌거나 기준을 바꾸면 다시 센다(사용자 결정 2026-12-16 「한 번만」).
    // 그 달이 끝날 때까지는 9시 알림(아래 over)·홈 전용 CPU 카드·「살펴볼 것」에 계속 적힌다. 0 = 받지 않음
    const lim = s.prefs.fee, mm = monthMin(s, now);
    if (lim > 0 && monthUsd(s, now, cfg) > lim && !feeOver(s, now)) {
        s.fee = { month: t.month, limit: lim, at: now };
        note(s, now, `이번 달 추가 요금이 알림 기준 ${lim}달러를 넘음 — 전용 CPU ${span(mm)}, ${cost(mm, cfg)}`, cfg);
        const dn = s.phase === 'up' && downable(s, lv, now, cfg) === '';   // 알림창 [원래 등급으로 내리기]를 달 수 있나(고른 기능 3-2) — 전용 CPU 사용 중이고 응답이 정상일 때만
        push(acts, `이번 달 추가 요금이 ${lim}달러를 넘었습니다`, `${Number(t.month.slice(5))}월 전용 CPU ${span(mm)} · ${won(mm, cfg)}(어림 · 약 ${monthUsd(s, now, cfg).toFixed(2)}달러).${s.phase === 'up' ? ` 지금 전용 CPU 사용 중입니다. ${dn ? DOWN_NOTE : '내리려면 앱의 [원래대로 내리기]를 눌러 주세요.'}` : ''} 이 달이 끝날 때까지 매일 9시 알림에 적습니다.`, false, { slot: 'cpu', ...(dn ? { down: s.upAt } : {}) });
    }
    // 매일 09시 뒤 첫 확인 때 「감시 정상」 — 감시자가 조용히 죽은 것과 서버가 멀쩡한 것이 같아 보이지 않게 (CLAUDE.md 결정로그 ②)
    if (t.hour >= 9 && s.daily !== t.day) {
        s.daily = t.day;
        const state = { normal: '평소', alerted: '경고 중', ignored: '경고 중(그냥 두기)', up: `전용 CPU 사용 중(${span((now - s.upAt) / MIN)}째)` }[s.phase];
        // daily 표시 — core.judge 가 Fly 의 실제 등급 한 줄을 덧붙이고, 「살펴볼 것」이 있으면 제목·첫 줄을 바꾼다(report.applyLooks).
        // 감시가 9시를 끼고 쉬었다가 지금 돌아왔으면 위의 「쉬었습니다」가 울리므로 이 알림은 소리 없이 둔다(시안 notif_Nine — 두 장, 울림 한 번)
        const over = feeOver(s, now) ? ` · 이번 달 요금 알림 기준 ${s.prefs.fee}달러 넘음` : '';
        acts.push({ t: 'push', daily: true, ask: false, slot: 'daily', ...(rested ? { quiet: true } : {}), title: '감시 정상', body: `${rested ? `감시가 쉬어 ${t.hm.slice(6)}에 보냅니다. ` : ''}감시자가 살아 있습니다. 지금 서버: ${state} · 방금 응답 ${obs.ok ? sec(obs.ms) + '초' : '없음'} · 이번 달 전용 CPU ${span(monthMin(s, now))}, 추가 요금 ${cost(monthMin(s, now), cfg)}${over}` });
    }
    if (now < s.graceUntil) return acts;   // 등급을 막 바꿨다 — 재시작 중의 느림은 세지 않는다
    s.badRun = lv === 'ok' ? 0 : (s.badRun || 0) + 1;

    if (s.phase === 'normal') {
        s.downCount = lv === 'down' ? s.downCount + 1 : 0;
        s.slowCount = lv === 'ok' ? 0 : s.slowCount + 1;
        const kind = s.downCount >= cfg.DOWN_CHECKS ? '장애' : s.slowCount >= cfg.SLOW_CHECKS ? '느림' : '';
        if (kind) {
            // 재발 = 되돌린 뒤 RELAPSE_MIN 안에 「다시 나빠지기 시작」했다. 경고가 나간 때가 아니라 처음 나빠진 때로 본다 — 경고는 장애 3분·느림 5분이 이어져야 나가므로,
            // 경고 시각으로 재면 내린 뒤 26~30분에 나빠진 것을 재발로 세지 못했다(2026-12-16 별도 검토 「중간 1」)
            const checks = kind === '장애' ? cfg.DOWN_CHECKS : cfg.SLOW_CHECKS, relapse = s.downAt && now - checks * MIN - s.downAt <= cfg.RELAPSE_MIN * MIN;
            Object.assign(s, { phase: 'alerted', alertKind: kind, alertedAt: now, remindedAt: now, okCount: 0, badSince: now - checks * MIN, relapses: relapse ? (s.relapses || 0) + 1 : 0 });
            // 「일」의 시작 = 처음 나빠진 때. 다만 앞의 일이 끝난 뒤로만 잡는다 — 올려 둔 채 계속 나빠서 손으로 내린 경우, 나쁜 구간은 앞의 일 때부터 이어져 있어 같은 시간을 두 번 세게 된다
            const prev = s.incidents[s.incidents.length - 1];
            s.inc = { from: Math.max(s.bad ? s.bad.from : s.badSince, prev ? prev.to : 0), kind };
            note(s, now, `서버 응답 ${kind} — 경고 보냄 (${kind === '장애' ? cfg.DOWN_CHECKS : cfg.SLOW_CHECKS}분째${relapse ? ', 되돌린 지 얼마 안 돼 다시 나빠짐' : ''})`, cfg);
            push(acts, `서버 응답 ${kind}`, alertBody(s, obs, now, cfg), true, { ...ALERT, ref: s.badSince });   // ref = 이 경고의 표식 — 알림창의 [그냥 두기]가 이 경고의 것일 때만 듣게(command 'ignore_alert')
        }
    } else if (s.phase === 'alerted' || s.phase === 'ignored') {
        if (lv === 'ok') {
            if (++s.okCount >= cfg.RECOVER_CHECKS) {
                // 올리지 않고 끝난 경고는 재발 횟수에서 이 경고가 보탠 한 번만 물린다. 0으로 지우면 같은 30분 안에 다시 나빠져 올릴 때 배로 늘린 유지 시간이 처음(1시간)으로 돌아간다(별도 검토 「낮음 7」)
                Object.assign(s, { phase: 'normal', slowCount: 0, downCount: 0, okCount: 0, relapses: Math.max(0, (s.relapses || 0) - 1) });
                note(s, now, '서버 응답이 저절로 정상으로 돌아옴 (등급은 바꾸지 않음)', cfg);
                closeInc(s, now, cfg, null);
                push(acts, '서버 응답 정상', `등급을 바꾸지 않았는데 응답이 정상으로 돌아왔습니다(${kst(s.badSince || s.alertedAt).hm.slice(6)}~${t.hm.slice(6)}).`, false, CALM);
            }
        } else {
            s.okCount = 0;
            if (s.phase === 'ignored') {
                if (now - s.ignoredAt >= cfg.IGNORE_REASK_MIN * MIN) {
                    Object.assign(s, { phase: 'alerted', alertedAt: now, remindedAt: now });
                    note(s, now, `「그냥 두기」 뒤 ${cfg.IGNORE_REASK_MIN}분이 지나도 계속 나쁨 — 다시 물음`, cfg);
                    push(acts, `서버 응답 ${s.alertKind} 계속`, alertBody(s, obs, now, cfg), true, { ...ALERT, ref: s.badSince });
                }
            } else if (autoAllowed(now, cfg) && now - s.alertedAt >= cfg.AUTO_AFTER_MIN * MIN && s.badRun >= cfg.DOWN_CHECKS && now >= (s.handUntil || 0)) {   // 「계속 나쁘면」 — 5분 지난 뒤의 표본 하나로 올리지 않는다 · 손으로 다시 시작·내리기를 누른 직후면 handUntil 까지 미룬다
                acts.push({ t: 'scale', dir: 'up', by: 'auto' });
            } else if (now - s.remindedAt >= cfg.REMIND_MIN * MIN) {
                s.remindedAt = now;
                push(acts, `서버 응답 ${s.alertKind} 계속`, alertBody(s, obs, now, cfg), true, { ...ALERT, ref: s.badSince });
            }
        }
    } else if (s.phase === 'up') {
        if (lv !== 'ok') s.goodSince = 0; else if (!s.goodSince) s.goodSince = now;
        // 전용 CPU 로 올려 둔 동안에도 새로 나빠지면 알린다(등급은 건드리지 않는다) — 없으면 올린 지 몇 시간 뒤 서버가 죽어도 조용하고 요금만 나간다
        s.downCount = lv === 'down' ? s.downCount + 1 : 0; s.slowCount = lv === 'ok' ? 0 : s.slowCount + 1; s.okCount = lv === 'ok' ? s.okCount + 1 : 0;
        const kind = s.downCount >= cfg.DOWN_CHECKS ? '장애' : s.slowCount >= cfg.SLOW_CHECKS ? '느림' : '';
        if (s.verified && kind && now - (s.upWarnAt || 0) >= cfg.IGNORE_REASK_MIN * MIN) {
            Object.assign(s, { upWarnAt: now, upBad: true });
            note(s, now, `전용 CPU 사용 중인데 서버 응답 ${kind}`, cfg);
            push(acts, `전용 CPU 인데도 응답 ${kind}`, `전용 CPU 로 올려 둔 상태인데 ${obs.ok ? `첫 화면이 ${(obs.ms / 1000).toFixed(1)}초 걸립니다` : '응답이 없습니다'}. CPU 가 원인이 아닐 수 있으니 직접 확인이 필요합니다. 계속 나쁘면 ${cfg.IGNORE_REASK_MIN}분 뒤 다시 알립니다.`, false, ALERT);
        } else if (s.upBad && s.okCount >= cfg.RECOVER_CHECKS) {
            s.upBad = false;
            note(s, now, '전용 CPU 사용 중 — 응답이 정상으로 돌아옴', cfg);
            push(acts, '서버 응답 정상', '전용 CPU 사용 중이며 응답이 정상으로 돌아왔습니다.', false, CALM);
        }
        if (!s.verified && now - s.upAt >= cfg.VERIFY_MIN * MIN) {
            s.verified = true;
            const fine = lv === 'ok';
            if (!fine) Object.assign(s, { upWarnAt: now, upBad: true });   // 아래 「올렸는데도 느림」이 같은 내용이다 — 위 알림이 곧바로 겹쳐 나가지 않게
            note(s, now, fine ? '전용 CPU 로 올린 뒤 응답 정상' : '전용 CPU 로 올렸는데도 응답이 나쁨', cfg);
            push(acts, fine ? '올린 뒤 정상' : '올렸는데도 느림', fine ? `전용 CPU 로 올린 뒤 응답이 정상입니다(${(obs.ms / 1000).toFixed(1)}초).` : '전용 CPU 로 올렸는데도 응답이 나쁩니다. CPU 가 원인이 아닐 수 있으니 직접 확인이 필요합니다.', false, fine ? CALM : ALERT);
        }
        const days = Math.floor((now - s.upAt) / (1440 * MIN));
        if (days >= 1 && days !== s.longDays) {
            s.longDays = days;
            const dn = downable(s, lv, now, cfg) === '';   // 알림창 [원래 등급으로 내리기](고른 기능 3-2) — 응답이 정상이고 등급을 바꾸는 중이 아닐 때만 단다
            push(acts, '전용 CPU 사용 계속', `전용 CPU 로 올린 지 ${span((now - s.upAt) / MIN)}째입니다. 이번 전환 추가 요금 ${cost((now - s.upAt) / MIN, cfg)}.${s.keep ? ' 「내가 내릴 때까지」로 올려 두어 스스로 내려가지 않습니다.' : ''}${dn ? ' ' + DOWN_NOTE : ''}`, false, { slot: 'cpu', ...(dn ? { down: s.upAt } : {}) });
        }
        // 「내가 내릴 때까지」(keep)로 올렸으면 자동으로 내리지 않는다 — 내리는 것은 사람의 [원래대로 내리기]뿐이다(하루가 넘으면 위 「전용 CPU 사용 계속」이 하루 한 번 알린다)
        if (!s.keep && now - s.upAt >= s.holdMin * MIN && s.goodSince && now - s.goodSince >= cfg.STABLE_MIN * MIN) acts.push({ t: 'scale', dir: 'down', by: 'auto' });
    }
    return acts;
}

/**
 * 알림창 [원래 등급으로 내리기]를 달거나 들어줘도 되는지(고른 기능 3-2 · 디자인 보고서 「안전에서 나온 것」 첫 줄 — 단추를 달 때와 누를 때 모두 본다).
 * 넷을 본다: ①전용 CPU 사용 중인가 ②감시자가 방금(3분 안) 잰 응답이 정상인가 ③등급을 바꾸거나 다시 시작하는 중이 아닌가 ④Fly 열쇠가 죽어 있지 않은가.
 * 「그 알림이 가리키는 올림인가」는 누를 때 command('down_alert') 가 따로 본다.
 * 예: downable(s, 'ok', now, cfg) → '' (된다) · downable(s, 'slow', now, cfg) → '지금 응답이 정상이 아닙니다'
 * @param {object} s @param {string} lv 방금 잰 값의 단계(ok·slow·down) @param {number} now @param {object} cfg @returns {string} 안 되는 까닭('' = 된다)
 * [연계] ← step(단추를 달 때) · command('down_alert')(누를 때)
 */
export function downable(s, lv, now, cfg) {
    if (s.phase !== 'up') return '지금은 전용 CPU 로 올린 상태가 아닙니다';
    if (!s.last || now - s.last.at > cfg.GAP_MIN * MIN) return '감시자가 3분 넘게 서버를 확인하지 못해 지금 응답을 모릅니다';
    if (lv !== 'ok') return '지금 응답이 정상이 아닙니다';
    if (now < s.graceUntil || s.upTry || s.downTry) return '등급을 바꾸거나 다시 시작하는 중입니다';
    if (s.fly && s.fly.key) return 'Fly 열쇠 문제로 지금은 등급을 바꿀 수 없습니다';
    return '';
}
/** 알림창 [원래 등급으로 내리기]를 단 알림의 본문 끝에 붙는 말(사용자 결정 「한 번 더 묻는다」). [연계] ← step */
const DOWN_NOTE = '[원래 등급으로 내리기]를 누르면 앱이 열려 한 번 더 묻습니다(내리면 서버가 한 번 다시 시작합니다).';

function alertBody(s, obs, now, cfg) {
    const how = obs.ok ? `첫 화면 ${(obs.ms / 1000).toFixed(1)}초` : '응답 없음';
    // 자동으로 올리는 때 = 경고 + 5분, 다만 손으로 다시 시작·내리기를 누른 직후면 그 미룬 때(handUntil)
    const since = span((now - (s.badSince || s.alertedAt)) / MIN), at = Math.max(s.alertedAt + cfg.AUTO_AFTER_MIN * MIN, s.handUntil || 0);
    // 자동 전환을 말할 때는 「그 시각에」 자동이 허용되는지로 본다(밤에만 자동일 때 22:57 경고 · 06:56 경고가 거꾸로 안내되지 않게)
    const auto = autoAllowed(at, cfg) ? ` 답이 없고 계속 나쁘면 ${kst(at).hm.slice(6)} 에 자동으로 올립니다.` : cfg.AUTO_MODE === 'night' ? ' 밤 11시부터 아침 7시 사이에는 답이 없으면 자동으로 올립니다.' : '';
    // 언제부터인지를 시각으로 적는다 — 휴대폰이 꺼져 있다 늦게 받으면 「약 5분째」만으로는 지금 일인지 몰라서(고른 기능 다-1).
    // 올리기 전에 요금과 재시작을 안다(다-3) — 요금은 won(cost 와 같은 계산)으로 낸다
    return `${how} · ${kst(s.badSince || s.alertedAt).hm.slice(6)}부터 약 ${since}째. 전용 CPU 로 올릴까요?${auto} 올리면 1시간 ${won(60, cfg)}(어림) · 서버가 한 번 다시 시작합니다.`;
}

/** 올려 둘 시간으로 고를 수 있는 값(분). 0 = 안정되면 스스로 내림(규칙 그대로) · -1 = 내가 내릴 때까지(자동으로 내리지 않음). public/index.html 의 올려 둘 시간 창과 같다 [연계] ← command · core /api/cmd */
export const HOLDS = [0, 60, 180, 360, -1];

/**
 * 사람이 누른 버튼을 처리한다.
 * 예: command(s,'ignore',now,cfg) (경고 중) → phase 가 'ignored', [{t:'reply',text:'그냥 두기로 했습니다 …'}]
 * 앱의 [올리기]는 올려 둘 시간(hold — HOLDS 가운데 하나)을 함께 보낸다(고른 기능 라-1). 알림창의 [올리기](approve_alert)는 고를 곳이 없어 hold 없이 지금 규칙 그대로다.
 * 'hold' = 전용 CPU 사용 중에 [시간 바꾸기] — 지금부터 고른 시간만큼(또는 내가 내릴 때까지 · 안정되면 내림)으로 바꾼다. 올릴 때 규칙이 정한 최소 유지(holdRule)보다 줄이지 않는다.
 * 예: command(s,'approve',now,cfg,180) → [{t:'scale',dir:'up',by:'user',hold:180}] · command(s,'hold',now,cfg,-1) (사용 중) → s.keep = true
 * 고른 기능 2단계(2026-12-16):
 *  · 'restart' = [서버 다시 시작](3-1) — 등급을 바꾸는 중·다시 시작 중·쉬는 3분 안에는 받지 않는다(restartable). 받으면 {t:'restart'} → core 가 Fly 에 보내고 restarted() 로 결과를 반영한다
 *  · 'down_alert' = 알림창 [원래 등급으로 내리기]를 누르고 앱에서 한 번 더 확인한 것(3-2). ref = 그 알림이 가리키는 올림(올린 때 ms) — 지금 올림이 아니면 듣지 않는다 · downable 의 넷도 본다
 *  · 'ignore_alert' = 알림창 [그냥 두기](4-25) — ref = 그 알림의 경고 표식(badSince). 지금 살아 있는 경고의 알림일 때만 듣는다(묵은 알림이 새 경고의 자동 올림을 30분 막지 않게)
 * 예: command(s,'down_alert',now,cfg,undefined,s.upAt) (응답 정상) → [{t:'scale',dir:'down',by:'notif'}] · ref 가 옛 올림이면 [{t:'reply',text:'이미 지난 알림입니다 …'}]
 * @param {object} s @param {'approve'|'approve_alert'|'ignore'|'ignore_alert'|'down'|'down_alert'|'hold'|'restart'} cmd @param {number} now @param {object} cfg @param {number} [hold] 올려 둘 시간(분) — HOLDS 밖의 값은 버린다
 * @param {number} [ref] 알림이 가리키는 것(down_alert = 올린 때 · ignore_alert = 경고 표식)
 * @returns {Array} 할 일 — {t:'reply',text} · {t:'scale',dir,by:'user'|'notif',hold?} · {t:'restart'}
 * [연계] ← core.mjs (/api/cmd 앱 버튼 · /api/act 알림 버튼)
 */
export function command(s, cmd, now, cfg, hold, ref) {
    const h = HOLDS.includes(hold) ? hold : undefined;
    if (cmd === 'restart') {
        const why = restartable(s, now, cfg);
        if (why) { note(s, now, `[서버 다시 시작]을 받지 않음 — ${why}`, cfg); return [{ t: 'reply', text: `다시 시작하지 않았습니다 — ${why}` }]; }
        return [{ t: 'restart' }];
    }
    if (cmd === 'down_alert') {
        // 그 알림이 가리키는 올림이 지금 올림인가 — 묵은 알림을 눌렀는데 그 사이 내렸다 다시 올렸으면 듣지 않는다
        if (s.phase !== 'up' || s.upAt !== ref) {
            const was = Number.isFinite(ref) && ref > 0 ? kst(ref).hm : '그때';
            note(s, now, `묵은 알림의 [원래 등급으로 내리기] — 받지 않음 · 그 올림(${was})은 이미 내렸습니다`, cfg);
            return [{ t: 'reply', text: `이미 지난 알림입니다 — ${was}에 올린 것은 이미 내렸습니다.${s.phase === 'up' ? ' 지금 올림은 그 뒤에 따로 올린 것이라 그대로 둡니다.' : ''}` }];
        }
        const why = downable(s, s.last ? s.last.level : '', now, cfg);
        if (why) { note(s, now, `알림창 [원래 등급으로 내리기] — 내리지 않음(${why})`, cfg); return [{ t: 'reply', text: `내리지 않았습니다 — ${why}. 전용 CPU 그대로입니다. 앱의 [원래대로 내리기]로는 내릴 수 있습니다.` }]; }
        return [{ t: 'scale', dir: 'down', by: 'notif' }];
    }
    if (cmd === 'ignore_alert') {
        if (s.phase !== 'alerted') return [{ t: 'reply', text: '지금은 답을 기다리는 경고가 없습니다.' }];
        if (!ref || ref !== s.badSince) {
            note(s, now, '묵은 알림의 [그냥 두기] — 지금 경고의 알림이 아니라 받지 않음', cfg);
            return [{ t: 'reply', text: '지난 경고의 알림이라 받지 않았습니다. 지금 경고는 앱에서 답해 주세요(답이 없고 계속 나쁘면 자동으로 올립니다).' }];
        }
        cmd = 'ignore';
    }
    if (cmd === 'hold') {
        if (s.phase !== 'up') return [{ t: 'reply', text: '지금은 전용 CPU 로 올린 상태가 아닙니다.' }];
        if (h === undefined) return [{ t: 'reply', text: '올려 둘 시간을 고르지 않았습니다.' }];
        const rule = s.holdRule || 0, used = Math.ceil((now - s.upAt) / MIN);
        Object.assign(s, { keep: h === -1, holdMin: h > 0 ? Math.max(rule, used + h) : rule });
        const text = s.keep ? '「내가 내릴 때까지」로 바꿨습니다. 스스로 내려가지 않습니다.'
            : s.holdMin > used ? `${kst(s.upAt + s.holdMin * MIN).hm.slice(6)}까지 유지하고, 그 뒤 ${cfg.STABLE_MIN}분 연속 정상이면 스스로 내립니다.` : `${cfg.STABLE_MIN}분 연속 정상이면 스스로 내립니다.`;
        note(s, now, `올려 둘 시간을 바꿈 — ${text}`, cfg);
        return [{ t: 'reply', text }];
    }
    // 알림창의 [올리기] — 그 경고가 아직 살아 있을 때만 듣는다(묵은 알림을 뒤늦게 눌러 서버가 올라가지 않게)
    if (cmd === 'approve_alert' && !['alerted', 'ignored'].includes(s.phase)) return [{ t: 'reply', text: s.phase === 'up' ? '이미 전용 CPU 로 올라가 있습니다.' : '그 경고는 이미 풀렸습니다. 등급을 바꾸지 않았습니다.' }];
    if (cmd === 'approve' || cmd === 'approve_alert') return s.phase === 'up' ? [{ t: 'reply', text: '이미 전용 CPU 로 올라가 있습니다.' }] : [{ t: 'scale', dir: 'up', by: 'user', ...(cmd === 'approve' && h !== undefined ? { hold: h } : {}) }];
    if (cmd === 'down') return s.phase === 'up' ? [{ t: 'scale', dir: 'down', by: 'user' }] : [{ t: 'reply', text: '지금은 전용 CPU 로 올린 상태가 아닙니다.' }];
    if (cmd === 'ignore') {
        if (s.phase !== 'alerted') return [{ t: 'reply', text: '지금은 답을 기다리는 경고가 없습니다.' }];
        Object.assign(s, { phase: 'ignored', ignoredAt: now });
        note(s, now, '「그냥 두기」 선택 — 등급을 바꾸지 않음', cfg);
        return [{ t: 'reply', text: `그냥 두기로 했습니다. ${cfg.IGNORE_REASK_MIN}분 뒤에도 계속 나쁘면 다시 여쭙니다.` }];
    }
    return [{ t: 'reply', text: '알 수 없는 버튼입니다.' }];
}

/**
 * [서버 다시 시작]을 지금 받아도 되는지(고른 기능 3-1 · 4-24 「두 번 안 꺼지게」). 셋 가운데 하나면 받지 않는다:
 *  ① 등급을 바꾸거나 다시 시작한 뒤 판정을 쉬는 3분 안(서버가 이미 다시 켜지는 중) ② 등급을 바꾸는 요청의 답을 기다리는 중(upTry·downTry)
 *  ③ 앞서 누른 다시 시작이 아직 켜지는 중(요청 뒤 MOVE_MIN 안이고 정상 응답을 아직 못 봄)
 * Fly 열쇠 문제는 여기서 막지 않는다 — 열쇠는 고쳐졌을 수 있고 Fly 의 답이 맞다(화면은 흐리게 두고 까닭을 적는다).
 * 예: restartable(s, now, cfg) → '' (된다) · 올린 지 1분 → '13:10에 등급을 바꿔 서버가 다시 켜지는 중입니다 — 13:13부터 누를 수 있습니다'
 * @param {object} s @param {number} now @param {object} cfg @returns {string} 안 되는 까닭('' = 된다) [연계] ← command('restart') · view(restart)
 */
export function restartable(s, now, cfg) {
    const rs = s.rs;
    if (rs && !rs.fail && !rs.ok && !rs.closed && now - rs.at <= cfg.MOVE_MIN * MIN) return `${kst(rs.at).hm.slice(6)}에 다시 시작을 요청했습니다 — 켜지는 것을 기다리는 중입니다`;
    if (s.upTry || s.downTry) return '등급을 바꾸는 요청의 답을 기다리는 중입니다 — 몇 분 뒤 다시 눌러 주세요';
    if (now < s.graceUntil) return `서버가 방금 다시 켜지는 중입니다(등급을 바꿨거나 다시 시작함) — ${kst(s.graceUntil).hm.slice(6)}부터 누를 수 있습니다`;
    return '';
}

/**
 * 서버 다시 시작을 Fly 에 보낸 결과를 상태에 반영한다(scaled 의 다시 시작 판).
 * 받아 줬으면: 판정을 3분 쉬고(graceUntil — 등급을 바꿀 때와 같다) 자동 올림은 그 뒤 HAND_MIN 더 미룬다(handUntil — 사용자 승인 「3분쯤 미루기」).
 *   이어 센 나쁨·정상 횟수와 「연속 정상」을 처음부터 센다 — 다시 켜지기 전의 횟수로 경고·자동 올림·자동 내림을 하지 않게. 경고 단계(phase)는 그대로 둔다.
 * 못 받아 줬으면: 그렇다고 적고(rs.fail) 판정은 그대로 둔다(서버가 다시 시작하지 않았을 수 있다).
 * 예: restarted(s, { ok:true }, now, cfg) → s.graceUntil = now+3분 · s.handUntil = now+6분 · [{t:'reply', text:'다시 시작을 요청했습니다 …'}]
 * @param {object} s @param {{ok:boolean,error?:string}} res fly.restart 의 결과 @param {number} now @param {object} cfg @returns {Array} 할 일 [연계] ← core.run
 */
export function restarted(s, res, now, cfg) {
    if (!res.ok) {
        s.rs = { at: now, fail: res.error || '까닭 모름' };
        note(s, now, `서버 다시 시작 실패 (손으로) — ${s.rs.fail}`, cfg);
        return [{ t: 'reply', text: `다시 시작하지 못했습니다 — ${s.rs.fail}. 서버는 그대로입니다.` }];
    }
    const at = kst(now + cfg.GRACE_MIN * MIN).hm.slice(6), hand = now + (cfg.GRACE_MIN + cfg.HAND_MIN) * MIN;
    Object.assign(s, { rs: { at: now, boot: 0, ok: 0, live: 0 }, graceUntil: now + cfg.GRACE_MIN * MIN, handUntil: hand, slowCount: 0, downCount: 0, okCount: 0, badRun: 0, goodSince: 0 });
    const auto = s.phase === 'alerted' && autoAllowed(Math.max(s.alertedAt + cfg.AUTO_AFTER_MIN * MIN, hand), cfg) ? ` 경고 중이라 답이 없고 계속 나쁘면 ${kst(Math.max(s.alertedAt + cfg.AUTO_AFTER_MIN * MIN, hand)).hm.slice(6)}부터 자동으로 올립니다.` : '';
    note(s, now, `서버 다시 시작 (손으로) — Fly 가 요청을 받음 · ${at}까지는 느려도 세지 않음${auto ? ` · 자동 올림은 ${kst(hand).hm.slice(6)}부터` : ''}`, cfg);
    return [{ t: 'reply', text: `다시 시작을 요청했습니다. ${at}까지는 느려도 경고로 세지 않습니다.${auto}` }];
}

/**
 * 올린 뒤 「최소 유지」를 몇 분으로 할지 정한다(그 뒤에는 STABLE_MIN 분 연속 정상이면 내린다).
 * 예: 경고를 거쳐 처음 올림 → 0 · 되돌린 지 30분 안에 다시 나빠져 또 올림(재발 1번) → 60 · 또 그러면 → 120 · 평소에 손으로 올림 → 60
 * @param {object} s relapses = 이어진 재발 횟수(step 이 센다) @param {boolean} viaAlert 경고 중(alerted·ignored)에 올린 것인가 @param {string} by 'auto' 또는 사람이 누른 것 @param {object} cfg
 * @returns {number} 분 [연계] ← scaled
 */
function holdFor(s, viaAlert, by, cfg) {
    if (!viaAlert && by !== 'auto') return cfg.HOLD_MIN;   // 평소에 사람이 올렸다 — 일부러 올린 것이라 10분 만에 되돌리지 않는다
    return s.relapses ? cfg.HOLD_MIN * 2 ** (s.relapses - 1) : 0;
}

/**
 * 등급 변경을 실제로 해 본 결과를 상태에 반영하고 알릴 문장을 만든다. 내릴 때 사용 시간과 추가 요금을 계산한다.
 * 예: 올린 지 134분 뒤 scaled(s,'down',{ok:true},now,cfg,'auto') → '… 전용 CPU 사용 2시간 14분, 추가 요금 약 0.14달러(약 200원) …'
 * 올려 둘 시간(hold)을 골랐으면 최소 유지는 규칙(holdFor)과 고른 시간 가운데 큰 쪽이다 — 재발 때의 1→2→4시간을 고른 값이 줄이지 않는다. -1 = 내가 내릴 때까지(keep).
 * @param {object} s @param {'up'|'down'} dir @param {{ok:boolean,error?:string,prevGuest?:object}} res @param {number} now @param {object} cfg @param {'user'|'auto'} by @param {number} [hold] 고른 시간(분, HOLDS)
 * @returns {Array} 할 일 — {t:'push',…}
 * [연계] ← core.mjs run (Fly 호출 직후) · reconcile
 */
export function scaled(s, dir, res, now, cfg, by, hold) {
    const acts = [], who = by === 'auto' ? '자동' : by === 'notif' ? '알림창에서' : '허가 받음';   // notif = 알림창 [원래 등급으로 내리기]를 누르고 앱에서 확인한 것
    if (!res.ok) {
        note(s, now, `등급 ${dir === 'up' ? '올리기' : '내리기'} 실패 (${who}) — ${res.error || '까닭 모름'}`, cfg);
        // 「실패」라는 답을 받았거나 답을 못 받았어도 Fly 에는 적용됐을 수 있다 — 시도를 적어 두면 core.reconcile 이 실제 등급을 보고 정리한다
        if (dir === 'up') s.upTry = { at: now, by, prev: res.prevGuest || null, ...(hold !== undefined ? { hold } : {}) }; else s.downTry = { at: now, by };   // hold = 고른 올려 둘 시간 — reconcile 이 적용을 확인할 때 그대로 쓴다
        // 자동 시도가 실패하면 매분 다시 두드리지 않게 기다림을 처음부터 다시 센다
        if (dir === 'up' && by === 'auto') { s.alertedAt = now; s.remindedAt = now; }
        if (dir === 'down' && by === 'auto') s.goodSince = now;
        push(acts, '등급 변경 실패', `${dir === 'up' ? '전용 CPU 로 올리기' : '원래 등급으로 내리기'}에 실패했습니다: ${res.error || '까닭 모름'}`, dir === 'up' && s.phase === 'alerted', { ...ALERT, ref: s.badSince });
        return acts;
    }
    if (dir === 'up') {
        // 최소 유지는 holdFor 가 정한다: 경고를 거쳐 처음 올린 것은 0분 · 되돌린 직후의 재발이면 1→2→4시간 … · 평소에 손으로 올린 것은 1시간
        const viaAlert = s.phase === 'alerted' || s.phase === 'ignored';
        if (!viaAlert) s.relapses = 0;
        // 경고 없이 올린 것도 「일」 하나로 묶는다(브리핑의 「일이 생겼을 때」). 자동인데 열린 일이 없는 경우 = 올리기 요청의 답을 못 받은 사이 경고가 저절로 풀렸다가 뒤늦게 적용을 확인한 때(core.reconcile ②)
        if (!s.inc) s.inc = { from: now, kind: by === 'auto' ? '자동으로 올림' : '손으로 올림' };
        const rule = holdFor(s, viaAlert, by, cfg), picked = hold > 0 && hold > rule;
        Object.assign(s, { phase: 'up', upAt: now, upBy: by, goodSince: 0, verified: false, longDays: 0, upWarnAt: 0, upBad: false, upTry: null, slowCount: 0, downCount: 0, okCount: 0, badRun: 0,
            graceUntil: now + cfg.GRACE_MIN * MIN, prevGuest: res.prevGuest || s.prevGuest, holdMin: Math.max(rule, hold > 0 ? hold : 0), holdRule: rule, keep: hold === -1, move: { dir: 'up', by, at: now, boot: 0, grade: 0, ok: 0 } });
        note(s, now, `전용 CPU 로 올림 (${who})${s.keep ? ' — 내가 내릴 때까지(자동으로 내리지 않음)' : s.holdMin ? ` — 최소 ${span(s.holdMin)} 유지(${picked ? '올려 둘 시간을 골라서' : viaAlert ? '되돌린 지 얼마 안 돼 다시 나빠져서' : '손으로 올려서'})` : ''}`, cfg);
        push(acts, '전용 CPU 로 올림', `${who === '자동' ? `${cfg.AUTO_AFTER_MIN}분 동안 답이 없어 자동으로` : '허가를 받아'} 전용 CPU 로 올렸습니다. 서버가 한 번 재시작됩니다. ${s.keep ? '「내가 내릴 때까지」로 올려 두어 스스로 내려가지 않습니다. 내리려면 앱의 [원래대로 내리기]를 눌러 주세요.' : `${s.holdMin ? `${kst(now + s.holdMin * MIN).hm.slice(6)}까지 최소 ${span(s.holdMin)}은 유지하고, 그 뒤 직전 ${cfg.STABLE_MIN}분이 연속 정상이면` : `응답이 ${cfg.STABLE_MIN}분 연속 정상이면`} 자동으로 되돌립니다.`}`, false, ALERT);
    } else {
        const min = (now - s.upAt) / MIN, m = kst(now).month, ms = monthStart(now);
        // 달을 넘겨 올려 두었으면 지난 쪽은 그 달 몫으로 나눈다(두 달 넘게 이어졌으면 앞의 것은 모두 바로 전 달 몫 — 드문 일이라 단순하게)
        if (s.upAt < ms) { const pm = kst(ms - 1).month; s.months[pm] = (s.months[pm] || 0) + (ms - s.upAt) / MIN; }
        s.months[m] = (s.months[m] || 0) + (now - Math.max(s.upAt, ms)) / MIN;
        // 손으로 내렸으면(앱 · 알림창) 자동 올림을 판정 쉼 뒤 HAND_MIN 더 미룬다(사용자 승인 「3분쯤 미루기」 — 다시 시작과 같은 규칙)
        Object.assign(s, { phase: 'normal', downAt: now, downBy: by, handUntil: by === 'auto' ? s.handUntil : now + (cfg.GRACE_MIN + cfg.HAND_MIN) * MIN,
            slowCount: 0, downCount: 0, okCount: 0, badRun: 0, holdMin: 0, holdRule: 0, keep: false, downTry: null, graceUntil: now + cfg.GRACE_MIN * MIN,
            move: res.same ? null : { dir: 'down', by, at: now, boot: 0, grade: 0, ok: 0 } });   // same = Fly 가 이미 그 등급이라 요청을 보내지 않았다(fly.mjs) — 「요청을 받음」도, 다시 켜질 일도 없다
        note(s, now, `원래 등급으로 되돌림 (${who}) — 전용 CPU 사용 ${span(min)}, 추가 요금 ${cost(min, cfg)}`, cfg);
        closeInc(s, now, cfg, min);
        push(acts, '원래 등급으로 되돌림', `${by === 'auto' ? `${cfg.STABLE_MIN}분 연속 정상이라 자동으로` : by === 'notif' ? '알림창의 [원래 등급으로 내리기]로' : '요청대로'} 원래 등급으로 되돌렸습니다. 전용 CPU 사용 ${span(min)}, 추가 요금 ${cost(min, cfg)}. 이번 달 누계 ${span(s.months[m])}, ${cost(s.months[m], cfg)}.`, false, CALM);
    }
    return acts;
}

/**
 * 응답 시간을 초로 적는다. 1초 미만은 소수 둘째 자리까지.
 * 예: sec(640) → '0.64' · sec(23) → '0.02' · sec(4200) → '4.2'
 * 까닭: 감시자가 서버 바로 옆(같은 도쿄)에서 재면 평소 값이 0.05초 아래라 첫째 자리까지만 적으면 늘 「0.0초」가 되어,
 *   「정말 빠른 것」과 「시간을 못 재고 있는 것」이 화면에서 같아 보인다(2026-12-15 첫 가동 화면이 그랬다).
 * @param {number} ms @returns {string}
 * [연계] ← view(머리 문장) · step(매일 「감시 정상」 알림) · report.mjs(브리핑 문장)
 */
export function sec(ms) { return (ms / 1000).toFixed(ms < 1000 ? 2 : 1); }

/**
 * 방금 한 올림·내림이 어디까지 됐는지를 화면 게이지용으로 만든다. 단계는 넷이고 「실제로 본 때」가 있는 것만 done 이다.
 * 예: 올린 지 2분, 서버가 다시 켜진 것까지 봄 → { dir:'up', done:2, total:4, open:true, steps:[{name:'Fly 가 요청을 받음',at:'13:00',state:'done'}, {…'서버가 다시 켜짐'…'done'}, {…'응답 정상'…'wait'}, {…'Fly 에서 전용 CPU 확인'…'wait'}] }
 * 지켜보는 시간(MOVE_MIN)이 지나도록 못 본 단계는 state 'miss'(확인 못 함). 내린 것은 그 시간이 지나면 null(카드를 접는다), 올린 것은 전용 CPU 를 쓰는 동안 계속 내준다.
 * @param {object} s @param {number} now @param {object} cfg @returns {object|null} [연계] ← view / 값을 적는 곳: scaled(at) · step(boot·ok) · core.reconcile(grade)
 */
function moveView(s, now, cfg) {
    const m = s.move, open = !!m && now - m.at <= cfg.MOVE_MIN * MIN;
    if (!m || (!open && !(m.dir === 'up' && s.phase === 'up'))) return null;
    const steps = [['Fly 가 요청을 받음', m.at], ['서버가 다시 켜짐', m.boot], ['응답 정상', m.ok], [`Fly 에서 ${m.dir === 'up' ? '전용 CPU' : '원래 등급'} 확인`, m.grade]]
        .map(([name, at]) => ({ name, at: at ? kst(at).hm.slice(6) : '', state: at ? 'done' : open ? 'wait' : 'miss' }));
    return { dir: m.dir, by: m.by === 'auto' ? '자동' : m.by === 'notif' ? '알림창에서' : '허가 받음', open, steps, done: steps.filter((x) => x.state === 'done').length, total: steps.length };
}

/**
 * 손으로 한 서버 다시 시작의 진행을 화면 카드용으로 만든다(moveView 와 같은 꼴 — 시안 cpu_RestartRun). 요청 뒤 MOVE_MIN 동안만 내준다(그 뒤에는 기록에 남는다).
 *   다 보지 못한 채 닫혔으면 MOVE_MIN 더 내준다(노란 카드).
 * 예: { at: 13:40 ms, fail:'', open:true, done:2, total:4, steps:[{name:'Fly 가 요청을 받음',at:'13:40',state:'done'}, {…'서버가 다시 켜짐'…}, {…'응답 정상'…}, {…'Fly 에서 「켜져 있음」 확인'…}] }
 *     실패면 { at, fail:'Fly 응답 403 — …', steps:[] }
 * @param {object} s @param {number} now @param {object} cfg @returns {object|null} [연계] ← view / 값을 적는 곳: restarted(at·fail) · step(boot·ok) · core.reconcile(live)
 */
function restartView(s, now, cfg) {
    const r = s.rs, missed = !!r && !r.fail && r.closed && !(r.boot && r.ok && r.live);
    // 10분 안에 다 못 봤으면(missed) 10분 더 노란 카드로 둔다 — 「못 봤다」는 10분이 지나야 확정되므로, 같은 때에 감추면 그 카드를 볼 틈이 없다
    if (!r || now - r.at > (missed ? 2 : 1) * cfg.MOVE_MIN * MIN) return null;
    if (r.fail) return { at: r.at, fail: r.fail, open: false, steps: [], done: 0, total: 0 };
    const open = !r.closed, steps = [['Fly 가 요청을 받음', r.at], ['서버가 다시 켜짐', r.boot], ['응답 정상', r.ok], ['Fly 에서 「켜져 있음」 확인', r.live]]
        .map(([name, at]) => ({ name, at: at ? kst(at).hm.slice(6) : '', state: at ? 'done' : open ? 'wait' : 'miss' }));
    return { at: r.at, fail: '', open, steps, done: steps.filter((x) => x.state === 'done').length, total: steps.length, grace: s.graceUntil > r.at ? s.graceUntil : 0 };   // grace = 느려도 세지 않는 끝(화면 「HH:MM까지는 느려도 경고로 세지 않습니다」)
}

/**
 * 앱 화면에 보여 줄 요약을 만든다(비밀 값은 넣지 않는다).
 * 예: view(s, now, cfg).headline → '평소 — 방금 응답 0.64초' (1초 미만은 소수 둘째 자리까지 — sec) · .today → { slow:0, down:3 }
 * @param {object} s @param {number} now @param {object} cfg @returns {object}
 * [연계] ← core.mjs GET /api/state → public/index.html
 */
export function view(s, now, cfg) {
    const l = s.last, resp = !l ? '아직 재지 않음' : l.ok ? `방금 응답 ${sec(l.ms)}초` : '방금 응답 없음';
    const name = { normal: '평소', alerted: `경고 중(${s.alertKind}) — 답을 기다립니다`, ignored: `경고 중(${s.alertKind}) — 그냥 두기`, up: `전용 CPU 사용 중 — ${span((now - s.upAt) / MIN)}째` }[s.phase];
    const mm = monthMin(s, now), t = kst(now), day = t.day, today = { slow: 0, down: 0, n: 0 };
    for (const k of Object.keys(s.stats)) if (k.startsWith(day)) { today.slow += s.stats[k].slow; today.down += s.stats[k].down; today.n += s.stats[k].n; }
    const boot = Date.parse(s.started || '');
    // 자동으로 올릴 수 있는 가장 이른 때. step 은 매분 「그 분이 자동 시간대인가」를 보므로(밤에만 자동이면 23시~7시), 경고 + 5분이 아니라
    // 「그때부터 처음으로 자동 시간대가 되는 분」을 찾는다(하루 안에 없으면 0 = 자동으로 올리지 않는다)
    const from = Math.max(s.alertedAt + cfg.AUTO_AFTER_MIN * MIN, now, s.handUntil || 0); let autoAt = 0;   // 손으로 다시 시작·내리기를 누른 직후면 미룬 때(handUntil)부터
    for (let i = 0; i < 1440 && !autoAt; i++) if (autoAllowed(from + i * MIN, cfg)) autoAt = from + i * MIN;
    // 경고 전에 이어지고 있는 나쁜 확인들(느림·장애를 가리지 않고 센 s.slowCount 개) 가운데 장애가 몇 번인가 — 섞였으면 화면이 「장애 N분째」라고 하지 않게
    const run = s.slowCount ? (s.mins || []).slice(-s.slowCount) : [], downs = run.filter((m) => m[1] < 0 || m[1] > cfg.DOWN_MS).length;
    return {
        phase: s.phase, headline: `${name} — ${resp}`, checkedAt: l ? kst(l.at).hm : '',
        stale: !!l && now - l.at > cfg.GAP_MIN * MIN,   // 마지막으로 잰 지 3분이 넘었다 = 감시자가 쉬고 있다. 화면이 옛 「평소」를 지금 것처럼 보여 주지 않게
        lastLevel: l ? l.level : '',                    // 방금 잰 값이 ok·slow·down 가운데 무엇인가('' = 아직 한 번도 못 잼) — 경고 전이라도 화면이 초록 「정상」을 띄우지 않게
        // 아래 세 줄은 다섯 탭 화면(public/index.html)의 홈·기록·설정이 쓴다. today = 오늘 느림·장애로 잰 횟수(1분에 한 번 재므로 분으로 읽는다)
        today, prefs: s.prefs,
        // ── 아래는 홈 맨 위 카드(최근 60분 선 · 「몇 초 전 확인」 · 상태별 한 줄)가 쓴다. 때는 모두 ms 숫자이고 화면이 글로 바꾼다 ──
        now, lastAt: l ? l.at : 0, lastMs: l && l.ok ? l.ms : null,   // now = 감시자의 지금(휴대폰 시계가 틀려도 「몇 초 전」을 감시자 시계끼리 빼서 낸다)
        mins: (s.mins || []).filter((m) => m[0] > now - cfg.MINS_MAX * MIN),   // 최근 60분의 1분 값 [[잰 때, 응답 ms 또는 -1(답 없음)], …]
        limits: { slow: cfg.SLOW_MS, down: cfg.DOWN_MS },
        // 오늘(한국 날짜) 0시부터 지금까지의 분 가운데 확인하지 못한 분 — 「정상 99%」가 하루 내내 본 것처럼 읽히지 않게 옆에 적는다
        missedMin: Math.max(0, t.hour * 60 + Number(t.hm.slice(-2)) + 1 - today.n),   // +1 = 지금 이 분의 확인까지(23:59 에는 1,440번이 다 본 것)
        // 경고 전인데 방금 값이 나쁠 때: 몇 번째 이어지는 중이고(n = 느림·장애를 합친 횟수) 방금 같은 값이 몇 번 더 이어지면 경고인가.
        // kind = 그 n 번이 모두 장애면 '장애', 모두 느림이면 '느림', 섞였으면 '느림·장애'
        watch: s.phase === 'normal' && l && l.level !== 'ok' && now >= s.graceUntil && s.slowCount > 0
            ? { kind: downs === run.length ? '장애' : downs ? '느림·장애' : '느림', n: s.slowCount, left: Math.max(1, Math.min(s.downCount ? cfg.DOWN_CHECKS - s.downCount : Infinity, cfg.SLOW_CHECKS - s.slowCount)) } : null,
        grace: s.phase === 'normal' && now < s.graceUntil,   // 등급을 막 바꾼 뒤 판정을 쉬는 중(이 동안에는 나빠도 세지 않는다 — 화면이 그 까닭을 적는다)
        // 경고 중: 언제부터 나빴나 · 답이 없고 계속 나쁘면 자동으로 올릴 수 있는 가장 이른 때(자동을 안 쓰면 0) · 「그냥 두기」면 다시 물을 때
        ask: s.phase === 'alerted' ? { kind: s.alertKind, since: s.badSince || s.alertedAt, autoAt, reaskAt: 0 }
            : s.phase === 'ignored' ? { kind: s.alertKind, since: s.badSince || s.alertedAt, autoAt: 0, reaskAt: s.ignoredAt + cfg.IGNORE_REASK_MIN * MIN } : null,
        // 전용 CPU 사용 중: 올린 때(알약의 「N분째」). 언제 내리는지는 아래 calm(연속 정상 N분 / 필요한 분)이 말한다 — 어림한 남은 시간은 적지 않는다
        up: s.phase === 'up' ? { at: s.upAt } : null,
        bootAt: Number.isFinite(boot) ? boot : 0,   // 서버가 말해 준 「켜진 시각」(모르면 0)
        hourCost: cost(60, cfg),                    // 전용 CPU 1시간의 추가 요금 문장
        // ── 고른 기능 1단계(2026-12-16). 원화 어림은 모두 won(= cost 와 같은 계산) ──
        // prices = 올려 둘 시간 창의 「1시간 약 90원 · 하루에 약 2,170원」(public/index.html openSheet) · now = 이번에 올린 뒤 지금까지 · month = 이번 달
        prices: { 60: won(60, cfg), 180: won(180, cfg), 360: won(360, cfg), 1440: won(1440, cfg), now: s.phase === 'up' ? won((now - s.upAt) / MIN, cfg) : '', month: won(mm, cfg) },
        // 이번 달 요금과 알림 기준 — limit 0 = 받지 않음 · usd = 이번 달 지금까지(달러, 감시자가 올린 시간으로 어림) · over = 기준을 넘어 알린 때(ms, 이 달·이 기준이 아니면 0)
        fee: { limit: s.prefs.fee, usd: Math.round(monthUsd(s, now, cfg) * 100) / 100, over: feeOver(s, now) ? s.fee.at : 0 },
        // 감시가 쉬었다 돌아온 것 가운데 24시간 안의 가장 최근 것 — 홈 상태 카드의 노란 한 줄(시안 home_Resumed). 없으면 ''
        rest: (() => { const r = (s.rests || []).filter((x) => x.to > now - 1440 * MIN).pop(); return r ? `감시가 ${restWords(r, now)} 쉬었습니다` : ''; })(),
        usage: { month: `${Number(day.slice(5, 7))}월`, time: span(mm), cost: cost(mm, cfg), rate: cfg.EXTRA_USD_PER_HOUR },
        month: `이번 달 전용 CPU ${span(mm)}, 추가 요금 ${cost(mm, cfg)}`,
        current: s.phase === 'up' ? `이번 전환 추가 요금 ${cost((now - s.upAt) / MIN, cfg)}` : '',
        rules: `느림 ${cfg.SLOW_MS / 1000}초 초과 ${cfg.SLOW_CHECKS}분 · 장애 ${cfg.DOWN_MS / 1000}초 초과 ${cfg.DOWN_CHECKS}분 · 무응답 ${cfg.AUTO_MODE === 'never' ? '자동 전환 안 함' : cfg.AUTO_AFTER_MIN + '분이면 자동 전환' + (cfg.AUTO_MODE === 'night' ? '(밤에만)' : '')} · ${cfg.STABLE_MIN}분 연속 정상이면 복귀(되돌린 뒤 ${cfg.RELAPSE_MIN}분 안에 다시 나빠져 올린 때와 손으로 올린 때는 최소 ${cfg.HOLD_MIN}분 유지 · 올려 둘 시간을 고르면 그 시각까지 · 「내가 내릴 때까지」는 스스로 내리지 않음)`,
        // 올림·내림 진행과 안정 시간 — 화면 게이지(public/index.html renderMove). 실제로 본 값만 내준다(어림한 남은 시간은 없다)
        move: moveView(s, now, cfg),
        // ── 고른 기능 2단계(2026-12-16) ──
        // restart = [서버 다시 시작] 줄과 묻는 창 — can('' = 누를 수 있음, 아니면 까닭) · rs = 진행 카드(restartView) · last = 마지막으로 손으로 다시 시작한 때(ms, 실패 포함 — 10분 안에 또 누르면 더 강하게 묻는다)
        //   autoAt = 지금 다시 시작하면 자동으로 올릴 수 있는 가장 이른 때(경고 중이고 자동이 허용될 때만, 아니면 0) — 묻는 창의 「답이 없으면 HH:MM부터 자동으로 올립니다」
        restart: (() => { const hand = now + (cfg.GRACE_MIN + cfg.HAND_MIN) * MIN, a = Math.max(s.alertedAt + cfg.AUTO_AFTER_MIN * MIN, hand);
            return { can: restartable(s, now, cfg), rs: restartView(s, now, cfg), last: s.rs ? s.rs.at : 0, ok: s.rs && !s.rs.fail ? s.rs.ok : 0, autoAt: s.phase === 'alerted' && autoAllowed(a, cfg) ? a : 0 }; })(),
        hand: s.handUntil > now ? s.handUntil : 0,   // 손으로 누른 뒤 자동 올림을 미루는 중이면 그 끝(ms)
        downAt: s.downAt || 0, downBy: s.downBy === 'auto' ? '자동' : s.downBy ? '내가' : '', soon: cfg.SOON_MIN,   // 「방금 내렸습니다」 · 「방금 올렸습니다」 창(4-25)
        // 전용 CPU 인데도 느림·장애 경고를 보낸 뒤 아직 풀리지 않음 — 홈 빨간 카드(다-4). at = 그 경고를 보낸 때 · run = 지금 이어지는 나쁜 확인 수(분, 방금 정상이면 0). 아니면 null
        upBad: s.phase === 'up' && s.upBad ? { at: s.upWarnAt, run: s.slowCount } : null,
        downNo: s.phase === 'up' ? downable(s, l ? l.level : '', now, cfg) : '',   // 알림창 [내리기]가 지금 듣지 않을 까닭('' = 듣는다) — 앱 확인 창이 미리 보여 준다
        // until = 최소 유지가 끝나는 때(ms, 없으면 0) · keep = 「내가 내릴 때까지」(자동으로 내리지 않는다) · by = 누가 올렸나 · at = 올린 때 — 홈 전용 CPU 카드(renderMove)
        calm: s.phase === 'up' ? { need: cfg.STABLE_MIN, have: Math.min(cfg.STABLE_MIN, s.goodSince && l ? Math.max(0, Math.floor((l.at - s.goodSince) / MIN)) : 0), hold: s.holdMin || 0, held: Math.min(s.holdMin || 0, Math.floor((now - s.upAt) / MIN)),
            until: s.holdMin ? s.upAt + s.holdMin * MIN : 0, keep: !!s.keep, by: s.upBy === 'auto' ? '자동' : '내가 올림', at: s.upAt } : null,
        // 시계로 최근 24시간(지금 시간 포함). 잰 적이 없는 시간은 n:0 으로 그 자리에 둔다 — 「기록이 있는 24칸」을 이어 붙이면 감시자가 쉰 시간이 그림에서 사라진다
        // 시계로 최근 7일(168시간, 마지막이 지금 시간) — 홈 그래프의 「7일」 보기가 쓴다. 칸마다 그 시간의 가장 나쁜 값: 답이 없던 확인이 있으면 -1, 아니면 가장 느린 응답 ms, 잰 적이 없으면 null(0 과 섞지 않는다)
        week: Array.from({ length: 168 }, (_, i) => { const b = s.stats[kst(now - (167 - i) * 60 * MIN).hourKey]; return b && b.n ? (b.okN < b.n ? -1 : b.max) : null; }),
        hours: Array.from({ length: 24 }, (_, i) => { const k = kst(now - (23 - i) * 60 * MIN).hourKey, b = s.stats[k], hour = k.slice(5).replace('T', ' ') + '시'; return b ? { hour, avg: b.okN ? Math.round(b.sum / b.okN) : null, max: b.max, n: b.n, slow: b.slow, down: b.down } : { hour, avg: null, max: 0, n: 0, slow: 0, down: 0 }; }),
        log: s.log.slice(-60).reverse().map((e) => e.text),
    };
}
