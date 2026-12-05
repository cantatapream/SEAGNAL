/**
 * ============================================================================
 * 파일명: local_server/routes/bulletin_watch.js
 * 역할  : 통보문 관찰기(services/bulletin_watch) 기록을 관리자가 내려받는 창구.
 *         한 파일(마크다운)에 쉬운 설명 줄과 원본(JSON 줄)을 함께 담아 사람·AI 가 모두 읽을 수 있게 한다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/bulletin_watch(기록 읽기) · services/bulletin_ai_trial(참고사항 AI 시험) · services/bulletin_status(통보문 기준 특보현황) ·
 *                   services/bulletin_compare(MMIS ↔ 통보문 비교) · services/bulletin_ai_live(참고사항 AI 실시간) · services/admin_auth(관리자 확인) ·
 *                   services/nariya_autorun(자동 반영 열쇠 확인 — 보고서 내려받기만)
 *  - 서버 API      : GET /api/admin/bulletin-watch/report.md?day=YYYY-MM-DD|all ·
 *                    GET /api/admin/bulletin-ai-trial(상태) · POST /api/admin/bulletin-ai-trial/start · POST /api/admin/bulletin-ai-trial/stop ·
 *                    GET /api/admin/bulletin-ai-trial/report.md — 모두 ?trial=1(1차 ChatGPT, 기본)|2(2차 클로드 키2) ·
 *                    GET·POST /api/admin/bulletin-ai/config(「AI 특보 분석」 순서 — services/bulletin_ai) ·
 *                    GET /api/admin/bulletin-status(통보문 기준 특보현황 + MMIS 와 다른 곳 diff — 메인 화면 [통보문] 버튼은 2026-11-30 없앰, 지금 화면에서 부르는 곳 없음) · GET /api/admin/bulletin-compare/report.md(MMIS ↔ 통보문 비교) ·
 *                    GET /api/admin/bulletin-ai-live/report.md(참고사항 AI 실시간 해석 기록)
 *                    GET·POST /api/admin/warning-source(특보 기준 스위치 — MMIS / 통보문, 2026-11-30 · services/warning_source · bulletin_live) ·
 *                    GET /api/admin/bulletin-decide/list · GET …/item?key= · POST …/preview · POST …/apply · POST …/dismiss · POST …/undo(「관리자 확인 필요」 건 결정 — services/bulletin_admin_decide, 관리자 토큰만, 2026-12-01) ·
 *                    GET /api/admin/bulletin-zone-trial(상태) · POST …/start · POST …/stop · GET …/report.md(「구역 판독」 AI 시험 — services/bulletin_zone_trial, 2026-11-30) ·
 *                    ※ 보고서 4종(bulletin-watch·bulletin-compare·bulletin-ai-live·bulletin-ai/compare 의 report.md)은 관리자 토큰 또는 자동 반영 열쇠(X-Automation-Token — 읽기만, 2026-11-30)
 *                    GET /api/admin/dmdw-wcmt/list?stn&from&to&sub · GET …/detail?stn&code(**임시** — 방재기상플랫폼 지난 날씨해설 받기, 자동 반영 열쇠로 읽기, 2026-12-05 · 다 받으면 지운다) ·
 *                    ※ 「구역 판독」 시험 네 경로도 같은 열쇠로 연다 — 이 시험만은 시작·멈춤까지(사용자 2026-11-30 「그 키를 이용 시험해서 결과를 알려줄래?」)
 *  - 마크업        : 없음
 *  - 나를 쓰는 곳  : server.js(등록) · client/js/admin/admin_bulletin_watch.js(특보 관리 → 통보문 관찰 탭) · 검사 test_bulletin_watch·test_bulletin_ai_trial
 * [로드 순서] server.js 에서 routes/admin 보다 먼저 등록한다(자체 인증).
 * ============================================================================
 */
'use strict';
const express = require('express');
const adminAuth = require('../services/admin_auth');

