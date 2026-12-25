'use strict';
/**
 * gale_survey.js — 강풍 통보문 전수 조사(2024-12 ~ 2026-12). 풍랑·태풍의 lifecycle_check.js 와 같은 일을 강풍(육상 특보구역)에 한다.
 *
 * 무엇을 보나
 *   ① 강풍 변경 칸(t2)의 구역 말을 지도 구역 번호로 풀 수 있는가(못 푼 말 전부 출력)
 *   ② 「앞 통보문의 발효 중 칸(t6) + 이 통보문의 변경 칸(t2) = 이 통보문의 발효 중 칸(t6)」이 맞는가 — 관서별·통보문마다
 *   ③ 발효 시각(t3)·해제 예고(t4)·예비특보(rpt 7 의 t4, 특보 통보문의 t7)·참고사항(other)의 꼴
 *   ④ 사용자가 고른 구역(gale_zones_selected.json)에 강풍특보가 얼마나 걸렸나
 *
 * 구역 말 읽는 규칙(이 조사로 확인한 것 — 결과는 README 「강풍」 절)
 *   「시·도」만            = 그 시·도에 딸린 구역 전부
 *   「시·도(가, 나)」      = 가·나만
 *   「시·도(가, 나 제외)」 = 가·나를 뺀 나머지 전부
 *   구역 이름이 다시 나뉜 구역의 옛 이름(「강릉」「완도」)이면 딸린 구역 전부(강릉평지 + 강릉산지)
 *   2026-06-01 구역 개편 전 이름(「강원북부산지」「제주도서부」 …)은 OLD_NAMES 로 지금 구역에 맞춘다
 *
 * 실행: node gale_survey.js [--from=2024-12] [--show=관서번호]   (--show 는 그 관서의 어긋난 통보문을 길게 찍는다)
 * [연계] ← 사람이 실행(분석용) · raw_2024 · raw · raw_gale(collect.js --queries=6:강풍) · gale_zone_table.json(build_gale_zone_table.py) · gale_zones_selected.json
 */
const fs = require('fs'), path = require('path');

const norm = (s) => String(s).replace(/[\s·.]/g, '');
const lines = (t) => String(t || '').split(/<br\s*\/?>|\n/i).map((s) => s.trim()).filter(Boolean);
const KST = (s) => Date.parse(String(s).slice(0, 19).replace(' ', 'T') + '+09:00');

/** 괄호 밖 쉼표로만 나눈다. 예: '경상남도(창원, 거제), 부산' → ['경상남도(창원, 거제)', '부산'] */
function splitTop(s) {
    const o = []; let d = 0, c = '';
    for (const ch of String(s)) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(c.trim()); c = ''; } else c += ch; }
    if (c.trim()) o.push(c.trim());
    return o;
}

/**
 * 구역 말 하나 → {head, mode, kids}.
 * 예: '제주도(추자도 제외)' → {head:'제주도', mode:'exc', kids:['추자도']} · '부산' → {head:'부산', mode:'all', kids:[]}
 *     '전라남도(신안(흑산면제외), 흑산도.홍도 제외)' → exc, kids ['신안(흑산면제외)', '흑산도홍도'](구역 이름 안의 괄호는 그대로 둔다)
 */
