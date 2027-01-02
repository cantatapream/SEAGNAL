/**
 * ============================================================================
 * 파일명: local_server/services/current_points.js
 * 역할: 받아 둔 지점별 조류예보 1년치에서, 한 자리와 가장 가까운 예보 지점의 정조·최강 유속을 꺼낸다.
 *       (초보자용: 「제주」를 물으면 3.9km 떨어진 「제주항」 예보 지점의 그날 정조·최강 시각을 찾아 주는 곳)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2027-01-01 — 원문]
 *  「10km로 하자」(지점 예보를 쓰는 거리)
 *  「정조 조사 관련하여 전체적으로 조사를 하여야만 지역별 특성이 나타날것같은데. 그리고 그 특성을 반영해야 될것같은데」(2027-01-01 23:57)
 *   → 10km 밖이고 40km 안에 지점이 있으면 around(): 주변 5곳의 「만조·간조보다 몇 분 늦나」 + 그곳 물때. 그것도 없으면(대부분 동해) 종전 격자 예측(routes/ocean1.js).
 *     근거(2027-01-01~02 계산, 지점을 가리고 맞혀 봄): 실제 예보와의 차이 가운데 값 — 격자 81분 · 주변 5곳 43분(1월 2~3일), 1년 전체 34분. 남해는 격자 268분 → 54분.
 * [재료] currents_<연도>/ — scripts/collect_current_points.js 가 만든다. 두 곳을 본다:
 *   ① 서버 볼륨 data/tide_year/<연도>/ : 관리자 센터 「조석」 탭이 받은 것. 다 받으면(_index.json) 배포 없이 바로 쓰인다.
 *   ② 저장소 client/tide_data/        : 2027년치처럼 미리 넣어 둔 것.
 *   calm_<연도>/ — scripts/collect_current_calm.js(5분 간격 시계열). 그날 것이 있으면 정조의 시작·끝을 어림 대신 이것으로. 물 방향이 바뀔 때도 CALM 아래로 안 느려지면
 *     시작·끝 없이 시각만 준다(정조 1,825번 가운데 29%가 그랬다 — 어림으로는 알 수 없다).
 *   client/tide_data/current_lag.json — scripts/build_current_lag.js(지점마다 만조·간조보다 늦는 분과 한결같은 정도) · points_<연도>/(조석 지점의 만조·간조)
 * [연계]
 *  - 나를 쓰는 곳: routes/ocean1.js  GET /api/ocean/khoa-stream-day · /api/ocean/current-days
 *              (둘 다 find — 가까우면 days, 아니면 around)
 *  - 시험: local_server/scripts/test_current_points.js
 * [로드 순서] require 부작용 없음. 지점 목록은 처음 물을 때 읽어 10분 동안 쓴다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path');
const { km } = require('./tidal_current_day');

const NEAR_KM = 10;
const CALM = 10;   // 정조의 시작·끝으로 보는 빠르기(cm/s) — 이보다 느린 동안을 정조 무렵으로 친다
const FAR_KM = 40, AROUND = 5;   // around(): 이만큼 안의 지점을 가까운 순으로 몇 곳
const KEEP_MS = 10 * 60000;   // 관리자 탭이 새로 받은 해를 서버를 다시 켜지 않고도 알아채는 간격
let repo = path.join(__dirname, '..', '..', 'client', 'tide_data');
let roots = (year) => [path.join(__dirname, '..', 'data', 'tide_year', String(year)), path.join(__dirname, '..', '..', 'client', 'tide_data')];
const cache = new Map();      // 연도 → { at, dir, list }

/** 그해 지점 목록. 없으면 list 가 빈 배열. @returns {{dir:string|null, list:Array}} */
function index(year) {
    const c = cache.get(year);
    if (c && Date.now() - c.at < KEEP_MS) return c;
    let out = { at: Date.now(), dir: null, list: [] };
    for (const r of roots(year)) {
        const dir = path.join(r, 'currents_' + year), f = path.join(dir, '_index.json');
        if (!fs.existsSync(f)) continue;
        try { out = { at: Date.now(), dir, list: JSON.parse(fs.readFileSync(f, 'utf8')) }; break; }
        catch (e) { console.error('[지점별 조류예보] 목록을 읽지 못함:', f, e.message); }
    }
    cache.set(year, out);
    return out;
}

