'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/gale_risk_feed.js
 * 역할  : 통보문으로 계산한 육상 강풍특보(services/gale_status)를 「위험예측」이 읽는 파일 꼴로 매분 써 둔다.
 *         위험예측(services/risk_store)은 이 파일에서 관광지마다 「이곳에 강풍주의보·경보」 안내를 만든다(점수에는 들어가지 않는다 — 안내 줄만).
 *         종전에는 MMIS 특보 수집기가 받은 응답에서 강풍 행을 골라 같은 파일에 썼다(services/gale_warning_store).
 * 사용자 확정(원문) 2027-01-02:
 *   「더이상 mmis 수집은 하지않을거야」 · (위험예측의 강풍도 통보문으로 바꾸고 한 번에 진행할지 묻자) 「좋아. 진행과정에사 각 단계에서 회귀검사를 해야하고.
 *    또한 기존의 통보문을 통한 특보 로직에 문제가 발생하면 절대안돼」
 * 파일 꼴을 그대로 둔 까닭: 위험예측은 파일이 바뀐 때를 보고 계산을 다시 한다(risk_store 의 입력 서명). 읽는 쪽을 건드리지 않고 쓰는 쪽만 바꿨다.
 * ----------------------------------------------------------------------------
 * [종전(MMIS)과 달라지는 것 — 설계 services/bulletin_live.design.md §13.3]
 *   · 강풍 **예비특보**가 빠진다. MMIS 는 예비 행을 줬지만 통보문 쪽 강풍 계산에는 예비가 아직 없다(analysis/bulletin_survey/README ㉗ 「아직 없는 것」).
 *   · 해제 통보문이 나온 특보는 해제 예고 칸에 그 해제 시각을 적는다(통보문은 해제 시각을 분 단위로 준다).
 *   · 태풍 때 육지 태풍특보로 바뀐 구역은 강풍 행이 없다(MMIS 도 강풍 행만 골랐다 — 같다).
 * [연계]
 *  - 사용하는 파일 : services/gale_status(compute · STALE_MS) · services/bulletin_watch(bulletins · listsOkMs · catchingUp)
 *  - 저장          : data/gale_warnings.json — { savedAt, count, rows:[{ src:'bulletin', live:true, zoneCd, zoneNm, lvl, tmFc, tmEf, tmEd:'', clrNtcTm }] }(행이 바뀔 때만)
 *                   data/risk_forecast/gale_status.json — { checkedAt }(매번 — 위험예측이 이 시각으로 10분 낡음을 본다)
 *  - 서버 API      : 없음
 *  - 나를 쓰는 곳  : scheduler.js runWarningCycle(통보문을 다 받은 회차마다) · 검사 scripts/test_gale_risk_feed.js
 *  - 읽는 곳       : services/risk_store.js(galeFor · coastWarnings · sources) · routes/data_collection_status(수집 현황 「육상 강풍특보」)
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const pad = (n) => String(n).padStart(2, '0');