function parseToken(t) {
    const m = String(t).match(/^([^(]+)\((.*)\)$/);
    if (!m) return { head: norm(t), mode: 'all', kids: [], raw: t };
    const flat = m[2].replace(/\([^()]*\)/g, '');           // 구역 이름 안의 괄호(「신안(흑산면제외)」)는 「제외」 판정에서 뺀다
    const exc = /제외\s*$/.test(flat);
    return { head: norm(m[1]), mode: exc ? 'exc' : 'inc', kids: splitTop(exc ? m[2].replace(/\s*제외\s*$/, '') : m[2]).map(norm), raw: t };
}

/** 변경 칸 → 강풍 항목들. 예: '(1) 강풍주의보 발표 : 인천(옹진)' → [{n:1, level:'주의보', act:'발표', toks:[…]}] */
function parseItems(t2) {
    const out = [];
    for (const l of lines(t2)) {
        const m = l.match(/^(?:\((\d+)\)\s*)?강풍(주의보|경보)\s*([^:]*?)\s*:\s*(.+)$/);
        if (m) out.push({ n: +(m[1] || 0), level: m[2], act: norm(m[3]), toks: splitTop(m[4]).map(parseToken), raw: m[4] });
    }
    return out;
}

/** 발효 중 칸 → [{level, toks}] (강풍 줄만) */
function parseCurrent(t6) {
    const out = [];
    for (const l of lines(t6)) { const m = l.match(/^[oOㅇ○*]?\s*강풍(주의보|경보)\s*:\s*(.+)$/); if (m) out.push({ level: m[1], toks: splitTop(m[2]).map(parseToken) }); }
    return out;
}

/** 발효 시각 칸(t3) → {항목 번호: ms}. 예: '(1) 강풍주의보 발표 : 2025년 01월 08일 20시 00분' → {1: …} */
function parseTimes(t3) {
    const o = {};
    for (const l of lines(t3)) { const m = l.match(/^(?:\((\d+)\))?[^:]*:\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\d{1,2})시\s*(\d{1,2})분/); if (m) o[+(m[1] || 0)] = Date.parse(`${m[2]}-${m[3].padStart(2, '0')}-${m[4].padStart(2, '0')}T${m[5].padStart(2, '0')}:${m[6].padStart(2, '0')}:00+09:00`); }
    return o;
}

/** 내용 칸(t4) → {항목 번호: 해제 예고 글}. 머리 「(1) ,(4) 강풍주의보 발표」는 번호를 전부 읽는다. */
function parseClear(t4) {
    const o = {}; let cur = [];
    for (const l of lines(t4)) {
        const h = l.match(/^((?:\(\d+\)\s*,?\s*)+)/); if (h) cur = [...h[1].matchAll(/\((\d+)\)/g)].map((m) => +m[1]);
        const c = l.match(/해제\s*예고\s*:\s*(.+)$/); if (c) for (const n of cur) o[n] = c[1].trim();
    }
    return o;
}

/** 예비특보 목록(rpt 7 의 t4 · 특보 통보문의 t7) → 강풍 줄들 [{when, toks}]. 예: '(2) 강풍 예비특보' 아래 'o 11월 28일 오전(06시~12시) : 전라남도(여수)' */
function parseYebi(t) {
    const out = []; let kind = '';
    for (const l of lines(t)) {
        const h = l.match(/^\(\d+\)\s*(\S+?)\s*예비특보/); if (h) { kind = h[1]; continue; }
        const m = l.match(/^[oOㅇ○*]\s*(\d{1,2}월\s*\d{1,2}일[^:]*?)\s*:\s*(.+)$/);
        if (m && kind === '강풍') out.push({ when: m[1].trim(), toks: splitTop(m[2]).map(parseToken) });
    }
    return out;
}

// ── 구역 표 ────────────────────────────────────────────────────────────────
const TABLE = JSON.parse(fs.readFileSync(path.join(__dirname, 'gale_zone_table.json'), 'utf8'));
const BY_ID = new Map(TABLE.map((z) => [z.id, z]));
const leavesOf = (z) => (z.leaf ? [z.id] : TABLE.filter((c) => c.parent === z.id).map((c) => c.id));
/** 통보문의 시·도 이름 → 지도의 시·도 이름. 「전라남도」는 2026-11-25 까지, 「전남광주통합시」는 11-28 부터 쓰였다(조사 결과). */
const HEAD_ALIAS = { 전라남도: '전남광주', 전남광주통합시: '전남광주', 전남광주통합특별시: '전남광주', 전라북도: '전북자치도' };
/** 「전라남도」「광주」로 따로 쓰던 때(2026-11-25 까지)의 범위 — 지도에서는 둘이 「전남광주」 하나다. */
const GWANGJU = ['L1180110', 'L1180120'];
/** 2026-06-01 구역 개편 전 이름 → 지금 구역 이름들. 제주는 경계가 꼭 같지는 않다(scripts/build_accident_warn_flags.js 의 근사와 같은 짝). */
const OLD_NAMES = {
    강원북부산지: ['고성산지', '속초산지', '양양산지', '인제산지', '양구산지'], 강원중부산지: ['강릉산지', '평창산지', '홍천산지'], 강원남부산지: ['동해산지', '삼척산지', '정선산지'],
    경북북동산지: ['영양산지', '봉화산지', '울진산지'],
    제주도서부: ['제주시서부', '서귀포시서부'], 제주도동부: ['제주시동부', '서귀포시동부'], 제주도북부: ['제주시북부'], 제주도남부: ['서귀포시남부'],
    제주도북부중산간: ['제주시중산간'], 제주도남부중산간: ['서귀포시중산간'],
};
const HEADS = {};      // 지도의 시·도 → {이름 → 구역 번호들}
for (const z of TABLE) {
    const H = HEADS[norm(z.head)] = HEADS[norm(z.head)] || { all: new Set(), name: {} };
    if (z.leaf) H.all.add(z.id);
    for (const nm of new Set([z.n, z.N, z.N.replace(/(시|군)$/, ''), z.n.replace(/(시|군)$/, '')])) if (nm) H.name[norm(nm)] = leavesOf(z);
}
for (const [old, now] of Object.entries(OLD_NAMES)) for (const H of Object.values(HEADS)) { const ids = now.flatMap((n) => H.name[norm(n)] || []); if (ids.length === now.length) H.name[old] = ids; }
// 「서해5도」「울릉도.독도」「흑산도.홍도」는 시·도 자리에 그대로 온다
const headOf = (h) => HEADS[norm(HEAD_ALIAS[h] || h)];