/**
 * 정조가 시작하고 끝나는 때. 예보에는 정조 시각(0)과 앞뒤 최강뿐이라, 그 사이 물살이 사인 곡선으로 늘고 준다고 보고 CALM 보다 느린 동안을 어림한다
 * (사용자 2027-01-01 「포인트로 하는 경우 정조의 시작과 끝을 모르지않니?」). 이웃 최강이 CALM 도 안 되면 그 최강까지.
 * 예: calm([[298,14,25],[473,0],[902,17,34]], 1) → [473, 385, 644]
 * @param {Array} list 시각순 [분, cm/s, 방향] @param {number} i 정조의 자리 @returns {number[]} [정조, 시작, 끝](분)
 */
function calm(list, i) {
    const t = list[i][0], reach = e => !e || !e[1] ? 0 : (e[0] - t) * (e[1] <= CALM ? 1 : Math.asin(CALM / e[1]) * 2 / Math.PI);
    return [t, Math.round(t + reach(list[i - 1])), Math.round(t + reach(list[i + 1]))];
}

/**
 * 하루치 5분 간격 유속에서 CALM 보다 느린 구간들. 예: intervals([12, 8, 8, 12]) → [[3, 13]] (값이 10을 지나는 때를 이어서 셈)
 * 하루의 처음·끝에 걸치면 0·1440. @param {number[]} v cm/s, 0시부터 5분마다 @returns {number[][]} [[시작, 끝](분)]
 * [연계] ← scripts/collect_current_calm.js
 */
function intervals(v) {
    const out = [], cross = i => (i + (CALM - v[i]) / (v[i + 1] - v[i])) * 5;   // i 와 i+1 사이에서 CALM 을 지나는 때
    for (let i = 0; i < v.length; i++) {
        if (v[i] >= CALM || (i && v[i - 1] < CALM)) continue;
        let j = i; while (j + 1 < v.length && v[j + 1] < CALM) j++;
        out.push([i ? Math.round(cross(i - 1)) : 0, j + 1 < v.length ? Math.round(cross(j)) : 1440]);
    }
    return out;
}

/** 받아 둔 시계열 구간(calm_<연도>/<코드>.json)의 days. 없으면 null */
function calmDays(year, code) {
    for (const r of roots(year)) {
        const f = path.join(r, 'calm_' + year, code + '.json');
        if (fs.existsSync(f)) { try { return JSON.parse(fs.readFileSync(f, 'utf8')).days; } catch (e) { console.error('[지점별 조류예보] 시계열 구간을 읽지 못함:', f, e.message); } }
    }
    return null;
}

/**
 * 정조 하나를 시계열 구간에서 찾는다. 이웃 최강을 넘어가지는 않는다(물살이 약한 곳은 구간이 며칠씩 이어진다).
 * @param {Array} runs 그날(과 이어지는 앞뒤 날)의 [시작, 끝] @returns {number[]} [정조, 시작, 끝] · 느려지지 않는 정조면 [정조]
 */
function measured(runs, all, i) {
    const t = all[i][0], q = runs.find(x => t >= x[0] - 15 && t <= x[1] + 15);   // 15분: 예보 두 가지의 정조 시각이 조금 다를 수 있다
    if (!q) return [t];
    return [t, Math.min(t, Math.max(q[0], i ? all[i - 1][0] : q[0])), Math.max(t, Math.min(q[1], i + 1 < all.length ? all[i + 1][0] : q[1]))];
}

