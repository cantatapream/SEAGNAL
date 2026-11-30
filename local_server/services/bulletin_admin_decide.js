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
const BANDS = { 새벽: '새벽(00시~06시)', 오전: '오전(06시~12시)', 오후: '오후(12시~18시)', 밤: '밤(18시~24시)' };
const FAR_MS = 10 * 86400e3;       // 고른 일시가 이보다 멀면 거절 — 없으면: 날짜를 잘못 골라 열흘 넘게 뒤의 「해제」가 전원에게 나간다(달 없는 「D일」 글자도 가까운 앞날로만 읽힌다)
const PAST_MS = 60e3;              // 「지금」으로 고른 값이 화면에서 서버까지 오는 틈 — 이보다 더 지난 일시는 거절
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
const KST = (s) => Date.parse(String(s).slice(0, 19).replace(' ', 'T') + '+09:00');
const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const parentOf = (x) => (LC.PARENTS.has(x) ? x : [...LC.PARENTS].find((p) => LC.childrenOf(p).includes(x)));
const SECTIONS = { 6: [['t2', '해당 구역'], ['t3', '발효 시각'], ['t4', '내용'], ['t6', '특보 발효현황'], ['t7', '예비특보 발효현황'], ['other', '참고사항']], 7: [['t4', '예비특보 현황'], ['other', '참고사항']] };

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
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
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

    const keyOfEvent = (d, e) => d.code + ':' + sha([e.종류, e.해역표현, e.근거문장].join('|')).slice(0, 10);
    const bulletinOf = (d) => watch.bulletins().find((b) => b && b.code === d.code && b.result && b.result.tmIn === d.tmIn) || watch.bulletins().find((b) => b && b.code === d.code);
    /** 건과 관련된 단위 — 근거 문장·해역 표현에 이름이 나온 큰 해역과 딸린 구역. 못 찾으면 그 관서 해역 전부. */
    function relatedUnits(it) {
        const own = (officeZones()[it.office] || []).filter((p) => LC.PARENTS.has(p));
        let ps = [];
        try { ps = trial.namedParents(String(it.근거문장 || '') + '\n' + String(it.해역표현 || ''), it.office).filter((p) => own.includes(p)); } catch (e) { console.warn('[관리자 결정] 관련 해역 풀이 실패 — 그 관서 해역 전부로:', e && e.message); }
        const guess = ps.length > 0;
        return { guess, units: (guess ? ps : own).flatMap((p) => [p, ...LC.childrenOf(p)]) };
    }
    /** 단위의 지금 상태를 한 줄로. 예: '풍랑주의보 발효 중 · 해제 예정 30일 밤(21시~24시)' */
    function describe(z, ms) {
        if (!z) return '특보 없음';
        if (z.kind === 'yebi') return `${z.type} 예비특보 · ${z.tmEf || ''}`.trim();
        const head = `${z.type}${z.level} ` + (z.efMs > ms ? `발표(발효 예정 ${z.tmEf})` : '발효 중');
        return head + (z.clr ? ` · 해제 예정 ${z.clr}` : '') + (z.next ? ` · 다음 ${z.next.type}${z.next.level}(발효 예정 ${z.next.tmEf})` : '') + (z.upYebi ? ` · 다가오는 예비 ${z.upYebi.tmEf || ''}` : '') + (z.derived ? ' · 일부 해역만' : '');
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
            (d.events || []).forEach((e) => {
                if (e.판정 !== '확인필요') return;
                const it = { key: keyOfEvent(d, e), code: d.code, office: d.office, rpt: d.rpt, ho: d.ho, tmIn: d.tmIn, inMs: d.inMs, 종류: e.종류, 해역표현: e.해역표현, 시간_전: e.시간_전 || null, 시간_후: e.시간_후 || null, 근거문장: e.근거문장, 까닭: e.까닭, auto: AUTO.includes(e.종류) };
                const rel = relatedUnits(it); it.units = rel.units; it.guess = rel.guess;
                //   suggest = 화면이 처음에 체크해 둘 구역 — AI 구역 판독이 고른 구역, 없으면 규칙이 풀어 본 구역(큰 해역이면 딸린 구역까지). 관련 구역 밖의 것은 뺀다. 없으면 빈 것(관리자가 직접 고른다).
                { const zp = e.구역판독 || {}; const raw = (Array.isArray(zp.units) && zp.units.length ? zp.units : (e.zones || []).flatMap((p) => (LC.PARENTS.has(p) ? [p, ...LC.childrenOf(p)] : [p]))).map(norm);
                  it.suggest = [...new Set(raw)].filter((u) => it.units.includes(u)); it.zoneAi = zp.결과 || null; }
                const mine = recs.filter((r) => r.key === it.key);
                const dec = mine.filter((r) => r.type === 'decide' && !undone.has(r.id)).pop();
                if (dec) { it.state = '결정함'; it.decision = { id: dec.id, at: dec.at, action: dec.action, units: dec.units, timeMs: dec.timeMs || null, timeText: dec.timeText || null, applied: (st.adminApplied || []).filter((x) => x.id === dec.id) }; }
                else if (mine.some((r) => r.type === 'dismiss')) it.state = '반영 안 함';
                else if (!it.auto) it.state = '참고';
                else {
                    // 이 건이 아직 손댈 수 있는 상태가 남아 있나 — 예비취소는 예비(다가오는 예비 포함), 그 밖은 정식 특보. 그 상태의 근거가 이 통보문보다 새것이면 새 통보문이 정리한 것이다.
                    const live = it.units.map((u) => st.zones[u]).filter(Boolean).filter((z) => (it.종류 === '예비취소' ? (z.kind === 'yebi' ? (z.inMs || 0) <= it.inMs : !!z.upYebi && (z.upYebi.inMs || 0) <= it.inMs) : (z.kind === 'formal' && (z.inMs || 0) <= it.inMs)));
                    if (!live.length) it.state = '지나감';
                    else if (it.종류 !== '예비취소' && it.시간_후 && live.every((z) => push.timeKey(z.clr) === push.timeKey(it.시간_후))) it.state = '이미 반영됨';
                    else it.state = '결정 대기';
                }
                it.notified = mine.filter((r) => r.type === 'notified').pop() || null;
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
        return { now: now(), aiLastAt: lastAt, aiRead: ents.filter((d) => d.ok).length, aiFailed: failed, aiOff: ai.enabled === false, statusAt: st ? st.updatedAt : null, listsOkMs: st ? st.listsOkMs || 0 : 0, stale: !st || !(now() - (st.listsOkMs || 0) < status.STALE_MS) };
    }

    /** 통보문 글에서 그 단위를 말하는 줄. [연계] ← detail */
    function linesFor(b, u) {
        const p = parentOf(u), short = u === p ? null : norm(u).replace(norm(p) + '중', ''), out = [];
        for (const [k, label] of SECTIONS[b.rpt] || []) for (const l of LC.lines(b.result[k])) { const n = norm(require('../config/zone_split').innerText(l)); if (n.includes(norm(p)) || (short && n.includes(short))) out.push(`[${label}] ${l.trim()}`); }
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
        return { item: it, sections: b ? (SECTIONS[b.rpt] || []).map(([k, label]) => ({ label, text: LC.lines(b.result[k]).join('\n') })).filter((x) => x.text) : [], units, times: b ? timesOf(b, it) : [], bands: Object.keys(BANDS), nowMs: ms };
    }

    /** 고른 내용 검사 → 결정 꼴. 틀리면 { error }. */
    function build(p, ms) {
        const it = items().find((x) => x.key === (p && p.key)); if (!it) return { error: '그 건을 찾을 수 없습니다(통보문이 바뀌었을 수 있습니다). 목록을 다시 불러오세요.' };
        if (!ACTIONS.includes(p.action)) return { error: '조치를 고르세요.' };
        const units = [...new Set((Array.isArray(p.units) ? p.units : []).map(String))];
        if (!units.length) return { error: '해역을 하나 이상 고르세요.' };
        const own = (officeZones()[it.office] || []).flatMap((x) => [x, ...LC.childrenOf(x)]);
        if (!units.every((u) => own.includes(u))) return { error: '그 관서의 해역이 아닌 것이 들어 있습니다.' };
        const d = { type: 'decide', key: it.key, office: it.office, units, action: p.action, basis: { code: it.code, ho: it.ho, inMs: it.inMs } };
        const tm = p.timeMs == null || p.timeMs === '' ? null : Number(p.timeMs);
        if (tm != null && (!Number.isFinite(tm) || tm < ms - PAST_MS || tm > ms + FAR_MS)) return { error: '일시가 이미 지났거나 열흘보다 멉니다. 다시 고르세요.' };
        if (p.action === '해제') { if (tm != null) d.timeMs = tm; }
        else if (p.action === '발효시각') { if (tm == null) return { error: '발효 시각을 고르세요.' }; d.timeMs = tm; }
        else if (p.action === '해제예고') {
            if (tm != null) d.timeText = status.msKor(tm);
            else if (p.band) {   // 시간대로 고름 — 날짜(YYYY-MM-DD) + 새벽·오전·오후·밤
                const m = String(p.band.date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), band = BANDS[p.band.name];
                if (!m || !band) return { error: '날짜와 시간대를 고르세요.' };
                const end = Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00+09:00`) + 86400e3;
                if (end < ms || end > ms + FAR_MS + 86400e3) return { error: '날짜가 이미 지났거나 열흘보다 멉니다.' };
                d.timeText = `${+m[3]}일 ${band}`;
            } else if (p.timeText && String(p.timeText).trim()) d.timeText = String(p.timeText).trim().slice(0, 60);
            else return { error: '바꿀 해제 예정 시각을 고르세요.' };
        }
        return { it, d };
    }
    const sigOf = (zones, units) => sha(JSON.stringify(units.map((u) => [u, zones[u] || null])));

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
        const before = status.compute(list, ms, cands, cur), after = status.compute(list, ms, cands, cur.concat(d));
        const applied = after.adminApplied.filter((x) => x.id === 'preview');
        const units = d.units.map((u) => { const a = applied.find((x) => x.unit === u) || { ok: false, what: '걸리지 않는다' }; return { unit: u, before: describe(before.zones[u], ms), after: describe(after.zones[u], ms), applied: !!a.ok, what: a.what }; });
        let groups = []; try { groups = push.diffToGroups(before.zones, ms, after.zones, ms).groups; } catch (e) { return { ok: false, error: '바뀜을 계산하지 못했습니다: ' + (e && e.message) }; }
        //   딸린 구역만 바뀌는 묶음(child_*)은 「딸린 구역 알림」을 켠 사용자에게만 나간다 — 그 문구로 보인다(showChildZones)
        const pushes = groups.map((g) => { try { const m = helpers.generateMessage(Object.assign({}, g, { showChildZones: true })); return { title: m.title, body: m.body, childOnly: /^child_/.test(g.templateId) }; } catch (e) { return { title: `${g.templateId} ${g.typeName || ''}${g.level || ''}`, body: g.items.map((i) => i.zones[0]).join(', ') }; } });
        const notes = [], st = status.read();
        if (!applied.some((x) => x.ok)) notes.push('고른 해역 어디에도 걸리지 않습니다 — 반영할 수 없습니다.');
        if (d.action === '해제' && d.timeMs && d.timeMs > ms) notes.push(`${status.msKor(d.timeMs)} 에 「해제」 푸시가 한 번 더 나갑니다(지금은 해제 예정 시각이 바뀝니다).`);
        if (d.action === '예비취소') notes.push('예비특보 취소는 그 관서의 다음 예비특보 목록이 올 때까지의 조치입니다. 다음 목록이 그 구역을 다시 적으면 예비특보가 되살아납니다.');
        if (d.action === '발표취소' || (d.action === '해제' && applied.some((x) => /발효 전/.test(x.what)))) notes.push('발효 전 특보의 취소는 푸시 문구가 「해제」로 나갑니다.');
        const left = d.units.filter((u) => LC.PARENTS.has(u)).flatMap((u) => LC.childrenOf(u).filter((k) => !d.units.includes(k) && after.zones[k]));
        if (left.length && ['해제', '발표취소'].includes(d.action)) notes.push(`딸린 구역이 남습니다(${left.join(', ')}) — 큰 해역 카드가 「일부 해역만」으로 남습니다.`);
        if (!st || !(ms - (st.listsOkMs || 0) < status.STALE_MS)) notes.push('지금은 통보문 목록을 못 받아 화면이 잠긴 상태입니다 — 잠금이 풀린 뒤 반영됩니다.');
        try { if (!require('./warning_source').isBulletin()) notes.push('지금은 MMIS 기준이라 이 결정은 사용자 화면·푸시에 나가지 않습니다.'); } catch (e) { console.warn('[관리자 결정] 특보 기준을 못 읽음:', e && e.message); }
        if (pushes.some((x) => x.childOnly)) notes.push('딸린 구역만 바뀌는 알림은 「딸린 구역(특정관리해역) 알림」을 켠 사용자에게만 나갑니다.');
        if (!pushes.length && applied.some((x) => x.ok)) notes.push('이 결정으로 나가는 푸시는 없습니다(화면만 바뀝니다).');
        return { ok: true, units, pushes, notes, sig: sigOf(before.zones, d.units), canApply: applied.some((x) => x.ok), decision: { action: d.action, timeMs: d.timeMs || null, timeText: d.timeText || null } };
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
        const ms = now(), built = build(p, ms);
        const rec = append(Object.assign({ id: 'd' + ms.toString(36) + sha(JSON.stringify(p)).slice(0, 4), at: ms }, built.d));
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
    async function notifyNew() {
        const first = !fs.existsSync(file), todo = items().filter((x) => x.state === '결정 대기' && !x.notified);
        let sent = 0;
        for (const it of todo) {
            if (first) { append({ type: 'notified', key: it.key, at: now(), result: '기준선(알리지 않음)' }); continue; }
            let result = '';
            try { const r = await adminPush('⚠ 통보문 확인 필요', `${it.office} ${it.ho} · ${it.종류} — ${String(it.근거문장 || '').replace(/\s+/g, ' ').slice(0, 80)}`, { url: '/', kind: 'bulletin-decide', key: it.key }); result = r && r.sent ? `보냄 ${r.sent}대` + (r.failed ? ` · 실패 ${r.failed}대` : '') : '못 보냄(등록된 관리자 기기가 없거나 전송 실패)'; if (r && r.sent) sent++; }
            catch (e) { result = '전송 실패: ' + String((e && e.message) || e).slice(0, 80); console.warn('[관리자 결정] 관리자 푸시 실패:', e && e.message); }
            append({ type: 'notified', key: it.key, at: now(), result });
        }
        if (first && !todo.length) append({ type: 'notified', key: '', at: now(), result: '기준선(건 없음)' });
        return { sent, baseline: first };
    }

    return { active, items, head, detail, preview, apply, dismiss, undo, notifyNew };
}

let real = null;
const get = () => (real = real || createDecide());
module.exports = {
    FILE, AUTO, ACTIONS, BANDS, createDecide,
    active: (ms) => get().active(ms), items: () => get().items(), head: () => get().head(), detail: (k) => get().detail(k), preview: (p) => get().preview(p), apply: (p) => get().apply(p),
    dismiss: (k) => get().dismiss(k), undo: (id) => get().undo(id), notifyNew: () => get().notifyNew(),
};
