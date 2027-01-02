#!/usr/bin/env node
'use strict';
// CI 검사용 견본 특보 파일 검증 — node local_server/scripts/test_ci_warn_sample.js
//   깃허브 자동 검사의 검사용 서버는 통보문을 못 받는다(접속 정보 없음). 그래서 서버를 켜기 전에 견본 특보 파일을 넣고,
//   화면 주행(V4 simulate.js)이 특보 화면을 자료와 함께 본다. 사용자 2027-01-02 「5번 추천대로」.
//   이 검사가 고정하는 것:
//     [1] 견본은 지어낸 것이 아니다 — 보관된 실제 통보문을 지금의 통보문 계산기에 넣은 결과와 같다(계산기가 바뀌면 여기서 걸린다 → 견본을 다시 만든다).
//     [2] 견본이 비어 가지 않는다 — 발효(주의보·경보·태풍)·발효 전 변경·특보 위 예비·예비만·자식 해역이 모두 들어 있다.
//     [3] 넣기 도구는 그 자리에 파일이 있으면 손대지 않는다(진짜 특보 파일을 덮어쓰지 않는다).
//     [4] 연결 — 워크플로가 서버를 켜기 전에 넣고, V4 가 「자료가 없으면 실패」로 돈다.
//     [5] 앱·서버 코드는 견본을 모른다(검사 전용).
//   임시 폴더만 쓴다. 시각에 기대지 않는다(견본의 순간은 고정값).
//   [연계] scripts/build_ci_warn_sample.js · scripts/refactor/fixtures/weather_alerts.sample.json · .github/workflows/verify-all-gate.yml
//          · scripts/refactor/simulate.js(특보 시나리오) · verify_all.sh SUITES
const fs = require('fs'), path = require('path'), os = require('os');
const B = require('./build_ci_warn_sample');
const REPO = path.join(__dirname, '..', '..');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ✅', name); } else { fail++; console.log('  ❌ FAIL:', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 700)); } };
const saved = JSON.parse(fs.readFileSync(B.OUT, 'utf8'));
const parents = (tree) => { const out = []; (function walk(n) { if (!n || typeof n !== 'object') return; for (const [k, v] of Object.entries(n)) { if (v && typeof v === 'object' && Object.hasOwn(v, 'children')) out.push([k, v]); else if (v && typeof v === 'object') walk(v); } })(tree); return out; };

console.log('\n[1] 견본 = 실제 통보문을 지금 계산기에 넣은 결과');
{
    const again = B.build();
    ok('저장된 견본의 지금 특보 나무(current) = 다시 계산한 것', JSON.stringify(saved.current) === JSON.stringify(again.current));
    ok('저장된 견본의 앞 나무(previous) = 다시 계산한 것', JSON.stringify(saved.previous) === JSON.stringify(again.previous));
    ok('고른 순간·쓴 통보문 수가 같다(' + again._about.at + ' · ' + again._about.bulletins + '건)', saved._about.at === B.AT && saved._about.at === again._about.at && saved._about.bulletins === again._about.bulletins && again._about.bulletins > 0, [saved._about, again._about]);
    ok('파일 꼴 — 앱이 읽는 특보 파일과 같은 맨 위 칸', ['updatedAt', 'lastReportId', 'processedReportIds', 'pendingRetries', 'oneTimeBulletinWindowOverride', 'previous', 'current'].every((k) => Object.hasOwn(saved, k)), Object.keys(saved));
}

console.log('\n[2] 견본에 든 것 — 화면이 그릴 경우가 골고루');
{
    const ps = parents(saved.current), lv = (b) => String((b && (b.wrnLvlNm || b.wrnLvl)) || ''), tp = (b) => String((b && (b.wrnTpNm || b.wrnTp)) || '');
    const cur = ps.filter(([, v]) => v.current), up = ps.filter(([, v]) => v.upcoming);
    const n = { 발효: cur.length, 주의보: cur.filter(([, v]) => lv(v.current) === '주의보').length, 경보: cur.filter(([, v]) => lv(v.current) === '경보').length, 태풍: cur.filter(([, v]) => /태풍/.test(tp(v.current))).length,
        변경: up.filter(([, v]) => v.current && /주의보|경보/.test(lv(v.upcoming))).length, 특보위예비: up.filter(([, v]) => v.current && /예비/.test(lv(v.upcoming))).length, 예비만: up.filter(([, v]) => !v.current).length,
        자식: ps.reduce((a, [, v]) => a + Object.values(v.children || {}).filter(Boolean).length, 0) };
    console.log('   ', JSON.stringify(n));
    ok('부모 해역 48곳', ps.length === 48, ps.length);
    ok('발효 중 — 주의보·경보·태풍이 모두 있다', n.주의보 >= 1 && n.경보 >= 1 && n.태풍 >= 1, n);
    ok('발효 전 변경(지금 특보 + 정식 등급의 다가오는 것)이 있다', n.변경 >= 1, n);
    ok('특보 위의 예비특보 · 특보 없는 해역의 예비특보가 있다', n.특보위예비 >= 1 && n.예비만 >= 1, n);
    ok('자식 해역(연안바다·평수구역) 특보가 있다', n.자식 >= 1, n);
    ok('폐기된 옛 소스 표식(DMDW)이 없다 — verify_all 「자식 오염 가드」가 이 견본으로 돈다', !/DMDW/i.test(JSON.stringify(saved.current)));
}

