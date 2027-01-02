'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/bulletin_journal.js
 * 역할  : 통보문 기준 특보의 「무엇이 언제 바뀌었고, 어떤 푸시가 실제로 나갔나」를 매분 하루치 파일에 적어 둔다(기록만 — 화면·푸시를 바꾸지 않는다).
 *         6시간 정기 점검과 관리자가 「통보문 원문대로 나갔는가」를 나중에 맞대 볼 때 읽는 자료다.
 * 왜 따로 있나(2027-01-02):
 *   종전에는 이 두 가지를 「MMIS ↔ 통보문 비교 기록」(bulletin_compare)이 MMIS 비교와 함께 적었다. 사용자 「더이상 mmis 수집은 하지않을거야」로
 *   MMIS 비교를 없애면서 통보문 쪽 기록만 이 파일로 옮겼다. 없으면: 비교와 함께 「통보문 기준 실제 푸시」 줄이 사라져 정기 점검이 볼 자료가 없어진다.
 *   (비교를 그대로 두는 것도 안 된다 — 멈춘 MMIS 파일과 매분 견줘 「두 쪽이 다름」이 끝없이 쌓인다.)
 * 이어 적기: 폴더·상태 파일·줄의 꼴을 종전 그대로 쓴다(data/bulletin_compare/) — 배포 순간 기준선을 다시 잡지 않고, 이미 적은 푸시를 또 적지 않는다.
 *   종전 상태 파일에 MMIS 칸이 남아 있으면 「MMIS 비교를 멈춤」 줄을 한 번 적는다. 그 칸은 지우지 않고 그대로 둔다(읽지도 고치지도 않는다) —
 *   없으면: 이 배포를 되돌렸을 때 옛 비교 기록기가 없는 칸을 읽다 매분 던지고, 그 뒤의 관리자 확인 알림까지 끊긴다.
 * 조용한 실패 막이: 발송 이력을 못 읽는 동안(pushErrMs) · 오류로 끝난 회차(lastErr) · 마지막으로 끝까지 돈 때(lastRunMs)를 보고서 머리에 보인다 —
 *   「푸시 0건」과 「못 읽음」, 「바뀐 것 없음」과 「기록기가 멈춤」이 같은 모양으로 보이지 않게.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/bulletin_status(read — 통보문 기준 계산 결과) · data/custom_push_history.json(실제 보낸 푸시 — routes/push.js 가 씀) ·
 *                   services/bulletin_push(sig1 — 상태 서명)
 *  - 저장          : data/bulletin_compare/<KST 날짜>.jsonl(기록, 60일) · data/bulletin_compare/state.json(앞 상태 · 이미 적은 푸시)
 *  - 나를 쓰는 곳  : scheduler.js runWarningCycle(특보 계산·푸시 다음 매분) · routes/bulletin_watch.js(GET /api/admin/bulletin-compare/report.md) · 검사 test_bulletin_journal
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const { sig1 } = require('./bulletin_push');

const DIR = path.join(__dirname, '..', 'data', 'bulletin_compare');   // 폴더 이름은 종전 그대로(이어 적기 — 위 머리말)
const PUSH_FILE = path.join(__dirname, '..', 'data', 'custom_push_history.json');
const KEEP_DAYS = 60;
const KST = (ms) => new Date(ms + 9 * 3600e3).toISOString().replace('Z', '+09:00');
const dayOf = (ms) => KST(ms).slice(0, 10);

/**
 * 정식 특보인데 발효 시각이 아직 안 됐으면 「발표(발효 전)」으로, 다가오는 특보(다음 정식·예비)는 부모 해역의 up 칸으로 — 종전 기록과 같은 꼴.
 * 예: { 강원북부앞바다: {kind:'formal', level:'주의보', efMs: 04:30} } (지금 01:40) → kind 'pending'
 * @param {object} zones bulletin_status 의 zones @param {number} nowMs @returns {object} 단위(부모·자식)별 상태
 * [연계] ← run(이 파일)
 */
function pendingOf(zones, nowMs) {
    const out = {};
    for (const [u, z] of Object.entries(zones || {})) {
        const o = (z.kind === 'formal' && z.efMs && z.efMs > nowMs) ? Object.assign({}, z, { kind: 'pending' }) : Object.assign({}, z);
        const up = z.next ? Object.assign({ parent: z.parent, kind: 'pending' }, z.next) : z.upYebi ? Object.assign({ parent: z.parent, kind: 'yebi' }, z.upYebi) : null;
        if (up && u === z.parent) o.up = up; else delete o.up;
        out[u] = o;
    }
    return out;
}

