/**
 * ============================================================================
 * 파일명: local_server/scripts/test_warn_zone_retry.js
 * 역할  : 특보구역 자료(/api/warn-zones · /api/warn-zones-sub) 받기가 실패해도, 스위치를 다시 누르지 않아도
 *         스스로 다시 받아 구역선이 나오는지 본다 (2026-12-07 — 종전에는 한 번 실패하면 스위치는 켜진 채 선이 안 나왔다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : client/js/ocean-map/warnings/ocean_warn_zone.js (_loadMain · _loadSub · _retryLoadSoon)
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 화면 파일을 가짜 지도·가짜 fetch·가짜 시계로 돌린다(브라우저·서버·외부 호출 없음).
 * [실행] node local_server/scripts/test_warn_zone_retry.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '../..');
const SRC = fs.readFileSync(path.join(root, 'client/js/ocean-map/warnings/ocean_warn_zone.js'), 'utf8');
let pass = 0, fail = 0;
/** 사례 하나. @param {string} name @param {boolean} cond @param {*} [extra] [연계] ← 아래 사례 */
function ok(name, cond, extra) { if (cond) { console.log('✅', name); pass++; } else { console.error('❌', name, extra === undefined ? '' : extra); fail++; } }

/**
 * 화면 파일을 가짜 환경에서 돌린다. 예: boot({ visible: true, failFirst: 2 }) → 처음 2번의 받기는 실패한다.
 * @param {{visible:boolean, failFirst:number}} opt @returns {object} 조작 손잡이(시계 넘기기·받기 횟수·구역 수 등)
 * [연계] → ocean_warn_zone.js 가 쓰는 것만 흉내: ol.source.Vector·ol.layer.Vector·ol.format.GeoJSON·fetch·setTimeout·localStorage
 */
function boot(opt) {
    const timers = []; let now = 0; const calls = []; let failLeft = opt.failFirst; const listeners = {};
    const Source = function () { this.f = []; }; Source.prototype.addFeatures = function (a) { this.f = this.f.concat(a); }; Source.prototype.getFeatures = function () { return this.f; };
    const Layer = function (o) { this.o = o || {}; this.v = true; }; Layer.prototype.setVisible = function (v) { this.v = v; }; Layer.prototype.getVisible = function () { return this.v; };
    Layer.prototype.setStyle = Layer.prototype.changed = Layer.prototype.setMinZoom = Layer.prototype.set = Layer.prototype.on = function () {}; Layer.prototype.getSource = function () { return this.o.source; };
    const anyCtor = function () {};
    const ol = { source: { Vector: Source }, layer: { Vector: Layer, VectorImage: Layer }, format: { GeoJSON: function () { this.readFeatures = (g) => g.features.map((x) => ({ get: (k) => (x.properties || {})[k] })); } },
        style: new Proxy({}, { get: () => anyCtor }), geom: new Proxy({}, { get: () => anyCtor }), proj: { fromLonLat: (c) => c, transformExtent: (e) => e }, extent: new Proxy({}, { get: () => () => [0, 0, 0, 0] }) };
    const btn = { classList: { s: {}, toggle(c, v) { this.s[c] = v; }, contains(c) { return !!this.s[c]; }, add() {}, remove() {} }, addEventListener(t, fn) { this['on' + t] = fn; }, click() { this.onclick(); }, style: {} };
    const store = { seagnal_warn_zone_visible: String(opt.visible) };
    const win = {
        getOceanMap: () => ({ addLayer() {}, getView: () => ({ getZoom: () => 8, getResolution: () => 100, on() {} }), on() {}, getLayers: () => ({ getArray: () => [] }) }),
        addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); }
    };
    const ctx = { window: win, ol, console: { log() {}, warn() {}, error() {} }, Math, JSON, String, Number, Array, Object, Date, Promise,
        document: { readyState: 'complete', getElementById: (id) => (id === 'ocean-warn-zone-toggle-btn' ? btn : null), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
        setTimeout: (fn, ms) => { timers.push({ at: now + (ms || 0), fn }); return timers.length; }, clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; }, setInterval: () => 0, clearInterval() {},
        fetch: (u) => { calls.push({ u, at: now }); if (failLeft > 0) { failLeft--; return Promise.reject(new Error('Failed to fetch')); }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ features: [{ properties: { WarnCode: 'A' } }, { properties: { WarnCode: 'B' } }] }) }); } };
    win.fetch = ctx.fetch; win.localStorage = ctx.localStorage; win.setTimeout = ctx.setTimeout; win.document = ctx.document;
    vm.runInNewContext(SRC, ctx, { filename: 'ocean_warn_zone.js' });
    const flush = () => new Promise((r) => setImmediate(() => setImmediate(r)));
    return { calls, btn, win, listeners, flush,
        /** 가짜 시계를 ms 만큼 넘기며 그 사이 예약된 일을 차례로 돌린다 */
        async tick(ms) { const end = now + ms; for (;;) { await flush(); const due = timers.filter((t) => t.fn && t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; now = due.at; const fn = due.fn; due.fn = null; fn(); } now = end; await flush(); },
        loaded: () => win.OceanWarnZone.isLoaded(), main: () => win.OceanWarnZone.getMainSource().getFeatures().length, sub: () => win.OceanWarnZone.getSubSource().getFeatures().length };
}

