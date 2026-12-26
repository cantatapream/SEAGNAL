/**
 * ============================================================================
 * 파일명: local_server/routes/station_briefing.js
 * 역할  : 「연안 안전 브리핑」(종전 이름 「활동지점 안전 브리핑」) API — 관할 목록·관할 브리핑(노출 판정 거침 · 공개 시각 전 판은 숨김)과 관리자 설정·상태·즉시 실행·미리보기(공개 예정 판 포함).
 *         노출 기본값은 「관리자에게만」: 관리자로 등록된 기기(admin_devices.json)나 관리자 로그인 토큰일 때만 내용을 준다.
 *         계약(응답 필드·예시)은 client/js/ocean-map/coastal-risk/briefing.contract.md.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/station_briefing.js(forDefault — 생성·저장·설정) · services/admin_device.js(isAdminDevice — 등록된 관리자 기기 판정)
 *                    · services/beach_weather.js(linesForSpots — 연안 카드 해수욕장 안내 줄 beach, 응답 때 붙임 · 설계서 §18)
 *                    · services/admin_auth.js(verifyToken·requireAdminToken — 관리자 API 인증, 쓸 때 require)
 *  - 서버 API      : GET /api/station-briefing/stations · GET /api/station-briefing/areas(관할 구역 — 설정 화면 지도) · GET /api/station-briefing
 *                    GET /api/station-briefing/now(「지금 밀집」만 — 화면이 1분마다, since 가 같으면 unchanged, §11.10.24)
 *                    GET·PUT /api/admin/station-briefing/config · GET /api/admin/station-briefing/status(?only=progress — 진행 게이지용 가벼운 응답) · POST /api/admin/station-briefing/run
 *                    GET /api/admin/station-briefing/stations · GET /api/admin/station-briefing/preview(관리자 미리보기 — 노출 범위와 무관)
 *                    GET …/automation/autofix-answers · POST …/automation/autofix-decisions · POST /api/admin/station-briefing/autofix/decisions/:id/answer(결정 답 — §11.10.62)
 *                    GET /api/station-briefing/automation/job · POST …/automation/job-result · GET …/automation/jobs(세션 정시 판 — 관리자 또는 자동화 열쇠, §11.10.56) · POST …/automation/error-export·autofix-done(누적 오류 자동 처리 세션 — §11.10.59) · GET /api/admin/station-briefing/autofix · POST …/autofix/prs/:n/merge·dismiss(관리자) · …/automation/trial-*(세션 시험, §11.10.53)
 *                    POST /api/admin/station-briefing/error-log/export(처리 안 된 오류 전부 + 유형 번호 — 누적 md, 내보내기 기록을 남김 · §11.10.48)
 *                    POST /api/admin/station-briefing/error-log/exports/:id/resolve(관리자 버튼 — 그 내보내기의 남은 유형을 처리 완료)
 *                    POST /api/admin/station-briefing/download(오류 md 를 잠깐 맡기고 한 번 쓰는 열쇠를 받음) · GET /api/station-briefing/download/:token(그 열쇠로 파일 한 번 받기 — 앱 안 WebView 는
 *                    내려받기를 못 해 시스템 브라우저로 이 주소를 연다, §11.10.7. 관리자 머리글을 못 붙이므로 관리자 경로 밖이고, 열쇠 = 128비트 무작위·5분·한 번)
 *  - 마크업        : 없음(화면: client/js/forecast/station-briefing/ · client/js/admin/admin_station_briefing.js)
 *  - 나를 쓰는 곳  : server.js(app.use) · scripts/test_station_briefing.js(가짜 서비스·판정) · scripts/test_station_briefing_ui.js(화면 시험)
 * [로드 순서] server.js 에서 routes/admin 보다 먼저 등록한다(관리자 경로 인증을 이 라우터가 직접 건다 — routes/risk_errors 와 같은 관례).
 * ============================================================================
 */
'use strict';
const express = require('express'), crypto = require('crypto'), R = require('../services/station_briefing_rules');   // R.nextPublishAt(§11.10.9 ⑦)
// 앱 안(Capacitor WebView)용 md 내려받기 중계(§11.10.7) — admin_collect 의 PNG·CSV 저장(routes/usage.js /api/stats/usage/image)과 같은 원리: 맡기고 → 열쇠 → 시스템 브라우저가 GET.
// 메모리에만 5분, 한 번 받으면 지운다. 크기 상한: 오류 보관 상한 5,000건 × 한 줄 수백 바이트 ≈ 수 MB 라 5MB(전역 express.json 상한과 같다).
// 누적 오류 md(§11.10.48 — 처리 완료 전까지 최대 90일 · 탈락 글 포함)는 5MB 를 넘을 수 있어 글 그대로(Content-Type text/markdown, 이름은 ?name=)도 받는다 —
//   전역 express.json(5MB)은 JSON 만 읽으므로 이 길은 DOWNLOAD_TEXT_MAX 까지. 누적 기록은 탈락 글을 최근 5,000건만 싣는다(station_briefing_errlog.LOG_TEXT_KEEP — 약 18MB) — md 는 그보다 조금 크다.
//   맡긴 글 합계 상한 DOWNLOAD_TOTAL_BYTES: 없으면 큰 글 20개(20 × 40MB)가 서버 메모리(2GB — fly.toml)를 넘길 수 있다.
const DOWNLOAD_TTL_MS = 5 * 60000, DOWNLOAD_MAX = 20, DOWNLOAD_TEXT_MAX = '40mb', DOWNLOAD_TOTAL_BYTES = 80 * 1024 * 1024;