/** 상태 서명 = 지금 특보 + 다가오는 특보(up). 예: sig(없음) → '' */
const sig = (z) => (z ? sig1(z) + (z.up ? ' ^ ' + sig1(z.up) : '') : '');
/** 상태 하나를 사람 말로. 예: '풍랑주의보(해제 예고 17일 오전)' · '풍랑 예비(…)' · '없음' */
const word1 = (z) => (z ? (z.kind === 'yebi' ? `${z.type} 예비(${z.tmEf})` : z.kind === 'pending' ? `${z.type}${z.level === '발표' ? '' : z.level} 발표(${z.tmEf} 발효 예정)` : `${z.type}${z.level}${z.clr ? `(해제 예고 ${z.clr})` : ''}`) : '없음');
const word = (z) => (z ? word1(z) + (z.up ? ` · 다가오는 특보 ${word1(z.up)}` : '') : '없음');

/**
 * 기록기를 만든다. 검사에서는 읽는 곳(통보문 기준·푸시 기록)·시계·저장 위치를 바꿔 끼운다.
 * 예: createJournal({ getBulletin: () => ({ zones }), getPushes: () => [], now: () => T, dir }).run() → { events: 1 }
 * @param {{getBulletin?: function(): object|null, getPushes?: function(): (Array|null), pushFile?: string, now?: function(): number, dir?: string}} o
 * @returns {{run: function(): object, readDay: function(string): Array, days: function(): string[], lastRunMs: function(): (number|null), pushErrMs: function(): (number|null)}}
 * [연계] ← module.exports · test_bulletin_journal
 */
