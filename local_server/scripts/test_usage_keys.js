/**
 * ============================================================================
 * 파일명: local_server/scripts/test_usage_keys.js
 * 역할  : 사용량 통계 회귀 검사 — ①앱이 세는 모든 기능 키에 한글 이름표가 있는가
 *         ②"프로그램 클릭 동안 세지 않기"(withUsageSuppressed)가 실제로 동작하는가.
 *         ③연안 안전 브리핑('briefing.*')·위험예측('risk.*') 키가 발신되고 이름표가 각 묶음 앞말로 시작하는가(2026-10-18).
 *         실제 클릭으로 몇 건이 가는지는 test_usage_briefing_risk_ui.js(Playwright)가 잰다.
 *         새 버튼에 trackUsage 를 달고 이름표를 빼먹으면 여기서 잡힌다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : client/js/shared/utils/usage_keys.js(이름표) · client/js/shared/utils/utils.js
 *                    (trackUsage/withUsageSuppressed 를 가짜 브라우저 환경에 올려 검사)
 *  - 서버 API      : 없음
 *  - 마크업        : client/index2.html (배경지도 data-basemap 값 → 'ocean.basemap.*' 키)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh 의 SUITES
 * [로드 순서] 해당 없음(단독 실행: node local_server/scripts/test_usage_keys.js)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const LABELS = require(path.join(ROOT, 'client/js/shared/utils/usage_keys.js'));

let pass = 0, fail = 0;
function check(ok, msg) {
    if (ok) { pass++; console.log('  ✅ ' + msg); }
    else { fail++; console.log('  ❌ ' + msg); }
}

/** client/js 아래 .js 파일 목록(관리자 화면은 세는 쪽이 아니라 보여주는 쪽이라 제외). */
function listClientJs(dir, out) {
    fs.readdirSync(dir).forEach(name => {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) { if (name !== 'admin') listClientJs(p, out); }
        else if (name.endsWith('.js') && name !== 'usage_keys.js') out.push(p);   // 이름표 자신은 발신처가 아니다
    });
    return out;
}

// ── ① 발신 키 ⊂ 이름표 ──────────────────────────────────────────────
// trackUsage 를 부르는 파일 안의 '접두어.키' 꼴 문자열 리터럴을 전부 모은다.
//   (오버레이·천기 레이어처럼 변수로 넘기는 키도 결국 같은 파일 안에 리터럴로 있다)
const KEY_RE = /'((?:main|buoy|chart|ocean|shrt|sheet|life|safety|briefing|risk|menu|hub|chat|settings|tab)\.[A-Za-z0-9_.가-힣]+)'/g;   // briefing·risk = 2026-10-18 연안 안전 브리핑·위험예측 묶음
const emitted = new Map(); // key -> 첫 발견 파일
listClientJs(path.join(ROOT, 'client/js'), []).forEach(f => {
    const src = fs.readFileSync(f, 'utf8');
    if (src.indexOf('trackUsage') === -1) return;
    let m;
    while ((m = KEY_RE.exec(src))) {
        if (m[1].endsWith('.')) continue;                 // 'ocean.basemap.' + bm 같은 접두어
        if (!emitted.has(m[1])) emitted.set(m[1], path.relative(ROOT, f));
    }
});
// 배경지도 키는 index2.html 의 data-basemap 값에서 동적으로 만들어진다.
const html = fs.readFileSync(path.join(ROOT, 'client/index2.html'), 'utf8');
new Set(html.match(/data-basemap="([a-z]+)"/g).map(s => s.match(/"([a-z]+)"/)[1]))
    .forEach(bm => emitted.set('ocean.basemap.' + bm, 'client/index2.html'));

console.log('① 발신 키 ' + emitted.size + '개 — 이름표 ' + Object.keys(LABELS).length + '개');
check(emitted.size >= 50, '발신 키를 50개 이상 찾았다(수집 자체가 깨지지 않았다)');
emitted.forEach((file, key) => {
    check(typeof LABELS[key] === 'string' && LABELS[key].trim() !== '',
        '이름표 있음: ' + key + '  (' + file + ')');
});

