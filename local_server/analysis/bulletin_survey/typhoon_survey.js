'use strict';
/**
 * typhoon_survey.js — 태풍 내습 때(2022~2024) 통보문이 육상 태풍특보를 어떻게 적었고, 강풍특보와 어떻게 바뀌었는지 센다.
 *
 * 무엇을 보나
 *   ① 육상 태풍특보 항목의 종류(발표·변경·해제)와 해제 예고가 있는지
 *   ② 구역 하나하나가 태풍특보로 들어갈 때·나올 때 앞뒤가 무엇이었나(강풍 → 태풍, 태풍 → 강풍 …)
 *   ③ 한 구역에 태풍특보와 다른 특보가 함께 걸린 적이 있나
 *   ④ 검산: 앞 통보문의 발효 중 칸(t6) + 이번 변경 칸(t2) = 이번 발효 중 칸 — 태풍·강풍 각각
 *   ⑤ 사용자가 고른 82곳(gale_zones_selected.json)이 태풍마다 얼마나 걸렸나
 * ⚠제목에 태풍·강풍·풍랑이 없는 통보문(호우·폭염만)은 받지 않았다. 그래서 「앞이 호우였나」는 정확하지 않을 수 있다.
 *
 * 실행: node typhoon_survey.js
 * [연계] ← 사람이 실행(분석용) · raw_typhoon/<태풍>/<관서>.json(방재기상플랫폼 원문) · gale_survey.js(구역 말 읽기) · gale_zone_table.json · gale_zones_selected.json
 */
const fs = require('fs'), path = require('path');
const { lines, splitTop, parseToken, resolve, TABLE, BY_ID } = require('./gale_survey.js');
const RAW = path.join(__dirname, 'raw_typhoon');
const SELECTED = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'gale_zones_selected.json'), 'utf8')).zones.map((z) => z.id));
const GUNWI = TABLE.find((z) => z.n === '군위').id;
const LAND_KINDS = ['태풍', '강풍', '호우', '폭풍해일'];
const count = (o, k) => { o[k] = (o[k] || 0) + 1; };

/** 바다 이름인가. 예: '남해동부앞바다' → true */
const isSea = (head) => /바다|해상|평수/.test(head);

/**
 * 구역 말 → 육상 구역 번호들(바다는 뺀다).
 * 군위는 지금 지도에서 대구에 들지만 2023-08 카눈 통보문까지는 「경상북도(군위)」로 적혀 있어 그해까지는 경북으로 읽는다.
 * 예: landIds('경상북도(경주), 동해남부앞바다', '2023', []) → Set{경주의 번호들}
 */
function landIds(text, year, unknown) {
    const out = new Set(), old = year < '2024';
    for (const t of splitTop(text).map(parseToken)) {
        if (isSea(t.head)) continue;
        if (old && t.head === '경상북도') {
            const named = t.kids.includes('군위'), kids = t.kids.filter((k) => k !== '군위');
            if (t.mode === 'all' || (t.mode === 'inc' && named) || (t.mode === 'exc' && !named)) out.add(GUNWI);
            if (t.mode !== 'inc' || kids.length) for (const i of resolve({ ...t, kids }, unknown)) out.add(i);
        } else for (const i of resolve(t, unknown)) if (!(old && t.head === '대구' && i === GUNWI)) out.add(i);
    }
    return out;
}

/** 변경 칸·발효 중 칸 → [{n, kind, level, act, raw}]. 예: '(3) 강풍주의보 변경 : 부산' → {n:'3', kind:'강풍', level:'주의보', act:'변경', raw:'부산'} */
function parseLines(t) {
    return lines(t).map((l) => l.match(/^(?:\((\d+)\)\s*)?[oOㅇ○]?\s*(태풍|강풍|호우|폭풍해일)(주의보|경보)\s*([^:]*?)\s*:\s*(.+)$/)).filter(Boolean)
        .map((m) => ({ n: m[1], kind: m[2], level: m[3], act: m[4].replace(/\s/g, ''), raw: m[5] }));
}

