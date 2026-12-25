'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/gale_status.js
 * 역할  : 방재기상플랫폼 통보문만으로 **육상 특보구역별 강풍특보 상태**를 계산한다(주의보·경보, 발효 전·발효 중, 해제 예고).
 *         풍랑·태풍을 계산하는 services/bulletin_status.js 와 같은 걸음이지만 따로 둔다 — 강풍은 육지 구역이고
 *         부모·자식(연안바다·평수구역)·예비·푸시가 없어 훨씬 단순하다. 풍랑·태풍 흐름에는 손대지 않는다.
 * 사용자 2026-12-25:
 *   「강풍 특보를 … 해양종합정보 탭의 특보 현황 지도에 … 해안가 위주로 나오도록」 · 「푸시 알림을 보낼 생각은 없어 아직은」
 *   MMIS 에 기대지 않는다(사용자 방침 2026-11-18 「나중에는 mmis를 … 삭제할 예정 … 엮이면 안될 것」).
 * 규칙(analysis/bulletin_survey/README.md ㉗ — 2024-12~2026-12 통보문 5,390번 대조 전부 일치):
 *   관서별 입력시각 순으로 변경 칸(t2)의 강풍 항목을 적용한다. 발표·변경 = 그 등급 · 해제 = 지움 · 연장 = 해제 예고만 바꿈.
 *   구역 말: 「시·도」만 = 그 시·도 전부 · 「시·도(가, 나)」 = 가·나만 · 「시·도(가, 나 제외)」 = 뺀 나머지
 *            (풀이는 analysis/bulletin_survey/gale_survey.js resolve — 옛 이름·「전남광주통합시」 포함).
 *   시각은 풍랑·태풍과 같게 다룬다(bulletin_status.js computeFormal):
 *     · 해제는 그 항목의 해제 시각(t3)이 되어야 지운다. 그때까지는 특보를 두고 relMs 에 해제 시각을 적는다.
 *     · 발효 중인 특보 위에 발효 시각이 아직인 발표·변경이 오면 지금 것을 두고 next 로 든다.
 *     · 발효 전인 특보를 그 발효 시각 전에 해제하면 바로 뺀다.
 *     · 첫 통보문은 발효 중 칸(t6)으로 시작한다(보관 기간보다 먼저 발표된 특보).
 *   태풍: 육지 구역이 태풍특보로 바뀌면 「강풍 해제」 줄 없이 「태풍주의보 변경 : 구역」만 나온다 — 그 줄을 읽어 태풍 발효 시각에 강풍을 끝낸다(typhoonItems).
 *         태풍특보 자체는 여기서 내보내지 않는다(육지 태풍 표시는 사용자 결정 대기 2026-12-25).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : analysis/bulletin_survey/gale_survey.js(구역 말 읽기·풀이) · gale_zone_table.json(구역 번호) ·
 *                   gale_zones_selected.json(사용자가 고른 표시 구역 82곳)
 *  - 입력          : services/bulletin_watch.bulletins() 와 같은 꼴 [{ stn, office, rpt:'6', result:{ t1Title, tmFc, tmIn, t2, t3, t4, t6 } }]
 *  - 나를 쓰는 곳  : routes/weather.js GET /api/gale-status(snapshot — 해양종합정보 지도 client/js/ocean-map/warnings/ocean_warn_gale.js) · 검사 scripts/test_gale_status.js
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const path = require('path');
const G = require('../analysis/bulletin_survey/gale_survey');

const KST = (s) => Date.parse(String(s).slice(0, 19).replace(' ', 'T') + '+09:00');
const ACTS = new Set(['발표', '해제', '변경', '연장']);
const SELECTED = new Set(require(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'gale_zones_selected.json')).zones.map((z) => z.id));

/** 같은 호는 마지막 판만(호 번호는 해마다 다시 시작 — 연도를 붙인다), 입력시각 순. [연계] bulletin_status.js latest 와 같은 규칙 */
function latest(list) {
    const m = new Map();
    for (const b of list) { const r = b.result; const k = String(r.tmFc).slice(0, 4) + ' ' + r.t1Title; if (!m.has(k) || m.get(k).result.tmIn < r.tmIn) m.set(k, b); }
    return [...m.values()].sort((a, b) => (a.result.tmIn + a.result.tmFc).localeCompare(b.result.tmIn + b.result.tmFc));
}