/**
 * 그 자리에서 NEAR_KM 안의 가장 가까운 예보 지점과 날짜별 정조·최강.
 * 예: days(33.5333, 126.55, '20270101', 1) → { name:'제주항', km:3.9, days:{ '20270101': { slack:[[447, 370, 512], …], peak:[[231, 0.19, 264], …] } } }
 *     slack = [정조, 시작, 끝](0.1 m/s 아래로 안 느려지는 정조는 [정조]만) 0시부터 몇 분(시작은 전날이면 음수, 끝은 다음 날이면 1440 넘음) · peak = [0시부터 몇 분, m/s, 흘러가는 방향 °]
 * @param {string} from YYYYMMDD @param {number} count 며칠치
 * @returns {object|null} 가까운 지점이 없거나 그 날짜의 자료가 하나도 없으면 null
 */
function days(lat, lon, from, count) {
    const out = { name: null, km: null, days: {} }, files = {}, runs = {};
    for (let i = 0; i < count; i++) {
        const t = new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8) + i)), ymd = t.toISOString().slice(0, 10).replace(/-/g, ''), year = t.getUTCFullYear();
        if (!(year in files)) {
            files[year] = null;
            const ix = index(year);
            let best = null, bd = NEAR_KM;
            for (const p of ix.list) { const d = km(lat, lon, p.lat, p.lon); if (d <= bd) { bd = d; best = p; } }
            if (best) {
                try { files[year] = JSON.parse(fs.readFileSync(path.join(ix.dir, best.code + '.json'), 'utf8')).days; }
                catch (e) { console.error('[지점별 조류예보] 지점 파일을 읽지 못함:', best.code, e.message); }
                runs[year] = calmDays(year, best.code);
                if (files[year] && !out.name) { out.name = best.name; out.km = Math.round(bd * 10) / 10; }
            }
        }
        const list = files[year] && files[year][ymd.slice(4)];
        if (!list) continue;
        // 자정 앞뒤의 정조는 이웃 최강이 전날·다음 날에 있다
        const md = k => new Date(t.getTime() + k * 86400000).toISOString().slice(5, 10).replace('-', '');
        const side = (k, pick) => { const o = files[year][md(k)], e = o && pick(o); return e ? [[e[0] + k * 1440, e[1]]] : []; };
        const all = [...side(-1, o => o[o.length - 1]), ...list, ...side(1, o => o[0])];
        let run = runs[year] && runs[year][md(0)];
        if (run) {   // 자정에 걸친 구간은 앞뒤 날과 잇는다
            const a = (runs[year][md(-1)] || []).slice(-1)[0], b = (runs[year][md(1)] || [])[0];
            run = run.map(q => [q[0] === 0 && a && a[1] === 1440 ? a[0] - 1440 : q[0], q[1] === 1440 && b && b[0] === 0 ? b[1] + 1440 : q[1]]);
        }
        out.days[ymd] = { slack: all.map((e, i) => list.includes(e) && !e[1] ? (run ? measured(run, all, i) : calm(all, i)) : null).filter(Boolean), peak: list.filter(e => e[1]).map(e => [e[0], e[1] / 100, e[2]]) };
    }
    return Object.keys(out.days).length ? out : null;
}

const HALF = 372.5;   // 만조에서 다음 간조까지의 평균(분) — 정조도 이 간격으로 온다
let lagTable = null;
const readRepo = (...p) => JSON.parse(fs.readFileSync(path.join(repo, ...p), 'utf8'));

/**
 * 10km 안에 지점이 없는 자리 — 주변 지점들의 특성으로 그날 정조·최강을 어림한다.
 * 정조 = 그곳(가장 가까운 조석 지점)의 만조·간조 + 주변 지점들이 만조·간조보다 늦는 분의 평균(가깝고 한결같은 곳일수록 크게) · 최강 = 정조와 정조의 가운데, 세기는 주변 지점들의 그날 가운데 값.
 * 예: around(34.68, 125.2, '20270101', 1) → { name:'주변 지점', about:true, km:null, days:{ '20270101': { slack:[[130],[505],…], peak:[[317, 0.5],…] } } }
 * @returns {object|null} 40km 안에 지점이 없거나 만조·간조 자료가 없으면 null
 */