/** ms → 'YYYY.MM.DD HH:MM'(KST). 위험예측의 시각 풀이(risk_time.parseMmisTime · marine_fusion.warnTime)가 읽는 꼴. 예: stamp(Date.UTC(2026,9,18,3)) → '2026.10.18 12:00' */
function stamp(ms) {
    const d = new Date(ms + 9 * 3600e3);
    return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/**
 * 강풍 계산 결과 → 위험예측이 읽는 행. 구역마다 지금 것과 기다리는 것(발효 전인 등급 변경) 가운데 **강풍인 것만**.
 *   기다리는 것은 src 를 'bulletinReady' 로 적는다 — 위험예측(risk_store.galeFor)이 「…Ready」 행을 **다가오는 것**(예비 쪽 목록 · 그 발효 시각부터)으로 읽는다.
 *   없으면: 위험예측은 예비가 아닌 행을 발효 시각과 상관없이 「지금 발효」로 읽어, 주의보 중에 다음 날 03시 경보 변경이 오면 그 자리에서 「강풍경보 발효」가 된다(독립 검토 2027-01-02 — 2년 자료에 98번).
 *   바다 쪽도 같은 규칙이다 — 발효 전인 변경(upcoming)을 예비 쪽 목록으로 보인다(risk_store.warningsFor).
 *   모든 구역을 쓴다(지도용으로 고른 82곳만이 아니다 — 관광지가 든 구역이 그 밖일 수 있다).
 * 예: rowsOf({ L1090700: { name:'여수', kind:'강풍', level:'경보', efMs:…, clr:'29일 오전(06시~12시)', relMs:0, next:null, tmFc:'2026-11-28 04:00:00.0', cut:false } })
 *     → [{ src:'bulletin', live:true, zoneCd:'L1090700', zoneNm:'여수', lvl:'경보', tmFc:'2026.11.28 04:00', tmEf:'2026.11.28 06:00', tmEd:'', clrNtcTm:'29일 오전(06시~12시)' }]
 * @param {Object<string, object>} zones gale_status.compute(…).zones
 * @returns {Array<object>} 구역 번호·등급 순
 * [연계] ← save(이 파일) / 읽는 쪽 risk_store.galeFor 는 live·zoneCd·lvl·src 와 시각 칸을 쓴다(2027-01-02 저녁부터 구역을 이름이 아니라 번호 zoneCd 로 고른다 — config/coastal_safety/risk_spot_gale_zones.json)
 */
function rowsOf(zones) {
    const out = [];
    for (const [id, z] of Object.entries(zones || {})) {
        const one = (w, rel, cut, wait) => {
            if (!w || w.kind !== '강풍') return;
            const fc = Date.parse(String(w.tmFc || '').slice(0, 19).replace(' ', 'T') + '+09:00');
            out.push({
                src: wait ? 'bulletinReady' : 'bulletin', live: true, zoneCd: id, zoneNm: z.name, lvl: w.level,
                tmFc: cut || !Number.isFinite(fc) ? '' : stamp(fc),   // cut = 보관 기간보다 먼저 시작한 특보 — 그 통보문의 발표 시각은 이 특보의 발표 시각이 아니다
                tmEf: w.efMs ? stamp(w.efMs) : '', tmEd: '',
                clrNtcTm: rel ? stamp(rel) : (w.clr || ''),
            });
        };
        one(z, z.relMs, z.cut, false); one(z.next, 0, false, true);
    }
    return out.sort((a, b) => (a.zoneCd + a.lvl + a.tmEf < b.zoneCd + b.lvl + b.tmEf ? -1 : 1));
}

let prev = null, prevUnknown = -1;

/**
 * 한 번 쓴다(매분). 통보문 목록을 10분 넘게 못 받았거나 끊긴 동안을 보충하는 중이면 **아무것도 쓰지 않는다** —
 *   확인 시각이 멈추므로 위험예측이 10분 뒤 강풍을 「낡음」으로 빼고 「자료 없음」을 알린다(옛 강풍을 지금 것처럼 보이지 않는다).
 * 예: save() → { count: 22, wrote: true, unknown: 0 }  ·  못 받는 중 → { skipped: 'stale' }
 * @param {{status?: object, watch?: object, dir?: string, now?: number}} [o] 검사용 바꿔 끼우기
 * @returns {{count?: number, wrote?: boolean, unknown?: number, skipped?: string}}
 * [연계] ← scheduler.js runWarningCycle / → gale_status.compute · bulletin_watch
 */
function save(o = {}) {
    const status = o.status || require('./gale_status'), watch = o.watch || require('./bulletin_watch');
    const dir = o.dir || DIR, now = o.now || Date.now();
    const okMs = watch.listsOkMs ? watch.listsOkMs() : 0;
    if (!(now - okMs < status.STALE_MS) || (watch.catchingUp && watch.catchingUp())) return { skipped: 'stale' };
    const r = status.compute(watch.bulletins(), now), rows = rowsOf(r.zones), body = JSON.stringify(rows);
    if (r.unknown.length !== prevUnknown) {   // 모르는 구역 이름은 그 구역이 조용히 빠진다 — 개수가 바뀔 때마다 남긴다
        if (r.unknown.length) console.warn('[강풍 → 위험예측] 통보문에 모르는 구역 이름 — 그 구역은 빠져 있다:', JSON.stringify(r.unknown.slice(0, 5)));
        prevUnknown = r.unknown.length;
    }
    let wrote = false;
    if (body !== prev || !fs.existsSync(path.join(dir, 'gale_warnings.json'))) {
        const file = path.join(dir, 'gale_warnings.json'), tmp = file + '.' + process.pid + '.tmp';
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify({ savedAt: new Date(now).toISOString(), count: rows.length, rows }, null, 1));
        fs.renameSync(tmp, file);
        prev = body; wrote = true;
    }
    const sdir = path.join(dir, 'risk_forecast'), sfile = path.join(sdir, 'gale_status.json'), stmp = sfile + '.' + process.pid + '.tmp';
    fs.mkdirSync(sdir, { recursive: true });
    fs.writeFileSync(stmp, JSON.stringify({ checkedAt: new Date(now).toISOString() }));
    fs.renameSync(stmp, sfile);
    return { count: rows.length, wrote, unknown: r.unknown.length };
}

/** 검사용 — 모듈 안 기억을 비운다. */
function _resetForTest() { prev = null; prevUnknown = -1; }

module.exports = { save, rowsOf, stamp, _resetForTest };
