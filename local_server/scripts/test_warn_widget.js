/**
 * ============================================================================
 * 파일명: local_server/scripts/test_warn_widget.js
 * 역할  : 홈 화면 「전국 특보현황」 위젯 검사 — ① 바뀜 신호(지문·보내는 때) ② 건수(자동 표시는 방문으로 세지 않음)
 *         ③ 서버·지도 화면·안드로이드가 서로 부르는 이름이 맞는지
 * [연계]
 *  - 사용하는 파일 : services/warn_widget_signal.js · routes/usage.js · client/warn_widget.html · client/js/warn-widget/ ·
 *                    android …/warnwidget/ · res/layout/warn_widget*.xml
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 해당 없음(단독 실행: node local_server/scripts/test_warn_widget.js)
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (got === undefined ? '' : '\n  ↓ 실제: ' + JSON.stringify(got))); } };

const { createSignal } = require('../services/warn_widget_signal');
const tree = (cur, up) => ({ previous: {}, current: { '남해': { '부산앞바다': { current: cur || null, upcoming: up || null } } } });
const ADV = { wrnTp: '풍랑', wrnLvl: '주의보', tmEf: '2026-01-02 03:00', tmCc: '2026-01-03 03:00' };

(async () => {
    console.log('① 바뀜 신호');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'warn-widget-')), file = path.join(dir, 'weather_alerts.json');
    const put = (t) => fs.writeFileSync(file, JSON.stringify(t));
    let clock = null, land = { fresh: true, zones: [] }, blocked = false, sendFails = false;
    const sent = [];
    const make = () => createSignal({ dir, now: () => clock || Date.now(), gale: () => land, buoys: () => ({ 22101: [1.7, 8.2] }), blocked: () => blocked, send: async (m) => { if (sendFails) throw new Error('x'); sent.push(m); } });
    let s = make();
    put(tree(ADV));
    check('처음 켠 회차는 기준만 적고 보내지 않는다', await s.tick() === 'baseline' && sent.length === 0);
    check('그대로면 보내지 않는다', await s.tick() === 'same' && sent.length === 0);
    const sig0 = s.state().sig;
    put(tree(Object.assign({}, ADV, { wrnLvl: '경보' })));
    check('주의보 → 경보면 한 번 보낸다', await s.tick() === 'sent' && sent.length === 1 && s.state().sig !== sig0);
    check('소리 없는 신호다(알림 칸 없음) · 주제로 보낸다', !sent[0].notification && sent[0].topic === 'warn_widget' && sent[0].data.type === 'warn_widget', sent[0]);
    s = make();
    check('서버를 다시 켜도 같은 상황을 또 보내지 않는다', await s.tick() === 'same');
    put(tree(Object.assign({}, ADV, { wrnLvl: '경보', tmCc: '2026-01-04 03:00' })));
    check('해제 예정이 바뀌어도 보낸다(구역을 누르면 나오는 시각)', await s.tick() === 'sent');
    land = { fresh: true, zones: [{ id: 'L1', kind: '강풍', level: '주의보', upcoming: false }] };
    check('육지 강풍이 생겨도 보낸다', await s.tick() === 'sent');
    put(tree(null)); land = { fresh: true, zones: [] }; sendFails = true;
    let threw = false; try { await s.tick(); } catch (_) { threw = true; }
    sendFails = false;
    check('못 보냈으면 다음 분에 다시 보낸다', threw && await s.tick() === 'sent');
    put(tree(ADV)); blocked = true;
    check('점검 중에는 미뤘다가', await s.tick() === 'blocked');
    blocked = false;
    check('점검이 끝나면 보낸다', await s.tick() === 'sent');
    check('부이 파고를 함께 준다(지도를 다시 그리는 지문에는 넣지 않는다)', s.state().buoys['22101'][0] === 1.7 && !/buoy/.test(/function signature[\s\S]*?\n}/.exec(read('local_server/services/warn_widget_signal.js'))[0]));
    clock = Date.now() + 11 * 60 * 1000;
    check('특보현황이 10분 넘게 안 쓰였으면 fresh:false', s.state().fresh === false && await s.tick() === 'stale');
    clock = null; land = { fresh: false, zones: [] };
    check('육지 특보를 못 받는 중에도 fresh:false', s.state().fresh === false);
    fs.rmSync(dir, { recursive: true, force: true });

    console.log('② 건수');
    const da = require('../services/device_activity'), uq = require('../services/usage_queue');
    const calls = { touch: [], hours: [], usage: [] };
    da.init = uq.init = () => {}; require('../services/app_events').init = () => {};
    da.touch = (p) => { calls.touch.push(p.deviceId); return true; };
    da.peek = (id) => (id === 'dev_known' ? {} : null);
    da.bumpFeatureHours = (p) => calls.hours.push(p.features);
    uq.applyUsageMany = (p) => calls.usage.push([p.deviceId, p.features]);
    const layer = require('../routes/usage').stack.find((l) => l.route && l.route.path === '/api/usage');
    const post = (body) => layer.route.stack[0].handle({ body }, { json() {} });
    post({ deviceId: 'dev_known', feature: 'widget.warn_update' });
    check('위젯이 저절로 바뀐 것은 1건으로 세되 방문·시간대에는 적지 않는다', JSON.stringify(calls) === JSON.stringify({ touch: [], hours: [], usage: [['dev_known', ['widget.warn_update']]] }), calls);
    post({ deviceId: 'dev_made_up', feature: 'widget.warn_update' });
    check('처음 보는 번호는 anonymous 로 센다', calls.usage[1][0] === 'anonymous');
    post({ deviceId: 'dev_known', feature: 'widget.warn_zone' });
    check('사람이 누른 것은 종전대로 방문으로도 센다', calls.touch.length === 1 && calls.hours.length === 1);

    console.log('③ 이름 맞춤');
    const html = read('client/warn_widget.html'), index = read('client/index2.html'), run = read('client/js/warn-widget/warn_widget_run.js');
    const J = 'android/app/src/main/java/com/seagnal/app/warnwidget/', job = read(J + 'WarnWidgetJob.java'), map = read(J + 'WarnWidgetMapActivity.java'), prov = read(J + 'WarnWidgetProvider.java');
    [...html.matchAll(/(?:src|href)="\/?([^"?]+\.(?:js|css))(\?v=[^"]+)?"/g)].forEach((m) => {
        check('파일 있음: ' + m[1], fs.existsSync(path.join(ROOT, 'client', m[1])));
        const inApp = index.match(new RegExp(m[1].replace(/[.]/g, '\\.') + '(\\?v=[^"]+)?"'));
        if (inApp) check('앱 화면과 같은 판(?v=): ' + m[1], (inApp[1] || '') === (m[2] || ''), [inApp[1], m[2]]);
    });
    const bridge = (src) => [...src.matchAll(/@JavascriptInterface public void (\w+)\(/g)].map((m) => m[1]);
    [...new Set([...run.matchAll(/\bapp\.(\w+)\(/g)].map((m) => m[1]))].forEach((f) => check('안드로이드가 받는 함수 있음: ' + f, bridge(job).concat(bridge(map)).includes(f)));
    check('신호 이름이 서버와 휴대폰에서 같다', read('android/app/src/main/java/com/seagnal/app/locationalert/LocationAlertMessagingService.java').includes('"warn_widget".equals') && prov.includes('TOPIC = "warn_widget"'));
    check('서버가 확인 주소를 준다', read('local_server/routes/weather.js').includes("'/api/warn-widget/state'") && job.includes('/api/warn-widget/state'));
    check('매분 신호를 확인한다', read('local_server/scheduler.js').includes("warn_widget_signal').tick()"));
    check('제목 줄 높이가 코드와 모양 파일에서 같다', read('android/app/src/main/res/layout/warn_widget.xml').includes('android:paddingTop="' + /HEAD_DP = (\d+)/.exec(prov)[1] + 'dp"'));
    [1, 2, 4, 8, 16, 32].forEach((n) => check('누름 칸 ' + n, read(`android/app/src/main/res/layout/warn_widget_cell${n}.xml`).includes(`layout_weight="${n}"`)));
    // 배지: 지도와 같은 색·무늬인가 — 앱의 색 값(ocean_warn_active1.js)을 그대로 읽어 그리는지 그리기 명령으로 확인한다
    const vm = require('vm'), cmds = [];
    const g2 = new Proxy({ measureText: (t) => ({ width: t.length * 13 }) }, { get: (o, k) => (k in o ? o[k] : (...a) => { cmds.push([k, ...a]); }), set: (o, k, v) => { cmds.push([k, v]); return true; } });
    const els = {};
    const doc = { readyState: 'loading', addEventListener() {}, getElementById: (id) => (els[id] = els[id] || { addEventListener() {}, classList: { add() {}, remove() {} } }), querySelector: () => null, createElement: () => ({ getContext: () => g2, toDataURL: () => 'data:image/png;base64,AA==' }) };
    const win = { document: doc, addEventListener() {}, devicePixelRatio: 2, console, setTimeout() {}, clearTimeout() {}, WarnWidget: { picture: null, zones: [], map: { on() {} } }, trackUsage() {}, SeagnalWarnWidget: {}, fetch: () => new Promise(() => {}) };
    win.window = win; vm.createContext(win);
    vm.runInContext(read('client/js/ocean-map/warnings/ocean_warn_active1.js'), win);
    const stripes = [], dots = [];
    win.OceanWarnActive._stripeFillPattern = (a, b) => { stripes.push([a, b]); return 'S'; };
    win.OceanWarnActive._dotFillPattern = (a) => { dots.push(a); return 'D'; };
    vm.runInContext(run, win);
    const K = win.OceanWarnActive._const;
    ['wave', 'typhoon', 'gale'].forEach((k, i) => {
        const pal = K.ALERT_COLORS[k], land = k === 'gale', name = ['풍랑', '태풍', '강풍'][i];
        const draw = (stage) => { cmds.length = stripes.length = dots.length = 0; return win.WarnWidget.badge(k, stage, '', land).text; };
        const did = (c, v) => cmds.some((x) => x[0] === c && x[1] === v);
        check(name + '주의보 배지: 붙여 쓰고 지도의 주의보 색', draw('주의보') === name + '주의보' && did('fillStyle', `rgba(${pal.rgb},${K.STAGE_FILL_ALPHA['주의보']})`) && !stripes.length);
        check(name + '경보 배지: 지도의 빗금·짙은 테두리', draw('경보') === name + '경보' && stripes[0][1] === pal.stripe && did('strokeStyle', `rgb(${pal.dark})`));
        check(name + '예비 배지: 점선, 점무늬는 바다만', draw('upcoming') === name + '예비' && cmds.some((x) => x[0] === 'setLineDash' && x[1].length === 2) && dots.length === (land ? 0 : 1));
    });
    const w = (t, l) => ({ warnType: t, level: l }), ch = win.WarnWidget.isChange;
    check('「다가오는 특보」 = 격상·격하·종류 바뀜이 발표된 것', ch(w('풍랑', '경보'), [w('풍랑', '주의보')]) && ch(w('풍랑', '주의보'), [w('풍랑', '경보')]) && ch(w('태풍', '주의보'), [w('풍랑', '경보')]) && ch(w('풍랑', '경보'), [w('태풍', '주의보')]));
    check('예비특보·같은 특보가 다시 내려지는 것·발효 중인 것이 없을 때는 「다가오는 특보」가 아니다', !ch(w('풍랑', '예비'), [w('풍랑', '주의보')]) && !ch(w('태풍', '예비'), [w('풍랑', '주의보')]) && !ch(w('강풍', '주의보'), [w('강풍', '주의보')]) && !ch(w('강풍', '주의보'), []));
    check('지도 창을 열면 저장하라는 안내가 뜨고, 안내의 단추 이름이 실제 단추와 같다', /「저장」/.test(els['ww-guide'].textContent) && />저장<\/button>/.test(html));
    check('지금 특보와 다가오는 특보를 나눠 넘기고 받는다(중간선)', /up: lines\(up\)/.test(run) && prov.includes('optString("up")') && read('android/app/src/main/res/layout/warn_widget.xml').includes('warn_widget_info_up"'));
    const zoneHtml = read('client/warn_widget_zone.html'), zoneJs = read('client/js/warn-widget/warn_widget_zone.js'), zoneAct = read(J + 'WarnWidgetZoneActivity.java');
    [...zoneHtml.matchAll(/(?:src|href)="\/?([^"?]+\.(?:js|css))(\?v=[^"]+)?"/g)].forEach((m) => {
        const inApp = index.match(new RegExp(m[1].replace(/[.]/g, '\\.') + '(\\?v=[^"]+)?"'));
        check('예보 창 파일: ' + m[1], fs.existsSync(path.join(ROOT, 'client', m[1])) && (!inApp || (inApp[1] || '') === (m[2] || '')), [inApp && inApp[1], m[2]]);
    });
    check('구역 정보에 「기상예보」·「윈디로 보기」 단추가 있고 예보 창을 연다', prov.includes('openZone(c, "forecast", sea, "")') && prov.includes('openZone(c, "windy", sea, "")') && prov.includes('/warn_widget_zone.html') && read('android/app/src/main/AndroidManifest.xml').includes('.warnwidget.WarnWidgetZoneActivity'));
    check('예보 창에는 남의 화면(윈디)이 들어가므로 앱 본체 함수를 내주지 않는다', !/\.addJavascriptInterface\(/.test(zoneAct));
    check('팝업이 닫히면 창도 닫힌다', zoneJs.includes("'seagnal-widget://close'") && zoneAct.includes('"seagnal-widget".equals'));
    check('「지도 화면 맞추기」 이름이 단추와 창에서 같다', prov.includes('"지도 화면 맞추기"') && html.includes('<b>지도 화면 맞추기</b>'));
    check('배지 높이가 코드와 모양 파일에서 같다', /BADGE_DP = 18;/.test(prov) && /info_badge"\s+android:layout_width="wrap_content"\s+android:layout_height="18dp"/.test(read('android/app/src/main/res/layout/warn_widget.xml')));
    check('안드로이드가 배지 그림을 받아 붙인다', run.includes('badges: badges') && prov.includes('optJSONArray("badges")') && prov.includes('setImageViewBitmap(spot, badge)') && /spot = under \? R\.id\.warn_widget_info_badge_under : R\.id\.warn_widget_info_badge;/.test(prov));
    check('폭이 370dp 를 넘는 위젯은 글자를 그만큼 더 키우고, 지도 그림도 같은 배율로 그린다', prov.includes('Math.max(1, width(c, id) / 370f)') && !/[^t]font\(this\)/.test(read('android/app/src/main/java/com/seagnal/app/warnwidget/WarnWidgetJob.java')) && !/float (k|big) = font\(c\)/.test(prov));
    check('정보가 열려 있을 때 다른 구역을 누르면 닫히기만 한다(사용자 2026-12-28)', prov.includes('if (WarnWidgetStore.open(c, id)) no = -1;'));
    // 부이 단추: 안드로이드의 칸 수(6)보다 부이가 많은 바다가 생기면 그 부이가 말없이 빠진다
    vm.runInContext(read('client/js/shared/utils/mappings.js') + ';window.BUOYS = BUOY_MAPPING;', win);
    const cells = (prov.match(/R\.id\.warn_widget_buoy\d/g) || []).length, layout = read('android/app/src/main/res/layout/warn_widget.xml');
    check('부이 단추 칸이 모자라지 않는다', cells === 6 && (layout.match(/@\+id\/warn_widget_buoy\d/g) || []).length === cells && Object.values(win.BUOYS).every((b) => b.length <= cells), cells);
    const busan = win.WarnWidget.buoys('부산앞바다').map((b) => b.name);
    check('같은 이름의 부이와 등표를 가려 적는다', new Set(busan).size === busan.length && busan.includes('오륙도 등표'), busan);
    check('부이가 없는 바다·육지는 빈 목록', win.WarnWidget.buoys('').length === 0 && win.WarnWidget.buoys('동해남부남쪽바깥먼바다').length === 0);
    check('값이 없는 부이는 「값 없음」 대신 이름만 빨갛게', !prov.includes('"값 없음"') && prov.includes('none ? name : name + "\\n"') && prov.includes('0xFFFF6B6B'));
    const mapJs = read('client/js/warn-widget/warn_widget_map.js');
    check('배경은 앱의 「기본맵」이고 한 번 받은 조각은 휴대폰에 둔다', /const KHOA_LAYER_A\s+= '(\w+)'/.exec(read('client/js/ocean-map/map/ocean_map.js'))[1] === /oceanCreateKhoaLayer\('(\w+)'\)/.exec(mapJs)[1] && mapJs.includes("indexedDB.open('seagnal_widget_map'"));
    check('위젯의 빈 자리도 누름을 받는다(비면 홈 화면 앱이 우리 앱을 연다)', prov.includes('setOnClickPendingIntent(android.R.id.background'));
    // 기다리는 곳마다 앱의 물결 고리 — 글만 있거나 빈 화면이 남지 않게
    const mapHtml = read('client/warn_widget.html'), spin = (h) => h.includes('css/spinner.css') && h.includes('class="sg-spinner"');
    check('지도 창·부이 창·윈디·창이 뜰 때 모두 물결 고리', spin(mapHtml) && spin(zoneHtml) && /wz-windy[\s\S]*sg-spinner/.test(zoneJs)
        && read('client/js/warn-widget/warn_widget_run.js').includes("$('ww-busy').hidden = true")
        && ['map', 'zone'].every((n) => read(`android/app/src/main/res/layout/warn_widget_${n}.xml`).includes('@drawable/warn_widget_spin')));
    check('부이 창은 네모 칸, 그림 기호를 창을 열기 전에 준비한다', zoneHtml.includes('repeat(3, minmax(0, 1fr))') && zoneJs.indexOf('var ICON') > 0 && zoneJs.indexOf('var ICON') < zoneJs.indexOf('return buoyWindow('));
    const wcss = read('client/css/warn_widget.css'), flat = 'linear-gradient(#4b5f8c, #364770)';
    const sizeCalls = Object.fromEntries(['width', 'zoom', 'headScale', 'headDp', 'mapSize'].map((n) => [n, new RegExp(`static \\S+ ${n}\\(Context c, int id\\) \\{([\\s\\S]*?)\\}\\n`).exec(prov)[1]]));
    sizeCalls.font = /static float font\(Context c, int id\) \{(.*)\}\n/.exec(prov)[1];
    const loops = (n, seen = []) => seen.includes(n) || Object.keys(sizeCalls).some((m) => new RegExp(`\\b${m}\\(c, id\\)`).test(sizeCalls[n]) && loops(m, [...seen, n]));
    check('크기·글자 배율 셈이 서로를 끝없이 부르지 않는다(그러면 지도가 영영 안 그려진다)', Object.keys(sizeCalls).every((n) => !loops(n)), Object.keys(sizeCalls).filter((n) => loops(n)));
    check('단추는 모두 한 바탕 — 위젯 다섯(맞추기·새로 고침·닫기·예보·윈디)과 창', (read('android/app/src/main/res/layout/warn_widget.xml').match(/@drawable\/warn_widget_btn_buoy/g) || []).length === 5 && wcss.includes(flat) && zoneHtml.includes(flat) && prov.includes('Math.max(h - headDp(c, id), 80)'));
    // XML 주석 안의 「--」 하나로 안드로이드 빌드가 통째로 멈춘다(2026-12-28 12번째 시험용 앱)
    const res = path.join(ROOT, 'android/app/src/main/res'), bad = fs.readdirSync(res).flatMap((d) => fs.readdirSync(path.join(res, d)).filter((f) => /^warn_widget.*\.xml$/.test(f)).map((f) => d + '/' + f))
        .filter((f) => (fs.readFileSync(path.join(res, f), 'utf8').match(/<!--[\s\S]*?-->/g) || []).some((c) => c.slice(4, -3).includes('--')));
    check('안드로이드 화면 파일의 주석에 「--」가 없다', bad.length === 0, bad);
    check('부이 단추가 관측 창을 연다', prov.includes('openZone(c, "buoy", sea, b.optString("id"))') && zoneJs.includes("show === 'buoy'") && zoneHtml.includes('id="wz-buoy"'));
    // 관심해역 → 첫 지도
    const sync = read('client/js/warn-widget/warn_widget_sync.js'), cap = read('client/capacitor-plugins.js'), handed = (saved) => {
        const got = [], sizes = got.sizes = [], fire = {}, box = { console, JSON, document: { documentElement: { getAttribute: (k) => (k === 'data-font-size' ? 'large' : null) }, visibilityState: 'hidden', addEventListener: (k, f) => { fire[k] = f; } }, localStorage: { getItem: () => JSON.stringify(saved) } };
        box.window = { addEventListener: (k, f) => { fire[k] = f; }, Capacitor: { Plugins: { SeagnalWarnWidget: { font: (o) => { sizes.push(o.size); return Promise.resolve(); }, zones: (o) => { got.push(o.names); return Promise.resolve(); } } } } };
        vm.createContext(box);
        vm.runInContext(/function selectedPushZones[\s\S]*?\n}\n/.exec(cap)[0] + 'window.SeagnalPushZones = { selected: selectedPushZones };' + sync, box);
        fire.load(); fire.visibilitychange();
        return got;
    };
    const every = Object.fromEntries([...read('client/js/core/config.js').split('const SUB_REGION_ZONES')[1].split('};')[0].matchAll(/'([^']+먼?(?:앞|먼)바다)'/g)].map((m) => [m[1], false]));
    check('고른 관심해역만 넘긴다(열 때·나갈 때)', JSON.stringify(handed({ ...every, 제주도남부앞바다: true, 제주도서부앞바다: true })) === JSON.stringify(Array(2).fill('제주도남부앞바다,제주도서부앞바다')), handed({ ...every, 제주도남부앞바다: true, 제주도서부앞바다: true }));
    check('안 고른 폰·다 끈 폰은 전국', handed({})[0] === '' && handed(every)[0] === '', [handed({}), handed(every)]);
    check('앱의 글자 크기를 넘긴다', handed({}).sizes.join() === 'large,large');
    const fm = /const FontSizeManager = [\s\S]*?\n};/.exec(read('client/js/core/app_init.js'))[0], got = [];
    [[340, 'medium'], [384, 'small'], [411, 'large'], [480, 'medium']].forEach(([w, f]) => {
        const el = { style: {}, setAttribute() {} }, px = vm.runInNewContext(fm + ';FontSizeManager.apply(F);window.MapFont.last', { F: f, console: { log() {} }, window: { innerWidth: w, MapFont: { set(v) { this.last = v; } } }, document: { documentElement: el } });
        const base = w < 360 ? 13 : w < 400 ? 14 : w < 431 ? 15 : 16, off = { small: 0, medium: 2, large: 4 }[f];
        got.push(el.style.fontSize === base + off + 'px' && px === (base + off) / base);
    });
    check('글자 배율을 앱과 같게 셈한다', got.every(Boolean) && prov.includes('w < 360 ? 13 : w < 400 ? 14 : w < 431 ? 15 : 16') && prov.includes('"small".equals(f) ? 0 : "large".equals(f) ? 4 : 2'), got);
    check('관심해역을 받는 길이 이어져 있다', index.includes('js/warn-widget/warn_widget_sync.js') && read('android/app/src/main/java/com/seagnal/app/MainActivity.java').includes('WarnWidgetPlugin.class') && read(J + 'WarnWidgetPlugin.java').includes('name = "SeagnalWarnWidget"'));
    check('저장한 화면이 관심해역보다 먼저, 관심해역이 바뀌면 다시 그린다', run.includes('if (!W.view && !W.fitted) W.show(W.interest());') && job.includes('(view.isEmpty() ? WarnWidgetStore.zones(this) : view)'));
    const info = (d) => read(`android/app/src/main/res/${d}/warn_widget_info.xml`).replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ');
    check('크기 규칙 두 벌은 minWidth 와 처음 높이만 다르다(12 이상은 가로 전체 × 6칸)', info('xml').replace('minWidth="300dp"', 'minWidth="340dp"').replace('minHeight="215dp"', 'minHeight="330dp"').replace('targetCellHeight="4"', 'targetCellHeight="6"') === info('xml-v31') && info('xml').includes('minWidth="300dp"'));
    check('놓은 뒤 세로로 늘이는 데 한도를 두지 않는다', ['xml', 'xml-v31'].every((d) => !info(d).includes('maxResize') && info(d).includes('horizontal|vertical')));
    check('놓음·지움·크기 바뀜을 위젯 통계에 알린다', (prov.match(/ changed\(c\);/g) || []).length === 3 && prov.includes('"com.seagnal.app.WIDGET_CHANGED"'));
    check('누름 칸은 32칸을 넘지 않는다(가장 넓은 칸 모양이 32)', run.includes('Math.min(32,'));

    console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); console.log(`\n결과: ${pass} PASS / ${fail + 1} FAIL`); process.exit(1); });