/**
 * 라우터를 만든다(시험은 서비스·기기 판정·토큰 확인·인증 미들웨어를 바꿔 넣는다).
 * 예: createRouter({service: 가짜, isAdminDevice: id=>id==='t1', verifyToken: ()=>false, authorize: (q,s,n)=>n()}) · clock = 지금(ms — 시험이 가짜 시계로, nextPublishAt)
 * @param {object} o @returns {Router} [연계] ← server.js / → station_briefing.decideExposure·pick
 */
function createRouter({
    service = null,
    isAdminDevice = (id) => require('../services/admin_device').isAdminDevice(id),
    verifyToken = (t) => require('../services/admin_auth').verifyToken(t),
    authorize = (req, res, next) => require('../services/admin_auth').requireAdminToken(req, res, next),
    // 세션 시험 경로(2026-11-17 §11.10.53) — 관리자 토큰 또는 자동 반영 열쇠(X-Automation-Token). 시험은 가짜를 넣는다.
    authorizeTrial = (req, res, next) => require('../services/nariya_autorun').requireAdminOrAutomation(req, res, next),
    nowLine = null,
    // 누적 오류 자동 처리 기록·머지(§11.10.59) — 시험은 가짜를 넣는다. 기본 services/station_briefing_autofix.forDefault()(지연 require).
    autofix = null,
    clock = () => Date.now(),
    beachLines = (ids, date) => require('../services/beach_weather').forDefault().linesForSpots(ids, date),
} = {}) {
    const router = express.Router(), SB = require('../services/station_briefing'), downloads = new Map();   // token → {name, text, exp}
    const svc = () => service || SB.forDefault();
    const af = () => autofix || require('../services/station_briefing_autofix').forDefault();
    /** 「처리 안 된 오류」 꼬리표 재료(§11.10.62) — 못 읽어도 상태 응답은 준다. @returns {object|null} */
    const autofixBrief = () => { try { const a = af(); return typeof a.brief === 'function' ? a.brief() : null; } catch (e) { console.error('[station_briefing] 자동 처리 꼬리표 읽기 실패(상태는 줌):', e && e.message); return null; } };
    /** 요청에서 기기 식별(관리자 기기 판정용)·관리자 토큰을 꺼낸다 — 이름은 adminToken·endpoint 쿼리, X-Admin-Device·X-Admin-Token 헤더(옛 특보 예측과 같은 규약). */
    const who = (req) => ({ deviceId: (req.query && (req.query.adminToken || req.query.endpoint)) || req.get('X-Admin-Device') || '', adminToken: req.get('X-Admin-Token') || (req.query && req.query.adminAuthToken) || '' });
    const gate = (req) => SB.decideExposure(svc().readConfig().exposure, who(req), { isAdminDevice, verifyToken });
    /** 브리핑 연안 카드 관광지마다 해수욕장 안내 줄(§18). 실패하면 빈 표(브리핑은 그대로). 예: beachOf({date:'2026-10-18', briefing:{land:{cards:[{link:{spotId:'a'}}]}}}) → {a:[{kind,text,name,concl}]}(§18.11) */
    const beachOf = (r) => { try { const ids = ((r && r.briefing && r.briefing.land && r.briefing.land.cards) || []).map((c) => c && c.link && c.link.spotId).filter(Boolean); return ids.length ? beachLines(ids, r.date) || {} : {}; } catch (_) { console.error('[station_briefing] 해수욕장 안내 줄 실패'); return {}; } };
    const fail = (res, e) => res.status(e.status || 500).set('Cache-Control', 'no-store').json({ ok: false, error: e.status ? e.message : '브리핑 처리 실패' });

    router.get('/api/station-briefing/stations', (req, res) => {
        try { const g = gate(req); res.set('Cache-Control', 'no-store').json({ ok: true, audience: g.audience, display: g.display, stations: g.display ? svc().stationList() : [] }); } catch (e) { fail(res, e); }
    });
    // 설정 화면 「지도에서 선택하기」의 관할 구역(2026-10-17) — 관할 목록과 같은 노출 판정. 지도 탭을 열 때만 부른다(약 158KB, 압축 약 33KB).
    router.get('/api/station-briefing/areas', (req, res) => {
        try { const g = gate(req); res.set('Cache-Control', 'no-store').json({ ok: true, audience: g.audience, display: g.display, areas: g.display ? svc().stationAreas() : [] }); } catch (e) { fail(res, e); }
    });
    router.get('/api/station-briefing', (req, res) => {
        try {
            const g = gate(req), key = req.query.station, day = req.query.day || 'auto';
            res.set('Cache-Control', 'no-store');
            if (!g.display) return res.json({ ok: true, audience: g.audience, display: false, briefing: null });
            if (typeof key !== 'string' || !key) return res.status(400).json({ ok: false, error: '관할(station) 필요' });
            if (!['auto', 'today', 'tomorrow'].includes(day)) return res.status(400).json({ ok: false, error: 'day 는 auto·today·tomorrow' });
            if (!svc().stations().some((s) => s.key === key)) return res.status(404).json({ ok: false, error: '관할 없음' });
            const r = svc().pick({ key, day });
            let now = null; try { now = nowLine ? nowLine(key, r) : null; } catch (_) { now = null; }
            // beach(설계서 §18, 2026-10-18) = 연안 카드 관광지 id → 해수욕장 안내 줄(개장·입수 참고). 저장된 판은 고치지 않고 응답 때 붙인다(늘 최신 예보·수온 — AI 입력에는 없음).
            const beach = beachOf(r);
            // nextPublishAt(§11.10.9 ⑦) = 다음 정시 판 공개 시각 — 화면 머리 「(다음 브리핑 갱신 HH:MM 또는 특보 변경 시)」
            res.json({ ok: true, audience: g.audience, display: true, ...r, now, beach, nextPublishAt: R.nextPublishAt(clock()) });
        } catch (e) { fail(res, e); }
    });
    // 「지금 밀집」만 다시(§11.10.24 — 2026-10-18 사용자 *"실시간으로 데이터를 업데이트 시킬 수 있는 거 아닌가? … 시간도 계속 바뀌어가면서"*).
    //   화면이 브리핑을 보고 있는 동안 1분마다 부른다 — 브리핑 본문 없이 now 만. since = 화면이 가진 now.at(실시간 선박 자료 시각).
    //   실시간 자료 시각이 그대로면 {unchanged:true}(관할 척수 계산을 하지 않는다), 바뀌었으면 브리핑 GET 과 같은 now(nowLine 같은 함수), 낡았거나 오늘 판이 아니면 null.
    router.get('/api/station-briefing/now', (req, res) => {
        try {
            const g = gate(req), key = req.query.station, day = req.query.day || 'auto', since = typeof req.query.since === 'string' ? req.query.since : '';
            res.set('Cache-Control', 'no-store');
            if (!g.display) return res.json({ ok: true, audience: g.audience, display: false, now: null });
            if (typeof key !== 'string' || !key) return res.status(400).json({ ok: false, error: '관할(station) 필요' });
            if (!['auto', 'today', 'tomorrow'].includes(day)) return res.status(400).json({ ok: false, error: 'day 는 auto·today·tomorrow' });
            if (!svc().stations().some((s) => s.key === key)) return res.status(404).json({ ok: false, error: '관할 없음' });
            let now = null; try { now = nowLine ? nowLine(key, svc().pick({ key, day }), { since }) : null; } catch (_) { now = null; }
            res.json({ ok: true, audience: g.audience, display: true, now });
        } catch (e) { fail(res, e); }
    });
    // 오류 md 한 번 받기(§11.10.7 — 앱 안에서 [md로 저장]). 열쇠가 없거나 지났으면 404 글.
    router.get('/api/station-briefing/download/:token', (req, res) => {
        const now = Date.now(), d = downloads.get(String(req.params.token || ''));
        for (const [k, v] of downloads) if (v.exp < now) downloads.delete(k);
        res.set('Cache-Control', 'no-store');
        if (!d || d.exp < now) return res.status(404).type('text/plain; charset=utf-8').send('파일이 만료됐거나 이미 받았습니다 — 관리자 화면에서 [md로 저장]을 다시 누르세요.');
        downloads.delete(String(req.params.token));
        res.set('Content-Type', 'text/markdown; charset=utf-8').set('Content-Disposition', "attachment; filename=\"" + d.name + "\"; filename*=UTF-8''" + encodeURIComponent(d.name)).send(d.text);
    });
    const admin = '/api/admin/station-briefing';
    router.use(admin, authorize);
    router.get(admin + '/config', (req, res) => { try { const s = svc().status(); res.set('Cache-Control', 'no-store').json({ ok: true, config: s.config, choices: s.choices }); } catch (e) { fail(res, e); } });
    // 「AI 브리핑」 탭의 관할 하나 미리보기(화면 2단계, 2026-10-16) — 노출 범위가 「노출 안 함」이어도 관리자는 목록·브리핑을 본다(공개 경로는 노출 판정을 거친다).
    router.get(admin + '/stations', (req, res) => { try { res.set('Cache-Control', 'no-store').json({ ok: true, stations: svc().stationList() }); } catch (e) { fail(res, e); } });
    router.get(admin + '/preview', (req, res) => {
        try {
            const key = req.query.station, day = req.query.day || 'auto';
            res.set('Cache-Control', 'no-store');
            if (typeof key !== 'string' || !key) return res.status(400).json({ ok: false, error: '관할(station) 필요' });
            if (!['auto', 'today', 'tomorrow'].includes(day)) return res.status(400).json({ ok: false, error: 'day 는 auto·today·tomorrow' });
            if (!svc().stations().some((s) => s.key === key)) return res.status(404).json({ ok: false, error: '관할 없음' });
            const r = svc().pick({ key, day, withPending: true });
            res.json({ ok: true, ...r, beach: beachOf(r), nextPublishAt: R.nextPublishAt(clock()) });   // 공개 예정 판(§11.10.4)이 있으면 그것을 「예정」으로(pending·publishAt)
        } catch (e) { fail(res, e); }
    });
    router.put(admin + '/config', express.json({ limit: '8kb' }), (req, res) => { try { res.json({ ok: true, config: svc().writeConfig(req.body || {}) }); } catch (e) { fail(res, e); } });
    // ?only=progress — 진행 게이지가 실행 중 2.5초마다 부른다(§11.10.7). 전체 status 는 최근 3일 오류 전부를 실어 무거워 진행만 준다.
    router.get(admin + '/status', (req, res) => { try { res.set('Cache-Control', 'no-store').json({ ok: true, ...(req.query.only === 'progress' ? svc().progressNow() : { ...svc().status(), autofixBrief: autofixBrief() }) }); } catch (e) { fail(res, e); } });
    // 오류 md 맡기기(§11.10.7) — {name:'station_briefing_errors_20261017_1831.md', text} → {token}. 이름은 영문·숫자·_-. 와 .md 만(머리글에 그대로 넣으므로).
    //   또는 몸통이 글 그대로(Content-Type text/markdown) + ?name= (§11.10.48 — 5MB 넘는 누적 md).
    router.post(admin + '/download', express.json({ limit: '5mb' }), express.text({ type: 'text/markdown', limit: DOWNLOAD_TEXT_MAX }), (req, res) => {
        try {
            const b = typeof req.body === 'string' ? { name: req.query.name, text: req.body } : req.body || {}, name = typeof b.name === 'string' && /^[A-Za-z0-9_.-]{1,80}\.md$/.test(b.name) ? b.name : 'station_briefing_errors.md';
            if (typeof b.text !== 'string' || !b.text) return res.status(400).json({ ok: false, error: '글(text) 필요' });
            const now = Date.now(), bytes = Buffer.byteLength(b.text); for (const [k, v] of downloads) if (v.exp < now) downloads.delete(k);
            const total = () => [...downloads.values()].reduce((a, v) => a + v.bytes, 0);
            while (downloads.size && (downloads.size >= DOWNLOAD_MAX || total() + bytes > DOWNLOAD_TOTAL_BYTES)) downloads.delete(downloads.keys().next().value);   // 오래된 것부터 — 메모리 안전망
            const token = crypto.randomBytes(16).toString('hex'); downloads.set(token, { name, text: b.text, bytes, exp: now + DOWNLOAD_TTL_MS });
            res.set('Cache-Control', 'no-store').json({ ok: true, token, path: '/api/station-briefing/download/' + token, expiresInSec: DOWNLOAD_TTL_MS / 1000 });
        } catch (e) { fail(res, e); }
    });
    // 누적 오류 md 내보내기(§11.10.48) — 처리 안 된 오류 전부(탈락 글 포함이라 수 MB 일 수 있다)와 유형 번호. 처리 안 된 오류가 없으면 404 글.
    router.post(admin + '/error-log/export', (req, res) => {
        try { const r = svc().exportErrors(); res.set('Cache-Control', 'no-store'); if (!r) return res.status(404).json({ ok: false, error: '처리 안 된 오류가 없습니다' }); res.json({ ok: true, ...r }); } catch (e) { fail(res, e); }
    });
    // 관리자 버튼 처리 완료(§11.10.48) — 몸통 {groups?:['G01',…], note?} · groups 가 없으면 그 내보내기의 남은 유형 전부. 없는 내보내기는 404.
    router.post(admin + '/error-log/exports/:id/resolve', express.json({ limit: '8kb' }), (req, res) => {
        try {
            const b = req.body || {}, groups = Array.isArray(b.groups) ? b.groups.filter((g) => typeof g === 'string').slice(0, 200) : null;
            const r = svc().resolveExport(String(req.params.id || ''), groups, typeof b.note === 'string' ? b.note : '');
            res.set('Cache-Control', 'no-store');
            if (!r.ok) return res.status(404).json({ ok: false, error: '없는 내보내기 번호(보관 기간 90일이 지났거나 이 서버에서 만든 것이 아님)' });
            res.json({ ok: true, resolved: r.resolved, already: r.already, unknown: r.unknown });
        } catch (e) { fail(res, e); }
    });
    // 실행 중이면 409 + 지금 상태(독립 검토 B11) — 예전에는 202 「시작함」이라고 답하고 실제로는 건너뛰었다.
    router.post(admin + '/run', (req, res) => {
        try {
            const st = svc().status();
            if (st.running) return res.status(409).set('Cache-Control', 'no-store').json({ ok: false, started: false, running: true, error: '이미 실행 중', lastRun: st.lastRun || null });
            const p = svc().run({ kind: 'manual' });
            p.then((r) => { if (r && r.skipped) console.warn('[station_briefing] 관리자 실행 건너뜀: ' + r.skipped); }, (e) => console.error('[station_briefing] 관리자 실행 실패:', e && e.message));
            res.status(202).json({ ok: true, started: true });
        } catch (e) { fail(res, e); }
    });
    // 「오류 자동 처리」 칸(§11.10.59 — 관리자만): 마지막 세션 검사·최근 기록·PR(머지 버튼). 열 때마다 열린 PR 을 GitHub 에서 다시 읽는다(실패해도 기록은 준다).
    router.get(admin + '/autofix', async (req, res) => {
        try { try { await af().refresh(); } catch (e) { console.error('[station_briefing] 자동 처리 PR 새로 읽기 실패(기록만 줌):', e && e.message); } res.set('Cache-Control', 'no-store').json({ ok: true, ...af().status() }); }
        catch (e) { console.error('[station_briefing] 자동 처리 칸 읽기 실패:', e && e.message); fail(res, e); }
    });
    router.post(admin + '/autofix/prs/:n/merge', async (req, res) => {
        try { const n = Number(req.params.n), r = await af().mergeNow(Number.isInteger(n) ? n : -1, '관리자(앱)'); res.set('Cache-Control', 'no-store').status(r.ok ? 200 : (r.status || 409)).json(r); }
        catch (e) { console.error('[station_briefing] 자동 처리 PR 머지 버튼 실패:', e && e.message); fail(res, e); }
    });
    // 결정 답(§11.10.62 — 2026-11-22 사용자 「맞다, 아니다, 기타 의견을 기록하여 전송 … 다음 절차가 자동으로」) — 몸통 {choice:'allow'|'block'|'other', text}.
    //   「아니다(막기)」는 곧바로 끝나고 그 결정이 걸린 유형을 처리 완료(by 'decision')로 닫는다 · 「맞다」·「기타」는 다음 새벽 05:48 세션이 반영한다.
    router.post(admin + '/autofix/decisions/:id/answer', express.json({ limit: '8kb' }), (req, res) => {
        try {
            const b = req.body || {}, r = af().answer(String(req.params.id || ''), String(b.choice || ''), typeof b.text === 'string' ? b.text : '', '관리자(앱)');
            if (r.ok && r.close) {
                let why = null;
                try { const x = svc().resolveExport(r.close.exportId, [r.close.code], '사장님 결정: 아니다(막기) — 「' + r.decision.title + '」', 'decision'); if (!x.ok) why = '내보내기 ' + r.close.exportId + ' 가 없음'; else if ((x.unknown || []).length) why = r.close.exportId + ' 에 유형 ' + x.unknown.join('·') + ' 가 없음'; }
                catch (e) { why = String((e && e.message) || e).slice(0, 80); console.error('[station_briefing] 결정 「막기」 처리 완료 기록 실패(답은 저장됨):', why); }
                if (why) try { af().closeIssue('결정 「' + r.decision.title + '」 막기는 저장했지만 그 오류를 닫지 못함 — ' + why); } catch (e) { console.error('[station_briefing] 닫기 실패 알림 기록 실패:', e && e.message); }
            }
            res.set('Cache-Control', 'no-store').status(r.ok ? 200 : (r.status || 400)).json(r.ok ? { ok: true, decision: r.decision } : { ok: false, error: r.error });
        } catch (e) { console.error('[station_briefing] 결정 답 받기 실패:', e && e.message); fail(res, e); }
    });
    router.post(admin + '/autofix/prs/:n/dismiss', (req, res) => {
        try { const n = Number(req.params.n), r = af().dismiss(Number.isInteger(n) ? n : -1); res.set('Cache-Control', 'no-store').status(r.ok ? 200 : (r.status || 409)).json(r); }
        catch (e) { fail(res, e); }
    });
    // ── 세션 시험(2026-11-17 사용자 「실제로 얼마나 걸리는지 … 실제로 돌려보면서」) — 재기만 한다: 사용자 화면·날짜 파일·오류 기록에 쓰지 않는다.
    //   GET trial-job?kind=morning|evening|night → 정시 판 재료로 만든 묶음별 지시문 · POST trial-result → 서버 검사로 판정·시간 기록 · GET trials → 기록 20개.
    const trial = '/api/station-briefing/automation';
    router.get(trial + '/trial-job', authorizeTrial, async (req, res) => {
        try { res.set('Cache-Control', 'no-store').json({ ok: true, ...(await svc().trialJob({ kind: String(req.query.kind || 'evening') })) }); }
        catch (e) { console.error('[station_briefing] 세션 시험 일감 실패:', e && e.message); fail(res, e); }
    });
    router.post(trial + '/trial-result', authorizeTrial, express.json({ limit: '5mb' }), (req, res) => {
        try { res.set('Cache-Control', 'no-store').json(svc().trialResult(req.body)); }
        catch (e) { console.error('[station_briefing] 세션 시험 결과 실패:', e && e.message); fail(res, e); }
    });
    router.get(trial + '/trial-compare', authorizeTrial, (req, res) => {
        try { res.set('Cache-Control', 'no-store').json({ ok: true, ...svc().trialCompare(String(req.query.job_id || '')) }); }
        catch (e) { console.error('[station_briefing] 세션 시험 비교 실패:', e && e.message); fail(res, e); }
    });
    // ── 세션 정시 판(2026-11-19 사용자 「나까지 이어서 만들자」 — 설계서 §11.10.56) — 운영. 판 종류는 서버가 시계로 정하고(쿼리 없음), 일감은 파일에 두며, 답은 일감 하나에 한 번.
    //   GET job → 지금 판 일감(만들기 시작 30분 전~시작 전, 아니면 404 · 답을 낸 뒤면 409) · POST job-result → 검사 판정(늦으면 409) · GET jobs → 최근 30개 요약.
    router.get(trial + '/job', authorizeTrial, async (req, res) => {
        try { res.set('Cache-Control', 'no-store').json({ ok: true, ...(await svc().sessionJob()) }); }
        catch (e) { if (!e.status || e.status >= 500) console.error('[station_briefing] 세션 일감 실패:', e && e.message); fail(res, e); }
    });
    router.post(trial + '/job-result', authorizeTrial, express.json({ limit: '5mb' }), (req, res) => {
        try {
            const r = svc().sessionResult(req.body);
            // [클로드 방 보고함] 정시 판 세션의 답을 받았다는 한 줄(푸시 없음 · 실패해도 응답은 그대로 — claude_relay.note). 한 곳도 통과하지 못했으면 「실패」로 적는다.
            require('../services/claude_relay').note('연안 브리핑 정시 판', r.passed > 0 ? 'done' : 'failed', '세션 답을 받았습니다 — 검사 통과 ' + r.passed + '곳 · 실패 ' + r.failed + '곳 · 빠짐 ' + r.missing + '곳.');
            res.set('Cache-Control', 'no-store').json(r);
        }
        catch (e) { if (!e.status || e.status >= 500) console.error('[station_briefing] 세션 답 받기 실패:', e && e.message); fail(res, e); }
    });
    router.get(trial + '/jobs', authorizeTrial, (req, res) => {
        try { res.set('Cache-Control', 'no-store').json({ ok: true, jobs: svc().jobLog() }); }
        catch (e) { fail(res, e); }
    });
    // ── 누적 오류 자동 처리(2026-11-20 사용자 「가, 나 진행」 — 설계서 §11.10.59): 매일 뜨는 예약 작업 세션이 처리 안 된 오류를 받아 가 검사기를 고치고 PR 을 낸다.
    //   관리자 POST error-log/export 와 같은 일(내보내기 기록을 남겨 머지 때 「이 내보내기에 든 것」만 처리 완료) — 자동화 열쇠로도 열린다. 없으면 404.
    router.post(trial + '/error-export', authorizeTrial, (req, res) => {
        try {
            const r = svc().exportErrors(); res.set('Cache-Control', 'no-store'); if (!r) return res.status(404).json({ ok: false, error: '처리 안 된 오류가 없습니다' });
            try { af().started(r.export.id); } catch (e) { console.error('[station_briefing] 자동 처리 시작 기록 실패(내보내기는 줌):', e && e.message); }   // 자동 머지 조건(그 세션의 PR 인가)에 쓴다
            res.json({ ok: true, ...r });
        } catch (e) { fail(res, e); }
    });
    // 세션 결과 보고(늘 — PR·nothing·skipped·failed). PR 이면 조건부 자동 머지 담당에 넘긴다(§11.10.59). 본문 검사 실패는 400.
    router.post(trial + '/autofix-done', authorizeTrial, express.json({ limit: '256kb' }), async (req, res) => {   // 결정 글(배경·실제 문장 …)이 실려 64kb 를 넘을 수 있다(독립 검토 하9)
        try {
            const r = await af().done(req.body);
            // 판정 자동 닫기(§11.10.62 — 사용자 「처리한 건은 … 자동으로 목록에서 삭제」): 세션이 그대로 둔 유형을 그 판정 글과 함께 처리 완료(by 'auto')
            if (r.ok && r.close) {
                const KIND_NOTE = { ai: '세션 판정: AI 가 실제로 규칙을 어김 — 고칠 코드 없음', external: '세션 판정: AI 호출 문제(시간초과·응답 깨짐 등) — 고칠 코드 없음' };
                const problems = [];
                for (const kind of Object.keys(KIND_NOTE)) {
                    const codes = r.close.groups.filter((g) => g.kind === kind).map((g) => g.code);
                    if (!codes.length) continue;
                    try { const x = svc().resolveExport(r.close.exportId, codes, KIND_NOTE[kind], 'auto'); if (!x.ok) problems.push('내보내기 ' + r.close.exportId + ' 가 없음'); else if ((x.unknown || []).length) problems.push(r.close.exportId + ' 에 유형 ' + x.unknown.join('·') + ' 가 없음'); }
                    catch (e) { problems.push(String((e && e.message) || e).slice(0, 80)); console.error('[station_briefing] 세션 판정 자동 닫기 실패(결과는 받음):', e && e.message); }
                }
                // 아무것도 못 닫았으면 화면에 알린다(독립 검토 하7 — 조용히 지나가면 「세션 처리 전」 꼬리표가 사실과 달라진다). 잘 닫혔으면 지운다.
                try { af().closeIssue(problems.length ? '세션 판정 자동 닫기 일부 실패 — ' + [...new Set(problems)].join(' · ') : null); } catch (e) { console.error('[station_briefing] 닫기 실패 알림 기록 실패:', e && e.message); }
                r.closeProblems = problems;
            }
            // [클로드 방 보고함] 자동 처리 세션의 끝 보고를 한 줄 옮겨 적는다(푸시는 자동 처리 담당이 이미 한다 — claude_relay.note 는 푸시 없음)
            if (r.ok) {
                const b = req.body || {}, LABEL = { pr: '변경 제안(PR)을 올렸습니다.', nothing: '고칠 것이 없었습니다.', skipped: '처리할 오류가 없어 건너뛰었습니다.', failed: '실패했습니다.' };
                require('../services/claude_relay').note('AI 브리핑 오류 자동 처리', b.outcome === 'failed' ? 'failed' : 'done', (typeof b.summary === 'string' && b.summary) || LABEL[b.outcome] || '', { pr_url: b.pr_url });
            }
            res.set('Cache-Control', 'no-store').status(r.ok ? 200 : (r.status || 400)).json(r.ok ? r : { ok: false, error: r.error });
        }
        catch (e) { console.error('[station_briefing] 자동 처리 결과 받기 실패:', e && e.message); fail(res, e); }
    });
    // 결정 답 받아 가기(§11.10.62 — 세션이 반영할 「맞다」·「기타」, 아직 안 끝난 것) · 결정만 따로 올리기(세션 — 결과 보고와 별개)
    router.get(trial + '/autofix-answers', authorizeTrial, (req, res) => {
        try { const list = af().answers(); res.set('Cache-Control', 'no-store').json({ ok: true, count: list.length, answers: list, known: typeof af().known === 'function' ? af().known() : [] }); } catch (e) { fail(res, e); }
    });
    router.post(trial + '/autofix-decisions', authorizeTrial, express.json({ limit: '256kb' }), async (req, res) => {
        try { const r = await af().addDecisions(req.body); res.set('Cache-Control', 'no-store').status(r.ok ? 200 : (r.status || 400)).json(r); } catch (e) { console.error('[station_briefing] 결정 올리기 실패:', e && e.message); fail(res, e); }
    });
    router.get(trial + '/trials', authorizeTrial, (req, res) => {
        try { res.set('Cache-Control', 'no-store').json({ ok: true, trials: svc().trialLog() }); }
        catch (e) { console.error('[station_briefing] 세션 시험 기록 실패:', e && e.message); fail(res, e); }
    });
    return router;
}
/**
 * 「지금 밀집」 글 — 두 줄(줄바꿈 \n, 화면 .sb-now 는 white-space:pre-line). 2026-10-17 사용자 결정(설계서 §11.10.9): 원문 *"교통칸 6개는 … 이해가 잘 안 되잖아 … 해역 격자 6개라고 하면 안 될까?
 * 적절한 표현이 있으면 그렇게 해도 돼"* → 「선박이 있는 해역 격자 N개」. gridCount = 실시간 선박 교통 응답(MTIS, sea_realtime_collector)에서 이 관할에 든 격자(GR4 칸, 0.025° — 약 2.3×2.8km) 줄 수
 * (marine_fusion.briefing current.gridCount = rows.length). 공단 응답은 배가 없는 칸을 보내지 않는다 — 2026-10-15 운영 응답 3,890칸 중 0척 칸 0개(traffic_history.design.md 정정 기록).
 * 둘째 줄은 14척 이상인 가장 붐비는 해역(있을 때만). 종전 「지금(20:45 기준) … 35척(교통 칸 7개) — … 27척으로 충돌·접촉 주의」 한 줄.
 * 예: nowLineText({at:'20:45', count:35, gridCount:7, busiest:{name:'죽변항 북서방 0.7해리 해역(69-9해구)', count:27}})
 *     → '20:45 기준 관할 해역 선박 35척 · 선박이 있는 해역 격자 7개\n죽변항 북서방 0.7해리 해역(69-9해구) 27척 — 충돌·접촉 주의' · 시각 없음 → '지금 관할 해역 선박 …'
 * @param {object} o - {at:'HH:MM'|'', count, gridCount, busiest:{name,count}|null} @returns {string} [연계] ← defaultNowLine · scripts/test_station_briefing.js
 */
