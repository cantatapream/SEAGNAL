'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/bulletin_live.js
 * 역할  : 「통보문 기준」으로 운영할 때의 실행기. 매분 통보문 기준 특보현황(bulletin_status)이 계산되면
 *         ① 앱이 읽는 특보현황 파일(data/weather_alerts.json)을 통보문 기준 나무로 쓰고
 *         ② 앞 분과 달라진 곳을 실제 푸시로 보내고(bulletin_push 가 묶고 push_sender 가 보낸다)
 *         ③ 위치기반 경보 신호를 깨운다.
 *         스위치(warning_source)가 'mmis' 면 아무것도 하지 않는다 — 그때는 종전대로 marine_warning_crawler 가 다 한다.
 * 사용자 확정(원문):
 *   2026-11-30 「지금부터는 우리가 통보문 방식으로 전환을 하고자 해 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」
 *   ① 2026-11-19 「보충되는 과정에서 잘못된 푸시 알림이 나가는건 아니니 ?」「실제로 푸시를 보내는것은 통보문으로 바꿨을 때 적용하는거잖아 … 나중에 그렇게 반영해야한다는거야.」
 *   ② 2026-11-19 「보충되는 과정에서 보충이 완료될때까지 잠금이 유지되도록 해야겠지 ?」「2번에서도 나중에 함께 반영할 수 있도록 해야함.」
 *      → 2026-12-27 잠그지 않고 안내 띠로 바꿈(결정 카드 「잠그지 않고 안내 띠 보이기」) — 잠금은 지도에 이미 켠 색칠까지 가리지 못했고, 맞는 특보까지 가렸다.
 *   ④ 2026-11-20 「확정해야함.」(서버를 처음 켠 직후의 통보문으로는 푸시를 내지 않는다)
 *   2026-11-15 「통보문만 정확하게 나왔다면 디바운스 같은 기능이 필요가 없는것」 · 2026-11-19 「가로 하자 그럼」(푸시 전 3분 기다리기는 넣지 않는다)
 * ----------------------------------------------------------------------------
 * [언제 푸시를 내고 언제 안 내나 — 설계 문서 services/bulletin_live.design.md §3]
 *   · 평소: 앞 분의 상태(파일에 둔다)와 지금 상태의 다른 곳만 보낸다. 서버를 다시 켜도 이어진다(배포 1~3분 사이의 바뀜도 놓치지 않는다).
 *   · 처음(앞 상태 없음) · 기준을 막 통보문으로 바꾼 첫 회차 · 보충이 끝난 첫 회차 → 푸시 없이 지금 상태를 기준으로만 삼는다(④·①).
 *   · 멈춤: 통보문 목록을 10분 넘게 못 받았거나(bulletin_status.STALE_MS) 보충 중이면 푸시도 화면 갱신도 멈춘다 — 그동안 앱에는 기준 시각과 늦어짐 안내가 뜬다(②, delay()).
 *     통보문을 다 받지 못한 회차는 아예 여기까지 오지 않는다(scheduler.bulletinGate · 2026-12-27).
 *     없으면: 로그인이 끊긴 동안 「해제 시각이 됐다」고 해제 푸시를 냈는데 실제로는 그 사이 연장 통보문이 나와 있을 수 있다.
 *     다시 받게 되면 멈추기 전 상태와 지금 상태를 견줘 달라진 곳만 한 번 보낸다(그 사이 생겼다 끝난 특보는 안 나간다).
 *   · 서버를 켠 첫 회차: 앞 상태를 「그 시각까지 받은 통보문으로 지금 코드가 다시 계산한 것」으로 바꿔 견준다.
 *     없으면: 해역 이름표나 읽는 규칙을 고친 배포 직후, 이미 한참 전에 발효된 특보가 「새로 발효」로 한꺼번에 나간다
 *     (운영 2026-11-28 15:27 — 구역 개편 코드가 들어간 순간 03시부터 발효 중이던 서해중부 4곳에 가상 「🚨 발효」가 나왔다).
 * [연계]
 *  - 사용하는 파일 : services/warning_source(스위치) · services/bulletin_status(STALE_MS·toTree·compute) · services/bulletin_watch(catchingUp·bulletins) ·
 *                   services/bulletin_ai_live(candidates — 서버 켠 첫 회차 다시 계산) · services/bulletin_push(diffToGroups) ·
 *                   push_sender(sendGroups) · marine_warning_crawler(_writeWeatherAlertsTrees) · services/location_alert_dispatch(dispatchOnLatest)
 *  - 저장          : data/bulletin_live_state.json — { active, lastOkMs, zones, lapsed, lateSent, heldSinceMs, heldWhy, baselineWhy, log[] }
 *  - 서버 API      : 없음(routes/bulletin_watch.js GET·POST /api/admin/warning-source 가 status()·tick() 을 부른다)
 *  - 나를 쓰는 곳  : scheduler.js(통보문 기준 계산 다음 매분 tick) · routes/admin.js GET /api/block-status(publicDelay) ·
 *                   routes/bulletin_watch.js(GET·POST /api/admin/warning-source) · 검사 test_bulletin_live
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'bulletin_live_state.json');
const LOG_KEEP = 200;