const KIND_WORD = { new: '새 통보문', filled: '빈 통보문이 채워짐', detail_changed: '내용 바뀜', list_changed: '목록 글자 바뀜', gone: '목록에서 사라짐', error: '오류',
    catch_up: '끊긴 동안 보충 시작', catch_up_done: '보충 마침', catch_up_gave_up: '보충을 못 마치고 그만둠' };

/**
 * 기록(사건 배열)을 마크다운 보고서로 만든다.
 * 예: reportMarkdown([{ at:'2026-11-15T21:03:00.000Z', kind:'new', 설명:'…' }], 'all') → '# 통보문 관찰 기록 …'
 * @param {Array<object>} events  @param {string} day
 * @returns {string}
 * [연계] ← GET /api/admin/bulletin-watch/report.md
 */
function reportMarkdown(events, day) {
    const count = {}; for (const e of events) count[e.kind] = (count[e.kind] || 0) + 1;
    const filled = events.filter((e) => e.kind === 'filled');
    const emptyNew = events.filter((e) => e.kind === 'new' && e.empty);   // 관찰 시작 때 이미 빈 채로 있던 것도 센다(채워짐과 짝이 맞게)
    const base = events.filter((e) => e.baseline).length;
    const caught = events.filter((e) => e.kind === 'new' && e.catchUp && !e.baseline).length;   // 끊긴 동안의 것을 나중에 한꺼번에 받은 것 — 「새 통보문」 수에서 뺀다(그날 나온 것이 아니다)
    const out = [
        `# 통보문 관찰 기록 (${day === 'all' ? '전체' : day})`, '',
        '방재기상플랫폼 특보·예비특보 통보문을 1분마다 보며 처음 보인 모습과 바뀐 모습을 남긴 기록입니다(시각은 KST). 관찰만 하고 앱 특보현황·푸시는 바꾸지 않습니다.', '',
        '## 요약', '',
        ...Object.keys(KIND_WORD).map((k) => `- ${KIND_WORD[k]}: ${k === 'new' ? (count[k] || 0) - base - caught : (count[k] || 0)}건`),
        `- (관찰 시작 때 이미 있던 통보문: ${base}건 — 새 통보문에서 뺐다)`,
        ...(caught ? [`- (끊긴 동안 나온 것을 나중에 받은 통보문: ${caught}건 — 새 통보문에서 뺐다)`] : []),
        `- 처음 볼 때 비어 있던 통보문: ${emptyNew.length}건 · 그중 채워진 것: ${filled.length}건` +
            (filled.length ? ` (채워지기까지 ${filled.map((e) => e.emptyMinutes + '분').join(', ')})` : ''), '',
        '## 사건 (쉬운 설명)', '',
        ...events.filter((e) => e.kind !== 'error').map((e) => `- ${String(e.at).slice(0, 16).replace('T', ' ')} [${KIND_WORD[e.kind] || e.kind}] ${e.설명 || ''}`),
        '', '## 오류', '',
        ...events.filter((e) => e.kind === 'error').map((e) => `- ${String(e.at).slice(0, 16).replace('T', ' ')} ${e.설명 || ''} — ${e.message || ''}`),
        '', '## 부록: 원본 기록(한 줄 = 한 사건, JSON)', '', '```jsonl', ...events.map((e) => JSON.stringify(e)), '```', '',
    ];
    return out.join('\n');
}

/**
 * 라우터를 만든다. 검사에서는 관찰기(watch)와 관리자 인증을 바꿔 끼운다.
 * 예: createRouter({ watch: { days: () => [], readDay: () => [] }, authorize: (q, s, n) => n(), readAuth: (q, s, n) => n() })
 * @returns {import('express').Router}
 * [연계] ← server.js / → services/bulletin_watch
 */