function nowLineText({ at, count, gridCount, busiest }) {
    return (at ? at + ' 기준' : '지금') + ' 관할 해역 선박 ' + count + '척 · 선박이 있는 해역 격자 ' + gridCount + '개' + (busiest ? '\n' + busiest.name + ' ' + busiest.count + '척 — 충돌·접촉 주의' : '');
}
/**
 * 「지금 밀집」 한 줄(§11.6-8 Q6 — 브리핑을 열 때 규칙 문장, AI 없음, 오늘 판에서만). 해상 통합 briefing() 의 지금 척수를 쓴다. 글은 nowLineText(§11.10.9 — 두 줄).
 * 예: '14:05 기준 관할 해역 선박 37척 · 선박이 있는 해역 격자 12개\n한림항 북서방 1.2해리 해역(232-2해구) 18척 — 충돌·접촉 주의'
 * §11.10.24: o.since(화면이 가진 now.at)가 지금 실시간 자료 시각과 같고 자료가 정상이면 {unchanged:true, at} — GET /now 가 1분마다 불러도 관할 척수 계산은 새 자료 때만.
 * @param {string} key @param {object} r - pick 결과 @param {object} [o] - {since} @returns {object|null} [연계] ← 기본 라우터(GET 브리핑·GET /now) / → marine_fusion.tables(자료 시각)·briefing·nowLineText
 */
