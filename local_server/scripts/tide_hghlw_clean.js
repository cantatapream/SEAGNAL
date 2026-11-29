/**
 * 파일명: local_server/scripts/tide_hghlw_clean.js
 * 역할: 조석예보(고, 저조) API 가 받아 준 표준항 원자료(<연도>_hghlw/<코드>.csv)에서 **다른 지점의 줄이 섞여 온 것**을 뺀다.
 *       (초보자용: API 가 어떤 날 한 지점의 고조·저조를 여러 지점 응답에 똑같이 끼워 보낸 일이 있다 — 그 줄을 골라낸다.)
 *
 * [왜 — 실제 자료로 확인한 것]
 *   2027-01-02 응답에서 속초(DT_0012)의 그날 줄(05:51 2cm 저조 · 13:24 12cm 고조 · 22:49 21cm 고조)이 **28곳**의 응답에,
 *   16:24 11cm 저조가 8곳에, 00:00 17cm 고조가 5곳에 똑같이 들어 있었다(인천·흑산도·제주·울산 …).
 *   예) 흑산도 01-02 = 02:53 74 저조 · 05:51 2 저조(섞임) · 09:48 257 고조 · 13:24 12 고조(섞임) · 15:57 129 저조 · 21:44 225 고조 · 22:49 21 고조(섞임).
 *   종전 dropForeign(build_tide_year_file.js)은 「하루에 같은 종류가 4건을 넘는 날」만 봐서 흑산도처럼 고조 4건인 날을 놓쳤고,
 *   build_tide_points_year.js 는 아예 거르지 않았다(2026-11-29 앵커 정확도 시험에서 흑산도 01-03 오차 152cm 로 드러남).
 *
 * [규칙 — 둘 다 「다른 지점에도 똑같이(시각·높이·고저) 있는 줄」만 대상이다. 그런 줄이 아니면 절대 빼지 않는다]
 *   ① 여러 곳에 퍼진 줄: 같은 날 **5곳 이상**이 똑같이 가진 줄은, 그 줄을 넣어도 그날 고조·저조가 번갈아 이어지는 지점(주인)에만 남기고
 *      나머지에서는 뺀다. 판정: 그 지점의 시각순 전체 줄에서 공유 줄의 바로 앞이나 뒤가 같은 종류(고조-고조·저조-저조)면 빼고,
 *      남은 줄로 다시 본다(바뀌지 않을 때까지). 제 줄이 번갈아 이어지는 지점에 남의 줄이 끼면 반드시 같은 종류와 이웃하게 된다.
 *      (2027년 자료: 5곳 이상 공유 줄은 위 5줄 + 10-21 00:00 23cm 저조(속초·남애항·강릉항 등 이웃 5곳 — 번갈아 이어져 전부 주인으로 남는다)뿐이다.)
 *   ①-나 그래도 남은 공유 줄은 그날 공유 줄을 가장 많이 남긴 지점(주인)에만 남긴다 — 고조·저조 한 쌍이 번갈아 끼어 ①을 빠져나간 경우(포항 등).
 *   ② 하루에 같은 종류가 4건을 넘는 날: 다른 지점에도 똑같이 있는 줄을 뺀다(종전 dropForeign 그대로).
 *   ⚠한계: ①은 앞뒤 줄과 비교하므로 **한 지점 자료의 맨 앞·맨 끝**(그 해 첫·마지막 물때)에 섞인 줄은 비교할 이웃이 한쪽뿐이라 남을 수 있다.
 *     2027년 섞임은 01-02(한가운데)라 해당 없었다 — 새 해에 섞인 날이 연초·연말이면 도구가 찍는 「뺀 줄」과 그날 원자료를 손으로 본다.
 *
 * [연계]
 *   - 쓰는 곳: build_tide_year_file.js(표준항 파일) · build_tide_points_year.js(임의항 계산의 기준항 자료) — 두 도구가 같은 원자료를 같게 거른다.
 *   - 입력 꼴: { 코드: [{dt:'2027-01-02 05:51', lv:2, hl:'저조'|'고조', …}] } — 그 자리에서 고친다(뺀 줄 목록을 돌려준다).
 * [로드 순서] require 전용.
 */
'use strict';

const MASS = 5;   // 같은 날 이만큼 이상의 지점이 똑같이 가진 줄 = 섞여 온 것으로 의심(2027년 자료에서 자연스러운 이웃 공유는 4곳까지, 섞임은 5·8·28곳)

const keyOf = it => `${it.dt}|${it.lv}|${it.hl}`;

/**
 * 원자료에서 섞여 온 줄을 뺀다.
 * @param {Object<string, Array<{dt:string, lv:number, hl:string}>>} raw 지점 코드 → 줄들(그 자리에서 고친다)
 * @param {(msg:string)=>void} [log]
 * @returns {Array<{code:string, dt:string, lv:number, hl:string, rule:string}>} 뺀 줄
 * [연계] build_tide_year_file.js main · build_tide_points_year.js loadStd
 */