// ── 사용자 확정 규칙(2026-09-10)의 키가 실제로 발신되는가 ──
[
    'safety.mudflat', 'safety.terrain', 'safety.terrain.marker',
    'ocean.accident_info', 'safety.accident.zone', 'safety.accident.marker',
    'safety.ban_zone', 'safety.ban_zone.area',
    'safety.navwarn', 'safety.navwarn.date', 'safety.navwarn.zone',
    'safety.vts', 'safety.vts.zone', 'safety.seaway', 'safety.seaway.zone', 'ocean.cctv_open'
].forEach(k => check(emitted.has(k), '해양안전 집계 키 발신처 있음: ' + k));

// ── 사용자 확정 규칙(2026-10-18)의 키 — 연안 안전 브리핑·위험예측은 따로 묶는다(이름표 앞말로 구분) ──
[
    'briefing.open', 'briefing.haegu_map', 'briefing.warn_popup', 'briefing.rocks_map',
    'risk.on', 'risk.layer.coast', 'risk.layer.sea', 'risk.marine_mode.congestion', 'risk.marine_mode.risk',
    'risk.sheet.sea', 'risk.sheet.coast',
    'risk.goto_sea_from_briefing', 'risk.goto_coast_from_briefing', 'risk.ships_map_from_briefing', 'risk.busiest_map_from_briefing',
    'risk.spot_map_from_briefing', 'risk.basis_map_from_briefing', 'risk.hazard_map_from_briefing',
    'risk.sheet.sea_from_briefing', 'risk.sheet.coast_from_briefing'
].forEach(k => check(emitted.has(k), '브리핑·위험예측 집계 키 발신처 있음: ' + k));
Object.keys(LABELS).filter(k => /^briefing\./.test(k)).forEach(k =>
    check(/^연안 안전 브리핑 · /.test(LABELS[k]), '「연안 안전 브리핑」 묶음 이름표: ' + k + ' → ' + LABELS[k]));
Object.keys(LABELS).filter(k => /^risk\./.test(k)).forEach(k =>
    check(/^위험예측 · /.test(LABELS[k]), '「위험예측」 묶음 이름표: ' + k + ' → ' + LABELS[k]));

// ── 사용자 확정(2026-11-23) — 이름표 꼴 「묶음 · 기능 · 한 일」, 영문·줄임말 없음, 새 메뉴 화면의 새 기준 ──
const GROUPS = LABELS.__groups;
check(Array.isArray(GROUPS) && GROUPS.length >= 10, '묶음 순서(__groups)가 있다: ' + (GROUPS || []).length + '개');
check(Object.keys(LABELS).indexOf('__groups') === -1, '묶음 순서는 이름표 목록(Object.keys)에 섞이지 않는다');
Object.keys(LABELS).forEach(k => {
    const parts = LABELS[k].split(' · ');
    check(GROUPS.indexOf(parts[0]) !== -1 && parts.length >= 2 && parts.every(x => x.trim() !== ''), '이름표가 「묶음 · …」 꼴이고 묶음이 목록에 있다: ' + k + ' → ' + LABELS[k]);
    check(!/[A-Za-z]{2,}/.test(LABELS[k].replace(/CCTV|AI/g, '')), '이름표에 영문이 섞이지 않았다: ' + k + ' → ' + LABELS[k]);
});
['menu.open', 'menu.fav_add', 'ocean.buoy', 'ocean.marine_zone', 'ocean.cctv', 'ocean.warn_zone', 'shrt.rain_type',
    'safety.accident.ship', 'safety.accident.person', 'safety.accident.stats', 'hub.news', 'hub.notice', 'hub.fishcond', 'chat.open', 'settings.open'
].forEach(k => check(emitted.has(k), '새 메뉴 화면·새 기능 집계 키 발신처 있음: ' + k));
// 운영 기록에 이름표 없이 영문 키로 보이던 것(2026-11-23 운영 통계에서 확인) — 이름이 있다
['life.mudflat.region', 'ocean.hazard_rocks'].forEach(k => check(typeof LABELS[k] === 'string', '옛 기록 키에도 이름표가 있다: ' + k));

