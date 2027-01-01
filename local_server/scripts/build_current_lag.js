#!/usr/bin/env node
/**
 * 파일명: local_server/scripts/build_current_lag.js
 * 역할: 조류예보 지점마다 정조가 만조·간조보다 몇 분 늦는지, 그것이 날마다 얼마나 한결같은지를 1년 치로 계산해 둔다.
 *       (초보자용: 「제주항은 만조·간조 뒤 약 두 시간에 물이 멎는다」 같은 지역 특성을 표로 만드는 도구)
 * [왜] 사용자 2027-01-01 23:57 「지역별 특성이 나타날것같은데. 그리고 그 특성을 반영해야 될것같은데」. 예보 지점이 10km 안에 없는 조석 지점에 쓴다.
 * [쓰는 법] node local_server/scripts/build_current_lag.js 2027   — 바다의 성질이라 해마다 다시 만들 필요는 없다(지점이 늘었을 때만).
 * [읽는 것] client/tide_data/currents_<연도>/ · points_<연도>/   [쓰는 것] client/tide_data/current_lag.json [{ code, lag(분, -186~186), steady(0~1, 1 = 날마다 같다) }]
 * [연계] → services/current_points.js around()
 * [로드 순서] 단독 실행 스크립트.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { km } = require('../services/tidal_current_day'), { HALF } = require('../services/current_points');
const TD = path.join(__dirname, '..', '..', 'client', 'tide_data'), YEAR = +process.argv[2] || 2027;
const read = (...p) => JSON.parse(fs.readFileSync(path.join(TD, ...p), 'utf8')), dayNo = (m, d) => Date.UTC(YEAR, m - 1, d) / 60000 - Date.UTC(YEAR, 0, 1) / 60000;
const points = read('points_' + YEAR, 'index.json').filter(p => p.ready);

const out = read('currents_' + YEAR, '_index.json').map(s => {
    let pt = null, pd = Infinity;
    for (const p of points) { const d = km(s.lat, s.lon, p.qLat || p.lat, p.qLon || p.lon); if (d < pd) { pd = d; pt = p; } }
    const high = [];
    for (const r of read('points_' + YEAR, 'p', pt.id + '.json').rows) if (String(r.date).startsWith(YEAR)) for (const k of ['highTide1Time', 'highTide2Time']) if (r[k] != null && r[k] !== '') high.push(dayNo(Math.floor(r.date / 100) % 100, r.date % 100) + Math.floor(r[k] / 100) * 60 + r[k] % 100);
    high.sort((a, b) => a - b);
    // 만조와 다음 만조 사이를 한 바퀴로 보고 정조의 자리를 잰다. 정조는 한 바퀴에 두 번이라 각을 두 배로 해 평균한다(원 위의 평균 — 185분과 -185분은 이웃이다)
    let c = 0, n = 0, q = 0, j = 0;
    const days = read('currents_' + YEAR, s.code + '.json').days;
    for (const md of Object.keys(days).sort()) for (const e of days[md]) {
        if (e[1]) continue;
        const t = dayNo(+md.slice(0, 2), +md.slice(2)) + e[0];
        while (j < high.length && high[j] <= t) j++;
        if (!j || j === high.length || high[j] - high[j - 1] > 1000) continue;
        const a = (t - high[j - 1]) / (high[j] - high[j - 1]) * 4 * Math.PI;
        c += Math.cos(a); q += Math.sin(a); n++;
    }
    return { code: s.code, lag: Math.round(Math.atan2(q, c) / (2 * Math.PI) * HALF), steady: Math.round(Math.hypot(c, q) / n * 100) / 100 };
});
fs.writeFileSync(path.join(TD, 'current_lag.json'), '[\n' + out.map(x => JSON.stringify(x)).join(',\n') + '\n]\n');
console.log(out.length + '곳');