/**
 * 변경 칸의 태풍 줄(발표·변경) → [{n, level, toks}]. 예: '(3) 태풍주의보 변경 : 전라남도(흑산도.홍도)' → [{ n:3, level:'주의보', toks:[…] }]
 * 육지 구역이 태풍특보로 바뀌면 그 구역의 강풍은 **「강풍주의보 해제」 줄 없이** 끝난다(한 구역에 강풍과 태풍이 함께 걸리지 않는다) — 이 줄을 안 읽으면 강풍이 끝없이 남는다.
 * 근거: 2024-08-20 종다리(광주청 제8-53호 「태풍주의보 변경 : 전라남도(흑산도.홍도)」 — 발효 중 칸에서 그 구역의 강풍이 빠짐) · 2022~2024 태풍 통보문 조사(다른 작업 가지).
 * @param {string} t2 변경 칸 @returns {Array<{n:number, level:string, toks:Array}>}
 * [연계] ← computeOffice
 */
function typhoonItems(t2) {
    const out = [];
    for (const l of G.lines(t2)) {
        const m = l.match(/^(?:\((\d+)\)\s*)?태풍(주의보|경보)\s*([^:]*?)\s*:\s*(.+)$/);
        if (m && /^(발표|변경)$/.test(G.norm(m[3]))) out.push({ n: +(m[1] || 0), level: m[2], toks: G.splitTop(m[4]).map(G.parseToken) });
    }
    return out;
}

/**
 * 한 관서의 특보 통보문들 → 구역 번호별 강풍 상태.
 * 예: 「(1) 강풍주의보 발표 : 제주도(추자도)」(발효 20시)를 19시에 계산 → Map { 'L…추자도' → { level:'주의보', efMs:20시, … } }
 * @param {Array} list 한 관서의 특보 통보문(rpt 6)  @param {number} nowMs 지금  @param {Array<string>} unknown 못 푼 구역 말을 여기 담는다
 * @returns {Map<string, {level, efMs, clr, relMs?, next?, tmFc, ho, office, inMs, cut?}>}
 * [연계] ← compute(이 파일)
 */