// 관리자 화면의 묶음별 모으기(admin_collect.js _usageGroupedRows) — 묶음 제목 줄(값 null) 아래 그 묶음 기능이 많은 순으로
(function () {
    const src = fs.readFileSync(path.join(ROOT, 'client/js/admin/admin_collect.js'), 'utf8');
    const grab = name => { const i = src.indexOf('function ' + name + '('); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); } return ''; };
    const box = { USAGE_FEATURE_LABELS: LABELS };
    vm.createContext(box);
    vm.runInContext(grab('usageFeatureGroup') + grab('usageFeatureShort') + grab('_usageGroupedRows'), box);
    const r = box._usageGroupedRows([{ key: 'life.fishing.tab', count: 9 }, { key: 'ocean.wind', count: 7 }, { key: 'ocean.wave', count: 5 }, { key: 'zzz.unknown', count: 1 }]   /* 화면이 넘기는 것처럼 건수 내림차순 */);
    check(JSON.stringify(r.labels) === JSON.stringify(['■ 해양기상정보 — 합계 12건', '풍향·풍속 · 켬', '파고·파향 · 켬', '■ 해양생활지수 — 합계 9건', '바다낚시 · 화면 열기', '■ 이름표 없음 — 합계 1건', 'zzz.unknown'])
        && JSON.stringify(r.values) === JSON.stringify([null, 7, 5, null, 9, null, 1]),
        '관리자 막대: 묶음 순서대로 제목 줄 + 그 묶음 기능(많은 순) — ' + JSON.stringify(r.labels));
})();

// ── ② withUsageSuppressed 동작 — utils.js 를 가짜 브라우저에 올려 실제로 호출 ──
const sent = [];
const noop = () => {};
const fakeEl = { addEventListener: noop, classList: { add: noop, remove: noop, contains: () => false },
    style: {}, value: '', innerHTML: '', appendChild: noop, querySelector: () => null, querySelectorAll: () => [] };
const win = {
    localStorage: { getItem: () => 'test-device', setItem: noop },
    fetch: (url, opts) => { sent.push(JSON.parse(opts.body)); return Promise.resolve({ ok: true }); },
    document: { createElement: () => Object.assign({}, fakeEl, { set innerHTML(v) { this._v = v; }, get value() { return this._v || ''; } }),
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
        addEventListener: noop, body: fakeEl, documentElement: fakeEl },
    addEventListener: noop, setTimeout, clearTimeout, console, CONFIG: { API_BASE: '' },
    navigator: { userAgent: 'test' }, location: { href: '' }
};
win.window = win;
vm.createContext(win);
try {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'client/js/shared/utils/utils.js'), 'utf8'), win, { filename: 'utils.js' });
    check(typeof win.trackUsage === 'function' && typeof win.withUsageSuppressed === 'function',
        'utils.js 가 trackUsage / withUsageSuppressed 를 정의한다');
    win.trackUsage('safety.vts');
    check(sent.length === 1 && sent[0].feature === 'safety.vts', '일반 호출은 1건 보낸다');
    win.withUsageSuppressed(() => { win.trackUsage('ocean.wind'); win.trackUsageMany(['ocean.wave', 'ocean.current']); });
    check(sent.length === 1, '억제 구간 안의 호출(단건·다건)은 보내지 않는다');
    win.withUsageSuppressed(() => { win.withUsageSuppressed(() => {}); win.trackUsage('ocean.wind'); });
    check(sent.length === 1, '억제 구간이 겹쳐도(중첩) 안쪽이 끝난 뒤 바깥은 계속 억제된다');
    win.trackUsage('ocean.wind');
    check(sent.length === 2, '억제 구간이 끝나면 다시 센다');
} catch (e) {
    check(false, 'utils.js 가짜 브라우저 로드 실패: ' + (e && e.message));
}

console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