(async () => {
    try {
        // ① 켜진 채 시작 · 처음 두 번(메인·자식 한 번씩) 실패 → 스위치를 안 눌러도 2초 뒤 다시 받아 선이 나온다
        let e = boot({ visible: true, failFirst: 2 }); await e.tick(0);
        ok('① 처음 받기가 실패하면 구역이 0개다(이 상태가 사용자 사진)', e.calls.length === 2 && e.main() === 0 && e.sub() === 0 && !e.loaded(), JSON.stringify(e.calls));
        await e.tick(1900); ok('① 2초가 되기 전에는 다시 받지 않는다', e.calls.length === 2, e.calls.length);
        await e.tick(200);
        ok('① 2초 뒤 스스로 다시 받아 구역선이 채워진다(스위치를 누르지 않았다)', e.calls.length === 4 && e.main() === 2 && e.sub() === 2 && e.loaded(), e.calls.length + '/' + e.main() + '/' + e.sub());
        await e.tick(120000); ok('① 다 받은 뒤에는 더 받지 않는다', e.calls.length === 4, e.calls.length);

        // ② 계속 실패하면 간격이 2 → 4 → 8 → 16 → 30 → 30초로 늘고 멈추지 않는다
        e = boot({ visible: true, failFirst: 1e9 }); await e.tick(0); await e.tick(200000);
        const at = [...new Set(e.calls.map((c) => c.at))];
        ok('② 간격이 2·4·8·16·30·30초(두 배씩, 30초까지)', JSON.stringify(at.slice(0, 7)) === JSON.stringify([0, 2000, 6000, 14000, 30000, 60000, 90000]), JSON.stringify(at.slice(0, 8)));
        ok('② 한 번에 두 주소씩만 부른다(겹쳐 예약하지 않는다)', e.calls.length === at.length * 2, e.calls.length + ' vs ' + at.length);

        // ③ 메인만 실패 → 다시 받을 때 이미 받은 자식은 다시 받지 않는다
        e = boot({ visible: true, failFirst: 1 }); await e.tick(0); await e.tick(2100);
        ok('③ 한쪽만 실패하면 그쪽만 다시 받는다', e.calls.length === 3 && e.calls[2].u.indexOf('/api/warn-zones?') === 0 && e.loaded(), JSON.stringify(e.calls.map((c) => c.u)));

        // ④ 실패한 뒤 특보구역을 끄면 다시 받지 않는다 · 다시 켜면 바로 받는다
        e = boot({ visible: true, failFirst: 2 }); await e.tick(0); e.btn.click(); await e.tick(60000);
        ok('④ 꺼 두면 다시 받지 않는다', e.calls.length === 2, e.calls.length);
        e.btn.click(); await e.tick(0); ok('④ 다시 켜면 바로 받는다', e.calls.length === 4 && e.loaded(), e.calls.length);

        // ⑤ 통신이 돌아오면(online) 기다리지 않고 바로 받는다
        e = boot({ visible: true, failFirst: 2 }); await e.tick(0); await e.tick(500);
        (e.listeners.online || []).forEach((fn) => fn()); await e.tick(0);
        ok('⑤ 통신 복구 알림이 오면 2초를 기다리지 않고 바로 받는다', e.calls.length === 4 && e.calls[2].at === 500 && e.loaded(), JSON.stringify(e.calls));
        await e.tick(60000); ok('⑤ 그 뒤 예약됐던 재시도는 돌지 않는다', e.calls.length === 4, e.calls.length);

        // ⑥ 꺼진 채 시작하면 아예 받지 않는다(종전과 같다)
        e = boot({ visible: false, failFirst: 0 }); await e.tick(60000);
        ok('⑥ 특보구역이 꺼져 있으면 받지 않는다', e.calls.length === 0, e.calls.length);
    } catch (err) { console.error('❌ 시험이 중간에 죽었다:', err && err.stack); fail++; }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