const items = {}, clearNotice = { 있음: 0, 없음: 0 }, flow = {}, flowSel = {}, together = {}, unknown = {}, bad = [], per = {};
let same = 0, sameTouched = 0, bulletins = 0;
for (const ty of fs.readdirSync(RAW).sort()) {
    const P = per[ty] = { 통보문: 0, 주의보: new Set(), 경보: new Set() };
    for (const f of fs.readdirSync(path.join(RAW, ty))) {
        const doc = JSON.parse(fs.readFileSync(path.join(RAW, ty, f), 'utf8'));
        bulletins += Object.keys(doc.items).length; P.통보문 += Object.keys(doc.items).length;
        const list = Object.values(doc.items).filter((i) => i.result && i.query[0] === '6').map((i) => i.result)
            .sort((a, b) => (a.tmFc + a.tmIn).localeCompare(b.tmFc + b.tmIn));
        let prev = null;
        for (const r of list) {
            const year = r.tmFc.slice(0, 4), u = [], now = Object.fromEntries(LAND_KINDS.map((k) => [k, new Map()]));
            for (const c of parseLines(r.t6)) for (const i of landIds(c.raw, year, u)) now[c.kind].set(i, c.level);
            for (const [i, lv] of now.태풍) { P[lv].add(i); for (const k of LAND_KINDS.slice(1)) if (now[k].has(i)) count(together, k); }
            const led = prev && { 태풍: new Map(prev.태풍), 강풍: new Map(prev.강풍) }; let touched = false;
            for (const it of parseLines(r.t2)) {
                const ids = landIds(it.raw, year, u); if (!ids.size) continue;
                if (it.kind === '태풍') {
                    count(items, it.level + ' ' + it.act);
                    if (it.act !== '해제') clearNotice[lines(r.t4).some((l) => l.includes('(' + it.n + ')')) ? '있음' : '없음']++;
                }
                if (!prev) continue;
                for (const i of ids) {
                    const was = ['태풍', '강풍', '호우'].find((k) => prev[k].has(i));
                    if (it.kind === '태풍' || was === '태풍') {
                        const k = (was ? was + prev[was].get(i) : '없음') + ' → ' + it.kind + it.level + ' ' + it.act;
                        count(flow, k); if (SELECTED.has(i)) count(flowSel, k);
                    }
                    if (it.kind === '태풍' || it.kind === '강풍') touched = true;
                    if (it.act === '해제') { if (led[it.kind]) led[it.kind].delete(i); }
                    else if (/^(발표|변경)$/.test(it.act)) { if (it.kind === '태풍' || it.kind === '강풍') led.강풍.delete(i); if (it.kind === '태풍' || it.act === '변경') led.태풍.delete(i); if (led[it.kind]) led[it.kind].set(i, it.level); }
                }
            }
            u.forEach((x) => count(unknown, x));
            if (led) for (const k of ['태풍', '강풍']) {
                const diff = (a, b) => [...a].filter(([i, v]) => b.get(i) !== v).map(([i, v]) => BY_ID.get(i).n + v);
                const a = diff(led[k], now[k]), b = diff(now[k], led[k]);
                if (!a.length && !b.length) { same++; if (touched) sameTouched++; } else bad.push(`${ty} ${doc.officeName} ${r.tmFc.slice(0, 16)} ${r.t1Title} ${k} — 계산에만: ${a.join(',') || '-'} / 칸에만: ${b.join(',') || '-'}`);
            }
            prev = now;
        }
    }
}
const show = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${v}  ${k}`).join('\n') || '  없음';
console.log(`■ 통보문 ${bulletins}편`);
for (const [k, p] of Object.entries(per)) { const all = new Set([...p.주의보, ...p.경보]); console.log(`  ${k}: 통보문 ${p.통보문} · 육상 태풍특보 구역 ${all.size}(경보까지 간 곳 ${p.경보.size}) · 고른 82곳 중 ${[...all].filter((i) => SELECTED.has(i)).length}(경보 ${[...p.경보].filter((i) => SELECTED.has(i)).length})`); }
console.log(`■ 육상 태풍특보 항목\n${show(items)}\n  해제 예고(발표·변경 항목): 있음 ${clearNotice.있음} · 없음 ${clearNotice.없음}`);
console.log(`■ 구역별 앞 → 뒤 (육상 전체)\n${show(flow)}\n■ 구역별 앞 → 뒤 (고른 82곳)\n${show(flowSel)}`);
console.log(`■ 태풍특보와 한 구역에 함께 걸린 다른 육상 특보\n${show(together)}\n■ 못 푼 구역 말\n${show(unknown)}`);
console.log(`■ 검산 같음 ${same}(변경이 있던 것 ${sameTouched}) · 다름 ${bad.length}\n  ${bad.join('\n  ')}`);