function computeOffice(list, nowMs, unknown) {
    const state = new Map();
    const ids = (it, r) => { const u = [], s = new Set(); for (const t of it.toks) for (const id of G.resolve(t, u)) s.add(id); for (const w of u) unknown.push({ office: list[0].office || list[0].stn, ho: r.t1Title, tmFc: r.tmFc, word: w }); return s; };
    let seeded = false;
    for (const b of latest(list)) {
        const r = b.result, items = G.parseItems(r.t2), ef = G.parseTimes(r.t3), clr = G.parseClear(r.t4);
        const base = { tmFc: r.tmFc, ho: r.t1Title, office: b.office || b.stn, inMs: KST(r.tmIn) };
        // 읽지 못한 강풍 줄·모르는 종류 말(발표·해제·변경·연장이 아닌 것)도 「모르는 말」로 남긴다 — 조용히 버리면 그 구역이 틀린 채로 아무도 모른다
        const galeLines = G.lines(r.t2).filter((l) => /강풍(주의보|경보)/.test(l)).length;
        if (galeLines !== items.length) unknown.push({ office: base.office, ho: r.t1Title, tmFc: r.tmFc, word: `읽지 못한 강풍 줄 ${galeLines - items.length}개` });
        for (const it of items) if (!ACTS.has(it.act)) unknown.push({ office: base.office, ho: r.t1Title, tmFc: r.tmFc, word: '모르는 종류 말: ' + it.act });
        if (!seeded) {
            // 첫 통보문: 발효 중 칸으로 시작한다 — 보관 기간보다 먼저 발표된 특보도 이렇게 잡힌다(발표 시각·해제 예고는 모른다: cut)
            for (const c of G.parseCurrent(r.t6)) for (const id of ids(c, r)) state.set(id, Object.assign({ level: c.level, efMs: 0, clr: '', cut: true }, base));
            // 발효 중 칸은 해제 통보문이 나온 순간 그 구역을 이미 뺀다 — 첫 통보문이 해제이고 해제 시각이 아직이면 넣어 둔다(아래 해제 항목이 그 시각까지 둔다)
            for (const it of items) if (it.act === '해제' && ef[it.n]) for (const id of ids(it, r)) if (!state.has(id)) state.set(id, Object.assign({ level: it.level, efMs: 0, clr: '', cut: true }, base));
            // 발효 중 칸은 「발효 전인 등급 변경」도 이미 새 등급으로 적는다 — 첫 통보문이 그런 변경이면 지금은 아직 옛 등급(반대 등급)이다.
            //   옛 등급을 앞선 통보문 것처럼(inMs-1) 넣어 두면 아래 변경 항목이 「발효 중인 것은 두고 다음으로」 규칙을 탄다(2026-12-25 독립 검토: 2025-02-05 흑산도.홍도)
            for (const it of items) if (it.act === '변경' && ef[it.n] > base.inMs) for (const id of ids(it, r)) state.set(id, Object.assign({ level: it.level === '경보' ? '주의보' : '경보', efMs: 0, clr: '', cut: true }, base, { inMs: base.inMs - 1 }));
            seeded = true;
        }
        // 태풍특보로 바뀐 육지 구역 — 강풍은 그 발효 시각에 끝난다(해제 줄은 따로 안 나온다). 바다 구역 말은 못 풀어도 정상이라 unknown 에 넣지 않는다.
        for (const ty of typhoonItems(r.t2)) {
            const t = ef[ty.n];
            for (const tk of ty.toks) for (const id of G.resolve(tk, [])) {
                const z = state.get(id); if (!z) continue;
                if (z.next && !(t && z.next.efMs < t)) delete z.next;
                if (t && !(z.efMs && z.efMs >= t)) Object.assign(z, { relMs: t, toTy: ty.level, inMs: base.inMs });   // 태풍 발효 시각까지는 강풍이 발효 중이다
                else state.delete(id);
            }
        }
        for (const it of items) {
            const t = ef[it.n], c = clr[it.n];
            for (const id of ids(it, r)) {
                // 이 통보문이 들어올 때 이미 해제 시각이 지난 특보는 끝난 것 — 기다리던 다음 특보가 있으면 그것이 이어받는다
                { const z = state.get(id); if (z && z.relMs && z.relMs <= base.inMs) { if (z.next) state.set(id, z.next); else state.delete(id); } }
                const z = state.get(id);
                if (it.act === '해제') {
                    if (z && t && z.next && z.next.efMs >= t) delete z.next;                      // 기다리던 다음 특보도 그 발효 전에 해제되면 이어받지 않는다
                    if (z && t && !(z.efMs && z.efMs >= t)) { Object.assign(z, { relMs: t, inMs: base.inMs }); delete z.toTy; }   // 해제 시각까지 둔다
                    else state.delete(id);                                                         // 해제 시각을 못 읽었거나 발효 전 해제 = 바로 뺀다
                } else if (it.act === '발표' || it.act === '변경') {
                    const nx = Object.assign({ level: it.level, efMs: t || 0, clr: c || '' }, base);
                    if (z && z.inMs !== base.inMs && !(z.efMs > nowMs) && nx.efMs > nowMs) z.next = nx;   // 발효 중인 것은 두고 다음으로
                    else state.set(id, nx);
                } else if (it.act === '연장' && z && c) { Object.assign(z, { clr: c, inMs: base.inMs }); delete z.relMs; delete z.toTy; }   // 해제 예고만 바꾼다(앞선 해제도 물린다)
            }
        }
    }
    for (const [id, z] of state) if (z.relMs && z.relMs <= nowMs) { if (z.next) state.set(id, z.next); else state.delete(id); }
    return state;
}

/**
 * 통보문 전부 → 구역 번호별 강풍 상태(모든 육상 구역) + 못 푼 구역 말.
 * 예: compute(watch.bulletins(), Date.now()).zones['L1090700'] → { name:'여수', level:'경보', upcoming:false, efMs, clr:'29일 오전(06시~12시)', … }
 * @param {Array} bulletins bulletin_watch.bulletins() 꼴  @param {number} nowMs 지금(ms)
 * @returns {{zones: Object<string, object>, unknown: Array<{office, ho, tmFc, word}>}}
 *   zones[id] = { name, level('주의보'|'경보'), upcoming(발효 전이면 true), efMs(0 = 모름), clr(해제 예고 글), relMs(해제 시각 — 해제 통보문이 나온 경우만),
 *                 next({level, efMs} — 발효 전인 등급 변경), tmFc, ho, office, selected(사용자가 고른 82곳인가) }
 *   unknown 이 비어 있지 않으면 통보문에 우리가 모르는 구역 이름이 나온 것이다 — 그 구역은 상태에서 빠져 있으니 **조용히 넘기지 말 것**.
 * [연계] ← scripts/test_gale_status.js / → computeOffice
 */