console.log('\n[3] 넣기 — 없는 자리에만 넣는다');
{
    const td = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-warn-')), dest = path.join(td, 'data', 'weather_alerts.json');
    const r0 = B.install(dest, B.OUT, { FLY_ALLOC_ID: 'x' });
    ok('운영 서버(FLY_ALLOC_ID 있음)에서는 넣지 않는다 — 파일이 안 생긴다', r0.installed === false && !fs.existsSync(dest), r0);
    const r1 = B.install(dest, B.OUT, {});
    ok('자리가 비어 있으면 넣는다(폴더가 없어도) — 내용은 견본 그대로', r1.installed === true && fs.readFileSync(dest, 'utf8') === fs.readFileSync(B.OUT, 'utf8'), r1);
    fs.writeFileSync(dest, '{"real":true}');
    const r2 = B.install(dest, B.OUT, {});
    ok('이미 파일이 있으면 손대지 않는다', r2.installed === false && fs.readFileSync(dest, 'utf8') === '{"real":true}', r2);
    fs.rmSync(td, { recursive: true, force: true });
    ok('기본 넣는 자리 = 서버가 읽는 특보 파일(local_server/data/weather_alerts.json)', B.DEST === require('../services/weather_alerts_tree').WEATHER_ALERTS_FILE, B.DEST);
}

console.log('\n[4] 연결 — 워크플로 · 화면 주행');
{
    const yml = fs.readFileSync(path.join(REPO, '.github', 'workflows', 'verify-all-gate.yml'), 'utf8'), sim = fs.readFileSync(path.join(REPO, 'scripts', 'refactor', 'simulate.js'), 'utf8');
    const iInstall = yml.indexOf('build_ci_warn_sample.js --install'), iBoot = yml.indexOf('nohup node server.js');
    ok('워크플로: 견본 넣기가 서버를 켜기 전에 있다', iInstall > 0 && iBoot > 0 && iInstall < iBoot, [iInstall, iBoot]);
    ok("워크플로: SIM_EXPECT_WARNINGS '1'(특보 자료가 없으면 V4 실패)", /^\s*SIM_EXPECT_WARNINGS: '1'\s*$/m.test(yml));
    ok('화면 주행: 특보 시나리오가 있고, 자료가 없을 때 그 값으로 실패/건너뜀을 가른다', sim.includes("'특보:자료가 있을 때 첫 화면 특보현황이 그 자료대로 그려진다'") && sim.includes("process.env.SIM_EXPECT_WARNINGS === '1'") && sim.includes('견본 특보 파일이 안 들어갔다'));
    ok('화면 주행: CI 에서는 수까지 맞춘다(발효·발표 건수 · 카드 수 · 다가오는 특보 글 · 자식 해역 줄의 특보 뱃지 · 시각 칸) — 「1건 이상」만 보면 깨진 화면이 통과한다(독립 검토 2027-01-02)',
        sim.includes('w.shownEff === w.eff && w.shownUp === w.up && w.cards === w.eff + w.up - w.both && w.upText === w.both') && sim.includes('w.kidBadged === w.kids && w.badTime === 0') && sim.includes("process.env.SIM_EXPECT_WARNINGS === '1' ? loose && exact : loose"));
    const ig = fs.readFileSync(path.join(REPO, '.gitignore'), 'utf8');
    ok('견본은 실행 자료 폴더(local_server/data) 밖에 있다 · 그 폴더의 특보 파일은 여전히 커밋하지 않는다', !B.OUT.includes(path.join('local_server', 'data')) && /^local_server\/data\/weather_alerts\.json\s*$/m.test(ig));
}

console.log('\n[5] 앱·서버 코드는 견본을 모른다');
{
    const hits = [];
    const scan = (dir, depth) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { if (f.name === 'node_modules' || f.name === 'data' || f.name === 'knowledge' || f.name === 'analysis' || f.name === 'scripts') continue; const p = path.join(dir, f.name); if (f.isDirectory()) { if (depth < 6) scan(p, depth + 1); } else if (/\.(js|mjs|html)$/.test(f.name) && /build_ci_warn_sample|weather_alerts\.sample/.test(fs.readFileSync(p, 'utf8'))) hits.push(path.relative(REPO, p)); } };
    scan(path.join(REPO, 'local_server'), 0); scan(path.join(REPO, 'client'), 0);
    ok('서버(services·routes·server·scheduler 등)·앱(client) 코드에 견본·넣기 도구를 부르는 곳 0', hits.length === 0, hits);
}

console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