function createRouter({ bulletinAi = require('../services/bulletin_ai'), watch = require('../services/bulletin_watch'), trial = require('../services/bulletin_ai_trial'), status = require('../services/bulletin_status'), compare = require('../services/bulletin_compare'), aiLive = require('../services/bulletin_ai_live'), zoneTrial = require('../services/bulletin_zone_trial'), decide = require('../services/bulletin_admin_decide'), live = require('../services/bulletin_live'), source = require('../services/warning_source'), authorize = adminAuth.requireAdminToken,
    readAuth = (req, res, next) => require('../services/nariya_autorun').requireAdminOrAutomation(req, res, next), dmdw = null } = {}) {
    const router = express.Router();
    // 보고서 4종(관찰 기록·MMIS↔통보문 비교·참고사항 AI 해석·AI 비교 시험)은 「내려받기만」 자동 반영 열쇠(X-Automation-Token)로도 연다 — readAuth.
    //   사용자 2026-11-30 「1로.」(관리자 화면 다운로드가 인터넷이 느려 안 될 때 AI 세션이 서버에서 직접 받아 분석하게 — 법률 쪽 「읽기만」과 같은 방식).
    //   그 밖의 경로(시험 시작·멈춤·설정 바꾸기·특보현황)는 그대로 관리자 토큰만(authorize). 열쇠가 없거나 32자 미만이면 자동 반영 쪽은 언제나 거절(nariya_autorun.automationOk).
    router.get('/api/admin/bulletin-watch/report.md', readAuth, (req, res) => {
        const day = String(req.query.day || 'all');
        if (day !== 'all' && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ ok: false, error: 'day 는 YYYY-MM-DD 또는 all' });
        const days = day === 'all' ? watch.days() : [day];
        const events = days.flatMap((d) => watch.readDay(d));
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Content-Disposition', `attachment; filename="bulletin_watch_${day}.md"`);
        res.send(reportMarkdown(events, day));
    });
    // 참고사항 AI 시험(표본 200건) — 시작은 바로(사용자 확정 2026-11-15 「ㄱ」), 한 건씩 차례로. 특보현황·푸시에는 반영 안 함.
    // ?trial=1(1차 ChatGPT·200건, 기본) | 2(2차 클로드 키2·161건) — 2026-11-15
    const tid = (req) => { const t = String(req.query && req.query.trial || '1'); return ['1', '2', '3', '4'].includes(t) ? t : '1'; };   // 3 = 2025년 새 표현(2026-11-16) · 4 = 「AI 특보 분석」 설정 순서(2026-11-15)
    router.get('/api/admin/bulletin-ai-trial', authorize, (req, res) => res.json({ ok: true, trial: tid(req), ...trial.status(tid(req)) }));
    router.post('/api/admin/bulletin-ai-trial/start', authorize, (req, res) => res.json({ ok: true, trial: tid(req), ...trial.start(tid(req)) }));
    router.post('/api/admin/bulletin-ai-trial/stop', authorize, (req, res) => res.json({ ok: true, trial: tid(req), ...trial.stop(tid(req)) }));
    router.get('/api/admin/bulletin-ai-trial/report.md', authorize, (req, res) => {
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Content-Disposition', `attachment; filename="bulletin_ai_trial_${tid(req)}.md"`);
        res.send(trial.report(tid(req)));
    });
    // 「AI 특보 분석」 설정(관리자 센터 AI 탭) — 기능(read=특보 읽기·interpret=참고사항 해석)마다 AI 순서·칸별 모델·노력·ChatGPT 실행 위치.
    //   GET → { config:{read,interpret,forecast,briefing,escalation}, choices, workers(Fly·VM 연결), gemma(기능별 마지막 Gemma 호출 결과) } ·
    //   POST { feature, order?, removed?, models?, attempts?(briefing 만), gemma?(forecast 만 — 먼저 부를 Gemma 모델) } → 저장 후 같은 모양.
    const aiState = () => ({ ok: true, config: bulletinAi.getConfig(), choices: bulletinAi.choices(), workers: require('../services/codex_bridge').workers(),
        status: require('../services/llm_chain').status([]), gemma: bulletinAi.gemmaStatus(),
        seaOffices: require('../regional_bulletin_collector').BULLETIN_OFFICES });   // ⑥ 「시험 요약」이 고를 지방청 7곳
    router.get('/api/admin/bulletin-ai/config', authorize, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(aiState()); });
    router.post('/api/admin/bulletin-ai/config', authorize, (req, res) => {
        const b = req.body || {};
        const r = bulletinAi.setConfig(String(b.feature || ''), { order: b.order, removed: b.removed, models: b.models, attempts: b.attempts, gemma: b.gemma });   // gemma = ③ 「먼저 Gemma」 모델(''=쓰지 않음)
        if (!r.ok) return res.status(400).json(r);
        res.json(aiState());
    });
    // 「시험 호출」(2026-11-19) — ③·⑤ 의 Gemini 칸에서 고를 수 있는 모델(Gemini|Gemma)을 짧은 지시문으로 한 번 불러 본다. 설정은 바꾸지 않는다.
    //   Gemma 를 실제 키로 불러 본 적이 없어(작업 환경에 AI 키 없음) 운영에서 이 버튼으로 되는지 본다. POST { model } → { ok, model, ms, text|error }
    router.post('/api/admin/bulletin-ai/try-model', authorize, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.json(await bulletinAi.tryModel(String((req.body || {}).model || ''), (req.body || {}).feature === 'news' ? 'news' : ''));   // ⑦ 은 견본 기사로 뉴스 판정 시험(2026-11-21)
    });
    // 「시험 요약」(2026-11-19) — ⑥ 해상 기상 요약: 그 지방청의 지금 통보문을 지금 설정(먼저 Gemma → ⑥ 순서)대로 요약해 본다. 저장하지 않는다.
    //   사용자 「젬마로 요약을 실제 해봐야 하겠는걸 ?」 — 작업 환경에 AI 키가 없어 운영 키로 여기서 본다. 누가 답했는지·걸린 까닭(원문 대조)·걸린 시간을 함께 준다.
    //   POST { office:'184' } → { ok:true, office, ms, seaText, result:{ state, by, zones, notes, lines, tried, reasons, error } } | { ok:false, error }
    let seaTrialBusy = false;
    router.post('/api/admin/bulletin-ai/try-sea-summary', authorize, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const rb = require('../regional_bulletin_collector');
        const office = String((req.body || {}).office || '');
        if (!rb.BULLETIN_OFFICES.some((o) => o.code === office)) return res.status(400).json({ ok: false, error: 'office 는 ' + rb.BULLETIN_OFFICES.map((o) => o.code).join('|') });
        const raw = rb.currentRawText(office);
        if (!raw) return res.json({ ok: false, error: '그 지방청의 통보문 본문이 서버에 없습니다(아직 수집 전).' });
        // 한 번에 하나만 — 연달아 누르면 AI 가 겹쳐 불린다(운영 키로 나가는 호출이다. 별도 에이전트 검토 2026-11-19)
        if (seaTrialBusy) return res.json({ ok: false, error: '앞서 누른 시험 요약이 아직 도는 중입니다. 끝난 뒤 다시 눌러 주세요.' });
        seaTrialBusy = true;
        try { res.json(Object.assign({ ok: true, office }, await require('../services/regional_sea_summary').trial(raw))); }
        finally { seaTrialBusy = false; }
    });
    // 「AI 비교 시험」(2026-11-23) — ② 참고사항 해석 · ⑥ 해상 기상 요약을 클로드(하이쿠·소넷 × low·medium)·업스테이지(mini·pro × low·medium·high) 10가지 설정으로
    //   같은 글(실수한 글 전체 + 유형별 표본)에 돌려 운영과 같은 검사로 채점한다. 설정·카드에는 반영하지 않는다. 운영 키로 나가는 호출이라 한 번에 하나만.
    //   사용자 「각 도출된 결과를 보고 어떤 모델이 적절한지 판단해보자」. GET → 진행·설정별 요약 · POST start { features:['interpret','seasummary'] } · POST stop · GET report.md(답 전문)
    const aiCompare = require('../services/ai_compare_trial');
    router.get('/api/admin/bulletin-ai/compare', authorize, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(Object.assign({ ok: true }, aiCompare.status())); });
    router.post('/api/admin/bulletin-ai/compare/start', authorize, (req, res) => res.json(Object.assign({ ok: true }, aiCompare.start((req.body || {}).features))));
    router.post('/api/admin/bulletin-ai/compare/stop', authorize, (req, res) => res.json(Object.assign({ ok: true }, aiCompare.stop())));
    router.get('/api/admin/bulletin-ai/compare/report.md', readAuth, (req, res) => {
        res.set('Cache-Control', 'no-store'); res.type('text/markdown; charset=utf-8');
        res.set('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent('ai_compare_trial.md'));
        res.send(aiCompare.report());
    });
    // 통보문 기준 특보현황(관리자 메인 화면 [통보문] 버튼) — /api/weather-alerts 와 같은 모양(current 나무). 2026-11-16
    router.get('/api/admin/bulletin-status', authorize, (req, res) => {
        const s = status.read();
        if (!s) return res.status(503).json({ ok: false, error: '아직 계산 전 — 관찰기가 한 번 돈 뒤 다시' });
        res.set('Cache-Control', 'no-store');
        // diff = 마지막 비교 때 MMIS 와 다른 곳(부모 해역별 — services/bulletin_compare.diffSnapshot, 비교 전이면 null). 메인 「HH:MM 기준 MMIS와 상이 N개소」 팝업이 쓴다. 2026-11-16
        res.json({ ok: true, source: 'BULLETIN', updatedAt: s.updatedAt, bulletins: s.bulletins, waiting: s.waiting, current: s.current, diff: compare.latestDiff() });
    });
    // [통보문 기준 전환 2026-11-30] 특보(화면·푸시)를 어느 자료로 낼지 — 'mmis'(종전) / 'bulletin'(통보문). GET = 지금 상태 · POST { source } = 바꾼다.
    //   사용자 「지금부터는 우리가 통보문 방식으로 전환을 하고자 해 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」.
    //   바꾸는 순간에는 푸시를 내지 않는다(두 자료의 차이가 한꺼번에 「새 소식」으로 나가지 않게 — bulletin_live 가 첫 회차를 기준선으로만 쓴다).
    //   통보문 기준으로 바꾸면 곧바로 한 번 돌려 앱 특보현황 파일을 통보문 기준으로 바꾼다(다음 분까지 기다리지 않게).
    router.get('/api/admin/warning-source', authorize, (req, res) => {
        res.set('Cache-Control', 'no-store');
        //   diff = 마지막 비교 때 두 자료가 다른 부모 해역(시각·개수·이름) — 메인 화면 [MMIS][통보문] 버튼과 「MMIS와 상이 N개소」 줄을 없애며 이 칸으로 옮겼다
        //   (사용자 2026-11-30 「머지하면 메인화면에 있는 통보문 MMIS 버튼은 없애줘」). 통보문으로 바꿀 수 있는 때(0개소)를 누르기 전에 알 수 있게.
        try {
            const d = compare.latestDiff();
            const diff = d ? { atMs: d.atMs, count: d.count || 0, zones: (d.zones || []).map((z) => z.parent) } : null;
            res.json(Object.assign({ ok: true, watchEnabled: !!watch.enabled, diff }, live.status()));
        }
        catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
    });
    router.post('/api/admin/warning-source', authorize, async (req, res) => {
        //   async 핸들러의 예외는 Express 가 잡지 못해 프로세스가 죽는다 — 전체를 감싼다(독립 검토 2026-11-30: 상태 조회가 던져 서버가 꺼지는 것을 재현)
        try {
            const to = (req.body || {}).source;
            if (to !== 'mmis' && to !== 'bulletin') return res.status(400).json({ ok: false, error: "source 는 'mmis' 또는 'bulletin'" });
            if (to === 'bulletin' && !watch.enabled) return res.json({ ok: false, error: '통보문 관찰기가 꺼져 있어(방재기상플랫폼 계정 없음) 통보문 기준으로 바꿀 수 없습니다.' });
            if (to === 'bulletin' && !status.listsFresh()) return res.json({ ok: false, error: '지금 통보문을 제대로 받지 못하고 있어(10분 넘게 못 받았거나 보충 중) 바꿀 수 없습니다. 잠시 뒤 다시 눌러 주세요.' });
            //   두 자료가 지금 다른 해역이 있으면 통보문 기준으로 바꾸지 않는다 — 바꾸는 순간은 푸시 없이 기준선만 세우므로, 한쪽만 아는 특보가 있으면
            //   그 특보는 양쪽에서 두 번 알려지거나(MMIS 가 이미 알림 → 통보문이 나중에 받음) 어느 쪽도 알리지 않는다(통보문이 앞서 있음). 독립 검토 2026-11-30.
            //   되돌리기(mmis)는 막지 않는다 — 문제가 생겼을 때 언제든 되돌릴 수 있어야 한다(그때 같은 까닭의 중복·누락이 한 번 있을 수 있다 — 설계 문서 §8).
            if (to === 'bulletin' && !source.isBulletin()) {
                const d = compare.latestDiff(), n = (d && d.count) || 0, old = !d || !(Date.now() - (d.atMs || 0) < 5 * 60e3);
                if (old) return res.json({ ok: false, error: 'MMIS 와 통보문을 견준 기록이 5분 넘게 없어 지금 두 쪽이 같은지 알 수 없습니다. 잠시 뒤 다시 눌러 주세요.' });
                //   통보문 기준에서 MMIS 로 되돌린 직후: 앱 파일에는 아직 통보문 기준 나무가 남아 있어, MMIS 가 그 파일을 다시 쓰기 전(1~2분)의 비교는
                //   통보문끼리 견준 것이라 언제나 「같음」이다 — 그 비교로는 바꾸지 않는다(재검토 2026-11-30). 마지막으로 기준을 바꾼 때보다 뒤에 쓴 파일과 견준 비교만 믿는다.
                const sw = Date.parse((source.get() || {}).at || '') || 0;
                if (sw && !((d.mmisFileMs || 0) > sw)) return res.json({ ok: false, error: 'MMIS 기준으로 되돌린 직후라 MMIS 가 아직 특보 파일을 다시 쓰지 않았습니다. 1~2분 뒤 다시 눌러 주세요.' });
                if (n > 0) return res.json({ ok: false, error: `지금 MMIS 와 통보문이 ${n}개 해역에서 다릅니다(${d.zones.slice(0, 5).map((z) => z.parent).join(', ')}${n > 5 ? ' …' : ''}). 두 쪽이 같아진 뒤에 바꿔야 그 해역 푸시가 겹치거나 빠지지 않습니다 — 몇 분 뒤 다시 눌러 주세요.` });
            }
            source.set(to, 'admin');
            console.log(`[특보 기준] 관리자가 기준을 바꿈 → ${to}`);
            let first = null;
            if (to === 'bulletin') { try { first = await live.tick(status.run()); } catch (e) { first = { error: String((e && e.message) || e) }; } }
            res.json(Object.assign({ ok: true, first }, live.status()));
        } catch (e) {
            console.error('[특보 기준] 기준 바꾸기 실패:', e && e.stack || e);
            if (!res.headersSent) res.status(500).json({ ok: false, error: String((e && e.message) || e) });
        }
    });
    // MMIS ↔ 통보문 비교 보고서(마크다운) — ?day=YYYY-MM-DD|all
    router.get('/api/admin/bulletin-compare/report.md', readAuth, (req, res) => {
        const day = String(req.query.day || 'all');
        if (day !== 'all' && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ ok: false, error: 'day 는 YYYY-MM-DD 또는 all' });
        const events = (day === 'all' ? compare.days() : [day]).flatMap((d) => compare.readDay(d));
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Content-Disposition', `attachment; filename="bulletin_compare_${day}.md"`);
        res.send(compare.reportMarkdown(events, day));
    });
    // 참고사항 AI 실시간 해석 기록(마크다운) — 통보문별 AI 답·검사 판정·지금 특보현황에 실제로 덧씌운 것. 2026-11-16
    router.get('/api/admin/bulletin-ai-live/report.md', readAuth, (req, res) => {
        const s = status.read();
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Content-Disposition', 'attachment; filename="bulletin_ai_live.md"');
        res.send(aiLive.reportMarkdown(aiLive.entries(), (s && s.aiApplied) || []));
    });
    // 「관리자 확인 필요」 건 — 목록 · 건 화면 자료 · 미리보기 · 반영 · 반영 안 함 · 되돌리기(services/bulletin_admin_decide, 2026-12-01).
    //   ⚠전부 **관리자 토큰만**(authorize). 자동 반영 열쇠(X-Automation-Token)로는 열리지 않는다 — 반영은 실제 화면·푸시로 나간다.
    //   사용자 2026-11-30 「관리자가 판단하여 결정한 경우 그 결정을 반영할 수 있는 기능」.
    const dz = (res, fn) => { try { res.set('Cache-Control', 'no-store'); res.json(fn()); } catch (e) { console.warn('[관리자 결정] 창구 오류:', e && e.message); res.status(500).json({ ok: false, error: '처리하지 못했습니다: ' + String((e && e.message) || e).slice(0, 200) }); } };
    router.get('/api/admin/bulletin-decide/list', authorize, (req, res) => dz(res, () => ({ ok: true, head: decide.head(), items: decide.items() })));
    router.get('/api/admin/bulletin-decide/item', authorize, (req, res) => dz(res, () => { const d = decide.detail(String(req.query.key || '')); return d ? Object.assign({ ok: true }, d) : { ok: false, error: '그 건을 찾을 수 없습니다.' }; }));
    router.post('/api/admin/bulletin-decide/preview', authorize, (req, res) => dz(res, () => decide.preview(req.body || {})));
    router.post('/api/admin/bulletin-decide/apply', authorize, (req, res) => dz(res, () => decide.apply(req.body || {})));
    router.post('/api/admin/bulletin-decide/dismiss', authorize, (req, res) => dz(res, () => decide.dismiss(String((req.body || {}).key || ''))));
    router.post('/api/admin/bulletin-decide/undo', authorize, (req, res) => dz(res, () => decide.undo(String((req.body || {}).id || ''))));
    // 「구역 판독」 AI 시험(문제 896개 × 3번 — 운영 AI 에 문장 하나씩) — 시험만 하고 특보현황·화면·푸시에는 반영하지 않는다(services/bulletin_zone_trial).
    //   이 시험만은 **시작·멈춤까지** 자동 반영 열쇠(X-Automation-Token)로도 연다(readAuth) — 사용자 2026-11-30
    //   「앱 관리자 권한으로 들어가는 키가 있으니 그 키를 이용 시험해서 결과를 알려줄래?」「테스트를 위해 필요하다면 수정 및 머지」.
    //   열쇠로 할 수 있는 일은 「이 시험을 돌린다」뿐이다 — 설정·전환·다른 시험은 그대로 관리자 토큰만. 답이 끝난 문제는 다시 묻지 않아 되풀이 시작해도 비용이 늘지 않는다.
    //   ?v= 모델을 바꿔 재는 변형(config 기본 | haiku-medium | haiku-high | sonnet-low | sonnet-medium | haiku-low-p2 | haiku-medium-p2 | haiku-low-p3 | haiku-medium-p3 | sonnet-low-p3 | real-config | real-haiku-low-p3 | real-sonnet-low-p3(실제 문장 216) — 못 박은 목록, 모르는 이름은 config). 사용자 「적절한 모델이 뭔지 확인해보게」.
    const zv = (req) => String((req.query && req.query.v) || 'config');
    router.get('/api/admin/bulletin-zone-trial', readAuth, (req, res) => { res.set('Cache-Control', 'no-store'); res.json(Object.assign({ ok: true }, zoneTrial.status(zv(req)))); });
    router.post('/api/admin/bulletin-zone-trial/start', readAuth, (req, res) => res.json(Object.assign({ ok: true }, zoneTrial.start(zv(req)))));
    router.post('/api/admin/bulletin-zone-trial/stop', readAuth, (req, res) => res.json(Object.assign({ ok: true }, zoneTrial.stop(zv(req)))));
    router.get('/api/admin/bulletin-zone-trial/report.md', readAuth, (req, res) => {
        res.set('Content-Type', 'text/markdown; charset=utf-8');
        res.set('Content-Disposition', `attachment; filename="bulletin_zone_trial_${zoneTrial.vid ? zoneTrial.vid(zv(req)) : 'config'}.md"`);
        res.send(zoneTrial.report(zv(req)));
    });
    // [임시 — 본청 날씨해설 지난 글 받기, 2026-12-05] 격상 가능성 푸시를 만들기 전에 「본청 단기전망 때문에 푸시가 몇 번 더 나갔을지」를 세려고,
    //   방재기상플랫폼의 지난 날씨해설(통보문 종류 10)을 서버가 쓰는 로그인 그대로 받아 돌려준다. 기상청 공개 누리집은 30일치만 남아 있다(2026-12-05 확인).
    //   사용자 「본청 단기전망만 26년도 것만 확인해보자. "가"로 진행」 — 비밀번호를 작업 세션에 넘기지 않는 방법. **다 받으면 이 두 경로를 지운다.**
    //   읽기만(자동 반영 열쇠 가능) · 통보문 종류는 10(날씨해설)으로 고정 · 관서·날짜·코드는 꼴을 확인한 것만 · 요청 사이 2초 이상 쉰다(기상청 서버 부담).
    //   세션이 끊겼으면 한 번 다시 로그인해 한 번만 다시 묻는다(관찰기와 같은 세션을 쓴다 — 관찰기도 끊기면 스스로 다시 로그인한다).
    let dmdwLast = 0, dmdwChain = Promise.resolve();
    const dmdwCall = (p, form) => {
        const run = async () => {
            const wait = dmdwLast + 2000 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            dmdwLast = Date.now();
            const d = dmdw || watch._real;
            try { return await d.post(p, form); } catch (e) {
                if (!(e && e.sessionLost)) throw e;
                await d.login(); dmdwLast = Date.now();
                return d.post(p, form);
            }
        };
        const r = dmdwChain.then(run, run); dmdwChain = r.catch(() => {}); return r;
    };
    router.get('/api/admin/dmdw-wcmt/list', readAuth, async (req, res) => {
        const stn = String(req.query.stn || ''), from = String(req.query.from || ''), to = String(req.query.to || ''), sub = String(req.query.sub || '');
        if (!/^\d{3}$/.test(stn) || !/^\d{8}$/.test(from) || !/^\d{8}$/.test(to) || !/^(|11|12|13)$/.test(sub)) return res.status(400).json({ ok: false, error: 'stn=3자리 · from/to=YYYYMMDD · sub=11|12|13(없으면 전체)' });
        try { res.json({ ok: true, list: await dmdwCall('/rsw/rest/mfp/wrn/retRswWrnRptList.json', { startDate: from, endDate: to, stnId: stn, rpt: '10', subTitleCd: sub }) }); }
        catch (e) { console.warn('[방재기상 지난 날씨해설] 목록 받기 실패:', String((e && e.message) || e).slice(0, 200)); res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
    });
    router.get('/api/admin/dmdw-wcmt/detail', readAuth, async (req, res) => {
        const stn = String(req.query.stn || ''), code = String(req.query.code || '');
        if (!/^\d{3}$/.test(stn) || !/^10\|\d{3}\|[\d|]{1,60}$/.test(code)) return res.status(400).json({ ok: false, error: 'stn=3자리 · code=목록의 code(날씨해설 10|… 꼴만)' });
        try { res.json({ ok: true, body: await dmdwCall('/rsw/rest/mfp/wrn/retRswWrnRptDetail.json', { stnId: stn, rpt: code }) }); }
        catch (e) { console.warn('[방재기상 지난 날씨해설] 본문 받기 실패:', String((e && e.message) || e).slice(0, 200)); res.status(502).json({ ok: false, error: String((e && e.message) || e).slice(0, 200) }); }
    });
    return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
module.exports.reportMarkdown = reportMarkdown;
