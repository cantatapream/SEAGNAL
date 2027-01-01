/**
 * ============================================================================
 * 파일명: local_server/services/current_points.js
 * 역할: 받아 둔 지점별 조류예보 1년치에서, 한 자리와 가장 가까운 예보 지점의 정조·최강 유속을 꺼낸다.
 *       (초보자용: 「제주」를 물으면 3.9km 떨어진 「제주항」 예보 지점의 그날 정조·최강 시각을 찾아 주는 곳)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2027-01-01 — 원문]
 *  「10km로 하자」(지점 예보를 쓰는 거리) · 10km 안에 지점이 없으면 종전처럼 격자 예측으로 계산한다(routes/ocean1.js).
 * [재료] currents_<연도>/ — scripts/collect_current_points.js 가 만든다. 두 곳을 본다:
 *   ① 서버 볼륨 data/tide_year/<연도>/ : 관리자 센터 「조석」 탭이 받은 것. 다 받으면(_index.json) 배포 없이 바로 쓰인다.
 *   ② 저장소 client/tide_data/        : 2027년치처럼 미리 넣어 둔 것.
 * [연계]
 *  - 나를 쓰는 곳: routes/ocean1.js  GET /api/ocean/khoa-stream-day · /api/ocean/current-days
 *  - 시험: local_server/scripts/test_current_points.js
 * [로드 순서] require 부작용 없음. 지점 목록은 처음 물을 때 읽어 10분 동안 쓴다.
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path');
const { km } = require('./tidal_current_day');

const NEAR_KM = 10;
const CALM = 10;   // 정조의 시작·끝으로 보는 빠르기(cm/s) — 이보다 느린 동안을 정조 무렵으로 친다
const KEEP_MS = 10 * 60000;   // 관리자 탭이 새로 받은 해를 서버를 다시 켜지 않고도 알아채는 간격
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
 * 그 자리에서 NEAR_KM 안의 가장 가까운 예보 지점과 날짜별 정조·최강.
 * 예: days(33.5333, 126.55, '20270101', 1) → { name:'제주항', km:3.9, days:{ '20270101': { slack:[[447, 370, 512], …], peak:[[231, 0.19, 264], …] } } }
 *     slack = [정조, 시작, 끝] 0시부터 몇 분(시작은 전날이면 음수, 끝은 다음 날이면 1440 넘음) · peak = [0시부터 몇 분, m/s, 흘러가는 방향 °]
 * @param {string} from YYYYMMDD @param {number} count 며칠치
 * @returns {object|null} 가까운 지점이 없거나 그 날짜의 자료가 하나도 없으면 null
 */
function days(lat, lon, from, count) {
    const out = { name: null, km: null, days: {} }, files = {};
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
                if (files[year] && !out.name) { out.name = best.name; out.km = Math.round(bd * 10) / 10; }
            }
        }
        const list = files[year] && files[year][ymd.slice(4)];
        if (!list) continue;
        // 자정 앞뒤의 정조는 이웃 최강이 전날·다음 날에 있다
        const side = (k, pick) => { const o = files[year][new Date(t.getTime() + k * 86400000).toISOString().slice(5, 10).replace('-', '')], e = o && pick(o); return e ? [[e[0] + k * 1440, e[1]]] : []; };
        const all = [...side(-1, o => o[o.length - 1]), ...list, ...side(1, o => o[0])];
        out.days[ymd] = { slack: all.map((e, i) => list.includes(e) && !e[1] ? calm(all, i) : null).filter(Boolean), peak: list.filter(e => e[1]).map(e => [e[0], e[1] / 100, e[2]]) };
    }
    return Object.keys(out.days).length ? out : null;
}

/** 시험에서 자료 폴더를 바꾼다. @param {function(number):string[]} fn */
function _setRoots(fn) { roots = fn; cache.clear(); }

module.exports = { NEAR_KM, days, calm, _setRoots };