/**
 * 구역 말 → 구역 번호들. 못 푼 말은 unknown 에 담고 푼 것만 돌려준다.
 * 예: resolve(parseToken('인천(옹진군 제외)'), []) → Set{강화, 인천영종, 인천남부, 인천북부 의 번호}
 * @param {{head:string, mode:string, kids:string[], raw:string}} tok  @param {string[]} unknown  @returns {Set<string>}
 */
function resolve(tok, unknown) {
    const H = headOf(tok.head);
    if (!H) {
        // 시·도 자리에 구역 이름이 그대로 온 꼴(「흑산도.홍도」) — 전국에서 하나뿐인 이름일 때만 읽는다
        const hit = [...new Set(Object.values(HEADS))].map((x) => x.name[tok.head]).filter(Boolean);   // HEADS 의 「광주」와 「전남광주」는 같은 것 — 두 번 세면 「흑산도.홍도」가 둘로 보여 못 푼다
        if (tok.mode === 'all' && hit.length === 1) return new Set(hit[0]);
        unknown.push(tok.raw); return new Set();
    }
    let all = new Set(H.all);
    if (tok.head === '전라남도') GWANGJU.forEach((g) => all.delete(g));
    if (tok.head === '광주' && H === HEADS[norm('전남광주')]) all = new Set(GWANGJU);
    if (tok.mode === 'all') return all;
    const ids = new Set();
    for (const k of tok.kids) { const hit = H.name[k]; if (hit) hit.forEach((i) => ids.add(i)); else unknown.push(tok.head + '(' + k + ')'); }
    if (tok.mode === 'inc') return ids;
    for (const i of ids) all.delete(i);
    return all;
}
// 「광주」가 시·도 자리에 오면 전남광주의 광주 두 구역이다(경기도의 「광주」는 「경기도(광주)」로 온다)
HEADS[norm('광주')] = HEADS[norm('전남광주')];

/** 원문 묶음을 읽는다 — 같은 번호는 한 번, 같은 호(연도 + 호수)는 마지막 판만. */
function load(dirs) {
    const m = new Map();
    for (const d of dirs) {
        const r = path.join(__dirname, d); if (!fs.existsSync(r)) continue;
        for (const ym of fs.readdirSync(r)) for (const f of fs.readdirSync(path.join(r, ym)))
            for (const [c, it] of Object.entries(JSON.parse(fs.readFileSync(path.join(r, ym, f), 'utf8')).items)) if (it.result) m.set(c, Object.assign({ stn: c.split('|')[1] }, it));
    }
    const last = new Map();
    for (const b of m.values()) { const k = [b.rpt, b.stn, String(b.result.tmFc).slice(0, 4), b.result.t1Title].join('|'); if (!last.has(k) || last.get(k).result.tmIn < b.result.tmIn) last.set(k, b); }
    return [...last.values()];
}

