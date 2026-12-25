'use strict';
/**
 * gale_survey.js — 강풍 통보문 표현 조사(2024-12 ~). 강풍 변경 칸(t2)을 입력시각 순으로 적용한 구역별 상태가
 *   같은 통보문의 「발효 중 특보(t6)」 칸과 맞는지 관서별로 대조한다(풍랑의 lifecycle_check.js 와 같은 검산).
 * 구역 말 풀기: 「도(시군, …)」·「도(… 제외)」·「도」 → 그때 쓰던 구역 낱말 묶음. 구역 이름이 바뀐 때가 있어
 *   (제주 2026-06, 강원·경북 산지 2026-04~, 전북 2024-06) 지도 구역이 아니라 통보문 낱말 그대로를 단위로 삼는다.
 *   「도」만 적힌 말은 낱말을 다 알 수 없으므로 「도 전체」로 두고 대조에서 따로 센다.
 * 실행: node gale_survey.js   [연계] ← 사람이 실행(분석용) / → raw_2024 · raw · raw_gale
 */
const fs = require('fs'), path = require('path');
const norm = (s) => String(s).replace(/[\s·.]/g, '');
const lines = (t) => String(t || '').split(/<br\s*\/?>|\n/i).map((s) => s.trim()).filter(Boolean);
/** 괄호 밖 쉼표로만 나눈다. 예: '경상남도(창원, 거제), 부산' → ['경상남도(창원, 거제)', '부산'] */
function splitTop(s) { const o = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { o.push(c.trim()); c = ''; } else c += ch; } if (c.trim()) o.push(c.trim()); return o; }
/** 구역 말 하나 → {head, mode:'all'|'inc'|'exc', kids}. 예: '제주도(산지 제외)' → {head:'제주도', mode:'exc', kids:['산지']} */
function parseToken(t) { const m = t.match(/^([^(]+)\((.*)\)$/); if (!m) return { head: norm(t), mode: 'all', kids: [] }; const exc = /제외\s*$/.test(m[2]) && splitTop(m[2]).length >= 1 && !/\(/.test(m[2]); return { head: norm(m[1]), mode: exc ? 'exc' : 'inc', kids: splitTop(exc ? m[2].replace(/\s*제외\s*$/, '') : m[2]).map(norm) }; }
/** 「(n) 강풍주의보 발표 : 구역」 줄들 → [{n, level, act, toks, raw}] */
function parseItems(t2) { const out = []; for (const l of lines(t2)) { const m = l.match(/^(?:\((\d+)\)\s*)?강풍(주의보|경보)\s*([^:]*?)\s*:\s*(.+)$/); if (m) out.push({ n: +(m[1] || 0), level: m[2], act: norm(m[3]), toks: splitTop(m[4]).map(parseToken), raw: m[4] }); } return out; }
/** 발효 중 칸 → [{level, toks}] */
function parseCurrent(t6) { const out = []; for (const l of lines(t6)) { const m = l.match(/^[oOㅇ*]?\s*강풍(주의보|경보)\s*:\s*(.+)$/); if (m) out.push({ level: m[1], toks: splitTop(m[2]).map(parseToken) }); } return out; }
function load(dirs) { const m = new Map(); for (const d of dirs) { const r = path.join(__dirname, d); if (!fs.existsSync(r)) continue; for (const ym of fs.readdirSync(r)) for (const f of fs.readdirSync(path.join(r, ym))) for (const [c, it] of Object.entries(JSON.parse(fs.readFileSync(path.join(r, ym, f), 'utf8')).items)) if (it.result) m.set(c, it); } return [...m.values()]; }
module.exports = { norm, lines, splitTop, parseToken, parseItems, parseCurrent, load };

if (require.main === module) {
    const from = process.argv[2] || '2024-12';
    const all = load(['raw_2024', 'raw', 'raw_gale']).filter((b) => b.result.tmFc.slice(0, 7) >= from);
    const sp = all.filter((b) => b.rpt === '6');
    // 구역 낱말(도 → 그달에 쓰인 시군 낱말)
    const acts = {}, forms = {}, bad = [];
    let gale = 0; const byOffice = {};
    for (const b of sp) {
        const it = parseItems(b.result.t2); if (/강풍/.test(b.result.t2 || '')) gale++;
        if (/강풍(주의보|경보)/.test(b.result.t2 || '') && !it.length) bad.push(b.result.t2.slice(0, 160));
        for (const x of it) { acts[x.level + ' ' + x.act] = (acts[x.level + ' ' + x.act] || 0) + 1; for (const t of x.toks) forms[t.mode] = (forms[t.mode] || 0) + 1; }
        (byOffice[b.code.split('|')[1]] = byOffice[b.code.split('|')[1]] || []).push(b);
    }
    console.log(`특보 통보문 ${sp.length}편 · 강풍 변경이 적힌 것 ${gale}편 · 못 읽은 것 ${bad.length}편`, bad.slice(0, 5));
    console.log('변경 종류', acts, '구역 표현', forms);
    // 관서별 검산
    let ok = 0, ng = 0, gap = 0; const why = [];
    for (const [stn, l] of Object.entries(byOffice)) {
        l.sort((a, b) => (a.result.tmIn + a.result.tmFc).localeCompare(b.result.tmIn + b.result.tmFc));
        const voc = {}; for (const b of l) for (const x of [...parseItems(b.result.t2), ...parseCurrent(b.result.t6)]) for (const t of x.toks) for (const k of t.kids) (voc[t.head] = voc[t.head] || new Map()).set(k, 1);
        let st = null, prevNo = null;
        // 상태 = head → {all: 등급|null, kid: Map(낱말 → 등급|'없음')}
        const set = (S, t, lv) => { const h = S[t.head] = S[t.head] || { all: '', kid: new Map() }; if (t.mode === 'all') { h.all = lv; h.kid.clear(); } else if (t.mode === 'inc') t.kids.forEach((k) => h.kid.set(k, lv)); else { const keep = t.kids.map((k) => [k, h.kid.has(k) ? h.kid.get(k) : h.all]); h.all = lv; h.kid.clear(); keep.forEach(([k, v]) => h.kid.set(k, v)); } };
        const canon = (S) => { const o = []; for (const [h, v] of Object.entries(S)) { const ks = [...(voc[h] || new Map()).keys()]; if (!ks.length) { if (v.all) o.push(h + v.all); continue; } for (const k of ks) { const lv = v.kid.has(k) ? v.kid.get(k) : v.all; if (lv) o.push(h + '>' + k + lv); } } return o.sort().join('|'); };
        for (const b of l) {
            const r = b.result, no = +((r.t1Title || '').match(/-(\d+)호/) || [])[1];
            const cur = {}; for (const x of parseCurrent(r.t6)) for (const t of x.toks) set(cur, t, x.level);
            if (st) { for (const x of parseItems(r.t2)) { if (/^(연장|해제예고)/.test(x.act)) continue; for (const t of x.toks) set(st, t, /해제/.test(x.act) ? '' : x.level); }
                const A = canon(st), B = canon(cur); if (A === B) ok++; else { ng++; const sa = new Set(A.split('|')), sb = new Set(B.split('|')); why.push([stn, r.tmFc.slice(0, 16), r.t1Title, r.t1, '장부만:' + [...sa].filter((z) => z && !sb.has(z)).slice(0, 5), '칸만:' + [...sb].filter((z) => z && !sa.has(z)).slice(0, 5)].join(' ')); } }
            st = cur; prevNo = no;
        }
    }
    console.log(`검산 같음 ${ok} · 다름 ${ng}`); console.log(why.slice(0, 25).join('\n'));
}