function defaultNowLine(key, r, o) {
    const SB = require('../services/station_briefing');
    const now = Date.now(); if (!r.briefing || r.date !== R.kstDate(now)) return null;
    const st = SB.forDefault().stations().find((s) => s.key === key); if (!st) return null;
    const { stores } = require('./risk_forecast');
    // §11.10.24 가벼운 다시 묻기(GET /now): 화면이 가진 자료 시각(since)과 실시간 자료 시각이 같고 자료가 정상이면 관할 척수를 다시 세지 않는다
    if (o && o.since) { const s = stores.marine.tables().status; if (s && s.status === 'ok' && (s.sourceAt || s.collectedAt) === o.since) return { unchanged: true, at: o.since }; }
    return nowLineFrom(stores.marine.briefing(st.idx, R.isoKst(now)));
}
/**
 * 해상 통합 관할 브리핑(marine_fusion.briefing) 결과 하나로 「지금 밀집」 객체를 만든다(순수 — 시험이 가짜 결과로 부른다).
 * §11.10.9 ⑥(2026-10-17 사용자 *"관할 해역 선박 27척 이렇게 나오는 부분에 하이퍼링크 처리해서 팝업으로 해당 관할이 나오고, 그 지도의 선박이 있는 격자를 표시한 뒤 그 격자 안에 선박수를 표출"*):
 *   cells = 같은 스냅숏의 선박이 있는 격자 [{id, box, count}](current.cells — 합 = count, 수 = gridCount), busiest.id = 가장 붐비는 해역 위치(point)가 든 격자 — 화면 팝업 지도가 그 격자를 깜빡인다.
 * 예: nowLineFrom({current:{status:'ok',count:35,gridCount:7,cells:[…],sourceAt:'2026-10-17T20:45:00+09:00'}, regions:[{location:'죽변항 북서방 0.7해리 해역(69-9해구)', point:{lon,lat}, current:{count:27}}]})
 *     → {at:'2026-10-17T20:45:00+09:00', count:35, gridCount:7, cells:[…], busiest:{name:'죽변항 …', count:27, id:'GR4_…'}, text:'20:45 기준 …\n죽변항 … 27척 — 충돌·접촉 주의'}
 * @param {object} b - marine_fusion.briefing 결과 @returns {object|null} 실시간 자료가 낡거나 없으면 null [연계] ← defaultNowLine / → nowLineText
 */