function createJournal({
    getBulletin = () => require('./bulletin_status').read(),
    pushFile = PUSH_FILE,
    //   발송 이력: 파일이 아직 없으면 빈 목록(보낸 적 없음), **못 읽으면 null**(깨진 파일 등 — 「푸시 0건」과 갈라 보고서 머리에 ⚠로 보인다)
    getPushes = () => { try { const h = JSON.parse(fs.readFileSync(pushFile, 'utf8')); return Array.isArray(h) ? h : (h.history || []); } catch (e) { if (e && e.code === 'ENOENT') return []; console.warn('[bulletin_journal] 발송 이력을 못 읽음 — 이번 회차는 푸시 줄 없이:', e && e.message); return null; } },
    now = () => Date.now(), dir = DIR,
} = {}) {
    const stateFile = path.join(dir, 'state.json');
    let st = null;
    const load = () => {
        if (st) return;
        try { st = JSON.parse(fs.readFileSync(stateFile, 'utf8')); }
        catch (e) { st = null; if (e && e.code !== 'ENOENT') console.warn('[bulletin_journal] 상태 파일을 못 읽음 — 지금 상태를 기준선으로 새로 시작:', e.message); }
    };
    const save = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(stateFile + '.tmp', JSON.stringify(st)); fs.renameSync(stateFile + '.tmp', stateFile); };
    const log = (ev) => { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(dir, dayOf(ev.atMs) + '.jsonl'), JSON.stringify(Object.assign({ at: KST(ev.atMs) }, ev)) + '\n'); };

    /**
     * 한 회차 — 통보문 상태 바뀜과 새로 나간 푸시를 적는다.
     * @returns {{events:number}|{skipped:true, why:string}}
     * [연계] ← scheduler.runWarningCycle / → data/bulletin_compare/
     */
    function run() {
        load();
        const t = now();
        const b = getBulletin();
        if (!b || !b.zones) return { skipped: true, why: '통보문 기준 없음' };
        const B = pendingOf(b.zones, t);
        const rawPushes = getPushes();   // null = 발송 이력을 못 읽음
        const pushes = (rawPushes || []).filter((p) => p && p.type === 'auto');
        const stat = { events: 0 };
        const emit = (ev) => { log(Object.assign({ atMs: t }, ev)); stat.events++; };
        if (!st) {   // 처음: 지금 상태를 기준으로만 남기고 바뀜·푸시는 세지 않는다
            //   발송 이력을 못 읽은 채 시작하면 「지금」을 바닥으로 — 번호가 보낸 시각(ms)이라, 0 으로 두면 이력이 다시 읽힐 때 지난 푸시 수백 건이 새것처럼 적힌다
            const last = rawPushes ? Math.max(0, ...pushes.map((p) => +p.id || 0)) : t;
            //   mmis·mismatch 빈 칸 = 옛 비교 기록기가 읽는 칸(아래 「되돌렸을 때」 주석 — 없으면 옛 코드가 던진다). 이 파일은 읽지 않는다.
            st = { ver: 2, mmis: {}, mismatch: {}, mmisEnd: t, bulletin: B, lastPushId: last, pushFloor: last, seenPush: [], at: t };
            if (!rawPushes) st.pushErrAt = t;
            emit({ kind: 'baseline', bulletin: Object.keys(B).length, 설명: `기록 시작 — 통보문 ${Object.keys(B).length}곳에 특보·예비` });
            save(); return stat;
        }
        // 종전 비교 기록에서 넘어온 상태 파일 — 그 사실을 한 번 적는다(mmisEnd 표시 뒤로는 이 분기를 타지 않는다).
        //   MMIS 칸(mmis·mismatch·diff)은 **지우지 않고 그대로 둔다**(읽지도 고치지도 않는다) — 지우면 이 배포를 되돌렸을 때 옛 비교 기록기가
        //   없는 칸을 읽다 매분 던지고, 그 뒤에 이어지던 관리자 확인 알림까지 조용히 끊긴다(독립 검토 2027-01-02 재현).
        if (!st.mmisEnd && (st.mmis || st.mismatch || st.diff)) {
            const open = Object.keys(st.mismatch || {});
            emit({ kind: 'mmis_end', open, 설명: `MMIS 수집·비교를 멈춤 — 이 뒤로는 통보문 상태 바뀜과 실제 푸시만 적는다${open.length ? `(그때 두 쪽이 달랐던 곳 ${open.length}곳: ${open.join(', ')} — 더 견주지 않는다)` : ''}` });
            st.mmisEnd = t;
        }
        if (st.ver !== 2 || !st.bulletin) { st.bulletin = B; st.ver = 2; }   // 아주 옛 꼴의 상태 파일 — 지금 상태에 조용히 맞춘다(가짜 바뀜이 쏟아지지 않게)
        // ① 통보문 상태 바뀜
        //   「다가오는 특보」 줄은 부모 자신의 상태로 본다 — 화면용으로 채운 「자식만 특보」 부모(bulletin_status.fillParents, derived)의 다가오는 칸은 부모가 갖고 있던 예비 그대로라 새로 생긴 것이 아니다.
        const own = (z) => (!z || !z.derived ? z : z.up ? Object.assign({}, z.up) : undefined);
        const ownView = (o) => { const r = {}; for (const [k, z] of Object.entries(o || {})) { const v = own(z); if (v) r[k] = v; } return r; };
        const So = ownView(st.bulletin), Bo = ownView(B);
        for (const u of new Set([...Object.keys(st.bulletin), ...Object.keys(B)])) {
            const prev = st.bulletin[u], cur = B[u];
            //   지금 특보가 바뀐 것만 — 다가오는 특보만 바뀐 것은 아래 줄이 적는다(두 번 세지 않게)
            if (sig(prev) !== sig(cur) && sig1(prev) !== sig1(cur)) emit({ kind: 'change', side: 'bulletin', unit: u, before: prev || null, after: cur || null, 설명: `통보문 ${u}: ${word(prev)} → ${word(cur)}` });
            const upP = So[u] && So[u].up, upC = Bo[u] && Bo[u].up;
            if (upC && sig1(upP) !== sig1(upC)) emit({ kind: 'change', side: 'bulletin', unit: u, before: upP || null, after: upC, upcoming: true, 설명: `통보문 ${u}: ${word1(Bo[u])} 중 다가오는 특보 ${word1(upP)} → ${word1(upC)}` });
        }
        // ② 실제로 나간 푸시(발송 이력 — id 가 다 보낸 시각 ms)
        //   새 푸시 = 아직 안 적은 것. 「마지막 번호보다 큰 것」으로 가르지 않는다 — 번호는 「다 보낸 시각 + 무작위 0~1초」라, 거의 동시에 나간 두 통은 늦게 저장된 쪽의 번호가 더 작을 수 있다.
        //   없으면: 그 사이에 이 기록이 돌면 늦은 쪽이 영영 기록에서 빠진다(운영 2026-12-31 10:56 「🔺 격상 가능성」 809명 — 발송 이력에는 있고 이 기록에는 없었다).
        //   pushFloor = 이 방식으로 바뀐 때까지 이미 적은 마지막 번호(그 앞은 다시 적지 않는다) · seenPush = 그 뒤에 적은 것들(발송 이력이 500건이라 그보다 길어지지 않는다)
        if (st.pushFloor == null) { st.pushFloor = st.lastPushId || 0; st.seenPush = []; }
        const pushKey = (p) => p.id + '|' + p.title, seenPush = new Set(st.seenPush), recent = pushes.filter((p) => (+p.id || 0) > st.pushFloor);
        for (const p of recent.filter((p) => !seenPush.has(pushKey(p))).sort((a, b) => a.id - b.id)) {
            log({ atMs: Math.floor(+p.id), kind: 'bulletin_push', title: p.title, content: p.content, target: p.target, count: p.count, tab: p.tab || '', 설명: `통보문 기준 실제 푸시: ${p.title} (${p.target})` });
            stat.events++;
            st.lastPushId = Math.max(st.lastPushId || 0, +p.id);
        }
        if (recent.length) st.seenPush = recent.map(pushKey);   // 이력을 잠깐 못 읽어 빈 목록이 온 회차에는 지우지 않는다(지우면 다음 회차에 모두 다시 적는다)
        if (rawPushes) delete st.pushErrAt; else if (!st.pushErrAt) st.pushErrAt = t;   // 못 읽기 시작한 때(상태라 읽힐 때까지 남는다)
        st.bulletin = B; st.at = t;   // at = 마지막으로 끝까지 돈 때(보고서 머리에 보인다 — 기록이 멈춘 것이 「바뀐 것 없음」처럼 보이지 않게)
        save(); prune();
        return stat;
    }
    /** 60일 넘은 하루치 파일을 지운다. [연계] ← run */
    function prune() {
        const cut = dayOf(now() - KEEP_DAYS * 86400e3);
        for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < cut) fs.unlinkSync(path.join(dir, f));
    }
    const days = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map((f) => f.slice(0, 10)).sort();
    //   못 읽는 날(파일 없음 · 깨진 줄)은 빈 목록 — 보고서는 그날 줄 없이 나간다
    const readDay = (d) => { try { return fs.readFileSync(path.join(dir, d + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { if (e && e.code !== 'ENOENT') console.warn('[bulletin_journal] ' + d + ' 기록을 못 읽음:', e.message); return []; } };
    /** 기록기가 마지막으로 끝까지 돈 때(ms). 아직 없으면 null. 예: lastRunMs() → 1798858800000  [연계] ← routes/bulletin_watch(보고서 머리) */
    const lastRunMs = () => { load(); return (st && st.at) || null; };
    /** 발송 이력을 못 읽기 시작한 때(ms). 읽히고 있으면 null. 예: pushErrMs() → null  [연계] ← routes/bulletin_watch(보고서 머리) */
    const pushErrMs = () => { load(); return (st && st.pushErrAt) || null; };
    return { run, readDay, days, lastRunMs, pushErrMs };
}

/**
 * 기록 보고서(마크다운): 요약 → 실제 푸시 → 시간순 기록 → 부록(원본).
 *   2027-01-02 앞 날짜의 파일에는 MMIS 와 견주던 때의 줄(MMIS 상태 바뀜 · MMIS 실제 푸시 · 가상 푸시 · 두 쪽이 달랐던 동안)이 섞여 있다 — 지우지 않고 시간순 기록에 그대로 보인다.
 * 예: reportMarkdown([{ at:'2027-01-02T13:00:05+09:00', kind:'bulletin_push', title:'🚨 풍랑 주의보 발효', target:'울산앞바다', 설명:'통보문 기준 실제 푸시: …' }], '2027-01-02')
 * @param {Array<object>} events @param {string} day 'YYYY-MM-DD' 또는 'all'
 * @param {{lastMs?: number|null, nowMs?: number, pushErrMs?: number|null, lastErr?: {ms:number, msg:string}|null}} [info] 기록기가 마지막으로 돈 때 · 지금(주면 요약에 한 줄 — 10분 넘게 멈췄으면 ⚠) ·
 *        발송 이력을 못 읽기 시작한 때 · 기록기가 마지막으로 오류로 끝난 때(있으면 ⚠ 한 줄씩)
 * @returns {string}
 * [연계] ← routes/bulletin_watch GET /api/admin/bulletin-compare/report.md
 */
function reportMarkdown(events, day, info) {
    const hm = (s) => String(s).slice(5, 16).replace('T', ' ');
    //   기록이 멈춘 것과 「바뀐 것이 없던 것」은 줄만 봐서는 똑같이 조용하다 — 마지막으로 돈 때를 머리에 적어 가른다
    const late = info && info.lastMs ? Math.floor((info.nowMs - info.lastMs) / 60e3) : null;
    const alive = !info ? [] : [info.lastMs ? `- 기록기가 마지막으로 돈 때: ${hm(KST(info.lastMs))}${late >= 10 ? ` — ⚠ ${late}분째 멈춰 있습니다. 그 뒤의 상태 바뀜·푸시는 여기에 적히지 않았습니다(서버 로그의 [bulletin_journal] · 통보문 수신 상태를 보세요)` : ''}` : '- 기록기가 마지막으로 돈 때: 아직 없음(서버를 켠 뒤 통보문 계산이 한 번 끝나면 적힙니다)'];
    //   「푸시 0건」과 「발송 이력을 못 읽음」, 「아직 한 번도 못 돎」과 「돌 때마다 오류」도 줄만 봐서는 똑같다 — 머리에 적어 가른다
    if (info && info.pushErrMs) alive.push(`- ⚠ 발송 이력 파일을 ${hm(KST(info.pushErrMs))}부터 읽지 못하고 있습니다 — 그 뒤의 「실제 푸시」는 여기에 적히지 않았습니다(0건이 「안 나갔다」는 뜻이 아닙니다. 서버 로그의 [bulletin_journal] 을 보세요)`);
    if (info && info.lastErr && info.lastErr.ms > (info.lastMs || 0)) alive.push(`- ⚠ 기록기가 ${hm(KST(info.lastErr.ms))}에 오류로 끝났습니다(그 뒤로 끝까지 돈 적 없음): ${info.lastErr.msg}`);
    const bp = events.filter((e) => e.kind === 'bulletin_push');
    const ch = events.filter((e) => e.kind === 'change' && e.side === 'bulletin');
    const old = events.filter((e) => (e.kind === 'change' && e.side === 'mmis') || ['mmis_push', 'virtual_push', 'mismatch_start', 'mismatch_end'].includes(e.kind));
    const PUSHY = ['mmis_push', 'virtual_push', 'bulletin_push'];
    return [
        `# 통보문 특보 기록 (${day === 'all' ? '전체' : day})`, '',
        '방재기상플랫폼 통보문으로 계산한 해역별 특보 상태가 바뀐 때와, 그때 실제로 나간 푸시를 매분 적은 기록입니다. 시각은 KST.', '',
        '## 요약', '',
        `- 통보문 상태 바뀜: ${ch.length}번`,
        `- 통보문 기준 실제 푸시: ${bp.length}건(위치기반·태풍 포함)`,
        ...alive,
        ...(old.length ? [`- MMIS 와 견주던 때의 줄: ${old.length}줄(2027-01-02 MMIS 수집을 멈추기 전 — MMIS 상태 바뀜 · MMIS 기준 실제 푸시 · 보내지 않은 가상 푸시 · 두 쪽이 달랐던 동안). 아래 「시간순 기록」에 그대로 있습니다`] : []), '',
        '## 통보문 기준 실제 푸시', '',
        ...(bp.length ? bp.map((e) => `- ${hm(e.at)} ${e.title} — ${e.target}${e.count != null ? ` (받은 수 ${e.count})` : ''}`) : ['- 없음']), '',
        '## 시간순 기록 (쉬운 설명)', '',
        ...events.map((e) => `- ${hm(e.at)} ${e.설명 || e.kind}${PUSHY.includes(e.kind) ? `\n  > ${String(e.content || '').replace(/\n/g, ' / ')}` : ''}`), '',
        '## 부록: 원본 기록(한 줄 = 한 사건, JSON)', '', '```jsonl', ...events.map((e) => JSON.stringify(e)), '```', '',
    ].join('\n');
}

let real = null, lastErr = null;
const getReal = () => (real = real || createJournal());
/** 운영용 한 회차. 던지면 그때와 까닭을 적어 두고 다시 던진다(보고서 머리에 보인다 — 한 번도 끝까지 못 돈 것이 「아직 없음」처럼 보이지 않게). [연계] ← scheduler.runWarningCycle */
const run = () => { try { return getReal().run(); } catch (e) { lastErr = { ms: Date.now(), msg: String((e && e.message) || e) }; throw e; } };
module.exports = { run, days: () => getReal().days(), readDay: (d) => getReal().readDay(d), lastRunMs: () => getReal().lastRunMs(), pushErrMs: () => getReal().pushErrMs(), lastErr: () => lastErr, createJournal, reportMarkdown, pendingOf, sig };