function compute(bulletins, nowMs = Date.now()) {
    const by = new Map(), unknown = [], zones = {};
    for (const b of bulletins) if (String(b.rpt) === '6' && b.result) { if (!by.has(b.stn)) by.set(b.stn, []); by.get(b.stn).push(b); }
    for (const list of by.values()) for (const [id, z] of computeOffice(list, nowMs, unknown)) {
        zones[id] = { name: G.BY_ID.get(id).n, level: z.level, upcoming: z.efMs > nowMs, efMs: z.efMs, clr: z.clr, relMs: z.relMs || 0, toTy: (z.relMs && z.toTy) || '',
            next: z.next ? { level: z.next.level, efMs: z.next.efMs } : null, tmFc: z.tmFc, ho: z.ho, office: z.office, selected: SELECTED.has(id) };
    }
    return { zones, unknown };
}

const STALE_MS = 10 * 60e3;   // 방재기상플랫폼 목록을 이만큼 못 받았으면 믿지 않는다(bulletin_status.js STALE_MS 와 같은 값) — 없으면: 접속이 끊긴 동안 옛 강풍이 「지금 발효 중」으로 계속 보인다
const CACHE_MS = 30e3;        // 같은 답을 이만큼 다시 쓴다(통보문은 1분마다 들어온다) — 없으면: 앱이 물을 때마다 2주치 통보문을 다시 읽는다
let _snap = null;
/**
 * 앱에 줄 강풍 현황 — 사용자가 고른 구역 가운데 지금 강풍특보가 있는 곳만.
 * 예: snapshot() → { fresh:true, updatedAt:'2026-12-25T13:20:00.000Z', zones:[{ id:'L1090700', name:'여수', level:'경보', upcoming:false, efMs, clr, relMs, next }], unknown:0 }
 *     방재기상플랫폼 목록을 10분 넘게 못 받았거나 끊긴 동안을 보충하는 중이면 → { fresh:false, zones:[] } (옛 것을 지금 것처럼 보이지 않는다 — 화면은 「자료 지연」을 적는다)
 * @param {{watch?: object, now?: Function}} [o] 검사용 바꿔 끼우기(바꿔 끼우면 캐시를 쓰지 않는다)
 * @returns {{fresh: boolean, updatedAt: string, zones: Array<object>, unknown: number}}
 * [연계] ← routes/weather.js GET /api/gale-status / → compute · services/bulletin_watch(bulletins·listsOkMs·catchingUp)
 */
function snapshot(o = {}) {
    const now = (o.now || Date.now)(), watch = o.watch || require('./bulletin_watch');
    if (!o.watch && _snap && now - _snap.at < CACHE_MS) return _snap.body;
    const okMs = watch.listsOkMs ? watch.listsOkMs() : 0;
    const fresh = now - okMs < STALE_MS && !(watch.catchingUp && watch.catchingUp());
    const body = { fresh, updatedAt: new Date(now).toISOString(), zones: [], unknown: 0 };
    if (fresh) {
        const r = compute(watch.bulletins(), now);
        body.zones = Object.entries(r.zones).filter(([, z]) => z.selected).map(([id, z]) => ({ id, name: z.name, level: z.level, upcoming: z.upcoming, efMs: z.efMs, clr: z.clr, relMs: z.relMs, toTy: z.toTy, next: z.next }));
        body.unknown = r.unknown.length;
        if (r.unknown.length) console.warn('[강풍 현황] 통보문에 모르는 구역 이름 — 그 구역은 빠져 있다:', JSON.stringify(r.unknown.slice(0, 5)));
    }
    if (!o.watch) _snap = { at: now, body };
    return body;
}

module.exports = { compute, computeOffice, typhoonItems, latest, snapshot, SELECTED, STALE_MS };
