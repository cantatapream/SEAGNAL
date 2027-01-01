/**
 * ============================================================================
 * 파일명: local_server/scripts/test_tide_widget.js
 * 역할  : 안드로이드 홈 화면 「조석 위젯」 — 앱 화면이 넘기는 자료 · [＋] 지도 창 · 위젯의 시각 계산을 시험한다.
 *         (초보자용: 앱 본체는 흉내 낸 것으로 바꿔 끼우고, 화면 쪽은 진짜 브라우저로, 자바 계산은 진짜 자바로 돌린다)
 * ----------------------------------------------------------------------------
 * [무엇을 보나]
 *  ① 앱 화면: ★ 지점의 조석표가 지점 파일과 같은 값으로 넘어간다(0시대·음수 높이 포함) · 물때는 월별 물때 창과, 해·달은 앱 화면과 같다
 *  ② 이미 맞으면 다시 안 넘긴다 · ☆ 를 켜고 끄면 바로 넘어간다 · 웹(앱 본체 없음)에서는 아무 일도 없다
 *  ③ 지도 창에서 고른 것(picked)을 앱 화면이 따라간다 — 넣기·빼기 둘 다
 *  ④ 지도 창: 여러 지점을 골라 한꺼번에 추가·빼기 → 저장·고른 표시·창 닫기 / 저장 실패 → 별표를 되돌리고 알린다 / 앱의 「조석」 스위치 저장값을 안 건드린다
 *  ⑤ 자바 계산: 다음 만조/간조 · 자정 넘김 · 다시 그릴 때 · 낮과 밤 · 한국 날짜(기기 시간대와 무관) · 높이 나누기 · 정조 예측 이어 붙이기 · 해 높이 · 특보 배지 규칙
 *  ⑥ 지점 → 특보구역 표에 모든 지점이 있다
 * [시각 의존] 자료 비교는 고정 날짜로 한다.
 * [연계] → client/js/tide-widget/ · client/tide_widget_pick.html · android/.../tidewidget/TideWidgetDay.java·TideWidgetWarn.java · res/raw/tide_widget_zones.json
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] NODE_PATH=/opt/node-tools/node_modules node local_server/scripts/test_tide_widget.js
 * ============================================================================
 */
'use strict';
const path = require('path'), fs = require('fs'), os = require('os'), assert = require('assert'), express = require('express');
const { execFileSync } = require('child_process');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (e) { try { ({ chromium } = require('playwright')); } catch (e2) { chromium = null; } }
const root = path.join(__dirname, '../..');
let pass = 0, fail = 0;
/** 사례 하나를 돌리고 결과를 찍는다. @param {string} name @param {Function} fn */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, '—', String(e.message).slice(0, 500)); fail++; } }

/** 앱 본체 흉내(TideWidgetStore 와 같은 약속) — 브라우저 안에서 돈다 */
function fakeNative(kind) {
  const N = window.__N = { widgets: 1, points: [], files: {}, picked: {}, saves: 0, done: [], failSave: false };
  const state = () => JSON.stringify({ widgets: N.widgets, order: N.points.map(p => p.id), saved: Object.fromEntries(N.points.map(p => [p.id, N.files[p.id].at])), picked: N.picked });
  const save = (json, app) => { if (N.failSave) return false; const o = JSON.parse(json); if (app && JSON.stringify(o.picked) !== JSON.stringify(N.picked)) return false; N.saves++; Object.assign(N.files, o.data); N.points = o.points; if (app) N.picked = {}; return true; };
  if (kind === 'app') {
    window.Capacitor = { isNativePlatform: () => true, Plugins: { SeagnalTideWidget: { state: async () => ({ json: state() }), save: async o => { if (!save(o.json, true)) throw new Error('x'); }, font: async o => { N.font = o.size; } } } };
  } else window.SeagnalTideWidgetPick = { font: () => 'large', state, save: j => save(j, false), picked: (id, on) => { N.picked[id] = { on, at: Date.now() }; }, ready: () => { N.ready = true; }, done: id => { N.done.push(id); } };
}