/**
 * 실행기를 만든다. 검사에서는 스위치·보내기·파일 쓰기·시계를 바꿔 끼운다.
 * 예: createLive({ source:{ isBulletin:() => true }, send: async (g) => (sent.push(g), true), writeTrees() {}, dispatch: async () => {} })
 * @returns {{tick: function(object): Promise<object>, delay: function(number=): object, status: function(): object}}
 * [연계] ← module.exports(실제) · test_bulletin_live
 */
function createLive({
    file = FILE,
    source = require('./warning_source'),
    status = require('./bulletin_status'),
    watch = require('./bulletin_watch'),
    ai = require('./bulletin_ai_live'),
    decide = require('./bulletin_admin_decide'),   // 관리자 결정(그 시각까지 한 것 — recomputeAt)
    push = require('./bulletin_push'),
    send = (groups) => require('../push_sender').sendGroups(groups),
    writeTrees = (prev, cur) => require('../marine_warning_crawler')._writeWeatherAlertsTrees(prev, cur),
    dispatch = () => require('./location_alert_dispatch').dispatchOnLatest(),
    now = () => Date.now(),
    log = (m) => console.log('[통보문 기준] ' + m),
} = {}) {
    let s = null, firstTick = true, running = false;
    const load = () => { if (s) return; try { s = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) { s = {}; } };
    const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); };

    /**
     * 그 시각까지 받은 통보문으로 지금 코드가 계산한 상태(서버를 켠 첫 회차에 앞 상태 대신 쓴다 — 파일 머리 설명).
     * @param {number} ms  @returns {{zones:Object, lapsed?:Object}}
     * [연계] ← tick
     */
    function recomputeAt(ms) {
        const list = watch.bulletins().filter((b) => (b.seenMs || 0) <= ms);
        let cands = [];
        try { cands = ai.enabled === false ? [] : ai.candidates().filter((c) => (c.inMs || 0) <= ms); } catch (_) { cands = []; }
        //   관리자 결정은 「그때까지 한 것」만 — 결정한 시각으로 거른다(통보문 입력 시각이 아니다). 마지막 정상 계산 뒤에 한 결정은 앞 상태에 넣지 않아야 켠 첫 회차에 그 푸시가 나간다(설계 §10.1 #4).
        return status.compute(list, ms, cands, decide.active(ms));
    }

    /**
     * 한 번 돈다(매분). st = 방금 계산한 통보문 기준 특보현황(bulletin_status.run() 이 돌려준 것).
     * 예: await tick(st) → { groups:[…], baseline:null, sent:true, skipped:[] }  ·  MMIS 기준이면 { skipped:'mmis' }  ·  멈춤이면 { held:true, why:'…' }
     * @param {{updatedAt:string, zones:object, current:object, listsOkMs:number}} st
     * @returns {Promise<object>}
     * [연계] ← scheduler.js(매분) · routes/bulletin_watch.js(전환 직후 한 번) / → bulletin_push.diffToGroups → push_sender.sendGroups
     */
    async function tick(st) {
        load();
        if (!source.isBulletin()) { if (s.active) { s.active = false; save(); } return { skipped: 'mmis' }; }
        if (running) return { skipped: 'running' };   // 앞 회차가 아직 보내는 중 — 다음 회차가 그 사이 바뀜까지 한꺼번에 견준다
        running = true;
        try {
            const t = st && st.updatedAt ? Date.parse(st.updatedAt) : now();
            const catchUp = !!(watch.catchingUp && watch.catchingUp());
            const stale = !st || !st.zones || !(t - (st.listsOkMs || 0) < status.STALE_MS);
            if (catchUp || stale) {
                const why = catchUp ? '끊긴 동안의 통보문을 보충하는 중' : '통보문 목록을 10분 넘게 못 받음';
                if (!s.heldSinceMs || s.heldWhy !== why) log(`멈춤 — ${why}(푸시·화면 갱신을 멈춘다 — 앱에 늦어짐 안내)`);
                if (!s.heldSinceMs) s.heldSinceMs = t;
                s.heldWhy = why;
                if (catchUp) s.baselineWhy = '보충';   // ① 보충으로 들어온 옛 통보문으로는 푸시를 내지 않는다 — 보충이 끝난 첫 회차는 기준선만
                save();
                return { held: true, why };
            }
            let prev = s.zones, prevLapsed = s.lapsed || {}, prevMs = s.lastOkMs, baseline = null;
            let lateSent = s.lateSent || {};   // 「시간 지남」 뒤 취소를 이미 알린 단위 → 그 창의 끝 시각
            if (!s.active) baseline = '통보문 기준으로 막 바꿈';
            else if (!prev || !prevMs) baseline = '처음(앞 상태 없음)';
            else if (s.baselineWhy) baseline = s.baselineWhy + '이 끝남';
            //   보충이 한 회차 안에서 시작해 끝나면 위 멈춤 분기를 한 번도 안 거친다(서버가 3일 넘게 꺼졌다 켜진 때 등) — 마지막 정상 계산 뒤에 보충이 끝난 적이 있으면 기준선.
            //   독립 검토 2026-11-30 재현: 4일 전 상태로 돌아온 첫 회차에 며칠 전 끝난 특보의 「해제」가 나갔다.
            else if (watch.catchUpEndMs && watch.catchUpEndMs() > prevMs) baseline = '보충이 끝남';
            else if (firstTick) {
                try {
                    const re = recomputeAt(prevMs);
                    lateSent = Object.assign({}, re.lapseCancels, lateSent);   // 켜기 전에 이미 취소돼 있던 것은 보낸 것으로 친다 — 그 통보문이 고쳐져 다시 와도 내지 않는다(사용자 2027-01-01 「이번거는 보내지말고」)
                    const off = push.diffToGroups(prev, prevMs, re.zones, prevMs).groups.length;
                    if (off) log(`서버를 켠 첫 회차 — 앞 상태를 지금 코드로 다시 읽으니 ${off}묶음이 다르다(코드가 바뀜). 그 차이는 푸시 없이 새 읽기로 맞춘다`);
                    prev = re.zones; prevLapsed = re.lapsed || {};
                } catch (e) { log('서버를 켠 첫 회차 — 앞 상태 다시 계산 실패, 저장해 둔 상태로 견준다: ' + (e && e.message)); }
            }
            firstTick = false;
            const zones = st.zones;
            let r = { groups: [], skipped: [] }, diffError = null;
            //   견주다 예외가 나면 이번 회차 푸시만 건너뛰고 상태는 나아간다 — 그대로 두면 매분 같은 예외로 푸시·화면이 모두 멈춘다(독립 검토 2026-11-30). 기록에 남겨 관리자 화면에서 보이게 한다.
            //   화면에 회색 「시간 지남」으로 있던 예비가 이번에 취소됐으면 「취소」도 알린다(사용자 확정 2027-01-01). 회색이 이미 사라진(6시간) 뒤의 취소는 알리지 않는다.
            //   같은 창의 취소는 한 번만(lateSent) — 「없음」 통보문이 고쳐져 회색이 되살아났다가 다시 「없음」이 와도 되풀이하지 않는다(독립 검토 2027-01-01 재현).
            const late = Object.fromEntries(Object.entries(prevLapsed).filter(([u, z]) => z.expMs > t && (st.lapseCancels || {})[u] === z.endMs && lateSent[u] !== z.endMs && !(st.lapsed || {})[u] && (!zones[u] || zones[u].derived)));   // derived = 딸린 구역만 특보라 화면용으로 채운 큰 해역(제 특보가 아니다)
            if (!baseline) { try { r = push.diffToGroups(prev, prevMs, zones, t, st.lapsed, late); } catch (e) { diffError = String((e && e.message) || e); log('⚠ 바뀜 계산 실패 — 이번 회차 푸시를 건너뛴다: ' + diffError); } }
            // ① 화면 파일 먼저 — 푸시를 눌러 앱을 열었을 때 새 상태가 보이게
            try { writeTrees(prev && prevMs ? status.toTree(prev, prevMs) : st.current, st.current); }
            catch (e) { log('특보현황 파일 쓰기 실패(다음 분에 다시): ' + (e && e.message)); }
            // ② 푸시(묶음이 없으면 미발송분 재시도만)
            let sent = true;
            try { sent = await send(r.groups); } catch (e) { sent = false; log('푸시 보내기 실패: ' + (e && e.message)); }
            //   상태는 푸시 직후에 저장한다 — 위치기반 신호(단말마다 보내 오래 걸릴 수 있다)를 기다리는 동안 서버가 꺼지면 다시 켠 뒤 같은 푸시가 또 나가던 틈을 줄인다(전체 재검토 2026-11-30).
            const entry = (baseline || r.groups.length || r.skipped.length || diffError)
                ? { atMs: t, baseline, sent, error: diffError || undefined, groups: r.groups.map((g) => ({ templateId: g.templateId, typeName: g.typeName, level: g.level, zones: g.items.map((i) => i.zones[0]) })), skipped: r.skipped } : null;
            if (baseline) log(`기준선만 세움(푸시 없음) — ${baseline}`);
            else if (r.groups.length) log(`푸시 ${r.groups.length}묶음${sent ? '' : '(일부 실패 — 다음 분에 다시)'}: ${r.groups.map((g) => g.templateId + ' ' + g.items.map((i) => i.zones[0]).join('·')).join(' | ')}`);
            if (r.skipped.length) log('보내지 않은 바뀜: ' + r.skipped.map((x) => `${x.unit}(${x.templateId})`).join(', '));
            if (s.heldSinceMs) log('다시 받기 시작');
            if (!baseline && !diffError) for (const [u, z] of Object.entries(late)) lateSent[u] = z.endMs;
            lateSent = Object.fromEntries(Object.entries(lateSent).filter(([, e]) => e + 24 * 3600e3 > t));   // 판정이 그 창을 기억하는 동안만(bulletin_status LAPSE_KNOW_MS)
            s = { active: true, lastOkMs: t, zones, lapsed: st.lapsed || {}, lateSent, log: entry ? (s.log || []).concat(entry).slice(-LOG_KEEP) : (s.log || []) };
            save();
            // ③ 위치기반 경보 신호
            try { await dispatch(); } catch (e) { log('위치기반 경보 신호 실패(다른 동작 영향 없음): ' + (e && e.message)); }
            return { groups: r.groups, baseline, sent, skipped: r.skipped };
        } finally { running = false; }
    }

    /**
     * ② 특보 확인이 늦어지고 있나 — 통보문 기준인데 마지막으로 제대로 계산한 지 10분이 넘었으면 참(보충 중에는 계산이 멈추므로 보충이 끝날 때까지).
     *   통보문을 다 받은 회차에만 계산하므로(scheduler.bulletinGate) 목록이 끊긴 때도, 계산이 고장 난 때도 10분에 참이 된다(보내기 실패는 push_sender 미발송 재시도가 맡고 여기 잡히지 않는다).
     * 예: delay() → { delayed:false }  ·  { delayed:true, why:'통보문 목록을 10분 넘게 못 받음', okMs:… }
     * @param {number} [nowMs]  @returns {{delayed:boolean, why?:string, okMs?:number|null}}
     * [연계] ← publicDelay(이 파일) · status
     */
    function delay(nowMs = now()) {
        if (!source.isBulletin()) return { delayed: false };
        load();
        if (s.active && s.lastOkMs && nowMs - s.lastOkMs < status.STALE_MS) return { delayed: false };
        return { delayed: true, why: s.heldWhy || '통보문 기준 계산이 10분 넘게 멈춤', okMs: s.lastOkMs || null };
    }

    /** 관리자 화면용 상태. 예: status() → { source:{source:'bulletin',…}, lastOkMs, delay:{delayed:false}, log:[…최근 30] } */
    function statusOf() {
        load();   // MMIS 기준이면 delay() 가 상태 파일을 읽기 전에 돌아온다 — 여기서 읽지 않으면 서버를 켠 직후 s 가 비어 던진다(독립 검토 2026-11-30)
        const d = delay();
        return { source: source.get(), active: !!s.active, lastOkMs: s.lastOkMs || null, delay: d, log: (s.log || []).slice(-30) };
    }

    return { tick, delay, status: statusOf };
}

let real = null;
const getReal = () => (real = real || createLive());

/**
 * 앱에 보일 「특보 확인이 늦어지고 있음」 — 화면은 잠그지 않는다(사용자 확정 2026-12-27 「잠그지 않고 안내 띠 보이기」).
 *   판정이 실패하면 null(띠 없음) — 점검 상태 조회 전체가 같이 실패하지 않게.
 * 예: publicDelay() → { delayed:false }  ·  { delayed:true, okMs:1798… }(마지막으로 제대로 계산한 때, 없으면 null)
 * @returns {{delayed:boolean, okMs?:number|null}|null}
 * [연계] ← routes/admin.js GET /api/block-status / → client/js/forecast/alerts/warning_delay.js
 */
function publicDelay() {
    try { const d = getReal().delay(); return d.delayed ? { delayed: true, okMs: d.okMs } : { delayed: false }; }
    catch (e) { console.warn('[통보문 기준] 늦어짐 판정 실패:', e && e.message); return null; }
}

module.exports = { publicDelay, tick: (st) => getReal().tick(st), delay: (ms) => getReal().delay(ms), status: () => getReal().status(), createLive, FILE };