function around(lat, lon, from, count) {
    const out = { name: '주변 지점', about: true, km: null, days: {} }, memo = {};
    const year = y => {   // 그해의 늦는 분·주변 지점 예보·만조간조
        if (y in memo) return memo[y];
        memo[y] = null;
        try {
            lagTable = lagTable || readRepo('current_lag.json');
            const ix = index(y), by = new Map(lagTable.map(x => [x.code, x]));
            const near = ix.list.map(p => ({ p, l: by.get(p.code), d: km(lat, lon, p.lat, p.lon) })).filter(x => x.l && x.d <= FAR_KM).sort((a, b) => a.d - b.d).slice(0, AROUND);
            if (!near.length) return null;
            let c = 0, s = 0;
            for (const x of near) { const w = x.l.steady / (x.d + 2), a = x.l.lag / HALF * 2 * Math.PI; c += w * Math.cos(a); s += w * Math.sin(a); }
            let pt = null, pd = Infinity;
            for (const q of readRepo('points_' + y, 'index.json')) { if (!q.ready) continue; const d = km(lat, lon, q.lat, q.lon); if (d < pd) { pd = d; pt = q; } }
            if (!pt || pd > NEAR_KM) return null;
            const tide = new Map(readRepo('points_' + y, 'p', pt.id + '.json').rows.map(r => [String(r.date), ['highTide1Time', 'highTide2Time', 'lowTide1Time', 'lowTide2Time'].map(k => r[k]).filter(v => v != null && v !== '').map(v => Math.floor(v / 100) * 60 + v % 100)]));
            memo[y] = { lag: Math.atan2(s, c) / 2 / Math.PI * HALF, tide, files: near.map(x => JSON.parse(fs.readFileSync(path.join(ix.dir, x.p.code + '.json'), 'utf8')).days) };
        } catch (e) { console.error('[지점별 조류예보] 주변 지점으로 계산하지 못함:', y, e.message); }
        return memo[y];
    };
    const mid = a => a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 0;
    for (let i = 0; i < count; i++) {
        const at = k => new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8) + i + k)), key = k => at(k).toISOString().slice(0, 10).replace(/-/g, '');
        const y = year(at(0).getUTCFullYear());
        if (!y || !y.tide.has(key(0))) continue;
        const all = [];
        for (const k of [-1, 0, 1]) { const o = year(at(k).getUTCFullYear()); for (const t of (o && o.tide.get(key(k))) || []) all.push(Math.round(t + y.lag) + k * 1440); }
        all.sort((a, b) => a - b);
        const today = m => m >= 0 && m < 1440, speed = mid(y.files.map(f => mid((f[key(0).slice(4)] || []).filter(e => e[1]).map(e => e[1]))).filter(Boolean)) / 100;
        out.days[key(0)] = { slack: all.filter(today).map(m => [m]), peak: speed ? all.slice(1).map((m, j) => [Math.round((m + all[j]) / 2), speed]).filter(p => today(p[0])) : [] };
    }
    return Object.keys(out.days).length ? out : null;
}

/** 가까우면 그 지점의 예보(days), 아니면 주변 지점의 특성(around). [연계] ← routes/ocean1.js */
function find(lat, lon, from, count) { return days(lat, lon, from, count) || around(lat, lon, from, count); }

/** 시험에서 자료 폴더를 바꾼다. @param {function(number):string[]} fn @param {string} [repoDir] 저장소 tide_data 대신 쓸 폴더 */
function _setRoots(fn, repoDir) { roots = fn; cache.clear(); repo = repoDir || repo; lagTable = null; }

module.exports = { NEAR_KM, CALM, HALF, days, around, find, calm, intervals, _setRoots };