module.exports = { norm, lines, splitTop, parseToken, parseItems, parseCurrent, parseTimes, parseClear, parseYebi, resolve, load, TABLE, BY_ID, OLD_NAMES };

if (require.main === module) {
    const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true]; }));
    const from = args.from || '2024-12';
    const all = load(['raw_2024', 'raw', 'raw_gale']).filter((b) => b.result.tmFc.slice(0, 7) >= from);
    const OFFICE = { 105: '강원청', 109: '수도권청', 133: '대전청', 143: '대구청', 146: '전주지청', 156: '광주청', 159: '부산청', 184: '제주청' };
    const nameOf = (id) => BY_ID.get(id).n;
    const sp = all.filter((b) => b.rpt === '6'), yb = all.filter((b) => b.rpt === '7');
    const count = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
    const top = (o, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v} ${k}`).join(' | ');

    // ① 자료
    const withGale = sp.filter((b) => /강풍/.test(b.result.t2 || ''));
    const span = (l) => l.map((b) => b.result.tmFc).sort();
    console.log(`\n■ 자료  특보 통보문 ${sp.length}편(${span(sp)[0].slice(0, 10)} ~ ${span(sp).pop().slice(0, 10)}) · 그중 변경 칸에 강풍이 있는 것 ${withGale.length}편 · 예비특보 통보문 ${yb.length}편`);
    const byStn = {}; for (const b of withGale) count(byStn, OFFICE[b.stn]);
    console.log('  관서별 강풍 통보문:', top(byStn, 9));

    // ② 변경 종류 · 구역 표현 · 못 읽은 것
    const acts = {}, forms = {}, unknown = {}, unread = [];
    for (const b of withGale) {
        const items = parseItems(b.result.t2);
        const galeLines = lines(b.result.t2).filter((l) => /강풍/.test(l.split(':')[0]));
        if (galeLines.length !== items.length) unread.push(b.stn + ' ' + b.result.tmFc.slice(0, 16) + ' ' + b.result.t2.slice(0, 120));
        for (const it of items) { count(acts, it.level + ' ' + it.act); for (const t of it.toks) { count(forms, { all: '시·도만', inc: '시·도(구역…)', exc: '시·도(… 제외)' }[t.mode]); const u = []; resolve(t, u); u.forEach((x) => count(unknown, x)); } }
    }
    for (const b of sp) for (const c of parseCurrent(b.result.t6)) for (const t of c.toks) { const u = []; resolve(t, u); u.forEach((x) => count(unknown, x)); }
    console.log(`\n■ 변경 칸  종류: ${top(acts)}\n  구역 표현: ${top(forms)}\n  강풍 줄인데 못 읽은 통보문 ${unread.length}편`, unread.slice(0, 5));
    console.log('  구역 번호로 못 푼 말(변경 칸 + 발효 중 칸):', Object.keys(unknown).length ? top(unknown, 40) : '없음');

    // ③ 생애주기 검산: 앞 통보문의 발효 중 칸 + 이 통보문의 변경 칸 = 이 통보문의 발효 중 칸
    const cur = (r) => { const m = new Map(); for (const c of parseCurrent(r.t6)) for (const t of c.toks) for (const id of resolve(t, [])) m.set(id, c.level); return m; };
    let ok = 0, ng = 0, noLevelChange = 0, changes = 0; const bad = [], perStn = {}, intervals = [], lead = { 발표: {}, 변경: {}, 해제: {} }, clearForm = {}, clearHas = { yes: 0, no: 0 };
    for (const stn of Object.keys(OFFICE)) {
        const l = sp.filter((b) => b.stn === stn).sort((a, b) => (a.result.tmIn + a.result.tmFc).localeCompare(b.result.tmIn + b.result.tmFc));
        let led = null; const open = new Map(); perStn[stn] = { ok: 0, ng: 0 };
        for (const b of l) {
            const r = b.result, now = cur(r), items = parseItems(r.t2), ef = parseTimes(r.t3), clr = parseClear(r.t4), fc = KST(r.tmFc);
            for (const it of items) {
                const ids = new Set(); for (const t of it.toks) for (const id of resolve(t, [])) ids.add(id);
                const t = ef[it.n] || fc, kind = /^해제예고|^연장/.test(it.act) ? '연장' : /^해제/.test(it.act) ? '해제' : it.act;
                if (lead[kind]) count(lead[kind], Math.round((t - fc) / 3600e3) + '시간');
                if (kind === '발표' || kind === '변경') { count(clearHas, clr[it.n] ? 'yes' : 'no'); if (clr[it.n]) count(clearForm, clr[it.n].replace(/\d+/g, 'N')); }
                if (kind === '변경') { changes++; if (led && [...ids].every((id) => led.get(id) === it.level)) noLevelChange++; }
                for (const id of ids) {
                    if (kind === '해제') { if (led) led.delete(id); const o = open.get(id); if (o) { intervals.push({ id, s: o.s, e: t, lv: o.lv }); open.delete(id); } }
                    else if (kind === '발표' || kind === '변경') { if (led) led.set(id, it.level); const o = open.get(id); if (o && o.lv !== it.level) { intervals.push({ id, s: o.s, e: t, lv: o.lv }); open.set(id, { s: t, lv: it.level }); } else if (!o) open.set(id, { s: t, lv: it.level }); }
                }
            }
            if (led) {
                const A = [...led].map(([i, v]) => i + v).sort().join('|'), B = [...now].map(([i, v]) => i + v).sort().join('|');
                if (A === B) { ok++; perStn[stn].ok++; } else {
                    ng++; perStn[stn].ng++;
                    const onlyLed = [...led].filter(([i, v]) => now.get(i) !== v).map(([i, v]) => nameOf(i) + v), onlyNow = [...now].filter(([i, v]) => led.get(i) !== v).map(([i, v]) => nameOf(i) + v);
                    bad.push({ stn, at: r.tmFc.slice(0, 16), ho: r.t1Title, t1: r.t1, onlyLed, onlyNow, r });
                }
            }
            led = now;
            // 발효 중 칸에 없는데 열린 구간은 닫는다(자료 첫머리·빠진 통보문 대비)
            for (const [id, o] of open) if (!now.has(id) && fc > o.s + 3600e3) { intervals.push({ id, s: o.s, e: fc, lv: o.lv, forced: true }); open.delete(id); }
        }
    }
    console.log(`\n■ 생애주기 검산  같음 ${ok} · 다름 ${ng}  (${(100 * ok / (ok + ng)).toFixed(2)}%)`);
    console.log('  관서별:', Object.entries(perStn).map(([s, v]) => `${OFFICE[s]} ${v.ok}/${v.ok + v.ng}`).join(' · '));
    for (const x of bad.filter((x) => !args.show || x.stn === String(args.show)).slice(0, args.show ? 200 : 60)) {
        console.log(`  ✗ ${OFFICE[x.stn]} ${x.at} ${x.ho} 「${x.t1}」 계산에만: ${x.onlyLed.slice(0, 8).join(',') || '-'}${x.onlyLed.length > 8 ? ' …' + x.onlyLed.length : ''} / 칸에만: ${x.onlyNow.slice(0, 8).join(',') || '-'}${x.onlyNow.length > 8 ? ' …' + x.onlyNow.length : ''}`);
        if (args.show) console.log('      t2:', x.r.t2, '\n      t3:', x.r.t3, '\n      t6:', lines(x.r.t6).filter((l) => /강풍/.test(l)).join(' / '), '\n      other:', String(x.r.other).slice(0, 200));
    }
    console.log(`\n■ 「변경」 ${changes}건 가운데 등급이 그대로인 것 ${noLevelChange}건`);
    console.log('■ 발표 시각 → 발효 시각:', top(lead.발표, 8), '\n  변경:', top(lead.변경, 6), '\n  해제 통보문 → 해제 시각:', top(lead.해제, 8));
    console.log(`■ 해제 예고  발표·변경 항목 중 있음 ${clearHas.yes} · 없음 ${clearHas.no}\n  꼴: ${top(clearForm, 14)}`);

    // ④ 예비특보
    const ybLines = [], ybWhen = {}, ybUnknown = {};
    for (const b of yb) for (const y of parseYebi(b.result.t4)) { ybLines.push(y); count(ybWhen, y.when.replace(/\d+/g, 'N')); for (const t of y.toks) { const u = []; resolve(t, u); u.forEach((x) => count(ybUnknown, x)); } }
    const ybBul = yb.filter((b) => parseYebi(b.result.t4).length).length, rawYb = yb.filter((b) => /강풍\s*예비특보/.test(b.result.t4 || '')).length;
    console.log(`\n■ 예비특보 통보문  강풍 예비가 든 것 ${rawYb}편(읽은 것 ${ybBul}편) · 강풍 줄 ${ybLines.length}개 · 못 푼 구역 말: ${Object.keys(ybUnknown).length ? top(ybUnknown, 20) : '없음'}\n  시간대 꼴: ${top(ybWhen, 14)}`);
    const t7 = sp.filter((b) => /강풍\s*예비특보/.test(b.result.t7 || '')), t7read = t7.filter((b) => parseYebi(b.result.t7).length);
    console.log(`  특보 통보문의 예비특보 현황 칸(t7)에 강풍 예비가 든 것 ${t7.length}편(읽은 것 ${t7read.length}편)`);

    // ⑤ 참고사항
    const oth = {}, othN = sp.filter((b) => /강풍/.test(b.result.other || '')).length;
    for (const b of sp) for (const s of String(b.result.other || '').split(/<br\s*\/?>|\n|(?<=다\.)\s+/)) if (/강풍/.test(s)) {
        const k = /예비특보/.test(s) && /(해제|취소|낮아져)/.test(s) ? '예비특보 취소' : /예비특보/.test(s) && /연장|변경|연기|늦/.test(s) ? '예비특보 시간 바꿈' : /해제\s*예고/.test(s) && /연장/.test(s) ? '해제 예고 연장' : /해제\s*예고/.test(s) ? '해제 예고 변경·그 밖' : /경보로|변경/.test(s) ? '등급 변경 설명' : /해제/.test(s) ? '해제 설명' : /가능성|확대|발표될|발효될/.test(s) ? '앞으로 발표 가능성 안내' : '그 밖';
        count(oth, k);
    }
    console.log(`\n■ 참고사항에 강풍이 적힌 특보 통보문 ${othN}편 — 문장 갈래: ${top(oth, 10)}`);

    // ⑥ 고른 구역
    const selFile = path.join(__dirname, 'gale_zones_selected.json');
    if (fs.existsSync(selFile)) {
        const sel = JSON.parse(fs.readFileSync(selFile, 'utf8')).zones, stat = new Map(sel.map((z) => [z.id, { n: z.name, r: z.region, ep: 0, h주의보: 0, h경보: 0 }]));
        const eps = new Map();
        for (const iv of intervals.sort((a, b) => a.s - b.s)) { const s = stat.get(iv.id); if (!s) continue; s['h' + iv.lv] += Math.max(0, iv.e - iv.s) / 3600e3; const last = eps.get(iv.id); if (!(last && iv.s - last <= 60e3)) s.ep++; eps.set(iv.id, iv.e); }
        const rows = [...stat.values()].sort((a, b) => (b.h주의보 + b.h경보) - (a.h주의보 + a.h경보));
        const d = (h) => (h / 24).toFixed(1);
        console.log(`\n■ 고른 구역 ${rows.length}곳 — 강풍특보가 걸린 횟수·기간(주의보 일 / 경보 일)`);
        console.log('  많은 곳:', rows.slice(0, 12).map((x) => `${x.n} ${x.ep}번 ${d(x.h주의보)}/${d(x.h경보)}`).join(' · '));
        console.log('  적은 곳:', rows.slice(-12).map((x) => `${x.n} ${x.ep}번 ${d(x.h주의보)}/${d(x.h경보)}`).join(' · '));
        console.log('  한 번도 없던 곳:', rows.filter((x) => !x.ep).map((x) => x.n).join(', ') || '없음');
        const byR = {}; for (const x of rows) { const R = byR[x.r] = byR[x.r] || { n: 0, ep: 0, h: 0 }; R.n++; R.ep += x.ep; R.h += x.h주의보 + x.h경보; }
        console.log('  지역 평균:', Object.entries(byR).map(([r, v]) => `${r} ${(v.ep / v.n).toFixed(1)}번·${(v.h / v.n / 24).toFixed(1)}일`).join(' · '));
    }
}