function nowLineFrom(b) {
    if (!b || !b.current || b.current.status !== 'ok' || b.current.count === null) return null;
    const busy = (b.regions || []).filter((x) => x.current && !x.current.harbor && x.current.count >= 14)   // 항구 칸(정박·계류)은 붐비는 해역이 아니다 — 2026-10-19 사용자 「예보 혼잡까지 전부」
        .sort((a, c) => c.current.count - a.current.count)[0];
    const at = (b.current.sourceAt || b.current.collectedAt || '').slice(11, 16), cells = Array.isArray(b.current.cells) ? b.current.cells : [];
    const p = busy && busy.point, cell = p ? cells.find((c) => p.lon >= c.box[0] && p.lon <= c.box[2] && p.lat >= c.box[1] && p.lat <= c.box[3]) : null;
    const busiest = busy ? { name: busy.location, count: busy.current.count, id: cell ? cell.id : null } : null;
    return { at: b.current.sourceAt || b.current.collectedAt || null, count: b.current.count, gridCount: b.current.gridCount, cells, busiest, text: nowLineText({ at, count: b.current.count, gridCount: b.current.gridCount, busiest }) };
}
const router = createRouter({ nowLine: defaultNowLine });
module.exports = router; module.exports.createRouter = createRouter; module.exports.nowLineText = nowLineText; module.exports.nowLineFrom = nowLineFrom;
