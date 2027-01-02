#!/usr/bin/env node
'use strict';
/**
 * ============================================================================
 * 파일명: local_server/scripts/build_ci_warn_sample.js
 * 역할  : 깃허브 자동 검사(CI)의 검사용 서버가 쓸 **견본 특보 파일**을 만들고(기본), 검사용 서버 자리에 넣는다(--install).
 *         견본은 지어낸 것이 아니라 저장소에 보관된 **실제 통보문**을 지금의 통보문 계산기에 넣어 나온 특보 나무다.
 * 왜    : 통보문을 받으려면 방재기상플랫폼 접속 정보가 필요한데 CI 에는 없다. MMIS 수집을 걷어낸 뒤(2027-01-02) CI 는 특보가 하나도 없는
 *         빈 화면으로 앱을 돌렸다 — 누가 특보 화면을 깨뜨려도 자동 검사가 못 잡는다. 접속 정보를 깃허브에 넣는 대신 견본 파일을 쓴다.
 *         사용자 2027-01-02 「5번 추천대로」(추천 = 견본 특보 파일을 저장소에 두고 검사 서버를 켜기 전에 복사, 앱 동작은 그대로).
 * 사용  : node local_server/scripts/build_ci_warn_sample.js              견본을 다시 만들어 scripts/refactor/fixtures/ 에 쓴다
 *         node local_server/scripts/build_ci_warn_sample.js --install    견본을 local_server/data/weather_alerts.json 자리에 넣는다
 *                                                                        ⚠그 자리에 파일이 **이미 있으면 아무것도 하지 않는다**(진짜 특보 파일을 덮어쓰지 않는다)
 * 고른 순간: 2026-10-25 11:06(한국 시각) — 부산청 제10-26호(변경) 입력 5분 뒤. 보관 자료의 「변경 발표 뒤 발효 전」 468순간 가운데
 *         발효 중 19(경보 5·태풍 2) · 발효 전 변경 1 · 특보 위 예비 1 · 예비 2 · 자식 해역 11 이 한꺼번에 있는 하나뿐인 순간이다.
 * [연계] 사용하는 파일 : analysis/bulletin_survey/raw/<달>/*.json(보관된 실제 통보문) · services/bulletin_status.js(compute — 읽기만)
 *        만드는 파일   : scripts/refactor/fixtures/weather_alerts.sample.json
 *        호출처        : .github/workflows/verify-all-gate.yml(서버 켜기 전 --install) · scripts/test_ci_warn_sample.js(견본 = 다시 계산한 것)
 *        읽는 쪽       : routes/weather.js GET /api/weather-alerts → 앱 첫 화면 특보 카드 · scripts/refactor/simulate.js(특보 시나리오)
 * [로드 순서] 서버·앱이 부르지 않는다(검사 전용 도구).
 * ============================================================================
 */
const fs = require('fs'), path = require('path');
const RAW = path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'raw');
const OUT = path.join(__dirname, '..', '..', 'scripts', 'refactor', 'fixtures', 'weather_alerts.sample.json');
const DEST = path.join(__dirname, '..', 'data', 'weather_alerts.json');
const AT = '2026-10-25 11:06', DAYS = 10;   // 운영 관찰기가 통보문을 들고 있는 기간(10일 — analysis/bulletin_survey/replay_status.js 와 같다)
const KST = (s) => Date.parse(String(s).slice(0, 19).replace(' ', 'T') + '+09:00');

/**
 * 보관된 실제 통보문으로 그 순간의 특보 나무를 계산해 특보 파일 꼴로 돌려준다(쓰지 않는다).
 * 예: build() → { _about:{at:'2026-10-25 11:06', bulletins:○○○, …}, updatedAt:'…', previous:{동해:…}, current:{동해:…} }
 * @returns {object} weather_alerts.json 과 같은 꼴 + _about(출처 설명 — 읽는 쪽은 모르는 칸을 무시한다)
 * [연계] ← 직접 실행 · test_ci_warn_sample.js / → bulletin_status.compute(통보문 계산기를 고치지 않고 부르기만 한다)
 */
function build() {
    const S = require('../services/bulletin_status'), at = KST(AT + ':00'), list = [];
    for (const ym of fs.readdirSync(RAW).sort()) for (const f of fs.readdirSync(path.join(RAW, ym)).sort()) {
        const d = JSON.parse(fs.readFileSync(path.join(RAW, ym, f), 'utf8'));
        for (const it of Object.values(d.items || {})) if (it.result && it.result.tmIn) { const ms = KST(it.result.tmIn); if (ms <= at && ms > at - DAYS * 86400e3) list.push({ office: d.officeName, rpt: it.rpt, result: it.result, ms }); }
    }
    list.sort((a, b) => a.ms - b.ms);
    const tree = S.compute(list, at).tree;
    return {
        _about: { what: 'CI 검사용 견본 특보 파일 — 보관된 실제 통보문을 통보문 계산기에 넣어 나온 나무(지어낸 값 없음)', at: AT, days: DAYS, bulletins: list.length, builder: 'local_server/scripts/build_ci_warn_sample.js' },
        updatedAt: new Date(at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }),
        lastReportId: null, processedReportIds: [], pendingRetries: {}, oneTimeBulletinWindowOverride: null,
        previous: tree, current: tree,
    };
}
/** 파일에 적는 글자. 예: text({a:1}) → '{\n "a": 1\n}\n'. @param {object} t @returns {string} [연계] ← 직접 실행 */
const text = (t) => JSON.stringify(t, null, 1) + '\n';
/**
 * 견본을 검사용 서버의 특보 파일 자리에 넣는다. 그 자리에 파일이 있으면 손대지 않는다(없으면: 진짜 특보 파일을 견본으로 덮어쓰는 사고가 난다).
 *   운영 서버(Fly — 환경 값 FLY_ALLOC_ID 가 있다)에서는 넣지 않는다(없으면: 이 도구와 견본은 운영 이미지에도 들어가므로, 특보 파일이 아직 없는 운영 서버에서
 *   실수로 돌리면 2026-10-25 의 옛 특보 19곳이 진짜처럼 보인다 — 독립 검토 2027-01-02).
 * 예: install() → { installed:true, dest:'…/data/weather_alerts.json' } · 이미 있으면 { installed:false, why:'이미 있음' }
 * @param {string} [dest] - 넣을 자리(기본 local_server/data/weather_alerts.json) @param {string} [src] - 견본 파일 @param {object} [env] - 환경 값(기본 process.env)
 * @returns {{installed:boolean, dest:string, why?:string}} [연계] ← verify-all-gate.yml(서버 켜기 전) · test_ci_warn_sample.js
 */
function install(dest = DEST, src = OUT, env = process.env) {
    if (env.FLY_ALLOC_ID) return { installed: false, dest, why: '운영 서버(Fly)에서는 넣지 않는다' };
    if (fs.existsSync(dest)) return { installed: false, dest, why: '이미 있음' };
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
    return { installed: true, dest };
}

if (require.main === module) {
    if (process.argv.includes('--install')) {
        const r = install();
        console.log(r.installed ? '[견본 특보] 넣었다 → ' + r.dest : '[견본 특보] ' + r.why + ' — 손대지 않았다(' + r.dest + ')');
    } else {
        const t = build();
        fs.mkdirSync(path.dirname(OUT), { recursive: true });
        fs.writeFileSync(OUT, text(t));
        console.log('[견본 특보] ' + OUT + ' — ' + AT + ' · 통보문 ' + t._about.bulletins + '건');
    }
}
module.exports = { build, install, text, OUT, DEST, AT, DAYS };
