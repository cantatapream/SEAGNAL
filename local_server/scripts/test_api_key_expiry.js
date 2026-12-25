/**
 * ============================================================================
 * 파일명: local_server/scripts/test_api_key_expiry.js
 * 역할  : API 키 만료 한 달 전부터 매일 10시에 가는 관리자 푸시(services/api_key_expiry.js)를 고정한다.
 *         언제 보내나(31·30·1·0·-1일) · 문구 · 여러 개 묶기 · 한국 날짜로 세기 · 목록 모양 · 10시 예약 · 운영에서만 발송.
 *         실제 푸시·벽시계 없이(가짜 admin_push·고정 시각).
 * [연계] ← scripts/refactor/verify_all.sh SUITES / → services/api_key_expiry.js · config/api_key_expiry.json · server.js
 * 실행: node local_server/scripts/test_api_key_expiry.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const FILE = process.env.API_KEY_EXPIRY_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'api-expiry-')), 'x.json');
delete process.env.FLY_ALLOC_ID;
const calls = [], apFile = require.resolve('../services/admin_push');
require.cache[apFile] = { id: apFile, filename: apFile, loaded: true, exports: { sendAdminPush: async (t, b, d) => { calls.push({ t, b, d }); return { sent: 1, failed: 0 }; } } };
const X = require('../services/api_key_expiry');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('  ✅ ' + name); } catch (e) { fail++; console.log('  ❌ ' + name + ' — ' + (e && e.message)); } }
const at = (day, hm = '10:00') => Date.parse(day + 'T' + hm + ':00+09:00');
const one = [{ name: '시험 키', expires: '2027-01-31', use: '시험 화면' }];
const title = (day) => (X.buildMessage(at(day), one) || {}).title;

(async () => {
    await check('31일 전에는 안 보내고 30일 전부터 날마다 보낸다', () => {
        assert.equal(X.buildMessage(at('2026-12-31'), one), null);
        assert.equal(title('2027-01-01'), '🔑 API 키 만료 30일 전');
        assert.equal(title('2027-01-02'), '🔑 API 키 만료 29일 전');
        assert.equal(title('2027-01-30'), '🔑 API 키 만료 1일 전');
    });
    await check('만료 당일과 지난 뒤에도 계속 보낸다', () => {
        assert.equal(title('2027-01-31'), '🔑 API 키 오늘 만료');
        assert.equal(title('2027-02-03'), '🔑 API 키 만료됨 (3일 지남)');
        assert.match(X.buildMessage(at('2027-02-03'), one).body, /연장하지 않았다면 멈춘 곳: 시험 화면/);
    });
    await check('한국 날짜로 센다 — KST 자정 앞뒤로 하루가 바뀐다', () => {
        assert.equal(X.daysLeft('2027-01-31', at('2027-01-29', '23:59')), 2);
        assert.equal(X.daysLeft('2027-01-31', at('2027-01-30', '00:00')), 1);
    });
    await check('하나뿐이면 이름·만료일·멈추는 곳을 적는다', () => {
        assert.equal(X.buildMessage(at('2027-01-15'), one).body, '시험 키 · 2027-01-31 만료\n연장하지 않으면 멈추는 곳: 시험 화면');
    });
    await check('여럿이면 한 통에 묶고 빠른 순으로 — 30일 넘게 남은 것은 뺀다', () => {
        const m = X.buildMessage(at('2027-01-21'), [{ name: '나', expires: '2027-02-05' }, { name: '가', expires: '2027-01-31' }, { name: '다', expires: '2027-06-01' }]);
        assert.equal(m.title, '🔑 API 키 2개 만료 임박 (가장 빠른 것 10일 전)');
        assert.equal(m.body, '· 가: 2027-01-31 (10일 전)\n· 나: 2027-02-05 (15일 전)');
    });
    await check('만료일 목록: 진짜 날짜 · 빈칸 없음 · 열쇠 겹침 없음', () => {
        assert.ok(X.list().length > 0);
        for (const it of X.list()) {
            assert.ok(it.expires === null || /^\d{4}-\d{2}-\d{2}$/.test(it.expires) && new Date(it.expires).toISOString().slice(0, 10) === it.expires, it.id + ' ' + it.expires);
            assert.ok(it.id && it.name && it.use && it.issuer, JSON.stringify(it));
        }
        assert.equal(new Set(X.list().map((i) => i.id)).size, X.list().length);
    });
    await check('개발 환경에서는 안 보내고, 운영에서는 1통(종류 표시 api_key_expiry) · 알릴 키가 없으면 안 보낸다', async () => {
        const soon = X.list().filter((i) => i.expires).reduce((a, b) => (a.expires < b.expires ? a : b)).expires;
        assert.equal(await X.notify(at(soon)), false); assert.equal(calls.length, 0);
        process.env.FLY_ALLOC_ID = 'test';
        assert.equal(await X.notify(at(soon)), true); assert.equal(calls.length, 1); assert.deepEqual(calls[0].d, { kind: 'api_key_expiry' });
        assert.equal(await X.notify(Date.parse(soon) - 60 * 86400000), false); assert.equal(calls.length, 1);
        delete process.env.FLY_ALLOC_ID;
    });
    await check('만료일을 갱신하면 파일에 남고 그 키의 알림이 멈춘다 — 다른 키는 그대로', () => {
        const now = at('2026-12-26');
        assert.match(X.buildMessage(now).body, /MTIS/);
        const before = X.list().length, r = X.setExpiry('mtis', '2029-01-11');
        assert.equal(r.expires, '2029-01-11'); assert.ok(r.updatedAt);
        assert.equal(X.buildMessage(now), null);
        assert.equal(X.list().length, before); assert.equal(X.list().find((i) => i.id === 'kma-buoy').expires, '2027-08-17');
        assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).mtis.expires, '2029-01-11');
    });
    await check('만료일을 모르는 키(null)는 알림에서 빠지고, 날짜를 넣으면 그때부터 대상이 된다', () => {
        assert.equal(X.list().find((i) => i.id === 'gemini').expires, null);
        assert.equal(X.buildMessage(at('2026-12-26'), [{ name: '모름', expires: null }]), null);
        X.setExpiry('gemini', '2027-01-20');
        assert.match(X.buildMessage(at('2026-12-26')).body, /Gemini · 2027-01-20/);
    });
    await check('모르는 키·없는 날짜는 저장하지 않는다', () => {
        const before = fs.readFileSync(FILE, 'utf8');
        for (const [id, d] of [['없음', '2029-01-01'], ['mtis', '2029-02-30'], ['mtis', '2029-1-1'], ['mtis', ''], ['mtis', undefined]]) assert.throws(() => X.setExpiry(id, d));
        assert.equal(fs.readFileSync(FILE, 'utf8'), before);
    });
    await check('갱신 파일이 깨지면 처음 목록으로 센다(알림이 조용히 멈추지 않게) · 갱신은 실패로 알린다', () => {
        fs.writeFileSync(FILE, '{깨짐');
        const err = console.error; console.error = () => {};
        try { assert.match(X.buildMessage(at('2026-12-26')).body, /MTIS/); assert.throws(() => X.setExpiry('mtis', '2029-01-11')); } finally { console.error = err; }
    });
    await check('server.js 가 매일 10:00 한국 시간에 부른다', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
        assert.match(src, /cron\.schedule\('0 10 \* \* \*', \(\) => \{\s*require\('\.\/services\/api_key_expiry'\)\.notify\(\)[\s\S]{0,140}timezone: 'Asia\/Seoul'/);
    });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