(async () => {
  // ⑤ 자바
  await check('⑤ 자바 계산 — 다음 만조/간조·자정·다시 그릴 때·한국 날짜', () => {
    try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); } catch (e) { console.log('   (자바 없음 — 이 문항은 건너뜀)'); return; }
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-'));
    // 해 높이는 앱 화면이 쓰는 SunCalc 와 같아야 한다
    const SC = require(path.join(root, 'client/assets/vendor/suncalc/suncalc.min.js')), sun = [0, 456, 600, 750, 1054, 1300].map(m => m + ':' + SC.getPosition(new Date(Date.UTC(2026, 11, 26, 15, m)), 33.2333, 126.5667).altitude * 180 / Math.PI).join(',');
    // 정조·최강 — 서버 계산과 맞대어 볼 유속들(부산 2026-12-28~29 실제 예측 + 지어낸 물결 300가지, 가운데 빠진 시각 포함)
    const CE = require(path.join(root, 'local_server/services/tidal_current_day.js')).currentEvents;
    const flows = [[.49, .46, .38, .26, .15, .08, .08, .07, .07, .13, .22, .29, .31, .25, .15, .07, .16]];
    for (let n = 0, r = 7; n < 300; n++) flows.push(Array.from({ length: 48 }, (_, i) => { r = (r * 16807) % 2147483647; return i % 17 === n % 40 ? null : Math.round((Math.abs(Math.sin(i / 3.9 + n)) * (n % 9) * .06 + (r % 5) / 100) * 100) / 100; }));
    const cur = flows.map(f => { const e = CE(f.map((v, h) => ({ h, s: v })).filter(q => q.s !== null)); return f.map(v => v === null ? '' : v).join(',') + '=' + e.slack.map(q => [q.h, 's']).concat(e.peak.map(q => [q.h, 'p'])).sort((a, b) => a[0] - b[0]).map(q => q.join('')).join(''); }).join('/');
    // 정조(물 방향이 바뀌는 때)도 서버와 같다 — 방향까지 지어낸 물결 200가지, 가운데 빠진 시각 포함
    const TN = require(path.join(root, 'local_server/services/tidal_current_day.js')).turns, tn = [];
    for (let n = 0, r = 11; n < 200; n++) { const f = Array.from({ length: 72 }, (_, i) => { r = (r * 16807) % 2147483647; const v = Math.sin(i / 1.98 + n) * (n % 7) * .05 + (n % 5 - 2) * .04, w = (r % 9 - 4) / 100; return i % 29 === n % 60 ? null : { h: i, s: Math.round(Math.hypot(v, w) * 100) / 100, d: Math.round(Math.atan2(v, w) * 180 / Math.PI + n * 13) % 360 }; }); tn.push(f.map(p => p ? p.s + ':' + p.d : '').join(',') + '=' + TN(f.filter(Boolean)).join(' ')); }
    fs.writeFileSync(path.join(d, 'turns'), tn.join('/'));
    assert.ok(tn.filter(q => !q.endsWith('=')).length > 100);
    const src = path.join(root, 'android/app/src/main/java/com/seagnal/app/tidewidget/TideWidgetDay.java');
    fs.writeFileSync(path.join(d, 'T.java'), `package com.seagnal.app.tidewidget; import java.util.*;
      public class T { static void eq(Object a, Object b) { if (!a.equals(b)) throw new AssertionError(a + " != " + b); }
      public static void main(String[] x) throws Exception { TimeZone.setDefault(TimeZone.getTimeZone("America/Los_Angeles"));
        List<TideWidgetDay.Event> e = Arrays.asList(new TideWidgetDay.Event(-34, 238, true), new TideWidgetDay.Event(346, -11, false), new TideWidgetDay.Event(748, 299, true), new TideWidgetDay.Event(1126, 74, false), new TideWidgetDay.Event(1455, 232, true));
        long t = 1798339800000L; // 2026-12-27 11:50 KST
        eq(TideWidgetDay.key(t, 0), "20261227"); eq(TideWidgetDay.key(t, 1), "20261228"); eq(TideWidgetDay.key(t, 5), "20270101"); eq(TideWidgetDay.minuteOfDay(t), 710); 
        eq(TideWidgetDay.next(e, 710).min, 748); eq(TideWidgetDay.next(e, 748).min, 1126); eq(TideWidgetDay.next(e, 1200).min, 1455); eq(TideWidgetDay.next(e, 1455) == null, true);
        eq(TideWidgetDay.clock(1455), "00:15"); eq(TideWidgetDay.clock(-34), "23:26"); eq(TideWidgetDay.today(e).size(), 3);
        eq(Math.round(TideWidgetDay.levelAt(e, 346)), -11L); eq(Math.round(TideWidgetDay.levelAt(e, 547)), 144L); eq(Double.isNaN(TideWidgetDay.levelAt(e, 1500)), true);
        eq(TideWidgetDay.nextRefresh(t, e.get(2)), t + 15 * 60000L + 1000L);
        long t2 = t + 30 * 60000L + 20000L; // 12:20:20 → 만조 12:28 직후
        eq(TideWidgetDay.nextRefresh(t2, e.get(2)), t + 38 * 60000L + 1000L);
        long t3 = t + 725 * 60000L; // 23:55 → 자정
        eq(TideWidgetDay.nextRefresh(t3, e.get(4)), t + 730 * 60000L + 1000L);
        eq(TideWidgetDay.nextRefresh(t, e.get(2), 456, 717), t + 7 * 60000L + 1000L); eq(TideWidgetDay.nextRefresh(t, e.get(2), 710, -1), t + 15 * 60000L + 1000L);   // 일몰 직후에도 다시 그린다(낮 → 밤). 지난 것·모르는 것은 무시
        eq(TideWidgetDay.night(t, 710, 1054, 33.2, 126.5), false); eq(TideWidgetDay.night(t, 711, 1054, 33.2, 126.5), true); eq(TideWidgetDay.night(t, 456, 710, 33.2, 126.5), true);   // 일출부터 낮, 일몰부터 밤
        eq(TideWidgetDay.night(t, -1, -1, 33.2, 126.5), false); eq(TideWidgetDay.night(t3, -1, -1, 33.2, 126.5), true);
        eq(TideWidgetDay.about(281) + TideWidgetDay.about(180) + TideWidgetDay.about(100) + TideWidgetDay.about(55) + TideWidgetDay.about(54) + TideWidgetDay.about(10), "약 5시간 후약 3시간 후약 1시간 30분 후약 1시간 후약 50분 후곧");
        // 높이 나누기 — 시안 크기에서 {가운데, 목록}, 어느 높이에서도 넘치지 않는다. 즐겨찾기가 넷 이하면 몇 곳이든 같다
        TideWidgetDay.Room g = TideWidgetDay.room(649, false, false, true, 4), x5 = TideWidgetDay.room(649, false, true, true, 0), g3 = TideWidgetDay.room(379, false, false, false, 4), g2 = TideWidgetDay.room(244, true, false, false, 4);
        eq(g.main + " " + g.list + " " + TideWidgetDay.room(649, false, false, true, 1).main, "203.0 180.0 203.0"); eq(x5.main + " " + x5.list, "204.0 180.0"); eq(g3.main + " " + g3.list, "192.0 0.0"); eq(g2.main + " " + g2.week, "149.0 false");
        for (int h = 150; h < 1000; h++) for (int k = 0; k < 8; k++) for (int o = 0; o < 7; o += 6) { TideWidgetDay.Room r = TideWidgetDay.room(h, k % 2 == 1, k / 2 % 2 == 1, k > 3, o);
          if (r.main < 60 || r.head + (r.week ? 47 : 0) + r.main + r.flow + r.key + (r.speed > 0 ? r.speed + 8 : 0) + r.facts + (r.places ? r.list + 43 : 0) > h) throw new AssertionError("높이가 넘치거나 가운데가 너무 낮음 " + h + " " + k); if (k < 4 && r.places) throw new AssertionError("2칸·3칸에 목록"); }
        eq(TideWidgetDay.font("medium", 317), 1.25f); eq(TideWidgetDay.font("large", 200), 1f); eq(TideWidgetDay.font("large", 505), 1.8f);
        eq(TideWidgetDay.diff(e, e.get(2)), 310); eq(TideWidgetDay.diff(e, e.get(0)) == null, true); eq(Arrays.toString(TideWidgetDay.dayOf(t, 5)), "[5, 1]"); eq(TideWidgetDay.dayNumber(t3 + 5 * 60000L) - TideWidgetDay.dayNumber(t), 1);
        for (String q : x[0].split(",")) { String[] p = q.split(":"); double v = TideWidgetDay.sunAltitude(t, Integer.parseInt(p[0]), 33.2333, 126.5667); if (Math.abs(v - Double.parseDouble(p[1])) > .01) throw new AssertionError("해 높이 " + q + " != " + v); }
        for (String q : x[1].split("/")) { String[] p = q.split("="); String[] n = p[0].split(","); double[] v = new double[n.length]; for (int i = 0; i < v.length; i++) v[i] = n[i].isEmpty() ? Double.NaN : Double.parseDouble(n[i]);
          StringBuilder j = new StringBuilder(); for (double[] o : TideWidgetDay.currents(v)) j.append((int) o[0]).append(o[2] == 0 ? "s" : "p"); eq(j.toString(), p.length > 1 ? p[1] : ""); }   // 정조·최강 고르기가 서버와 같다
        for (String q : new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(x[2]))).split("/")) { String[] p = q.split("=", -1), n = p[0].split(",", -1); double[] v = new double[n.length], dg = new double[n.length]; for (int i = 0; i < v.length; i++) { String[] k = n[i].split(":"); v[i] = n[i].isEmpty() ? Double.NaN : Double.parseDouble(k[0]); dg[i] = n[i].isEmpty() ? Double.NaN : Double.parseDouble(k[1]); }
          StringJoiner j = new StringJoiner(" "); for (int m : TideWidgetDay.turns(v, dg)) j.add("" + m); eq(j.toString(), p[1]); }
        eq(TideWidgetDay.flowWord(67) + TideWidgetDay.flowWord(66) + TideWidgetDay.flowWord(33), "사리 쪽중간조금 쪽");
        warn(t); System.out.println("OK"); }
      static TideWidgetWarn.Warn w(String k, String l, boolean on, String ef) { return new TideWidgetWarn.Warn(k, l, k + "구역", on, "", ef, ""); }
      static TideWidgetWarn.Cell c(TideWidgetWarn.Warn a, TideWidgetWarn.Warn b) { return new TideWidgetWarn.Cell(a, b); }
      static String s(TideWidgetWarn.Result r) { StringBuilder b = new StringBuilder(); for (TideWidgetWarn.Warn q : r.badges) b.append(q.name()).append(' '); b.append('|'); for (TideWidgetWarn.Warn q : r.lines) b.append(q.change ? "→" : "").append(q.name()).append(q.outerOnly ? "*" : "").append(' '); return b.append('|').append(r.unknown).toString(); }
      static void warn(long t) { TideWidgetWarn.Cell no = c(null, null); String at = "2026년 12월 27일 21시 00분", span = "2026년 12월 28일 새벽(00시~06시)";
        eq(s(TideWidgetWarn.result(no, no, true, no, true)), "||");
        eq(s(TideWidgetWarn.result(c(w("풍랑", "주의보", true, at), null), no, true, c(w("강풍", "주의보", false, at), null), true)), "풍랑주의보 강풍예비 |풍랑주의보* 강풍예비 |");       // 앞바다만 특보여도 붙인다
        eq(s(TideWidgetWarn.result(c(w("풍랑", "주의보", true, at), w("풍랑", "경보", false, at)), null, false, no, true)), "풍랑주의보 |풍랑주의보 →풍랑경보 |");                       // 다가오는 특보는 창에만
        eq(s(TideWidgetWarn.result(c(w("풍랑", "경보", true, at), w("태풍", "주의보", false, at)), null, false, null, false)), "풍랑경보 |풍랑경보 →태풍주의보 |");
        eq(s(TideWidgetWarn.result(c(w("풍랑", "예비", false, span), null), null, false, no, true)), "풍랑예비 |풍랑예비 |");
        eq(s(TideWidgetWarn.result(c(w("풍랑", "예비", false, span), null), c(w("풍랑", "주의보", true, at), null), true, no, true)), "풍랑주의보 |풍랑주의보 풍랑예비 |");                // 안쪽이 더 높다
        eq(s(TideWidgetWarn.result(c(w("태풍", "주의보", true, at), null), null, false, c(w("태풍", "경보", true, at), null), true)), "태풍경보 |태풍주의보 태풍경보 |");               // 태풍 배지는 하나, 창은 둘
        eq(s(TideWidgetWarn.result(null, null, false, c(w("강풍", "경보", true, at), null), true)), "강풍경보 |강풍경보 |바다"); eq(s(TideWidgetWarn.result(no, null, true, null, true)), "||바다와 육지"); eq(s(TideWidgetWarn.result(no, null, false, null, false)), "||");
        eq(TideWidgetWarn.when(at, t), "12월 27일(일) 21:00"); eq(TideWidgetWarn.when(span, t), "12월 28일(월) 새벽\\n00시~06시 사이"); eq(TideWidgetWarn.when("29일 오전(09시~12시)", t), "12월 29일(화) 오전\\n09시~12시 사이");
        eq(TideWidgetWarn.when("2일 오전(09시~12시)", t), "1월 2일(토) 오전\\n09시~12시 사이"); eq(TideWidgetWarn.when("2026-12-26 15:00:00.0", t), "12월 26일(토) 15:00"); eq(TideWidgetWarn.when("추후 공지", t), "추후 공지"); eq(TideWidgetWarn.when("", t), "");
        eq(TideWidgetWarn.text(t), "2026년 12월 27일 11시 50분"); eq(TideWidgetWarn.text(0), ""); } }`);
    execFileSync('javac', ['-encoding', 'UTF-8', '-d', d, src, src.replace('Day.java', 'Warn.java'), path.join(d, 'T.java')], { stdio: ['ignore', 'ignore', 'pipe'] });
    assert.ok(String(execFileSync('java', ['-Dfile.encoding=UTF-8', '-cp', d, 'com.seagnal.app.tidewidget.T', sun, cur, path.join(d, 'turns')], { stdio: ['ignore', 'pipe', 'pipe'] })).includes('OK'));
    fs.rmSync(d, { recursive: true });
  });

  await check('⑥ 지점 → 특보구역 표에 모든 조석 지점이 있다(지점이 늘면 표도 다시 만든다)', () => {
    const z = JSON.parse(fs.readFileSync(path.join(root, 'android/app/src/main/res/raw/tide_widget_zones.json'), 'utf8'));
    const ids = JSON.parse(fs.readFileSync(path.join(root, 'client/tide_data/points_2027/index.json'), 'utf8')).map(p => String(p.id));
    assert.deepEqual(ids.filter(i => !z.points[i]), []);
    const lands = new Set(require(path.join(root, 'local_server/analysis/bulletin_survey/gale_zones_selected.json')).zones.map(x => x.id));
    for (const [i, [a, b, l]] of Object.entries(z.points)) assert.ok(z.sea[a] && (b < 0 || z.sea[b]) && (l < 0 || lands.has(z.land[l][0])), i);
  });

  if (!chromium) { console.log('playwright 없음 — 화면 문항 건너뜀'); console.log(pass + ' PASS / ' + fail + ' FAIL'); process.exit(fail ? 1 : 0); }
  const app = express();
  let block = '';   // 조석표 받기 실패를 흉내 낸다(막을 해)
  app.use((q, r, n) => (block && q.path.startsWith('/tide_data/points_' + block) && q.path.includes('/p/')) ? r.status(503).end() : n());
  app.use(express.static(path.join(root, 'client')));
  app.use('/api', (q, r) => r.status(404).json({ ok: false }));
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const exe = process.env.PW_CHROME || process.env.SIM_CHROMIUM || process.env.CHROMIUM_EXECUTABLE;
  const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true, args: ['--no-sandbox'] });
  /** 새 저장소로 화면을 연다. 앱 화면 쪽은 필요한 스크립트만 담은 빈 쪽으로 본다(앱 전체를 안 띄워도 되는 파일이라) */
  async function open(kind, fav, native, before) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, serviceWorkers: 'block', timezoneId: 'Asia/Seoul' }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.errors = errors;
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.addInitScript(f => { if (localStorage.getItem('t') == null) { localStorage.setItem('t', '1'); localStorage.setItem('seagnal_tide_fav_v1', JSON.stringify(f)); } }, fav);
    if (native) await page.addInitScript(fakeNative, native);
    if (before) await page.addInitScript(before);
    if (kind === 'pick') { await page.goto(base + '/tide_widget_pick.html'); return page; }
    await page.route(base + '/t.html', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><body>' +
      ['/assets/vendor/ol/ol.js', '/assets/vendor/suncalc/suncalc.min.js', 'tide.js', 'js/ocean-map/layers/tide_points_layer.js', 'js/tide-widget/tide_widget_sync.js'].map(s => `<script src="${s}"></script>`).join('') }));
    await page.goto(base + '/t.html');
    return page;
  }
  const index = JSON.parse(fs.readFileSync(path.join(root, 'client/tide_data/points_2027/index.json'), 'utf8'));
  const other = index.find(p => p.name === '지귀도').id;
  const rows = (y, id) => JSON.parse(fs.readFileSync(path.join(root, `client/tide_data/points_${y}/p/${id}.json`), 'utf8')).rows;
  const want = row => ['high', 'low'].flatMap(k => [1, 2, 3, 4].filter(i => row[`${k}Tide${i}Time`] != null && row[`${k}Tide${i}Level`] != null)
    .map(i => [Math.floor(row[`${k}Tide${i}Time`] / 100) * 60 + row[`${k}Tide${i}Time`] % 100, Math.round(row[`${k}Tide${i}Level`]), k[0]])).sort((a, b) => a[0] - b[0]);

  try {
    let page = await open('app', [72], 'app');
    await check('① 조석표가 지점 파일과 같은 값(두 해 전 날짜) · 물때 = 월별 물때 창', async () => {
      const ids = await page.evaluate(() => TideWidgetSync.sync());
      const N = await page.evaluate(() => window.__N);
      assert.deepEqual(ids, [72]); assert.deepEqual(N.points.map(p => [p.id, p.name, p.lat.toFixed(2), p.lon.toFixed(2)]), [[72, '서귀포', '33.23', '126.57']]);
      const all = [...rows(2026, 72).filter(r => r.date >= 20261201), ...rows(2027, 72)].filter(r => want(r).length), days = N.files[72].days;
      assert.equal(Object.keys(days).length, all.length); assert.ok(all.length > 380, all.length);
      for (const r of all) assert.deepEqual(days[r.date].e, want(r), String(r.date));
      assert.ok(all.some(r => want(r).some(e => e[0] < 60)) && all.some(r => want(r).some(e => e[1] < 0)), '0시대·음수 높이가 자료에 없다 — 문항이 아무것도 안 본다');
      const m = await page.evaluate(async () => (await TidePoints.monthRows({ id: 72, lat: 33.2333, lon: 126.5667 }, 202612)).map(r => [r.date, r.mul]));
      for (const [d, l] of m) assert.equal(days[d].m, l); assert.equal(days[20261227].m, '11물');
      for (const r of all) assert.equal(days[r.date].f, r.flow);
      // 해·달은 앱 화면(getAstronomyInfo)과 같은 분이어야 한다
      const sky = await page.evaluate(() => { const a = getAstronomyInfo(33.2333, 126.5667, new Date(Date.UTC(2026, 11, 27, 3))); return [a.sunrise, a.sunset, a.moonrise, a.moonset].map(s => { const m = /(\d+):(\d+)/.exec(s); return m[1] * 60 + +m[2]; }); });
      assert.deepEqual([...days[20261227].s, ...days[20261227].n], sky); assert.ok(Math.abs(days[20261227].p - 0.615) < 0.002);
      assert.ok(Object.values(days).some(d => d.n[0] == null) && Object.values(days).some(d => d.n[1] == null), '달이 안 뜨는 날·안 지는 날이 자료에 없다');
    });
    await check('② 이미 맞으면 다시 안 넘긴다 · ☆ 를 켜고 끄면 넘어간다', async () => {
      assert.equal(await page.evaluate(async () => { await TideWidgetSync.sync(); return __N.saves; }), 1);
      await page.evaluate(id => TidePoints.toggleFav(id), other);
      await page.waitForFunction(() => __N.points.length === 2);
      await page.evaluate(id => TidePoints.toggleFav(id), 72);
      await page.waitForFunction(() => __N.points.length === 1);
      assert.equal(await page.evaluate(() => __N.points[0].id), other);
      await page.evaluate(id => TidePoints.toggleFav(id), other);
      await page.waitForFunction(() => __N.points.length === 0);
    });
    await check('③ 지도 창에서 넣은 것·뺀 것을 앱 화면이 따라간다', async () => {
      const r = await page.evaluate(async (o) => {
        const on = { on: true, at: Date.now() + 1 }, off = { on: false, at: Date.now() + 1e6 }; __N.picked = { 72: on }; await TideWidgetSync.sync();
        const a = [TidePoints.favIds(), JSON.parse(localStorage.seagnal_tide_fav_v1), __N.points.map(p => p.id), __N.picked];
        __N.picked = { 72: off, [o]: { on: true, at: Date.now() + 1e6 } }; await TideWidgetSync.sync();
        return [a, [TidePoints.favIds(), JSON.parse(localStorage.seagnal_tide_fav_v1), __N.points.map(p => p.id), __N.picked]];
      }, other);
      assert.deepEqual(r, [[[72], [72], [72], {}], [[other], [other], [other], {}]]);
    });
    await check('③-1 지도 창에서 고른 뒤 앱에서 ☆ 를 다시 누르면 나중 것이 이긴다 · 받는 사이 지도 창에서 또 고르면 덮지 않는다', async () => {
      const r = await page.evaluate(async (o) => {
        const P = Capacitor.Plugins.SeagnalTideWidget, st = P.state;
        __N.picked = { [o]: { on: true, at: Date.now() - 1000 } }; TidePoints.toggleFav(o); await TideWidgetSync.sync();   // 앱에서 끔
        const a = [TidePoints.isFav(o), Object.keys(__N.picked).length];
        const before = __N.saves;
        P.state = async () => { const s = await st(); __N.picked = { 41: { on: true, at: Date.now() } }; P.state = st; return s; };
        TidePoints.toggleFav(o); let err = 0; await TideWidgetSync.sync().catch(() => { err = 1; });
        const b = [err, __N.saves - before, __N.picked[41].on];
        await TideWidgetSync.sync(); const c = TidePoints.isFav(41); TidePoints.toggleFav(41); await TideWidgetSync.sync();
        return [a, b, c];
      }, other);
      assert.deepEqual(r, [[false, 0], [1, 0, true], true]);
    });
    await check('③-3 「즐겨찾기만 보기」인데 지도 창에서 마지막 ★ 를 빼면 전체 보기로 돌아온다', async () => {
      const r = await page.evaluate(async () => {
        const keep = localStorage.seagnal_tide_fav_v1; TidePoints.setFavOnly(true); localStorage.seagnal_tide_fav_v1 = '[]'; TidePoints.reloadFav();
        const v = localStorage.seagnal_tide_favonly_v1; localStorage.seagnal_tide_fav_v1 = keep; TidePoints.reloadFav(); return v;
      });
      assert.notEqual(r, '1');
    });
    await check('③-2 다른 화면이 저장소를 고친 뒤 ☆ 를 눌러도 그 지점이 사라지지 않는다', async () => {
      const r = await page.evaluate(async (o) => {
        localStorage.seagnal_tide_fav_v1 = JSON.stringify([41, o]);
        document.dispatchEvent(new Event('visibilitychange')); await TideWidgetSync.sync();
        TidePoints.toggleFav(72); await TideWidgetSync.sync(); return JSON.parse(localStorage.seagnal_tide_fav_v1);
      }, other);
      assert.deepEqual(r, [41, 72, other]); assert.deepEqual(page.errors, []);
    });
    await page.context().close();
    await check('②-2 앱 본체가 없으면(웹·옛 앱) 자료를 받지 않는다', async () => {
      const p = await open('app', [72], null); let asked = 0;
      p.on('request', q => { if (q.url().includes('tide_data')) asked++; });
      assert.deepEqual(await p.evaluate(() => TideWidgetSync.sync()), []); assert.equal(asked, 0); await p.context().close();
    });
    await check('①-2 조석표를 못 받으면 반쪽을 넘기지 않는다', async () => {
      for (const y of ['2026', '2027']) {
        block = y; const p = await open('app', [72], 'app');
        const go = () => p.evaluate(async () => { const ids = await TideWidgetSync.sync(); return [ids, Object.keys(__N.files)]; });
        const a = await go(); block = ''; const b = await go();   // 서버가 돌아오면 화면을 새로 열지 않아도 받는다
        assert.deepEqual([a, b], [[[], []], [[72], ['72']]], y); await p.context().close();
      }
    });

    /** 지점 말풍선을 실제로 누른다 */
    const tap = async (p, id) => {
      const pt = index.find(x => x.id === id);
      await p.waitForFunction(() => window.__map && TidePoints.isOn());
      await p.waitForFunction(() => window.__map.getLayers().getLength() > 1);
      await p.evaluate(q => { const v = __map.getView(); v.setCenter(ol.proj.fromLonLat([q.lon, q.lat])); v.setZoom(14.8); }, pt);
      await p.waitForTimeout(800);
      const px = await p.evaluate(q => { __map.renderSync(); const a = __map.getPixelFromCoordinate(ol.proj.fromLonLat([q.lon, q.lat])); return a; }, pt);
      await p.mouse.click(px[0], px[1] - 14); await p.waitForTimeout(500);
    };
    // 시험이 지도를 옮길 수 있게 만들어지는 지도를 붙잡아 둔다
    const hook = () => { let o; Object.defineProperty(window, 'ol', { get: () => o, set: v => { o = v; if (v && v.Map && !v.__h) { v.__h = 1; const M = v.Map; v.Map = function (a) { return (window.__map = new M(a)); }; } } }); };
    page = await open('pick', [72], 'pick', hook);
    const fav = () => page.evaluate(() => JSON.parse(localStorage.seagnal_tide_fav_v1));
    const picks = () => page.$$eval('#picks button', b => b.map(x => x.textContent));
    await check('④ 지도 창 — 전에 해 둔 ★ 가 먼저 들어간다 · 여러 곳을 눌러도 저장 전에는 그대로 · 단추 하나로 한꺼번에 저장 → 창 닫기', async () => {
      await page.waitForFunction(() => __N.points.length === 1);
      await page.waitForFunction(() => __N.ready);   // 지도가 다 나오면 물결 고리를 거두라고 알린다
      await tap(page, other); await tap(page, 41);
      assert.equal((await picks()).length, 2); assert.equal((await picks())[0], '지귀도 ✕'); assert.equal(await page.textContent('#act'), '2곳 추가');
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
      assert.deepEqual([await fav(), await page.evaluate(() => __N.points.length)], [[72], 1]);
      await tap(page, 41); assert.equal(await page.textContent('#act'), '1곳 추가'); await tap(page, 41);   // 다시 누르면 취소
      await page.click('#act'); await page.waitForFunction(() => __N.done.length === 1);
      const r = await page.evaluate(() => [__N.done, __N.picked, __N.points.map(p => p.id), localStorage.getItem('seagnal_tide_points_visible'), localStorage.getItem('seagnal_tide_favonly_v1')]);
      const all = [72, 41, other].sort((a, b) => a - b);
      r[1] = [r[1][other].on, r[1][41].on]; assert.deepEqual(r, [[other], [true, true], all, null, null]); assert.deepEqual(await fav(), all);
      assert.deepEqual(await picks(), []);
    });
    await check('④-1 ★ 를 누르면 「빼기」 — 빼기만 하면 띄울 지점은 바꾸지 않는다(done 0)', async () => {
      await tap(page, 41); await tap(page, other); assert.equal(await page.textContent('#act'), '2곳 빼기');
      await page.click('#act'); await page.waitForFunction(() => __N.done.length === 2);
      assert.deepEqual(await page.evaluate(o => [__N.done[1], __N.picked[o].on, __N.points.map(p => p.id)], other), [0, false, [72]]);
    });
    await check('④-2 저장 실패 → 별표를 되돌리고 알린다 · 고른 것은 남아 다시 누르면 들어간다', async () => {
      await tap(page, other); await page.evaluate(() => { __N.failSave = true; }); await page.click('#act');
      await page.waitForFunction(() => document.getElementById('msg').textContent !== '');
      assert.deepEqual([await fav(), await picks(), await page.evaluate(() => __N.done.length)], [[72], ['지귀도 ✕'], 2]);
      await page.evaluate(() => { __N.failSave = false; }); await page.click('#act'); await page.waitForFunction(() => __N.done.length === 3);
      assert.deepEqual((await fav()).length, 2);
      assert.deepEqual(page.errors, []);
    });
  } catch (e) { console.error('❌ 시험이 끝까지 못 감 —', e.message); fail++; }
  await browser.close(); server.close();
  console.log(pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})();