function cleanForeign(raw, log = () => {}) {
    const removed = [];
    const owners = new Map();   // key → 그 줄을 가진 지점들
    for (const code of Object.keys(raw)) for (const it of raw[code]) {
        const k = keyOf(it);
        if (!owners.has(k)) owners.set(k, []);
        owners.get(k).push(code);
    }
    // ① 5곳 이상 공유 줄 — 번갈아 이어지는 지점(주인)에만 남긴다
    const mass = new Set([...owners].filter(([, cs]) => cs.length >= MASS).map(([k]) => k));
    // 지점마다 시각순 전체 줄에서, 공유 줄 앞뒤가 같은 종류(고조-고조·저조-저조)면 뺀다 → 남은 줄로 다시 본다(바뀌지 않을 때까지).
    // 제 줄이 번갈아 이어지는 지점에 남의 줄 하나가 끼면 반드시 앞이나 뒤와 같은 종류가 된다 — 그래서 주인(속초)만 남는다.
    const byTime = (a, b) => a.dt < b.dt ? -1 : a.dt > b.dt ? 1 : 0;
    const codesWithMass = new Set([...mass].flatMap(k => owners.get(k)));
    for (const code of codesWithMass) {
        for (let changed = true; changed;) {
            changed = false;
            const seq = raw[code].slice().sort(byTime), bad = new Set();
            seq.forEach((it, i) => {
                if (!mass.has(keyOf(it))) return;
                const prev = seq[i - 1], next = seq[i + 1];
                if ((prev && prev.hl === it.hl) || (next && next.hl === it.hl)) bad.add(keyOf(it));
            });
            if (!bad.size) continue;
            raw[code] = raw[code].filter(it => {
                if (!bad.has(keyOf(it))) return true;
                removed.push({ code, dt: it.dt, lv: it.lv, hl: it.hl, rule: '①여러 곳 공유' });
                return false;
            });
            changed = true;
        }
    }
    // ①-나 고조·저조 한 쌍이 번갈아 끼면 위 검사로 안 빠진다(2026-11-29 독립 검토: 포항·후포·울릉도·왕돌초에 속초의 13:24 고·16:24 저가 남았다 —
    //   TideBED 기준항 곡선으로 보니 포항의 실제 01-02 는 14:50 고 18cm · 17:50 저 17.5cm 였다). 그래서 같은 날 공유 줄은
    //   **그날 공유 줄을 가장 많이 남긴 지점(주인 — 속초 4줄)에만** 남긴다. 이웃끼리 자연스럽게 1줄씩 같은 경우는 모두 1이라 그대로 남는다.
    const massLeft = new Map();   // code|date → 남은 공유 줄 수
    for (const code of codesWithMass) for (const it of raw[code]) if (mass.has(keyOf(it))) {
        const k = code + '|' + it.dt.slice(0, 10); massLeft.set(k, (massLeft.get(k) || 0) + 1);
    }
    for (const k of mass) {
        const date = k.slice(0, 10), have = owners.get(k).filter(c => raw[c].some(it => keyOf(it) === k));
        if (have.length < 2) continue;
        const best = Math.max(...have.map(c => massLeft.get(c + '|' + date) || 0));
        for (const code of have) {
            if ((massLeft.get(code + '|' + date) || 0) >= best) continue;
            raw[code] = raw[code].filter(it => {
                if (keyOf(it) !== k) return true;
                removed.push({ code, dt: it.dt, lv: it.lv, hl: it.hl, rule: '①-나 주인 아님' });
                return false;
            });
        }
    }
    // ② 하루 같은 종류 4건 초과 — 다른 지점에도 똑같이 있는 줄을 뺀다
    const seen = new Map();
    for (const code of Object.keys(raw)) for (const it of raw[code]) seen.set(keyOf(it), (seen.get(keyOf(it)) || 0) + 1);
    for (const code of Object.keys(raw)) {
        const cnt = {};
        for (const it of raw[code]) { const k = it.dt.slice(0, 10) + it.hl; cnt[k] = (cnt[k] || 0) + 1; }
        const badDays = new Set(Object.keys(cnt).filter(k => cnt[k] > 4).map(k => k.slice(0, 10)));
        if (!badDays.size) continue;
        raw[code] = raw[code].filter(it => {
            if (!(badDays.has(it.dt.slice(0, 10)) && seen.get(keyOf(it)) > 1)) return true;
            removed.push({ code, dt: it.dt, lv: it.lv, hl: it.hl, rule: '②하루 4건 초과' });
            return false;
        });
    }
    if (removed.length) {
        const by = {};
        for (const r of removed) (by[r.code] = by[r.code] || new Set()).add(r.dt.slice(0, 10));
        log(`  · 섞여 온 줄 ${removed.length}건을 뺐다 — ${Object.keys(by).length}곳(${[...new Set(removed.map(r => r.dt.slice(0, 10)))].join(',')})`);
    }
    return removed;
}

module.exports = { cleanForeign, MASS };
