/**
 * ============================================================================
 * 파일명: local_server/scripts/test_station_briefing.js
 * 역할  : 「활동지점 안전 브리핑」(파출소 관할) 서버 1단계 시험 — 고정 입력(가짜 자료)으로 규칙·AI 순서·검증·저장·일정·노출을 결정론적으로 확인한다.
 *         실제 AI·카카오·기상청 호출 없음(가짜 어댑터·가짜 fetch), 임시 폴더만 쓴다, 서버를 띄우지 않는다(라우터만 임시 포트).
 *         끝부분 「[A1]…[C9]」 = 독립 검토 3건(규칙·AI·운영, 2026-10-16)의 결함마다 1:1 회귀 — 모두 고치기 전 코드에서 실패함을 확인했다.
 *         「[§11.10.6-2]」 = 같은 날 17:34 운영 오판(셈말·가리킴 말 + 해수욕장) · 지시문 셈말 금지.
 *         맨 끝 「[§11.10.8-1]…[§11.10.8-12]」 = 자동 실행 결과 관리자 푸시(사용자 「매번 보내기」) — 설계서 §11.10.8 「경우마다 보내나」 표의 행마다 1:1(가짜 발송 adminPush·가짜 시계).
 *           고치기 전 코드(5f37d50dd)에서 -1~-10 모두 실패함을 확인했다(-11 은 그 뒤 더한 행이라 고치기 전 코드로는 돌려 보지 않았다).
 *         맨 끝 「[§11.10.9-1]…[§11.10.9-8]」 = 2026-10-17 사용자 결정(설계서 §11.10.9 — 「평소보다 위험이 높아진 곳」 표 · 대해구 위치·바다 상태 말(「기준」 없음) · 지금 밀집 두 줄 · 분석 문단 강조 · 마지막 「따라서」 → (권고) · 팝업 지도 재료 · 머리 글).
 *         「[§11.10.19-1]…[§11.10.19-6]」 = 브리핑이 소해구 예보를 쓴다(설계서 §11.10.19 — 시각 맞추기·수집·판정·AI 입력·만들기 직전 준비(가짜 smallZone)·실제 smallzone_forecast(가짜 fetch)). 기상청 호출 없음.
 *         맨 끝 「[§11.10.31-1]…[§11.10.31-4]」 = 2026-10-18 사용자 「진행해줘.」(설계서 §11.10.31 — 배수 범위 「1.1~1.2배」 양 끝 허용 · 탈락한 AI 글·허용 숫자·배수 보관 3일 · 관리자 md 절). 고치기 전 코드(6cf4eb4dd)에서 4건 모두 실패함을 확인했다.
 *         맨 끝 「[§11.10.48-1]…[§11.10.48-7]」 = 2026-11-15 사용자 결정(설계서 §11.10.48 — AI 오류 누적 보관 90일 · 누적 md · 유형별 처리 완료(관리자 버튼 + 머지된 config/station_briefing_resolved.json)).
 *         「[§11.10.6-1]」 = 2026-10-17 16:16 운영 실행 검사 오판(조사 도·괄호 속 이름·하지만·연도 년) — 설계서 §11.10.6.
 *         맨 끝 「[§11.10.5-1]…[§11.10.5-8]」 = 62048b15c 독립 검토 8건(설계서 §11.10.5 — 단계 아래쪽·입력에 없는 말·이름 없는 대목·다시 시도 순서·캐시·단계 말 꼴·이유 글 자름·대기 표 ⑪·평소처럼 관심) 1:1 — 고치기 전 코드(bde907bdd)에서 8건 모두 실패.
 *         그 앞 「[§11.10.4-1]…[§11.10.4-9]」 = 같은 날 사용자 결정(§11.10.4). 「[§11.10.3-1]…[§11.10.3-5]」 = 2026-10-17 사용자 결정(설계서 §11.10.3 — (고립 주의) 지점 표·육상 권고·해상 근거 칸·해양사고 위험예보·해구 줄은 넘을 때만·지도 재료) 1:1 — 고치기 전 코드(6ec172ffa)에서 5건 모두 실패.
 *         그 앞 「[§11.10.2-1]…[§11.10.2-12]」 = §11.10·§11.10.1 독립 검토 12건(설계서 §11.10.2) 1:1 — 고치기 전 코드(cebb4cbe0)에서 12건 모두 실패함을 확인했다.
 *         그 앞 「[§11.10.1]」 = 같은 날 후속 결정((기상) 칸 — 가장 가까운 앞바다 단기 해상예보 오전·오후, 단기 전망 대상일 특이사항(사용자가 붙여 준 통보문 fixtures/station_briefing/), 물때 공용, 「예상」) 1:1 — 고치기 전 코드(8afdce39f)에서 6건 모두 실패.
 *         그 앞 「[§11.10]」 = 2026-10-17 사용자 결정(총평 = 서버 결론·근거·권고 + AI 해설 1~2문장 · 개수 버그 · 너울 · 해역 이름·셈말 허용 · 관리자 오류 3일 보관) 1:1 — 고치기 전 코드에서 4건 모두 실패함을 확인했다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/station_briefing_rules.js · station_briefing_ai.js · station_briefing_inputs.js · station_briefing.js · station_briefing_errlog.js · routes/station_briefing.js
 *                    · client/js/forecast/station-briefing/station_briefing_render.js(highlightSegments 등)·client/js/admin/admin_station_briefing.js(errorsMarkdown·codeText·reasonTexts·runGroups·errorsByStation — §11.10.7) — vm 으로 읽어 순수 함수만
 *                    · config/coastal_safety/coastguard_stations.geojson(관할 97곳 — 해상만 19곳 셈)
 *  - 나를 쓰는 곳  : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 실행: node local_server/scripts/test_station_briefing.js
 * ============================================================================
 */
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const R = require('../services/station_briefing_rules'), AI = require('../services/station_briefing_ai'), I = require('../services/station_briefing_inputs'), SB = require('../services/station_briefing');
let pass = 0, fail = 0;
async function check(name, fn) { try { await fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e && e.message)); } }
// 문단 모양(문장 수 3~5·마지막 「따라서 … 필요합니다」 — 2026-10-17 §11.10.4)을 뺀 검증 결과. 숫자·지명·단계·금지어 같은 다른 규칙을 짧은 글로 보는 기존 사례가 쓴다
// (그 사례들은 1~2문장 해설 시절에 쓰여 모양만 바뀐 규칙에 걸린다 — 모양 자체는 「AI 응답 검증」·[§11.10.2-9]·[§11.10.4-*] 가 AI.validateOverview 로 직접 본다).
// 1~2문장 해설 시절의 짧은 글로 숫자·지명·단계 상한·금지어를 보는 기존 사례용: 모양 규칙(문장 수·마지막 「따라서」)과, 그 「따라서」 결론 문장에 걸린 단계 아래쪽 검사(level-last·level-max — §11.10.5)는 뺀다.
// 아래쪽 검사는 「[§11.10.5-1]」이 3~5문장 문단으로 따로 본다.
const vo = (o, si) => { const errors = AI.validateOverview(o, si).errors.filter((e) => !/^shape:(?:land|sea)-(?:sentences-\d+|no-conclusion)$/.test(e) && !/^level-(?:last|max):/.test(e)); return { ok: errors.length === 0, errors }; };
const pad = (n) => String(n).padStart(2, '0'), at = (h, d = '2026-10-17') => `${d}T${pad(h)}:00:00+09:00`;
const T0 = Date.parse(at(8)); // 2026-10-17(토) 08:00 KST

/** 한림파출소 고정 입력(숫자는 시험용 가짜). */
function hallim() {
    return {
        key: '제주해양경찰서|한림파출소', name: '한림파출소', office: '제주해양경찰서', region: '제주지방해양경찰청', seaOnly: false,
        location: { lat: 33.41, lon: 126.26, source: 'estimate', estimated: true }, sources: { accident: 'ok', congestion: 'ok', zoneForecasts: 'ok', warnings: 'ok' },
        sea: {
            reviewedCells: 52,
            regions: [
                { rid: 'A:1001', gridId: 'GR4_1', accidentGridId: '1001', lat: 33.43, lon: 126.22, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, zone: { name: '제주도서부앞바다', kind: 'main' }, zones: ['제주도서부앞바다'],
                    slots: { [at(15)]: { accident: '주의', congestion: { level: '높음', index: 12.3, at: at(15) } }, [at(18)]: { accident: '주의', congestion: null } }, history: { from: '2021-01-01', to: '2025-12-31', count: 18, topTypes: [{ type: '충돌', count: 7 }, { type: '침수', count: 5 }], death: 1, missing: 0 } },
                { rid: 'A:1002', gridId: null, accidentGridId: '1002', lat: 33.25, lon: 126.20, haegu: { major: 232, sub: 5, label: '232-5' }, ref: { name: '모슬포', distNm: 4.0, bearingWord: '북서' }, zone: null, zones: [],
                    slots: { [at(9)]: { accident: '주의' } }, history: { from: '2021-01-01', to: '2025-12-31', count: 3, topTypes: [{ type: '좌초', count: 2 }], death: 0, missing: 0 } },
                { rid: 'T:GR4_9', gridId: 'GR4_9', accidentGridId: null, lat: 33.48, lon: 126.33, haegu: { major: 232, sub: 3, label: '232-3' }, ref: { name: '제주', distNm: 7.0, bearingWord: '서' }, zone: { name: '제주도북부앞바다', kind: 'main' }, zones: ['제주도북부앞바다'],
                    slots: { [at(12)]: { accident: null, congestion: { level: '높음', index: 11, at: at(13) } } }, history: { count: 0 } },
            ],
            weather: { 232: { label: '232해구', rows: [[6, 0.8, 5], [9, 1.0, 6], [12, 1.4, 9], [15, 2.4, 13], [18, 2.6, 14], [21, 1.8, 10]].map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } },
            warnings: [
                { zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', state: '발효', effective: { start: '2026-10-16T21:00:00+09:00', end: '2026-10-16T21:00:00+09:00', range: false }, release: { start: at(6), end: at(9), range: true } },
                { zone: '제주도서부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', state: '예비', effective: { start: at(21), end: '2026-10-18T00:00:00+09:00', range: true }, release: null },
            ],
        },
        places: [{ name: '비양도', lat: 33.4067, lon: 126.2275 }, { name: '협재해수욕장', lat: 33.394, lon: 126.239 }, { name: '금능해수욕장', lat: 33.390, lon: 126.235 }, { name: '한림항', lat: 33.414, lon: 126.264 }],
        land: {
            // driftTarget(표류 대상 말)은 서버 risk_score.driftTarget 이 그 예보 시각의 KST 달로 정해 넘기는 값(§11.10.36). 규칙은 날짜를 보지 않고 받은 말을 쓴다 —
            //   이 고정 자료는 종전 시안 예시 글(「해안 바람 9m/s(튜브·물놀이기구 표류 주의)」)을 그대로 보려고 여름 말로 둔다. 10월 말은 [§11.10.36] 가 실제 저장소로 본다.
            spots: [
                { id: '50110|협재해수욕장', name: '협재해수욕장', lat: 33.394, lon: 126.239, beach: true, index: 72, band: '높음', peakAt: at(15), people: { ratio: 1.8, score: 0.82 }, event: null, swell: null, rip: null, notices: { effective: [], prelim: [], windMs: 9, driftTarget: '튜브·물놀이기구' }, hazard: { count: 4, byType: [{ class: '사망사고 발생구역', count: 1 }, { class: '연안사고 다발구역', count: 2 }, { class: '연안사고 위험구역', count: 1 }] }, history: { count: 6, from: '2020-01-01', to: '2024-12-31', topTypes: [{ type: '표류', count: 4 }] }, missing: [] },
                { id: '50110|금능해수욕장', name: '금능해수욕장', lat: 33.390, lon: 126.235, beach: true, index: 41, band: '다소 높음', peakAt: at(15), people: { ratio: 1.3, score: 0.37 }, event: null, swell: null, rip: null, notices: { effective: [], prelim: [], windMs: null }, hazard: { count: 2, byType: [{ class: '연안사고 위험구역', count: 2 }] }, history: { count: 8, from: '2020-01-01', to: '2024-12-31', topTypes: [{ type: '표류', count: 6 }] }, missing: [] },
                { id: '50110|한림항', name: '한림항', lat: 33.414, lon: 126.264, beach: false, index: 30, band: '다소 높음', peakAt: at(6), people: { ratio: 0.9, score: 0 }, event: null, swell: null, rip: null, notices: { effective: [], prelim: [], windMs: null }, hazard: { count: 3, byType: [{ class: '사망사고 발생구역', count: 3 }] }, history: { count: 2, from: '2020-01-01', to: '2024-12-31', topTypes: [{ type: '추락', count: 2 }] }, missing: [] },
                { id: '50110|판포포구', name: '판포포구', lat: 33.36, lon: 126.20, beach: false, index: 12, band: '평소 수준', peakAt: at(6), people: { ratio: 1.2, score: 0.26 }, event: null, swell: null, rip: null, notices: { effective: [], prelim: [], windMs: null }, hazard: { count: 1, byType: [{ class: '연안사고 위험구역', count: 1 }] }, history: null, missing: [] },
            ],
            hazardOnly: [{ id: '한림-9', place: '한림항 방파제', class: '사망사고 발생구역', shape: '방파제', lat: 33.415, lon: 126.262 }],
        },
        tide: null,
    };
}
const WIN = R.editionWindow('morning', T0);

(async () => {
    // ── 일정·창 ──
    await check('창: 08:00 판 = 오늘 06~21시 6칸 · 23:00 판 = 오늘 21시~내일 21시 9칸(「오늘 밤~내일」) · 23시 판을 놓쳐 01:10 에 만들면 그날 8칸', () => {
        assert.deepStrictEqual(WIN.slots.map((s) => s.slice(11, 13)), ['06', '09', '12', '15', '18', '21']);
        assert.equal(WIN.targetDate, '2026-10-17');
        const n = R.editionWindow('night', Date.parse(at(23)));
        assert.equal(n.targetDate, '2026-10-18'); assert.equal(n.slots.length, 9); assert.equal(n.from, at(21)); assert.equal(n.to, '2026-10-19T00:00:00+09:00');
        const late = R.editionWindow('night', Date.parse('2026-10-17T01:10:00+09:00'));
        assert.equal(late.targetDate, '2026-10-17'); assert.equal(late.slots.length, 8);
    });
    // 2026-10-17 §11.10.4: 만들기 시작 07:10·17:10·22:40(공개 07:30·17:30·23:00 — [§11.10.4-1] 이 공개 시각을 본다). 종전 시작 = 공개 = 08:00·17:30·23:00.
    // §11.10.22 D(2026-10-18 사용자 *"시각 앞당기자 40분전으로."*): 시작 06:50·16:50·22:20(종전 07:10·17:10·22:40)
    await check('정시 판(가짜 시계): 06:50 아침 · 16:49 없음 · 16:50 저녁 · 22:20 밤 · 같은 판은 한 번만 · 서버가 꺼져 있었으면 다음 판 전까지 늦게', () => {
        const done = new Set(['2026-10-16|night']);
        assert.equal(R.dueEdition(Date.parse('2026-10-17T06:49:00+09:00'), done), null);
        const m = R.dueEdition(Date.parse('2026-10-17T06:50:00+09:00'), done); assert.equal(m.kind, 'morning'); assert.equal(m.key, '2026-10-17|morning'); done.add(m.key);
        assert.equal(R.dueEdition(Date.parse('2026-10-17T16:49:00+09:00'), done), null);
        const e = R.dueEdition(Date.parse('2026-10-17T16:50:00+09:00'), done); assert.equal(e.kind, 'evening'); done.add(e.key);
        assert.equal(R.dueEdition(Date.parse('2026-10-17T22:19:00+09:00'), done), null);
        const n = R.dueEdition(Date.parse('2026-10-17T22:20:00+09:00'), done); assert.equal(n.kind, 'night');
        assert.equal(R.dueEdition(Date.parse(at(13)), new Set(['2026-10-16|night'])).kind, 'morning', '08시 판을 놓치면 13시에라도');
        assert.equal(R.dueEdition(Date.parse('2026-10-17T03:00:00+09:00'), new Set()).key, '2026-10-16|night', '23시 판을 놓치면 새벽에');
    });
    await check('21시 넘으면 다음 날 판(U58): 20:59 → 오늘, 21:00 → 내일', () => {
        assert.equal(R.displayDate(Date.parse('2026-10-17T20:59:00+09:00')), '2026-10-17');
        assert.equal(R.displayDate(Date.parse(at(21))), '2026-10-18');
    });

    // ── 해상 규칙 ──
    const b = R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) });
    await check('단계 규칙: 사고예보 경계→3·주의→2·경보→3·주의보→2·혼잡 높음→1·파고 2m/풍속 12m/s→1·특보 중이면 기상 「관심」 생략·자료 낡으면 안 씀', () => {
        const ok = { accident: true, congestion: true, zoneForecasts: true, warnings: true }, s = Date.parse(at(9)), e = s + 3 * 3600000;
        assert.equal(R.slotOf({ accident: '경계' }, s, e, ok).rank, 3);
        assert.equal(R.slotOf({ accident: '주의' }, s, e, ok).rank, 2);
        assert.equal(R.slotOf({ accident: '보통' }, s, e, ok).rank, 0);
        assert.equal(R.slotOf({ congestion: { level: '높음', index: 10 } }, s, e, ok).rank, 1);
        assert.equal(R.slotOf({ congestion: { level: '보통', index: 9.9 } }, s, e, ok).rank, 0);
        assert.equal(R.slotOf({ wh: 2.0, ws: 3 }, s, e, ok).rank, 1); assert.equal(R.slotOf({ wh: 1.9, ws: 11.9 }, s, e, ok).rank, 0);
        const w = (level, state = '발효') => ({ zone: 'Z', type: '풍랑', level, state, effective: { start: at(0), end: at(0), range: false }, release: null });
        assert.equal(R.slotOf({ warnings: [w('경보')] }, s, e, ok).rank, 3);
        const wx = R.slotOf({ warnings: [w('주의보')], wh: 3, ws: 15 }, s, e, ok);
        assert.equal(wx.rank, 2); assert.ok(!wx.sources.some((x) => x.kind === 'weather'), '특보 중엔 해구 기상 「관심」 근거를 따로 붙이지 않음');
        assert.equal(R.slotOf({ accident: '경계', congestion: { level: '매우높음', index: 30 } }, s, e, { ...ok, accident: false, congestion: false }).rank, 0, '낡은 원천은 쓰지 않음');
        const pre = { ...w('경보', '예비'), effective: { start: at(12), end: at(18), range: true } };
        assert.equal(R.slotOf({ warnings: [pre] }, s, e, ok).rank, 0, '예비는 발효 예정 시각 전엔 단계 없음');
        assert.equal(R.slotOf({ warnings: [pre] }, Date.parse(at(12)), Date.parse(at(15)), ok).rank, 3, '예비 경보는 예정 시각부터 경계(U21)');
    });
    await check('「주의」 거르기(§11.6-17①): 공식 사고예보 「주의」만 있는 칸은 총평 단계 0 — 기상·혼잡이 겹친 칸만 총평에', () => {
        const ok = { accident: true, congestion: true, zoneForecasts: true, warnings: true }, s = Date.parse(at(9)), e = s + 3 * 3600000;
        assert.equal(R.slotOf({ accident: '주의' }, s, e, ok).overviewRank, 0);
        assert.equal(R.slotOf({ accident: '주의', congestion: { level: '높음', index: 12 } }, s, e, ok).overviewRank, 2);
        assert.equal(R.slotOf({ accident: '주의', wh: 2.5 }, s, e, ok).overviewRank, 2);
        const r2 = b.sea.cards.find((c) => c.rid === 'A:1002');
        assert.equal(r2.rank, 2); assert.equal(r2.window, '09~12시');
        assert.equal(r2.overviewRank, 1, '같은 해역의 15시 이후 파고 근거(관심)만 총평 후보'); assert.equal(r2.overview.window, '15~21시');
        // 2026-10-17 §11.10: 총평 후보 3곳까지 — 모슬포 해역은 15시 이후 파고 근거(관심)로 들어가고, 「주의」(사고예보만)로는 들어가지 않는다.
        assert.deepStrictEqual(b.sea.overviewTop.map((c) => c.rid), ['A:1001', 'T:GR4_9', 'A:1002']);
        const mos = b.summary.sea.basis.find((x) => x.includes('모슬포'));
        assert.ok(mos && mos.includes('해구 예보 유의파고') && !mos.includes("공식 사고예보 '주의'"), '순위만 주의인 해역은 그 근거로 총평에 없음 — ' + mos);
    });
    await check('해역 묶기·순위·창: 단계 > 지속 칸 > 근거 겹침 > 과거 사고 · 관할 검토 칸 수 · 관심 이상 해역 수', () => {
        assert.deepStrictEqual(b.sea.cards.map((c) => c.rid), ['A:1001', 'T:GR4_9', 'A:1002']);
        const r1 = b.sea.cards[0];
        assert.equal(r1.rank, 2); assert.equal(r1.word, '주의'); assert.equal(r1.window, '15~24시'); assert.equal(r1.peakAt, at(15));
        assert.equal(b.sea.reviewedCells, 52); assert.equal(b.sea.attentionRegions, 3); assert.equal(b.sea.level.word, '주의');
        // §11.10.13: [사고현황('21~'25년)] — 고정 자료는 types 없이 topTypes(2개, 합 12)만이라 나머지 6건은 「외 6건」(지어내지 않는다)
        assert.equal(r1.traits.label, "사고현황('21~'25년)"); assert.equal(r1.traits.text, '충돌 7건, 침수 5건, 외 6건 | 인명피해 사망 1명, 실종 0명');
        assert.ok(r1.today.lines.includes("15~18시 혼잡 예보 '높음'(15시 혼잡지수 12.3) → 충돌·접촉 주의"), r1.today.lines.join(' / '));
        assert.equal(r1.overview.label, "해양사고 위험예보 '주의'(15~21시)·제주도서부앞바다 풍랑주의보 예비특보(발효 예정 시각 이후)(21~24시)");
        assert.equal(r1.link.accidentGridId, '1001'); assert.equal(r1.link.t, at(15));
    });
    await check('해역 이름 10km 규칙: 한림(주요지명 화순항 24.6km) → 관광지 「비양도」 기준점, 가까운 주요지명은 그대로', () => {
        const r1 = b.sea.cards[0];
        assert.ok(r1.name.startsWith('비양도 ') && r1.name.endsWith('해리 해역(232-2해구)'), r1.name); assert.equal(r1.nameBaseKind, 'place');
        assert.equal(b.sea.cards.find((c) => c.rid === 'A:1002').name, '모슬포 북서방 4.0해리 해역(232-5해구)');
        const near = R.regionName({ lat: 33.44, lon: 126.24, ref: { name: '화순항', distNm: 5.0, bearingWord: '북' }, haegu: { label: '232-2' } }, [{ name: '비양도', lat: 33.4067, lon: 126.2275 }]);
        assert.equal(near.baseKind, 'ref', '주요지명이 10km 안이면 바꾸지 않음');
        const none = R.regionName({ lat: 33.44, lon: 126.24, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, haegu: { label: '232-2' } }, []);
        assert.equal(none.name, '화순항 북북서방 13.3해리 해역(232-2해구)', '관할 안 기준점이 없으면 주요지명 그대로');
    });
    await check('해구 3시간 흐름 「몇 시부터」: 15시부터 유의파고 2.4m·풍속 13m/s(앞 칸 12시 값) · 21시부터 기준 아래', () => {
        assert.equal(b.sea.weather.onsetAt, at(15));
        assert.equal(b.sea.weather.text, '232해구 예보는 15시부터 유의파고 2.4m·풍속 13m/s로 높아집니다(12시 유의파고 1.4m·풍속 9m/s), 21시부터 낮아집니다.');
    });
    await check('특보 해제 칸(§11.6-7 + 결정 1): 「HH~HH시 해제 예고」(기상청 시각 그대로, 「더 일찍 풀릴 수 있음」 없음) + 출항 안내 + 1.2~1.3배, 1.4·1.31 은 없음', () => {
        const rel = b.special.find((x) => x.kind === 'release');
        assert.equal(rel.title, '제주도북부앞바다 풍랑주의보 — 06~09시 해제 예고');
        assert.ok(!/더 일찍/.test(JSON.stringify(b)), '브리핑 어디에도 「더 일찍 풀릴 수 있음」 없음');
        assert.deepStrictEqual(rel.lines, ['해제 뒤 출항이 이어질 수 있습니다.', '2020~2025년 특보 해제 뒤 이틀 동안 전복·침몰·침수·표류 사고가 평소보다 약 1.2~1.3배 많았습니다.']);
        const all = JSON.stringify(b);
        assert.ok(!/1\.4배|1\.31배|첫 아침/.test(all));
        const pre = b.special.find((x) => x.kind === 'prewarn');
        assert.equal(pre.title, '제주도서부앞바다 풍랑주의보 예비특보 — 21~24시 발효 예정');
        const exact = R.warningEvents([{ zone: 'Z앞바다', type: '풍랑', level: '경보', state: '발효', effective: null, release: { start: '2026-10-18T06:30:00+09:00', end: '2026-10-18T06:30:00+09:00', range: false } }], R.editionWindow('night', Date.parse(at(23))));
        assert.equal(exact.special[0].title, 'Z앞바다 풍랑경보 — 06:30 해제 예고');
        const outside = R.warningEvents([{ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start: '2026-10-19T06:00:00+09:00', end: '2026-10-19T09:00:00+09:00', range: true } }], WIN);
        assert.equal(outside.special.length, 0, '창 밖 해제 예고는 칸을 만들지 않음');
    });
    await check('해상 시간 막대: 3시간 칸마다 관할 최고 단계·해역·사건(해제 예고 06시·예비 21시)', () => {
        assert.deepStrictEqual(b.sea.timeBar.map((s) => [s.label, s.rank]), [['06시', 2], ['09시', 2], ['12시', 1], ['15시', 2], ['18시', 2], ['21시', 2]]);
        assert.ok(b.sea.timeBar[0].events.some((e) => e.kind === 'release')); assert.ok(b.sea.timeBar[5].events.some((e) => e.kind === 'prewarn'));
        // 결정 4: 해제 뒤 「관심」은 해상 1시간 — 해제 예고 06~09시(끝 09시) 뒤 09~10시가 걸친 09시 칸만, 12시 칸은 아님(종전 12시간 규칙이면 12시도 붙었다).
        const r3 = b.sea.cards.find((c) => c.rid === 'T:GR4_9'), lab = (h) => r3.today.slots.find((x) => x.at === at(h)).labels;
        assert.ok(lab(9).some((l) => l.includes('해제 뒤')), '09시 칸 = 해제 뒤 1시간'); assert.ok(!lab(12).some((l) => l.includes('해제 뒤')), '12시 칸은 해제 뒤 아님');
        assert.ok(!b.sea.timeBar[2].labels.some((l) => l.includes('해제 뒤'))); assert.ok(b.sea.timeBar[1].region.startsWith('모슬포'), '막대는 순위만 「주의」인 칸도 보인다(분석)');
        assert.ok(b.sea.timeBar[3].region.startsWith('비양도 '));
        const night = R.buildBriefing(hallim(), R.editionWindow('night', Date.parse(at(23))), { generatedAt: R.isoKst(Date.parse(at(23))) });
        assert.equal(night.sea.timeBar[0].label, '10월 17일 21시', '23시 판의 오늘 밤 칸은 날짜를 붙임');
    });

    // ── 육상 규칙 ──
    await check('오늘 바뀐 요소: 사람 많음·행사·너울 12초·이안류 주의·특보·떠밀림 / 결정 2: 지수 단계도 주의·경계(바뀐 요소가 있을 때만), 출처 꼬리표 / 평소 수준+사람만 = 상시 위험', () => {
        const ppl = { ratio: 3, score: 1.5 };
        const k = (x) => { const j = R.landSpot(x, '2026-10-17'); return [j.rank, j.sourceLabel]; };
        assert.deepStrictEqual(k({ band: '매우 높음', index: 100, people: ppl, notices: {} }), [3, "연안 위험지수 100 '매우 높음'"], '지수 100 + 바뀐 요소 → 경계');
        assert.deepStrictEqual(k({ band: '높음', index: 72, people: ppl, notices: {} }), [2, "연안 위험지수 72 '높음'"], '지수 높음 + 바뀐 요소 → 주의');
        assert.deepStrictEqual(k({ band: '다소 높음', index: 40, people: ppl, notices: {} }), [1, "연안 위험지수 40 '다소 높음'"], '다소 높음 + 바뀐 요소 → 관심');
        assert.deepStrictEqual(k({ band: '매우 높음', index: 100, notices: {} }), [0, null], '바뀐 요소가 없으면 지수가 높아도 상시 위험(총평 밖)');
        assert.deepStrictEqual(k({ band: '매우 높음', index: 100, notices: { effective: ['풍랑주의보'] } }), [3, "연안 위험지수 100 '매우 높음'"], '특보(주의보)도 바뀐 요소 — 지수 경계가 더 높으면 지수');
        assert.deepStrictEqual(k({ band: '높음', index: 70, notices: { effective: ['풍랑주의보'] } }), [2, '풍랑주의보'], '같은 단계면 특보 이름이 출처');
        assert.deepStrictEqual(k({ band: '평소 수준', index: 10, released: [{ name: '풍랑주의보', at: at(7) }], notices: {} }), [1, '풍랑주의보 해제 뒤(07:00 해제)'], '결정 4: 해제 뒤 3시간 관심');
        assert.deepStrictEqual(k({ band: '높음', index: 80, released: [{ name: '풍랑주의보', at: at(7) }], notices: {} }), [1, '풍랑주의보 해제 뒤(07:00 해제)'], '해제 뒤는 「오늘 바뀐 요소」로 세지 않음 — 지수 높음이어도 관심');
        assert.equal(R.landSpot({ band: '높음', notices: { effective: ['풍랑주의보'] } }).rank, 2);
        assert.equal(R.landSpot({ band: '평소 수준', notices: { effective: ['강풍경보'] } }).rank, 3);
        assert.equal(R.landSpot({ band: '평소 수준', notices: { prelim: ['풍랑주의보'] } }).rank, 1);
        assert.equal(R.landSpot({ band: '평소 수준', people: { ratio: 1.2, score: 0.2 }, notices: {} }).rank, 0);
        const all = R.landSpot({ band: '다소 높음', people: { ratio: 1.5, score: 0.5 }, event: { name: '협재 축제' }, swell: { periodS: 12 }, rip: { level: '주의' }, notices: { effective: [], prelim: [], windMs: 9, driftTarget: '튜브·물놀이기구' } });
        assert.deepStrictEqual(all.changes.map((c) => c.kind), ['people', 'event', 'swell', 'rip', 'drift']);
        assert.equal(R.landSpot({ band: '다소 높음', swell: { periodS: 11.9 }, rip: { level: '관심' }, notices: {} }).changes.length, 0);
        assert.deepStrictEqual(b.land.cards.map((c) => c.name), ['협재해수욕장', '금능해수욕장']);
        assert.deepStrictEqual(b.land.constant.map((c) => c.name), ['한림항', '판포포구', '한림항 방파제']);
        assert.equal(b.land.constant.find((c) => c.name === '판포포구').changedButLow, true);
        assert.equal(b.land.cards[0].today.text, '사람 평소의 1.8배 · 해안 바람 9m/s(튜브·물놀이기구 표류 주의)');
        assert.deepStrictEqual(b.land.cards.map((c) => [c.word, c.sourceLabel]), [['주의', "연안 위험지수 72 '높음'"], ['관심', "연안 위험지수 41 '다소 높음'"]]);
        assert.deepStrictEqual([b.land.level.word, b.land.level.source], ['주의', "연안 위험지수 72 '높음'"]);
    });
    await check('결정 1 육상 특보 문구도 기상청 시각 그대로 — 발효 「(해제 예고, 발표)」·예비 「(발효 예정, 발표)」, 시각 없으면 이름만', () => {
        const j = R.landSpot({ band: '평소 수준', notices: { effective: ['풍랑주의보'], prelim: ['강풍주의보', '태풍주의보'], detail: [
            { name: '풍랑주의보', state: '발효', issued: { start: '2026-10-16T14:00:00+09:00', end: '2026-10-16T14:00:00+09:00', range: false }, effective: null, release: { start: at(6), end: at(9), range: true } },
            { name: '강풍주의보', state: '예비', issued: null, effective: { start: '2026-10-18T03:00:00+09:00', end: '2026-10-18T03:00:00+09:00', range: false }, release: null }] } }, '2026-10-17');
        assert.deepStrictEqual(j.changes.map((c) => c.text), ['풍랑주의보 발효(06~09시 해제 예고, 10월 16일 14:00 발표)', '강풍주의보 예비특보(10월 18일 03:00 발효 예정)', '태풍주의보 예비특보']);
    });
    await check('전남 19곳(여수바다 포함)은 해상만 — 정리판 97곳에서 셈 · 육상 null · 틀 총평 육상 없음', () => {
        const st = I.loadStations();
        assert.equal(st.length, 97);
        const so = st.filter((s) => s.seaOnly);
        assert.equal(so.length, 19); assert.ok(so.some((s) => s.name === '여수바다파출소'));
        assert.deepStrictEqual([...new Set(so.map((s) => s.office))].sort(), ['목포해양경찰서', '여수해양경찰서', '완도해양경찰서']);
        assert.equal(new Set(st.map((s) => s.key)).size, 97, '열쇠(경찰서|파출소)는 남항 둘도 겹치지 않음');
        const x = R.buildBriefing({ ...hallim(), key: '목포해양경찰서|남항파출소', name: '남항파출소', office: '목포해양경찰서', seaOnly: true, sea: { reviewedCells: 0, regions: [], weather: {}, warnings: [] }, land: null }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.land, null); assert.equal(x.overview.land, null); assert.equal(x.seaOnly, true);
        assert.equal(x.summary.land, null, '해상만 관할은 육상 총평 없음'); assert.ok(x.summary.sea.headline.includes('관할 해상의 단계는'));
        assert.ok(vo({ land: null, sea: '오늘은 바람이 약합니다.' }, AI.stationInput(x)).ok);
    });
    await check('해망(관광지 0곳)은 위험구역만으로 상시 위험 장소 · 총평 근거에 상시 위험 장소', () => {
        const x = R.buildBriefing({ ...hallim(), key: '군산해양경찰서|해망파출소', name: '해망파출소', office: '군산해양경찰서', sea: { reviewedCells: 12, regions: [], weather: {}, warnings: [] }, places: [], land: { spots: [], hazardOnly: [{ id: '해망-1', place: '해망동 물양장', class: '연안사고 위험구역', shape: '항포구' }, { id: '해망-2', place: '비응항 방파제', class: '사망사고 발생구역', shape: '방파제' }] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.land.cards.length, 0); assert.deepStrictEqual(x.land.constant.map((c) => c.name), ['해망동 물양장', '비응항 방파제']);
        assert.deepStrictEqual(x.summary.land.basis, ['관할 관광지 0곳 — 평소와 달라진 요소(사람·행사·너울·이안류·특보·바람)가 확인되지 않았습니다', '상시 위험 장소: 해망동 물양장·비응항 방파제']);
        assert.equal(x.summary.land.advice, '관할 연안사고에 평소처럼 관심이 요구됩니다.');
        const v = vo({ land: '해망동 물양장 주변은 평소와 같습니다.', sea: '바람이 약합니다.' }, AI.stationInput(x)); assert.ok(v.ok, v.errors.join(','));
    });
    await check('조석 문구(서해, 결정 5): 가장 가까운 앵커 곡선 → 「HH:MM 저조 뒤부터 물이 차오릅니다(HH:MM 고조) — …」 + 잠기는 바위 + 게이지 곡선(10분)·전후 물때', () => {
        const curve = Array.from({ length: 1440 }, (_, m) => ({ t: pad(Math.floor(m / 60)) + ':' + pad(m % 60), h: Math.round(300 + 330 * Math.cos((m - 750) / 1440 * 4 * Math.PI)) }));
        const files = { '20261017': { status: 'complete', curve, peaks: { lowTide1: { time: '06:12', height: -12 }, lowTide2: { time: '18:40', height: 20 }, highTide1: { time: '12:30', height: 650 }, highTide2: { time: '00:50', height: 610 } } }, '20261016': { curve, peaks: { lowTide2: { time: '17:55', height: 10 }, highTide2: { time: '23:59', height: 600 } } } };
        const geom = { type: 'Polygon', coordinates: [[[126.0, 36.6], [126.0, 36.75], [126.2, 36.75], [126.2, 36.6], [126.0, 36.6]]] };
        const t = I.collectTide({ lat: 36.674, lon: 126.13 }, '2026-10-17', geom, { anchors: [{ id: 'A9', lat: 36.9, lon: 126.0 }, { id: 'A7', lat: 36.68, lon: 126.14 }], readCurve: (id, ymd) => id === 'A7' ? files[ymd] || null : null, rocks: [{ id: 5, lat: 36.66, lon: 126.12, v: 1.2 }, { id: 6, lat: 37.5, lon: 126.12, v: 1 }], crossings: { '5': ['2026-10-16T22:10:00.000Z', '2026-10-17T09:40:00.000Z'], '6': ['2026-10-16T22:00:00.000Z'] } });
        assert.equal(t.anchorId, 'A7'); assert.equal(t.curve.length, 144); assert.equal(t.prevPeak.t, '23:59'); assert.equal(t.nextPeak, null);
        assert.deepStrictEqual(t.peaks.map((p) => p.type + p.t), ['high00:50', 'low06:12', 'high12:30', 'low18:40']);
        assert.deepStrictEqual(t.rocks, { count: 1, first: '07:10', last: '18:40', items: [{ id: 5, lat: 36.66, lon: 126.12, v: 1.2, times: ['07:10', '18:40'] }] }, '§11.10.10 — 바위 하나하나(id·위치·간출 높이·그날 잠기는 시각)');
        const sec = R.tideSection(t, WIN);
        // 문구는 창(아침 판 06~24시)에 걸친 밀물(저조 → 다음 고조)만 — 00:50 고조는 창 앞이라 빠진다(게이지 peaks 에는 그대로). 18:40 저조 뒤 고조는 다음 날 곡선이 없어 시각 없이.
        assert.equal(sec.text[0], '06:12 저조 뒤부터 물이 차오릅니다(12:30 고조) · 18:40 저조 뒤부터 물이 차오릅니다.');
        assert.equal(R.tideSection({ ...t, nextPeak: { type: 'high', t: '00:55', cm: 600 } }, WIN).text[0], '06:12 저조 뒤부터 물이 차오릅니다(12:30 고조) · 18:40 저조 뒤부터 물이 차오릅니다(10월 18일 00:55 고조).', '다음 날 첫 고조는 nextPeak(날짜 붙임)');
        assert.equal(sec.gauge.peaks.length, 4);
        assert.equal(sec.text[1], '관할 내 잠기는 바위(간출암) 1곳이 07:10~18:40 사이 물에 잠깁니다. 바위 위 낚시·채취 중 고립에 주의가 요구됩니다.', '§11.10.10 — 「관할 안」 → 「관할 내」'); assert.equal(sec.rocks.link, '잠기는 바위(간출암) 1곳');
        // 결정 5: 제주 관할도 — 제주 촘촘 격자 앵커(jeju_isolation) 곡선, 없으면 간출암 앵커(hazard_rocks). 물빠짐 앵커(서해·남해)는 쓰지 않는다.
        const jg = { type: 'Polygon', coordinates: [[[126.15, 33.3], [126.15, 33.5], [126.35, 33.5], [126.35, 33.3], [126.15, 33.3]]] }, seen = [];
        const jt = I.collectTide({ lat: 33.41, lon: 126.26 }, '2026-10-17', jg, { anchors: [{ id: 'A7', lat: 33.41, lon: 126.26 }], jejuAnchors: [{ id: 'J9', lat: 33.6, lon: 126.6 }, { id: 'J1', lat: 33.42, lon: 126.27 }], readCurve: (id, ymd, src) => { seen.push(src + ':' + id); return files[ymd] || null; }, rocks: [], crossings: {} });
        assert.deepStrictEqual([jt.region, jt.anchorSource, jt.anchorId, jt.curve.length], ['jeju', 'jeju', 'J1', 144]); assert.ok(seen.every((x) => x === 'jeju:J1'), seen.join(','));
        assert.ok(R.tideSection(jt, WIN).text[0].startsWith('06:12 저조 뒤부터 물이 차오릅니다(12:30 고조)'), '제주도 서해·남해와 같은 문구');
        const hr = I.collectTide({ lat: 33.41, lon: 126.26 }, '2026-10-17', jg, { jejuAnchors: [], hrAnchors: [{ id: 'H3', lat: 33.40, lon: 126.25 }], readCurve: (id, ymd, src) => src === 'hr' ? files[ymd] || null : null, rocks: [], crossings: {} });
        assert.deepStrictEqual([hr.region, hr.anchorSource, hr.anchorId], ['jeju', 'hr', 'H3'], '제주 격자가 없으면 간출암 앵커');
        assert.equal(I.collectTide({ lat: 37.5, lon: 129.1 }, '2026-10-17', geom, { anchors: [{ id: 'E', lat: 37.5, lon: 129.1 }], jejuAnchors: [], hrAnchors: [], readCurve: () => files['20261017'] }), null, '동해는 없음');
        // 동해 남쪽(울산·포항·감포 — 경도 129.2 넘으면 동해) — 조석 칸이 없어 (고립 주의) 줄도 없다(2026-10-17 사용자 「동해쪽 관할은 고립 주의 쓰지마」 — 설계서 §11.10.5)
        for (const [lat, lon] of [[35.54, 129.31], [36.03, 129.37], [35.80, 129.50]]) assert.equal(I.collectTide({ lat, lon }, '2026-10-17', geom, { anchors: [{ id: 'E', lat, lon }], jejuAnchors: [], hrAnchors: [], readCurve: () => files['20261017'] }), null, '동해 남쪽도 없음 ' + lat + ',' + lon);
        assert.equal(I.collectTide({ lat: 36.674, lon: 126.13 }, '2026-10-17', geom, { anchors: [{ id: 'A1', lat: 37.2, lon: 126.13 }], readCurve: () => files['20261017'] }), null, '25km 안 앵커가 없으면 없음');
    });

    // ── 수집(가짜 저장소 — 실제 risk_store 응답 모양) ──
    await check('수집·해상: 같은 공식 사고 칸에 든 교통 칸은 한 해역 · 3시간 중 가장 높은 혼잡 · 검토 칸 수 · 특보는 그 관할 구역만', () => {
        const box = (x0, y0, d) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x0, y0 + d], [x0 + d, y0 + d], [x0 + d, y0], [x0, y0]]] });
        const A = { i: 0, id: '9001', lat: 33.425, lon: 126.225, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, warnZone: '제주도서부앞바다', warnSubZone: null, geometry: box(126.2, 33.4, 0.05) };
        const ta = { id: 'GR4_a', lon: 126.22, lat: 33.42, haegu: A.haegu, ref: A.ref, warnZone: '제주도서부앞바다' }, tb = { id: 'GR4_b', lon: 126.28, lat: 33.48, haegu: { major: 232, sub: 3, label: '232-3' }, ref: { name: '제주', distNm: 7, bearingWord: '서' }, warnZone: '제주도북부앞바다', warnSubZone: '제주도북부앞바다중연안바다' };
        const wtree = { 남해: { 제주도해상: { 제주도서부앞바다: { current: { wrnTp: 'V', wrnLvl: '주의보', tmFc: '2026년 10월 17일 05시 00분', tmEf: '2026년 10월 17일 06시 00분', clrNtcTm: '18일 오전(09시~12시)' }, upcoming: null, children: {} }, 동해남부앞바다: { current: { wrnTp: 'V', wrnLvl: '경보', tmEf: '2026년 10월 17일 06시 00분' }, upcoming: null, children: {} } } } };
        const risk = { marineInputs: () => ({ accident: { cells: [A], frames: { '202610171500': [[0, 0.5, '주의']] } }, cells: { cells: [ta, tb] }, congestion: { frames: { '202610171500': [{ gridId: 'GR4_a', congestionIndex: 5, congestionLevel: '보통' }], '202610171600': [{ gridId: 'GR4_a', congestionIndex: 12, congestionLevel: '높음' }] } }, warnings: { current: wtree }, sources: { accident: { status: 'ok' }, congestion: { status: 'stale' }, zoneForecasts: { status: 'ok' }, warnings: { status: 'ok' } }, weather: (major, t) => ({ wh: 1, ws: 5, forecastAt: t }) }) };
        const marine = { stationAt: () => ({ id: '0' }), cellHistory: (g, k) => ({ count: k === 'grid:9001' ? 4 : 0 }) };
        const st = [{ key: 'K', idx: '0' }];
        const r = I.collectSea(st, { risk, marine, win: WIN, now: T0 }), s = r.bySt.get('K');
        assert.equal(s.reviewedCells, 3);
        assert.deepStrictEqual(s.regions.map((x) => x.rid).sort(), ['A:9001', 'T:GR4_b']);
        const ra = s.regions.find((x) => x.rid === 'A:9001');
        assert.deepStrictEqual(ra.slots[at(15)], { accident: '주의', congestion: { level: '높음', index: 12, at: at(16) } });
        assert.equal(ra.history.count, 4); assert.equal(ra.gridId, 'GR4_a');
        assert.deepStrictEqual(s.regions.find((x) => x.rid === 'T:GR4_b').zone, { name: '제주도북부앞바다중연안바다', kind: 'sub' });
        assert.deepStrictEqual(s.warnings.map((w) => w.zone + w.level + w.state), ['제주도서부앞바다주의보발효'], '관할 밖 구역(동해남부앞바다) 특보는 빠짐');
        assert.deepStrictEqual(s.warnings[0].release, { start: '2026-10-18T09:00:00+09:00', end: '2026-10-18T12:00:00+09:00', range: true });
        assert.equal(r.sources.congestion, 'stale', '원천 상태를 그대로 넘겨 규칙이 「확인 불가」로 뺀다');
        assert.equal(s.weather[232].rows.length, 6);
    });
    await check('수집·특보 트리: 부모 발효·부모 예비(upcoming)·자식 「예비」를 각각 읽고, 못 읽은 시각은 null', () => {
        const tree = { 남해: { x: { 제주도북부앞바다: { current: { wrnTp: 'V', wrnLvl: '주의보', tmFc: '2026년 10월 17일 05시 00분', tmEf: '2026년 10월 17일 06시 00분', clrNtcTm: '0' }, upcoming: { wrnTp: 'V', wrnLvl: '경보', tmFc: '2026년 10월 17일 05시 00분', tmEf: '17일 밤(21시~24시)' }, children: { '제주도북부앞바다중연안바다': { wrnTp: 'V', wrnLvl: '예비', tmFc: '2026년 10월 17일 05시 00분', tmEf: '17일 오후(15시~18시)' } } } } } };
        const w = I.warningsFromTree(tree, new Set(['제주도북부앞바다', '제주도북부앞바다중연안바다']), T0);
        assert.deepStrictEqual(w.map((x) => [x.zone, x.level, x.state, x.effective && x.effective.start.slice(11, 16), x.release]), [['제주도북부앞바다', '주의보', '발효', '06:00', null], ['제주도북부앞바다', '경보', '예비', '21:00', null], ['제주도북부앞바다중연안바다', '주의보', '예비', '15:00', null]]);
    });
    await check('수집·육상: 연안 하루 값(coastDayDetail 모양)에서 사람·행사·너울·이안류·특보·떠밀림·위험구역·연안사고를 뽑고, 관광지에 붙은 위험구역은 상시 목록에서 뺀다', () => {
        const detail = { t: at(15), index: 72, band: '높음', missing: ['rip'], daily: { peakAt: at(15) },
            rows: [{ key: 'people', ratio: 1.8, score: 0.82, missing: false }, { key: 'hazard', count: 2, byType: [{ class: '사망사고 발생구역', count: 1, score: 0.5 }, { class: '연안사고 위험구역', count: 1 }], zones: [{ id: '한림-1' }, { id: '한림-2' }] }, { key: 'event', name: '협재 축제', weekend: true, events: [{}] }, { key: 'month', month: 10 }, { key: 'swell', periodS: 12.5, score: 0.3 }, { key: 'rip', level: '주의', score: 0.3 }],
            notices: [{ key: 'warning', effective: ['풍랑주의보'], prelim: ['강풍주의보'] }, { key: 'drift', windMs: 9, target: '소형 보트·레저기구' }],
            history: { available: true, from: '2020-01-01', to: '2024-12-31', accidents: [{ type: '익수' }, { type: '표류' }, { type: '표류' }] } };
        const risk = { coastDayDetail: (id, t) => { if (id === 'bad') throw Object.assign(new Error('관광지 없음'), { status: 404 }); assert.equal(t, at(8)); return detail; } };
        const L = I.collectLand([{ id: 'x', name: '협재해수욕장', lat: 1, lon: 2, beach: true }, { id: 'bad', name: '없는곳' }], [{ id: '한림-1', place: 'a' }, { id: '한림-9', place: '한림항 방파제' }], { risk, t: at(8) });
        const s = L.spots[0];
        assert.deepStrictEqual([s.people, s.event, s.swell, s.rip, s.notices, s.released], [{ ratio: 1.8, score: 0.82 }, { name: '협재 축제', weekend: true }, { periodS: 12.5 }, { level: '주의' }, { effective: ['풍랑주의보'], prelim: ['강풍주의보'], windMs: 9, driftTarget: '소형 보트·레저기구', detail: [] }, []]);
        // §11.10.20: 유형 전부(types)·사망·실종 합(기록에 없으면 0)·연도별(year·date 둘 다 없으면 「미상」) · 위험구역 id·종류(zones — [위치 보기] 지도 재료)
        assert.deepStrictEqual(s.history, { count: 3, from: '2020-01-01', to: '2024-12-31', topTypes: [{ type: '표류', count: 2 }, { type: '익수', count: 1 }], types: { 익수: 1, 표류: 2 }, death: 0, missing: 0, byYear: [{ year: '미상', type: '익수', count: 1 }, { year: '미상', type: '표류', count: 2 }] });
        assert.deepStrictEqual(s.hazard, { count: 2, byType: [{ class: '사망사고 발생구역', count: 1 }, { class: '연안사고 위험구역', count: 1 }], zones: [{ id: '한림-1', class: null }, { id: '한림-2', class: null }] });
        assert.deepStrictEqual(L.spots[1].missing, ['detail']);
        assert.deepStrictEqual(L.hazardOnly.map((z) => z.id), ['한림-9']);
        assert.equal(R.landSpot(s).rank, 2, '주의보 발효 → 주의 필요');
    });

    // ── 총평·AI ──
    await check('[§11.10] 총평과 권고 = 서버 결론·근거·권고·물때(summary) — 결론 한 줄 · 지수는 그 장소 줄에 · 해역 3곳 · 권고에 「따라서」 없음 · 틀이면 AI 해설 없음', () => {
        const L = b.summary.land, S = b.summary.sea;
        assert.equal(L.headline, '오늘 한림파출소 관할 연안의 단계는 "주의"입니다.');
        // 2026-10-17 후속(§11.10.1): 예보·예측에서 온 근거는 「예상」, 「사람」 → 「방문객」, 물때는 공용 summary.tide 로(육상 덩어리에서 뺌)
        assert.deepStrictEqual(L.basis, ['관할 관광지 4곳 중 평소보다 위험이 높아진 곳 2곳 (주의 1곳 · 관심 1곳)', '협재해수욕장 — 연안 위험지수 72(높음, 예상), 방문객 평소의 1.8배(예상), 해안 바람 9m/s(예상, 튜브·물놀이기구 표류 주의)', '금능해수욕장 — 연안 위험지수 41(다소 높음, 예상), 방문객 평소의 1.3배(예상)']);
        assert.equal(L.advice, '협재해수욕장·금능해수욕장 인근 연안에서는 주의가 요구됩니다.'); assert.equal(L.tide, undefined); assert.deepStrictEqual(b.summary.tide, []);
        assert.equal(S.headline, '오늘 한림파출소 관할 해상의 단계는 "주의"입니다.');
        // §11.10.3: 칸 = 검토한 해역 묶음(고정 자료 3곳 — reviewedCells 52 는 사고 칸·혼잡 칸을 따로 센 값이라 쓰지 않음) · 해구 줄은 기준을 넘을 때만 「…로 높아짐(예상)」
        assert.equal(S.basis[0], '관할 해역 3칸 중 위험이 높아진 해역 3칸');
        assert.equal(S.basis[1], '232해구 예보 15시부터 유의파고 2.4m·풍속 13m/s로 높아짐(예상), 21시부터 낮아짐');
        assert.ok(S.basis[2].startsWith('15~24시 비양도 ') && S.basis[2].includes("— 해양사고 위험예보 '주의'(15~21시 예상)·제주도서부앞바다 풍랑주의보 예비특보(발효 예정 시각 이후)(21~24시)"), S.basis[2]);
        // §11.10.16 소절 E2: 해제 예고·예비특보는 근거 줄이 아니라 표 「기상특보 현황」(summary.sea.warnings)으로 — 근거 줄에는 없다
        assert.ok(!S.basis.some((t) => / — .*(해제 예고|발효 예정)$/.test(t)), S.basis.join(' / '));
        assert.deepStrictEqual(S.warnings.rows, [['제주도북부앞바다', '풍랑주의보', '06~09시 해제 예고'], ['제주도서부앞바다', { text: '풍랑주의보 예비특보', rank: 1 }, '21~24시 발효 예정']]);
        assert.ok(S.advice.startsWith('15~24시 비양도 ') && S.advice.endsWith('해리 해역 운항에 주의가 요구됩니다.') && !/따라서/.test(S.advice + L.advice), S.advice);
        assert.ok(!JSON.stringify(b.summary).includes('관심 이상'), '「관심 이상」 용어를 쓰지 않음');
        assert.deepStrictEqual([b.overview.land, b.overview.sea, b.overview.source], [null, null, 'template'], '틀(AI 없음)이면 해설 없음');
        assert.equal(b.rulesVersion, 'station-briefing-rules-v27'); assert.equal(typeof R.templateOverview, 'undefined', '종전 틀 총평 문단은 없앰');
    });
    const si = AI.stationInput(b);
    // AI 분석 문단 견본(2026-10-17 §11.10.4 — 3~5문장, 마지막 「따라서 … 필요합니다」. 그 전 §11.10 해설은 1~2문장): 허용 숫자·지명·단계만 쓴 글. 아래 검사들이 이것을 조금씩 바꿔 실패를 만든다.
    const good = { land: '협재해수욕장은 사람이 평소의 1.8배로 붐벼 물가 접근에 주의가 필요합니다. 해안 바람 9m/s로 튜브가 떠밀릴 수 있습니다. 따라서 협재해수욕장 주변 연안사고에 주의가 요구됩니다.', sea: '15시부터 유의파고 2.4m로 높아져 15~24시 비양도 주변 해역 운항에 주의가 필요합니다. 21시부터는 제주도서부앞바다 풍랑주의보 예비특보 시각에 들어갑니다. 따라서 비양도 주변 해역 운항에 주의가 요구됩니다.' };
    await check('AI 응답 검증: 숫자·N배·지명·단계 말·공식 단계 이름·금지어·문장 수(3~5 — §11.10.4)·마지막 「따라서」·해상만 관할 · 필수 포함 검사 없음', () => {
        const bad = (o, code) => { const v = AI.validateOverview({ ...good, ...o }, si); assert.ok(!v.ok && v.errors.some((e) => e.startsWith(code)), code + ' 기대, 실제 ' + v.errors.join(',')); };
        bad({ sea: good.sea.replace('2.4m', '3.7m') }, 'number:3.7');
        bad({ sea: good.sea + ' 이 해역은 평소보다 사고가 2배 많습니다.' }, 'multiplier');
        bad({ sea: good.sea.replace('비양도', '서귀포항 부근 비양도') }, 'place:서귀포항');
        bad({ sea: good.sea.replace('주의가 필요합니다.', '경계가 필요합니다.') }, 'level:경계');
        bad({ sea: good.sea.replace('들어갑니다.', "들어가고 공식 사고예보가 '경계'입니다.") }, "label:'경계'");
        bad({ land: good.land.replace('물가 접근에', '순찰과 물가 접근에') }, 'forbidden:순찰');
        bad({ land: good.land.replace('있습니다.', '있으나 안전합니다.') }, 'forbidden:안전');
        bad({ sea: '짧습니다. 따라서 관심이 요구됩니다.' }, 'shape:sea-sentences-2');
        bad({ sea: '하나. 둘. 셋. 넷. 다섯. 따라서 관심이 요구됩니다.' }, 'shape:sea-sentences-6');
        bad({ sea: good.sea.replace('따라서 비양도 주변 해역 운항에 주의가 요구됩니다.', '비양도 주변 해역 운항에 주의가 필요합니다.') }, 'shape:sea-no-conclusion');
        bad({ land: null }, 'shape:land-missing');
        const so = { ...si, land: null };
        assert.ok(vo({ sea: good.sea, land: '육상 글입니다.' }, so).errors.includes('shape:land-not-allowed'));
        assert.ok(AI.validateOverview(good, si).ok, AI.validateOverview(good, si).errors.join(','));
        // §11.10.5: 마지막 문장 단계 말은 결론 단계(해상 주의)와 같아야 해 「관심」 → 「주의」로 바꿨다(관심이면 level-last — [§11.10.5-1])
        assert.deepStrictEqual(AI.validateOverview({ ...good, sea: '오후에는 바람이 강해집니다. 저녁에는 물결이 높아집니다. 따라서 해상 변화에 주의가 요구됩니다.' }, si).errors, [], '첫 해역 이름 없어도 통과(필수 포함 검사 없앰)');
        assert.equal(si.required, undefined); assert.deepStrictEqual([AI.MIN_S, AI.MAX_S, AI.MAX_CHARS], [3, 5, 460]);   // §11.10.22 F(종전 420)
        // 배수는 문단별(독립 검토 B3): 해상 = 해제 칸 1.2·1.3, 육상 = 사람 배수 1.8 — 서로 섞이지 않는다.
        assert.deepStrictEqual(si.allowed_multiplier_keys.sea, ['1.2_1.3|배', '1.2|배', '1.3|배'].map((k) => k.replace('_', '~')).sort());
        assert.ok(si.allowed_multiplier_keys.land.includes('1.8|배') && !si.allowed_multiplier_keys.sea.includes('1.8|배') && !si.allowed_multiplier_keys.land.includes('1.2|배'));
        // 2026-10-17 §11.10: 총평 후보가 3곳까지라 모슬포 해역(15시 이후 파고 — 관심)도 후보 → 허용 지명. 후보가 아닌 해역 이름이 빠지는 것은 [결정3]·[A5] 가 본다.
        assert.ok(si.allowed_places.includes(b.sea.overviewTop[2].name) && b.sea.overviewTop[2].name.startsWith('모슬포'), '총평 후보 3곳째 해역 이름도 허용');
    });
    const stationsFor = (n) => Array.from({ length: n }, (_, i) => { const x = hallim(); x.key = (i < 2 ? '제주해양경찰서' : '서귀포해양경찰서') + '|파출소' + i; x.office = i < 2 ? '제주해양경찰서' : '서귀포해양경찰서'; return R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }); });
    const respond = (list, tweak = (o) => o) => JSON.stringify({ stations: list.map((s) => ({ id: s.id, ...tweak({ land: good.land, sea: good.sea }, s.id) })) });
    const idsIn = (prompt) => JSON.parse(prompt.slice(prompt.indexOf('\n{') + 1)).stations;
    const cfg = { method: 'chatgpt', chatgptModel: 'gpt-6-luna', geminiModel: 'gemini-2.5-flash', batchUnit: 'office', onlyChanged: true };
    await check('AI 순서: VM 먼저(해양경찰서별 묶음 2회) → 모델 전달 → 출처 chatgpt', async () => {
        const calls = [];
        const ad = { vm: { available: () => true, call: async ({ prompt, model }) => { calls.push(['vm', model, idsIn(prompt).length]); return '```json\n' + respond(idsIn(prompt)) + '\n```'; } }, gemini: { available: () => true, call: async () => { calls.push(['gemini']); throw new Error('불리면 안 됨'); } } };
        const r = await AI.generate({ briefings: stationsFor(3), config: cfg, adapters: ad, now: T0 });
        assert.deepStrictEqual(calls, [['vm', 'gpt-6-luna', 2], ['vm', 'gpt-6-luna', 1]]);
        assert.ok(Object.values(r.overviews).every((o) => o.source === 'chatgpt' && o.model === 'gpt-6-luna'));
        assert.equal(r.stats.ai, 3);
    });
    await check('AI 순서: VM 꺼짐 → Gemini · Gemini 도 실패 → 틀(오류 기록) · 방식 「틀」이면 호출 없음', async () => {
        const calls = [];
        const ad = { vm: { available: () => false, call: async () => { calls.push('vm'); return ''; } }, gemini: { available: () => true, call: async ({ prompt, model }) => { calls.push('gemini:' + model); return respond(idsIn(prompt)); } } };
        const r = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: ad, now: T0 });
        assert.deepStrictEqual(calls, ['gemini:gemini-2.5-flash']); assert.equal(Object.values(r.overviews)[0].source, 'gemini');
        assert.ok(r.errors.some((e) => e.provider === 'vm' && e.reason === 'VM 작업자 연결 없음'));
        const calls2 = [];
        const ad2 = { vm: { available: () => true, call: async () => { calls2.push('vm'); throw new Error('codex 시간초과'); } }, gemini: { available: () => true, call: async () => { calls2.push('gemini'); throw new Error('HTTP 503'); } } };
        const r2 = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: ad2, now: T0 });
        // §11.10.4: VM 최대 3번(여기선 3번 잇달아 실패 → 차단기) → Gemini 한 번 → 규칙 분석(종전 「VM→Gemini 를 1회 더」 ['vm','gemini','vm','gemini'])
        assert.deepStrictEqual(calls2, ['vm', 'vm', 'vm', 'gemini'], 'VM 3번 → Gemini 1번');
        const o = Object.values(r2.overviews)[0]; assert.equal(o.source, 'template'); assert.deepStrictEqual([o.land, o.sea], [null, null], '해설 없음(종전 틀 문단 대체)');
        assert.ok(r2.errors.some((e) => e.stage === 'call' && e.reason === 'codex 시간초과'));
        let n = 0; const r3 = await AI.generate({ briefings: stationsFor(2), config: { ...cfg, method: 'template' }, adapters: { vm: { available: () => true, call: async () => { n++; } } }, now: T0 });
        assert.equal(n, 0); assert.equal(r3.stats.template, 2);
    });
    await check('검증 실패: 그 관할만 VM 으로 다시(§11.10.4 — 최대 3번) → 그래도 실패면 규칙 분석, 다른 관할은 AI 그대로 · 다시 시도 성공이면 AI', async () => {
        let round = 0;
        const ad = { vm: { available: () => true, call: async ({ prompt }) => { round++; return respond(idsIn(prompt), (o, id) => id.endsWith('파출소0') ? { ...o, sea: o.sea + ' 순찰이 필요합니다.' } : o); } } };
        const r = await AI.generate({ briefings: stationsFor(2), config: { ...cfg, batchUnit: 'station' }, adapters: ad, now: T0 });
        assert.equal(round, 4, '관할0 VM 세 번(§11.10.4 — Gemini 어댑터 없음) + 관할1 한 번');
        assert.equal(r.overviews['제주해양경찰서|파출소0'].source, 'template'); assert.equal(r.overviews['제주해양경찰서|파출소1'].source, 'chatgpt');
        assert.ok(r.errors.filter((e) => e.stage === 'validate').length === 3 && r.errors.every((e) => e.stage !== 'validate' || e.reason.includes('forbidden:순찰')));
        let k = 0;
        const ad2 = { vm: { available: () => true, call: async ({ prompt }) => { k++; return respond(idsIn(prompt), (o) => k === 1 ? { ...o, sea: o.sea.replace('2.4m', '9.9m') } : o); } } };
        const r2 = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: ad2, now: T0 });
        assert.equal(Object.values(r2.overviews)[0].source, 'chatgpt'); assert.equal(r2.stats.retried, 1);
    });
    await check('묶음 단위: 파출소 3회 · 해양경찰서 2회 · 지방청 1회', async () => {
        for (const [unit, want] of [['station', 3], ['office', 2], ['region', 1]]) {
            let n = 0; const ad = { vm: { available: () => true, call: async ({ prompt }) => { n++; return respond(idsIn(prompt)); } } };
            await AI.generate({ briefings: stationsFor(3), config: { ...cfg, batchUnit: unit }, adapters: ad, now: T0 }); assert.equal(n, want, unit);
        }
    });
    await check('입력 해시 재사용: 같은 입력이면 지난 AI 총평 재사용(호출 0) · 한 관할만 바뀌면 그 관할만 · 「바뀐 곳만」 끄면 전부', async () => {
        let n = 0; const ad = { vm: { available: () => true, call: async ({ prompt }) => { n += idsIn(prompt).length; return respond(idsIn(prompt)); } } };
        const first = await AI.generate({ briefings: stationsFor(3), config: cfg, adapters: ad, now: T0 });
        const prev = Object.fromEntries(Object.entries(first.overviews).map(([k, o]) => [k, { overview: o }]));
        n = 0; const again = await AI.generate({ briefings: stationsFor(3), config: cfg, previous: prev, adapters: ad, now: T0 });
        assert.equal(n, 0); assert.equal(again.stats.reused, 3); assert.ok(Object.values(again.overviews).every((o) => o.reused));
        const changed = stationsFor(3); const x = hallim(); x.key = changed[1].key; x.office = '제주해양경찰서'; x.land.spots[0].people.ratio = 2.6;
        changed[1] = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        n = 0; const third = await AI.generate({ briefings: changed, config: cfg, previous: prev, adapters: { vm: { available: () => true, call: async ({ prompt }) => { n += idsIn(prompt).length; return respond(idsIn(prompt), (o, id) => id === changed[1].key ? { ...o, land: o.land.replace('1.8배', '2.6배') } : o); } } }, now: T0 });
        assert.equal(n, 1); assert.equal(third.stats.reused, 2);
        n = 0; await AI.generate({ briefings: stationsFor(3), config: { ...cfg, onlyChanged: false }, previous: prev, adapters: ad, now: T0 }); assert.equal(n, 3);
    });

    await check('[§11.10.56] 세션 정시 판(generate drafts) — 입력이 같고 통과한 관할은 세션 글(AI 안 부름) · 입력이 바뀌면 AI(오류 없음) · 일감 때 검사 탈락은 오류(provider session)+AI · 빠진 관할은 AI · 세션 글은 다음 실행에서 재사용 · 규칙 분석만이면 세션 글도 안 씀', async () => {
        const bs = stationsFor(4), si = (b) => AI.stationInput(b, null), h = (b) => AI.sessionHash(si(b), null);
        const drafts = {
            [bs[0].key]: { ok: true, errors: [], land: good.land, sea: good.sea, hash: h(bs[0]) },
            [bs[1].key]: { ok: true, errors: [], land: good.land, sea: good.sea, hash: 'old-input' },
            [bs[2].key]: { ok: false, errors: ['place:가짜항'], land: good.land, sea: '가짜항 해역은 위험합니다.', hash: h(bs[2]) },
            [bs[3].key]: { ok: false, missing: true, errors: ['missing:station'], land: null, sea: null, hash: h(bs[3]) },
        };
        let asked = [];
        const ad = { vm: { available: () => true, call: async ({ prompt }) => { asked = asked.concat(idsIn(prompt).map((x) => x.id)); return respond(idsIn(prompt)); } } };
        const r = await AI.generate({ briefings: bs, config: cfg, drafts, adapters: ad, now: T0 });
        assert.equal(r.overviews[bs[0].key].source, 'session'); assert.equal(r.overviews[bs[0].key].sea, good.sea);
        assert.deepStrictEqual(asked.sort(), [bs[1].key, bs[2].key, bs[3].key].sort(), '세션 글을 쓴 관할만 AI 를 안 부름');
        assert.equal(r.stats.session, 1); assert.equal(r.stats.sessionChanged, 1); assert.equal(r.stats.byProvider.session, 1); assert.equal(r.stats.ai, 3);
        const se = r.errors.filter((e) => e.provider === 'session');
        assert.equal(se.length, 1, '오류는 일감 때 검사 탈락 1곳만(입력 바뀜·빠짐은 오류 아님)'); assert.deepStrictEqual(se[0].stations, [bs[2].key]); assert.equal(se[0].reason, 'place:가짜항'); assert.equal(se[0].text.sea, '가짜항 해역은 위험합니다.');
        // 통과로 왔어도 실행 때 다시 검사 — 떨어지면 오류+AI
        asked = [];
        const r2 = await AI.generate({ briefings: [bs[0]], config: cfg, drafts: { [bs[0].key]: { ok: true, errors: [], land: good.land, sea: good.sea + ' 순찰이 필요합니다.', hash: h(bs[0]) } }, adapters: ad, now: T0 });
        assert.equal(r2.overviews[bs[0].key].source, 'chatgpt'); assert.equal(r2.errors.filter((e) => e.provider === 'session').length, 1);
        // 다음 실행(특보 변경·관리자 실행)에서 입력이 같으면 세션 글을 재사용 — AI 를 다시 부르지 않는다
        asked = [];
        const prev = { [bs[0].key]: { overview: r.overviews[bs[0].key] } };
        const r3 = await AI.generate({ briefings: [bs[0]], config: cfg, previous: prev, adapters: ad, now: T0 });
        assert.deepStrictEqual(asked, []); assert.equal(r3.overviews[bs[0].key].source, 'session'); assert.equal(r3.stats.reused, 1);
        // 규칙 분석만(template)이면 세션 글도 쓰지 않는다 · drafts 없으면 stats 에 session 칸이 없다(종전 결과 그대로)
        const r4 = await AI.generate({ briefings: [bs[0]], config: { ...cfg, method: 'template' }, drafts, adapters: ad, now: T0 });
        assert.equal(r4.overviews[bs[0].key].source, 'template');
        const r5 = await AI.generate({ briefings: [bs[0]], config: cfg, adapters: ad, now: T0 });
        assert.ok(!('session' in r5.stats));
    });

    // ── 서비스(가짜 시계·저장소) ──
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-')), alerts = path.join(tmp, 'weather_alerts.json');
    let NOW = Date.parse('2026-10-17T06:49:00+09:00');   // §11.10.22 D — 아침 판 시작 06:50 바로 전
    const poly = (x0, y0) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x0, y0 + 0.2], [x0 + 0.2, y0 + 0.2], [x0 + 0.2, y0], [x0, y0]]] });
    const fakeStations = [{ key: '제주해양경찰서|한림파출소', idx: '0', name: '한림파출소', office: '제주해양경찰서', region: '제주지방해양경찰청', address: '제주특별자치도 제주시 한림읍 한림해안로 196', geometry: poly(126.1, 33.35), bounds: [126.1, 33.35, 126.3, 33.55], seaOnly: false },
        { key: '제주해양경찰서|애월파출소', idx: '1', name: '애월파출소', office: '제주해양경찰서', region: '제주지방해양경찰청', address: '제주특별자치도 제주시 애월읍 애월해안로 1', geometry: poly(126.3, 33.45), bounds: [126.3, 33.45, 126.5, 33.65], seaOnly: false }];
    const tree = (lvl) => ({ 남해: { 제주도해상: { 제주도서부앞바다: { current: lvl ? { wrnTp: 'V', wrnTpNm: '풍랑', wrnLvl: lvl, tmFc: '2026년 10월 17일 10시 00분', tmEf: '2026년 10월 17일 10시 00분', clrNtcTm: '17일 오후(15시~18시)' } : null, upcoming: null, history: [], children: {} } } } });
    fs.writeFileSync(alerts, JSON.stringify({ current: tree(null) }));
    const cell = { i: 0, id: '9001', lat: 33.44, lon: 126.24, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, warnZone: '제주도서부앞바다', warnSubZone: null, geometry: poly(126.22, 33.42) };
    const fakeRisk = { marineInputs: () => ({ accident: { cells: [cell], frames: {} }, cells: { cells: [] }, congestion: null, warnings: I.readJson(alerts), sources: { accident: { status: 'ok' }, congestion: { status: 'ok' }, zoneForecasts: { status: 'ok' }, warnings: { status: 'ok' } }, weather: () => ({ wh: 1, ws: 5, forecastAt: null }) }), spots: () => ({ spots: [] }) };
    const fakeMarine = { stationAt: (p) => (p[0] >= 126.1 && p[0] < 126.3 && p[1] >= 33.35 && p[1] < 33.55 ? { id: '0' } : null), cellHistory: () => ({ count: 0 }) };
    let vmCalls = 0;
    const svc = SB.createService({ dir: path.join(tmp, 'sb'), clock: () => NOW, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: alerts, hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
        adapters: { vm: { available: () => true, call: async ({ prompt }) => { vmCalls++; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => false } } });
    await check('[§11.10.53] 세션 시험 — trialJob 은 정시 판 재료로 묶음별 지시문만 만들고(AI 안 부름·날짜 파일 안 씀) · trialResult 는 같은 검사로 판정해 session_trials.json 에만 남김 · 모르는 일감 404 · 잘못된 kind 400', async () => {
        const td = path.join(tmp, 'trial'); fs.mkdirSync(td, { recursive: true });
        let calls = 0;
        const tsv = SB.createService({ dir: td, clock: () => Date.parse('2026-10-17T16:40:00+09:00'), risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: alerts, hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
            adapters: { vm: { available: () => true, call: async () => { calls++; return '{}'; } }, gemini: { available: () => false } } });
        const job = await tsv.trialJob({ kind: 'evening' });
        assert.equal(job.stations, 2); assert.ok(job.batches.length >= 1 && job.batches.every((b) => typeof b.prompt === 'string' && b.prompt.length > 100 && b.keys.length));
        assert.equal(calls, 0, 'AI 를 부르지 않는다');
        assert.ok(!fs.readdirSync(td).some((f) => f.startsWith('briefings_')), '날짜 파일을 쓰지 않는다');
        const keys = job.batches.flatMap((b) => b.keys);
        const good = keys[0], text = JSON.stringify({ stations: [{ id: good, land: null, sea: '짧음' }] });
        const r = tsv.trialResult({ job_id: job.job_id, answers: [{ batch: job.batches[0].name, text }, { batch: 'x', text: '이건 JSON 아님' }], timings: { session_start: '2026-10-17T07:41:00Z', writing_ms: 12345, '이상한 값': { a: 1 } } });
        assert.equal(r.stations, 2); assert.equal(r.passed + r.failed + r.missing, 2); assert.equal(r.missing, 1, '답이 없는 관할'); assert.equal(r.parseErrors, 1);
        assert.equal(r.failed, 1, '짧은 글은 검사에서 떨어진다(같은 validateOverview)'); assert.ok(r.topErrors.length);
        assert.equal(r.timings.writing_ms, 12345); assert.equal(r.timings['이상한 값'], null, '숫자·글 아닌 값은 버림');
        const log = tsv.trialLog(); assert.equal(log.length, 1); assert.equal(log[0].job_id, job.job_id); assert.ok(!('perStation' in log[0]), '기록에는 관할별 상세를 싣지 않는다');
        assert.ok(!fs.readdirSync(td).some((f) => f.startsWith('briefings_') || f === 'error_log.json'), '오류 기록·날짜 파일 그대로');
        assert.throws(() => tsv.trialResult({ job_id: 'nope', answers: [] }), (e) => e.status === 404);
        await assert.rejects(() => tsv.trialJob({ kind: 'warning' }), (e) => e.status === 400, '특보 변경 판은 시험 대상 아님');
        // 표본 글 · 지금 판과 나란히(trialCompare) — 날짜 파일이 없으면 current 는 null, 있으면 그 관할의 overview
        assert.ok(Array.isArray(log[0].samples) && log[0].samples.length === 2 && log[0].samples.some((x) => x.key === good && x.sea === '짧음' && x.ok === false), '표본에 세션 글');
        let cmp = tsv.trialCompare(job.job_id);
        assert.equal(cmp.pairs.length, 2); assert.ok(cmp.pairs.every((x) => x.current === null), '날짜 파일 없음 → 지금 판 없음');
        fs.writeFileSync(path.join(td, 'briefings_' + job.targetDate + '.json'), JSON.stringify({ date: job.targetDate, stations: { [good]: { generatedAt: '2026-10-17T06:50:00+09:00', trigger: { kind: 'morning' }, overview: { land: 'L', sea: '지금 AI 글', source: 'claude2' } } } }));
        cmp = tsv.trialCompare(job.job_id);
        const pg = cmp.pairs.find((x) => x.key === good);
        assert.equal(pg.current.sea, '지금 AI 글'); assert.equal(pg.current.source, 'claude2'); assert.equal(pg.session.sea, '짧음');
        assert.throws(() => SB.createService({ dir: fs.mkdtempSync(path.join(tmp, 'e-')), clock: () => 0, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations }).trialCompare('x'), (e) => e.status === 404);
    });
    await check('[§11.10.56] 세션 정시 판(서비스) — 판 종류는 서버가 시계로 · 일감은 파일(다시 켜져도 같은 일감) · 답은 한 번 · 답이 없으면 시작을 10분 미룸 · 정시 판이 답을 씀(탈락은 오류 provider session) · 늦은 답 409 · 세션을 쓰던 서버에 일감이 없으면 「none」', async () => {
        const sd = path.join(tmp, 'sess'); fs.mkdirSync(sd, { recursive: true });
        fs.writeFileSync(path.join(sd, 'state.json'), JSON.stringify({ done: ['2026-10-16|night'] }));
        let T = Date.parse('2026-10-17T06:10:00+09:00'), calls = 0, boom = false;
        const boomRisk = { ...fakeRisk, marineInputs: () => { if (boom) throw new Error('수집 실패 흉내'); return fakeRisk.marineInputs(); } };
        const mk = () => SB.createService({ dir: sd, clock: () => T, risk: boomRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: alerts, hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
            adapters: { vm: { available: () => true, call: async ({ prompt }) => { calls++; return JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => false } } });
        let sv = mk();
        await assert.rejects(() => sv.sessionJob(), (e) => e.status === 404, '06:10 — 만들기 시작 30분 전보다 이름');
        T = Date.parse('2026-10-17T06:35:00+09:00');
        const job = await sv.sessionJob();
        assert.equal(job.kind, 'morning', '판 종류는 서버가 정함'); assert.equal(job.edition, '07:30 판'); assert.equal(job.targetDate, '2026-10-17'); assert.equal(job.deadline, '2026-10-17T07:00:00+09:00');
        assert.equal(job.stations, 2); assert.ok(job.batches.every((b) => b.prompt.length > 100)); assert.equal(calls, 0, 'AI 안 부름');
        const onDisk = I.readJson(path.join(sd, 'session_job.json')); assert.equal(onDisk.job_id, job.job_id); assert.ok(!('prompt' in onDisk.batches[0]), '파일에는 지시문 대신 관할 입력');
        // 서버가 다시 켜져도(새 서비스) 같은 일감
        T = Date.parse('2026-10-17T06:40:00+09:00'); sv = mk();
        const again = await sv.sessionJob(); assert.equal(again.job_id, job.job_id); assert.deepStrictEqual(again.batches.map((b) => b.prompt), job.batches.map((b) => b.prompt), '지시문도 같음');
        // 06:50 — 답이 아직 → 만들기 시작을 미룸
        T = Date.parse('2026-10-17T06:50:00+09:00');
        let tk = await sv.tick(); assert.equal(tk.sessionWait, '2026-10-17|morning'); assert.ok(!tk.edition); assert.ok(!fs.existsSync(path.join(sd, 'briefings_2026-10-17.json')));
        await assert.rejects(() => sv.sessionJob(), (e) => e.status === 404, '시작 시각이 지나면 새 일감을 주지 않음');
        // 답(검사에 떨어지는 글) — 한 번만
        T = Date.parse('2026-10-17T06:52:00+09:00');
        const keys = job.batches.flatMap((b) => b.keys);
        assert.throws(() => sv.sessionResult({ job_id: 'nope', answers: [] }), (e) => e.status === 404);
        const res = sv.sessionResult({ job_id: job.job_id, answers: [{ batch: job.batches[0].name, text: JSON.stringify({ stations: [{ id: keys[0], land: null, sea: '짧음' }] }) }], timings: { session_start: 'a' }, note: 'n' });
        assert.equal(res.failed, 1); assert.equal(res.missing, 1); assert.equal(res.kind, 'morning');
        assert.throws(() => sv.sessionResult({ job_id: job.job_id, answers: [] }), (e) => e.status === 409, '두 번째 답은 받지 않음');
        await assert.rejects(() => sv.sessionJob(), (e) => e.status === 404 || e.status === 409);
        // 다음 점검 — 실행이 던지면(수집 실패·배포로 끊김) 답은 그대로 남아 다시 돌 때 쓴다(독립 검토 중1)
        boom = true; tk = await sv.tick(); assert.equal(tk.failed, '2026-10-17|morning'); boom = false;
        assert.equal(I.readJson(path.join(sd, 'session_job.json')).status, 'submitted', '실패한 실행은 답을 닫지 않음');
        T = Date.parse('2026-10-17T07:03:00+09:00');   // 백오프 10분 뒤 — 정시 판이 답을 씀(탈락 관할은 오류 provider session 으로 남기고 AI 사슬)
        tk = await sv.tick(); assert.equal(tk.edition, '2026-10-17|morning');
        const st = sv._state(); assert.equal(st.lastRun.session.status, 'used'); assert.equal(st.lastRun.session.used, 0); assert.equal(st.lastRun.session.submitted.failed, 1);
        assert.ok(st.errors.some((e) => e.provider === 'session' && e.stations[0] === keys[0] && e.reason), '세션 탈락 오류가 실행 오류에');
        assert.ok(!st.errors.some((e) => e.provider === 'session' && e.stations[0] === keys[1]), '빠진 관할은 오류 아님');
        assert.equal(I.readJson(path.join(sd, 'session_job.json')).status, 'used');
        assert.deepStrictEqual(sv.jobLog().map((x) => x.event), ['issued', 'submitted', 'used']);
        assert.ok(calls > 0, '나머지는 AI 사슬');
        // 저녁 판 — 일감을 받아 놓고 답이 없으면 17:00 까지 미루고 그 뒤 AI 로만 · 늦은 답 409
        T = Date.parse('2026-10-17T16:35:00+09:00');
        const ev = await sv.sessionJob(); assert.equal(ev.kind, 'evening');
        T = Date.parse('2026-10-17T16:59:00+09:00'); tk = await sv.tick(); assert.equal(tk.sessionWait, '2026-10-17|evening');
        T = Date.parse('2026-10-17T17:00:00+09:00'); tk = await sv.tick(); assert.equal(tk.edition, '2026-10-17|evening');
        assert.equal(sv._state().lastRun.session.status, 'late');
        assert.throws(() => sv.sessionResult({ job_id: ev.job_id, answers: [] }), (e) => e.status === 409, '늦은 답');
        // 밤 판 — 세션을 쓰던 서버인데 일감이 없음 → none(관리자 푸시가 밝힘). 기한 없이(독립 검토 중4)
        T = Date.parse('2026-10-17T22:20:00+09:00'); tk = await sv.tick(); assert.equal(tk.edition, '2026-10-17|night');
        assert.deepStrictEqual(sv._state().lastRun.session, { status: 'none' });
        // 기다리는 동안 특보 변경은 미룸(독립 검토 중3) · 마감 뒤라도 정시 판이 아직 시작 안 했으면 답을 받고 씀(중2)
        T = Date.parse('2026-10-18T06:35:00+09:00'); const mo = await sv.sessionJob();
        T = Date.parse('2026-10-18T06:52:00+09:00'); fs.writeFileSync(alerts, JSON.stringify({ current: tree('주의보') }));
        tk = await sv.tick(); assert.equal(tk.sessionWait, '2026-10-18|morning'); assert.ok(!tk.warning && !tk.pending, '특보 변경 처리도 미룸');
        T = Date.parse('2026-10-18T07:00:30+09:00');
        assert.equal(sv.sessionResult({ job_id: mo.job_id, answers: [] }).missing, 2, '마감(07:00) 뒤지만 정시 판이 아직 — 받음');
        tk = await sv.tick(); assert.equal(tk.edition, '2026-10-18|morning'); assert.equal(sv._state().lastRun.session.status, 'used', '「none」이 아님');
        fs.writeFileSync(alerts, JSON.stringify({ current: tree(null) }));
        // 공개 시각이 지난 답은 409 + late · 그 뒤 실행 기록은 late(「none」 아님)
        T = Date.parse('2026-10-18T16:35:00+09:00'); const ev2 = await sv.sessionJob();
        T = Date.parse('2026-10-18T17:30:00+09:00');
        assert.throws(() => sv.sessionResult({ job_id: ev2.job_id, answers: [] }), (e) => e.status === 409);
        assert.equal(I.readJson(path.join(sd, 'session_job.json')).status, 'late');
        tk = await sv.tick(); assert.equal(tk.edition, '2026-10-18|evening'); assert.equal(sv._state().lastRun.session.status, 'late');
        // 규칙 분석만(template)이면 기다리지 않고 「none」도 없음(하5)
        sv.writeConfig({ method: 'template' });
        T = Date.parse('2026-10-18T22:05:00+09:00'); await sv.sessionJob();
        T = Date.parse('2026-10-18T22:20:00+09:00'); tk = await sv.tick(); assert.equal(tk.edition, '2026-10-18|night', '기다리지 않음'); assert.ok(!sv._state().lastRun.session);
        sv.writeConfig({ method: 'ai' });
        // sessionSeenAt 은 실행이 끝까지 저장해도 남는다(하7)
        assert.ok(sv._state().sessionSeenAt);
    });
    await check('[§11.10.56] 세션 정시 판 관리자 푸시 — 「세션 N」 따로 세기 · 안 옴·늦음·일부만 쓰임은 한 줄로 밝힘 · 다 쓰였으면 덧붙이지 않음', () => {
        const one = (stats, session) => SB.runPushText({ kind: 'morning', method: 'ai', session, results: [{ date: '2026-10-17', stations: 97, stats, errors: 3, rule: [] }] }).body;
        assert.equal(one({ ai: 15, session: 80, reused: 2, template: 0 }, { status: 'used', used: 80, changed: 10, submitted: { passed: 95, failed: 2, missing: 0 } }), '97곳 모두 AI 분석(세션 80 · 새로 15 · 재사용 2) · 오류 3\n세션: 통과 95 중 80곳 사용(입력 바뀜 10) · 검사 탈락 2');
        assert.equal(one({ ai: 0, session: 97, template: 0 }, { status: 'used', used: 97, changed: 0, submitted: { passed: 97, failed: 0, missing: 0 } }), '97곳 모두 AI 분석(세션 97 · 새로 0) · 오류 3');
        assert.equal(one({ ai: 90, session: 5, template: 2 }, { status: 'used', used: 5, changed: 0, submitted: { passed: 5, failed: 0, missing: 92 } }), '97곳 — 세션 5 · AI 90 · 규칙 분석 2 · 오류 3\n세션: 통과 5 중 5곳 사용(빠짐 92)');
        assert.equal(one({ ai: 97, template: 0 }, { status: 'none' }), '97곳 모두 AI 분석 · 오류 3\n세션: 이 판 일감이 없음(예약 작업이 안 떴거나 그때 서버가 꺼져 있었음)');
        assert.equal(one({ ai: 97, template: 0 }, { status: 'late' }), '97곳 모두 AI 분석 · 오류 3\n세션: 시작 10분 뒤까지 답이 없어 모두 AI');
        assert.equal(one({ ai: 97, template: 0 }, null), '97곳 모두 AI 분석 · 오류 3', '세션을 안 쓰는 서버는 종전 글 그대로');
    });
    await check('서비스 일정(가짜 시계): 06:49 없음 → 06:50 아침 판(고정 2곳) 만들어 07:30 공개 대기 → 07:30 부터 보임 → 같은 시각 다시 점검해도 한 번만', async () => {
        fs.mkdirSync(path.join(tmp, 'sb'), { recursive: true });
        fs.writeFileSync(path.join(tmp, 'sb', 'state.json'), JSON.stringify({ done: ['2026-10-16|night'] }));
        assert.deepStrictEqual(await svc.tick(), {});
        NOW = Date.parse('2026-10-17T06:50:00+09:00'); const r = await svc.tick();
        assert.equal(r.edition, '2026-10-17|morning');
        const day = I.readJson(path.join(tmp, 'sb', 'briefings_2026-10-17.json'));
        assert.deepStrictEqual(Object.keys(day.pending).sort(), ['제주해양경찰서|애월파출소', '제주해양경찰서|한림파출소'], '공개 시각(07:30) 전이라 대기(§11.10.4)');
        assert.deepStrictEqual(day.stations, {});
        const h = day.pending['제주해양경찰서|한림파출소'];
        assert.equal(h.edition, 'morning'); assert.equal(h.publishAt, '2026-10-17T07:30:00+09:00');
        assert.equal(h.overview.source, 'template', 'VM 응답이 검증에 떨어지면 규칙 분석(VM 3번 — Gemini 없음)');
        assert.ok(svc.status().errors.some((e) => e.stage === 'validate' && e.attempt === 3), '시도 번호 기록');
        assert.equal(h.location.estimated, true, '카카오 없이(시험) 대표 위치 추정');
        assert.deepStrictEqual(svc.pick({ key: '제주해양경찰서|한림파출소', day: 'auto' }), { date: '2026-10-17', briefing: null, fallback: false, nextExpectedAt: '2026-10-17T07:30:00+09:00' });
        NOW = Date.parse('2026-10-17T07:30:00+09:00');
        assert.equal(svc.pick({ key: '제주해양경찰서|한림파출소', day: 'auto' }).briefing.edition, 'morning', '07:30 부터 보임');
        const again = await svc.tick(); assert.equal(again.edition, undefined);
    });
    await check('특보 변경: 처음 서명은 기록만 → 서부앞바다 주의보 발효로 바뀌면 그 구역에 걸친 관할(한림)만 다시 · trigger 기록', async () => {
        NOW = Date.parse(at(10)); vmCalls = 0;
        fs.writeFileSync(alerts, JSON.stringify({ current: tree(null) })); fs.utimesSync(alerts, new Date(), new Date(Date.now() + 1000));
        const first = await svc.tick(); assert.equal(first.warning, undefined, '처음 본 서명은 기록만');
        fs.writeFileSync(alerts, JSON.stringify({ current: tree('주의보') })); fs.utimesSync(alerts, new Date(), new Date(Date.now() + 5000));
        NOW = Date.parse('2026-10-17T10:05:00+09:00');
        // 디바운스(독립 검토 C9): 마지막 변경 뒤 3분 조용할 때 한 번 — 10:05 · 10:07 은 대기, 10:08 에 만든다.
        assert.deepStrictEqual(await svc.tick(), { pending: ['제주도서부앞바다'] });
        NOW = Date.parse('2026-10-17T10:07:00+09:00'); assert.deepStrictEqual(await svc.tick(), { pending: ['제주도서부앞바다'] });
        NOW = Date.parse('2026-10-17T10:08:00+09:00');
        const r = await svc.tick();
        assert.deepStrictEqual(r.warning, ['제주해양경찰서|한림파출소']); assert.deepStrictEqual(r.zones, ['제주도서부앞바다']);
        const day = I.readJson(path.join(tmp, 'sb', 'briefings_2026-10-17.json')), h = day.stations['제주해양경찰서|한림파출소'];
        assert.equal(h.edition, 'warning'); assert.deepStrictEqual(h.trigger, { kind: 'warning', zones: ['제주도서부앞바다'] }); assert.equal(h.window.from, at(9));
        assert.equal(day.stations['제주해양경찰서|애월파출소'].edition, 'morning', '걸치지 않은 관할은 그대로');
        assert.ok(h.sea.cards[0] && h.sea.cards[0].word === '주의' && h.special.some((x) => x.kind === 'release'), JSON.stringify(h.special));
        const same = await svc.tick(); assert.equal(same.warning, undefined, '같은 파일이면 다시 만들지 않음');
    });
    await check('보여 줄 판(pick): 20:59 오늘 · 21:30 내일 판 없으면 오늘 판 + 23:00 예고 · 23:00 밤 판 뒤 내일', async () => {
        NOW = Date.parse('2026-10-17T20:59:00+09:00');
        let p = svc.pick({ key: '제주해양경찰서|한림파출소', day: 'auto' }); assert.equal(p.date, '2026-10-17'); assert.equal(p.fallback, false);
        NOW = Date.parse('2026-10-17T21:30:00+09:00');
        p = svc.pick({ key: '제주해양경찰서|한림파출소', day: 'auto' });
        assert.equal(p.date, '2026-10-17'); assert.equal(p.fallback, true); assert.equal(p.wanted, '2026-10-18'); assert.equal(p.nextExpectedAt, '2026-10-17T23:00:00+09:00');
        NOW = Date.parse(at(23)); fs.writeFileSync(path.join(tmp, 'sb', 'state.json'), JSON.stringify({ ...svc._state(), done: ['2026-10-17|morning', '2026-10-17|evening'] }));
        const r = await svc.tick(); assert.equal(r.edition, '2026-10-17|night');
        p = svc.pick({ key: '제주해양경찰서|한림파출소', day: 'auto' }); assert.equal(p.date, '2026-10-18'); assert.equal(p.briefing.edition, 'night'); assert.equal(p.briefing.window.from, at(21));
        assert.ok(p.briefing.summary.sea.headline.startsWith('내일 한림파출소 관할 해상의 단계는'), p.briefing.summary.sea.headline);
    });
    await check('설정: 기본값(관리자에게만·VM·해양경찰서 묶음·바뀐 곳만) · 선택지 밖 값 400 · ChatGPT 모델 목록 = codex_bridge 목록에서 gemini 뺀 것', () => {
        // §11.10.51: 기본 method 'ai'(관리자 「AI 모델 설정 → ④」 순서 — 종전 'chatgpt')
        assert.deepStrictEqual(svc.readConfig(), { method: 'ai', chatgptModel: 'gpt-6-luna', geminiModel: 'gemini-2.5-flash', exposure: 'admin', batchUnit: 'office', onlyChanged: true });
        assert.equal(svc.writeConfig({ exposure: 'user', batchUnit: 'region' }).exposure, 'user');
        assert.throws(() => svc.writeConfig({ method: 'claude' }), /설정값 오류/);
        svc.writeConfig({ exposure: 'admin', batchUnit: 'office' });
        assert.deepStrictEqual(SB.CHOICES.chatgptModel, require('../services/codex_bridge').ANSWER_MODELS.filter((m) => m !== 'gemini'));
    });
    await check('대표 위치: 가짜 카카오 성공은 저장·재사용, 일치 없음은 추정(같은 주소면 다시 안 물음), 호출 고장은 다음에 다시', async () => {
        const f = path.join(tmp, 'loc.json'); let asked = [];
        const geo = async (a) => { asked.push(a); if (a.includes('한림')) return { lat: 33.41, lon: 126.26, resolvedAddress: a }; if (a.includes('애월')) throw new Error('unmatched event'); throw new Error('HTTP 500'); };
        const st3 = fakeStations.concat([{ ...fakeStations[0], key: 'X|고장파출소', address: '제주특별자치도 제주시 어딘가로 1' }]);
        let L = await I.ensureLocations({ stations: st3, landPoints: { '제주해양경찰서|애월파출소': [{ lat: 33.46, lon: 126.31 }, { lat: 33.47, lon: 126.33 }] }, file: f, geocoder: geo, now: T0 });
        assert.equal(L['제주해양경찰서|한림파출소'].source, 'kakao'); assert.equal(L['제주해양경찰서|애월파출소'].estimated, true); assert.equal(L['제주해양경찰서|애월파출소'].method, '관할 관광지·위험구역 중심 평균(2점)');
        assert.equal(L['X|고장파출소'].method, '관할 해역 상자 중심(바다)');
        asked = []; L = await I.ensureLocations({ stations: st3, file: f, geocoder: geo, now: T0 });
        assert.deepStrictEqual(asked, ['제주특별자치도 제주시 어딘가로 1'], '고장(error)만 다시 묻는다');
        const saved = I.readJson(f); assert.equal(saved.stations['X|고장파출소'].reason, 'HTTP 500'); assert.ok(!JSON.stringify(saved).includes('KakaoAK'));
    });
    await check('카카오 호출 모양(가짜 fetch): 행사 위치 찾기와 같은 주소·키 헤더 · 정리된 주소로 질의', async () => {
        let seen = null;
        const fetchImpl = async (url, opt) => { seen = { url: String(url), auth: opt.headers.Authorization }; return { ok: true, json: async () => ({ documents: [{ road_address_name: '강원특별자치도 속초시 청호대교로 97', x: '128.59', y: '38.20' }] }) }; };
        const g = await I.geocodeStation('강 원 특 별 자 치 도 속초시 청호대교 로 97', { fetchImpl, key: 'TESTKEY' });
        assert.equal(g.lat, 38.2); assert.ok(seen.url.startsWith('https://dapi.kakao.com/v2/local/search/keyword.json?query=')); assert.equal(new URL(seen.url).searchParams.get('query'), '강원특별자치도 속초시 청호대교로 97'); assert.equal(seen.auth, 'KakaoAK TESTKEY');
    });

    // ── 노출(라우터, 임시 포트) ──
    await check('노출 판정: 관리자에게만(기본) — 일반 요청 내용 없음 · 등록 기기·관리자 토큰이면 내용 · 사용자에게 · 노출 안 함', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing');
        let exposure = 'admin';
        const fake = { readConfig: () => ({ exposure }), stations: () => fakeStations, stationList: () => fakeStations.map((s) => ({ key: s.key })), stationAreas: () => [{ key: 'k', seas: ['제주'], geometry: null }], pick: () => ({ date: '2026-10-17', briefing: { key: 'k' }, fallback: false }), status: () => ({ config: { exposure }, choices: SB.CHOICES }), writeConfig: (b) => { if (b.exposure === 'x') throw Object.assign(new Error('설정값 오류: exposure'), { status: 400 }); return b; }, run: async () => ({ ok: true }) };
        const app = express(); app.use(createRouter({ service: fake, isAdminDevice: (id) => id === 'fcm-admin-1', verifyToken: (t) => t === 'tok-ok', authorize: (req, res, next) => req.get('X-Admin-Token') === 'tok-ok' ? next() : res.status(401).json({ ok: false }) }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
        const base = 'http://127.0.0.1:' + server.address().port, q = '/api/station-briefing?station=' + encodeURIComponent('제주해양경찰서|한림파출소');
        try {
            const get = async (u, h = {}) => { const r = await fetch(base + u, { headers: h }); return { status: r.status, body: await r.json() }; };
            let r = await get(q); assert.equal(r.body.display, false); assert.equal(r.body.briefing, null); assert.equal(r.body.audience, 'admin');
            r = await get('/api/station-briefing/stations'); assert.deepStrictEqual(r.body.stations, []);
            r = await get('/api/station-briefing/areas'); assert.deepStrictEqual([r.body.display, r.body.areas], [false, []], '관할 구역도 같은 노출 판정');
            r = await get('/api/station-briefing/areas', { 'X-Admin-Device': 'fcm-admin-1' }); assert.deepStrictEqual([r.body.display, r.body.areas.length], [true, 1]);
            r = await get(q, { 'X-Admin-Device': 'fcm-admin-1' }); assert.equal(r.body.display, true); assert.deepStrictEqual(r.body.briefing, { key: 'k' });
            r = await get(q + '&adminToken=fcm-admin-1'); assert.equal(r.body.display, true, '특보 예측과 같은 쿼리 이름');
            r = await get(q, { 'X-Admin-Device': 'other' }); assert.equal(r.body.display, false);
            r = await get(q, { 'X-Admin-Token': 'tok-ok' }); assert.equal(r.body.display, true, 'PC 관리자 토큰');
            r = await get('/api/station-briefing?station=없는관할', { 'X-Admin-Token': 'tok-ok' }); assert.equal(r.status, 404);
            exposure = 'user'; r = await get(q); assert.equal(r.body.display, true);
            exposure = 'off'; r = await get(q, { 'X-Admin-Device': 'fcm-admin-1', 'X-Admin-Token': 'tok-ok' }); assert.equal(r.body.display, false); assert.equal(r.body.briefing, null);
            r = await get('/api/admin/station-briefing/config'); assert.equal(r.status, 401);
            r = await get('/api/admin/station-briefing/config', { 'X-Admin-Token': 'tok-ok' }); assert.equal(r.status, 200); assert.ok(r.body.choices.exposure.includes('user'));
            const put = await fetch(base + '/api/admin/station-briefing/config', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': 'tok-ok' }, body: JSON.stringify({ exposure: 'x' }) }); assert.equal(put.status, 400);
            const run = await fetch(base + '/api/admin/station-briefing/run', { method: 'POST', headers: { 'X-Admin-Token': 'tok-ok' } }); assert.equal(run.status, 202);
        } finally { server.close(); }
    });
    await check('서버 시작 부작용 없음: start() 는 FLY_ALLOC_ID 없으면 false · require 만으로 타이머·파일 쓰기 없음', () => {
        const had = process.env.FLY_ALLOC_ID; delete process.env.FLY_ALLOC_ID;
        try { assert.equal(svc.start(), false); } finally { if (had) process.env.FLY_ALLOC_ID = had; }
    });
    // ── 독립 검토 3건(규칙·AI·운영, 2026-10-16) 회귀 — 결함마다 1:1. 재현 스크립트: scratchpad review_rules·review_ai·review_ops ──
    const seaOnlyInput = (sea, sources = { accident: 'ok', congestion: 'ok', zoneForecasts: 'ok', warnings: 'ok' }) => ({ key: 'k|테스트파출소', name: '테스트파출소', office: 'o', seaOnly: true, sources, sea: { reviewedCells: 1, regions: [], weather: {}, warnings: [], ...sea }, places: [], land: null, tide: null });
    const region = (i, slots, extra = {}) => ({ rid: 'A:' + i, lat: 33 + i * 0.01, lon: 126, haegu: { major: 232, sub: 1, label: '232-1' }, ref: { name: '제주', distNm: 3, bearingWord: '북' }, zone: null, zones: [], slots, history: { count: 0 }, ...extra });
    await check('[A1] 육상 특보·떠밀림은 그날 칸 전부(daily.notices) — 가장 높은 칸 밖 18~21시 풍랑경보·바람 11m/s 도 「경계 필요」', () => {
        const fake = { coastDayDetail: (id, t) => ({ t, index: 60, band: '높음', rows: [], notices: [], daily: { peakAt: at(12), notices: [{ key: 'warning', name: '풍랑경보', state: '발효', from: at(18), to: at(21) }, { key: 'warning', name: '강풍주의보', state: '예비', from: at(21), to: at(21) }, { key: 'drift', windMs: 9, target: '소형 보트·레저기구', from: at(9), to: at(9) }, { key: 'drift', windMs: 11, target: '소형 보트·레저기구', from: at(15), to: at(18) }] }, history: { available: false }, missing: [] }) };
        const L = I.collectLand([{ id: 's1', name: '가나해수욕장', lat: 1, lon: 1, beach: true }], [], { risk: fake, t: at(8) });
        assert.deepStrictEqual(L.spots[0].notices, { effective: ['풍랑경보'], prelim: ['강풍주의보'], windMs: 11, driftTarget: '소형 보트·레저기구', detail: [{ name: '풍랑경보', state: '발효', issued: null, effective: null, release: null }, { name: '강풍주의보', state: '예비', issued: null, effective: null, release: null }] });
        const j = R.landSpot(L.spots[0]); assert.equal(j.rank, 3); assert.equal(j.sourceLabel, '풍랑경보');
    });
    await check('[A2] 결측과 0 구분: 원천이 낡거나 없으면 「평소 수준」·「겹치는 해역은 없습니다」 대신 「확인 불가」 + 총평 근거에 빠진 원천(§11.10 — AI 해설의 빠진 원천 필수 검사는 없앰)', () => {
        const all = R.buildBriefing(seaOnlyInput({ reviewedCells: 5 }, { accident: 'missing', congestion: 'missing', zoneForecasts: 'missing', warnings: 'missing' }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(all.sea.level.word, '확인 불가'); assert.equal(all.sea.overviewLevel.word, '확인 불가'); assert.ok(all.sea.timeBar.every((s) => s.word === '확인 불가'));
        assert.equal(all.summary.sea.headline, '오늘 테스트파출소 관할 해상의 단계는 "확인 불가"입니다.');
        assert.ok(all.summary.sea.basis.includes('확인하지 못한 자료: 해양사고 위험예보·혼잡 예보·해구 예보·기상특보 — 그 근거는 판단에서 뺐습니다'), all.summary.sea.basis.join(' / '));
        assert.ok(all.summary.sea.basis[0].includes('확인된 자료 기준'), all.summary.sea.basis[0]);
        assert.ok(!JSON.stringify(all.summary).includes('평소 수준') && !JSON.stringify(all.summary).includes('겹치는 해역은 없습니다'));
        assert.equal(all.summary.sea.advice, '출항 전 기상청 특보·예보를 직접 확인하는 데 관심이 요구됩니다.');
        const part = R.buildBriefing(seaOnlyInput({}, { accident: 'ok', congestion: 'stale', zoneForecasts: 'ok', warnings: 'ok' }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(part.sea.level.word, '확인 불가(일부)'); assert.deepStrictEqual(part.sea.missing, ['congestion']);
        const si2 = AI.stationInput(part); assert.deepStrictEqual(si2.sea.missing_sources, ['혼잡 예보']);
        assert.ok(part.summary.sea.basis.includes('확인하지 못한 자료: 혼잡 예보 — 그 근거는 판단에서 뺐습니다'), part.summary.sea.basis.join(' / '));
        assert.deepStrictEqual(vo({ land: null, sea: '바람이 약합니다.' }, si2).errors, [], '빠진 원천은 서버 근거가 밝힌다 — 해설에 필수 아님');
        const fine = R.buildBriefing(seaOnlyInput({}), WIN, { generatedAt: R.isoKst(T0) }); assert.equal(fine.sea.level.word, '평소 수준', '원천이 모두 ok 이고 근거가 없으면 평소 수준');
    });
    await check('[A3] 특보 원천이 ok 가 아니면(낡음) 해제 예고·예비 칸·시간 막대 사건을 만들지 않는다', () => {
        const w = [{ zone: 'Z앞바다', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start: at(9), end: at(12), range: true } }, { zone: 'Z앞바다', type: '풍랑', level: '경보', state: '예비', effective: { start: at(18), end: at(21), range: true }, release: null }];
        const stale = R.buildBriefing(seaOnlyInput({ warnings: w }, { accident: 'ok', congestion: 'ok', zoneForecasts: 'ok', warnings: 'stale' }), WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual(stale.special, []); assert.ok(stale.sea.timeBar.every((s) => !s.events.length)); assert.ok(!stale.summary.sea.basis.some((x) => x.includes('해제 예고')));
        const ok = R.buildBriefing(seaOnlyInput({ warnings: w }), WIN, { generatedAt: R.isoKst(T0) }); assert.equal(ok.special.length, 2, '원천이 ok 면 그대로');
    });
    await check('[A4] 해제 예고·예비 범위가 창 시작 전에 시작해도 창과 겹치면 넣는다(17:30 판 12~18시 · 23시 판 18~24시), 사건은 첫 칸에', () => {
        const ev = R.editionWindow('evening', Date.parse('2026-10-17T17:30:00+09:00'));
        const r1 = R.warningEvents([{ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start: at(12), end: at(18), range: true } }], ev);
        assert.equal(r1.special.length, 1); assert.equal(r1.special[0].title, 'Z 풍랑주의보 — 12~18시 해제 예고'); assert.equal(r1.events[0].at, at(15));
        const ng = R.editionWindow('night', Date.parse(at(23)));
        const r2 = R.warningEvents([{ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start: at(18), end: '2026-10-18T00:00:00+09:00', range: true } }, { zone: 'Y', type: '풍랑', level: '경보', state: '예비', effective: { start: at(18), end: '2026-10-18T03:00:00+09:00', range: true }, release: null }], ng);
        assert.deepStrictEqual(r2.special.map((x) => x.kind), ['release', 'prewarn']); assert.equal(r2.special[0].title, 'Z 풍랑주의보 — 10월 17일 18~24시 해제 예고');
        const gone = R.warningEvents([{ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start: at(9), end: at(12), range: true } }], ev);
        assert.equal(gone.special.length, 0, '창 앞에서 끝난 해제 예고는 없음');
    });
    await check('[A5] 카드 순위 아래쪽 해역이 총평 근거여도 사라지지 않는다 — 총평 후보는 총평 단계 순위에서 바로, 단계 말과 총평 문장이 맞는다(2026-10-17 부터 카드 상한 없음 — 12곳 모두 카드)', () => {
        const regions = []; for (let i = 0; i < 11; i++) { const s = {}; for (const h of [6, 9, 12, 15, 18, 21]) s[at(h)] = { accident: '주의' }; regions.push(region(i, s)); }
        regions.push(region(99, { [at(15)]: { accident: '주의', congestion: { level: '높음', index: 12, at: at(15) } } }));
        const x = R.buildBriefing(seaOnlyInput({ reviewedCells: 12, regions }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.sea.cards.length, 12, '카드 상한 없음(종전 10)'); assert.equal(x.sea.cards[11].rid, 'A:99', '카드 순위(지속 칸)로는 맨 끝 — 종전에는 10개 밖이라 카드가 없었다');
        assert.deepStrictEqual(x.sea.overviewTop.map((c) => c.rid), ['A:99']); assert.equal(x.sea.overviewLevel.word, '주의');
        assert.equal(x.summary.sea.headline, '오늘 테스트파출소 관할 해상의 단계는 "주의"입니다.'); assert.ok(x.summary.sea.advice.startsWith('15~18시 ') && !x.summary.sea.advice.includes('시경'), x.summary.sea.advice);
    });
    await check('[A6] 끊긴 시간대를 하나로 잇지 않는다: 06시·21시 경계 → 카드 창·오늘 예상·총평 창 모두 「06~09시·21~24시」, peakAt 06시', () => {
        // 2026-10-16 결정 3(「경계」도 기상·혼잡이 겹칠 때만 총평)으로 두 칸에 혼잡 '높음'을 겹쳐 총평 창도 보이게 했다.
        const cg = { level: '높음', index: 12 };
        const x = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(6)]: { accident: '경계', congestion: cg }, [at(21)]: { accident: '경계', congestion: cg } })] }), WIN, { generatedAt: R.isoKst(T0) });
        const c = x.sea.cards[0];
        assert.equal(c.window, '06~09시·21~24시'); assert.equal(c.peakAt, at(6));
        assert.deepStrictEqual(c.today.lines, ["06~09시·21~24시 해양사고 위험예보 '경계'", "06~09시·21~24시 혼잡 예보 '높음'(혼잡지수 12) → 충돌·접촉 주의"]);
        assert.equal(c.overview.window, '06~09시·21~24시'); assert.equal(c.overview.label, "해양사고 위험예보 '경계'(06~09시·21~24시)");
        assert.equal(R.runsText([at(15), at(18)], '2026-10-17'), '15~21시');
    });
    await check('[결정3] 「경계」 거르기(2026-10-16 *"모두 추천대로."*): 공식 사고예보 「경계」만 있는 칸도 총평 단계 0 — 기상·혼잡이 겹친 칸만 총평에, 해역 카드·시간 막대는 그대로 경계 · AI 검증 상한도 총평 단계', () => {
        const ok = { accident: true, congestion: true, zoneForecasts: true, warnings: true }, s = Date.parse(at(9)), e = s + 3 * 3600000;
        const only = R.slotOf({ accident: '경계' }, s, e, ok);
        assert.equal(only.rank, 3); assert.equal(only.overviewRank, 0); assert.deepStrictEqual(only.overviewSources, []);
        assert.equal(R.slotOf({ accident: '경계', congestion: { level: '높음', index: 12 } }, s, e, ok).overviewRank, 3, '혼잡이 겹치면 총평 경계');
        assert.equal(R.slotOf({ accident: '경계', ws: 12 }, s, e, ok).overviewRank, 3, '해구 풍속이 겹치면 총평 경계');
        const wz = { zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: { start: at(0), end: at(0), range: false }, release: null };
        const withWarn = R.slotOf({ accident: '경계', warnings: [wz] }, s, e, ok);
        assert.equal(withWarn.overviewRank, 3, '특보가 겹치면 총평 경계'); assert.equal(withWarn.overviewSources[0].kind, 'accident');
        assert.equal(R.slotOf({ accident: '경계', congestion: { level: '높음', index: 12 } }, s, e, { ...ok, congestion: false }).overviewRank, 0, '낡은 혼잡은 겹침 근거가 아님');
        // 브리핑 전체: 09시 경계만(A:1) · 15시 경계+혼잡(A:2) · 거른 칸도 카드·시간 막대에는 경계
        const cg = { level: '높음', index: 12, at: at(15) };
        const x = R.buildBriefing(seaOnlyInput({ reviewedCells: 2, regions: [region(1, { [at(9)]: { accident: '경계' } }, { ref: { name: '모슬포', distNm: 3, bearingWord: '남' } }), region(2, { [at(15)]: { accident: '경계', congestion: cg } })] }), WIN, { generatedAt: R.isoKst(T0) });
        const c1 = x.sea.cards.find((c) => c.rid === 'A:1'), c2 = x.sea.cards.find((c) => c.rid === 'A:2');
        assert.equal(c1.rank, 3); assert.equal(c1.word, '경계'); assert.equal(c1.overviewRank, 0); assert.equal(c1.overview, null);
        assert.equal(c2.overviewRank, 3); assert.equal(x.sea.level.rank, 3); assert.equal(x.sea.overviewLevel.rank, 3);
        assert.deepStrictEqual(x.sea.overviewTop.map((c) => c.rid), ['A:2']);
        assert.equal(x.sea.timeBar.find((q) => q.at === at(9)).rank, 3, '거른 칸도 시간 막대에는 경계');
        assert.ok(!JSON.stringify(x.summary).includes(c1.name), '순위만 경계인 해역은 총평 근거에 없음');
        const lone = R.buildBriefing(seaOnlyInput({ reviewedCells: 1, regions: [region(1, { [at(9)]: { accident: '경계' } })] }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(lone.sea.level.word, '경계'); assert.equal(lone.sea.overviewLevel.rank, 0); assert.deepStrictEqual(lone.sea.overviewTop, []);
        const sl = AI.stationInput(lone);
        assert.ok(Object.values(sl.levels.sea).every((r) => r < 3), JSON.stringify(sl.levels.sea));
        assert.ok(lone.summary.sea.basis.includes("해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸"), lone.summary.sea.basis.join(' / '));
        // 2026-10-16: AI 입력 시간 흐름(timeline)도 총평용 단계 — 거른 「경계」가 AI 에 보이면 그대로 써서 틀로 떨어지므로
        assert.equal(lone.sea.timeBar.find((q) => q.at === at(9)).overviewRank, 0); assert.ok(!JSON.stringify(sl.sea.timeline || []).includes('경계'), JSON.stringify(sl.sea.timeline));
        assert.ok(!JSON.stringify(lone.summary).includes('순위만으로'), '총평은 「순위」로 단정하지 않음(순위식인지 미확인)');
        assert.deepStrictEqual(vo({ land: null, sea: '출항 전 기상 확인에 관심이 필요합니다.' }, sl).errors, []);
        const up = vo({ land: null, sea: '출항 전 기상 확인에 경계가 필요합니다.' }, sl);
        assert.ok(up.errors.some((er) => er.startsWith('level-para:경계')), 'AI 가 거른 「경계」를 총평에 쓰면 검증 실패(이름 없는 대목 — §11.10.5 부터 level-para) — ' + up.errors.join(','));
    });
    await check('[A8] 특보 변경 판이 내일 판을 고칠 때 21시 전이면 내일 0시부터(오늘 칸 섞지 않음) · 21시부터는 night 판과 같은 「오늘 밤~내일」', () => {
        const w = R.editionWindow('warning', Date.parse('2026-10-17T13:10:00+09:00'), '2026-10-18');
        assert.equal(w.from, '2026-10-18T00:00:00+09:00'); assert.equal(w.slots.length, 8); assert.ok(w.slots.every((s) => s.startsWith('2026-10-18')));
        assert.equal(R.editionWindow('warning', Date.parse('2026-10-17T23:10:00+09:00'), '2026-10-18').from, at(21));
        assert.equal(R.editionWindow('warning', Date.parse('2026-10-17T13:10:00+09:00'), '2026-10-17').from, at(12), '오늘 판은 그대로 지금 칸부터');
    });
    await check('[낮음] 조석 문구는 창 안의 고조·저조만 — 17:30 판은 15시 뒤, 23시 판은 전날 곡선의 오늘 밤(날짜 붙임)도', () => {
        const tide = { anchorId: 'A', distKm: 1, date: '2026-10-17', curve: [], peaks: [{ type: 'low', t: '06:12', cm: 0 }, { type: 'high', t: '12:30', cm: 600 }, { type: 'low', t: '18:40', cm: 0 }], rocks: null };
        assert.deepStrictEqual(R.tideSection(tide, R.editionWindow('evening', Date.parse('2026-10-17T17:30:00+09:00'))).text, ['18:40 저조 뒤부터 물이 차오릅니다.'], '06:12→12:30 밀물은 창(15시~) 앞에서 끝나 뺀다');
        const night = { ...tide, date: '2026-10-18', peaks: [{ type: 'high', t: '01:10', cm: 600 }, { type: 'low', t: '07:20', cm: 0 }], prevDayPeaks: [{ type: 'low', t: '18:40', cm: 0 }, { type: 'high', t: '22:50', cm: 610 }] };
        assert.equal(R.tideSection(night, R.editionWindow('night', Date.parse(at(23)))).text[0], '10월 17일 18:40 저조 뒤부터 물이 차오릅니다(10월 17일 22:50 고조) · 07:20 저조 뒤부터 물이 차오릅니다.', '창(21시~) 앞 저조라도 밀물이 창에 걸치면(22:50 고조) 넣는다');
        const files = { '20261018': { curve: [{ t: '00:00', h: 1 }], peaks: { lowTide1: { time: '07:20', height: 0 } } }, '20261017': { curve: [], peaks: { highTide2: { time: '22:50', height: 610 }, lowTide2: { time: '18:40', height: 0 } } } };
        const t = I.collectTide({ lat: 36.674, lon: 126.13 }, '2026-10-18', { type: 'Polygon', coordinates: [[[126, 36.6], [126, 36.7], [126.2, 36.7], [126.2, 36.6], [126, 36.6]]] }, { anchors: [{ id: 'A7', lat: 36.68, lon: 126.14 }], readCurve: (id, ymd) => files[ymd] || null, rocks: [], crossings: {} });
        assert.deepStrictEqual(t.prevDayPeaks.map((p) => p.t), ['18:40', '22:50']);
    });
    await check('[낮음] 육상 「관심」 근거 이름은 판정 이유와 맞게 — 평소 수준 지수 + 사람 + 예비특보면 근거는 예비특보', () => {
        const j = R.landSpot({ band: '평소 수준', people: { ratio: 1.2, score: 0.2 }, notices: { prelim: ['풍랑주의보'] } });
        assert.equal(j.rank, 1); assert.equal(j.sourceLabel, '풍랑주의보 예비특보');
        assert.equal(R.landSpot({ band: '다소 높음', index: 45, people: { ratio: 1.8, score: 0.8 }, notices: { prelim: ['풍랑주의보'] } }).sourceLabel, "연안 위험지수 45 '다소 높음'", '지수가 평소 위면 지수(결정 2 출처 꼬리표 — 종전 「첫 바뀐 요소」)');
    });
    await check('[낮음] 선박사고 「기록 없음」(0건)과 「이력 자료 없음」(집계 불가)을 가른다', () => {
        const mk = (history) => R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '경계' } }, { history })] }), WIN, { generatedAt: R.isoKst(T0) }).sea.cards[0].traits;
        const none = mk({ count: 0, available: false, from: '2021-01-01', to: '2025-12-31' }); assert.ok(none.text.startsWith('선박사고 이력 자료 없음(집계 불가)'), none.text); assert.deepStrictEqual(none.history, { count: 0, available: false });
        const zero = mk({ count: 0, available: true, from: '2021-01-01', to: '2025-12-31' }); assert.equal(zero.label + ' ' + zero.text, "사고현황('21~'25년) 선박사고 기록 없음"); assert.equal(zero.history.available, true);
        assert.ok(mk(null).text.startsWith('선박사고 이력 자료 없음'));
    });
    await check('[낮음] 해역 이름 거리 0 가드: 기준점과 거의 같은 자리면 방위·0.0해리 대신 「○○ 인근 해역」', () => {
        assert.equal(R.regionName({ lat: 33.4067, lon: 126.2275, ref: { name: '화순항', distNm: 13.3, bearingWord: '북' }, haegu: { label: '232-2' } }, [{ name: '비양도', lat: 33.4067, lon: 126.2275 }]).name, '비양도 인근 해역(232-2해구)');
        assert.equal(R.regionName({ lat: 33.4, lon: 126.2, ref: { name: '한림항', distNm: 0, bearingWord: '북' }, haegu: { label: '232-2' } }, []).name, '한림항 인근 해역(232-2해구)');
    });
    await check('[낮음] 공식 사고예보 프레임이 빠진 칸은 「사고예보 없음」이 아니라 확인 불가 — sea.frameGaps → missing·missingSlots, 그 칸 근거 안 씀', () => {
        const box = { type: 'Polygon', coordinates: [[[126.2, 33.4], [126.2, 33.45], [126.25, 33.45], [126.25, 33.4], [126.2, 33.4]]] };
        const A = { i: 0, id: '9001', lat: 33.425, lon: 126.225, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, warnZone: null, warnSubZone: null, geometry: box };
        const frames = Object.fromEntries(WIN.slots.filter((s) => s !== at(21)).map((s) => [I.forecastKey(s), [[0, 0.1, '보통']]]));
        const risk = { marineInputs: () => ({ accident: { cells: [A], frames }, cells: { cells: [] }, congestion: null, warnings: null, sources: { accident: { status: 'ok' }, congestion: { status: 'ok' }, zoneForecasts: { status: 'ok' }, warnings: { status: 'ok' } }, weather: () => ({}) }) };
        const s = I.collectSea([{ key: 'K', idx: '0' }], { risk, marine: { stationAt: () => ({ id: '0' }), cellHistory: () => ({ count: 0 }) }, win: WIN, now: T0 }).bySt.get('K');
        assert.deepStrictEqual(s.frameGaps, { accident: [at(21)] });
        const x = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(21)]: { accident: '경계' }, [at(9)]: { accident: '주의' } })], frameGaps: { accident: [at(21)] } }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.sea.level.rank, 2, '빠진 칸(21시)의 값은 쓰지 않음'); assert.deepStrictEqual(x.sea.missing, ['accident']); assert.deepStrictEqual(x.sea.missingSlots, { accident: [at(21)] });
    });
    await check('[낮음] 검토한 관광지 수는 상세를 받은 곳만(실패 detail 은 빼고 failedSpots 로)', () => {
        const x = R.buildBriefing({ ...hallim(), land: { spots: hallim().land.spots.concat([{ id: 'bad', name: '없는곳', missing: ['detail'] }]), hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.land.reviewedSpots, 4); assert.equal(x.land.failedSpots, 1); assert.ok(x.land.missing.includes('detail'));
        assert.ok(x.summary.land.basis[0].startsWith('관할 관광지 4곳 중') && x.summary.land.basis.includes('확인하지 못한 자료: 관광지 상세'), x.summary.land.basis.join(' / '));
    });
    // ── AI 검증(B) ──
    // 멈춘 약속을 시험이 영원히 기다리지 않게(고치기 전 코드는 시간 제한이 없어 여기서 멈췄다) — 실제 시계와 무관한 상한.
    const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what + ' — ' + ms + 'ms 안에 끝나지 않음')), ms); })]).finally(() => clearTimeout(t)); };
    const sea0 = (mid) => '비양도 해역에서 ' + mid + ' 15시부터 파고가 높아져 비양도 해역에 주의가 필요합니다.';   // 해설 2문장(§11.10)
    const vErr = (sea, land = good.land) => vo({ land, sea }, si).errors;
    await check('[B1] 숫자는 「숫자+단위」·범위째 대조 — 3m·7m/s·10m·24척·11건·15m·12~15m/s 는 막고, 서버 문장 꼴은 통과', () => {
        for (const [mid, code] of [['파고 3m 풍속 7m/s 가 예상됩니다.', 'number:3m'], ['파고 10m 가 예상됩니다.', 'number:10m'], ['선박 24척 입니다.', 'number:24척'], ['최근 사고 11건 입니다.', 'number:11건'], ['파고 15m 가 예상됩니다.', 'number:15m'], ['풍속 12~15m/s 가 예상됩니다.', 'number:12~15m/s'], ['가능성 70% 입니다.', 'number:70%']]) assert.ok(vErr(sea0(mid)).includes(code), mid + ' → ' + vErr(sea0(mid)).join(','));
        assert.deepStrictEqual(vErr(sea0('232해구 예보는 유의파고 2.4m·풍속 13m/s 입니다.')), [], '서버 문장에 있는 숫자+단위');
        assert.ok(si.allowed_numbers.includes('2.4m') && si.allowed_numbers.includes('15~24시'));
    });
    await check('[B2] NFKC(전각 숫자)·한글 수사 차단 — ９９m · 구 미터 · 서른 미터 · 오후 세 시 · 두 척', () => {
        assert.ok(vErr(sea0('파고 ９９m 가 예상됩니다.')).includes('number:99m'));
        const h = vErr(sea0('파고 구 미터, 풍속 서른 미터 가 예상되고 오후 세 시에 선박 두 척이 있습니다.'));
        for (const c of ['number:hangul:구 미터', 'number:hangul:서른 미터', 'number:hangul:세 시', 'number:hangul:두 척']) assert.ok(h.includes(c), c + ' / ' + h.join(','));
        assert.deepStrictEqual(vErr(sea0('바람이 이 시각부터 셉니다.')), [], '「이 시각」은 수사가 아님');
    });
    await check('[B3] 해상 문단은 「사고 N배」·「두 배」 금지(해제 칸 1.2·1.3 만) — 육상 사람 배수(1.8)는 육상 문단에서만', () => {
        assert.ok(vErr(sea0('해상 사고 1.8배 입니다.')).includes('multiplier:1.8배'));
        assert.ok(vErr(sea0('사고가 두 배 늘 수 있습니다.')).includes('multiplier:두 배'));
        assert.deepStrictEqual(vErr(sea0('해제 뒤 이틀 동안 사고가 약 1.2~1.3배 많았습니다.')), []);
        assert.ok(vErr(good.sea, good.land.replace('1.8배', '1.2배')).includes('multiplier:1.2배'), '해제 배수는 육상 문단에 못 씀');
    });
    await check('[B4] 단계 말은 모든 서술 꼴(경계가 요구·경계하십시오·주의 단계) · 대상 이름 없는 문장은 그 문단 결론 단계까지(§11.10.5 독립 검토 2 — 종전 최저)', () => {
        const base = '비양도 해역에서 15시부터 파고가 높아집니다. ';
        for (const t of ['따라서 비양도 해역에 경계가 요구됩니다.', '따라서 비양도 해역에서는 경계하십시오.', '비양도 해역은 경계 단계입니다.']) assert.ok(vErr(base + t).includes('level:경계>2'), t + ' / ' + vErr(base + t).join(','));
        // §11.10.5 독립 검토 2: 이름 없는 대목은 문단 결론 단계(관할 이름의 단계 = 2)까지 — 「경계」는 넘는다(오류 열쇠 level-para). 종전(최저 1)엔 level:경계>1.
        assert.ok(vErr(base + '따라서 이 해역에 경계가 요구됩니다.').includes('level-para:경계>2'), vErr(base + '따라서 이 해역에 경계가 요구됩니다.').join(','));
        // 문단 안 대상 단계가 2·1 로 갈려도 이름 없는 문장의 「주의」는 결론 단계(2)까지라 통과 — 종전엔 최저(1)로 막아 AI 에게 결론보다 낮춰 쓰라고 밀었다.
        const si1 = { ...si, levels: { ...si.levels, sea: { ...si.levels.sea, '한림항 북동방 5.2해리 해역(232-3해구)': 1, 한림항: 1 } } };
        const e1 = vo({ land: good.land, sea: base + '따라서 이 해역에 주의가 요구됩니다.' }, si1).errors;
        assert.deepStrictEqual(e1, [], '이름 없는 문장 — 문단 결론 단계(주의)까지');
        assert.deepStrictEqual(vErr(base + '따라서 비양도 해역에 주의가 요구됩니다.'), []);
        assert.deepStrictEqual(si.levels.sea['한림파출소'], 2); assert.equal(si.levels.land['한림파출소'], 2, '문단별 단계(육상 = 협재 지수 72 높음 → 주의, 결정 2)');
    });
    await check('[B5] 지명: 갯바위·섬·도·포 등 접미사·띄어쓰기도 대조, 부분 일치는 허용 이름이 글 쪽에 포함될 때만(「림항」 조각 금지)', () => {
        for (const [mid, code] of [['차귀도 앞 갯바위 주변이 위험합니다.', 'place:차귀도'], ['제주도 동쪽 앞바다 에 풍랑이 있습니다.', 'place:제주도동쪽앞바다'], ['림항 이 위험합니다.', 'place:림항'], ['한림해수욕장 이 위험합니다.', 'place:한림해수욕장'], ['가로림만에서 물결이 높습니다.', 'place:가로림만']]) assert.ok(vErr(sea0(mid)).includes(code), mid + ' → ' + vErr(sea0(mid)).join(','));
        assert.deepStrictEqual(vErr(sea0('제주도 서부 앞바다 와 한림 파출소 관할에서 바람도 셉니다.')), [], '띄어 쓴 허용 이름·조사 「도」');
        // 기상청 해역 이름(제주도동부앞바다)은 2026-10-17 부터 허용(§11.10) — 같은 날 독립 검토 8 로 그 관할에 관련된 이름(기상청 전망 발췌·(기상) 칸에 나온 것)만
        assert.deepStrictEqual(vo({ land: good.land, sea: sea0('제주도 동부 앞바다 에 풍랑이 있습니다.') }, AI.stationInput(b, { excerpt: { 해상: '제주도동부앞바다에 물결이 높게 일겠습니다.' } })).errors, [], '전망 발췌에 있는 기상청 해역 이름');
        assert.ok(vErr(sea0('제주도 동부 앞바다 에 풍랑이 있습니다.')).includes('place:제주도동부앞바다'), '관련 글에 없는 기상청 해역 이름은 실패');
        assert.deepStrictEqual(vErr(sea0('정도의 차이는 있으나 운항 중 바람이 셉니다.')), []);
    });
    await check('[B6] 금지어는 공백·제로폭을 지우고 대조 · 「경비정 투입」 같은 직무 지시 · 안전 단정(안전한 상태·위험 요소가 없·이상 없·문제없)', () => {
        assert.ok(vErr(sea0('해경이 순 찰 해야 합니다.')).includes('forbidden:순찰'));
        assert.ok(vErr(sea0('해경이 순​찰 해야 합니다.')).includes('forbidden:순찰'));
        assert.ok(vErr(sea0('경비정 투입이 필요합니다.')).includes('forbidden:경비정'));
        for (const t of ['비양도 상태는 안전한 상태입니다.', '위험 요소가 전혀 없습니다.', '이상 없습니다.', '문제없습니다.']) assert.ok(vErr(sea0(t)).includes('forbidden:안전 단정'), t);
        assert.deepStrictEqual(vErr(sea0('특별한 위험 요소는 확인되지 않았습니다.')), [], '§10.3 허용 문구');
    });
    await check('[B13] AI 글에 HTML·URL 금지', () => {
        assert.ok(vErr(sea0('<script>alert(1)</script> 입니다.')).includes('markup'));
        assert.ok(vErr(sea0('자세한 내용은 http://evil.example/x 입니다.')).includes('markup'));
    });
    await check('[B7] 호출 시간 제한(멈춘 VM → 시간초과 → Gemini) · 실행 데드라인(남은 관할 틀) · VM 연속 실패 차단기(3회 뒤 건너뜀)', async () => {
        let aborted = false;
        const hang = { available: () => true, call: ({ signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); }) };
        const gem = { available: () => true, call: async ({ prompt }) => respond(idsIn(prompt)) };
        const r = await within(AI.generate({ briefings: stationsFor(1), config: cfg, adapters: { vm: hang, gemini: gem }, now: T0, timeouts: { vm: 30, gemini: 1000 } }), 3000, '멈춘 VM');
        assert.equal(Object.values(r.overviews)[0].source, 'gemini'); assert.ok(aborted, 'signal 로 끊기 요청'); assert.ok(r.errors.some((e) => e.provider === 'vm' && /시간초과/.test(e.reason)));
        let fake = 0; const slowGem = { available: () => true, call: async ({ prompt }) => { fake += 60000; return respond(idsIn(prompt)); } };
        const r2 = await AI.generate({ briefings: stationsFor(3), config: { ...cfg, method: 'gemini', batchUnit: 'station' }, adapters: { gemini: slowGem }, now: T0, timer: () => fake, deadline: 60000 });
        assert.equal(r2.stats.ai, 1); assert.equal(r2.stats.deadline, 2); assert.ok(r2.errors.some((e) => e.stage === 'deadline'));
        let vmN = 0; const boom = { available: () => true, call: async () => { vmN++; throw new Error('codex 시간초과'); } };
        const r3 = await AI.generate({ briefings: stationsFor(4), config: { ...cfg, batchUnit: 'station' }, adapters: { vm: boom, gemini: gem }, now: T0 });
        assert.equal(vmN, 3, '연속 3번 실패 뒤 VM 을 부르지 않음'); assert.ok(r3.errors.some((e) => /VM 연속 실패 3회/.test(e.reason))); assert.ok(Object.values(r3.overviews).every((o) => o.source === 'gemini'));
    });
    await check('[B7] 실제 Gemini 어댑터: config.abortSignal 을 넘기고, signal 이 끊기면 응답 없이도 곧 실패(gemini_client 는 그대로)', async () => {
        const G = require('../services/gemini_client'), orig = G.callGeminiRaw; let seen = null;
        G.callGeminiRaw = (o) => { seen = o.config; return new Promise(() => {}); };
        try {
            const ac = new AbortController(), p = SB.realAdapters().gemini.call({ prompt: 'x', model: 'gemini-2.5-flash', signal: ac.signal });
            ac.abort(); await assert.rejects(within(p, 3000, 'Gemini 어댑터'), /Gemini 시간초과/); assert.equal(seen.abortSignal, ac.signal); assert.equal(seen.responseMimeType, 'application/json');
        } finally { G.callGeminiRaw = orig; }
        assert.equal(SB.GEMINI_CALL_MS, 90000);
    });
    await check('[B10] 재사용 해시에 검증·지시문 판·Gemini 모델 포함 · 지난 글이 Gemini 산인데 VM 이 살아 있으면 다시 만든다(VM 꺼져 있으면 재사용)', async () => {
        const gemOnly = { vm: { available: () => false }, gemini: { available: () => true, call: async ({ prompt }) => respond(idsIn(prompt)) } };
        const first = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: gemOnly, now: T0 });
        const prev = Object.fromEntries(Object.entries(first.overviews).map(([k, o]) => [k, { overview: o }])); assert.equal(Object.values(prev)[0].overview.source, 'gemini');
        let n = 0; const vmUp = { vm: { available: () => true, call: async ({ prompt }) => { n++; return respond(idsIn(prompt)); } }, gemini: gemOnly.gemini };
        const back = await AI.generate({ briefings: stationsFor(1), config: cfg, previous: prev, adapters: vmUp, now: T0 });
        assert.equal(n, 1); assert.equal(back.stats.reused, 0); assert.equal(Object.values(back.overviews)[0].source, 'chatgpt');
        const still = await AI.generate({ briefings: stationsFor(1), config: cfg, previous: prev, adapters: gemOnly, now: T0 }); assert.equal(still.stats.reused, 1, 'VM 이 여전히 꺼져 있으면 재사용');
        const lite = await AI.generate({ briefings: stationsFor(1), config: { ...cfg, geminiModel: 'gemini-2.5-flash-lite' }, previous: prev, adapters: gemOnly, now: T0 }); assert.equal(lite.stats.reused, 0, 'Gemini 모델이 바뀌면 다시');
        assert.ok(AI.VALIDATOR_VERSION && AI.PROMPT_VERSION);
    });
    await check('[B11·B12] 관리자 실행 중이면 POST /run 409(실제 상태) · 설정 PUT 의 __proto__·constructor·모르는 칸은 400', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing');
        let running = true, ran = 0;
        const fake = { readConfig: () => ({ exposure: 'admin' }), stations: () => fakeStations, status: () => ({ running, lastRun: { at: 'x' }, config: {}, choices: SB.CHOICES }), run: async () => { ran++; return { ok: true }; }, writeConfig: (b) => svc.writeConfig(b) };
        const app = express(); app.use(createRouter({ service: fake, isAdminDevice: () => false, verifyToken: () => false, authorize: (q, s, n) => n() }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port;
        try {
            let r = await fetch(base + '/api/admin/station-briefing/run', { method: 'POST' }); assert.equal(r.status, 409); const j = await r.json(); assert.equal(j.running, true); assert.equal(ran, 0);
            running = false; r = await fetch(base + '/api/admin/station-briefing/run', { method: 'POST' }); assert.equal(r.status, 202); assert.equal(ran, 1);
            for (const body of ['{"__proto__":{"exposure":"user"}}', '{"constructor":"x"}', '{"nope":1}']) { r = await fetch(base + '/api/admin/station-briefing/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }); assert.equal(r.status, 400, body); }
            assert.equal(svc.readConfig().exposure, 'admin');
        } finally { server.close(); }
    });
    // ── 운영(C)·실행(B9) ──
    await check('[B9·ops1] 실행이 던지면 실패 시각·횟수를 남기고 10분 백오프, 같은 판은 3번까지 — 매분 다시 모으고 AI 를 부르지 않는다', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'fail-')); let clock = Date.parse(at(8)), gathers = 0, ai = 0;
        const s2 = SB.createService({ dir: d, clock: () => clock, risk: { spots: () => { gathers++; throw new Error('ENOSPC'); }, marineInputs: () => ({}) }, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, adapters: { vm: { available: () => true, call: async () => { ai++; return '{}'; } } } });
        fs.writeFileSync(path.join(d, 'state.json'), JSON.stringify({ done: ['2026-10-16|night'] }));
        assert.deepStrictEqual(await s2.tick(), { failed: '2026-10-17|morning' });
        for (let m = 1; m < 10; m++) { clock = Date.parse(at(8)) + m * 60000; assert.deepStrictEqual(await s2.tick(), { backoff: '2026-10-17|morning' }); }
        assert.equal(gathers, 1);
        clock = Date.parse(at(8)) + 10 * 60000; await s2.tick(); clock += 10 * 60000; await s2.tick(); assert.equal(gathers, 3);
        clock += 60 * 60000; assert.deepStrictEqual(await s2.tick(), { backoff: '2026-10-17|morning' }, '3번 실패 뒤엔 멈춤'); assert.equal(gathers, 3); assert.equal(ai, 0);
        const st = s2.status(); assert.equal(st.failures['2026-10-17|morning'].count, 3); assert.ok(st.errors.some((e) => e.stage === 'run' && /ENOSPC/.test(e.reason)));
    });
    await check('[C2] 위치 찾기가 오래 걸려도 연안 하루 값 시각은 모으기 직전 시각(6분 늦어져도 risk_store 400 없음) · 위치 찾기 전체 상한·한 건 시간초과', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'late-')); let clock = Date.parse(at(8)); const asked = [];
        const spot = { id: 'sp1', name: '협재해수욕장', lat: 33.39, lon: 126.24, police: { name: '한림파출소' } };
        const risk = { ...fakeRisk, spots: () => ({ spots: [spot] }), coastDayDetail: (id, t) => { asked.push(t); if (Date.parse(t) < clock - 5 * 60000) throw Object.assign(new Error('잘못된 예보 시각'), { status: 400 }); return { t, index: 10, band: '평소 수준', rows: [], notices: [], daily: { peakAt: t, notices: [] }, history: { available: false }, missing: [] }; } };
        const s2 = SB.createService({ dir: d, clock: () => clock, risk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } },
            geocoder: async () => { clock += 6 * 60000; throw new Error('HTTP 500'); } });
        await s2.run({ kind: 'morning' });
        assert.equal(asked.length, 1); assert.equal(asked[0], R.isoKst(clock), '모으기 직전 시각');
        const day = I.readJson(path.join(d, 'briefings_2026-10-17.json')); assert.equal(day.stations['제주해양경찰서|한림파출소'].land.reviewedSpots, 1);
        let t = 0; const n = []; const L = await I.ensureLocations({ stations: fakeStations.concat([{ ...fakeStations[0], key: 'X|셋째' }]), file: path.join(d, 'loc2.json'), geocoder: async (a) => { n.push(a); t += 40000; return { lat: 1, lon: 2 }; }, now: T0, timer: () => t, budgetMs: 60000 });
        assert.equal(n.length, 2, '전체 60초 상한 — 셋째는 이번엔 묻지 않음'); assert.equal(L['X|셋째'].geocode, 'not_tried');
        const L2 = await I.ensureLocations({ stations: [fakeStations[0]], file: path.join(d, 'loc3.json'), geocoder: () => new Promise(() => {}), now: T0, callMs: 20 });
        assert.equal(L2[fakeStations[0].key].estimated, true); assert.equal(I.readJson(path.join(d, 'loc3.json')).stations[fakeStations[0].key].reason, 'timeout');
    });
    await check('[C4] 주소 정리: 깨진 6곳·성산(서귀포시)·울릉(경상북도)을 고치고 원문은 address_raw — 97곳 모두 카카오 대조 키가 만들어진다', () => {
        const st = I.loadStations(), byName = (n, o) => st.find((s) => s.name === n && (!o || s.office === o));
        const want = { 구룡포파출소: '호미로 210', 대산파출소: '삼길포1로 84', 고창파출소: '구시포해변길 51-129', 광양파출소: '항만9로 89', 통영파출소: '통영해안로 200', 성산파출소: '서귀포시 성산읍', 울릉파출소: '경상북도 울릉군' };
        for (const [n, frag] of Object.entries(want)) assert.ok(byName(n).address.includes(frag), n + ' ' + byName(n).address);
        assert.ok(byName('남항파출소', '부산해양경찰서').address.includes('해안새벽시장길 91')); // 2026-10-16 웹 확인으로 도로명 「해양→해안」 정정(station_addresses.md)
        const g = JSON.parse(fs.readFileSync(path.join(I.CONFIG, 'coastguard_stations.geojson'), 'utf8')), fixed = g.features.filter((f) => f.properties.address_raw);
        assert.equal(fixed.length, 26); // 1차 8곳 + 웹 확인 표기 정정 10곳 + 사용자 직접 확인 8곳(2026-10-16, 당진은 별표와 같아 원문 없음) assert.ok(fixed.every((f) => f.properties.address_fix && f.properties.address_raw !== f.properties.address));
        assert.equal(fixed.find((f) => f.properties.name === '울릉파출소').properties.address_raw, '강 원 특 별 자 치 도 울릉군 울릉읍 울릉순환 로 179');
        const { addressKey } = require('../services/coastal_events_collector');
        assert.equal(st.filter((s) => addressKey(I.normalizeAddress(s.address))).length, 97);
        assert.equal(addressKey(I.normalizeAddress(byName('구룡포파출소').address)), '경북|포항시/남구|road|구룡포읍/호미로|210', '카카오 도로명(「호미로」)과 같은 키');
    });
    await check('[C4] 「일치 없음」 캐시는 주소나 정리된 질의가 바뀌면 다시 묻는다 · 카카오 영구 오류(키 없음)는 그 자리에서 멈추고 6시간 묻지 않으며 로그는 한 줄', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'geo-')), f = path.join(d, 'loc.json');
        I.writeJson(f, { v: 1, stations: { [fakeStations[0].key]: { status: 'unmatched', address: fakeStations[0].address, query: '옛 정리 꼴', reason: 'unmatched event' } } });
        let asked = []; await I.ensureLocations({ stations: [fakeStations[0]], file: f, geocoder: async (a) => { asked.push(a); throw new Error('unmatched event'); }, now: T0 });
        assert.equal(asked.length, 1, '질의가 바뀌어 다시 물음');
        asked = []; await I.ensureLocations({ stations: [fakeStations[0]], file: f, geocoder: async (a) => { asked.push(a); throw new Error('unmatched event'); }, now: T0 }); assert.equal(asked.length, 0, '같은 질의면 다시 안 물음');
        const warns = [], ow = console.warn; console.warn = (m) => warns.push(String(m));
        try {
            const many = Array.from({ length: 5 }, (_, i) => ({ ...fakeStations[1], key: 'K|' + i, name: '파출소' + i, address: '제주특별자치도 제주시 어딘가로 ' + i }));
            const g2 = path.join(d, 'g2.json'); let n = 0; const keyless = async () => { n++; throw new Error('missing key'); };
            await I.ensureLocations({ stations: many, file: g2, geocoder: keyless, now: T0 }); assert.equal(n, 1, '키 없음이면 첫 곳에서 멈춤'); assert.equal(warns.length, 1, '로그 한 줄');
            assert.equal(I.readJson(g2).backoff.reason, 'missing key');
            await I.ensureLocations({ stations: many, file: g2, geocoder: keyless, now: T0 + 3600000 }); assert.equal(n, 1, '6시간 안에는 묻지 않음');
            await I.ensureLocations({ stations: many, file: g2, geocoder: keyless, now: T0 + 7 * 3600000 }); assert.equal(n, 2, '6시간 뒤 다시');
        } finally { console.warn = ow; }
    });
    await check('[C5] 브리핑용 과거 사고 집계(cellHistory)는 사고 목록을 만들지 않고 시트용 큰 캐시(historyCache)를 채우지 않는다', () => {
        const M = require('../services/marine_fusion'), geom = { type: 'Polygon', coordinates: [[[126.5, 33.5], [126.6, 33.5], [126.6, 33.6], [126.5, 33.6], [126.5, 33.5]]] };
        const rowA = (type, ymd) => [33.5625, 126.5375, ymd, '1300', '해역', type, null, null, null, 0, 0, 0, [], null, null, null];
        const m = M.createStore({ risk: { marineInputs: () => ({}), sources: () => ({}) }, dir: fs.mkdtempSync(path.join(tmp, 'mf-')), clock: () => T0, stations: [{ properties: { name: '제주파출소' }, geometry: geom }], accidents: [rowA('ATY027', '20250101'), rowA('ATY028', '20240101')], describe: (r) => ({ id: String(r.gridId) }) });
        const h = m.cellHistory(geom, 'grid:1');
        assert.equal(h.count, 2); assert.equal(h.accidents, undefined); assert.deepStrictEqual(m.cacheSizes(), { history: 0, cellSummary: 1 });
        m.cellHistory(geom, 'grid:1'); assert.deepStrictEqual(m.cacheSizes(), { history: 0, cellSummary: 1 }, '같은 칸은 작은 캐시에서');
    });
    await check('[C6] 날짜 파일 캐시는 오늘·내일만(최대 2) — 다른 날짜는 읽기만', () => {
        const d = fs.mkdtempSync(path.join(tmp, 'day-')); const s2 = SB.createService({ dir: d, clock: () => T0, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations });
        for (const dt of ['2026-10-16', '2026-10-17', '2026-10-18']) I.writeJson(path.join(d, 'briefings_' + dt + '.json'), { date: dt, stations: {} });
        assert.equal(s2._readDay('2026-10-16').date, '2026-10-16'); assert.equal(s2._fileCacheSize(), 0);
        s2._readDay('2026-10-17'); s2._readDay('2026-10-18'); s2._readDay('2026-10-16'); assert.equal(s2._fileCacheSize(), 2);
    });
    await check('[C9] 쓰기 실패 때 .tmp 잔재 없음 · 1시간 지난 .tmp 는 정리 · 개발 환경에서는 실제 AI 어댑터를 부르지 않고 틀(STATION_BRIEFING_DEV_AI=1 일 때만)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'tmp-')), f = path.join(d, 'a.json'), orig = fs.renameSync;
        fs.renameSync = () => { throw new Error('ENOSPC'); };
        try { assert.throws(() => I.writeJson(f, { a: 1 }), /ENOSPC/); } finally { fs.renameSync = orig; }
        assert.deepStrictEqual(fs.readdirSync(d), []);
        const old = path.join(d, 'briefings_2026-10-17.json.99999.tmp'); fs.writeFileSync(old, 'x'); fs.utimesSync(old, new Date(Date.now() - 2 * 3600000), new Date(Date.now() - 2 * 3600000));
        const hadFly = process.env.FLY_ALLOC_ID, hadDev = process.env.STATION_BRIEFING_DEV_AI; delete process.env.FLY_ALLOC_ID; delete process.env.STATION_BRIEFING_DEV_AI;
        try {
            const s2 = SB.createService({ dir: d, clock: () => T0, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] } });
            const r = await s2.run({ kind: 'manual' }); assert.equal(r.ok, true);
            assert.ok(!fs.existsSync(old), '오래된 임시 파일 정리');
            const day = I.readJson(path.join(d, 'briefings_2026-10-17.json')); assert.equal(day.stations['제주해양경찰서|한림파출소'].overview.source, 'template');
            assert.ok(/개발 환경/.test(s2.status().lastRun.aiDisabled));
        } finally { if (hadFly) process.env.FLY_ALLOC_ID = hadFly; if (hadDev) process.env.STATION_BRIEFING_DEV_AI = hadDev; }
    });
    await check('[C9] 특보 변경 디바운스: 같은 내용을 다시 써서 파일 시각만 바뀌면 대기를 늘리지 않고, 계속 바뀌어도 첫 변경 뒤 15분이면 만든다', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'deb-')), af = path.join(d, 'alerts.json'); let clock = Date.parse(at(10)), stamp = Date.now();
        const put = (lvl) => { fs.writeFileSync(af, JSON.stringify({ current: tree(lvl) })); stamp += 1000; fs.utimesSync(af, new Date(stamp), new Date(stamp)); };
        fs.mkdirSync(d, { recursive: true }); I.writeJson(path.join(d, 'briefings_2026-10-17.json'), { date: '2026-10-17', stations: {} });
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-17|morning'], warnSig: SB.warnSignatures(tree(null)), stationZones: { '제주해양경찰서|한림파출소': ['제주도서부앞바다'] } });
        const s2 = SB.createService({ dir: d, clock: () => clock, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: af, hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } } });
        put('주의보'); assert.deepStrictEqual(await s2.tick(), { pending: ['제주도서부앞바다'] });
        clock += 2 * 60000; put('주의보'); assert.deepStrictEqual(await s2.tick(), { pending: ['제주도서부앞바다'] }, '같은 내용 다시 쓰기');
        clock += 60000; const r = await s2.tick(); assert.deepStrictEqual(r.warning, ['제주해양경찰서|한림파출소'], '첫 변경 뒤 3분(다시 쓰기로 늘지 않음)');
        let fired = null; const t0 = clock;
        // 마지막으로 만든 상태(주의보)와 다른 두 상태(경보 ↔ 해제)를 2분마다 오간다 — 대기는 계속 늘지만 첫 변경(1분째) 뒤 15분인 16분째에 만든다.
        for (let m = 1; m <= 20 && !fired; m++) { clock = t0 + m * 60000; if (m % 2) put(m % 4 === 1 ? '경보' : null); const x = await s2.tick(); if (x.warning) fired = m; }
        assert.equal(fired, 16, '첫 변경 1분째 + 15분 → ' + fired);
    });
    await check('[B9] 특보 변경 판도 같게: 실행이 던지면 10분 백오프, 3번 실패하면 그 서명을 받아들이고 멈춘다(매분 재실행 없음)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'wfail-')), af = path.join(d, 'alerts.json'); let clock = Date.parse(at(10)), gathers = 0;
        fs.writeFileSync(af, JSON.stringify({ current: tree('경보') }));
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-17|morning'], warnSig: SB.warnSignatures(tree(null)), stationZones: { '제주해양경찰서|한림파출소': ['제주도서부앞바다'] } });
        const s2 = SB.createService({ dir: d, clock: () => clock, risk: { spots: () => { gathers++; throw new Error('ENOSPC'); } }, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: af, hazardFeatures: () => [], kma: () => null });
        assert.deepStrictEqual(await s2.tick(), { pending: ['제주도서부앞바다'] });
        clock += 3 * 60000; assert.deepStrictEqual(await s2.tick(), { failed: 'warning' });
        clock += 60000; assert.deepStrictEqual(await s2.tick(), { backoff: 'warning' }); assert.equal(gathers, 1);
        clock += 10 * 60000; await s2.tick(); clock += 10 * 60000; await s2.tick(); assert.equal(gathers, 3);
        clock += 10 * 60000; assert.deepStrictEqual(await s2.tick(), { warningGaveUp: ['제주도서부앞바다'] }); assert.equal(gathers, 3);
        clock += 60000; assert.deepStrictEqual(await s2.tick(), {}, '받아들인 서명 — 다시 만들지 않음'); assert.equal(s2.status().pendingWarn, null);
    });
    // ── 사용자 결정(2026-10-16) 1·2·4·5·6 — 결정마다 1:1 ──
    await check('[결정1] 브리핑 특보 칸은 기상청 시각 그대로: 해제 예고·예비 발효 예정에 발표 시각을 함께, 「더 일찍 풀릴 수 있음」 없음', () => {
        const iss = { start: '2026-10-16T14:00:00+09:00', end: '2026-10-16T14:00:00+09:00', range: false };
        const r = R.warningEvents([{ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', issued: iss, effective: null, release: { start: at(6), end: at(9), range: true } },
            { zone: 'Y', type: '태풍', level: '경보', state: '예비', issued: { start: at(5), end: at(5), range: false }, effective: { start: at(21), end: at(21), range: false }, release: null }], WIN);
        assert.deepStrictEqual(r.special.map((x) => x.title), ['Z 풍랑주의보 — 06~09시 해제 예고(10월 16일 14:00 발표)', 'Y 태풍경보 예비특보 — 21:00 발효 예정(05:00 발표)']);
        assert.ok(!/더 일찍/.test(JSON.stringify(r)));
        const si = AI.stationInput(R.buildBriefing({ ...hallim(), sea: { ...hallim().sea, warnings: [{ zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', state: '발효', issued: iss, effective: null, release: { start: at(6), end: at(9), range: true } }] } }, WIN, { generatedAt: R.isoKst(T0) }));
        assert.ok(si.allowed_number_keys.includes('14:00|:') && si.allowed_number_keys.includes('16|일'), 'AI 가 발표 시각을 옮겨도 숫자 검사 통과');
    });
    await check('[결정4] 해상 해제 뒤 관심 1시간: 해제 예고 끝 뒤 1시간이 걸친 칸만 · 이미 해제된 특보(구간 기록)도 — 「HH:MM 해제」 칸 + 해제 안내 두 줄', () => {
        const ok = { accident: true, congestion: true, zoneForecasts: true, warnings: true }, slot = (h) => [Date.parse(at(h)), Date.parse(at(h)) + 3 * 3600000];
        const rel = (start, end, range) => ({ zone: 'Z', type: '풍랑', level: '주의보', state: '발효', effective: null, release: { start, end, range } });
        const af = (w, h) => R.warnAtSlot(w, ...slot(h)).after;
        assert.deepStrictEqual([6, 9, 12].map((h) => af(rel(at(6), at(9), true), h)), [false, true, false], '범위 06~09시 → 09시 칸만(09~10시)');
        assert.deepStrictEqual([9, 12].map((h) => af(rel('2026-10-17T11:30:00+09:00', '2026-10-17T11:30:00+09:00', false), h)), [false, true], '11:30 해제 → 11:30~12:30 이 걸친 12시 칸');
        assert.equal(R.warnAtSlot(rel('2026-10-17T11:30:00+09:00', '2026-10-17T11:30:00+09:00', false), ...slot(9)).active, true, '해제 전 칸은 발효 그대로');
        const gone = { zone: 'Z', type: '풍랑', level: '주의보', state: '해제', issued: null, effective: null, release: { start: '2026-10-17T07:30:00+09:00', end: '2026-10-17T07:30:00+09:00', range: false } };
        assert.deepStrictEqual([6, 9].map((h) => R.slotOf({ warnings: [gone] }, ...slot(h), ok).rank), [1, 0], '07:30 해제 → 06시 칸만 관심');
        assert.equal(R.slotOf({ warnings: [gone] }, ...slot(6), ok).sources[0].label, 'Z 풍랑주의보 해제 뒤(07:30 해제)');
        const ev = R.warningEvents([gone], WIN);
        assert.deepStrictEqual(ev.special.map((x) => [x.kind, x.title, x.lines.length]), [['released', 'Z 풍랑주의보 — 07:30 해제', 2]]); assert.equal(ev.events[0].at, at(7) .replace('07:00', '07:30'));
        // 구간 기록 읽기: 등급 변경으로 닫힌 것·열린 것·범위 밖은 뺀다.
        const rec = { list: ({ zones, from, to }) => { assert.deepStrictEqual(zones, ['제주도북부앞바다']); return { intervals: [
            { zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '경보', end: '2026-10-17T05:30:00+09:00', endBy: 'levelChange' },
            { zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', end: '2026-10-17T07:30:00+09:00', endBy: 'clrNtcTm' },
            { zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', end: null, endBy: null },
            { zone: '제주도북부앞바다', kind: '앞바다', type: '태풍', level: '주의보', end: '2026-10-17T01:00:00+09:00', endBy: 'observed' }] }; } };
        const rf = I.releasedFrom(rec, ['제주도북부앞바다'], Date.parse(at(3)), T0);
        assert.deepStrictEqual(rf.map((w) => [w.type + w.level, w.state, w.release.start]), [['풍랑주의보', '해제', '2026-10-17T07:30:00+09:00']]);
        assert.deepStrictEqual(I.releasedFrom(null, ['x'], 0, 1), [], '기록기가 없으면 보지 않음');
    });
    await check('[결정4] 해상 수집: 구간 기록의 해제는 창 시작 3시간 전부터 · 같은 구역·종류가 지금 발효 중이면(다시 발효) 뺀다 · 특보 원천이 낡으면 안 씀', () => {
        const A = { i: 0, id: '9001', lat: 33.425, lon: 126.225, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, warnZone: '제주도서부앞바다', warnSubZone: null, geometry: { type: 'Polygon', coordinates: [[[126.2, 33.4], [126.2, 33.45], [126.25, 33.45], [126.25, 33.4], [126.2, 33.4]]] } };
        const B = { ...A, i: 1, id: '9002', lat: 33.5, warnZone: '제주도북부앞바다' };
        const tree = { 남해: { x: { 제주도서부앞바다: { current: { wrnTp: 'V', wrnLvl: '주의보', tmFc: '2026년 10월 17일 05시 00분', tmEf: '2026년 10월 17일 06시 00분' }, upcoming: null, children: {} } } } };
        const mk = (wstatus) => ({ marineInputs: () => ({ accident: { cells: [A, B], frames: {} }, cells: { cells: [] }, congestion: null, warnings: { current: tree }, sources: { accident: { status: 'ok' }, congestion: { status: 'ok' }, zoneForecasts: { status: 'ok' }, warnings: { status: wstatus } }, weather: () => ({ wh: 1, ws: 5 }) }) });
        let asked = null;
        const rec = { list: (q) => { asked = q; return { intervals: [{ zone: '제주도서부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', end: '2026-10-17T07:00:00+09:00', endBy: 'clrNtcTm' }, { zone: '제주도북부앞바다', kind: '앞바다', type: '풍랑', level: '경보', end: '2026-10-17T07:40:00+09:00', endBy: 'observed' }] }; } };
        const marine = { stationAt: () => ({ id: '0' }), cellHistory: () => ({ count: 0 }) };
        const s = I.collectSea([{ key: 'K', idx: '0' }], { risk: mk('ok'), marine, win: WIN, now: T0, warnHistory: rec }).bySt.get('K');
        assert.equal(asked.from, Date.parse(at(3)), '창 시작(06시) 3시간 전부터'); assert.equal(asked.to, T0);
        assert.deepStrictEqual(s.warnings.map((w) => w.zone + ' ' + w.type + w.level + ' ' + w.state), ['제주도서부앞바다 풍랑주의보 발효', '제주도북부앞바다 풍랑경보 해제'], '서부는 지금 발효 중이라 기록의 해제를 뺀다');
        assert.equal(I.collectSea([{ key: 'K', idx: '0' }], { risk: mk('stale'), marine, win: WIN, now: T0, warnHistory: rec }).bySt.get('K').warnings.filter((w) => w.state === '해제').length, 0, '특보 원천이 낡으면 해제 기록도 안 씀');
    });
    await check('[결정4] 육상 해제 뒤 관심 3시간: 오늘 밤 22시 해제 예고 → 내일 판 「해제 뒤」 · 구간 기록 해제 + 3시간 · 그날 발효로 남은 특보는 뺀다', () => {
        const day = (notices) => ({ t: at(0, '2026-10-18'), index: 15, band: '평소 수준', rows: [], notices: [], daily: { peakAt: at(0, '2026-10-18'), notices }, history: { available: false }, missing: [] });
        const cw = (warnings) => ({ zones: { warn: '제주도북부앞바다', gale: '제주시' }, warnings });
        const tonight = { name: '풍랑주의보', type: '풍랑', level: '주의보', state: '발효', source: 'mmis', issued: null, effective: null, release: { start: at(21), end: at(22), range: true } };
        const early = { ...tonight, name: '강풍주의보', source: 'gale', release: { start: at(18), end: at(18), range: false } };
        const risk = { coastDayDetail: () => day([]), coastWarnings: () => cw([tonight, early]) };
        const L = I.collectLand([{ id: 's', name: '가나해수욕장', lat: 1, lon: 1 }], [], { risk, t: at(0, '2026-10-18'), now: Date.parse(at(23)) });
        assert.deepStrictEqual(L.spots[0].released, [{ name: '풍랑주의보', at: at(22), source: 'mmis' }], '22시 해제 + 3시간이 내일 00시에 걸침 · 18시 해제(강풍)는 이미 지남');
        const j = R.landSpot(L.spots[0], '2026-10-18'); assert.deepStrictEqual([j.rank, j.sourceLabel], [1, '풍랑주의보 해제 뒤(10월 17일 22:00 해제)']);
        let q = null; const rec = { list: (x) => { q = x; return { intervals: [{ zone: '제주도북부앞바다', type: '태풍', level: '주의보', end: '2026-10-17T07:10:00+09:00', endBy: 'clrNtcTm' }] }; } };
        const L2 = I.collectLand([{ id: 's', name: '가나', lat: 1, lon: 1 }], [], { risk: { coastDayDetail: () => day([]), coastWarnings: () => cw([]) }, t: at(8), now: T0, warnHistory: rec });
        assert.deepStrictEqual(q.zones, ['제주도북부앞바다']); assert.equal(q.from, Date.parse(at(5)), '이 날 칸 시작(08시) 3시간 전부터');
        assert.deepStrictEqual(L2.spots[0].released, [{ name: '태풍주의보', at: '2026-10-17T07:10:00+09:00', source: 'history' }]);
        const L3 = I.collectLand([{ id: 's', name: '가나', lat: 1, lon: 1 }], [], { risk: { coastDayDetail: () => day([{ key: 'warning', name: '태풍주의보', state: '발효', from: at(9), to: at(12) }]), coastWarnings: () => cw([]) }, t: at(8), now: T0, warnHistory: rec });
        assert.deepStrictEqual(L3.spots[0].released, [], '그날 칸에 발효로 남아 있으면(다시 발효) 해제 뒤로 세지 않음');
    });
    await check('[결정2] AI 검증 단계 상한도 새 육상 규칙: 협재(지수 72 높음 + 바뀐 요소) = 주의까지 — 경계는 실패, 출처 꼬리표 인용은 통과', () => {
        const si2 = AI.stationInput(b), good2 = good;
        assert.equal(si2.levels.land['협재해수욕장'], 2); assert.equal(si2.levels.land['금능해수욕장'], 1); assert.equal(si2.land.top[0].source, "연안 위험지수 '높음'", '§11.10.54 — 숫자는 떼고 등급만');
        const land = (t) => vo({ ...good2, land: t }, si2).errors;
        const base = "협재해수욕장의 연안 위험지수가 '높음'이고 사람 평소의 1.8배입니다. ";
        assert.ok(land("협재해수욕장의 연안 위험지수가 72 '높음'이고 사람 평소의 1.8배입니다. 따라서 협재해수욕장 주변 물가 접근에 주의가 요구됩니다.").includes('word:riskindex-number'), '§11.10.54 — 위험지수 숫자는 실패');
        assert.deepStrictEqual(land(base + '따라서 협재해수욕장 주변 물가 접근에 주의가 요구됩니다.'), [], '주의 = 상한 안');
        assert.ok(land(base + '따라서 협재해수욕장 주변 물가 접근에 경계가 요구됩니다.').includes('level:경계>2'), '경계 = 상한 넘음');
        assert.ok(land(base + '따라서 금능해수욕장 주변 물가 접근에 주의가 요구됩니다.').includes('level:주의>1'), '금능(다소 높음) = 관심까지');
    });
    await check('[결정6] 브리핑 오류를 관리자 오류현황에: historyRow 판정(실행 실패·없음·10시간 낡음·AI 총평 대신 틀·정상) — 틀 방식·개발 환경은 문제 아님', () => {
        const N = Date.parse(at(9)), last = (x) => ({ lastRun: { at: at(8), method: 'chatgpt', results: [{ stats: { template: 0 } }], ...x } });
        assert.equal(SB.historyRow({}, N).status, 'missing');
        assert.deepStrictEqual(SB.historyRow(last(), N), { updatedAt: at(8), lastSuccess: at(8), checkedAt: at(9), status: 'ok', lastError: null, detail: null });
        assert.equal(SB.historyRow(last(), Date.parse(at(18)) + 60000).status, 'stale', '08:00 판 뒤 10시간 넘음');
        const p = SB.historyRow({ ...last({ results: [{ stats: { template: 2 } }] }), errors: [{ at: at(8), stage: 'validate' }, { at: at(8), stage: 'call' }, { at: at(6), stage: 'call' }] }, N);
        assert.deepStrictEqual([p.status, p.partialCode, p.detail], ['partial', SB.HISTORY_PARTIAL_CODE, '마지막 실행 AI 총평 대신 틀 2곳(validate 1·call 1) — 생성 방식 chatgpt']);
        assert.equal(SB.historyRow(last({ method: 'template', results: [{ stats: { template: 97 } }] }), N).status, 'ok', '틀 방식은 일부 실패 아님');
        assert.equal(SB.historyRow(last({ aiDisabled: '개발 환경', results: [{ stats: { template: 97 } }] }), N).status, 'ok');
        const e = SB.historyRow({ ...last(), failures: { '2026-10-17|morning': { count: 2, lastAt: '2026-10-17T08:30:00+09:00', reason: 'ENOSPC' } } }, N);
        assert.deepStrictEqual([e.status, e.lastError, e.detail], ['error', 'network or parse error', '브리핑 실행 실패(연속 2번, 마지막 10-17 08:30 KST)'], '자유 글자(ENOSPC 원문)는 분류로 넘기지 않음');
        assert.equal(SB.historyRow({ ...last(), failures: { w: { count: 1, lastAt: at(7), reason: 'x' } } }, N).status, 'ok', '실패 뒤 성공한 실행이 있으면 정상');
    });
    await check('[결정6] 실행·실패가 오류현황(risk_error_history)에 바로 남고, 1분 감시(risk_history_sources)도 같은 판정 · 원천·분류 이름 등록', async () => {
        const H = require('../services/risk_error_history'), RHS = require('../services/risk_history_sources');
        assert.ok(H.SOURCES.includes('stationBriefing'));
        const d = fs.mkdtempSync(path.join(tmp, 'hist-')), hist = H.createHistory({ dir: path.join(d, 'risk'), clock: () => Date.parse(at(8)) });
        const s2 = SB.createService({ dir: path.join(d, 'sb'), clock: () => Date.parse(at(8)), risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, errorHistory: hist,
            adapters: { vm: { available: () => true, call: async ({ prompt }) => JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }) }, gemini: { available: () => false } } });
        await s2.run({ kind: 'morning' });
        const cur = () => hist.list().current.find((r) => r.source === 'stationBriefing');
        assert.deepStrictEqual([cur().status, cur().code], ['partial', SB.HISTORY_PARTIAL_CODE], 'VM 글이 검증에 떨어져 틀 → 일부 실패');
        assert.ok(/AI 총평 대신 틀 2곳/.test(cur().detail), cur().detail);
        assert.deepStrictEqual(RHS.briefingSource(path.join(d, 'sb'), Date.parse(at(8))), SB.historyRow(s2._state(), Date.parse(at(8))), '감시 판정 = 실행 직후 판정');
        assert.equal(RHS.briefingSource(path.join(d, 'none'), 0).status, 'missing');
        fs.writeFileSync(path.join(d, 'bad.json'), '{'); fs.mkdirSync(path.join(d, 'bad')); fs.writeFileSync(path.join(d, 'bad', 'state.json'), '{');
        assert.deepStrictEqual([RHS.briefingSource(path.join(d, 'bad'), 0).status, RHS.briefingSource(path.join(d, 'bad'), 0).lastError], ['error', 'invalid response']);
        // 실행 실패(tick → reportFailure) — 09:00 에 아침 판이 아직 없다고 두고(done 비움) 저장소가 던지게 한다.
        const h2 = H.createHistory({ dir: path.join(d, 'risk'), clock: () => Date.parse(at(9)) });
        const s3 = SB.createService({ dir: path.join(d, 'sb'), clock: () => Date.parse(at(9)), risk: { spots: () => { throw new Error('ENOSPC'); } }, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, errorHistory: h2 });
        const st0 = s3._state(); st0.done = []; I.writeJson(path.join(d, 'sb', 'state.json'), st0);
        assert.equal((await s3.tick()).failed, '2026-10-17|morning');
        const c2 = h2.list().current.find((r) => r.source === 'stationBriefing');
        assert.deepStrictEqual([c2.status, c2.code, c2.detail], ['error', 'network or parse error', '브리핑 실행 실패(연속 1번, 마지막 10-17 09:00 KST)']);
        assert.deepStrictEqual(h2.list({ source: 'stationBriefing' }).data.map((x) => x.phase), ['changed', 'opened'], '일부 실패 → 실행 실패 사건이 이력에 남음');
        h2.observeSources({ stationBriefing: RHS.briefingSource(path.join(d, 'sb'), Date.parse(at(9))) });
        assert.equal(h2.list({ source: 'stationBriefing' }).data.length, 2, '1분 감시가 같은 판정이면 가짜 사건을 더 만들지 않음');
    });
    // ── 2단계 화면 독립 검토(review_ui2, 2026-10-16) — 규칙 쪽 결함 1:1 ──
    await check('[UI-B1] 총평 「위험이 높아진 해역 N개」는 총평 단계와 같은 기준 — 공식 사고예보 「경계」만 있는 날 「평소 수준」 + 「1개」 자기모순 없음 · AI 입력 attention_regions 도 같은 기준', () => {
        // 검토자 재현(review_ui2/t2.js): 15시 공식 사고예보 '경계'만, 기상 평온 → 카드 단계 경계, 총평 단계 평소 수준
        const lone = R.buildBriefing(seaOnlyInput({ reviewedCells: 5, regions: [region(1, { [at(15)]: { accident: '경계' } })], weather: { 232: { label: '232해구', rows: WIN.slots.map((a) => ({ at: a, wh: 0.5, ws: 4 })) } } }), WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([lone.sea.level.rank, lone.sea.overviewLevel.rank, lone.sea.attentionRegions, lone.sea.overviewRegions], [3, 0, 1, 0]);
        assert.equal(lone.summary.sea.headline, '오늘 테스트파출소 관할 해상의 단계는 "평소 수준"입니다.');
        assert.deepStrictEqual(lone.summary.sea.basis.slice(0, 2), ['관할 해역 1칸 중 위험이 높아진 해역 0칸', "해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸"]);
        assert.ok(!/해역 1칸$/.test(lone.summary.sea.basis[0]), '총평 단계와 다른 기준의 수를 쓰지 않음');
        const si = AI.stationInput(lone);
        assert.deepStrictEqual([si.sea.attention_regions, si.sea.accident_only_regions], [0, 1]);
        // 관심 이상 해역이 아예 없는 날 — 「공식 사고예보 단계만 있고」라 쓰지 않는다
        const calm = R.buildBriefing(seaOnlyInput({ reviewedCells: 5 }), WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(!JSON.stringify(calm.summary).includes('KOMSA'), calm.summary.sea.basis.join(' / '));
        assert.equal(calm.summary.sea.basis[0], '관할 해역 0칸 중 위험이 높아진 해역 0칸');
        assert.equal(calm.summary.sea.advice, '출항 전 기상 확인에 관심이 요구됩니다.');
        // 둘 다 있는 날: 기상·혼잡이 겹친 해역 1 + 사고예보만 1 → 「관심 이상 1개 해역, 공식 사고예보 단계만 있는 해역 1개」
        const cg = { level: '높음', index: 12, at: at(15) };
        const mix = R.buildBriefing(seaOnlyInput({ reviewedCells: 2, regions: [region(1, { [at(9)]: { accident: '경계' } }), region(2, { [at(15)]: { accident: '주의', congestion: cg } })] }), WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual(mix.summary.sea.basis.slice(0, 2), ['관할 해역 2칸 중 위험이 높아진 해역 1칸', "해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸"]);
    });
    await check('[UI-B12] 경계 카드 문장의 「공식」을 출처별로 — 공식 사고예보 경계는 공단 사고위험 예보, 특보 경계는 기상청 특보', () => {
        const acc = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '경계' } })] }), WIN, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.ok(acc.sentence.includes("해양사고 위험예보 '경계'(KOMSA) 단계이므로 공단 사고위험 예보를 확인하고 운항 시 경계가 요구됩니다."), acc.sentence);   // §11.10.15: 근거 = 배지 꼴
        const wz = { zone: '제주도서부앞바다', type: '풍랑', level: '경보', state: '발효', effective: { start: at(0), end: at(0), range: false }, release: null };
        const wr = R.buildBriefing(seaOnlyInput({ regions: [region(1, {}, { zone: { name: '제주도서부앞바다', kind: 'main' } })], warnings: [wz] }), WIN, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.ok(wr.sentence.includes('풍랑경보(기상청) 근거로 기상청 특보를 확인하고 운항 시 경계가 요구됩니다.'), wr.sentence);   // §11.10.15: 근거 = 배지 꼴(특보구역은 배지 상세 표) · 특보 등급 말 없음(시안 ④판 사용자 확정)
        assert.ok(!/공식 경계 단계 확인/.test(acc.sentence + wr.sentence));
    });
    await check('[UI-B5] 관심 이상 관광지 전체 수(attentionSpots)를 따로 준다 — 2026-10-17 부터 카드도 전부(종전 10곳까지)', () => {
        const spots = Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, name: '관광지' + pad(i), lat: 33, lon: 126, index: 30, band: '다소 높음', people: { ratio: 1.5, score: 0.5 }, notices: {}, missing: [] }));
        const b = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([b.land.attentionSpots, b.land.cards.length], [12, 12]);
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10) — 결정마다 1:1. 고치기 전 코드(origin/main 7800fbfb0)에서 실패함을 확인했다(보고서 참고) ──
    await check('[§11.10] 육상 근거 수는 관심 이상 관광지 전체(카드 상한 10 아님) · 여러 곳 공통 예비특보는 한 줄로 한 번만 · 너울 결측은 「너울」', () => {
        const spots = Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, name: '관광지' + pad(i), lat: 33, lon: 126, index: i < 3 ? 80 : 30, band: i < 3 ? '높음' : '다소 높음', people: { ratio: 1.5, score: 0.5 }, missing: i === 5 ? ['swell'] : [],
            notices: { effective: [], prelim: ['풍랑주의보'], detail: [{ name: '풍랑주의보', state: '예비', issued: { start: at(4), end: at(4), range: false }, effective: { start: '2026-10-18T00:00:00+09:00', end: '2026-10-18T06:00:00+09:00', range: true }, release: null }] } }));
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([x.land.attentionSpots, x.land.cards.length], [12, 12]); assert.deepStrictEqual(x.land.attentionByRank, { 1: 9, 2: 3, 3: 0 });   // 카드 12(2026-10-17 상한 없앰 — 종전 10)
        const L = x.summary.land, pre = '풍랑주의보 예비특보(10월 18일 00~06시 발효 예정)';   // §11.10.20 덧붙임 18 — 근거 줄에 발표 시각 없음(종전 「, 04:00 발표」)
        assert.ok(x.land.cards[0].today.changes.some((t) => t.includes('04:00 발표')), '카드 [오늘 예상]·AI 사실 목록은 그대로'); assert.ok(AI.stationInput(x).allowed_number_keys.includes('4:00|:'), 'AI 허용 숫자 그대로(사실 목록에 발표 시각이 남는다)');
        assert.equal(L.basis[0], '관할 관광지 12곳 중 평소보다 위험이 높아진 곳 12곳 (주의 3곳 · 관심 9곳)', '카드 상한(10)이 아니라 전체 12곳');
        assert.deepStrictEqual(L.basis.slice(1, 4), ['관광지00 — 연안 위험지수 80(높음, 예상), 방문객 평소의 1.5배(예상)', '관광지01 — 연안 위험지수 80(높음, 예상), 방문객 평소의 1.5배(예상)', '관광지02 — 연안 위험지수 80(높음, 예상), 방문객 평소의 1.5배(예상)']);
        assert.equal(L.basis.filter((t) => t.includes('예비특보')).length, 1, '공통 예비특보는 한 줄'); assert.ok(L.basis.includes(pre) && !L.basis.some((t) => t.includes('공통')), L.basis.join(' / '));
        assert.equal(L.basis[L.basis.length - 1], '확인하지 못한 자료: 너울', 'swell → 너울(종전엔 영어 그대로)');
        assert.equal(R.SOURCE_LABEL.swell, '너울'); assert.ok(!JSON.stringify(x.summary).includes('swell'));
        const sx = AI.stationInput(x); assert.ok(sx.allowed_number_keys.includes('12|곳')); assert.equal(sx.land.changed_spots, 12, 'AI 입력도 전체 수(종전 카드 수 10)');
        assert.deepStrictEqual(sx.land.missing_sources, ['너울']);
        // 한 곳에만 있는 특보는 공통 줄이 아니라 그 장소 줄에
        const y = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: spots.slice(0, 2).map((q, i) => i ? { ...q, notices: {} } : q), hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(y.summary.land.basis[1], '관광지00 — 연안 위험지수 80(높음, 예상), 방문객 평소의 1.5배(예상), ' + pre, y.summary.land.basis.join(' / '));
        // 근거가 하나이고 시간대가 해역 창과 같으면 해역 줄에 시간대를 되풀이하지 않는다
        const one = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '경계', congestion: { level: '높음', index: 12 } } })] }), WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(one.summary.sea.basis.includes('09~12시 ' + one.sea.overviewTop[0].name + " — 해양사고 위험예보 '경계'(예상)"), one.summary.sea.basis.join(' / '));
        assert.equal(one.summary.sea.advice, '09~12시 ' + one.sea.overviewTop[0].name.replace(/\([^()]*해구\)$/, '') + ' 운항에 경계가 요구됩니다.');
    });
    await check('[§11.10] AI 해설 검증: 기상청 해역 이름·「제주도」 허용 · 「두 곳」은 2곳이 허용 숫자일 때만, 「세 곳」은 3곳이 없으면 실패 · 「두 척」은 늘 실패 · 1~2문장', () => {
        // 운영 10-17 08:00 판 실패 재현: place:오후부터제주도남쪽바깥먼바다 · place:제주도 · number:hangul:두 곳
        const siK = AI.stationInput(b, { excerpt: { 해상: '오늘 밤부터 제주도남쪽바깥먼바다에 바람이 강하게 불겠습니다.' } });   // 운영 실패 때 그 이름은 기상청 전망 발췌에 있었다(독립 검토 8 — 관련 이름만)
        assert.deepStrictEqual(vo({ ...good, sea: '오후부터 제주도남쪽바깥먼바다에서 바람이 강해지고, 제주도에는 비가 옵니다.' }, siK).errors, []);
        assert.ok(AI.KMA_ZONE_NAMES.includes('제주도남쪽바깥먼바다') && AI.KMA_ZONE_NAMES.includes('제주도') && AI.KMA_ZONE_NAMES.includes('경기북부앞바다'));
        assert.ok(si.allowed_number_keys.includes('2|곳'));
        assert.deepStrictEqual(vo({ ...good, land: '협재해수욕장 등 두 곳은 사람이 평소보다 많습니다.' }, si).errors, [], '2|곳 허용 → 「두 곳」 통과');
        const no3 = { ...si, allowed_number_keys: si.allowed_number_keys.filter((k) => k !== '3|곳') };
        assert.ok(vo({ ...good, land: '협재해수욕장 등 세 곳은 사람이 많습니다.' }, no3).errors.includes('number:hangul:세 곳'), '3|곳 없으면 「세 곳」 실패');
        assert.ok(vo({ ...good, sea: '비양도 해역에 선박 두 척이 있습니다.' }, si).errors.includes('number:hangul:두 척'), '곳·개 밖 단위는 늘 실패');
        assert.ok(vo({ ...good, sea: '오후 세 시부터 바람이 셉니다.' }, si).errors.includes('number:hangul:세 시'));
        assert.ok(vo({ ...good, sea: '가로림만에서 물결이 높습니다.' }, si).errors.includes('place:가로림만'), '지어낸 지명은 그대로 실패');
        assert.ok(vo({ ...good, sea: '비양도 해역은 9건의 사고가 있었습니다.' }, si).errors.includes('number:9건'), '지어낸 숫자는 그대로 실패');
        // 지시문·묶음: 문장 수(§11.10.4 부터 3~5 — 그 전 1~2) · 해역 이름 목록 · 판 올림
        const batch = AI.batchInput([siK], null); assert.deepStrictEqual(batch.rules.sentences_per_paragraph, [3, 5]); assert.ok(batch.stations[0].kma_zones.includes('제주도남쪽바깥먼바다'), '해역 이름 목록은 관할마다(독립 검토 8)');
        assert.ok(batch.stations[0].shown.land.headline.startsWith('오늘 한림파출소 관할 연안의 단계는'), '이미 보이는 결론을 AI 에 알려 되풀이하지 않게');
        const pr = AI.buildPrompt(batch); assert.ok(pr.includes('3~5문장') && !pr.includes('1~2문장') && !pr.includes('required.'), '지시문도 분석 3~5문장(§11.10.4)');
        assert.deepStrictEqual([AI.VALIDATOR_VERSION, AI.PROMPT_VERSION], ['sb-validate-v48', 'sb-prompt-v18']);
    });
    await check('[§11.10] 관리자 오류 목록: 최근 3일(KST 날짜) 오류는 모두 남기고(종전 200개 상한 없음) 더 오래된 것만 지운다 · 안전 상한 5,000 은 지운 수를 남긴다 · status 가 전부(최근 것부터)', async () => {
        const mk = (iso, i) => ({ at: iso, stage: 'validate', provider: 'chatgpt', stations: ['k|' + i], reason: 'r' + i });
        const now = Date.parse('2026-10-17T08:10:00+09:00');
        const list = [mk('2026-10-14T23:59:00+09:00', 0)].concat(Array.from({ length: 450 }, (_, i) => mk('2026-10-15T00:00:00+09:00', i + 1)), [mk('2026-10-17T08:00:00+09:00', 999)]);
        const k = SB.keepErrors(list, now);
        assert.equal(k.errors.length, 451, '10-15 00:00 ~ 10-17 은 모두(종전 slice(-200) 이면 200)'); assert.equal(k.dropped, 0); assert.ok(!k.errors.some((e) => e.at.startsWith('2026-10-14')), '3일 전(10-14)은 지움');
        const big = Array.from({ length: 5003 }, (_, i) => mk('2026-10-16T10:00:00+09:00', i)), kb = SB.keepErrors(big, now);
        assert.deepStrictEqual([kb.errors.length, kb.dropped, kb.errors[0].reason], [SB.ERROR_HARD_CAP, 3, 'r3'], '상한을 넘으면 오래된 것부터, 지운 수를 셈');
        // 서비스: 실행 오류를 3일 보관 규칙으로 쌓고 status 가 전부를 최근 것부터
        const d = fs.mkdtempSync(path.join(tmp, 'errs-')); let clock = Date.parse(at(8));
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-17|morning'], errors: list });
        const s2 = SB.createService({ dir: d, clock: () => clock, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
            adapters: { vm: { available: () => true, call: async ({ prompt }) => JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }) }, gemini: { available: () => false } } });
        await s2.run({ kind: 'manual' });
        const st = s2.status();
        assert.ok(st.errors.length > 451, '이번 실행 오류가 더해지고 지난 451건도 남음 — ' + st.errors.length); assert.ok(!st.errors.some((e) => e.at.startsWith('2026-10-14')));
        assert.ok(Date.parse(st.errors[0].at) >= Date.parse(st.errors[st.errors.length - 1].at), '최근 것부터'); assert.deepStrictEqual(st.errorKeep, { days: 3, cap: 5000 }); assert.equal(st.errorsCapped, null);
        clock = Date.parse('2026-10-20T09:00:00+09:00'); assert.equal(s2.status().errors.length, 0, '실행이 없어도 3일이 지나면 보이지 않음');
    });
    // ── 2026-10-17 사용자 후속 결정(설계서 §11.10.1 — 결론 → (기상) → (물때) → 근거·권고, 「예상」 표기) — 결정마다 1:1. 고치기 전 코드(8afdce39f)에서 실패함을 확인했다 ──
    const BULLETIN = fs.readFileSync(path.join(__dirname, 'fixtures', 'station_briefing', 'jeju_bulletin_20261017.txt'), 'utf8');   // 사용자가 붙여 준 10-17 제주지방기상청 단기 전망 본문(그대로)
    // 단기 해상예보 칸(regional_forecast_collector.loadCoastalForecasts 꼴 — 05시 발표면 오늘 오전부터, 17시 발표면 오늘 오후부터). 값은 인덱스 팝업 그림의 10-17 제주도서부앞바다 값 + 시험용.
    const coastal = (pub, periods) => ({ officeName: '제주지방기상청', publishTime: pub, collectedAt: '2026-10-17T05:20:00Z', periods });
    const P = (date, period, weather, wave, wind) => ({ date, period, weather, waveHeight: wave, wind });
    const jejuWest = coastal('10.17. 05:00', [P('20261017', 'am', '구름많음', '0.5~1.5', '동~남동 / 7~11'), P('20261017', 'pm', '구름많음', '0.5~1.5', '남동 / 7~11'), P('20261018', 'am', '흐리고 비', '1.5~2.5', '남동~남 / 9~13'), P('20261018', 'pm', '흐리고 비', '2.0~3.0', '남 / 11~16')]);
    const REGIONAL = () => ({ coastal: { 제주도서부앞바다: jejuWest }, offices: { 184: { officeName: '제주지방기상청', bulletinPublishTime: '2026.10.17 04:40', summary: BULLETIN } }, zoneOffice: require('../regional_forecast_collector').ZONE_TO_OFFICE_MAP });
    await check('[고르기 지도 2026-10-17] 관할 해역(stationSeas) — 실제 정리판 97곳·특보구역 도형: 지방청과 다른 관할·경계 관할 · 해역별 수 · 좌표 넷째 자리', () => {
        const st = I.loadStations(), areas = I.stationAreas(st), by = Object.fromEntries(areas.map((a) => [a.key, a.seas]));
        assert.equal(areas.length, 97, '정리판 97곳 모두 폴리곤');
        assert.deepStrictEqual([by['제주해양경찰서|한림파출소'], by['울산해양경찰서|울산항파출소'], by['여수해양경찰서|돌산파출소'], by['인천해양경찰서|영흥파출소'], by['강릉해양경찰서|강릉파출소']], [['제주'], ['동해'], ['남해'], ['서해'], ['동해']]);
        assert.deepStrictEqual(areas.filter((a) => a.seas.length > 1).map((a) => a.key + ':' + a.seas.join('·')).sort(), ['완도해양경찰서|땅끝파출소:서해·남해', '울산해양경찰서|기장파출소:남해·동해', '제주해양경찰서|추자파출소:남해·제주'].sort());
        const cnt = {}; areas.forEach((a) => a.seas.forEach((x) => { cnt[x] = (cnt[x] || 0) + 1; })); assert.deepStrictEqual(cnt, { 서해: 38, 남해: 33, 동해: 23, 제주: 6 });
        assert.ok(areas.every((a) => a.seas.length >= 1));
        assert.ok(areas[0].geometry.coordinates.flat(Infinity).every((v) => Math.round(v * 1e4) / 1e4 === v));
        const sq = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] }, far = { type: 'Polygon', coordinates: [[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]] };
        assert.deepStrictEqual(I.stationSeas(sq, [{ sea: '서해', box: [5, 5, 6, 6], geometry: far }]), ['서해'], '어느 구역에도 안 들면 가장 가까운 구역의 해역');
        assert.deepStrictEqual(I.stationSeas(sq, []), [], '구역 표가 비면 빈 배열');
    });
    await check('[§11.10.1] 가장 가까운 특보구역(앞바다) — 실제 특보구역 도형(client/assets/warn_zones.geojson): 한림 → 제주도서부앞바다 · 애월 → 제주도북부앞바다 · 위치 없음 → null', () => {
        assert.deepStrictEqual(I.nearestCoastalZone({ lat: 33.41, lon: 126.26 }).zone, '제주도서부앞바다', '한림파출소 시험 위치(한림 고정 자료와 같은 좌표)');
        assert.equal(I.nearestCoastalZone({ lat: 33.46, lon: 126.33 }).zone, '제주도북부앞바다');
        assert.equal(I.nearestCoastalZone(null), null); assert.equal(I.nearestCoastalZone({ lat: null, lon: 1 }), null);
        const w = I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL());
        assert.deepStrictEqual([w.zone, w.office, w.coastal.publishTime, w.bulletin.publishTime], ['제주도서부앞바다', '184', '10.17. 05:00', '2026.10.17 04:40'], '구역의 관할 지방청 = ZONE_TO_OFFICE_MAP(184 제주)');
        const none = I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, { coastal: {}, offices: {}, zoneOffice: {} });
        assert.deepStrictEqual([none.zone, none.coastal, none.bulletin], ['제주도서부앞바다', null, null]);
    });
    await check('[§11.10.1] 판별 오전·오후 칸 — 08:00 판 오늘 오전·오후 · 17:30 판 오늘 오후·내일 오전 · 23:00 판 내일 오전·오후 · 특보 변경 13:10 은 17:30 판처럼', () => {
        const slots = (w) => R.weatherSlotsFor(w).map((x) => x.date.slice(6) + x.period);
        assert.deepStrictEqual(slots(R.editionWindow('morning', T0)), ['17am', '17pm']);
        assert.deepStrictEqual(slots(R.editionWindow('evening', Date.parse('2026-10-17T17:30:00+09:00'))), ['17pm', '18am']);
        assert.deepStrictEqual(slots(R.editionWindow('night', Date.parse(at(23)))), ['18am', '18pm']);
        assert.deepStrictEqual(slots(R.editionWindow('warning', Date.parse('2026-10-17T13:10:00+09:00'), '2026-10-17')), ['17pm', '18am']);
        const mk = (win, gen) => R.buildBriefing({ ...hallim(), zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()) }, win, { generatedAt: gen }).summary.weather;
        const m = mk(WIN, R.isoKst(T0));
        assert.deepStrictEqual(m.rows.map((r) => r.label + ' | ' + r.text), ['오늘 오전 | 구름많음 · 파고 0.5~1.5m · 풍속 7~11m/s · 풍향 동→남동', '오늘 오후 | 구름많음 · 파고 0.5~1.5m · 풍속 7~11m/s · 풍향 남동']);
        // 표 칸(2026-11-19 사용자 「차라리 표로 — 천기 | 파고 | 풍향·속」) — 한 줄 글과 같은 값을 칸별로
        assert.deepStrictEqual(m.rows.map((r) => r.cells), [{ sky: '구름많음', wave: '0.5~1.5m', dir: '동→남동', speed: '7~11m/s' }, { sky: '구름많음', wave: '0.5~1.5m', dir: '남동', speed: '7~11m/s' }]);
        assert.deepStrictEqual([m.zone, m.source, m.missing], ['제주도서부앞바다', '제주지방기상청 단기 해상예보 (10.17 05:00 발표)', false]);
        const e = mk(R.editionWindow('evening', Date.parse('2026-10-17T17:30:00+09:00')), '2026-10-17T17:30:00+09:00');
        assert.deepStrictEqual(e.rows.map((r) => r.label), ['오늘 오후', '내일 오전']); assert.ok(e.rows[1].text.startsWith('흐리고 비 · 파고 1.5~2.5m'));
        const n = mk(R.editionWindow('night', Date.parse(at(23))), R.isoKst(Date.parse(at(23))));
        assert.deepStrictEqual(n.rows.map((r) => r.label), ['내일 오전', '내일 오후']);
    });
    await check('[§11.10.1] 단기 전망 특이사항 — 사용자가 붙여 준 10-17 제주 통보문에서 대상일 것만(오늘 = 17일: 강풍·풍랑 예비특보·해상, 18일 것과 내륙 안개는 뺌) · 내일 판은 18일 것만 · 3줄까지', () => {
        // 독립 검토 2·4(설계서 §11.10.2): 지역·「곳에 따라」 단서를 붙이고, 같은 구역의 풍랑 예비특보 줄과 해상 줄은 한 줄로 — 그래서 17일은 2줄
        assert.deepStrictEqual(R.bulletinNotes(BULLETIN, '2026-10-17', '2026-10-17', '오늘'), ['오늘 오후부터 제주도에 순간풍속 15m/s 안팎의 강한 바람(곳에 따라)', '풍랑 예비특보: 오늘 밤(18~24시) 제주도남쪽바깥먼바다 — 물결 1.5~3.0m로 높아짐']);
        const tm = R.bulletinNotes(BULLETIN, '2026-10-17', '2026-10-18', '내일');
        assert.equal(tm.length, 3); assert.ok(tm.every((x) => x.startsWith('내일') || x.includes(': 내일')), tm.join(' / '));
        assert.ok(!tm.join('').includes('오늘') && !tm.join('').includes('17일') && !tm.join('').includes('인천'), '다른 날·다른 지역 정보 없음');
        assert.ok(tm.includes('내일 새벽부터 제주도산지와 제주시(북부, 중산간) 등에 순간풍속 20m/s 안팎의 매우 강한 바람(강풍특보 가능성)'), tm.join(' / '));
        assert.deepStrictEqual(R.bulletinNotes(BULLETIN, '2026-10-17', '2026-10-21', '오늘'), [], '발표일과 너무 먼 날은 없음');
        assert.equal(R.stripMarkup('{{loc:제주도}}에는 {{num:1.5~3.0m}}'), '제주도에는 1.5~3.0m');
        // 2026-11-18 운영 원문의 깨진 꼴 — 닫는 괄호를 띄어 씀(「} }」): 브리핑도 벗기고, 수집기는 저장 전에 바로잡는다
        assert.equal(R.stripMarkup('{{loc:해상}}에는 {{warn:물결이} } 매우 높게'), '해상에는 물결이 매우 높게');
        assert.equal(require('../regional_bulletin_collector').fixMarkup('{{warn:바람도 강하게 불어} } 체감 {{loc:제주도}}'), '{{warn:바람도 강하게 불어}} 체감 {{loc:제주도}}');
        assert.deepStrictEqual(R.bulletinNotes(BULLETIN.replace('제주도남쪽바깥먼바다,', '{{loc:제주도남쪽바깥먼바다}},'), '2026-10-17', '2026-10-17', '오늘')[1], '풍랑 예비특보: 오늘 밤(18~24시) 제주도남쪽바깥먼바다 — 물결 1.5~3.0m로 높아짐', 'AI 색칠 마크업이 있어도 같게');
        const w = R.buildBriefing({ ...hallim(), zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()) }, WIN, { generatedAt: R.isoKst(T0) }).summary.weather;
        assert.deepStrictEqual([w.notes.length, w.notesSource, w.bulletinMissing], [2, '제주지방기상청 단기 전망 (10.17 04:40 발표)', false]);
    });
    await check('[§11.10.1] 자료 없음 — 위치·예보·통보문이 없거나 통보문이 낡으면 지어내지 않고 missing · 옛 브리핑 다시 계산은 weather null', () => {
        const base = (zw) => R.buildBriefing({ ...hallim(), zoneWeather: zw }, WIN, { generatedAt: R.isoKst(T0) }).summary.weather;
        assert.deepStrictEqual([base(null).missing, base(null).bulletinMissing, base(null).rows, base(null).zone], [true, true, [], null]);
        const noPdf = base(I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, { ...REGIONAL(), coastal: {} }));
        assert.deepStrictEqual([noPdf.zone, noPdf.missing, noPdf.source, noPdf.bulletinMissing], ['제주도서부앞바다', true, null, false]);
        const old = REGIONAL(); old.offices['184'].bulletinPublishTime = '2026.10.14 16:40';
        const stale = base(I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, old)); assert.deepStrictEqual([stale.bulletinMissing, stale.notes], [true, []], '3일 전 통보문은 쓰지 않음');
        const gone = coastal('10.15. 17:00', [P('20261016', 'am', '맑음', '0.5', '북 / 4~6')]);
        const g = base(I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, { ...REGIONAL(), coastal: { 제주도서부앞바다: gone } }));
        assert.deepStrictEqual([g.missing, g.rows.map((r) => r.text)], [true, ['자료 없음', '자료 없음']], '그날 칸이 없는 낡은 예보');
        assert.equal(R.buildSummary(b).weather, null, '창 없이 다시 계산하면(옛 브리핑) 기상 칸 없음');
    });
    await check('[§11.10.1] 「예상」 표기 — 예보·예측(공식 사고예보·혼잡·해구 예보·방문객·지수·너울·해안 바람)에만, 발효 중 특보·예비특보·해제·이안류(관측)·행사에는 없음', () => {
        assert.equal(R.expectText('people', '사람 평소의 2.2배'), '방문객 평소의 2.2배(예상)');
        assert.equal(R.expectText('swell', '너울(파주기 12초)'), '너울(파주기 12초, 예상)');
        assert.equal(R.expectText('drift', '해안 바람 9m/s(튜브·물놀이기구 표류 주의)'), '해안 바람 9m/s(예상, 튜브·물놀이기구 표류 주의)');
        for (const k of ['warning', 'prewarn', 'released', 'rip', 'event']) assert.equal(R.expectText(k, 'X'), 'X', k);
        const eff = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [{ id: 'w', name: '가나해수욕장', lat: 33, lon: 126, index: 30, band: '다소 높음', missing: [], notices: { effective: ['풍랑주의보'], prelim: [], detail: [] }, rip: { level: '주의' }, event: { name: '가나 축제' } }], hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        const line = eff.summary.land.basis[1];
        assert.equal(line, "가나해수욕장 — 행사 「가나 축제」, 이안류 '주의', 풍랑주의보 발효", '발효 특보·이안류·행사에는 「예상」 없음(지수 출처가 아니면 지수도 안 붙음)');
        const wz = { zone: '제주도서부앞바다', type: '풍랑', level: '경보', state: '발효', effective: { start: at(0), end: at(0), range: false }, release: null };
        const wr = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { congestion: { level: '높음', index: 12 } } }, { zone: { name: '제주도서부앞바다', kind: 'main' } })], warnings: [wz] }), WIN, { generatedAt: R.isoKst(T0) });
        const rl = wr.summary.sea.basis.find((x) => x.includes('해역(232-1해구) — '));
        assert.ok(rl && rl.includes('제주도서부앞바다 풍랑경보') && !/풍랑경보[^·]*예상/.test(rl), '발효 중 경보에는 「예상」 없음 — ' + rl);
    });
    await check('[§11.10.1] AI 입력 — shown 에 (기상)·(물때)를 보여 되풀이하지 않게 하되, 기상 칸 숫자(예보 0.5~1.5m·통보문 15m/s)는 허용 숫자에 넣지 않는다(검증 규칙 그대로)', () => {
        const x = R.buildBriefing({ ...hallim(), zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()) }, WIN, { generatedAt: R.isoKst(T0) });
        const sx = AI.stationInput(x);
        assert.ok(sx.shown.weather.rows[0].startsWith('오늘 오전 구름많음') && sx.shown.weather.notes.length === 2 && Array.isArray(sx.shown.tide));
        assert.ok(!sx.allowed_number_keys.includes('0.5~1.5|m') && !sx.allowed_number_keys.includes('15|m/s') && !sx.allowed_number_keys.includes('1.5~3|m'), '기상 칸 숫자는 해설 허용 숫자 아님');
        assert.ok(vo({ land: good.land, sea: '오늘 밤 파고 0.5~1.5m 입니다.' }, sx).errors.includes('number:0.5~1.5m'));
        assert.ok(AI.buildPrompt(AI.batchInput([sx], null)).includes('shown.weather 의 숫자는'));
    });
    // ── 2026-10-17 §11.10.1 독립 검토(8afdce39f..cebb4cbe0) 12건 — 설계서 §11.10.2 표 1:1. 고치기 전 코드(cebb4cbe0)에서 12건 모두 실패함을 확인했다 ──
    const SEA = (body) => '<강풍 및 해상>\n' + body, RAIN = (body) => '<강수 및 유의 사항>\n' + body;
    await check('[§11.10.2-1] 해상 특이사항 방향은 원문대로(낮게 → 낮아짐, 방향 말 없음 → 수치만, 「일겠으나 오후에는 낮아지겠으니」 → 둘 다) · 구역은 「에서는·에서·에는·에도·에」 앞까지', () => {
        // 검토자 재현: 낮게 이는데 「높아짐」이라고 썼다
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 내일(18일) 새벽부터 제주도앞바다에 바람이 약해지고 물결이 0.5~1.0m로 낮게 일겠습니다.'), '2026-10-17', '2026-10-18', '내일'), ['내일 새벽부터 제주도앞바다 물결 0.5~1.0m로 낮아짐']);
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 내일(18일) 새벽부터 제주도앞바다에서는 물결이 2.0~3.0m로 높게 일겠으나 오후에는 낮아지겠으니 유의하기 바랍니다.'), '2026-10-17', '2026-10-18', '내일'), ['내일 새벽부터 제주도앞바다 물결 2.0~3.0m로 높게 일다가 낮아짐']);
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 내일(18일) 제주도앞바다에는 물결이 1.0~2.0m로 일겠습니다.'), '2026-10-17', '2026-10-18', '내일'), ['내일 제주도앞바다 물결 1.0~2.0m'], '방향 말이 없으면 수치만');
    });
    await check('[§11.10.2-2] 지역·「곳에 따라」·「가능성」 단서를 남긴다 · 「한편 … 강수 강도와 강수량의 차이」 일반 안내는 뺀다', () => {
        const rain = RAIN('○ (강수) 제주도는 내일(18일) 이른 새벽(00~03시)부터 산지에 비가 시작되어 오후(12~18시)부터 그 밖의 지역으로 점차 확대되겠고, 이 비는 모레(19일) 낮(12~15시)까지 이어지는 곳이 있겠습니다.\n- 한편, 내일(18일) 내리는 비는 지역에 따라 강수 강도와 강수량의 차이가 있겠으니, 최신 기상정보와 기상레이더 영상을 참고하기 바랍니다.');
        assert.deepStrictEqual(R.bulletinNotes(rain, '2026-10-17', '2026-10-18', '내일'), ['내일 이른 새벽(00~03시)부터 산지에 비, 오후(12~18시)부터 그 밖의 지역으로 확대']);
        const all = R.bulletinScan(BULLETIN, '2026-10-17', '2026-10-18', '내일').notes.map((n) => n.text);
        assert.ok(all.includes('내일 새벽부터 제주도산지와 제주시(북부, 중산간) 등에 순간풍속 20m/s 안팎의 매우 강한 바람(강풍특보 가능성)'), all.join(' / '));
        assert.ok(all.includes('내일부터 중산간 이상 지역에 짙은 안개(곳에 따라)') && all.includes('내일 저녁부터 돌풍과 천둥·번개(곳에 따라)'), all.join(' / '));
        assert.ok(!all.includes('내일 비'), '강수 강도·강수량 차이 안내는 특이사항 아님');
        assert.equal(R.shortList('제주도산지와 제주시(북부, 중산간), 서귀포시중산간, 추자도', 24), '제주도산지와 제주시(북부, 중산간) 등', '괄호 안에서 끊지 않음');
    });
    await check('[§11.10.2-3] 그날 토막이 있는데 뽑지 못하면 notesFound 참(화면 안내는 §11.10.11 부터 없음 — 칸째 뺌, UI 시험) · 「물결이 최대 4m」·km/h 만 있는 순간풍속도 뽑는다', () => {
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 내일(18일) 제주도앞바다에 물결이 최대 4m로 매우 높게 일겠습니다.\n○ (강풍) 내일(18일) 제주도에는 순간풍속 90km/h 안팎으로 매우 강하게 불겠습니다.'), '2026-10-17', '2026-10-18', '내일'),
            ['내일 제주도에 순간풍속 90km/h 안팎의 매우 강한 바람', '내일 제주도앞바다 물결 최대 4m로 높아짐']);
        assert.deepStrictEqual(R.bulletinScan(SEA('○ (해상) 내일(18일)은 제주도앞바다의 물결이 점차 낮아지겠습니다.'), '2026-10-17', '2026-10-18', '내일'), { found: true, notes: [] });
        assert.deepStrictEqual(R.bulletinScan(SEA('○ (해상) 오늘(17일) 제주도앞바다에 물결이 1.0~2.0m로 일겠습니다.'), '2026-10-17', '2026-10-18', '내일'), { found: false, notes: [] }, '그날 토막이 없으면 found 거짓');
        const rg = REGIONAL(); rg.offices['184'].summary = SEA('○ (해상) 오늘(17일)은 제주도앞바다의 물결이 점차 낮아지겠습니다.');
        const w = R.buildBriefing({ ...hallim(), zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, rg) }, WIN, { generatedAt: R.isoKst(T0) }).summary.weather;
        assert.deepStrictEqual([w.notes, w.notesFound, w.bulletinMissing], [[], true, false]);
    });
    await check('[§11.10.2-4] 가장 가까운 특보구역 줄을 먼저(상한 3줄에 그 구역 줄이 남음) · 「(북부앞바다 제외)」는 맞음이 아님 · 같은 구역의 풍랑 예비특보 줄과 해상 줄은 한 줄', () => {
        const north = R.bulletinNotes(BULLETIN, '2026-10-17', '2026-10-18', '내일', '제주도북부앞바다');
        assert.ok(north.includes('내일 새벽부터 제주도북부앞바다 물결 1.0~2.5m로 높아짐'), north.join(' / '));
        assert.ok(!north.some((x) => x.startsWith('풍랑 예비특보')), '북부앞바다 제외 구역 줄은 맞음으로 세지 않아 뒤로 — ' + north.join(' / '));
        const west = R.bulletinNotes(BULLETIN, '2026-10-17', '2026-10-18', '내일', '제주도서부앞바다');
        assert.ok(west.includes('풍랑 예비특보: 내일 새벽(00~06시) 제주도남쪽안쪽먼바다, 제주도앞바다(북부앞바다 제외), 남해서부서쪽먼바다 — 물결 1.5~3.0m로 높아짐'), west.join(' / '));
        assert.ok(!west.some((x) => /^내일 새벽부터 제주도남쪽안쪽먼바다/.test(x)), '같은 구역 나열 해상 줄은 예비특보 줄에 합침');
        assert.deepStrictEqual([R.zoneHit('제주도앞바다(북부앞바다 제외), 남해서부서쪽먼바다', '제주도서부앞바다'), R.zoneHit('제주도앞바다(북부앞바다 제외)', '제주도북부앞바다'), R.zoneHit('제주도해상와 남해서부서쪽먼바다', '제주도북부앞바다'), R.zoneHit('남해서부서쪽먼바다', '제주도북부앞바다')], [true, false, true, false]);
        // weatherSummary 도 그 구역(wx.zone)으로 고른다 — 애월 위치 → 제주도북부앞바다
        const rg = REGIONAL(); rg.coastal = { 제주도북부앞바다: jejuWest };
        const n = R.buildBriefing({ ...hallim(), zoneWeather: I.collectZoneWeather({ lat: 33.46, lon: 126.33 }, rg) }, R.editionWindow('night', Date.parse(at(23))), { generatedAt: R.isoKst(Date.parse(at(23))) }).summary.weather;
        assert.ok(n.zone === '제주도북부앞바다' && n.notes.includes('내일 새벽부터 제주도북부앞바다 물결 1.0~2.5m로 높아짐'), n.zone + ' / ' + n.notes.join(' / '));
    });
    await check('[§11.10.2-5] 가장 가까운 앞바다가 30km 넘게 멀면 — 더 가까운 먼바다 예보가 있으면 그것(울릉 → 동해중부안쪽먼바다), 없으면 그 앞바다 + 「약 N km 떨어짐」 안내 · 30km 안(한림)은 안내 없음', () => {
        // 울릉파출소 추정 위치(estimateLocation — config 관광지·위험구역 32점 평균. 카카오 좌표는 이 환경에서 못 얻음): 가장 가까운 앞바다 = 강원남부앞바다 115.9km
        const UL = { lat: 37.50405, lon: 130.87499 }, P2 = [P('20261017', 'am', '흐림', '2.0~3.0', '북 / 9~13'), P('20261017', 'pm', '흐림', '2.0~3.5', '북 / 10~14')];
        assert.deepStrictEqual([I.nearestCoastalZone(UL).zone, I.nearestCoastalZone(UL).distKm, I.COASTAL_MAX_KM], ['강원남부앞바다', 115.9, 30]);
        const rg = { coastal: { 강원남부앞바다: coastal('10.17. 05:00', P2) }, offices: { 105: { officeName: '강원지방기상청', publishTime: '10.17. 05:00', marineForecast: { 동해중부안쪽먼바다: { periods: P2 } } } }, zoneOffice: require('../regional_forecast_collector').ZONE_TO_OFFICE_MAP };
        const far = I.collectZoneWeather(UL, rg);
        assert.deepStrictEqual([far.zone, far.kind, far.distKm, far.note], ['동해중부안쪽먼바다', 'far', 0, '가장 가까운 앞바다 특보구역(강원남부앞바다)이 약 115.9km 떨어져 있어 파출소가 있는 먼바다 특보구역 예보입니다']);
        const noFar = I.collectZoneWeather(UL, { ...rg, offices: {} });
        assert.deepStrictEqual([noFar.zone, noFar.kind, noFar.note], ['강원남부앞바다', 'coastal', '가장 가까운 앞바다 특보구역(약 115.9km 떨어짐) 예보입니다']);
        const w = R.buildBriefing({ ...hallim(), zoneWeather: far }, WIN, { generatedAt: R.isoKst(T0) }).summary.weather;
        assert.deepStrictEqual([w.zone, w.kind, w.note, w.rows[0].text, w.source], ['동해중부안쪽먼바다', 'far', far.note, '흐림 · 파고 2.0~3.0m · 풍속 9~13m/s · 풍향 북', '강원지방기상청 단기 해상예보 (10.17 05:00 발표)']);
        assert.equal(I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()).note, null, '한림 0.5km — 안내 없음');
    });
    await check('[§11.10.2-6] AI 해설이 서버 결론을 뒤집거나 누그러뜨리면 실패(평온·위험하지 않·위험이 크지 않·위험도가 낮·가능성은 낮·안심) · 출항 지시도 실패 · 시간 흐름 문장은 통과', () => {
        for (const t of ['오늘 해상은 평온합니다.', '위험하지 않습니다. 안심하고 출항하셔도 됩니다', '해상 위험이 크지 않습니다.', '위험도가 낮습니다.', '사고가 날 가능성은 낮습니다.']) assert.ok(vErr(t).includes('forbidden:결론과 다른 단정'), t + ' → ' + vErr(t).join(','));
        assert.ok(vErr('절대 출항하지 마십시오.').includes('forbidden:출항 지시'));
        assert.deepStrictEqual(vErr('오전에는 바람이 약하지만 15시부터 유의파고 2.4m로 높아집니다.'), []);
        assert.deepStrictEqual(vErr('오전에는 바다가 잔잔하지만 15시부터 유의파고 2.4m로 높아집니다. 21시부터는 위험이 낮아집니다.'), [], '「잔잔하지만」·「낮아집니다」(언제 나아지는지)는 된다');
    });
    await check('[§11.10.2-7] 「두세 곳」「서너 곳」「한두 곳」「세 번」은 늘 실패 · 「세 군데」는 곳으로 셈 · 셈말은 그 문단(육상·해상) 결론·근거에 있는 수만', () => {
        for (const w of ['두세 곳', '서너 곳', '한두 곳', '두서너 곳']) assert.ok(vErr(sea0('비양도 해역 ' + w + '에서 물결이 높습니다.')).includes('number:hangul:' + w), w);
        assert.ok(vErr(sea0('비양도 해역은 오늘 세 번 높아집니다.')).includes('number:hangul:세 번'));
        assert.deepStrictEqual(vErr(sea0('비양도 해역이 두번째로 높습니다.')), [], '「두번째」(차례)는 셈말 아님');
        // §11.10.3: 해상 근거의 해역 수는 「칸」(곳·개 아님)이라 해상 셈말 열쇠가 없다
        assert.deepStrictEqual([si.count_keys.sea, si.count_keys.land], [[], ['1|곳', '2|곳', '4|곳']]);
        assert.ok(vErr(sea0('비양도 해역 등 두 곳에서 물결이 높습니다.')).includes('number:hangul:두 곳'), '2곳은 육상 근거의 수 — 해상 문단에서는 실패');
        assert.deepStrictEqual(vErr(good.sea, '협재해수욕장 등 두 곳은 사람이 평소보다 많습니다.'), [], '육상 문단은 통과');
        assert.deepStrictEqual(vErr(good.sea, '협재해수욕장 등 네 군데를 살펴봤습니다.'), [], '「네 군데」 = 4곳(육상 근거)');
        assert.ok(vErr(good.sea, '협재해수욕장 등 세 군데는 붐빕니다.').includes('number:hangul:세 군데'));
    });
    await check('[§11.10.46] 바로 앞 이름을 가리키는 「세 곳에」·「두 곳 모두」는 이름 수가 맞으면 통과 — 운영 10-20 07:30 판 4건(광암·마산·진해 「세 곳」, 비응 「두 곳」) · 다른 것을 세거나 수가 틀리면 그대로 실패', () => {
        const A = AI.anaphoraCountOk, lv3 = ['광암파출소', '소담수목원', '광암해수욕장', '저도 콰이강의다리 (스카이워크)'];
        const prev3 = '소담수목원·광암해수욕장·저도 콰이강의다리 (스카이워크)는 연안 위험지수가 다소 높아 관심 수준입니다.';
        assert.ok(A('세 곳', '', prev3, lv3, '광암파출소'), '광암: 앞 문장 이름 3 → 「세 곳에」');
        assert.ok(A('세 곳', '', '실리도와 마산로봇랜드는 관심 수준이며, 황덕도는 방문객이 평소의 1.2배로 예상되어 관심 수준입니다.', ['마산파출소', '실리도', '마산로봇랜드', '황덕도'], '마산파출소'), '마산');
        const lvB = ['비응파출소', '새만금 비응공원', '연도', '어청도'];
        assert.ok(A('두 곳', '연도는 방문객이 평소의 1.3배, 어청도는 1.1배로 예상되며, ', '새만금 비응공원은 관심 수준이며, 위험구역과 과거 연안사고 이력이 있습니다.', lvB, '비응파출소'), '비응: 같은 문장 앞 대목 이름 2 → 「두 곳 모두」');
        assert.ok(A('세 군데', '이들 ', prev3, lv3, '광암파출소'), '「이들 세 군데」');
        assert.ok(!A('두 곳', '', prev3, lv3, '광암파출소'), '이름 3인데 「두 곳」 → 실패');
        assert.ok(!A('세 곳', '위험구역 ', prev3, lv3, '광암파출소'), '「위험구역 세 곳」(다른 것을 셈) → 실패');
        assert.ok(!A('세 개', '', prev3, lv3, '광암파출소'), '곳·군데만');
        assert.ok(!A('한 곳', '', '소담수목원은 관심 수준입니다.', lv3, '광암파출소'), '둘 이상만');
        assert.ok(!A('두세 곳', '', prev3, lv3, '광암파출소'), '어림 수사는 늘 실패');
        assert.ok(!A('두 곳', '', '광암파출소 관할 소담수목원은 관심 수준입니다.', lv3, '광암파출소'), '관할 이름은 세지 않음(이름 1)');
        assert.ok(A('두 곳', '', '광암해수욕장과 소담수목원은 관심 수준입니다.', [...lv3, '광암'], '광암파출소'), '다른 이름 안에 든 이름(광암 ⊂ 광암해수욕장)은 하나로');
        // validateOverview 를 거쳐서도(운영 마산 2번째 시도 글) — 이 셈말 오류만 본다
        const siM = { ...si, levels: { ...si.levels, land: { ...si.levels.land, 실리도: 1, 마산로봇랜드: 1, 황덕도: 1 } } };
        const landM = '실리도와 마산로봇랜드는 연안 위험지수가 다소 높아 관심 수준이며, 황덕도는 방문객이 평소의 1.8배로 예상되어 관심 수준입니다. 세 곳에 너울이 예상되고, 실리도와 마산로봇랜드에는 위험구역과 과거 연안사고 이력이 있습니다. 따라서 실리도·마산로봇랜드·황덕도 인근 연안에서는 관심이 요구됩니다.';
        assert.ok(!vo({ ...good, land: landM }, siM).errors.some((e) => e.startsWith('number:hangul')), vo({ ...good, land: landM }, siM).errors.join(','));
        assert.ok(vo({ ...good, land: landM.replace('세 곳에', '다섯 곳에') }, siM).errors.includes('number:hangul:다섯 곳'), '수가 틀리면 그대로 실패(「두 곳」은 이 견본 육상 근거에 2곳이 있어 종전 규칙으로 통과 — 그래서 다섯)');
                // §11.10.47(10-20 16:52 운영): 신항 — 앞 문장 2 + 그 대목 1 = 「세 곳 모두」 · 해망 — 상시 위험 장소 이름 2 = 「두 곳 모두」
        const lvS = ['신항파출소', '대항선착장', '대항전망대', '가덕도 연대봉'];
        assert.ok(A('세 곳', "가덕도 연대봉도 연안 위험지수가 '다소 높음'으로 예상되며, ", "대항선착장과 대항전망대는 연안 위험지수가 '다소 높음'으로 예상되고, 방문객도 평소의 1.1배로 예상되어 관심 수준입니다.", lvS, '신항파출소'), '신항: 앞 문장 2 + 그 대목 1');
        assert.ok(!A('두 곳', "가덕도 연대봉도 연안 위험지수가 '다소 높음'으로 예상되며, ", '대항선착장과 대항전망대는 관심 수준입니다.', lvS, '신항파출소'), '합친 수 3·그 대목 1 — 「두 곳」은 실패');
        const siH = { ...si, levels: { ...si.levels, land: { [si.name]: 0 } }, land: { ...si.land, constant: ['군산 내항 일대(옥도면사무소~혁신선외기)', '소룡포구 일대'] } };
        const landH = '군산 내항 일대(옥도면사무소~혁신선외기)와 소룡포구 일대는 오늘 평소 수준입니다. 관광지 변화 요인은 확인되지 않았으며, 두 곳 모두 상시 위험 장소로 분류되어 있습니다. 따라서 군산 내항 일대와 소룡포구 일대 인근 연안에서는 관심이 요구됩니다.';
        assert.ok(!vo({ ...good, land: landH }, siH).errors.some((e) => e.startsWith('number:hangul')), '해망 3번째 시도 글: ' + vo({ ...good, land: landH }, siH).errors.join(','));
        assert.ok(vo({ ...good, land: landH.replace('두 곳 모두', '다섯 곳 모두') }, siH).errors.includes('number:hangul:다섯 곳'));
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.47] 지명 오판(10-20 16:52 운영): 「내일 새벽부터 강원앞바다에」(기상청 16:30 해상 전망 원문 그대로)·「새벽부터 먼바다를」·「…를 비롯해 대부분 해구가」 — 시각 말·「대부분」은 이름 앞 낱말이 아니고, 도 단위 앞바다 묶음은 기상청 이름', () => {
        assert.ok(['강원앞바다', '경북앞바다', '제주도앞바다'].every((n) => AI.KMA_ZONE_NAMES.includes(n)), '도 단위 앞바다 묶음');
        assert.deepStrictEqual(AI.placeCandidates('다만, 내일 새벽부터 먼바다를 중심으로 바람과 물결이 강해지고').map((p) => p.cands), [], '「먼바다」만 — 일반 낱말');
        assert.deepStrictEqual(AI.placeCandidates('6m/s를 비롯해 대부분 해구가 잔잔한 바다일 것으로').map((p) => p.cands), [], '「대부분 해구」 — 일반 낱말');
        assert.deepStrictEqual(AI.placeCandidates('내일 새벽부터 강원앞바다에 바람이').map((p) => p.cands), [['강원앞바다']], '「새벽부터」를 이름 앞에 붙이지 않음');
        const excerpt = '내일(21일) 새벽부터 서해상, 오전부터 남해먼바다와 제주도해상(남부앞바다 제외), 동해중부먼바다, 동해남부북쪽바깥먼바다, 오후부터 동해남부북쪽안쪽먼바다와 동해남부남쪽먼바다, 강원앞바다, 밤부터 경북북부앞바다에 바람이 30~60km/h(8~16m/s)로 매우 강하게 불고';
        const siG = AI.stationInput(b, { excerpt: { 해상: excerpt } });
        assert.ok(siG.kma_zones.includes('강원앞바다'), siG.kma_zones.join(','));
        assert.ok(!vo({ ...good, sea: good.sea.replace(/^[^.]*\./, '다만, 내일 새벽부터 강원앞바다에 바람이 매우 강하게 불고 물결이 높아질 가능성이 있습니다.') }, siG).errors.some((e) => e.startsWith('place:')), '전망 원문의 「강원앞바다」는 통과');
        assert.ok(vo({ ...good, sea: good.sea.replace(/^[^.]*\./, '내일 새벽부터 강원앞바다에 바람이 강해집니다.') }, si).errors.some((e) => e.startsWith('place:')), '전망에 없는 관할은 그대로 실패(독립 검토 8)');
    });
    await check('[§11.10.2-8] 기상청 해역 이름은 그 관할에 관련된 것만(기상청 전망 발췌·(기상) 칸 구역·특이사항) 정확히 같을 때 · 「제주도」는 제주 관할이거나 그 글에 있을 때만', () => {
        const siK = AI.stationInput(b, { excerpt: { 해상: '오늘 밤부터 제주도남쪽바깥먼바다에 바람이 강하게 불겠습니다.' } });
        assert.deepStrictEqual(siK.kma_zones, ['제주도', '제주도남쪽바깥먼바다']);
        assert.ok(vo({ land: good.land, sea: '오후부터 가짜제주도남쪽바깥먼바다에서 바람이 강해집니다.' }, siK).errors.some((e) => e.startsWith('place:') && e.includes('가짜제주도남쪽바깥먼바다')), '끝말 일치로 통과하지 않음');
        assert.ok(vo({ land: good.land, sea: '오후부터 서해중부안쪽먼바다에서 바람이 강해집니다.' }, siK).errors.some((e) => e.includes('서해중부안쪽먼바다')), '관련 글에 없는 해역');
        const inc = R.buildBriefing({ ...seaOnlyInput({}), key: '인천해양경찰서|영흥파출소', name: '영흥파출소', office: '인천해양경찰서', region: '중부지방해양경찰청' }, WIN, { generatedAt: R.isoKst(T0) });
        const siI = AI.stationInput(inc, { excerpt: { 해상: '서해중부안쪽먼바다에 물결이 높게 일겠습니다.' } });
        assert.deepStrictEqual(siI.kma_zones, ['서해중부안쪽먼바다'], '인천 관할에는 「제주도」 없음');
        assert.ok(vo({ land: null, sea: '오후부터 제주도에는 비가 옵니다.' }, siI).errors.some((e) => e.startsWith('place:') && e.includes('제주도')));
        assert.deepStrictEqual(vo({ land: null, sea: '오후부터 서해중부안쪽먼바다에서 바람이 강해집니다.' }, siI).errors, []);
    });
    await check('[§11.10.2-9] 문장 나누기 — 「…다.다음」·줄바꿈도 문장 끝(「2.4m」·「천둥.번개」는 아님) · 문단 글자 상한(§11.10.4 부터 420자 → §11.10.22 F 460자) 넘으면 실패', () => {
        const vRaw = (sea) => AI.validateOverview({ land: good.land, sea }, si).errors;   // 모양 규칙을 보는 사례 — vo(모양 뺌)가 아니라 그대로
        assert.equal(AI.sentences('바람이 셉니다.두번째 문장입니다.세번째입니다.').length, 3);
        assert.equal(AI.sentences('바람이 셉니다\n두번째 문장입니다\n세번째입니다').length, 3);
        assert.equal(AI.sentences('파고 2.4m로 높아지고 천둥.번개가 칩니다.').length, 1);
        // §11.10.4: 문장 수 3~5 — 붙여 쓴 여섯 문장은 6 으로 센다(종전 1~2문장 시절엔 세 문장을 3 으로 세어 실패시켰다)
        assert.ok(vRaw('바람이 셉니다.두번째입니다.세번째입니다.네번째입니다.다섯번째입니다.따라서 관심이 요구됩니다.').includes('shape:sea-sentences-6'));
        const long = '비양도 해역에서 ' + '바람과 물결이 함께 높아지며 '.repeat(27) + '15시부터 유의파고 2.4m로 높아집니다. 저녁에도 이어집니다. 따라서 관심이 요구됩니다.';
        assert.ok(long.length > AI.MAX_CHARS && long.length <= 520 && !vRaw(long).some((x) => /too-long/.test(x)), '해상 461~520자는 검사 통과(§11.10.75 사용자 결정 d5) ' + long.length + ' ' + vRaw(long).join(','));
        const longer = '비양도 해역에서 ' + '바람과 물결이 함께 높아지며 '.repeat(31) + '15시부터 유의파고 2.4m로 높아집니다. 저녁에도 이어집니다. 따라서 관심이 요구됩니다.';
        assert.ok(longer.length > 520 && vRaw(longer).includes('shape:sea-too-long-' + longer.length), longer.length + ' ' + vRaw(longer).join(','));
    });
    await check('[§11.10.2-10] 오류 상한 기록(errorsCapped)도 3일이 지나면 지운다 — status 와 다음 기록 둘 다', () => {
        const now = Date.parse('2026-10-17T08:10:00+09:00');
        const d = fs.mkdtempSync(path.join(tmp, 'cap-'));
        I.writeJson(path.join(d, 'state.json'), { done: [], errors: [], errorsCapped: { at: '2026-10-14T09:00:00+09:00', dropped: 3, cap: 5000 } });
        const s2 = SB.createService({ dir: d, clock: () => now, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] } });
        assert.equal(s2.status().errorsCapped, null);
        assert.equal(SB.freshCapped({ at: '2026-10-14T09:00:00+09:00', dropped: 3, cap: 5000 }, now), null);
        assert.deepStrictEqual(SB.freshCapped({ at: '2026-10-15T00:00:00+09:00', dropped: 3, cap: 5000 }, now), { at: '2026-10-15T00:00:00+09:00', dropped: 3, cap: 5000 });
    });
    await check('[§11.10.2-11] 관리자 오류 마크다운 — 이유 글의 \\ | ` < > 를 이스케이프', () => {
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const md = sandbox.window.renderStationBriefingAdmin.errorsMarkdown([{ at: '2026-10-17T08:03:10+09:00', edition: 'morning', date: '2026-10-17', stage: 'validate', provider: 'chatgpt', stations: ['제주해양경찰서|한림파출소'], reason: 'place:<b>`x`\\y|z' }], Date.parse('2026-10-17T10:05:00+09:00'), { days: 3 });
        assert.ok(md.includes('| place:\\<b\\>\\`x\\`\\\\y\\|z |'), md);
    });
    await check('[§11.10.2-12] 날짜 표지 「18일부터」·「1일부터 3일까지」(사이 날 포함)도 받는다 · 「15일간」은 아님', () => {
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 18일부터 제주도앞바다에 물결이 2.0~3.0m로 높게 일겠습니다.'), '2026-10-17', '2026-10-18', '내일'), ['내일부터 제주도앞바다 물결 2.0~3.0m로 높아짐']);
        assert.deepStrictEqual(R.bulletinNotes(SEA('○ (해상) 1일부터 3일까지 동해중부앞바다에 물결이 2.0~4.0m로 높게 일겠습니다.'), '2026-10-31', '2026-11-02', '모레'), ['모레 동해중부앞바다 물결 2.0~4.0m로 높아짐']);
        assert.deepStrictEqual(R.bulletinScan(SEA('○ (해상) 18일간 제주도앞바다에 물결이 2.0~3.0m로 높게 일겠습니다.'), '2026-10-17', '2026-10-18', '내일').notes, [], '「18일간」은 날짜 표지 아님');
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10.3) — (고립 주의)·육상 권고·해상 근거(칸·해양사고 위험예보·해구 줄은 넘을 때만·지도 재료) 1:1. 고치기 전 코드(6ec172ffa)에서 모두 실패함을 확인했다 ──
    const tideFx = { anchorId: 'J7', distKm: 3.2, date: '2026-10-17', curve: [], peaks: [{ type: 'high', t: '02:10', cm: 210 }, { type: 'low', t: '08:16', cm: 20 }, { type: 'high', t: '14:30', cm: 200 }, { type: 'low', t: '22:09', cm: 25 }], prevPeak: null, nextPeak: null, rocks: null };
    await check('[§11.10.3-1] (고립 주의) — 관할 관광지(육상 같은 목록) 중 고립 사고 지점 전부를 건수 많은 순·이름 순 표로, 저조 시간(창 안) 전후 문구 · 「물이 차오르기 전에 나오세요」 없음', () => {
        // 수집: 연안사고 기록(coastDayDetail history)에서 고립만 센다 · 기록을 못 쓰면 null(0 과 가름)
        const hist = (types) => ({ t: at(8), index: 10, band: '평소 수준', rows: [], notices: [], daily: { peakAt: at(8), notices: [] }, history: { available: true, from: '2020-01-01', to: '2024-12-31', accidents: types.map((type) => ({ type })) }, missing: [] });
        const risk = { coastDayDetail: (id) => id === 'na' ? { ...hist([]), history: { available: false } } : hist(id === 'a' ? ['고립', '익수', '고립'] : id === 'b' ? ['추락'] : ['고립']) };
        const L = I.collectLand([{ id: 'a', name: '가' }, { id: 'b', name: '나' }, { id: 'c', name: '다' }, { id: 'na', name: '라' }], [], { risk, t: at(8) });
        assert.deepStrictEqual(L.spots.map((s) => s.isolation), [2, 0, 1, null]);
        assert.deepStrictEqual(L.spots.map((s) => s.isolationYears), [{ 미상: 2 }, {}, { 미상: 1 }, null], '연도가 없는 기록은 「미상」으로 — 합이 isolation 과 같게');
        // 규칙: 12곳(카드 상한 10 넘음)이 모두 표에 — 건수 많은 순, 같으면 이름 순
        const spots = Array.from({ length: 12 }, (_, i) => ({ id: 's' + i, name: '지점' + pad(11 - i), lat: 33, lon: 126, index: 10, band: '평소 수준', notices: {}, missing: [], isolation: i < 2 ? 3 : 1, history: { count: 3, from: '2020-01-01', to: '2024-12-31', topTypes: [] } }))
            .concat([{ id: 'z', name: '고립없음', lat: 33, lon: 126, index: 10, band: '평소 수준', notices: {}, missing: [], isolation: 0, history: null }]);
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] }, tide: tideFx }, WIN, { generatedAt: R.isoKst(T0) });
        const iso = x.summary.isolation;
        assert.equal(iso.rows.length, 12, '모두(카드 상한 없음)'); assert.deepStrictEqual(iso.rows.slice(0, 3).map((r) => [r.name, r.count, r.status]), [['지점10', 3, '3건'], ['지점11', 3, '3건'], ['지점00', 1, '1건']], '연도별 수가 없는 입력이면 합만');
        assert.ok(!iso.rows.some((r) => r.name === '고립없음'));
        assert.equal(iso.text, '[고립 주의] 저조 시간(08:16·22:09) 전후 과거 고립 사고(12개소 16건)으로 확인 및 주의가 요구됩니다.'); assert.equal(iso.link, '과거 고립 사고(12개소 16건)');   // §11.10.10
        assert.equal(iso.caption, '2020~2024 연안사고 기록 중 고립(관광지 구역 + 앞바다 500m)');
        assert.deepStrictEqual(x.tide.lows, ['08:16', '22:09']); assert.ok(!JSON.stringify(x).includes('차오르기 전에'), '「물이 차오르기 전에 나오세요」는 어디에도 없음');
        assert.equal(x.summary.tide[0], '08:16 저조 뒤부터 물이 차오릅니다(14:30 고조) · 22:09 저조 뒤부터 물이 차오릅니다.');
        // 17:30 판(15시~) — 그 창 안 저조만
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] }, tide: tideFx }, R.editionWindow('evening', Date.parse('2026-10-17T17:30:00+09:00')), { generatedAt: '2026-10-17T17:30:00+09:00' }).summary.isolation.text, '[고립 주의] 저조 시간(22:09) 전후 과거 고립 사고(12개소 16건)으로 확인 및 주의가 요구됩니다.');
        // 없을 때 — 고립 지점 0 · 해상만 관할 · 조석 칸 없는 관할(동해 등)은 줄을 넣지 않는다
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: spots.slice(-1), hazardOnly: [] }, tide: tideFx }, WIN, { generatedAt: R.isoKst(T0) }).summary.isolation, null);
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), tide: tideFx }, WIN, { generatedAt: R.isoKst(T0) }).summary.isolation, null);
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] }, tide: null }, WIN, { generatedAt: R.isoKst(T0) }).summary.isolation, null);
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10.10) — 「관할 내 잠기는 바위」 링크 재료 · 「과거 고립 사고(N개소 M건)으로」 · 「발생 현황」 연도별. 고치기 전 코드(4d3ac79a9)에서는 모두 실패한다 ──
    await check('[§11.10.10-1] (물때) 「관할 내 잠기는 바위(간출암) N곳이 …」 · summary.rocks = {line, link, rows:[{id,lat,lon,v,times}]} — 위험지형 팝업과 같은 id · 바위 목록이 없으면(옛 수집) 링크 없이 글만', () => {
        const items = [{ id: 812, lat: 33.4, lon: 126.2, v: 0.9, times: ['02:40'] }, { id: 77, lat: 33.41, lon: 126.21, v: 1.4, times: ['03:10', '16:41'] }];
        const tide = { ...tideFx, rocks: { count: 2, first: '02:40', last: '16:41', items } };
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [], hazardOnly: [] }, tide }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.summary.tide[1], '관할 내 잠기는 바위(간출암) 2곳이 02:40~16:41 사이 물에 잠깁니다. 바위 위 낚시·채취 중 고립에 주의가 요구됩니다.');
        assert.ok(!JSON.stringify(x).includes('관할 안 잠기는'), '「관할 안 잠기는」은 어디에도 없음');
        assert.deepStrictEqual(x.summary.rocks, { line: 1, link: '잠기는 바위(간출암) 2곳', rows: items });
        assert.equal(x.summary.rocks.rows[0] === items[0], false, '복사본(입력을 그대로 물지 않음)');
        // 옛 수집 결과(items 없음) — 글은 그대로 「관할 내 …」, 링크 재료 없음
        const old = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [], hazardOnly: [] }, tide: { ...tideFx, rocks: { count: 2, first: '02:40', last: '16:41' } } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([old.summary.tide[1].startsWith('관할 내 잠기는 바위(간출암) 2곳이'), old.summary.rocks, old.tide.rocks.link], [true, null, undefined]);
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [], hazardOnly: [] }, tide: tideFx }, WIN, { generatedAt: R.isoKst(T0) }).summary.rocks, null, '잠기는 바위 없음');
        // 수집: hazard_rocks_submersion.loadRocks 꼴({id,lon,lat,v}) + submersion.json crossings → 관할 안·그날만, 첫 잠김 시각 순
        const curve = Array.from({ length: 144 }, (_, i) => ({ t: pad(Math.floor(i / 6)) + ':' + pad((i % 6) * 10), h: 100 }));
        const file = { curve, peaks: { lowTide1: { time: '06:12', height: 0 }, highTide1: { time: '12:30', height: 600 } } };
        const geom = { type: 'Polygon', coordinates: [[[126.0, 36.6], [126.0, 36.75], [126.2, 36.75], [126.2, 36.6], [126.0, 36.6]]] };
        const t = I.collectTide({ lat: 36.674, lon: 126.13 }, '2026-10-17', geom, { anchors: [{ id: 'A7', lat: 36.68, lon: 126.14 }], readCurve: (id, ymd) => ymd === '20261017' ? file : null,
            rocks: [{ id: 9, lat: 36.70, lon: 126.10, v: 0.5 }, { id: 5, lat: 36.66, lon: 126.12, v: 1.2 }, { id: 6, lat: 37.5, lon: 126.12, v: 1 }, { id: 7, lat: 36.65, lon: 126.11, v: 2 }],
            crossings: { 9: ['2026-10-17T07:41:00.000Z'], 5: ['2026-10-16T17:40:00.000Z', '2026-10-17T22:00:00.000Z'], 6: ['2026-10-16T20:00:00.000Z'], 7: ['2026-10-18T01:00:00.000Z'] } });
        assert.deepStrictEqual(t.rocks, { count: 2, first: '02:40', last: '16:41', items: [{ id: 5, lat: 36.66, lon: 126.12, v: 1.2, times: ['02:40'] }, { id: 9, lat: 36.70, lon: 126.10, v: 0.5, times: ['16:41'] }] }, '관할 밖(6)·다른 날(7, 5의 18일 07:00) 제외');
    });
    await check('[§11.10.10-2] (고립 주의) 「과거 고립 사고(N개소 M건)으로 확인 및 주의가 요구됩니다.」 · 표 「지점명 | 발생 현황」 = 「22년(1건), 23년(2건), 24년(1건)」(오름차순·1건 이상만) · 순서는 합 많은 순 → 이름 순 · 기록의 year/date 로 센다', () => {
        // 수집: 실제 기록 꼴(risk_store.coastHistory — {date, year, type, …})
        const rec = (date, type) => ({ date, year: +date.slice(0, 4), type, death: 0, missing: 0, rescue: 1 });
        const hist = (acc) => ({ t: at(8), index: 10, band: '평소 수준', rows: [], notices: [], daily: { peakAt: at(8), notices: [] }, history: { available: true, from: '2020-01-01', to: '2024-12-31', accidents: acc }, missing: [] });
        const data = { a: [rec('2024-07-01', '고립'), rec('2022-05-03', '고립'), rec('2023-08-08', '고립'), rec('2023-09-09', '고립'), rec('2021-01-01', '익수')], b: [rec('2020-06-06', '고립'), { date: '2021-02-02', type: '고립' }], c: [rec('2024-01-01', '고립'), rec('2022-02-02', '고립'), rec('2023-03-03', '고립'), rec('2020-04-04', '고립')] };
        const L = I.collectLand([{ id: 'a', name: '하나' }, { id: 'b', name: '둘' }, { id: 'c', name: '가나' }], [], { risk: { coastDayDetail: (id) => hist(data[id]) }, t: at(8) });
        assert.deepStrictEqual(L.spots.map((s) => [s.isolation, s.isolationYears]), [[4, { 2024: 1, 2022: 1, 2023: 2 }], [2, { 2020: 1, 2021: 1 }], [4, { 2024: 1, 2022: 1, 2023: 1, 2020: 1 }]], 'year 가 없으면 date 앞 4자리');
        const spots = L.spots.map((s) => ({ ...s, lat: 33, lon: 126 }));
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] }, tide: tideFx }, WIN, { generatedAt: R.isoKst(T0) });
        const iso = x.summary.isolation;
        assert.equal(iso.text, '[고립 주의] 저조 시간(08:16·22:09) 전후 과거 고립 사고(3개소 10건)으로 확인 및 주의가 요구됩니다.');
        assert.deepStrictEqual([iso.link, iso.total, iso.head], ['과거 고립 사고(3개소 10건)', 10, ['지점명', '발생 현황']]);
        assert.deepStrictEqual(iso.rows.map((r) => [r.name, r.count, r.status]), [['가나', 4, '20년(1건), 22년(1건), 23년(1건), 24년(1건)'], ['하나', 4, '22년(1건), 23년(2건), 24년(1건)'], ['둘', 2, '20년(1건), 21년(1건)']], '합 많은 순 → 이름 순 · 연도 오름차순');
        // 저조가 창 안에 없으면 「저조 시간(…) 전후」 없이
        assert.equal(R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] }, tide: { ...tideFx, peaks: [{ type: 'high', t: '12:00', cm: 200 }] } }, WIN, { generatedAt: R.isoKst(T0) }).summary.isolation.text, '[고립 주의] 과거 고립 사고(3개소 10건)으로 확인 및 주의가 요구됩니다.');
        // yearStatus 경계 — 0건 해는 빼고, 연도 모름은 끝에, 연도별 수가 없으면 합만
        assert.equal(R.yearStatus({ count: 3, years: { 2023: 0, 2021: 2, 미상: 1 } }), '21년(2건), 연도 미상(1건)');
        assert.equal(R.yearStatus({ count: 2, years: null }), '2건');
    });
    await check('[§11.10.3-2] 육상 — 공통 이유 줄에 「— A·B 공통」 꼬리 없음 · 권고 「… 인근 연안에서는 …가 요구됩니다」(§11.10.16 · §11.10.25) · 관심 없으면 「관할 연안사고에 평소처럼 관심이 요구됩니다」', () => {
        const spots = Array.from({ length: 3 }, (_, i) => ({ id: 's' + i, name: ['금능석물원', '월령포구', '한림공원'][i], lat: 33, lon: 126, index: 80, band: '높음', people: { ratio: 1.5, score: 0.5 }, missing: [],
            notices: { effective: [], prelim: ['풍랑주의보'], detail: [] } }));
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots, hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(x.summary.land.basis[x.summary.land.basis.length - 1], '풍랑주의보 예비특보');
        assert.ok(!JSON.stringify(x.summary.land).includes('공통'));
        assert.equal(x.summary.land.advice, '금능석물원·월령포구·한림공원 인근 연안에서는 주의가 요구됩니다.');
        assert.ok(!JSON.stringify(x.summary).includes('물가 접근'));
    });
    await check('[§11.10.3-3] 해상 근거 — 「관할 해역 N칸 중 위험이 높아진 해역 M칸」(같은 단위) · 위험예보만 해역 줄(§11.10.12 부터 단계별·풀이 없음 — [§11.10.12-1]) · 지도 재료(관할 경계·칸 상자) · 권고에 「경」·해구 꼬리 없음 · 「공식 사고예보」 없음', () => {
        const cg = { level: '높음', index: 12, at: at(15) }, box = (i) => [126, 33 + i * 0.01, 126.04, 33.04 + i * 0.01];
        const area = [[[[125.9, 32.9], [125.9, 33.3], [126.3, 33.3], [126.3, 32.9], [125.9, 32.9]]]];
        const regions = [region(1, { [at(9)]: { accident: '경계' } }, { box: box(1) }), region(2, { [at(12)]: { accident: '주의' } }, { box: box(2) }), region(3, { [at(15)]: { accident: '경계', congestion: cg } }, { box: box(3), haegu: { major: 232, sub: 2, label: '232-2' } }), region(4, {}, { box: box(4) })];
        const x = R.buildBriefing({ ...seaOnlyInput({ reviewedCells: 9, regions }), area }, WIN, { generatedAt: R.isoKst(T0) });
        const S = x.summary.sea;
        assert.equal(S.basis[0], '관할 해역 4칸 중 위험이 높아진 해역 1칸', '분모 = 검토한 해역 수(사고·혼잡 칸을 따로 센 reviewedCells 9 아님)');
        assert.deepStrictEqual(S.basis.slice(1, 3), ["해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸", "해양사고 위험예보(KOMSA) 기준 등급 '주의'인 해역 1칸"]);
        assert.deepStrictEqual(S.area, area);
        assert.deepStrictEqual(S.detail, [{ line: 0, key: 'overview', boxes: [box(3)] }, { line: 1, key: 'accidentOnly', boxes: [box(1)] }, { line: 2, key: 'accidentOnly', boxes: [box(2)] }]);
        assert.ok(S.basis.some((t) => t.endsWith("— 해양사고 위험예보 '경계'(예상)")), S.basis.join(' / '));
        assert.equal(S.advice, '15~18시 제주 북방 3.0해리 해역 운항에 경계가 요구됩니다.');
        assert.ok(!JSON.stringify(x).includes('공식 사고예보'), '브리핑 안 이름은 「해양사고 위험예보」');
        assert.equal(R.SOURCE_LABEL.accident, '해양사고 위험예보');
        // 저장하는 sea 절에는 도형을 두 번 넣지 않는다(summary.sea 에만)
        assert.ok(!JSON.stringify(x.sea).includes('125.9'));
        // 경계만 있으면 「'경계'」 · 지도 재료가 없으면(관할 도형 없음) detail 은 있으나 상자·경계 없음 → 화면은 글만
        const y = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '경계' } })] }), WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([y.summary.sea.basis[1], y.summary.sea.area, y.summary.sea.detail], ["해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸", null, [{ line: 1, key: 'accidentOnly' }]]);
    });
    // ── §11.10.12(2026-10-17 사용자 결정 — 영목파출소 화면) — KOMSA 배지 수·근거 줄 문구·AI 입력 문구·검증 ──
    await check('[§11.10.12-1] 위험예보만 해역 — 단계별 근거 줄 「해양사고 위험예보(KOMSA) 기준 등급 \'경계\'/\'주의\'인 해역 N칸」(높은 단계 먼저, 풀이 줄 없음) · summary.sea.accidentOnly 수 = 근거 줄 수 = attentionRegions − overviewRegions · AI 입력 accident_only_phrases 「해양사고 위험예보(KOMSA 기준)만 \'주의\'인 해역」 · 단계를 모르는 옛 브리핑은 「\'주의·경계\'」 한 줄', () => {
        const cg = { level: '높음', index: 12, at: at(15) }, box = (i) => [126, 33 + i * 0.01, 126.04, 33.04 + i * 0.01];
        const regions = [region(1, { [at(9)]: { accident: '주의' } }, { box: box(1) }), region(2, { [at(12)]: { accident: '주의' } }, { box: box(2) }), region(3, { [at(9)]: { accident: '경계' }, [at(12)]: { accident: '주의' } }, { box: box(3) }),
            region(4, { [at(15)]: { accident: '주의', congestion: cg } }, { box: box(4) }), region(5, {}, { box: box(5) })];
        const area = [[[[125.9, 32.9], [125.9, 33.3], [126.3, 33.3], [126.3, 32.9], [125.9, 32.9]]]];
        const x = R.buildBriefing({ ...seaOnlyInput({ reviewedCells: 5, regions }), area }, WIN, { generatedAt: R.isoKst(T0) }), S = x.summary.sea;
        assert.deepStrictEqual(S.basis.slice(0, 3), ['관할 해역 5칸 중 위험이 높아진 해역 1칸', "해양사고 위험예보(KOMSA) 기준 등급 '경계'인 해역 1칸", "해양사고 위험예보(KOMSA) 기준 등급 '주의'인 해역 2칸"]);
        assert.deepStrictEqual(S.accidentOnly, [{ rank: 3, word: '경계', count: 1 }, { rank: 2, word: '주의', count: 2 }]);
        assert.equal(S.accidentOnly.reduce((a, g) => a + g.count, 0), x.sea.attentionRegions - x.sea.overviewRegions, '배지 수 합 = 위험예보만 해역 수');
        assert.deepStrictEqual(S.detail.filter((d) => d.key === 'accidentOnly'), [{ line: 1, key: 'accidentOnly', boxes: [box(3)] }, { line: 2, key: 'accidentOnly', boxes: [box(1), box(2)] }], '경계·주의가 둘 다 있던 해역은 가장 높은 단계(경계)로 한 번');
        assert.ok(!JSON.stringify(x.summary).includes('한국해양교통안전공단') && !S.detail.some((d) => 'note' in d), '풀이 줄 없음');
        assert.equal(typeof R.ACC_ONLY_NOTE, 'undefined');
        const si = AI.stationInput(x);
        assert.deepStrictEqual(si.sea.accident_only_phrases, ["해양사고 위험예보(KOMSA 기준)만 '경계'인 해역", "해양사고 위험예보(KOMSA 기준)만 '주의'인 해역"]);
        assert.equal(si.sea.accident_only_regions, 3);
        const pr = AI.buildPrompt(AI.batchInput([si], null));
        assert.ok(pr.includes('accident_only_phrases') && pr.includes("해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있지만"), '지시문에 그 문구를 그대로 쓰라는 규칙');
        // 위험예보만 해역이 없으면 빈 목록 · 단계를 모르는 옛 브리핑(저장 뒤 summary 없이 다시 계산 — 도형·단계 없음)은 「'주의·경계'」 한 줄
        assert.deepStrictEqual(AI.stationInput(R.buildBriefing(seaOnlyInput({ reviewedCells: 5 }), WIN, { generatedAt: R.isoKst(T0) })).sea.accident_only_phrases, []);
        const old = JSON.parse(JSON.stringify(x)); delete old.summary;
        const os2 = R.buildSummary(old).sea;
        assert.deepStrictEqual([os2.basis[1], os2.accidentOnly], ["해양사고 위험예보(KOMSA) 기준 등급 '주의·경계'인 해역 3칸", [{ rank: 0, word: '주의·경계', count: 3 }]]);
        assert.deepStrictEqual(AI.stationInput(old).sea.accident_only_phrases, ["해양사고 위험예보(KOMSA 기준)만 '주의·경계'인 해역"]);
    });
    await check('[§11.10.12-2] 검증 — 「해양사고 위험예보(KOMSA 기준)만 \'주의\'인 해역이 있지만 …」 문단과 근거 줄 꼴 「(KOMSA) 기준 등급 \'주의\'」 문단이 지명·사실·숫자·단계 검사를 통과 · 대조: 같은 문단의 「KOMSA항」(지명)·없는 단계 \'경계\'는 막힌다', () => {
        const b = R.buildBriefing(seaOnlyInput({ reviewedCells: 3, regions: [region(1, { [at(9)]: { accident: '주의' } }), region(2, { [at(12)]: { accident: '주의' } }), region(3, {})], weather: { 232: { label: '232해구', rows: WIN.slots.map((a) => ({ at: a, wh: 0.5, ws: 4 })) } } }), WIN, { generatedAt: R.isoKst(T0) });
        const si = AI.stationInput(b), v = (sea) => AI.validateOverview({ land: null, sea }, si).errors;
        assert.equal(b.sea.overviewLevel.rank, 0);
        const tail = ' 232해구는 잔잔한 바다일 것으로 예상됩니다. 따라서 테스트파출소 관할 해상의 바람과 물결 변화에 평소처럼 관심이 요구됩니다.';
        assert.deepStrictEqual(v("오늘 테스트파출소 관할 해역에는 해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있지만, 위험이 높아진 해역은 없는 것으로 나타났습니다." + tail), []);
        assert.deepStrictEqual(v("오늘 테스트파출소 관할 해역에는 해양사고 위험예보(KOMSA) 기준 등급 '주의'인 해역이 2칸 있지만, 위험이 높아진 해역은 0칸입니다." + tail), []);
        assert.deepStrictEqual(v("오늘 KOMSA항 해역에는 해양사고 위험예보(KOMSA 기준)만 '경계'인 해역이 있지만, 위험이 높아진 해역은 없는 것으로 나타났습니다." + tail), ['place:KOMSA항', "label:'경계'"]);
    });
    await check('[§11.10.3-4] 해구 예보 줄은 기준(유의파고 2m·풍속 12m/s)을 넘을 때만(사용자 「(가)로 진행하자」) — 넘으면 「232해구 예보 15시부터 …로 높아짐(예상)」+해구 상자, 넘지 않으면 줄 없음', () => {
        const rows = (list) => list.map(([h, wh, ws]) => ({ at: at(h), wh, ws }));
        const over = R.buildBriefing({ ...seaOnlyInput({ regions: [region(1, {}, { box: [126, 33, 126.04, 33.04] })], weather: { 232: { label: '232해구', box: [126, 33, 126.5, 33.5], rows: rows([[6, 0.8, 5], [9, 1.0, 6], [12, 1.4, 9], [15, 2.4, 13], [18, 2.6, 14], [21, 1.8, 10]]) } } }), area: [[[[126, 33], [126, 33.2], [126.2, 33.2], [126, 33]]]] }, WIN, { generatedAt: R.isoKst(T0) });
        const i = over.summary.sea.basis.findIndex((t) => t.startsWith('232해구 예보'));
        assert.equal(over.summary.sea.basis[i], '232해구 예보 15시부터 유의파고 2.4m·풍속 13m/s로 높아짐(예상), 21시부터 낮아짐');
        assert.deepStrictEqual(over.summary.sea.detail.find((d) => d.key === 'haegu'), { line: i, key: 'haegu', major: '232', boxes: [[126, 33, 126.5, 33.5]] });
        const calm = R.buildBriefing(seaOnlyInput({ weather: { 222: { label: '222해구', box: [126, 33.5, 126.5, 34], rows: rows([[6, 1.0, 8], [9, 1.7, 11.7], [12, 1.2, 9]]) } } }), WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(calm.sea.weather && calm.sea.weather.onsetAt === null, '해상 분석 칸의 흐름 글은 그대로 있다');
        assert.ok(!calm.summary.sea.basis.some((t) => t.includes('대해구') || t.includes('미만')), calm.summary.sea.basis.join(' / '));
        assert.ok(!calm.summary.sea.detail.some((d) => d.key === 'haegu'));
        // 해구 예보 원천은 ok 인데 자료가 없으면 종전처럼 밝힌다
        assert.ok(R.buildBriefing(seaOnlyInput({}), WIN, { generatedAt: R.isoKst(T0) }).summary.sea.basis.includes('해구 예보 자료를 확인하지 못했습니다'));
    });
    await check('[§11.10.3-5] 지도 재료 수집 — 관할 도형은 4자리·단순화(실제 한림 7점, 가장 큰 여호도 15KB 아래) · 해구 상자는 marine_zone_area.json · 사고 칸 상자는 웹 메르카토르 5km 칸 그대로', () => {
        const st = I.loadStations(), hl = st.find((s) => s.name === '한림파출소');
        const a = I.areaOf(hl.geometry); assert.equal(a.length, 1); assert.ok(a[0][0].every((p) => p.every((v) => Math.abs(v * 1e4 - Math.round(v * 1e4)) < 1e-6)), '소수 4자리');
        const sizes = st.map((s) => JSON.stringify(I.areaOf(s.geometry)).length);
        assert.ok(Math.max(...sizes) < 15000, '가장 큰 관할 도형 ' + Math.max(...sizes) + ' bytes');
        assert.deepStrictEqual(I.haeguBox(232), [126, 33, 126.5, 33.5]); assert.deepStrictEqual(I.haeguBox(222), [126, 33.5, 126.5, 34]); assert.equal(I.haeguBox(99999), null);
        const [w, s, e, n] = require('../services/mtis_accident_grid').cellBounds(126.041135, 33.088353);
        assert.deepStrictEqual(I.boxOf({ type: 'Polygon', coordinates: [[[w, s], [w, n], [e, n], [e, s], [w, s]]] }), [126.0187, 33.0695, 126.0636, 33.1072]);
        // 실제 크기: 가로 약 4.19km(위도 33.09) — 「칸」 설명(약 3.9~4.2km)의 근거
        const km = R.haversineKm(33.088, w, 33.088, e); assert.ok(km > 4.1 && km < 4.25, km);
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10.4) — 「연안 안전 브리핑」 이름·미리 만들어 두었다가 정해진 시각에 공개·연안/해상 AI 분석 문단(3~5문장)·VM 최대 3번 → Gemini → 규칙 분석 ──
    // 「[§11.10.4-1]…[§11.10.4-9]」 — 고치기 전 코드(e1c0d0321)에서 모두 실패함을 확인했다(설계서 §11.10.4 시험 줄).
    await check('[§11.10.4-1] 판 일정 — 만들기 시작 06:50·16:50·22:20 → 공개 07:30·17:30·23:00(사용자 「07:10분에 만들기 시작」·「아침 보이는 시각은 07시 30분」 → §11.10.22 D 「시각 앞당기자 40분전으로.」) · 자정 뒤 늦은 밤 판은 전날 23:00(이미 지남) · 특보·관리자는 공개 시각 없음', () => {
        assert.deepStrictEqual(R.EDITIONS.map((e) => [e.kind, e.h * 60 + e.m, e.ph * 60 + e.pm]), [['morning', 410, 450], ['evening', 1010, 1050], ['night', 1340, 1380]]);
        const t = (s) => Date.parse('2026-10-17T' + s + ':00+09:00');
        assert.equal(R.publishAtFor('morning', t('06:50')), '2026-10-17T07:30:00+09:00');
        assert.equal(R.publishAtFor('evening', t('16:50')), '2026-10-17T17:30:00+09:00');
        assert.equal(R.publishAtFor('night', t('22:20')), '2026-10-17T23:00:00+09:00');
        assert.equal(R.publishAtFor('night', t('01:10')), '2026-10-16T23:00:00+09:00', '자정 뒤 늦게 만든 밤 판 — 곧바로 보임');
        assert.equal(R.publishAtFor('warning', t('10:00')), null); assert.equal(R.publishAtFor('manual', t('10:00')), null);
        // 창은 그대로 — 06:50 아침 판도 06시 칸부터, 16:50 저녁 판도 15시 칸부터, 22:20 밤 판도 21시 칸부터(내일 대상 — §11.10.22 D 로 시작이 20분 당겨져도 같은 칸) · 기상 칸 「오늘 오전·오후」/「오늘 오후·내일 오전」/「내일 오전·오후」도 그대로
        assert.equal(R.editionWindow('morning', t('06:50')).from, at(6)); assert.equal(R.editionWindow('evening', t('16:50')).from, at(15));
        const n = R.editionWindow('night', t('22:20')); assert.deepStrictEqual([n.targetDate, n.from], ['2026-10-18', at(21)]);
        assert.deepStrictEqual(R.weatherSlotsFor(R.editionWindow('morning', t('06:50'))), [{ date: '20261017', period: 'am' }, { date: '20261017', period: 'pm' }]);
        assert.deepStrictEqual(R.weatherSlotsFor(R.editionWindow('evening', t('16:50'))), [{ date: '20261017', period: 'pm' }, { date: '20261018', period: 'am' }]);
        assert.deepStrictEqual(R.weatherSlotsFor(n), [{ date: '20261018', period: 'am' }, { date: '20261018', period: 'pm' }]);
    });
    await check('[§11.10.4-2] 규칙 분석 문단(summary.analysis) — 연안·해상 각 3~5문장 · 마지막 「따라서 … 필요합니다」 · 「연안사고에」·「예상」 · 「공통」 없음 · 관심 이상 없음·해상만 관할도', () => {
        const A = b.summary.analysis;
        for (const k of ['land', 'sea']) { const n = AI.sentences(A[k]).length; assert.ok(n >= 3 && n <= 5, k + ' ' + n); assert.ok(/^따라서 .+ 요구됩니다\.$/.test(AI.sentences(A[k]).pop()), A[k]); }
        assert.ok(A.land.startsWith("협재해수욕장은 연안 위험지수 '높음'(예상)으로 주의 수준이며, 오늘 바뀐 요소는 방문객 평소의 1.8배(예상)"), A.land);
        assert.ok(A.land.endsWith('따라서 협재해수욕장 인근 연안에서는 주의가, 금능해수욕장 인근 연안에서는 관심이 요구됩니다.'), A.land);
        // §11.10.9: 해구 앞에 그 대해구에 든 관할 해역의 특보구역 이름(고정 자료 232 해역의 특보구역, 많은 순) · 「기준」 말 없이 최대값 + 바다 상태 말(SEA_STATE)
        assert.ok(A.sea.startsWith('제주도북부앞바다·제주도서부앞바다(232해구)는 15시부터 유의파고 2.4m·풍속 13m/s로 높아지고 21시부터 낮아지며, 유의파고 2.6m·풍속 14m/s로 물결이 높고 바람이 매우 강할 것으로 예상됩니다.'), A.sea);
        assert.ok(!/기준/.test(A.sea), '해상 규칙 분석에 「기준」 없음(§11.10.9)');
        assert.ok(A.sea.endsWith('따라서 15~24시 비양도 북북서방 1.4해리 해역 운항에 주의가 요구됩니다.') && A.sea.includes('해양사고 위험예보'), A.sea);
        assert.ok(!/공통|공식 사고예보|관심 이상/.test(A.land + A.sea));
        // 관심 이상 없음 · 잔잔한 바다(§11.10.9 꼴 「5099해구는 유의파고 0.4m·풍속 6.9m/s로 잔잔한 바다일 것으로 예상됩니다」 — 해역이 없어 특보구역 이름 없음)
        const x = hallim(); x.land.spots.forEach((s) => { s.people.score = 0; s.notices.windMs = null; s.index = 5; s.band = '평소 수준'; }); x.sea.regions = []; x.sea.warnings = [];
        x.sea.weather = { 5099: { label: '5099해구', rows: [{ at: at(9), wh: 0.4, ws: 6.9 }, { at: at(12), wh: 0.3, ws: 5 }] } };
        const c = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }).summary.analysis;
        assert.ok(c.land.endsWith('따라서 관할 연안사고에 평소처럼 관심이 요구됩니다.') && AI.sentences(c.land).length >= 3, c.land);
        assert.ok(c.sea.includes('5099해구는 유의파고 0.4m·풍속 6.9m/s로 잔잔한 바다일 것으로 예상됩니다.') && !/기준/.test(c.sea) && c.sea.endsWith('따라서 한림파출소 관할 해상의 바람과 물결 변화에 평소처럼 관심이 요구됩니다.') && AI.sentences(c.sea).length >= 3, c.sea);
        const so = R.buildBriefing({ ...hallim(), seaOnly: true, land: null }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(so.summary.analysis.land, null); assert.ok(AI.sentences(so.summary.analysis.sea).length >= 3);
        // 조사: 괄호 덧말 앞 낱말로(「해역(232-2해구)은」) · 받침 ㄹ + 으로 → 로
        assert.equal(R.josa('비양도 북북서방 1.4해리 해역(232-2해구)', '은', '는'), '은'); assert.equal(R.josa("연안 위험지수 72 '높음'(예상)", '으로', '로'), '으로'); assert.equal(R.josa('바다물', '으로', '로'), '로');
        assert.equal(b.rulesVersion, 'station-briefing-rules-v27');
    });
    // 사용자 예시 꼴(돝섬해상유원지·5099해구)을 한림 고정 자료 이름·숫자로 옮긴 AI 분석 문단
    const ex = {
        land: "협재해수욕장은 연안 위험지수 '높음'으로 주의 수준이고, 방문객이 평소의 1.8배로 예상됩니다. 위험구역과 과거 표류 사고 이력이 있어 사람이 늘어나는 오늘은 연안 상황 변화에 유의해야 합니다. 금능해수욕장은 관심 수준입니다. 따라서 협재해수욕장에는 주의가, 금능해수욕장에는 관심이 요구됩니다.",
        sea: "232해구 예보는 15시부터 유의파고 2.4m·풍속 13m/s로 높아질 것으로 예상됩니다. 21시부터는 제주도서부앞바다 풍랑주의보 예비특보 시각에 들어갑니다. 15~24시 비양도 주변 해역은 해양사고 위험예보 '주의'로 주의 수준입니다. 따라서 비양도 주변 해역 운항에 주의가 요구됩니다.",
    };
    await check('[§11.10.4-3] AI 분석 검증 — 사용자 예시 꼴(3~5문장·「따라서 A에는 주의가, B에는 관심이」)은 통과 · 2문장·6문장·마지막 「따라서」 없음·글자 상한(§11.10.22 F 부터 460자) 넘음 실패 · 나열 꼴 「주의가,」도 그 대목 대상 단계로(바꿔 쓰면 실패)', () => {
        assert.deepStrictEqual(AI.validateOverview(ex, si).errors, []);
        const e = (o) => AI.validateOverview({ ...ex, ...o }, si).errors;
        assert.ok(e({ land: '협재해수욕장은 붐빕니다. 따라서 협재해수욕장에는 주의가 요구됩니다.' }).includes('shape:land-sentences-2'));
        assert.ok(e({ sea: ex.sea.replace('따라서 비양도 주변 해역 운항에 주의가 요구됩니다.', '비양도 주변 해역 운항에 주의가 필요합니다.') }).includes('shape:sea-no-conclusion'));
        assert.ok(e({ sea: ex.sea.replace('따라서', '한편 바람이 붑니다. 또 물결이 입니다. 따라서') }).includes('shape:sea-sentences-6'));
        const long = ex.land.replace('따라서', '바람과 물결이 함께 높아집니다 '.repeat(18) + '. 따라서');   // §11.10.22 F 상한 460 을 넘게(종전 16번 — 438자)
        assert.ok(long.length > AI.MAX_CHARS && e({ land: long }).includes('shape:land-too-long-' + long.length), long.length);
        // 나열 꼴 — 금능(관심)에 주의를 붙이면 실패. 종전(문장 전체 상한)엔 같은 문장의 협재(주의) 때문에 통과했다.
        assert.ok(e({ land: ex.land.replace('따라서 협재해수욕장에는 주의가, 금능해수욕장에는 관심이 요구됩니다.', '따라서 금능해수욕장에는 주의가, 협재해수욕장에는 관심이 요구됩니다.') }).includes('level:주의>1'));
        assert.ok(e({ land: ex.land.replace('주의가, 금능해수욕장에는 관심이', '경계가, 금능해수욕장에는 관심이') }).includes('level:경계>2'));
        assert.deepStrictEqual([AI.MIN_S, AI.MAX_S, AI.MAX_CHARS, AI.VM_ATTEMPTS], [3, 5, 460, 3]);   // §11.10.22 F(종전 420)
        const pr = AI.buildPrompt(AI.batchInput([si], null));
        assert.ok(pr.includes('3~5문장') && pr.includes('따라서') && pr.includes('방문객이 평소의 2배로 예상') && pr.includes('retry_feedback') && pr.includes('연안 안전 브리핑'), '지시문: 3~5문장·따라서·예상·다시 시도 이유');
    });
    const one = stationsFor(1), k1 = one[0].key, bad1 = { ...ex, sea: ex.sea.replace('21시부터는 제주도서부앞바다', '21시부터는 하저리해수욕장 앞') };
    const fbOf = (prompt) => (idsIn(prompt)[0] || {}).retry_feedback || null;
    await check('[§11.10.4-4] 다시 시도 — VM 이 두 번 검증에 떨어지고 세 번째 통과: 두·세 번째 지시문에 버려진 이유(「place:하저리해수욕장 — 그 지명은 입력에 없다」) · 출처 chatgpt · 시도 번호 기록', async () => {
        const prompts = [];
        const ad = { vm: { available: () => true, call: async ({ prompt }) => { prompts.push(prompt); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...(prompts.length < 3 ? bad1 : ex) })) }); } }, gemini: { available: () => true, call: async () => { throw new Error('불리면 안 됨'); } } };
        const r = await AI.generate({ briefings: one, config: cfg, adapters: ad, now: T0 });
        assert.equal(prompts.length, 3); assert.equal(fbOf(prompts[0]), null, '첫 시도엔 이유 없음');
        assert.deepStrictEqual(fbOf(prompts[1]), { attempt: 2, reasons: ['place:하저리해수욕장 — 그 지명은 입력에 없다'] });
        assert.equal(fbOf(prompts[2]).attempt, 3);
        assert.deepStrictEqual([r.overviews[k1].source, r.overviews[k1].attempts, r.stats.ai, r.stats.retried, r.stats.template], ['chatgpt', 3, 1, 1, 0]);
        assert.deepStrictEqual(r.errors.map((x) => [x.stage, x.provider, x.attempt]), [['validate', 'chatgpt', 1], ['validate', 'chatgpt', 2]]);
        assert.equal(AI.explainError('level:주의>1'), 'level:주의>1 — 그 대목의 대상 단계는 「관심」까지다');
        assert.equal(AI.explainError('shape:sea-sentences-2'), 'shape:sea-sentences-2 — 해상 분석이 2문장이다(3~5문장) — 늘릴 때 shown.weather 숫자는 옮기지 말고 S22 대로');
    });
    await check('[§11.10.4-5] 다시 시도 — VM 세 번 모두 실패 → Gemini 한 번(같은 이유 포함) 통과 · 모두 실패면 규칙 분석(source template, 글은 summary.analysis) · 시도 1~4 기록', async () => {
        const calls = [];
        const ad = { vm: { available: () => true, call: async ({ prompt }) => { calls.push('vm'); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } },
            gemini: { available: () => true, call: async ({ prompt }) => { calls.push('gemini'); assert.equal(fbOf(prompt).attempt, 4); assert.ok(fbOf(prompt).reasons[0].startsWith('place:하저리해수욕장')); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...ex })) }); } } };
        const r = await AI.generate({ briefings: one, config: cfg, adapters: ad, now: T0 });
        assert.deepStrictEqual(calls, ['vm', 'vm', 'vm', 'gemini']); assert.deepStrictEqual([r.overviews[k1].source, r.overviews[k1].attempts, r.stats.gemini], ['gemini', 4, 1]);
        const allBad = { vm: ad.vm, gemini: { available: () => true, call: async ({ prompt }) => { calls.push('gemini'); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } } };
        calls.length = 0; const r2 = await AI.generate({ briefings: one, config: cfg, adapters: allBad, now: T0 });
        assert.deepStrictEqual(calls, ['vm', 'vm', 'vm', 'gemini']);
        assert.deepStrictEqual([r2.overviews[k1].source, r2.overviews[k1].land, r2.stats.template], ['template', null, 1]);
        assert.deepStrictEqual(r2.errors.map((x) => x.attempt), [1, 2, 3, 4]);
        assert.ok(AI.sentences(one[0].summary.analysis.sea).length >= 3, '규칙 분석 문단은 서버가 늘 만들어 둔다');
        // VM 이 처음부터 꺼져 있으면 Gemini 두 번(종전 「Gemini → 실패 관할 1회 재시도」와 같은 횟수)
        calls.length = 0; await AI.generate({ briefings: one, config: cfg, adapters: { vm: { available: () => false }, gemini: allBad.gemini }, now: T0 });
        assert.deepStrictEqual(calls, ['gemini', 'gemini']);
    });
    await check('[§11.10.4-6] VM 차단기 그대로 — 호출 실패 3번 잇달면 그 실행 동안 VM 건너뜀(다음 관할은 곧바로 Gemini) · 데드라인이 지나면 남은 관할은 규칙 분석', async () => {
        const calls = [];
        const ad = { vm: { available: () => true, call: async () => { calls.push('vm'); throw new Error('codex 연결 끊김'); } }, gemini: { available: () => true, call: async ({ prompt }) => { calls.push('gemini'); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...ex })) }); } } };
        const r = await AI.generate({ briefings: stationsFor(3), config: { ...cfg, batchUnit: 'station' }, adapters: ad, now: T0 });
        assert.deepStrictEqual(calls, ['vm', 'vm', 'vm', 'gemini', 'gemini', 'gemini']); assert.equal(r.stats.ai, 3);
        assert.ok(r.errors.some((x) => x.reason.startsWith('VM 연속 실패 3회')));
        let fake = 0; const slow = { vm: { available: () => true, call: async ({ prompt }) => { fake += 6 * 60000; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } } };
        const r2 = await AI.generate({ briefings: stationsFor(2), config: { ...cfg, batchUnit: 'station' }, adapters: slow, now: T0, timer: () => fake, deadline: 5 * 60000 });
        assert.equal(r2.stats.template, 2); assert.equal(r2.stats.deadline, 2); assert.ok(r2.errors.filter((x) => x.stage === 'deadline').length >= 1);
    });
    // 공개 대기(§11.10.4 대기 표) — 같은 폴더·가짜 시계로 판을 만들고 보이는 판을 본다
    const mkSvc = (dir, clockFn, extra = {}) => SB.createService({ dir, clock: clockFn, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(dir, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } }, ...extra });
    const HL = '제주해양경찰서|한림파출소', AW = '제주해양경찰서|애월파출소', kt = (s, d = '2026-10-17') => Date.parse(d + 'T' + s + ':00+09:00');
    await check('[§11.10.4-7] 공개 대기 — ① 07:10 만든 아침 판은 07:29 까지 숨김(어제 밤 판을 계속) · 07:30 부터 보임 ② 서버 다시 켜짐(새 서비스)에도 제 시각에 ③ 대기 중 특보 판은 곧바로 · 07:30 에 아침 판이 덮지 않음 ④ 관리자 미리보기는 「예정」', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pub-')); let clock = kt('23:00', '2026-10-16');
        const s1 = mkSvc(d, () => clock);
        await s1.run({ kind: 'night' });   // 어제 밤 판(대상 10-17) — 곧바로 공개
        clock = kt('07:10'); await s1.run({ kind: 'morning' });
        clock = kt('07:20');
        assert.equal(s1.pick({ key: HL, day: 'auto' }).briefing.edition, 'night', '① 07:20 — 아직 어제 밤 판');
        const pv = s1.pick({ key: HL, day: 'auto', withPending: true });
        assert.deepStrictEqual([pv.pending, pv.publishAt, pv.briefing.edition, pv.current.edition], [true, '2026-10-17T07:30:00+09:00', 'morning', 'night'], '④ 관리자 미리보기 = 예정 판');
        assert.deepStrictEqual(s1.status().pending, [{ date: '2026-10-17', publishAt: '2026-10-17T07:30:00+09:00', stations: 2 }]);
        // ③ 07:25 특보 변경 판(한림만) — 곧바로 보이고, 한림의 대기 아침 판(07:10 에 만든 더 오래된 자료)은 지운다
        clock = kt('07:25'); await s1.run({ kind: 'warning', keys: [HL], zones: ['제주도서부앞바다'] });
        assert.equal(s1.pick({ key: HL, day: 'auto' }).briefing.edition, 'warning', '③ 특보 판은 곧바로');
        // ② 서버 다시 켜짐 — 새 서비스(같은 폴더, 타이머 없음)
        clock = kt('07:29'); const s2 = mkSvc(d, () => clock);
        assert.equal(s2.pick({ key: AW, day: 'auto' }).briefing.edition, 'night', '② 07:29 — 애월은 아직 밤 판');
        clock = kt('07:30');
        assert.equal(s2.pick({ key: AW, day: 'auto' }).briefing.edition, 'morning', '② 07:30 — 다시 켜진 서버도 아침 판 공개');
        assert.equal(s2.pick({ key: HL, day: 'auto' }).briefing.edition, 'warning', '③ 07:30 — 아침 판이 더 나중의 특보 판을 덮지 않음');
        // 다음 쓰기(17:10 저녁 판)는 공개 시각이 지난 대기 판을 먼저 옮긴다(지워지지 않게)
        clock = kt('17:10'); await s2.run({ kind: 'evening' });
        const day = I.readJson(path.join(d, 'briefings_2026-10-17.json'));
        assert.deepStrictEqual([day.stations[AW].edition, day.stations[HL].edition, day.pending[AW].edition, day.pending[AW].publishAt], ['morning', 'warning', 'evening', '2026-10-17T17:30:00+09:00']);
        // 관리자 「지금 다시 만들기」(17:20) — 곧바로 보이고 그보다 먼저 만든 저녁 대기 판은 지운다
        clock = kt('17:20'); await s2.run({ kind: 'manual' });
        assert.equal(s2.pick({ key: AW, day: 'auto' }).briefing.edition, 'manual');
        clock = kt('17:30'); assert.equal(s2.pick({ key: AW, day: 'auto' }).briefing.edition, 'manual', '17:30 — 먼저 만든 저녁 판이 관리자 판을 덮지 않음');
        assert.equal(I.readJson(path.join(d, 'briefings_2026-10-17.json')).pending, undefined, '덮일 대기 판은 지웠다');
    });
    await check('[§11.10.4-8] 밤 판(22:40 → 23:00, 대상 내일 — U58 「21시 넘으면 내일」) — 22:50 은 오늘 판 + 「23:00 공개 예정」 · 23:00 내일 판 · 늦게(공개 시각 지나) 만든 판은 곧바로 · 저녁 판 데드라인은 17:30 까지(늦추지 않음)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'night-')); let clock = kt('08:00');
        const s1 = mkSvc(d, () => clock);
        await s1.run({ kind: 'morning' });
        assert.equal(I.readJson(path.join(d, 'briefings_2026-10-17.json')).stations[HL].publishAt, '2026-10-17T07:30:00+09:00', '07:30 이 지난 늦은 실행은 곧바로');
        clock = kt('22:40'); await s1.run({ kind: 'night' });
        clock = kt('22:50');
        const p = s1.pick({ key: HL, day: 'auto' });
        assert.deepStrictEqual([p.date, p.fallback, p.wanted, p.nextExpectedAt, p.briefing.edition], ['2026-10-17', true, '2026-10-18', '2026-10-17T23:00:00+09:00', 'morning']);
        clock = kt('23:00');
        const q = s1.pick({ key: HL, day: 'auto' }); assert.deepStrictEqual([q.date, q.fallback, q.briefing.edition, q.briefing.targetDate], ['2026-10-18', false, 'night', '2026-10-18']);
        assert.ok(q.briefing.summary.analysis.sea && q.briefing.summary.sea.headline.startsWith('내일 '), '밤 판 대상 = 내일');
        // 저녁 판을 17:25 에 시작(서버가 늦게 켜짐) — AI 데드라인은 17:30(5분)까지. VM 한 번에 6분 걸리면 남은 관할은 규칙 분석으로 17:30 에 공개.
        const d2 = fs.mkdtempSync(path.join(tmp, 'eve-')); let fake = 0; clock = kt('17:25');
        const s2 = mkSvc(d2, () => clock, { timer: () => fake, adapters: { vm: { available: () => true, call: async ({ prompt }) => { fake += 6 * 60000; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => true, call: async () => { throw new Error('데드라인 뒤라 불리면 안 됨'); } } } });
        const r = await s2.run({ kind: 'evening' });
        assert.deepStrictEqual([r.results[0].stats.deadline, r.results[0].stats.calls, r.results[0].publishAt], [2, 1, '2026-10-17T17:30:00+09:00']);
        assert.ok(s2.status().errors.some((e) => e.stage === 'deadline'));
        clock = kt('17:30'); assert.equal(s2.pick({ key: HL, day: 'today' }).briefing.overview.source, 'template', '공개 시각에 된 만큼(규칙 분석) 보임');
    });
    await check('[§11.10.4-9] 관리자 상태 오류·이름 — 시도 번호가 오류에 남고 「다음 예정」 시각표는 07:30·17:30·23:00 · 오류현황 낡음 상세도 07:30', async () => {
        const row = SB.historyRow({ lastRun: { at: '2026-10-16T07:10:00+09:00', method: 'chatgpt', results: [] }, errors: [], failures: {} }, kt('08:00'));
        assert.ok(row.status === 'stale' && row.detail.includes('07:30·17:30·23:00'), row.detail);
    });
    // ── 2026-10-17 독립 검토(62048b15c — 설계서 §11.10.5) 결함마다 1:1 회귀 「[§11.10.5-1]…[§11.10.5-8]」 — 고치기 전 코드(bde907bdd)에서 8건 모두 실패함을 확인했다 ──
    const calmInput = () => { const x = hallim(); x.land.spots.forEach((s) => { s.people.score = 0; s.notices.windMs = null; s.index = 5; s.band = '평소 수준'; }); x.sea.regions = []; x.sea.warnings = []; x.sea.weather = { 5099: { label: '5099해구', rows: [{ at: at(9), wh: 0.4, ws: 6.9 }, { at: at(12), wh: 0.3, ws: 5 }] } }; return x; };
    const lvOnly = (errs) => errs.filter((e) => /^(?:level|fact)/.test(e));
    await check('[§11.10.5-1] 단계 아래쪽·입력에 없는 말 — 해상 결론 「주의」인데 「…관심이 필요합니다」로 끝내면 실패 · 풍랑경보(입력엔 풍랑주의보)·태풍·사망자·대규모·임박·「아무 일도 없을 것」·「반드시 사고」 실패 · 사용자 예시 두 문단·규칙 분석 문단은 통과', () => {
        const e = (o, s2 = si) => AI.validateOverview({ ...ex, ...o }, s2).errors;
        assert.deepStrictEqual(e({}), [], '사용자 연안 예시(한림 자료로 옮김)·해상 예시 꼴');
        // ① 아래쪽: 결론 단계(해상 2 = 주의)보다 낮춰 끝냄 · 문단 전체를 관심으로
        const under = ex.sea.replace("해양사고 위험예보 '주의'로 주의 수준입니다.", '관심 수준입니다.').replace(/따라서.*$/, '따라서 해상 상황의 변화에 관심이 요구됩니다.');
        assert.deepStrictEqual(e({ sea: under }), ['level-last:관심≠2']);
        assert.ok(e({ land: ex.land.replace(/따라서.*$/, '따라서 협재해수욕장과 금능해수욕장 모두에 관심이 요구됩니다.') }).includes('level-last:관심≠2'));
        assert.ok(e({ land: ex.land.replace(/따라서.*$/, '따라서 오늘은 이용자의 안전 확인이 요구됩니다.') }).includes('level-last:없음≠2'));
        assert.equal(AI.explainError('level-last:관심≠2'), 'level-last:관심≠2 — 마지막 「따라서」 문장의 가장 높은 단계 말이 「관심」이다 — 결론 단계 「주의」와 같게 쓴다');
        // ② 입력에 없는 말
        for (const [o, code] of [[{ sea: ex.sea.replace('풍랑주의보', '풍랑경보') }, 'fact:경보'], [{ sea: ex.sea.replace('21시부터는', '태풍 영향으로 21시부터는') }, 'fact:태풍'],
            [{ land: ex.land.replace('금능해수욕장은 관심 수준입니다.', '금능해수욕장은 관심 수준이며, 최근 익수 사고로 사망자가 발생한 이력이 있습니다.') }, 'fact:사망자'],
            [{ land: ex.land.replace('금능해수욕장은 관심 수준입니다.', '금능해수욕장에서는 오늘 대규모 불꽃축제가 열립니다.') }, 'fact:대규모'],
            [{ sea: ex.sea.replace('비양도 주변 해역은', '비양도 주변 해역은 사고가 임박했고') }, 'fact:임박'],
            [{ land: ex.land.replace(/따라서.*$/, '따라서 오늘은 아무 일도 없을 것이며 협재해수욕장에는 주의가 요구됩니다.') }, 'fact:아무 일도·문제도 없'],
            [{ sea: ex.sea.replace('21시부터는', '반드시 사고가 나는 21시부터는') }, 'fact:반드시 사고']]) assert.ok(e(o).includes(code), code + ' / ' + e(o).join(','));
        // 입력에 있으면 허용: 한림 협재 「사망사고 발생구역」(그 말 「사망」) · 기상청 전망 발췌에 「풍랑경보」가 있는 관할
        assert.ok(si.fact_terms.includes('사망') && !si.fact_terms.includes('사망자') && !si.fact_terms.includes('경보'), JSON.stringify(si.fact_terms));
        assert.deepStrictEqual(e({ land: ex.land.replace('위험구역과', '사망사고 발생구역을 포함한 위험구역과') }), []);
        const siW = AI.stationInput(b, { excerpt: { 해상: '제주도서부앞바다에 풍랑경보가 내려질 수 있습니다.' } });
        assert.deepStrictEqual(e({ sea: ex.sea.replace('풍랑주의보 예비특보', '풍랑경보 가능성') }, siW).filter((x) => x.startsWith('fact:')), []);
        assert.ok(!('fact_terms' in AI.batchInput([si], null).stations[0]), 'fact_terms 는 서버 검증용 — AI 에 보내지 않음');
        // 남은 빈칸(설계서 §11.10.5): 시제 바꿈(「높아졌습니다」)·원인 바꿈은 검사하지 못한다 — 통과하는 것을 그대로 적어 둔다
        assert.deepStrictEqual(e({ sea: ex.sea.replace('높아질 것으로 예상됩니다', '높아졌습니다') }), [], '알려진 빈칸: 시제');
        // 사용자 해상 예시(원문 그대로, 관할 이름만 한림) — 기준 미만·해역 없음(결론 「평소 수준」) 고정 자료에서 통과
        const cb = R.buildBriefing(calmInput(), WIN, { generatedAt: R.isoKst(T0) }), cs = AI.stationInput(cb);
        assert.ok(cb.summary.sea.headline.includes('"평소 수준"'), cb.summary.sea.headline);
        const userSea = '5099해구 예보의 최대 파고는 0.4m, 풍속은 6.9m/s로 기준보다 낮습니다. 다만 오늘 오후부터 바람이 강해지고 물결이 높아질 수 있다는 기상 전망이 있어 해상 상황의 변화를 살펴야 합니다. 따라서 한림파출소 관할 해상의 바람과 물결 변화에 관심이 요구됩니다.';
        // §11.10.9 사용자 결정(*"그냥 기준내용 빼고 …"*) 뒤로 이 예시의 「기준보다 낮습니다」는 §11.10.17 S3 검사(sb-validate-v11)가 버린다 — 「기준」 말을 바다 상태 말로 바꾸면 통과
        assert.deepStrictEqual(AI.validateOverview({ land: cb.summary.analysis.land, sea: userSea }, cs).errors.filter((x) => !x.startsWith('number:')), ['word:기준'], '사용자 해상 예시(평소 수준 결론) — 「기준」');
        assert.deepStrictEqual(AI.validateOverview({ land: cb.summary.analysis.land, sea: userSea.replace('기준보다 낮습니다', '잔잔한 바다일 것으로 예상됩니다') }, cs).errors.filter((x) => !x.startsWith('number:')), [], '「기준」을 바다 상태 말로 바꾸면 통과');
        // 규칙 분석 문단(서버가 만든 글)도 단계·입력에 없는 말 검사에 걸리지 않는다(숫자 「2칸」 등은 서버 결론 줄의 꼴 차이라 여기서 보지 않음)
        const variants = [hallim(), calmInput(), { ...hallim(), seaOnly: true, land: null }, { ...hallim(), sources: { accident: 'error', congestion: 'error', zoneForecasts: 'error', warnings: 'error' } }];
        for (const x of variants) { const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }); assert.deepStrictEqual(lvOnly(AI.validateOverview(bb.summary.analysis, AI.stationInput(bb)).errors), [], bb.summary.analysis.sea); }
    });
    await check('[§11.10.5-2] 이름 없는 대목은 문단 결론 단계까지 — 관심 해역(모슬포)이 섞여도 「따라서 해상 상황의 변화에 주의가 필요합니다」 통과 · 「경계」는 level-para · 이유 글 「대상 이름을 쓰거나 문단 단계(「주의」)까지」', () => {
        assert.equal(si.levels.sea['모슬포'], 1);
        assert.deepStrictEqual(AI.validateOverview({ ...ex, sea: ex.sea.replace(/따라서.*$/, '따라서 해상 상황의 변화에 주의가 요구됩니다.') }, si).errors, []);
        assert.deepStrictEqual(AI.validateOverview({ ...ex, land: ex.land.replace(/따라서.*$/, '따라서 연안 상황 변화에 주의가 요구됩니다.') }, si).errors, []);
        const er = AI.validateOverview({ ...ex, sea: ex.sea.replace(/따라서.*$/, '따라서 해상 상황의 변화에 경계가 요구됩니다.') }, si).errors;
        assert.ok(er.includes('level-para:경계>2'), er.join(','));
        assert.equal(AI.explainError('level-para:경계>2'), 'level-para:경계>2 — 그 대목에 대상 이름이 없다 — 대상 이름을 쓰거나 문단 단계(「주의」)까지');
    });
    await check('[§11.10.5-3] 다시 시도가 뒤쪽 묶음을 굶기지 않음 — 해양경찰서 4곳×2관할, 호출마다 1분(가짜 시계)·데드라인 5분, 해양경찰서마다 한 관할이 첫 시도에 떨어짐 → 첫 바퀴에 4곳 모두 첫 시도, 남은 1분은 1번째 묶음 다시 시도', async () => {
        const mk = () => Array.from({ length: 8 }, (_, i) => { const x = hallim(); const off = '해경서' + Math.floor(i / 2); x.key = off + '|파출소' + i; x.office = off; return R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }); });
        let fake = 0; const seen = new Set(), order = [];
        const vm = { available: () => true, call: async ({ prompt }) => { fake += 60000; const ids = idsIn(prompt); order.push(ids[0].id.split('|')[0]); return JSON.stringify({ stations: ids.map((s) => { const first = !seen.has(s.id); seen.add(s.id); return { id: s.id, ...(first && /[0246]$/.test(s.id) ? bad1 : ex) }; }) }); } };
        const r = await AI.generate({ briefings: mk(), config: cfg, adapters: { vm, gemini: { available: () => false } }, now: T0, timer: () => fake, deadline: 5 * 60000 });
        assert.deepStrictEqual(order, ['해경서0', '해경서1', '해경서2', '해경서3', '해경서0'], '첫 바퀴에 모든 묶음 → 그다음 다시 시도');
        for (let o = 0; o < 4; o++) assert.equal(r.overviews['해경서' + o + '|파출소' + (o * 2 + 1)].source, 'chatgpt', '해경서' + o + ' 의 통과 관할은 AI');
        assert.deepStrictEqual([r.overviews['해경서0|파출소0'].source, r.overviews['해경서0|파출소0'].attempts], ['chatgpt', 2]);
        assert.deepStrictEqual([r.stats.calls, r.stats.ai, r.stats.template, r.stats.deadline, r.stats.retried], [5, 5, 3, 3, 1]);
        assert.deepStrictEqual(r.errors.filter((x) => x.stage === 'deadline').map((x) => x.stations), [['해경서1|파출소2', '해경서2|파출소4', '해경서3|파출소6']]);
    });
    await check('[§11.10.5-4] 날짜 파일 쓰기가 실패해도 메모리 캐시는 그대로 — 사용자에게 저장 안 된 특보 판이 보이지 않고, 대기 중인 아침 판이 07:30 에 공개된다', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'wfail-')); let clock = kt('23:00', '2026-10-16');
        const s = mkSvc(d, () => clock);
        await s.run({ kind: 'night' }); clock = kt('07:10'); await s.run({ kind: 'morning' });
        clock = kt('07:25'); assert.equal(s.pick({ key: HL, day: 'auto' }).briefing.edition, 'night');   // 캐시에 올림
        const orig = I.writeJson; let err = null;
        I.writeJson = (f, v) => { if (/briefings_/.test(f)) throw new Error('ENOSPC-시험'); return orig(f, v); };
        try { await s.run({ kind: 'warning', keys: [HL], zones: ['제주도서부앞바다'] }); } catch (e2) { err = e2.message; } finally { I.writeJson = orig; }
        assert.equal(err, 'ENOSPC-시험');
        assert.equal(s.pick({ key: HL, day: 'auto' }).briefing.edition, 'night', '저장 못 한 특보 판은 보이지 않음');
        clock = kt('07:30'); assert.equal(s.pick({ key: HL, day: 'auto' }).briefing.edition, 'morning', '대기 아침 판은 메모리에서도 사라지지 않음');
    });
    await check('[§11.10.5-5] 단계 말 꼴 — 「금능해수욕장은 주의, 협재해수욕장은 관심이」·쉼표 없는 「금능해수욕장에는 주의가 협재해수욕장에는」·「주의를 요합니다」·「경계 상태입니다」도 대상 단계로 · 바른 문장은 통과', () => {
        const e = (land) => AI.validateOverview({ ...ex, land }, si).errors;
        const L = (last) => ex.land.replace(/따라서.*$/, last);
        for (const t of [L('따라서 금능해수욕장은 주의, 협재해수욕장은 관심이 요구됩니다.'), L('따라서 금능해수욕장에는 주의가 협재해수욕장에는 관심이 요구됩니다.'),
            ex.land.replace('금능해수욕장은 관심 수준입니다.', '금능해수욕장도 주의를 요합니다.')]) assert.ok(e(t).includes('level:주의>1'), t + ' / ' + e(t).join(','));
        assert.ok(e(ex.land.replace('금능해수욕장은 관심 수준입니다.', '금능해수욕장은 경계 상태입니다.')).includes('level:경계>1'));
        for (const t of [L('따라서 협재해수욕장은 주의, 금능해수욕장은 관심이 요구됩니다.'), L('따라서 협재해수욕장에는 주의가 금능해수욕장에는 관심이 요구됩니다.'), ex.land.replace('금능해수욕장은 관심 수준입니다.', '협재해수욕장은 주의를 요합니다.')]) assert.deepStrictEqual(e(t), [], t);
    });
    await check('[§11.10.5-6] 다시 시도 이유 글에 AI 글 조각은 20자까지만(긴 지명 후보를 그대로 다음 지시문에 넣지 않음)', () => {
        const long = 'place:' + '가'.repeat(40) + '섬';
        assert.equal(AI.explainError(long), 'place:' + '가'.repeat(20) + '… — 그 지명은 입력에 없다');
        assert.equal(AI.explainError('place:하저리해수욕장'), 'place:하저리해수욕장 — 그 지명은 입력에 없다');
    });
    await check('[§11.10.5-7] 대기 표 ⑪ — 관리자 실행 중엔 07:10·07:30 점검이 busy, 끝난 뒤 아침 판은 공개 시각(07:30)이 지나 곧바로 공개 · 데드라인 1초 안 남아 끊긴 VM 시간초과는 차단기에 세지 않음(설정 시간 제한으로 끊긴 것은 셈)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'busy-')); let clock = kt('07:05'), release; const gate = new Promise((r0) => { release = r0; });
        const s = mkSvc(d, () => clock, { adapters: { vm: { available: () => true, call: async ({ prompt }) => { await gate; return JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => false } } });
        const pr = s.run({ kind: 'manual' }); await new Promise((r0) => setTimeout(r0, 100));
        clock = kt('07:10'); assert.deepStrictEqual(await s.tick(), { busy: true });
        clock = kt('07:30'); assert.deepStrictEqual(await s.tick(), { busy: true });
        release(); await pr; clock = kt('07:31'); assert.equal((await s.tick()).edition, '2026-10-17|morning');
        const day = I.readJson(path.join(d, 'briefings_2026-10-17.json'));
        assert.deepStrictEqual([day.stations[HL].edition, day.stations[HL].publishAt, day.pending], ['morning', '2026-10-17T07:30:00+09:00', undefined], '공개 시각이 지난 아침 판 — 곧바로');
        // 차단기: 남은 시간 300ms(시계 고정)로 끊긴 시간초과 두 번 — vmFailLimit 1 이어도 두 번째 관할에 VM 을 다시 부른다
        let vmCalls = 0; const slowVm = { available: () => true, call: () => { vmCalls++; return new Promise((r0) => setTimeout(() => r0('{"stations":[]}'), 1000)); } };
        const r = await AI.generate({ briefings: stationsFor(2), config: { ...cfg, batchUnit: 'station' }, adapters: { vm: slowVm, gemini: { available: () => false } }, now: T0, timer: () => 0, deadline: 300, vmAttempts: 1, vmFailLimit: 1 });
        assert.equal(vmCalls, 2); assert.ok(!r.errors.some((x) => /VM 연속 실패/.test(x.reason)), r.errors.map((x) => x.reason).join(' / '));
        // 설정한 호출 시간 제한(50ms)으로 끊긴 것은 종전처럼 센다
        vmCalls = 0; const r2 = await AI.generate({ briefings: stationsFor(2), config: { ...cfg, batchUnit: 'station' }, adapters: { vm: slowVm, gemini: { available: () => false } }, now: T0, timeouts: { vm: 50, gemini: 50 }, vmAttempts: 1, vmFailLimit: 1 });
        assert.equal(vmCalls, 1); assert.ok(r2.errors.some((x) => /VM 연속 실패 1회/.test(x.reason)));
    });
    await check('[§11.10.5-8] 해상 결론 「평소 수준」이면 규칙 분석도 「평소처럼 관심」 · 시도를 다 쓰고 실패한 관할은 마지막 시도 뒤 데드라인이 지나도 deadline 이 아니라 규칙 분석 · VM 을 못 부른 관할은 Gemini 2번(사용자 확정 「2번」)', async () => {
        const cb = R.buildBriefing(calmInput(), WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(cb.summary.analysis.sea.endsWith('따라서 한림파출소 관할 해상의 바람과 물결 변화에 평소처럼 관심이 요구됩니다.'), cb.summary.analysis.sea);
        let fake = 0; const gem = { available: () => true, call: async ({ prompt }) => { fake += 60000; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } };
        const r = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: { vm: { available: () => false }, gemini: gem }, now: T0, timer: () => fake, deadline: 2 * 60000 });
        assert.deepStrictEqual([r.stats.gemini, r.stats.template, r.stats.deadline], [2, 1, 0]); assert.ok(!r.errors.some((x) => x.stage === 'deadline'));
        // 차단기로 VM 을 한 번도 못 부른 관할도 Gemini 2번, VM 을 부른 관할은 1번
        const per = {}; const vmBad = { available: () => true, call: async () => { throw new Error('codex 연결 끊김'); } };
        const gem2 = { available: () => true, call: async ({ prompt }) => { for (const s of idsIn(prompt)) per[s.id] = (per[s.id] || 0) + 1; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } };
        await AI.generate({ briefings: stationsFor(4), config: { ...cfg, batchUnit: 'station' }, adapters: { vm: vmBad, gemini: gem2 }, now: T0 });
        assert.deepStrictEqual([0, 1, 2, 3].map((i) => per[(i < 2 ? '제주해양경찰서' : '서귀포해양경찰서') + '|파출소' + i]), [1, 1, 1, 2], JSON.stringify(per));   // 파출소3 = 차단기가 걸린 뒤라 VM 을 못 부름
    });
    // ── 2026-10-17 16:16 관리자 실행(97곳 — AI 77·규칙 20·오류 106) 운영 오판: 검사가 맞는 지명·숫자를 떨어뜨렸다(106건 중 36건이 이것만으로) ──
    await check('[§11.10.6-1] 검사 오판 — 조사 「도」·「로를」 붙은 허용 이름 · 괄호·가운뎃점 속 다른 이름 · 「하지만」 · 년 없이 적힌 연도에 「년」 붙인 것은 통과, 지어낸 지명·연도는 그대로 실패', () => {
        const si = { name: '강릉파출소', allowed_places: ['강릉파출소', '하평해변(강릉)', '한림공원', '삼양해안도로', '신명·정자해변', '도동등대(행남등대)', '오이도 음식문화거리', '하저해수욕장 (하저리 해수욕장)', '장호해수욕장(장호항, 장호해변)'], place_stems: [], kma_zones: [],
            allowed_number_keys: ['2020~2024|', '2020|', '2024|'], levels: { sea: { 강릉파출소: 0 }, land: {} }, land: null };
        const errs = (sea) => AI.validateOverview({ land: null, sea }, si).errors;
        assert.deepStrictEqual(errs('하평해변 주변 바다를 살펴야 합니다. 한림공원도 해안에 가깝고 삼양해안도로를 따라 바람이 붑니다. 정자해변과 행남등대 일대, 오이도 음식문화거리도 해안입니다. 따라서 평소처럼 관심이 요구됩니다.'), []);
        assert.deepStrictEqual(errs('하저리해수욕장과 도동등대에는 2020~2024년 연안사고 기록이 있습니다. 하지만 해상은 조용할 것으로 예상됩니다. 2020년부터 사고가 이어졌습니다. 따라서 평소처럼 관심이 요구됩니다.'), []);
        assert.deepStrictEqual(errs('가짜해수욕장과 한림공원해수욕장, 하평해수욕장을 봅니다. 2019~2024년 기록이 있습니다. 2025년에도 사고가 있습니다. 따라서 평소처럼 관심이 요구됩니다.').sort(),
            ['number:2019~2024년', 'number:2025년', 'place:가짜해수욕장', 'place:하평해수욕장', 'place:한림공원해수욕장']);
        // 독립 검토: 조사는 하나만(「한림공원도로」는 지어낸 길) · 괄호 속 쉼표 나열 별칭(장호항)은 허용.
        //   「정자해변도로를」은 종전부터 통과(placeCandidates 가 「…해변도」의 도를 조사로 떼어 「정자해변」으로 본다 — 이번 변경 밖, 설계서 §11.10.6 남은 빈칸)
        assert.deepStrictEqual(errs('한림공원도로 바람이 붑니다. 장호항에서 사람이 많고 삼양해안도로로 이어집니다. 따라서 평소처럼 관심이 요구됩니다.'), ['place:한림공원도']);
    });
    await check('[§11.10.6-2] 17:34 운영 오판 — 셈말·가리킴 말(「세 해수욕장」·「이들 해수욕장」)과 접미사만 있는 낱말(「해수욕장 앞바다」)을 지명 앞 낱말로 붙이지 않음 · 지어낸 이름은 그대로 실패 · 지시문은 장소 수를 세지 말고 이름만 나열', () => {
        const si = { name: 'x', allowed_places: ['꽃지해수욕장', '삼봉해수욕장', '기지포해수욕장'], place_stems: [], kma_zones: [], allowed_number_keys: [], levels: { sea: { x: 0 }, land: {} }, land: null };
        const errs = (sea) => AI.validateOverview({ land: null, sea }, si).errors.filter((e) => !e.startsWith('shape'));
        assert.deepStrictEqual(errs('꽃지해수욕장, 삼봉해수욕장, 기지포해수욕장 세 해수욕장에 사람이 많습니다. 이들 해수욕장은 물결 변화를 살펴야 합니다. 두 해수욕장 앞바다도 그렇습니다. 따라서 평소처럼 관심이 요구됩니다.'), []);
        assert.deepStrictEqual(errs('세 가짜해수욕장과 이들 만리포해수욕장. 따라서 평소처럼 관심이 요구됩니다.'), ['place:가짜해수욕장', 'place:만리포해수욕장']);
        assert.ok(AI.buildPrompt(AI.batchInput([], null)).includes('장소·해역 수를 세어 쓰지 않는다'));
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10.7) — 관리자 「AI 브리핑」 진행 게이지 · 실행마다 오류 · 한글 풀이 · 앱 안 md 저장 ──
    await check('[§11.10.7-1] 진행 알림 — generate 가 plan(해양경찰서 묶음·처음 상태) → call(묶음·공급자·시도) → station(done·retry) 순서로 알리고, 알림이 던져도 결과는 같다 · 진행 상태(onAiProgress)가 묶음·관할 수를 맞게 센다', async () => {
        const three = stationsFor(3), ev = [];
        const mk = () => { let n = 0; return { vm: { available: () => true, call: async ({ prompt }) => { n++; return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...(s.id.endsWith('파출소0') && n === 1 ? bad1 : ex) })) }); } }, gemini: { available: () => false } }; };
        const r = await AI.generate({ briefings: three, config: cfg, adapters: mk(), now: T0, onProgress: (e) => ev.push(JSON.parse(JSON.stringify(e))) });
        assert.equal(ev[0].type, 'plan');
        assert.deepStrictEqual(ev[0].batches.map((b) => [b.name, b.stations.map((x) => x.state)]), [['제주해양경찰서', ['waiting', 'waiting']], ['서귀포해양경찰서', ['waiting']]]);
        const calls = ev.filter((e) => e.type === 'call').map((e) => [e.batch, e.keys.length, e.provider, e.attempt]);
        assert.deepStrictEqual(calls, [['제주해양경찰서', 2, 'chatgpt', 1], ['서귀포해양경찰서', 1, 'chatgpt', 1], ['제주해양경찰서', 1, 'chatgpt', 2]], '한 바퀴마다 모든 묶음 한 걸음(§11.10.5-3) — 떨어진 파출소0 만 2번째');
        const k0 = three[0].key, st0 = ev.filter((e) => e.type === 'station' && e.key === k0).map((e) => [e.state, e.attempt]);
        assert.deepStrictEqual(st0, [['retry', 1], ['done', 2]]);
        // 진행 상태: 1(위치) + 1(입력) + 3(관할) = 5칸, 끝나면 5/5 · 묶음 둘 다 done
        const pr = SB.newProgress({ at: R.isoKst(T0), kind: 'manual', unit: 'office', stations: 3, windows: ['2026-10-17'] });
        assert.deepStrictEqual([pr.done, pr.total, pr.phase], [0, 5, 'locate']);
        SB.stepProgress(pr, 'locate-done'); SB.stepProgress(pr, 'gather', { window: 0 }); assert.equal(pr.done, 1); assert.ok(pr.current.startsWith('입력 자료 모으는 중 — 관할 3곳'));
        SB.stepProgress(pr, 'ai', { window: 0, method: 'chatgpt' }); assert.equal(pr.done, 2);
        const seen = [];
        for (const e of ev) { SB.onAiProgress(pr, e); seen.push([pr.done, pr.current]); }
        assert.ok(seen.some(([, c]) => c === '제주해양경찰서 · 한림파출소·한림파출소 — ChatGPT 1번째 시도'), JSON.stringify(seen));
        assert.ok(seen.some(([, c]) => c.endsWith('— ChatGPT 2번째 시도')));
        assert.deepStrictEqual([pr.done, pr.batches.map((b) => [b.state, b.done])], [5, [['done', 2], ['done', 1]]]);
        SB.stepProgress(pr, 'save', { window: 0 }); assert.deepStrictEqual([pr.done, pr.total, pr.current], [5, 5, '저장 중']);
        // 알림 함수가 던져도 생성은 그대로
        const r2 = await AI.generate({ briefings: three, config: cfg, adapters: mk(), now: T0, onProgress: () => { throw new Error('게이지 고장'); } });
        assert.deepStrictEqual(r2.stats, r.stats);
        // 방식 「규칙 분석만」 — plan 에서 이미 모두 rule, 호출 없음
        const ev3 = []; await AI.generate({ briefings: three, config: { ...cfg, method: 'template' }, adapters: mk(), now: T0, onProgress: (e) => ev3.push(e) });
        assert.deepStrictEqual(ev3.filter((e) => e.type === 'plan')[0].batches.flatMap((b) => b.stations.map((x) => x.state)), ['rule', 'rule', 'rule']); assert.equal(ev3.filter((e) => e.type === 'call').length, 0);
    });
    await check('[§11.10.7-2] 서비스 — 실행 중에만 progress(단계·가운데 글·묶음) · 끝나면 null · 실행 기록 runs(오류 0 인 실행도, 오류 at = 실행 시작 시각) · 3일 지난 실행은 지움', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'prog-')); let snap = null, s2 = null;
        const vm = { available: () => true, call: async ({ prompt }) => { if (!snap) snap = JSON.parse(JSON.stringify(s2.progressNow())); return JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }); } };
        s2 = mkSvc(d, () => kt('18:31'), { adapters: { vm, gemini: { available: () => false } } });
        assert.deepStrictEqual(s2.progressNow(), { running: false, progress: null }); assert.equal(s2.status().progress, null);
        const r = await s2.run({ kind: 'manual' });
        assert.ok(r.ok);
        assert.equal(snap.running, true); assert.equal(snap.progress.phase, 'ai'); assert.equal(snap.progress.kind, 'manual');
        assert.deepStrictEqual([snap.progress.total, snap.progress.batches.map((b) => b.name)], [1 + 1 + fakeStations.length, ['제주해양경찰서']]);
        assert.ok(snap.progress.current.startsWith('제주해양경찰서 · 한림파출소·애월파출소') && snap.progress.current.endsWith('ChatGPT 1번째 시도'), snap.progress.current);
        assert.ok(snap.progress.batches[0].stations.every((x) => x.state === 'running'));
        assert.deepStrictEqual(s2.progressNow(), { running: false, progress: null }, '끝나면 진행 없음');
        const st = s2.status();
        assert.equal(st.runs.length, 1); assert.deepStrictEqual([st.runs[0].at, st.runs[0].kind], ['2026-10-17T18:31:00+09:00', 'manual']);
        assert.ok(st.errors.length > 0 && st.errors.every((e) => e.at === st.runs[0].at && e.edition === 'manual'), '오류 at = 실행 시작 시각(드롭다운 묶기 열쇠)');
        // 오류 없는 실행도 남는다(방식 「규칙 분석만」)
        const s3 = mkSvc(d, () => kt('19:00')); s3.writeConfig({ method: 'template' }); await s3.run({ kind: 'manual' });
        assert.deepStrictEqual(s3.status().runs.map((x) => x.at), ['2026-10-17T19:00:00+09:00', '2026-10-17T18:31:00+09:00'], '최근 것부터');
        assert.equal(s3.status().runs[0].results[0].errors, 0);
        assert.deepStrictEqual(SB.keepRuns([{ at: '2026-10-14T23:59:00+09:00' }, { at: '2026-10-15T00:00:00+09:00' }], kt('08:00')).map((x) => x.at), ['2026-10-15T00:00:00+09:00'], '오류와 같은 3일');
    });
    await check('[§11.10.21] 실행 요약 — 관광지 자료 확인 불가(마지막 실행·마지막 정시 판은 관할·관광지 이름, 실행 기록 runs 는 수만) · 특보 변경·관리자 실행이 마지막 정시 판을 덮지 않음 · 0곳이면 0 · status runDeadlineMs · 화면 분:초', async () => {
        assert.deepStrictEqual(SB.spotFailOf([{ name: '한림파출소', office: '제주해양경찰서', land: { spots: [{ name: '협재', missing: ['detail'] }, { name: '한림항', missing: ['swell'] }] } }, { name: '해상만', land: null }]),
            { stations: 1, spots: 1, list: [{ office: '제주해양경찰서', station: '한림파출소', spots: ['협재'] }] }, '상세 실패(detail)만 · 해상만 관할은 뺌');
        const d = fs.mkdtempSync(path.join(tmp, 'spotfail-')); let clock = kt('07:10'), broken = true;
        const sp = (id, name) => ({ id, name, lat: 33.39, lon: 126.24, police: { name: '한림파출소' } });
        const risk = { ...fakeRisk, spots: () => ({ spots: [sp('ok1', '협재해수욕장'), sp('bad1', '금능해수욕장'), sp('bad2', '한림항')] }),
            coastDayDetail: (id, t) => { if (broken && id.startsWith('bad')) throw Object.assign(new Error('관광지 없음'), { status: 404 }); return { t, index: 10, band: '평소 수준', rows: [], notices: [], daily: { peakAt: t, notices: [] }, history: { available: false }, missing: [] }; } };
        const s = mkSvc(d, () => clock, { risk, runDeadlineMs: 20 * 60000 });
        await s.run({ kind: 'morning' });
        let st = s.status();
        const want = { stations: 1, spots: 2, list: [{ office: '제주해양경찰서', station: '한림파출소', spots: ['금능해수욕장', '한림항'] }] };
        assert.deepStrictEqual(st.lastRun.results[0].spotFail, want, '마지막 실행 — 이름까지');
        assert.equal(st.lastEdition.at, st.lastRun.at, '정시 판이면 lastEdition = lastRun');
        assert.deepStrictEqual(st.runs[0].results[0].spotFail, { stations: 1, spots: 2 }, '실행 기록은 수만(이름 없음 — state.json 크기)');
        assert.equal(st.runDeadlineMs, 20 * 60000);
        const day = I.readJson(path.join(d, 'briefings_2026-10-17.json')); assert.equal(day.pending['제주해양경찰서|한림파출소'].land.failedSpots, 2, '브리핑 파일(07:30 공개 대기 판)의 수와 같다');
        // 관리자 즉시 실행(관광지 자료 회복) — 마지막 실행은 「없음」(0), 마지막 정시 판(07:10)의 이름 목록은 그대로
        broken = false; clock = kt('09:00'); await s.run({ kind: 'manual' });
        st = s.status();
        assert.deepStrictEqual(st.lastRun.results[0].spotFail, { stations: 0, spots: 0, list: [] });
        assert.deepStrictEqual([st.lastEdition.at, st.lastEdition.kind, st.lastEdition.results[0].spotFail], ['2026-10-17T07:10:00+09:00', 'morning', want]);
        assert.deepStrictEqual(st.runs.map((x) => [x.kind, x.results[0].spotFail.spots, Number.isFinite(x.ms)]), [['manual', 0, true], ['morning', 2, true]], '정시 판 소요 표 재료 — kind·ms·결과 수');
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const mmss = sandbox.window.renderStationBriefingAdmin.mmss;
        assert.deepStrictEqual([mmss(754000), mmss(59000), mmss(1200000), mmss(NaN)], ['12:34', '0:59', '20:00', '—']);
    });
    await check('[§11.10.7-3] 관리자 오류 풀이 —서버가 남기는 열쇠 전부를 한글로(모르는 열쇠만 원래 글) · 실행마다 묶기(오류 0 실행 포함·옛 오류·실행 실패) · 관할별·시도 순 · 고른 실행 마크다운', () => {
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const A = sandbox.window.renderStationBriefingAdmin, J = (x) => JSON.parse(JSON.stringify(x));   // vm 안 배열은 원형이 달라 deepStrictEqual 전에 옮긴다
        assert.deepStrictEqual([A.SHAPE.minS, A.SHAPE.maxS, A.SHAPE.maxChars], [AI.MIN_S, AI.MAX_S, AI.MAX_CHARS], '풀이 글의 3~5문장·460자 = 서버 값');
        // validateOverview 가 실제로 내는 열쇠 — 엉터리 문단으로 뽑는다(+ 서버 밖에서 생기는 missing:station·parse·옛 required)
        const si = AI.stationInput(stationsFor(1)[0], null);
        const real = AI.validateOverview({ land: '가짜해수욕장에는 경계가 필요합니다. 순찰을 강화합니다. 사고 9건과 세 척, 두 배. <b>x</b> 경보가 났습니다. \'매우높음\' 안전합니다.', sea: null }, { ...si, land: true }).errors
            .concat(AI.validateOverview({ land: 'a', sea: 'b' }, { ...si, land: null }).errors, AI.validateOverview({ land: null, sea: '오늘은 바다가 평온합니다. 출항하지 마십시오. 위험이 낮습니다. ' + 'x'.repeat(430) + '. 따라서 관심이 요구됩니다.' }, { ...si, land: true }).errors);
        const codes = [...new Set(real.concat(['missing:station', 'parse', 'required:missing:swell', 'required:land', 'required:sea', 'level-para:경계>2', 'level-last:관심≠2', 'level-last:없음≠2', 'level-max:관심≠3', 'shape:land-too-long-500', 'shape:sea-no-conclusion', 'shape:land-missing', 'shape:sea-missing', 'shape:land-not-allowed', 'label:\'주의\'', 'forbidden:출항 지시', 'forbidden:결론과 다른 단정', 'forbidden:안전 단정', 'fact:태풍', 'multiplier:1.8배', 'number:hangul:세 곳', 'number:0.5m', 'place:장승포', 'level:주의>1', 'markup']))];
        for (const p of ['shape:', 'place:', 'number:', 'level', 'forbidden:', 'fact:', 'label:', 'multiplier:', 'markup', 'missing:', 'parse', 'required:']) assert.ok(codes.some((c) => c.startsWith(p)), '열쇠 종류 ' + p + ' 가 시험에 있다 — ' + codes.join(','));
        for (const c of codes) { const t = A.codeText(c); assert.ok(t !== c && /[가-힣]/.test(t) && !/^(shape|place|number|level|forbidden|fact|label|multiplier|missing|required):/.test(t), c + ' → ' + t); }
        assert.equal(A.codeText('xyz:모름'), 'xyz:모름', '모르는 열쇠는 원래 글');
        assert.deepStrictEqual(J(A.reasonTexts({ stage: 'validate', reason: 'place:장승포,number:0.5m,number:4~8m/s,level:주의>1' })), ['입력 자료에 없는 지명 「장승포」', '허용되지 않은 숫자 「0.5m」·「4~8m/s」 — 입력 자료에 없거나 (기상) 칸 숫자(AI 분석엔 쓰지 않음)', '단계를 높여 씀 — 「주의」라고 썼지만 그 대상의 단계는 「관심」까지']);
        assert.deepStrictEqual(J([A.reasonTexts({ stage: 'call', reason: 'vm 시간초과(320초)' }), A.reasonTexts({ stage: 'parse', reason: 'invalid response' }), A.reasonTexts({ stage: 'call', reason: 'fetch failed' }), A.reasonTexts({ stage: 'deadline', reason: '실행 데드라인 넘음 — 2곳은 규칙 분석(AI 분석 없음)' })]),
            [['AI 응답 시간 초과(320초)'], ['AI 응답을 읽지 못함(정해진 꼴이 아님)'], ['AI 호출 실패 — fetch failed'], ['실행 데드라인 넘음 — 2곳은 규칙 분석(AI 분석 없음)']]);
        // 실행마다 — 실행 기록(오류 0 실행 포함) + 옛 오류(기록 없음) + 1분 점검 실행 실패
        const RA = '2026-10-17T18:31:00+09:00', RB = '2026-10-17T19:00:00+09:00', OLD = '2026-10-16T17:10:00+09:00', FAIL = '2026-10-17T07:10:00+09:00';
        const errs = [{ at: RA, stage: 'validate', provider: 'gemini', stations: ['통영해양경찰서|고현파출소'], attempt: 4, reason: 'place:장승포', edition: 'manual' },
            { at: RA, stage: 'validate', provider: 'chatgpt', stations: ['통영해양경찰서|고현파출소'], attempt: 1, reason: 'number:hangul:세 곳', edition: 'manual' },
            { at: RA, stage: 'call', provider: 'vm', stations: ['통영해양경찰서|고현파출소', '통영해양경찰서|옥포파출소'], attempt: 2, reason: 'vm 시간초과(320초)', edition: 'manual' },
            { at: RA, stage: 'validate', provider: 'chatgpt', stations: ['부산해양경찰서|남항파출소'], attempt: 1, reason: 'level:주의>1', edition: 'manual' },
            { at: OLD, stage: 'validate', provider: 'chatgpt', stations: ['제주해양경찰서|한림파출소'], reason: 'place:x', edition: 'evening' },
            { at: FAIL, stage: 'run', provider: null, stations: [], reason: '2026-10-17|morning 실행 실패(1번째): ENOSPC' }];
        const g = A.runGroups(errs, [{ at: RB, kind: 'manual', results: [] }, { at: RA, kind: 'manual', ms: 797000, results: [] }], { at: RB, kind: 'manual' });
        assert.deepStrictEqual(J(g.map((x) => [x.at, x.kind, x.errors.length])), [[RB, 'manual', 0], [RA, 'manual', 4], [FAIL, 'failure', 1], [OLD, 'evening', 1]], '최근 실행부터 · 오류 0 실행도');
        const parts = A.errorsByStation(g[1].errors);
        assert.deepStrictEqual(J(parts.stations.map((s) => [s.name, s.office, s.errors.map((e) => e.attempt)])), [['남항파출소', '부산해양경찰서', [1]], ['고현파출소', '통영해양경찰서', [1, 4]]]);
        assert.equal(parts.shared.length, 1);
        const md = A.errorsMarkdown(g[1].errors, Date.parse('2026-10-17T19:05:00+09:00'), { days: 3 }, g[1]);
        assert.ok(md.startsWith('# 연안 안전 브리핑 — AI 브리핑 오류(10-17 18:31 시작 · 관리자 즉시 실행)\n'), md);
        assert.ok(md.includes('- 실행: 2026-10-17 18:31 시작 · 관리자 즉시 실행 · 방식 — · 797초') && md.includes('- 건수: 4건') && md.includes('| 시각(KST) | 판 | 단계 | 공급자 | 관할 | 이유 | 풀이 |'), md);
        assert.ok(md.includes('| place:장승포 | 4번째 시도(Gemini) — 입력 자료에 없는 지명 「장승포」 |'), md);
    });
    await check('[§11.10.7-4] 앱 안 md 저장 중계 — POST download(관리자) → 열쇠 · GET 열쇠 한 번(text/markdown·attachment) · 두 번째·모르는 열쇠 404 · 이상한 파일 이름은 기본 이름 · status?only=progress 는 진행만', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing');
        const fake = { readConfig: () => ({ exposure: 'admin' }), status: () => ({ running: false, errors: [1, 2, 3] }), progressNow: () => ({ running: true, progress: { done: 3, total: 9 } }), stations: () => [] };
        const app = express(); app.use(createRouter({ service: fake, isAdminDevice: () => false, verifyToken: () => false, authorize: (req, res, next) => req.get('X-Admin-Token') === 'tok-ok' ? next() : res.status(401).json({ ok: false }) }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port;
        try {
            const post = (body, tok = 'tok-ok') => fetch(base + '/api/admin/station-briefing/download', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': tok }, body: JSON.stringify(body) });
            assert.equal((await post({ name: 'a.md', text: 'x' }, 'bad')).status, 401, '관리자만 맡긴다');
            assert.equal((await post({ name: 'a.md' })).status, 400);
            const j = await (await post({ name: 'station_briefing_errors_20261017_1831.md', text: '# 오류\n| a |\n' })).json();
            assert.ok(/^[0-9a-f]{32}$/.test(j.token) && j.path === '/api/station-briefing/download/' + j.token, JSON.stringify(j));
            const g1 = await fetch(base + j.path);
            assert.equal(g1.status, 200); assert.ok(g1.headers.get('content-type').startsWith('text/markdown')); assert.ok(g1.headers.get('content-disposition').startsWith('attachment; filename="station_briefing_errors_20261017_1831.md"'));
            assert.equal(await g1.text(), '# 오류\n| a |\n');
            assert.equal((await fetch(base + j.path)).status, 404, '한 번만');
            assert.equal((await fetch(base + '/api/station-briefing/download/nope')).status, 404);
            const j2 = await (await post({ name: '../evil".md', text: 'y' })).json(); const g2 = await fetch(base + j2.path);
            assert.ok(g2.headers.get('content-disposition').startsWith('attachment; filename="station_briefing_errors.md"'));
            const pg = await (await fetch(base + '/api/admin/station-briefing/status?only=progress', { headers: { 'X-Admin-Token': 'tok-ok' } })).json();
            assert.deepStrictEqual(pg, { ok: true, running: true, progress: { done: 3, total: 9 } }, '진행만(오류 목록 없음)');
        } finally { server.close(); }
    });
    // ── 자동 실행 결과 관리자 푸시(§11.10.8 — 사용자 「매번 보내기」) — 설계서 표의 행마다 1:1 ──
    const pushSpy = () => { const sent = []; const f = async (title, body, data) => { sent.push({ title, body, data }); return { delivered: true }; }; f.sent = sent; return f; };
    const flush = () => new Promise((r0) => setImmediate(r0));
    const strVals = (o) => Object.values(o).every((v) => typeof v === 'string');
    await check('[§11.10.8-1] 정시 판(표 ①②): 07:10 점검이 판을 다 만들면 결과 푸시 1통(공개 07:30 전) — 숫자는 그 실행 stats(관리자 탭 칩과 같은 값) · 규칙 분석 관할 이름 · 다음 점검 0통 · 관리자 즉시 실행 0통(표 ④)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'push-')); let clock = kt('07:10'); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const s = mkSvc(d, () => clock, { adminPush: push });
        assert.equal((await s.tick()).edition, '2026-10-17|morning');
        assert.equal(push.sent.length, 1);
        const lr = s.status().lastRun.results[0];
        assert.deepStrictEqual([lr.stations, lr.stats.ai, lr.stats.template, lr.stats.reused], [2, 0, 2, 0], 'VM·Gemini 꺼짐 → 둘 다 규칙 분석');
        assert.ok(lr.errors > 0);
        assert.deepStrictEqual([push.sent[0].title, push.sent[0].body], ['연안 안전 브리핑 07:30 판 결과', '2곳 — AI 0 · 규칙 분석 2(한림·애월) · 오류 ' + lr.errors]);
        assert.deepStrictEqual(push.sent[0].data, { kind: 'station_briefing', run: 'morning', phase: 'result' }); assert.ok(strVals(push.sent[0].data), 'FCM data 는 문자열만');
        assert.ok(Date.parse(lr.publishAt) > clock, '공개 시각(07:30) 전에 — 만들기를 마친 때 보낸다');
        clock = kt('07:11'); assert.deepStrictEqual(await s.tick(), {}); assert.equal(push.sent.length, 1, '판이 없는 점검은 0통');
        await s.run({ kind: 'manual' }); assert.equal(push.sent.length, 1, '관리자 즉시 실행(manual)은 보내지 않음');
    });
    await check('[§11.10.8-2] 글(표 ①②③⑦): 모두 AI 「N곳 모두 AI 분석 · 오류 0」(오류 0 도 적음) · 재사용 · 규칙 분석 이름 3곳까지 「외 N곳」 · 시간 초과·Gemini 는 있을 때만 · 규칙 분석만 설정 · 특보 변경 두 날짜 판 · 고칠 판 없음', () => {
        const one = (stats, errors = 0, rule = [], method = 'chatgpt', kind = 'morning') => SB.runPushText({ kind, method, results: [{ date: '2026-10-17', stations: 97, stats, errors, rule }] });
        assert.deepStrictEqual(one({ ai: 97, template: 0, reused: 0 }), { title: '연안 안전 브리핑 07:30 판 결과', body: '97곳 모두 AI 분석 · 오류 0' });
        assert.equal(one({ ai: 67, template: 0, reused: 30 }, 4).body, '97곳 모두 AI 분석(새로 67 · 재사용 30) · 오류 4');
        assert.equal(one({ ai: 96, template: 1, reused: 0 }, 22, ['고현파출소']).body, '97곳 — AI 96 · 규칙 분석 1(고현) · 오류 22');
        assert.equal(one({ ai: 90, template: 5, reused: 2, deadline: 3, gemini: 2 }, 30, ['고현파출소', '임원파출소', '진하파출소', '마검포파출소', '대산파출소']).body, '97곳 — AI 90 · 재사용 2 · 규칙 분석 5(고현·임원·진하 외 2곳) · 시간 초과 3 · Gemini 2회 · 오류 30');
        assert.equal(one({ template: 97 }, 0, [], 'template').body, '97곳 규칙 분석만(AI 안 부름) · 오류 0');
        assert.equal(one({ ai: 97 }, 0, [], 'chatgpt', 'evening').title, '연안 안전 브리핑 17:30 판 결과');
        assert.equal(one({ ai: 97 }, 0, [], 'chatgpt', 'night').title, '연안 안전 브리핑 23:00 판 결과');
        const w1 = SB.runPushText({ kind: 'warning', method: 'chatgpt', results: [{ date: '2026-10-17', stations: 18, stats: { ai: 17, template: 1 }, errors: 3, rule: ['고현파출소'] }] });
        assert.deepStrictEqual(w1, { title: '연안 안전 브리핑 특보 변경 판 결과', body: '특보 변경 18곳 — AI 17 · 규칙 분석 1(고현) · 오류 3' });
        const w2 = SB.runPushText({ kind: 'warning', method: 'chatgpt', results: [{ date: '2026-10-17', stations: 18, stats: { ai: 18 }, errors: 0 }, { date: '2026-10-18', stations: 18, stats: { ai: 17, template: 1 }, errors: 2, rule: ['고현파출소'] }] });
        assert.equal(w2.body, '특보 변경 10-17 판 18곳 모두 AI 분석 · 오류 0\n10-18 판 18곳 — AI 17 · 규칙 분석 1(고현) · 오류 2');
        assert.equal(SB.runPushText({ kind: 'warning', method: 'chatgpt', results: [] }).body, '특보 변경 — 다시 만든 판 없음(오늘·내일 브리핑이 아직 없음)');
    });
    await check('[§11.10.8-3·§11.10.60] 특보 변경 판: 디바운스 뒤 다시 만들어도 푸시 0통(사용자 「정기판만」) · 대기 중 점검 0통 · 걸치는 관할이 없는 특보 변경도 0통', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushw-')), af = path.join(d, 'alerts.json'); let clock = Date.parse(at(10)), stamp = Date.now(); const push = pushSpy();
        const put = (lvl) => { fs.writeFileSync(af, JSON.stringify({ current: tree(lvl) })); stamp += 1000; fs.utimesSync(af, new Date(stamp), new Date(stamp)); };
        I.writeJson(path.join(d, 'briefings_2026-10-17.json'), { date: '2026-10-17', stations: {} });
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-17|morning'], warnSig: SB.warnSignatures(tree(null)), stationZones: { [HL]: ['제주도서부앞바다'] } });
        const s = mkSvc(d, () => clock, { alertsFile: af, adminPush: push });
        put('주의보'); assert.deepStrictEqual(await s.tick(), { pending: ['제주도서부앞바다'] }); assert.equal(push.sent.length, 0, '디바운스 대기는 0통');
        clock += 3 * 60000; const r = await s.tick(); assert.deepStrictEqual(r.warning, [HL]);
        assert.equal(push.sent.length, 0, '특보 변경 판은 다시 만들어도 푸시 없음(§11.10.60)');
        assert.equal(s.status().lastRun.kind, 'warning', '실행은 그대로 — 관리자 탭 기록에 남음');
        // 걸치는 관할이 없음 — 실행 없이 서명만 받아들인다
        const d2 = fs.mkdtempSync(path.join(tmp, 'pushw0-')), af2 = path.join(d2, 'alerts.json'); fs.writeFileSync(af2, JSON.stringify({ current: tree('경보') }));
        I.writeJson(path.join(d2, 'state.json'), { done: ['2026-10-17|morning'], warnSig: SB.warnSignatures(tree(null)), stationZones: {} });
        const push2 = pushSpy(), s2 = mkSvc(d2, () => clock, { alertsFile: af2, adminPush: push2 });
        assert.deepStrictEqual(await s2.tick(), { pending: ['제주도서부앞바다'] }); clock += 3 * 60000; assert.deepStrictEqual(await s2.tick(), {});
        assert.equal(push2.sent.length, 0, '실행이 아니면 0통');
    });
    await check('[§11.10.8-4] 실행이 던짐(표 ⑤): 정시 판 「분석 실패(N번째) — 짧은 분류」 1통씩 · 원문(경로)은 넣지 않음 · 백오프 점검 0통 · 3번째는 「더 만들지 않음」 · 특보 변경도 같고 포기 점검은 0통', async () => {
        const boom = () => { throw Object.assign(new Error("ENOSPC: no space left on device, write '/data/station_briefing/state.json'"), { code: 'ENOSPC' }); };
        const d = fs.mkdtempSync(path.join(tmp, 'pushf-')); let clock = kt('07:10'); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const s = mkSvc(d, () => clock, { adminPush: push, risk: { spots: boom } });
        assert.deepStrictEqual(await s.tick(), { failed: '2026-10-17|morning' });
        assert.deepStrictEqual([push.sent[0].title, push.sent[0].body], ['연안 안전 브리핑 07:30 판 분석 실패', '분석 실패(1번째) — ENOSPC · 10분 뒤 다시 시도 · 자세한 이유는 관리자 → AI 브리핑']);
        assert.deepStrictEqual(push.sent[0].data, { kind: 'station_briefing', run: 'morning', phase: 'fail' });
        assert.ok(!push.sent[0].body.includes('/data'), '원문 경로 없음');
        for (let m = 1; m < 10; m++) { clock = kt('07:10') + m * 60000; assert.deepStrictEqual(await s.tick(), { backoff: '2026-10-17|morning' }); }
        assert.equal(push.sent.length, 1, '백오프 점검은 실행이 아니라 0통');
        clock = kt('07:20'); await s.tick(); clock = kt('07:30'); await s.tick();
        assert.equal(push.sent.length, 3);
        assert.equal(push.sent[2].body, '분석 실패(3번째) — ENOSPC · 이 판은 더 만들지 않음(화면은 이전 판) · 자세한 이유는 관리자 → AI 브리핑');
        clock = kt('08:30'); await s.tick(); assert.equal(push.sent.length, 3, '3번 실패 뒤 멈춘 판은 0통');
        assert.equal(SB.failPushText({ kind: 'morning', error: new Error('HTTP 503'), count: 2 }).body, '분석 실패(2번째) — HTTP 503 · 10분 뒤 다시 시도 · 자세한 이유는 관리자 → AI 브리핑', '코드가 없으면 collect_fail_alert.reasonOf 분류');
        // 특보 변경
        const d2 = fs.mkdtempSync(path.join(tmp, 'pushwf-')), af = path.join(d2, 'alerts.json'); let c2 = Date.parse(at(10)); const pw = pushSpy();
        fs.writeFileSync(af, JSON.stringify({ current: tree('경보') }));
        I.writeJson(path.join(d2, 'state.json'), { done: ['2026-10-17|morning'], warnSig: SB.warnSignatures(tree(null)), stationZones: { [HL]: ['제주도서부앞바다'] } });
        const s2 = mkSvc(d2, () => c2, { alertsFile: af, adminPush: pw, risk: { spots: boom } });
        await s2.tick(); c2 += 3 * 60000; assert.deepStrictEqual(await s2.tick(), { failed: 'warning' });
        assert.equal(pw.sent.length, 0, '특보 변경 판 실패도 푸시 없음(§11.10.60)');
        assert.equal(s2._state().failures.warning.count, 1, '실패는 기록(백오프)에 남음');
        c2 += 10 * 60000; await s2.tick(); c2 += 10 * 60000; await s2.tick();
        assert.equal(s2._state().failures.warning.count, 3);
        c2 += 10 * 60000; assert.deepStrictEqual(await s2.tick(), { warningGaveUp: ['제주도서부앞바다'] }); assert.equal(pw.sent.length, 0, '3번 실패·포기까지 0통');
    });
    await check('[§11.10.8-5] 실행 중이라 건너뜀(표 ⑥): 관리자 실행 중 07:10 점검은 busy — 0통, 끝난 뒤 점검이 아침 판을 만들면 그때 1통', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushb-')); let clock = kt('07:05'), release; const gate = new Promise((r0) => { release = r0; }); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const s = mkSvc(d, () => clock, { adminPush: push, adapters: { vm: { available: () => true, call: async ({ prompt }) => { await gate; return JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => false } } });
        const pr = s.run({ kind: 'manual' }); await new Promise((r0) => setTimeout(r0, 100));
        clock = kt('07:10'); assert.deepStrictEqual(await s.tick(), { busy: true });
        assert.equal(push.sent.length, 0, 'busy 는 결과가 아님');
        release(); await pr; assert.equal(push.sent.length, 0, '관리자 실행 끝 — 0통');
        clock = kt('07:11'); assert.equal((await s.tick()).edition, '2026-10-17|morning');
        assert.deepStrictEqual([push.sent.length, push.sent[0].title], [1, '연안 안전 브리핑 07:30 판 결과']);
    });
    await check('[§11.10.8-6] 데드라인에 잘림(표 ⑦): 남은 관할은 규칙 분석 — 결과 푸시에 「시간 초과 N」', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushd-')); const clock = kt('07:10'); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const s = mkSvc(d, () => clock, { adminPush: push, runDeadlineMs: 0, adapters: { vm: { available: () => true, call: async () => '{}' }, gemini: { available: () => false } } });
        assert.equal((await s.tick()).edition, '2026-10-17|morning');
        const lr = s.status().lastRun.results[0];
        assert.equal(lr.stats.deadline, 2);
        assert.equal(push.sent[0].body, '2곳 — AI 0 · 규칙 분석 2(한림·애월) · 시간 초과 2 · 오류 ' + lr.errors);
    });
    await check('[§11.10.8-7] 푸시가 실패해도(던짐·거절·0건 전달·멈춤) 실행·저장·공개 대기는 그대로 — 콘솔 한 줄씩, tick 은 푸시를 기다리지 않는다', async () => {
        const logs = [], ow = console.warn, oe = console.error; console.warn = (...a) => logs.push(a.join(' ')); console.error = (...a) => logs.push(a.join(' '));
        try {
            const cases = [() => { throw new Error('동기 예외'); }, async () => { throw new Error('비동기 거절'); }, async () => ({ delivered: false, error: '전달 0건' }), () => new Promise(() => {})];
            for (const [i, f] of cases.entries()) {
                const d = fs.mkdtempSync(path.join(tmp, 'pushx' + i + '-')); I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
                const s = mkSvc(d, () => kt('07:10'), { adminPush: f });
                assert.equal((await s.tick()).edition, '2026-10-17|morning', '사례 ' + i + ' — 멈춘 푸시(영원히 대기)도 tick 은 끝난다');
                await flush();
                assert.ok(s._state().done.includes('2026-10-17|morning'));
                assert.deepStrictEqual(Object.keys(I.readJson(path.join(d, 'briefings_2026-10-17.json')).pending).sort(), [AW, HL]);
            }
            const pushLogs = logs.filter((l) => l.includes('관리자 푸시'));
            assert.equal(pushLogs.length, 3, pushLogs.join(' / '));
            assert.ok(pushLogs.some((l) => l.includes('동기 예외')) && pushLogs.some((l) => l.includes('비동기 거절')) && pushLogs.some((l) => l.includes('전달 0건')), pushLogs.join(' / '));
        } finally { console.warn = ow; console.error = oe; }
    });
    await check('[§11.10.8-8] 실행 하나에 1통: 같은 실행 결과(seq)를 두 번 처리해도 두 번째는 보내지 않음 · 다음 실행은 보냄 · busy 결과는 0통', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushs-')); const push = pushSpy();
        const s = mkSvc(d, () => kt('07:10'), { adminPush: push });
        const r = await s.run({ kind: 'morning' });
        assert.equal(r.seq, 1); assert.equal(s._pushResult('morning', r), true); assert.equal(s._pushResult('morning', r), false);
        assert.equal(push.sent.length, 1);
        const r2 = await s.run({ kind: 'morning' }); assert.equal(r2.seq, 2); assert.equal(s._pushResult('morning', r2), true); assert.equal(push.sent.length, 2);
        assert.equal(s._pushResult('morning', { ok: false, skipped: 'busy' }), false);
        assert.equal(push.sent.length, 2);
    });
    await check('[§11.10.8-9] 개발 환경(표 ⑧): FLY_ALLOC_ID 없으면 admin_push 를 부르지 않고 콘솔 한 줄 · 운영이면 sendAdminPush(전달 수로 성공·실패)', async () => {
        const AP = require('../services/admin_push'), orig = AP.sendAdminPush, env = process.env.FLY_ALLOC_ID, ol = console.log, logs = []; const calls = [];
        AP.sendAdminPush = async (...a) => { calls.push(a); return calls.length === 1 ? { sent: 2, failed: 0 } : { sent: 0, failed: 1 }; };
        console.log = (...a) => logs.push(a.join(' '));
        try {
            delete process.env.FLY_ALLOC_ID;
            assert.deepStrictEqual(await SB.defaultAdminPush('제목', '본문\n둘째 줄', { kind: 'station_briefing' }), { delivered: false, error: '개발 환경 — 푸시 생략' });
            assert.equal(calls.length, 0); assert.deepStrictEqual(logs, ['[station_briefing] 개발 환경 — 관리자 푸시 생략: 제목 / 본문 / 둘째 줄']);
            process.env.FLY_ALLOC_ID = 'test-alloc';
            assert.deepStrictEqual(await SB.defaultAdminPush('제목', '본문', { kind: 'station_briefing' }), { delivered: true });
            assert.deepStrictEqual(calls[0], ['제목', '본문', { kind: 'station_briefing' }]);
            assert.deepStrictEqual(await SB.defaultAdminPush('제목', '본문', {}), { delivered: false, error: '발송 실패 1건' });
        } finally { AP.sendAdminPush = orig; console.log = ol; if (env === undefined) delete process.env.FLY_ALLOC_ID; else process.env.FLY_ALLOC_ID = env; }
    });
    await check('[§11.10.8-10] 푸시 크기: 가장 긴 글(특보 변경 두 날짜 · 관할 전부 규칙 분석 · 큰 수)도 본문 1KB·FCM 메시지(알림+data, admin_push 가 붙이는 url·type 포함) 4096바이트 아래', () => {
        const names = I.loadStations().map((x) => x.name), big = { ai: 9999, reused: 9999, template: 9999, deadline: 9999, gemini: 9999 };
        const res = (date) => ({ date, stations: 9999, stats: big, errors: 99999, rule: names });
        const msgs = [SB.runPushText({ kind: 'warning', method: 'chatgpt', results: [res('2026-10-17'), res('2026-10-18')] }), SB.failPushText({ kind: 'warning', error: new Error('x'.repeat(5000)), count: 3 }), SB.failPushText({ kind: 'morning', error: new Error('빈 응답 또는 잘린 응답'), count: 1 })];
        for (const m of msgs) {
            const fcm = { notification: { title: m.title, body: m.body }, data: { url: 'https://seagnal-server.fly.dev/?tab=admin&admin=ai.briefing', type: 'admin_alert', kind: 'station_briefing', run: 'warning', phase: 'result' } };
            assert.ok(Buffer.byteLength(m.body) < 1024, Buffer.byteLength(m.body) + 'B ' + m.body);
            assert.ok(Buffer.byteLength(JSON.stringify(fcm)) < 4096, String(Buffer.byteLength(JSON.stringify(fcm))));
        }
        assert.ok(msgs[0].body.includes('외 ' + (names.length - 3) + '곳'), '이름은 3곳까지');
    });
    await check('[§11.10.8-11] 실패 기록 저장도 실패(표 ⑫ — 디스크 가득 등, reportFailure 가 던짐): 푸시 없음 — tick 은 종전대로 던지고 다음 점검이 다시 돈다(매분 1통이 되지 않게)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushe-')); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const s = mkSvc(d, () => kt('07:10'), { adminPush: push, risk: { spots: () => { throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); } } });
        const orig = I.writeJson; I.writeJson = (f, o) => { if (String(f).endsWith('state.json')) throw Object.assign(new Error('ENOSPC: 상태 저장 실패'), { code: 'ENOSPC' }); return orig(f, o); };
        try { await assert.rejects(s.tick(), /ENOSPC/); } finally { I.writeJson = orig; }
        await flush(); assert.equal(push.sent.length, 0);
        assert.deepStrictEqual(await s.tick(), { failed: '2026-10-17|morning' }, '저장이 되돌아오면 다음 점검이 실패를 기록하고');
        assert.equal(push.sent.length, 1, '그때 1통');
    });
    await check('[§11.10.8-12] 독립 검토: 정시 판은 성공했는데 done 기록이 던짐(표 ⑭) — 다음 점검들이 같은 판을 다시 만들어도 결과 푸시는 1통 · AI 를 부르지 않고 전부 재사용한 판은 「모두 AI 분석」이라 쓰지 않음', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'pushd-')); const push = pushSpy();
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        let t = '07:10'; const s = mkSvc(d, () => kt(t), { adminPush: push });
        const orig = I.writeJson; I.writeJson = (f, o) => { if (String(f).endsWith('state.json') && o && Array.isArray(o.done) && o.done.includes('2026-10-17|morning')) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return orig(f, o); };
        try { for (const m of ['07:10', '07:11', '07:12', '07:13']) { t = m; await s.tick().catch(() => {}); } } finally { I.writeJson = orig; }
        await flush();
        assert.equal(push.sent.length, 1, '4번 다시 만들어도 같은 판 결과는 1통');
        assert.equal(SB.runPushText({ kind: 'warning', results: [{ stations: 18, stats: { ai: 0, reused: 18, template: 0 }, errors: 0 }] }).body, '특보 변경 18곳 모두 지난 AI 분석 재사용(입력 변화 없음) · 오류 0');
    });
    // ── 2026-10-17 사용자 결정(설계서 §11.10.9 — 죽변 화면 지적: 「평소보다 위험이 높아진 곳」 표 · 대해구 위치·바다 상태 말(「기준」 없음) · 지금 밀집 두 줄) ──
    await check('[§11.10.9-1] 연안 근거 「평소보다 위험이 높아진 곳 N곳」 표 — 관심 이상 관광지 전부(카드 상한 10 아님) · 단계 높은 순 → 이름 순 · 평소 = 「평소 수준」(서버 정의) · 이유는 근거 줄과 같은 글 · 관심 이상 없으면 표 없음', () => {
        const y = hallim(), base = y.land.spots[0];
        for (let i = 0; i < 12; i++) y.land.spots.push({ ...base, id: '50110|가상' + i, name: '가상관광지' + String(i).padStart(2, '0'), index: 70 + i });
        const bb = R.buildBriefing(y, WIN, { generatedAt: R.isoKst(T0) }), L = bb.summary.land, rz = L.raised;
        assert.equal(bb.land.attentionSpots, 14); assert.equal(bb.land.cards.length, 14, '카드도 전부(2026-10-17 상한 없앰 — 종전 10)'); assert.equal(rz.rows.length, 14, '자료는 전부(화면은 위 3곳 + 「[나머지 …]」)');
        assert.equal(rz.line, 0); assert.equal(rz.link, '평소보다 위험이 높아진 곳 14곳'); assert.ok(L.basis[0].includes(rz.link), L.basis[0]);
        assert.deepStrictEqual(rz.head, ['관광지', '평소', '오늘(예상)']);
        assert.deepStrictEqual(rz.rows.map((r) => r.name), [...Array(12)].map((_, i) => '가상관광지' + String(i).padStart(2, '0')).concat(['협재해수욕장', '금능해수욕장']), '주의(이름 순) → 관심');
        assert.deepStrictEqual(rz.rows[12], { name: '협재해수욕장', usual: '평소 수준', rank: 2, word: '주의', reason: '위험지수 72 · 방문객 1.8배 · 해안 바람 9m/s' });   // 2026-10-18 시안 꼴 짧은 이유(「시안이 기준이 되어야 해.」)
        assert.deepStrictEqual(rz.rows[13], { name: '금능해수욕장', usual: '평소 수준', rank: 1, word: '관심', reason: '위험지수 41 · 방문객 1.3배' });
        assert.ok(rz.rows.every((r) => r.usual === '평소 수준') && !rz.rows.some((r) => /한림항|판포포구/.test(r.name)), '바뀐 요소가 없거나 지수가 평소 수준인 곳은 표에 없음');
        assert.equal(rz.caption, undefined, '설명 줄은 시안에 없어 뺐다(2026-10-18)');
        // 밤 판(대상 내일) — 머리 「내일(예상)」
        const nb = R.buildBriefing(hallim(), R.editionWindow('night', Date.parse(at(22))), { generatedAt: R.isoKst(Date.parse(at(22))) });
        if (nb.summary.land.raised) assert.equal(nb.summary.land.raised.head[2], '내일(예상)');
        // 관심 이상 없음 → raised 없음(근거 첫 줄은 「평소와 달라진 요소 … 확인되지 않았습니다」)
        const z = hallim(); z.land.spots.forEach((s) => { s.people.score = 0; s.notices.windMs = null; });
        assert.equal(R.buildBriefing(z, WIN, { generatedAt: R.isoKst(T0) }).summary.land.raised, undefined);
        // AI 허용 사실(summaryLines)은 그대로 — 표의 지수·이름은 AI 입력에 들어가지 않는다
        assert.ok(!R.summaryLines(bb.summary).some((l) => l.includes('가상관광지05')));
    });
    await check('[§11.10.9-2] 바다 상태 말 표(SEA_STATE — 사용자 확정 「좋아.」) · 해구 문장 — 위치(특보구역) + 최대값 + 「잔잔한 바다일 것으로 예상됩니다」 등, 「기준」 없음', () => {
        const st = (a, c) => R.seaStateOf(a, c).phrase;
        assert.equal(st(0.8, 4.8), '잔잔한 바다일 것으로 예상됩니다');
        assert.equal(st(0.99, 7.9), '잔잔한 바다일 것으로 예상됩니다'); assert.equal(st(1.0, 7.9), '물결이 다소 높을 것으로 예상됩니다'); assert.equal(st(0.5, 8), '바람이 다소 강할 것으로 예상됩니다');
        assert.equal(st(2.0, 5), '물결이 높을 것으로 예상됩니다'); assert.equal(st(3.0, 5), '물결이 매우 높을 것으로 예상됩니다');
        assert.equal(st(0.5, 11), '바람이 강할 것으로 예상됩니다'); assert.equal(st(0.5, 14), '바람이 매우 강할 것으로 예상됩니다');
        assert.equal(st(2.4, 13), '물결이 높고 바람이 강할 것으로 예상됩니다'); assert.equal(st(1.2, 9), '물결이 다소 높고 바람이 다소 강할 것으로 예상됩니다');
        assert.equal(st(null, 5), '바람이 약할 것으로 예상됩니다', '파고 자료 없음 — 잔잔하다고 하지 않는다'); assert.equal(st(0.5, null), '물결이 낮을 것으로 예상됩니다');
        assert.equal(R.seaStateOf(null, null), null);
        assert.deepStrictEqual(R.SEA_STATE.wave.map((x) => [x.lt, x.word]), [[1, '낮음'], [2, '다소 높음'], [3, '높음'], [Infinity, '매우 높음']]);
        assert.deepStrictEqual(R.SEA_STATE.wind.map((x) => [x.lt, x.word]), [[8, '약함'], [11, '다소 강함'], [14, '강함'], [Infinity, '매우 강함']]);
        assert.equal(R.haeguSentence({ label: '75해구', where: '경북북부앞바다', max: { wh: 0.8, ws: 4.8 } }), '경북북부앞바다(75해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.');
        assert.equal(R.haeguSentence({ label: '75해구', max: { wh: 0.8, ws: 4.8 } }), '75해구는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.', '특보구역 이름이 없으면 번호만');
        // where = 그 대해구에 든 관할 해역의 특보구역(고정 자료 232: 북부 1·서부 1·없음 1 → 같은 수는 이름 순)
        assert.equal(b.sea.weather.where, '제주도북부앞바다·제주도서부앞바다');
        const x = hallim(); x.sea.weather[232].rows = x.sea.weather[232].rows.map((r) => ({ ...r, wh: 0.8, ws: 4.8 }));
        const cb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(cb.summary.analysis.sea.startsWith('제주도북부앞바다·제주도서부앞바다(232해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.'), cb.summary.analysis.sea);
        assert.ok(!/기준/.test(cb.summary.analysis.sea + b.summary.analysis.sea));
        assert.ok(!b.summary.sea.basis.some((l) => /기준/.test(l)), '해구 근거 줄 끝 「21시부터 낮아짐」(종전 「기준 아래로 내려감」)');
    });
    await check('[§11.10.9-3] AI 입력·지시문 — 해구마다 위치 이름·바다 상태 말(서버 값) · 보내는 글에 「기준」 없음 · 「잔잔한 바다」는 서버 말이 그럴 때만 통과(낮게 풀지 않음) · 「잔잔할 것으로 예상됩니다」 단정은 그대로 막음', () => {
        const x = hallim(); x.sea.weather[232].rows = x.sea.weather[232].rows.map((r) => ({ ...r, wh: 0.8, ws: 4.8 }));
        const calmSi = AI.stationInput(R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) })), hf = calmSi.sea.haegu_forecasts[0];
        assert.deepStrictEqual([hf.name, hf.max_wave, hf.max_wind, hf.wave_state, hf.wind_state, hf.sea_state], ['제주도북부앞바다·제주도서부앞바다(232해구)', '0.8m', '4.8m/s', '낮음', '약함', '잔잔한 바다일 것으로 예상됩니다']);
        assert.equal(calmSi.sea.weather, hf.sentence);
        assert.ok(calmSi.allowed_places.includes('제주도북부앞바다') && calmSi.allowed_places.includes('제주도서부앞바다'));
        // §11.10.12(사용자 결정): 위험예보만 해역 문구의 「(KOMSA 기준)」·「(KOMSA) 기준 등급」은 사용자가 정한 말이라 뺀 뒤 본다(이 검사는 해구 파고·풍속 「기준」 말)
        for (const s of [calmSi, si]) assert.ok(!/기준/.test(JSON.stringify(AI.batchInput([s], null).stations[0]).replace(/\(KOMSA 기준\)|\(KOMSA\) 기준 등급/g, '')), '보내는 관할 입력에 「기준」 없음');
        const prompt = AI.buildPrompt(AI.batchInput([si], null));
        assert.ok(prompt.includes('「○○앞바다(5099해구)는 유의파고 0.4m·풍속 6.9m/s로 잔잔한 바다일 것으로 예상됩니다.') && !prompt.includes('기준보다 낮을 것으로 예상됩니다') && prompt.includes('sea_state'), '해상 예시·규칙');
        const sea = (h) => h + ' 비양도 북북서방 1.4해리 해역(232-2해구)은 해양사고 위험예보 \'주의\'로 주의 수준입니다. 따라서 비양도 주변 해역 운항에 주의가 요구됩니다.';
        const calmLine = '제주도북부앞바다·제주도서부앞바다(232해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.';
        assert.deepStrictEqual(vo({ land: null, sea: sea(calmLine) }, { ...calmSi, land: null }).errors, [], '서버 말 그대로면 통과');
        // 바다가 높은 날(고정 자료 232 최대 2.6m·14m/s)에 AI 가 스스로 「잔잔한 바다」라고 쓰면 실패
        const hi = vo({ land: null, sea: sea('제주도북부앞바다·제주도서부앞바다(232해구)는 유의파고 2.6m·풍속 14m/s로 잔잔한 바다일 것으로 예상됩니다.') }, { ...si, land: null }).errors;
        assert.ok(hi.includes('fact:잔잔한 바다'), hi.join());
        assert.ok(vo({ land: null, sea: sea('물결이 잔잔할 것으로 예상됩니다.') }, { ...calmSi, land: null }).errors.includes('forbidden:결론과 다른 단정'), '잔잔한 날이라도 「잔잔할 것으로」 단정 꼴은 종전처럼 막음');
        assert.ok(AI.explainError('fact:잔잔한 바다').includes('입력에 없다'));
    });
    await check('[§11.10.9-4] 지금 밀집 — 「20:45 기준 관할 해역 선박 35척 · 선박이 있는 해역 격자 7개」 + 줄바꿈 + 「… 27척 — 충돌·접촉 주의」 · 붐비는 해역 없으면 한 줄 · 시각 없으면 「지금」', () => {
        const { nowLineText } = require('../routes/station_briefing');
        assert.equal(nowLineText({ at: '20:45', count: 35, gridCount: 7, busiest: { name: '죽변항 북서방 0.7해리 해역(69-9해구)', count: 27 } }), '20:45 기준 관할 해역 선박 35척 · 선박이 있는 해역 격자 7개\n죽변항 북서방 0.7해리 해역(69-9해구) 27척 — 충돌·접촉 주의');
        assert.equal(nowLineText({ at: '09:05', count: 4, gridCount: 3, busiest: null }), '09:05 기준 관할 해역 선박 4척 · 선박이 있는 해역 격자 3개');
        assert.equal(nowLineText({ at: '', count: 4, gridCount: 3, busiest: null }), '지금 관할 해역 선박 4척 · 선박이 있는 해역 격자 3개');
    });
    await check('[§11.10.9-5] 분석 문단 강조 토막(화면 highlightSegments — vm) — 사용자 예시(하트해변): 장소 주어·방문객 배수 굵게 · 예비특보~예정 노랑 · 따옴표 단계·「○○ 필요」 단계 색 · 발효 중/발효되어 = 빨강 · 해제는 강조 없음 · 이어 붙이면 원문', () => {
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const H = sb.window.StationBriefingRender.highlightSegments, on = (segs) => JSON.parse(JSON.stringify(segs.filter((x) => x.cls).map((x) => x.cls + (x.rank !== undefined ? x.rank : '') + ':' + x.text)));   // vm 배열 → 이 쪽 배열
        const ex = "하트해변은 연안 위험지수 '매우 높음'으로 경계 필요 수준이며, 방문객이 평소의 2.4배로 예상됩니다. 위험구역이 있고, 풍랑주의보 예비특보가 10월 18일 06~12시에 발효될 예정이어서 연안 상황 변화에 유의해야 합니다. 봉평해수욕장과 후정해수욕장은 연안 위험지수 '높음'으로 주의 필요 수준이며, 방문객이 각각 평소의 2.2배와 2.8배로 예상됩니다. 따라서 하트해변에는 경계가, 봉평해수욕장과 후정해수욕장에는 주의가 필요합니다.";
        const segs = H(ex, ['하트해변', '봉평해수욕장', '후정해수욕장']);
        assert.equal(segs.map((x) => x.text).join(''), ex, '토막을 이으면 원문 그대로');
        assert.deepStrictEqual(on(segs), ['b:하트해변은', "lv3:'매우 높음'", 'lv3:경계 필요', 'b:방문객이 평소의 2.4배로 예상', 'warn-pre:풍랑주의보 예비특보가 10월 18일 06~12시에 발효될 예정', 'b:봉평해수욕장과 후정해수욕장은', "lv2:'높음'", 'lv2:주의 필요', 'b:방문객이 각각 평소의 2.2배와 2.8배로 예상', 'lv3:경계', 'lv2:주의']);   // 마지막 두 개 = 「경계가,」·「주의가」(§11.10.20 덧붙임 8 — 화면은 이 문장을 (권고) 상자로 떼어 같은 칠하기)
        assert.deepStrictEqual(on(H(ex, [])).filter((x) => x.startsWith('b:') && x.includes('은')), [], '알려진 이름이 아니면 주어를 굵게 하지 않는다');
        assert.deepStrictEqual(on(H('제주도북부앞바다에는 풍랑주의보가 발효 중이어서 물결이 높습니다. 풍랑경보 해제 뒤 3시간입니다.', [])), ['warn-on:풍랑주의보가 발효 중', 'warn-rel:풍랑경보 해제'], '발효 중 = 빨강 · 해제는 2026-10-17(§11.10.16 소절 E1)부터 \'warn-rel\' 토막(화면이 「기상특보 현황」 링크 — 표가 없으면 종전처럼 강조 없음)');
        assert.deepStrictEqual(on(H('강풍주의보가 발효되어, 바람이 강합니다. 풍랑주의보가 21시에 발효될 예정입니다. 태풍경보 예비특보, 내일.', [])), ['warn-on:강풍주의보가 발효되어', 'warn-pre:풍랑주의보가 21시에 발효될 예정', 'warn-pre:태풍경보 예비특보'], '절 끝(쉼표·마침표)에서 멈춤');
        assert.deepStrictEqual(on(H("협재해수욕장은 방문객 평소의 1.8배(예상)이고 해양사고 위험예보 '보통'·혼잡 예보 '매우높음'입니다.", ['협재해수욕장'])), ['b:협재해수욕장은', 'b:방문객 평소의 1.8배(예상)', "lv:'보통'", "lv:'매우높음'"], '앱에 색이 없는 단계 이름은 굵게만');
        assert.deepStrictEqual(on(H('제주도북부앞바다·제주도서부앞바다(232해구)는 유의파고 0.8m로 잔잔한 바다일 것으로 예상됩니다.', sb.window.StationBriefingRender.highlightNames(b))), ['b:제주도북부앞바다·제주도서부앞바다(232해구)는', 'b:유의파고 0.8m로 잔잔한 바다'], '해구 이름(특보구역 + 대해구)도 주어 · 바다 상태 결론 굵게(§11.10.20 덧붙임 4)');
    });
    await check('[§11.10.9-6] 마지막 「따라서 …」 → (권고) 줄(화면 splitAdvice — vm) · 문단이 없는 경우는 지금 규칙으로 생기지 않는다(연안 문단 = 연안 결론이 있을 때 늘, 해상 문단 늘)', () => {
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const S0 = sb.window.StationBriefingRender.splitAdvice, S = (t) => JSON.parse(JSON.stringify(S0(t)));
        assert.deepStrictEqual(S('하트해변은 경계 필요 수준입니다. 따라서 하트해변에는 경계가, 봉평해수욕장과 후정해수욕장에는 주의가 필요합니다.'), { body: '하트해변은 경계 필요 수준입니다.', advice: '하트해변에는 경계가, 봉평해수욕장과 후정해수욕장에는 주의가 필요합니다.' });
        assert.equal(S('옛 문단입니다. 따라서 a가 필요합니다. 그 뒤 문장.'), null, '「따라서」가 마지막 문장이 아니면 그대로'); assert.equal(S('따라서가 없는 문단입니다.'), null);
        for (const x of [hallim(), { ...hallim(), seaOnly: true, land: null }]) {
            const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }), S2 = bb.summary;
            assert.equal(!!S2.land, !!S2.analysis.land, '연안 결론이 있으면 연안 규칙 문단도 있다'); assert.ok(S2.analysis.sea, '해상 규칙 문단은 늘');
            for (const k of ['land', 'sea']) if (S2.analysis[k]) assert.ok(S(S2.analysis[k]), k + ' 규칙 문단은 「따라서」로 끝나 (권고) 줄로 뗄 수 있다');
        }
        // 서버 summary.advice 는 그대로 남긴다(AI 입력 shown·관리자 미리보기 등이 쓴다 — 화면 근거 칸에서만 뺐다)
        assert.ok(b.summary.land.advice && b.summary.sea.advice && AI.stationInput(b).shown.land.advice === b.summary.land.advice);
    });
    await check('[§11.10.9-7] 팝업 지도 재료 — summary.sea.haegu(대해구 이름·상자 — 상자가 있을 때만) · 지금 밀집 nowLineFrom(같은 스냅숏 격자·붐비는 격자 id·낡으면 null) · 강조 토막의 대해구 링크(대해구 2320 은 아님)', () => {
        assert.deepStrictEqual(b.summary.sea.haegu, [], '고정 자료는 해구 상자가 없다 — 화면이 짐작하지 않게 넣지 않음');
        const x = hallim(); x.sea.weather[232].box = I.haeguBox(232);
        const hb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }).summary.sea.haegu;
        assert.deepStrictEqual(hb, [{ major: '232', label: '232해구', name: '제주도북부앞바다·제주도서부앞바다(232해구)', box: I.haeguBox(232) }]); assert.equal(hb[0].box.length, 4);
        const { nowLineFrom } = require('../routes/station_briefing');
        const cells = [{ id: 'GR4_A', box: [129.4, 37.05, 129.425, 37.075], count: 27 }, { id: 'GR4_B', box: [129.425, 37.05, 129.45, 37.075], count: 8 }];
        const mb = { current: { status: 'ok', count: 35, gridCount: 2, cells, sourceAt: '2026-10-17T20:45:00+09:00' }, regions: [{ location: '죽변항 북서방 0.7해리 해역(69-9해구)', point: { lon: 129.41, lat: 37.06 }, current: { count: 27 } }, { location: '조용한 해역', point: { lon: 129.43, lat: 37.06 }, current: { count: 8 } }] };
        const n = nowLineFrom(mb);
        assert.deepStrictEqual([n.count, n.gridCount, n.cells, n.busiest], [35, 2, cells, { name: '죽변항 북서방 0.7해리 해역(69-9해구)', count: 27, id: 'GR4_A' }]);
        assert.equal(n.text, '20:45 기준 관할 해역 선박 35척 · 선박이 있는 해역 격자 2개\n죽변항 북서방 0.7해리 해역(69-9해구) 27척 — 충돌·접촉 주의');
        assert.equal(nowLineFrom({ ...mb, current: { ...mb.current, status: 'stale' } }), null); assert.equal(nowLineFrom({ ...mb, regions: [] }).busiest, null, '14척 이상 해역이 없으면 둘째 줄 없음');
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        // 옛 판 글(「대해구 75」 꼴 — 규칙 v20 전 저장 판)도 그대로 링크 — 새 꼴 「75해구」의 경계는 [§11.10.22-A] 가 본다
        const segs = JSON.parse(JSON.stringify(sb.window.StationBriefingRender.highlightSegments('경북북부앞바다(대해구 75)는 잔잔합니다. 대해구 75 와 대해구 750 은 다릅니다.', ['경북북부앞바다'], [{ text: '경북북부앞바다(대해구 75)', key: '75' }, { text: '대해구 75', key: '75' }])));
        assert.deepStrictEqual(segs.filter((x) => x.cls).map((x) => x.cls + ':' + x.text + ':' + (x.key || '')), ['link:경북북부앞바다(대해구 75):75', 'link:대해구 75:75']);
    });
    await check('[§11.10.9-8] 머리 글 「10월 17일 17:30 기준 브리핑 (다음 갱신 23:00 또는 특보 변경 시)」 — 시각은 제목과 같은 판 시각 · 다음 갱신 = 다음 정시 판 공개 시각(nextPublishAt, 오늘이 아니면 「내일」) · 판 종류·생성 시각 없음 · 라우터가 nextPublishAt 을 준다', async () => {
        const t = (h) => Date.parse('2026-10-17T' + h + ':00+09:00');
        assert.deepStrictEqual(['06:00', '07:30', '17:40', '22:59', '23:00', '23:30'].map((h) => R.nextPublishAt(t(h))), ['2026-10-17T07:30:00+09:00', '2026-10-17T17:30:00+09:00', '2026-10-17T23:00:00+09:00', '2026-10-17T23:00:00+09:00', '2026-10-18T07:30:00+09:00', '2026-10-18T07:30:00+09:00']);
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const SR = sb.window.StationBriefingRender, ev = { edition: 'evening', publishAt: '2026-10-17T17:30:00+09:00', generatedAt: '2026-10-17T17:10:05+09:00', targetDate: '2026-10-17' };
        assert.equal(SR.subtitleText(ev, R.nextPublishAt(t('18:00')), t('18:00')), '다음 갱신 23:00 또는 특보 변경 시');   // 2026-10-19 판 날짜·시각 글 뺌(§11.10.44)
        assert.equal(SR.titleText(ev), '17:30 AI 연안 안전 브리핑', '제목과 같은 시각');
        const mn = { edition: 'manual', generatedAt: '2026-10-17T18:31:20+09:00', targetDate: '2026-10-17' };
        assert.equal(SR.subtitleText(mn, R.nextPublishAt(t('18:40')), t('18:40')), '다음 갱신 23:00 또는 특보 변경 시', '관리자 판 — 「관리자 즉시 실행 판」·「생성」 없음');
        const nt = { edition: 'night', publishAt: '2026-10-17T23:00:00+09:00', generatedAt: '2026-10-17T22:40:00+09:00', targetDate: '2026-10-18' };
        assert.equal(SR.subtitleText(nt, R.nextPublishAt(t('23:05')), t('23:05')), '다음 갱신 내일 07:30 또는 특보 변경 시');
        assert.equal(SR.subtitleText(ev, null, t('18:00')), '', 'nextPublishAt 이 없으면 빈 글(머리 글 줄 없음)');
        // 라우터 — GET /api/station-briefing 응답에 nextPublishAt(가짜 시계)
        const express = require('express'), { createRouter } = require('../routes/station_briefing');
        const fake = { readConfig: () => ({ exposure: 'user' }), stations: () => [{ key: 'k' }], pick: () => ({ date: '2026-10-17', briefing: null }) };
        const app = express(); app.use(createRouter({ service: fake, isAdminDevice: () => false, verifyToken: () => false, clock: () => t('17:40') }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
        try { const j = await (await fetch('http://127.0.0.1:' + server.address().port + '/api/station-briefing?station=k')).json(); assert.equal(j.nextPublishAt, '2026-10-17T23:00:00+09:00', JSON.stringify(j)); } finally { server.close(); }
    });
    // ── §11.10.13(2026-10-17 사용자 결정 — 영목파출소 「해상 분석」 화면): 해역 카드 [사고현황('21~'25년)] · [기상 예보](바다 상태 흐름, 「기준」 없음) · [권고] 맨 끝 · AI 입력도 같은 글 ──
    // 영목 꼴 고정 자료: 저녁 판(17:10 → 15·18·21시 칸) · 해양사고 위험예보 '주의' 18·21시 · 174해구 예보 0.1m·7.5m/s 안팎 · 사고 9건(충돌 5·전복 2·좌초 1·침수 1, 사망·실종 0)
    const yWin = R.editionWindow('evening', Date.parse('2026-10-17T17:10:00+09:00'));
    const yIn = (hist, rows) => seaOnlyInput({ regions: [region(1, { [at(18)]: { accident: '주의' }, [at(21)]: { accident: '주의' } }, { haegu: { major: 174, sub: 3, label: '174-3' }, zone: { name: '안면도 서쪽 평수구역', kind: 'sub' }, zones: ['안면도 서쪽 평수구역'], history: hist })],
        weather: { 174: { label: '174해구', rows: rows || [[15, 0.1, 7.5], [18, 0.1, 7.2], [21, 0.1, 6.8]].map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } } });
    const yHist = { from: '2021-01-01', to: '2025-12-31', count: 9, types: { '충돌': 5, '전복': 2, '좌초': 1, '침수': 1 }, topTypes: [{ type: '충돌', count: 5 }, { type: '전복', count: 2 }, { type: '좌초', count: 1 }], death: 0, missing: 0 };
    await check('[§11.10.13-1] [사고현황(\'21~\'25년)] = 유형 전부(상위 3개만이 아님) 「충돌 5건, 전복 2건, 좌초 1건, 침수 1건 | 인명피해 사망 0명, 실종 0명」 · 특보구역·해구 없음 · 「… 사고가 많이 기록되었습니다」 · [권고] = 카드 창 + 꼬리표 근거', () => {
        const c = R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
        assert.equal(c.traits.label, "사고현황('21~'25년)");
        assert.equal(c.traits.text, '충돌 5건, 전복 2건, 좌초 1건, 침수 1건 | 인명피해 사망 0명, 실종 0명');
        assert.ok(!/평수구역|174-3|해구/.test(c.traits.text), '특보구역·해구는 뺌(사용자 「안면도 서쪽 평수구역, 173-3해구 빼고」)');
        assert.deepStrictEqual(c.traits.history.types.map((t) => t.type + t.count), ['충돌5', '전복2', '좌초1', '침수1'], '많은 순 → 같으면 이름 순');
        assert.equal(c.historyNote, '이 해역에서는 집계 기간 중 충돌 사고가 많이 기록되었습니다.');
        assert.equal(c.window, '18~24시'); assert.equal(c.advice, "18~24시 이 해역은 해양사고 위험예보 '주의'(KOMSA) 근거로 운항 시 주의가 요구됩니다.", '[권고] 창은 카드 창(사용자 예시 「21~24시」가 아니라 카드 window) · 근거는 배지 꼴(§11.10.15)');
        assert.equal(c.sentence, c.advice + ' ' + c.historyNote, '옛 화면용 sentence 는 둘을 이은 꼴');
        // 사망·실종이 있으면 그 수, 연도는 자료 기간 그대로
        const d = R.seaHistoryRow({ ...yHist, from: '2020-01-01', to: '2024-12-31', death: 2, missing: 1 }, true);
        assert.equal(d.label + ' ' + d.text, "사고현황('20~'24년) 충돌 5건, 전복 2건, 좌초 1건, 침수 1건 | 인명피해 사망 2명, 실종 1명");
    });
    await check('[§11.10.13-2] [기상 예보] 바다 상태 흐름(seaStateFlow) — 3시간 칸마다 SEA_STATE 칸을 견줘 처음 바뀌는 칸만 · 「기준」 없음 · 괄호에 창 최대값과 해구', () => {
        const f = (rows, t = '2026-10-17') => R.seaStateFlow(rows.map(([h, wh, ws, d]) => ({ at: at(h, d), wh, ws })), '174해구', t);
        assert.equal(f([[18, 0.1, 7.5], [21, 0.1, 7.2]]), '유의파고 0.1m·풍속 7.5m/s로 잔잔한 바다일 것으로 예상됩니다(174해구 예보).', '내내 같은 칸');
        assert.equal(f([[15, 1.2, 9], [18, 1.6, 10]]), '유의파고 1.6m·풍속 10m/s로 물결이 다소 높고 바람이 다소 강할 것으로 예상됩니다(174해구 예보).', '값은 바뀌어도 칸이 같으면 바뀜 없음');
        // 사용자 예시 「21시까지 잔잔하다가 0시부터 물결이 다소 높아지고 바람이 강해질」 — 밤 판(대상 날짜 = 내일)이면 오늘 칸에 날짜가 붙는다(다른 글과 같은 규칙)
        assert.equal(f([[21, 0.4, 6], [0, 1.6, 12, '2026-10-18'], [3, 1.5, 11, '2026-10-18']], '2026-10-18'), '10월 17일 21시까지 잔잔하다가 0시부터 물결이 다소 높아지고 바람이 강해질 것으로 예상됩니다(유의파고 1.6m·풍속 12m/s, 174해구 예보).');
        assert.equal(f([[15, 0.4, 6], [18, 0.5, 6], [21, 1.6, 12]]), '18시까지 잔잔하다가 21시부터 물결이 다소 높아지고 바람이 강해질 것으로 예상됩니다(유의파고 1.6m·풍속 12m/s, 174해구 예보).');
        // 처음 바뀐 칸 뒤 더 나빠지면: 시작 시각은 처음 바뀐 칸, 말은 창 최대 칸(괄호 최대값과 같은 칸) — 고정 자료 232(0.8/5 → 1.0/6 → … → 2.6/14 → 1.8/10)
        assert.equal(R.weatherFlow(hallim().sea.weather[232].rows, '232해구', '2026-10-17').stateText, '6시까지 잔잔하다가 9시부터 물결이 높아지고 바람이 매우 강해질 것으로 예상됩니다(유의파고 2.6m·풍속 14m/s, 232해구 예보).');
        // 나아질 때: 둘 다 첫 칸이면 「잔잔해질」, 아니면 내린 축만 「낮아지·약해지」
        assert.equal(f([[15, 2.4, 9], [18, 0.8, 6]]), '15시까지 물결이 높고 바람이 다소 강하다가 18시부터 잔잔해질 것으로 예상됩니다(유의파고 2.4m·풍속 9m/s, 174해구 예보).');
        assert.equal(f([[15, 2.4, 9], [18, 1.2, 9]]), '15시까지 물결이 높고 바람이 다소 강하다가 18시부터 물결이 낮아질 것으로 예상됩니다(유의파고 2.4m·풍속 9m/s, 174해구 예보).');
        assert.equal(f([[15, 0.5, 12], [18, 0.5, 9]]), '15시까지 바람이 강하다가 18시부터 바람이 약해질 것으로 예상됩니다(유의파고 0.5m·풍속 12m/s, 174해구 예보).');
        // 한 축 자료가 없으면 있는 축만 · 값이 없는 칸은 건너뜀 · 둘 다 없으면 null
        assert.equal(f([[15, null, 5], [18, null, 9]]), '15시까지 바람이 약하다가 18시부터 바람이 다소 강해질 것으로 예상됩니다(풍속 9m/s, 174해구 예보).');
        assert.equal(f([[15, null, null], [18, 0.3, 4]]), '유의파고 0.3m·풍속 4m/s로 잔잔한 바다일 것으로 예상됩니다(174해구 예보).');
        assert.equal(f([[15, null, null]]), null);
        for (const t of [f([[21, 0.4, 6], [0, 1.6, 12, '2026-10-18']], '2026-10-18'), f([[18, 0.1, 7.5]])]) assert.ok(!/기준/.test(t), t);
    });
    await check('[§11.10.13-3] [기상 예보]·[그 밖의 근거] 줄 나누기 — 꼬리표(sourceLabel)와 같은 줄은 뺌(사용자 「첫번째 줄은 이미 위에서 표출」) · 특보 줄은 기상 예보로 · 해구 파고·풍속 줄은 흐름 문장이 있으면 뺌 · today.lines 는 그대로', () => {
        const yc = R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
        assert.deepStrictEqual([yc.today.weatherLines, yc.today.otherLines], [[], []], '영목 꼴: 꼬리표 줄 하나뿐이라 둘 다 빔');
        assert.equal(yc.today.forecast, '유의파고 0.1m·풍속 7.5m/s로 잔잔한 바다일 것으로 예상됩니다(174해구 예보).');
        assert.ok(yc.today.lines.includes('174해구 예보는 유의파고 0.1m·풍속 7.5m/s입니다.'), 'today.lines(AI 사실 목록·옛 화면)의 해구 흐름 글 — 규칙 v23 부터 「기준」 없음(§11.10.30, 종전 「…로 기준(유의파고 2m·풍속 12m/s) 미만입니다」)');
        assert.ok(!yc.today.lines.some((l) => /기준/.test(l)));
        const r1 = b.sea.cards[0];   // 한림 고정 자료 A:1001 — 꼬리표 = 해양사고 위험예보 '주의'
        assert.deepStrictEqual(r1.today.weatherLines, ['21~24시 제주도서부앞바다 풍랑주의보 예비특보(발효 예정 시각 이후)']);
        assert.deepStrictEqual(r1.today.otherLines, ["15~18시 혼잡 예보 '높음'(15시 혼잡지수 12.3) → 충돌·접촉 주의"]);
        assert.ok(r1.today.lines.some((l) => l.includes('해구 예보 유의파고')) && ![...r1.today.weatherLines, ...r1.today.otherLines].some((l) => l.includes('해구 예보 유의파고') || l.includes(r1.sourceLabel)));
        // 해구 예보 원천이 없으면 흐름 문장도 없음(지어내지 않는다) — 화면은 [기상 예보] 줄을 그리지 않는다
        const nz = R.buildBriefing({ ...yIn(yHist), sources: { accident: 'ok', congestion: 'ok', zoneForecasts: 'stale', warnings: 'ok' } }, yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
        assert.equal(nz.today.forecast, null);
    });
    await check('[§11.10.13-4] AI 입력 해역 evidence = 카드 줄과 같은 글(「기준」 없음) · 사고현황은 사망·실종이 둘 다 0 이면 인명피해 토막을 보내지 않음(「사망」을 허용 말로 풀지 않게)', () => {
        const ev = (bb) => AI.stationInput(bb).sea.top[0].evidence;
        const e1 = ev(b), r1 = b.sea.overviewTop[0];
        assert.deepStrictEqual(e1, [r1.overview.window + ' ' + r1.overview.label, ...r1.today.weatherLines, r1.today.forecast, ...r1.today.otherLines, "[사고현황('21~'25년)] 충돌 7건, 침수 5건, 외 6건 | 인명피해 사망 1명, 실종 0명"]);
        assert.ok(!e1.some((l) => /기준/.test(l)), e1.join(' / '));
        const x = hallim(); x.sea.regions.forEach((r) => { if (r.history && r.history.count) r.history.death = 0; }); x.land = null; x.seaOnly = true;
        const si0 = AI.stationInput(R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }));
        assert.ok(si0.sea.top[0].evidence.includes("[사고현황('21~'25년)] 충돌 7건, 침수 5건, 외 6건"), si0.sea.top[0].evidence.join(' / '));
        assert.ok(!si0.fact_terms.includes('사망'), '사망·실종 0 이면 「사망」은 입력에 없다 — ' + si0.fact_terms.join());
    });
    // ── §11.10.15(2026-10-17 사용자 결정 — 승인 시안 Sea.dc.html 카드 A~D): 해역 카드 출처별 배지 「{창} {예보 이름} '{등급}'({기관})」 + 상세 줄 · [권고] 근거 = 배지 꼴 ──
    const card15 = (slots, extra = {}, sea = {}, w = yWin) => R.buildBriefing(seaOnlyInput({ regions: [region(1, slots, { history: yHist, ...extra })], ...sea }), w, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
    // 상세 표(시안 ④판 사용자 확정 — {title, head, rows})를 한 줄 글로 줄여 비교: 「제목 — 칸 칸 · 칸 칸」, 등급 칸은 「주의#2」(글#색 단계)
    const dt15 = (d) => typeof d === 'string' ? d : d.title + ' — ' + d.rows.map((r) => r.map((c) => c && typeof c === 'object' ? c.text + '#' + c.rank : c).join(' ')).join(' · ');
    const pick15 = (c) => c.badges.map((g) => [g.text, g.rank, g.detail.map(dt15)]);
    await check('[§11.10.15-1] KOMSA 단독(시안 A) — 배지 하나 「18~24시 해양사고 위험예보 \'주의\'(KOMSA)」 · 글자 색 단계 = 주의(2) · 칸마다 같은 등급이면 상세 줄 없음 · 카드 딱지(rank·word)는 그대로 · [권고] 근거 = 배지 꼴', () => {
        const c = R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
        assert.deepStrictEqual(pick15(c), [["18~24시 해양사고 위험예보 '주의'(KOMSA)", 2, []]]);
        assert.deepStrictEqual([c.badges[0].source, c.badges[0].name, c.badges[0].level, c.badges[0].agency, c.badges[0].window], ['accident', '해양사고 위험예보', '주의', 'KOMSA', '18~24시']);
        assert.deepStrictEqual([c.rank, c.word], [2, '주의'], '카드 딱지 그대로');
        assert.equal(c.advice, "18~24시 이 해역은 해양사고 위험예보 '주의'(KOMSA) 근거로 운항 시 주의가 요구됩니다.");
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27');
    });
    await check('[§11.10.15-2] 섞인 경우(시안 C) — KOMSA 18시 \'주의\'·21시 \'경계\' + 혼잡 \'매우높음\' 두 칸: 배지 둘(위험예보 먼저) · 위험예보 창 = 경계 칸만 · 상세 줄 = 칸마다 등급 / 칸마다 혼잡지수(그 칸 가장 높은 시각) · 혼잡 글자 색 = 경계(3)', () => {
        const c = card15({ [at(18)]: { accident: '주의', congestion: { level: '매우높음', index: 45.14, at: at(18) } }, [at(21)]: { accident: '경계', congestion: { level: '매우높음', index: 32.91, at: at(22) } } });
        assert.deepStrictEqual(pick15(c), [
            ["21~24시 해양사고 위험예보 '경계'(KOMSA)", 3, ["KOMSA 해양사고 위험예보 — 18시 주의#2 · 21시 경계#3"]],
            ["18~24시 혼잡 예보 '매우높음'(KOMSA)", 3, ['KOMSA 혼잡 예보 — 18시 45.14 (매우높음)#3 · 22시 32.91 (매우높음)#3']],
        ]);
        assert.deepStrictEqual([c.rank, c.word], [3, '경계']);
        assert.ok(c.advice.startsWith("21~24시 이 해역은 해양사고 위험예보 '경계'(KOMSA) 단계이므로"), c.advice);
        // 같은 등급만 있어도 배지가 둘 이상이면 위험예보 상세 줄을 넣는다(사용자 「그 아래 상세사항으로 혼잡예보와 해양사고 위험예보 정보를 넣어주면」)
        const d = card15({ [at(18)]: { accident: '주의', congestion: { level: '높음', index: 12.5, at: at(19) } }, [at(21)]: { accident: '주의' } });
        assert.deepStrictEqual(pick15(d), [["18~24시 해양사고 위험예보 '주의'(KOMSA)", 2, ["KOMSA 해양사고 위험예보 — 18시 주의#2 · 21시 주의#2"]], ["18~21시 혼잡 예보 '높음'(KOMSA)", 2, ['KOMSA 혼잡 예보 — 19시 12.5 (높음)#2']]]);
        // KOMSA 단독이라도 칸마다 등급이 다르면 상세 줄(배지에 없는 「18시 '주의'」를 알린다)
        assert.deepStrictEqual(pick15(card15({ [at(18)]: { accident: '주의' }, [at(21)]: { accident: '경계' } }))[0][2], ["KOMSA 해양사고 위험예보 — 18시 주의#2 · 21시 경계#3"]);
    });
    await check('[§11.10.15-3] 혼잡만(시안 D) — 카드는 관심(1)인데 배지 글자 색은 그 예보 등급(매우높음 → 경계 3 · 높음 → 주의 2, 위험예측 지도 CONG 대응) · [권고] 「혼잡 예보 \'매우높음\'(KOMSA) 근거로 … 관심이」', () => {
        const c = card15({ [at(18)]: { congestion: { level: '매우높음', index: 45.14, at: at(18) } }, [at(21)]: { congestion: { level: '높음', index: 32.91, at: at(21) } } });
        assert.deepStrictEqual([c.rank, c.word], [1, '관심']);
        assert.deepStrictEqual(pick15(c), [["18~21시 혼잡 예보 '매우높음'(KOMSA)", 3, ['KOMSA 혼잡 예보 — 18시 45.14 (매우높음)#3 · 21시 32.91 (매우높음)#3']]], '창 = 매우높음 칸 · 상세 = 높음 이상 칸 전부');
        assert.equal(c.advice, "18~24시 이 해역은 혼잡 예보 '매우높음'(KOMSA) 근거로 운항 시 관심이 요구됩니다.");
        assert.deepStrictEqual(R.CONG_COLOR_RANK, { '높음': 2, '매우높음': 3 });
        assert.deepStrictEqual(card15({ [at(18)]: { congestion: { level: '보통', index: 5, at: at(18) } } }), undefined, '보통은 근거가 아니라 카드 없음');
    });
    await check('[§11.10.15-4] 기상 출처(시안 B) — 특보 「풍랑주의보 \'주의\'(기상청)」·경보 \'경계\'·예비특보·해제 뒤(등급 없음) · 해구 예보 「유의파고 …(기상청)」(기상청 해구 예보엔 등급이 없음) · 상세 = 특보구역·칸마다 상태 / 칸마다 파고·풍속', () => {
        const Z = { zone: { name: '안면도 서쪽 평수구역', kind: 'sub' } }, w = (o) => ({ warnings: [{ zone: '안면도 서쪽 평수구역', kind: '앞바다', type: '풍랑', level: '주의보', state: '발효', effective: { start: at(21), end: at(21), range: false }, release: null, ...o }] });
        const a = card15({}, Z, w({}));
        assert.deepStrictEqual(pick15(a), [['21~24시 풍랑주의보(기상청)', 2, []]], '단독·한결같음이면 상세 없음(시안 B) · 특보 등급 말 없음(시안 ④판 1)');
        assert.deepStrictEqual([a.badges[0].source, a.badges[0].sub, a.badges[0].agency], ['weather', 'warning', '기상청']);
        assert.equal(a.advice, '21~24시 이 해역은 풍랑주의보(기상청) 근거로 운항 시 주의가 요구됩니다.');
        assert.deepStrictEqual(pick15(card15({}, Z, w({ level: '경보' })))[0].slice(0, 2), ['21~24시 풍랑경보(기상청)', 3]);
        assert.deepStrictEqual(pick15(card15({}, Z, w({ state: '예비' })))[0].slice(0, 2), ['21~24시 풍랑주의보 예비특보(기상청)', 2]);
        // 발효 중 → 해제 예고 19:00 끝: 18시 칸 발효 중, 21시 칸은 해제 뒤 1시간(19~20시)이 걸치지 않아 단계 없음 · 15시 발효 시작 → 15·18시 「발효 중」
        const rel = card15({}, Z, w({ effective: { start: at(15), end: at(15), range: false }, release: { start: at(19), end: at(19), range: false } }));
        assert.deepStrictEqual(pick15(rel), [['15~21시 풍랑주의보(기상청)', 2, []]]);
        // 해제 뒤만(관심) — 등급 말 없음, 이름에 「해제 뒤」, 상세에 그 상태
        const gone = card15({ [at(21)]: { accident: '주의' } }, Z, w({ state: '해제', effective: null, release: { start: '2026-10-17T15:30:00+09:00', end: '2026-10-17T15:30:00+09:00', range: false } }));
        assert.deepStrictEqual(pick15(gone), [["21~24시 해양사고 위험예보 '주의'(KOMSA)", 2, ["KOMSA 해양사고 위험예보 — 21시 주의#2"]], ['15~18시 풍랑주의보 해제 뒤(기상청)', 1, ['기상청 안면도 서쪽 평수구역 풍랑주의보 — 15시 해제 뒤']]]);
        // 해구 예보(파고 2m·풍속 12m/s 이상 칸) — 넘은 축의 최대값, 상세는 칸마다 두 값
        const hz = card15({}, {}, { weather: { 232: { label: '232해구', rows: [[15, 2.4, 9], [18, 1.2, 13], [21, 0.8, 6]].map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } } });
        assert.deepStrictEqual(pick15(hz), [["15~21시 해구 예보 유의파고 '높음'·풍속 '강함'(기상청)", 1, ['232해구 예보 — 15시 2.4m (높음) 9m/s (다소 강함) · 18시 1.2m (다소 높음) 13m/s (강함)']]]);
        assert.equal(hz.badges[0].level, null);
    });
    await check('[§11.10.15-5] 순서 = 글자 색 단계 높은 것 먼저(시안 ④판 「나.」 — 종전 기여 단계 순), 같으면 위험예보 → 혼잡 → 기상 · 한림 고정 자료(주의 + 예비특보 + 혼잡 + 해구) · 끊긴 시간대는 「06~09시·21~24시」 · 낡은 원천은 배지 없음', () => {
        assert.deepStrictEqual(b.sea.cards[0].badges.map((g) => g.text), ["15~21시 해양사고 위험예보 '주의'(KOMSA)", "15~18시 혼잡 예보 '높음'(KOMSA)", '21~24시 풍랑주의보 예비특보(기상청)', "15~21시 해구 예보 유의파고 '높음'·풍속 '매우 강함'(기상청)"], '글자 색 순(주황 셋 → 노랑) · 같은 색이면 위험예보 → 혼잡 → 기상(시안 ④판 「나.」)');
        assert.deepStrictEqual(b.sea.cards[0].badges.map((g) => g.rank), [2, 2, 2, 1]);
        const gap = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(6)]: { accident: '주의' }, [at(21)]: { accident: '주의' } })] }), WIN, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.equal(gap.badges[0].text, "06~09시·21~24시 해양사고 위험예보 '주의'(KOMSA)");
        const stale = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '경계', congestion: { level: '매우높음', index: 30, at: at(9) } } })] }, { accident: 'ok', congestion: 'stale', zoneForecasts: 'ok', warnings: 'ok' }), WIN, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.deepStrictEqual(stale.badges.map((g) => g.source), ['accident'], '낡은 혼잡 원천은 배지도 없음');
        // 종전 필드(sourceLabel·window·today.*)는 그대로 — AI 입력·옛 화면이 쓴다
        assert.deepStrictEqual([b.sea.cards[0].sourceLabel, b.sea.cards[0].window], ["해양사고 위험예보 '주의'", '15~24시']);
    });
    // ── §11.10.15 「2026-10-17 사용자 확정(시안 ④판)」: 특보 등급 말 없음 · 해구 예보 = 바다 상태 말(숫자는 표) · 상세 = 표 · 순서 = 글자 색 ──
    await check('[§11.10.15-6] 시안 ④판 — ①특보 「풍랑주의보(기상청)」(등급 말·따옴표 없음, 색 단계는 그대로) ②해구 예보 「파고 \'높음\'·풍속 \'매우 강함\'」(넘은 축만·숫자·「기준」 없음 · 제목 = 서버 「{대해구}해구 예보」 · 표 칸 「2.4m (높음)」) ④상세 표 머리·등급 칸 색 ⑤혼잡 \'매우높음\'(빨강)이 위험예보 \'주의\'(주황)보다 먼저 · [권고] 근거는 카드 단계 근거 그대로', () => {
        const Z = { zone: { name: '안면도 서쪽 평수구역', kind: 'sub' } }, w = (o) => ({ warnings: [{ zone: '안면도 서쪽 평수구역', kind: '앞바다', type: '풍랑', level: '주의보', state: '발효', effective: { start: at(21), end: at(21), range: false }, release: null, ...o }] });
        // ① 특보 — 배지·basis 어디에도 따옴표 등급 없음, level 필드 null, 글자 색 단계(rank)는 주의보 2·경보 3 그대로
        for (const [lv, rk] of [['주의보', 2], ['경보', 3]]) {
            const g = card15({}, Z, w({ level: lv })).badges[0];
            assert.deepStrictEqual([g.text, g.basis, g.level, g.rank], ['21~24시 풍랑' + lv + '(기상청)', '풍랑' + lv + '(기상청)', null, rk]);
            assert.ok(!/'/.test(g.text + g.basis), g.text);
        }
        // ② 해구 예보 — 한 축만 넘으면 그 축만 · 숫자·단위·「기준」 없음 · 상세 제목은 서버가 대해구 번호로(「75해구 예보」) · 칸 = 숫자 + 말(SEA_STATE 경계 그대로)
        const wave = card15({}, { haegu: { major: 75, sub: 1, label: '75-1' } }, { weather: { 75: { label: '75해구', rows: [[15, 2.4, 9], [18, 3.1, 10]].map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } } }).badges[0];
        assert.equal(wave.text, "15~21시 해구 예보 유의파고 '매우 높음'(기상청)");
        assert.ok(!/\d|기준/.test(wave.text.replace(/^[\d~·시]+ /, '')), '배지에 숫자·「기준」 없음(앞 시간대 빼고) — ' + wave.text);
        assert.deepStrictEqual([wave.detail[0].title, wave.detail[0].head, wave.detail[0].rows], ['75해구 예보', ['시각', '유의파고', '풍속'], [['15시', '2.4m (높음)', '9m/s (다소 강함)'], ['18시', '3.1m (매우 높음)', '10m/s (다소 강함)']]]);
        const wind = card15({}, {}, { weather: { 232: { label: '232해구', rows: [{ at: at(15), wh: 0.6, ws: 14 }] } } }).badges[0];
        assert.deepStrictEqual([wind.text, wind.detail[0].rows], ["15~18시 해구 예보 풍속 '매우 강함'(기상청)", [['15시', '0.6m (낮음)', '14m/s (매우 강함)']]]);
        // 경계값 — 2.0m 「높음」(2.0~3.0 미만) · 3.0m 「매우 높음」 · 12m/s 「강함」(11~14 미만) · 11.9m/s 는 기준(12) 미만이라 풍속 축 없음
        assert.deepStrictEqual([[2.0, 12], [3.0, 11.9]].map(([wh, ws]) => card15({}, {}, { weather: { 232: { label: '232해구', rows: [{ at: at(15), wh, ws }] } } }).badges[0].text),
            ["15~18시 해구 예보 유의파고 '높음'·풍속 '강함'(기상청)", "15~18시 해구 예보 유의파고 '매우 높음'(기상청)"]);
        // ④ 상세 표 — 해양사고 위험예보 「시각 | 등급」(등급 칸 = 글 + 그 등급 색 단계) · 혼잡 「시각 | 혼잡지수」 · 특보 「시각 | 상태」(제목에 특보구역)
        const mix = card15({ [at(18)]: { accident: '주의', congestion: { level: '매우높음', index: 45.14, at: at(18) } }, [at(21)]: { accident: '경계', congestion: { level: '높음', index: 32.91, at: at(21) } } });
        const acc = mix.badges.find((g) => g.source === 'accident').detail[0], cg = mix.badges.find((g) => g.source === 'congestion').detail[0];
        assert.deepStrictEqual(acc, { title: 'KOMSA 해양사고 위험예보', head: ['시각', '등급'], rows: [['18시', { text: '주의', rank: 2 }], ['21시', { text: '경계', rank: 3 }]] }, '표 칸에는 따옴표 없음(사용자 「표 안에서는 \'와 같은 것은 빼도록 해줘.」)');
        assert.deepStrictEqual(cg, { title: 'KOMSA 혼잡 예보', head: ['시각', '혼잡지수'], rows: [['18시', { text: '45.14 (매우높음)', rank: 3 }], ['21시', { text: '32.91 (매우높음)', rank: 3 }]] });   // §11.10.20 덧붙임 21 — 지수 + 단계(DENSITY_CUTS) · 단계 색
        const wd = card15({ [at(21)]: { accident: '주의' } }, Z, w({ effective: { start: at(18), end: at(18), range: false } })).badges.find((g) => g.sub === 'warning').detail[0];
        assert.deepStrictEqual(wd, { title: '기상청 안면도 서쪽 평수구역 풍랑주의보', head: ['시각', '상태'], rows: [['18시', '발효 중'], ['21시', '발효 중']] });
        // ⑤ 순서 = 글자 색 — 혼잡 '매우높음'(빨강 3)이 위험예보 '주의'(주황 2)보다 먼저(시안 「나.」) · [권고] 근거는 카드 단계를 정한 위험예보 그대로
        const nb = card15({ [at(18)]: { accident: '주의', congestion: { level: '매우높음', index: 45.14, at: at(18) } }, [at(21)]: { accident: '주의' } });
        assert.deepStrictEqual(nb.badges.map((g) => [g.source, g.rank]), [['congestion', 3], ['accident', 2]]);
        assert.equal(nb.advice, "18~24시 이 해역은 해양사고 위험예보 '주의'(KOMSA) 근거로 운항 시 주의가 요구됩니다.");
        // 빨강 → 주황 → 노랑: 위험예보 '경계'(3) · 특보 주의보(2) · 해구 예보(1 — 특보가 발효 중인 칸은 해구 예보 근거가 아니어서 다른 칸)
        const tri = card15({ [at(15)]: { accident: '경계' } }, Z, { ...w({}), weather: { 232: { label: '232해구', rows: [{ at: at(15), wh: 2.4, ws: 9 }] } } });
        assert.deepStrictEqual(tri.badges.map((g) => [g.sub, g.rank]), [['accident', 3], ['warning', 2], ['zoneForecast', 1]]);
    });
    // ── §11.10.16(2026-10-17 사용자 결정 — 시안 댓글): 단계 이름 「필요」 없음 · [권고]·(권고) 「요구됩니다」 · 간출암 줄 두 문장 · 「다만,」 ──
    await check('[§11.10.16-1] 단계 이름에서 「필요」를 뺐다 — WORD 「관심·주의·경계」(평소 수준 그대로) · 결론 「단계는 "주의"입니다」 · 카드·시간 막대·관광지·근거 표·KOMSA 단계 · 규칙 분석 「주의 수준」 · 브리핑 어디에도 「주의 필요」 꼴 없음', () => {
        assert.deepStrictEqual(R.WORD, ['', '관심', '주의', '경계']);
        assert.equal(R.levelWord(0, [], 4), '평소 수준'); assert.equal(R.levelWord(2, [], 4), '주의');
        assert.equal(b.summary.land.headline, '오늘 한림파출소 관할 연안의 단계는 "주의"입니다.'); assert.equal(b.summary.sea.headline, '오늘 한림파출소 관할 해상의 단계는 "주의"입니다.');
        const words = [...new Set(b.sea.cards.map((c) => c.word).concat(b.land.cards.map((c) => c.word), b.sea.timeBar.map((s) => s.word)))];
        assert.ok(words.includes('주의') && words.every((w) => ['평소 수준', '관심', '주의', '경계'].includes(w)), words.join());
        assert.ok(b.summary.land.raised.rows.every((r) => ['관심', '주의', '경계'].includes(r.word)));
        assert.ok(/주의 수준이며/.test(b.summary.analysis.land) && /로 주의 수준입니다\./.test(b.summary.analysis.sea), b.summary.analysis.land + ' / ' + b.summary.analysis.sea);
        assert.ok(!/(?:관심|주의|경계) 필요/.test(JSON.stringify(b)), '브리핑 JSON 에 「주의 필요」 꼴 없음 — ' + (JSON.stringify(b).match(/.{30}(?:관심|주의|경계) 필요.{10}/) || [''])[0]);
        const x = hallim(); x.sea.regions = [x.sea.regions[0]]; x.sea.weather = {}; x.sea.warnings = []; x.land = null; x.seaOnly = true;   // 위험예보만 '주의' 해역(기상·혼잡 겹침 없음)
        x.sea.regions[0] = { ...x.sea.regions[0], slots: { [at(18)]: { accident: '주의', congestion: null } } };
        const k = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual(k.summary.sea.accidentOnly.map((g) => g.word), ['주의'], 'KOMSA 배지 단계 말(화면 「N개 해역 주의(KOMSA 예보)」)');
    });
    await check('[§11.10.16-2] [권고]·(권고) 끝 「요구됩니다」 — 해역 카드 advice(경계 두 꼴 포함) · 연안·해상 결론 권고 · 규칙 분석 마지막 「따라서」 문장 · (물때)·(고립 주의) 줄은 「필요합니다」 그대로(사용자 미정)', () => {
        assert.ok(b.sea.cards.every((c) => /요구됩니다\.$/.test(c.advice) && !/필요합니다/.test(c.advice)), b.sea.cards.map((c) => c.advice).join(' / '));
        for (const t of [b.summary.land.advice, b.summary.sea.advice]) assert.ok(/요구됩니다\.$/.test(t) && !/필요합니다/.test(t), t);
        for (const t of [b.summary.analysis.land, b.summary.analysis.sea]) { const last = AI.sentences(t).pop(); assert.ok(/^따라서 .+ 요구됩니다\.$/.test(last), last); }
        // (고립 주의) 「…으로 확인 및 주의가 요구됩니다.」(§11.10.20 덧붙임 — 종전 「필요합니다」) — [§11.10.10-2] 가 고정한다
        // 경계 카드 두 꼴(공단 사고위험 예보·기상청 특보)
        const g = hallim(); g.sea.regions[0].slots[at(15)] = { accident: '경계', congestion: { level: '높음', index: 12.3, at: at(15) } };
        const gc = R.buildBriefing(g, WIN, { generatedAt: R.isoKst(T0) }).sea.cards.find((c) => c.rank === 3);
        assert.ok(gc && gc.advice.endsWith('공단 사고위험 예보를 확인하고 운항 시 경계가 요구됩니다.'), gc && gc.advice);
    });
    await check('[§11.10.16-3] (물때) 간출암 줄 — 「…사이 물에 잠깁니다.」 + 「바위 위 낚시·채취 중 고립에 주의가 요구됩니다.」 두 문장(「—」 없음, 화면이 「다.」 뒤를 줄바꿈)', () => {
        const tide = { ...tideFx, rocks: { count: 2, first: '02:40', last: '16:41', items: [{ id: 812, lat: 33.4, lon: 126.2, v: 0.9, times: ['02:40'] }] } };
        const line = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [], hazardOnly: [] }, tide }, WIN, { generatedAt: R.isoKst(T0) }).summary.tide[1];
        assert.equal(line, '관할 내 잠기는 바위(간출암) 2곳이 02:40~16:41 사이 물에 잠깁니다. 바위 위 낚시·채취 중 고립에 주의가 요구됩니다.');
        assert.ok(!line.includes('—')); assert.equal(AI.sentences(line).length, 2);
    });
    await check('[§11.10.16-4] 「다만,」 — 해상 규칙 분석의 「다만」 뒤 쉼표(잔잔한 해구 + 기상청 단기 전망 특이사항) · 지시문 규칙(「다만,」·「요구됩니다」·단계 말 「관심·주의·경계」) · 검증 판 v10·지시문 판 v11', () => {
        const x = hallim(); x.sea.regions = []; x.sea.warnings = []; x.sea.weather = { 5099: { label: '5099해구', rows: [{ at: at(9), wh: 0.4, ws: 6.9 }, { at: at(12), wh: 0.3, ws: 5 }] } };
        const s = R.buildBriefing({ ...x, zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()) }, WIN, { generatedAt: R.isoKst(T0) }).summary.analysis.sea;
        assert.ok(/ 다만, 기상청 단기 전망에 「/.test(s) && !/다만 [^,]/.test(s), s);
        const p = AI.buildPrompt(AI.batchInput([AI.stationInput(b)], null));
        assert.ok(p.includes('「다만」 뒤에 쉼표를 찍는다') && p.includes('「요구됩니다.」로 끝난다') && p.includes('다만, 오늘 오후부터') && !/(?:관심|주의|경계) 필요/.test(p.split('\n\n')[0]), '지시문');
        const j = JSON.parse(p.slice(p.indexOf('\n\n{') + 2));
        assert.deepStrictEqual([j.rules.last_sentence, j.rules.level_words], ['따라서 … 요구됩니다.', ['관심', '주의', '경계']]);
    });
    await check('[§11.10.16-5] 검증 — 마지막 「따라서」 문장이 「…필요합니다.」면 shape:no-conclusion(「요구됩니다.」만 통과) · 이유 글 · 「주의 수준」·「주의가 요구됩니다」 단계 말 검사는 그대로(높여 쓰면 실패)', () => {
        const si = AI.stationInput(b), ok = AI.validateOverview(good, si);
        assert.ok(ok.ok, ok.errors.join(','));
        const old = AI.validateOverview({ ...good, sea: good.sea.replace(/요구됩니다\.$/, '필요합니다.') }, si).errors;
        assert.deepStrictEqual(old, ['shape:sea-no-conclusion']);
        assert.equal(AI.explainError('shape:sea-no-conclusion'), 'shape:sea-no-conclusion — 해상 분석의 마지막 문장이 「따라서 … 요구됩니다.」 꼴이 아니다');
        assert.ok(AI.validateOverview({ ...good, sea: good.sea.replace(/주의가 요구됩니다\.$/, '경계가 요구됩니다.') }, si).errors.some((e) => /^level/.test(e)), '경계로 높여 쓰면 실패');
    });
    // ── §11.10.16 추가 결정(2026-10-17 사용자 — 원문은 설계서 §11.10.16 소절): A 「관광지 N곳 자료 확인 불가」 화면 줄 뺌 · B 카드 상한 10 없앰 · D 「특별 상황」 칸 없앰(근거 줄에 전부) ──
    await check('[§11.10.16-A] 「관광지 N곳 자료 확인 불가」 — 서버 자료(land.failedSpots)는 그대로 남는다(화면 줄만 뺌 — UI 시험이 본다) · AI 입력에는 원래 없음(reviewed_spots 는 받은 곳만)', () => {
        const x = hallim(); x.land.spots[1] = { ...x.land.spots[1], missing: ['detail'] };
        const fb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([fb.land.failedSpots, fb.land.reviewedSpots], [1, 3]);
        const si = AI.stationInput(fb); assert.ok(!/확인 불가|failed/.test(JSON.stringify(si.land)), JSON.stringify(si.land));
    });
    await check('[§11.10.16-B] 카드 상한 없음 — 관심 이상 해역 13·관광지 12 → 카드 13·12(단계별 수 = 전체 수) · AI 입력은 카드 수와 무관(총평 후보 3곳까지만 — 카드 10장으로 자른 판과 같은 입력)', () => {
        const x = hallim(), r0 = x.sea.regions[0], s0 = x.land.spots[0];
        x.sea.regions = Array.from({ length: 13 }, (_, i) => ({ ...JSON.parse(JSON.stringify(r0)), rid: 'A:' + (3000 + i), accidentGridId: String(3000 + i), lat: 33.30 + i * 0.004, slots: i % 2 ? { [at(9)]: { accident: '주의' } } : r0.slots }));
        x.land.spots = Array.from({ length: 12 }, (_, i) => ({ ...JSON.parse(JSON.stringify(s0)), id: '50110|가상' + i, name: '가상관광지' + pad(i), index: i < 4 ? 72 : 41, band: i < 4 ? '높음' : '다소 높음' }));
        const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([bb.sea.attentionRegions, bb.sea.cards.length, bb.land.attentionSpots, bb.land.cards.length], [13, 13, 12, 12]);
        const by = (cards) => [1, 2, 3].map((k) => cards.filter((c) => c.rank === k).length);
        assert.deepStrictEqual(by(bb.land.cards), [bb.land.attentionByRank[1], bb.land.attentionByRank[2], bb.land.attentionByRank[3]], '관광지 단계별 카드 수 = 단계별 전체 수');
        assert.equal(by(bb.sea.cards).reduce((a, n) => a + n, 0), 13);
        const cut = { ...bb, sea: { ...bb.sea, cards: bb.sea.cards.slice(0, 10) }, land: { ...bb.land, cards: bb.land.cards.slice(0, 10) } };
        assert.deepStrictEqual(AI.stationInput(bb), AI.stationInput(cut), 'AI 입력은 카드 10장으로 자른 판과 같다');
    });
    await check('[§11.10.16-E1·E2] 특보 — 「특별 상황」 칸 없음 · 해제 예고 2·예비특보 2건이면 표 「기상특보 현황」(특보구역 | 특보 | 시각) 4행 전부(해제 예고 → 예비특보, 예비특보 칸 노랑) · 근거 줄에는 없음 · 해제가 있으면 창 맨 아래 한 문장(RELEASE_NOTE) · 규칙 분석은 종류만 한 구절 · 서버 b.special 은 AI 입력용으로 그대로', () => {
        const x = hallim();
        x.sea.warnings.push(
            { zone: '제주도남부앞바다', kind: '앞바다', type: '강풍', level: '주의보', state: '발효', effective: { start: '2026-10-16T20:00:00+09:00', end: '2026-10-16T20:00:00+09:00', range: false }, release: { start: at(12), end: at(12), range: false }, issued: { start: '2026-10-16T14:00:00+09:00', end: '2026-10-16T14:00:00+09:00', range: false } },
            { zone: '제주도남쪽먼바다', kind: '먼바다', type: '풍랑', level: '주의보', state: '예비', effective: { start: at(18), end: at(18), range: false }, release: null });
        const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }), sp = bb.special, Wt = bb.summary.sea.warnings;
        assert.equal(sp.length, 4, sp.map((y) => y.title).join(' / '));
        assert.deepStrictEqual([Wt.title, Wt.head], ['기상특보 현황', ['특보구역', '특보', '시각']]);
        assert.deepStrictEqual(Wt.rows, [['제주도북부앞바다', '풍랑주의보', '06~09시 해제 예고'], ['제주도남부앞바다', '강풍주의보', '12:00 해제 예고'], ['제주도서부앞바다', { text: '풍랑주의보 예비특보', rank: 1 }, '21~24시 발효 예정'], ['제주도남쪽먼바다', { text: '풍랑주의보 예비특보', rank: 1 }, '18:00 발효 예정']]);
        assert.deepStrictEqual([Wt.kinds, Wt.short, Wt.issued], [['release', 'release', 'prewarn', 'prewarn'], '해제 예고 2곳 · 예비특보 2곳', '기상청 10월 16일 14:00 발표']);
        assert.equal(Wt.note, '특보가 풀리면 출항이 몰릴 수 있으며, 2020~2025년 특보 해제 뒤 이틀 동안 전복·침몰·침수·표류 사고가 평소보다 약 1.2~1.3배 많았습니다.');
        assert.ok(!JSON.stringify(Wt.rows).includes("'"), '표 칸에 따옴표 없음');
        assert.ok(!bb.summary.sea.basis.some((t) => sp.some((y) => y.title === t)), '근거 줄에는 없음(표로 묶음)');
        // 규칙 분석 — 종류만(구역·시각 없음)
        assert.ok(bb.summary.analysis.sea.includes('풍랑주의보 해제 예고, 강풍주의보 해제 예고와 예비특보가 있어 상황 변화에 유의해야 합니다.'), bb.summary.analysis.sea);
        assert.ok(b.summary.analysis.sea.includes('풍랑주의보 해제 예고와 예비특보가 있어 상황 변화에 유의해야 합니다.') && !/기상특보 소식|해제 예고\(| — \d/.test(b.summary.analysis.sea), b.summary.analysis.sea);
        assert.deepStrictEqual([R.warnPhrase([{ kind: 'prewarn', title: 'Z 강풍주의보 예비특보 — 18:00 발효 예정' }]), R.warnPhrase([{ kind: 'released', title: 'Z 풍랑주의보 — 07:30 해제' }]), R.warnPhrase([])], ['강풍주의보 예비특보가 있어', '풍랑주의보 해제 소식이 있어', null]);
        // 해제가 없으면 note 없음 · 특보가 없으면 표 없음
        const y = hallim(); y.sea.warnings = [y.sea.warnings[1]]; const yb = R.buildBriefing(y, WIN, { generatedAt: R.isoKst(T0) });
        assert.deepStrictEqual([yb.summary.sea.warnings.note, yb.summary.sea.warnings.short], [null, '예비특보 1곳']);
        const z = hallim(); z.sea.warnings = []; assert.equal(R.buildBriefing(z, WIN, { generatedAt: R.isoKst(T0) }).summary.sea.warnings, null);
        assert.ok(sp.every((q) => q.kind === 'prewarn' || q.lines.length === 2), '서버 special 은 그대로(해제 쪽은 RELEASE_LINES 두 줄)');
        assert.equal(AI.stationInput(bb).special.length, 4, 'AI 입력 special 그대로');
        // AI 지시문(sb-prompt-v12) — 특보는 종류만 짧게 · 그 꼴의 문장은 검증을 통과한다(가짜 응답 — 실제 AI 호출 없음)
        const pr = AI.buildPrompt(AI.batchInput([AI.stationInput(b)], null));
        assert.ok(pr.includes('특보(해제 예고·이미 해제·예비특보·발효 중)는 종류만 짧게') && pr.includes('「풍랑주의보 해제 예고와 예비특보가 있어 상황 변화에 유의해야 합니다.」') && AI.PROMPT_VERSION === 'sb-prompt-v18', '지시문(v12 에서 넣고 v13 에서 표 S5 로 옮김 — §11.10.22 에서 v15 · §11.10.25 에서 v16)');
        const g2 = { ...good, sea: good.sea.replace('21시부터는 제주도서부앞바다 풍랑주의보 예비특보 시각에 들어갑니다.', '풍랑주의보 해제 예고와 예비특보가 있어 상황 변화에 유의해야 합니다.') };
        assert.notEqual(g2.sea, good.sea); const v2 = AI.validateOverview(g2, AI.stationInput(b)); assert.ok(v2.ok, v2.errors.join(','));
    });
    await check('[§11.10.16-E1] 연안 특보 표 — 관광지 그날 특보(notices.detail·prelim)·해제 뒤를 특보구역(warnZone)별로 · 구역을 모르면 「—」 · 연안 규칙 분석도 특보는 종류만(괄호 시각 없음)', () => {
        const x = hallim(); const sp0 = x.land.spots[0];
        sp0.warnZone = '제주도';
        sp0.notices = { effective: ['강풍주의보'], prelim: ['풍랑주의보'], windMs: 9, detail: [{ name: '강풍주의보', state: '발효', issued: { start: at(5), end: at(5), range: false }, effective: { start: at(5), end: at(5), range: false }, release: { start: at(18), end: at(18), range: false } }, { name: '풍랑주의보', state: '예비', issued: { start: at(5), end: at(5), range: false }, effective: { start: '2026-10-18T00:00:00+09:00', end: '2026-10-18T06:00:00+09:00', range: true }, release: null }] };
        x.land.spots[1] = { ...x.land.spots[1], released: [{ name: '강풍주의보', at: at(7) }] };
        const lb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }), Lw = lb.summary.land.warnings;
        assert.deepStrictEqual(Lw.rows, [['제주도', '강풍주의보', '18:00 해제 예고'], ['—', '강풍주의보', '07:00 해제'], ['제주도', { text: '풍랑주의보 예비특보', rank: 1 }, '10월 18일 00~06시 발효 예정']]);
        assert.deepStrictEqual([Lw.issued, Lw.short, !!Lw.note], ['기상청 05:00 발표', '해제 예고 1곳 · 해제 1곳 · 예비특보 1곳', true]);
        const an = lb.summary.analysis.land;
        assert.ok(/강풍주의보 발효/.test(an) && /풍랑주의보 예비특보/.test(an) && !/발효 예정|해제 예고,| 발표\)/.test(an), an);
    });
    await check('[§11.10.16-E3] 해제 뒤가 근거인 해역 카드 [권고] — 「09~12시는 풍랑주의보가 풀린 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대이므로, 이 해역 운항 시 관심이 요구됩니다.」(「~근거로」 꼴 아님) · 배지는 그대로 「… 해제 뒤(기상청)」·상세 없음 · 다른 같은 단계 근거가 함께면 그 근거의 종전 꼴', () => {
        const Z = { zone: { name: '안면도 서쪽 평수구역', kind: 'sub' } }, rel = { warnings: [{ zone: '안면도 서쪽 평수구역', kind: '앞바다', type: '풍랑', level: '주의보', state: '해제', effective: null, release: { start: '2026-10-17T09:30:00+09:00', end: '2026-10-17T09:30:00+09:00', range: false } }] };
        const yW = R.editionWindow('morning', T0);
        const c = R.buildBriefing(seaOnlyInput({ regions: [region(1, {}, Z)], ...rel }), yW, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.deepStrictEqual([c.rank, c.badges.map((g) => [g.text, g.detail.length])], [1, [['09~12시 풍랑주의보 해제 뒤(기상청)', 0]]]);
        assert.equal(c.advice, '09~12시는 풍랑주의보가 풀린 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대이므로, 이 해역 운항 시 관심이 요구됩니다.');
        assert.ok(!/근거로/.test(c.advice));
        // 섞인 카드 — 같은 칸에 혼잡 '높음'(관심)도 있으면 혼잡 근거의 종전 꼴, 해제 뒤 문장은 쓰지 않는다
        const m = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { congestion: { level: '높음', index: 12, at: at(9) } } }, Z)], ...rel }), yW, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.equal(m.advice, "09~12시 이 해역은 혼잡 예보 '높음'(KOMSA) 근거로 운항 시 관심이 요구됩니다.");
        // 더 높은 근거(위험예보 '주의')가 있으면 그쪽(종전과 같음)
        const h = R.buildBriefing(seaOnlyInput({ regions: [region(1, { [at(9)]: { accident: '주의' } }, Z)], ...rel }), yW, { generatedAt: R.isoKst(T0) }).sea.cards[0];
        assert.equal(h.advice, "09~12시 이 해역은 해양사고 위험예보 '주의'(KOMSA) 근거로 운항 시 주의가 요구됩니다.");
    });
    // ── §11.10.17 「AI 문장 규칙(사용자 지적 누적)」 표 — 줄마다: 지시문에 있음 · 검사기가 잡음/보정함 · 규칙 문단이 어기지 않음(실제 AI 호출 없음 — 가짜 어댑터) ──
    await check('[§11.10.17-1] 지시문(sb-prompt-v13)에 표의 S1~S13 이 모두 있다(연안·해상 공통 문장 규칙 묶음)', () => {
        const pr = AI.buildPrompt(AI.batchInput([AI.stationInput(b)], null)), head = pr.split('\n\n')[0];
        const want = ['S1 단계 말 뒤에 「필요」를 붙이지 않는다', 'S2 마지막 「따라서」 문장', '「…가 요구됩니다.」로 끝낸다', 'S3 바다 상태는 「기준」·기준값', 'S4 「다만」으로 시작하는 문장은 「다만,」', 'S5 특보는 종류만 짧게',
            'S6 권고에서 이유를 두 번 겹쳐 말하지 않는다', 'S7 특보 해제 직후를 말할 때는 「…가 풀린 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대」', 'S8 마지막 문장에서 해역 이름 꼬리', 'S9 해양사고 위험예보만 위험 단계인 해역',
            'S10 앞 문장에 이미 나열한 긴 해역·관광지 이름 목록', 'S11 해구는 sea.haegu_forecasts 의 name', 'S12 이름은 「해양사고 위험예보」', 'S13 「물이 차오르기 전에 나오세요」'];
        for (const w of want) assert.ok(head.includes(w), w);
        assert.deepStrictEqual([AI.PROMPT_VERSION, AI.VALIDATOR_VERSION], ['sb-prompt-v18', 'sb-validate-v48']);
        assert.ok(!/(?:관심|주의|경계) 필요/.test(head), '지시문 자체에 「주의 필요」 꼴 없음');
    });
    await check('[§11.10.17-2] 보정(polishOverview — 버리지 않고 고침): S1 「주의 필요 수준」 → 「주의 수준」 · S2 마지막 「…필요합니다.」 → 「…요구됩니다.」 · S4 「다만 」 → 「다만, 」 · 가운데 문장의 「주의가 필요합니다」·「필요성」은 그대로', () => {
        const o = { land: null, sea: '비양도 주변 해역은 주의 필요 수준입니다. 다만 오후에는 바람이 약해지며 관심 필요 해역은 없습니다. 운항에 주의가 필요합니다. 따라서 비양도 주변 해역 운항에 주의가 필요합니다.' };
        const p2 = AI.polishOverview(o);
        assert.equal(p2.sea, '비양도 주변 해역은 주의 수준입니다. 다만, 오후에는 바람이 약해지며 관심 해역은 없습니다. 운항에 주의가 필요합니다. 따라서 비양도 주변 해역 운항에 주의가 요구됩니다.');
        assert.notStrictEqual(p2, o); assert.ok(o.sea.includes('주의 필요 수준'), '원본은 그대로');
        assert.equal(AI.polishOverview({ land: '경계 필요성이 있습니다. 다만, 이미 쉼표.', sea: 'x' }).land, '경계 필요성이 있습니다. 다만, 이미 쉼표.');
        // 고친 글은 검증을 통과(S1·S2 검사에 걸리지 않음)
        const bad = { ...good, sea: good.sea.replace('주의가 요구됩니다.', '주의가 필요합니다.').replace('비양도 주변 해역 운항에 주의가 필요합니다. 21시부터는', '비양도 주변 해역은 주의 필요 수준입니다. 21시부터는') };
        assert.ok(!AI.validateOverview(bad, si).ok); assert.ok(AI.validateOverview(AI.polishOverview(bad), si).ok, AI.validateOverview(AI.polishOverview(bad), si).errors.join(','));
    });
    await check('[§11.10.25] 연안 권고 「A 인근 연안에서는 주의가」(사용자 「모충사 인근 연안에서는 주의가, … 인근 연안에서는 관심이 필요합니다.」 · 「전반적으로 수정해줘」) — 보정(polishOverview S16)·규칙 분석·서버 권고 · 해상 글은 그대로', () => {
        const pl = (land) => AI.polishOverview({ land, sea: '따라서 한림항에는 주의가 요구됩니다.' });
        let r = pl('모충사는 주의 수준입니다. 따라서 모충사에는 주의가, 제주 삼양동 유적과 국립제주박물관에는 관심이 필요합니다.');
        assert.equal(r.land, '모충사는 주의 수준입니다. 따라서 모충사 인근 연안에서는 주의가, 제주 삼양동 유적과 국립제주박물관 인근 연안에서는 관심이 요구됩니다.');
        assert.equal(r.sea, '따라서 한림항에는 주의가 요구됩니다.', '해상 글은 S16 대상 아님');
        assert.equal(pl('따라서 협재해수욕장에 주의가 요구됩니다.').land, '따라서 협재해수욕장 인근 연안에서는 주의가 요구됩니다.');
        assert.equal(pl('따라서 협재해수욕장·금능해수욕장 등에는 관심이 요구됩니다.').land, '따라서 협재해수욕장·금능해수욕장 등 인근 연안에서는 관심이 요구됩니다.');
        for (const keep of ['따라서 관할 연안에는 평소처럼 관심이 요구됩니다.', '따라서 돝섬해상유원지 인근 연안에서는 주의가 요구됩니다.', '따라서 협재해수욕장 주변에는 관심이 요구됩니다.', '모충사에는 주의가 필요합니다. 따라서 관할 연안사고에 평소처럼 관심이 요구됩니다.'])
            assert.equal(pl(keep).land, keep.replace(/필요합니다\.$/, '요구됩니다.'), '이미 연안·인근·주변이 있거나 마지막 문장이 아니면 그대로 — ' + keep);
        // 보정한 글도 검증 통과(이름 대목 판정 그대로)
        assert.ok(AI.validateOverview(AI.polishOverview(good), si).ok, AI.validateOverview(AI.polishOverview(good), si).errors.join(','));
        assert.deepStrictEqual([AI.PROMPT_VERSION, AI.VALIDATOR_VERSION, R.RULES_VERSION], ['sb-prompt-v18', 'sb-validate-v48', 'station-briefing-rules-v27']);
    });
    await check('[§11.10.25 덧] 지명 오판 고침(검증 v13 — 2026-10-18 08:03 운영 place:해제뒤에도·특보해제전후에도·예고돼있어이후에도) — 「…에도」·「오늘도」·방위 한 글자 앞부분(서서히·남아)은 지명 아님 · 가짜 섬 이름(「가짜도 앞바다」·「가짜도 북쪽 해상」·「가짜도 서해상」·「흑산도는」)은 계속 후보', () => {
        const names = (s) => AI.placeCandidates(s).map((x) => x.text);
        for (const s of ['풍랑주의보가 해제 뒤에도 해상에서는 파도가 높겠습니다.', '특보 해제 전후에도 앞바다는 물결이 높습니다.', '예고돼 있어 이후에도 해역 상황을 살펴야 합니다.', '오늘도 해상에는 바람이 강합니다.', '바람도 서서히 약해지겠습니다.', '물결도 남아 있겠습니다.', '파고도 동반해 높아집니다.', '가짜도 앞으로 나아집니다.'])
            assert.deepStrictEqual(names(s), [], s);
        assert.deepStrictEqual(names('가짜도 앞바다는 위험합니다.'), ['가짜도', '가짜도 앞바다']);
        for (const [s, n] of [['가짜도 북쪽 해상은', '가짜도'], ['차귀도 앞 갯바위', '차귀도'], ['가짜도 서해상', '가짜도'], ['흑산도는 주의', '흑산도'], ['가짜도 남부 해역', '가짜도']]) assert.ok(names(s).includes(n), s + ' → ' + names(s));
    });
    await check('[§11.10.25 덧 둘째] 2026-10-18 09:08 관리자 실행 거부 13건 — 관광지 이름 속 「A과 B」의 앞 조각(남해 가천 해변·항도몽돌해수욕장)·「예상돼·있어」 앞 낱말은 통과 · 지어낸 이름·입력에 없는 범위(09~18시)·한글 셈말(두 곳·세 곳)은 계속 실패', () => {
        // 실제 관광지 표: 두 이름 모두 남해파출소 관할(risk_spots.json)
        const spots = JSON.parse(fs.readFileSync(path.join(__dirname, '../config/coastal_safety/risk_spots.json'), 'utf8')).spots;
        for (const n of ['남해 가천 해변과 암수바위', '항도몽돌해수욕장과 항도방파제']) assert.equal((spots.find((x) => x.name === n) || {}).station, '남해파출소', n);
        const si = { name: '남해파출소', allowed_places: ['남해파출소', '사천해양경찰서', '남해 가천 해변과 암수바위', '항도몽돌해수욕장과 항도방파제', '천하몽돌해수욕장'], place_stems: ['남해'], kma_zones: [],
            allowed_number_keys: ['9~12|시', '9|시', '12|시', '15~18|시', '15|시', '18|시', '2|곳'], count_keys: { sea: [], land: [] }, levels: { sea: { 남해파출소: 0 }, land: {} }, land: null };
        const errs = (sea) => AI.validateOverview({ land: null, sea }, si).errors.filter((e) => !/^(?:shape|level)/.test(e));
        // 운영 거부(place:남해가천해변·항도몽돌해수욕장 — 4번 다)·(place:바람도예상돼해수욕장)·(place:있어해제직후에도 — 0c4bd1849 에서 이미 고침) → 통과
        for (const s of ['남해 가천 해변과 항도몽돌해수욕장에 사람이 많습니다.', '남해 가천해변에는 물결이 높습니다.', '항도몽돌해수욕장과 항도방파제 일대를 살핍니다.', '암수바위 주변도 그렇습니다.',
            '강한 바람도 예상돼 해수욕장 물가에서는 주의가 요구됩니다.', '풍랑주의보 해제가 예고돼 있어 해제 직후에도 앞바다 물결이 높겠습니다.']) assert.deepStrictEqual(errs(s), [], s);
        // 지어낸 이름은 그대로 실패 — 「과」 앞 조각이 지명 접미사로 끝날 때만 나누고, 앞 낱말이 「돼·어」여도 이름 자체는 본다
        assert.deepStrictEqual(errs('남해 가짜해변과 항도가짜해수욕장에 사람이 많습니다.'), ['place:남해가짜해변', 'place:항도가짜해수욕장']);
        assert.deepStrictEqual(errs('가천 해변과 암수해변을 봅니다.'), ['place:가천해변', 'place:암수해변']);
        assert.deepStrictEqual(errs('바람이 불어 가짜해수욕장, 예상돼 만리포해수욕장'), ['place:가짜해수욕장', 'place:만리포해수욕장']);
        assert.deepStrictEqual(AI.placeCandidates('바람도 예상돼 해수욕장').map((x) => x.text), [], '「예상돼」를 이름 앞 낱말로 붙이지 않음');
        // 범위(number:09~18시·9~21시): 앞자리 0 은 원인이 아니다(09~18시·9~18시 같은 열쇠) — 범위 자체가 입력에 없으면 그대로 실패(B1, 의도한 막음)
        assert.deepStrictEqual([AI.numTokens('09~18시')[0].key, AI.numTokens('9~18시')[0].key, AI.numTokens('09시~18시')[0].key], ['9~18|시', '9~18|시', '9~18|시']);
        assert.deepStrictEqual(errs('09~18시 바람이 강합니다.'), ['number:09~18시']); assert.deepStrictEqual(errs('09~12시 바람이 강합니다.'), []);
        // 한글 셈말(number:hangul:두 곳·세 곳): 그 문단 결론·근거 줄(count_keys)에 같은 수가 있을 때만(독립 검토 7) — 허용 숫자에 2곳이 있어도 문단 줄에 없으면 실패
        assert.deepStrictEqual(errs('두 곳에 사람이 많습니다.'), ['number:hangul:두 곳']);
        assert.deepStrictEqual(AI.validateOverview({ land: null, sea: '두 곳에 사람이 많습니다.' }, { ...si, count_keys: { sea: ['2|곳'], land: [] } }).errors.filter((e) => e.startsWith('number')), []);
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48', '이 사례는 v13(§11.10.25) 때 더함 — 지금 판은 §11.10.31 배수 범위로 올린 v14');
    });
    await check('[§11.10.17-3] 검사기(sb-validate-v11) — S1 「경계 필요」(보정 안 거친 글) · S3 「기준」(「(KOMSA 기준)」·「10:00 기준」은 허용) · S6 「근거로, … 이므로」 겹침 · 근거 꼬리표 「(기상청) 근거로」 · 이유 글(서버·관리자)', () => {
        const e = (sea) => AI.validateOverview({ ...good, sea }, si).errors;
        assert.ok(e(good.sea.replace('15시부터 유의파고 2.4m로 높아져', '15시부터 유의파고 2.4m로 높아져 경계 필요 수준이며')).includes('word:level-need:경계 필요'));
        assert.ok(e(good.sea.replace('높아져', '기준보다 높아져')).includes('word:기준'));
        assert.ok(!e(good.sea.replace('높아져', '높아져(KOMSA 기준) 10:00 기준으로')).includes('word:기준'), '허용 꼴');
        assert.ok(e(good.sea.replace(/따라서.*$/, "따라서 15~24시 이 해역은 해양사고 위험예보 '주의'(KOMSA) 근거로, 사고가 늘 수 있으므로 비양도 주변 해역 운항에 주의가 요구됩니다.")).includes('word:reason-twice'));
        assert.ok(e(good.sea.replace(/따라서.*$/, '따라서 비양도 주변 해역은 풍랑주의보(기상청) 근거로 운항에 주의가 요구됩니다.')).includes('word:tag-reason'));
        for (const c of ['word:level-need:경계 필요', 'word:기준', 'word:reason-twice', 'word:tag-reason']) assert.ok(/S\d/.test(AI.explainError(c)), c + ' → ' + AI.explainError(c));
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        for (const c of ['word:level-need:경계 필요', 'word:기준', 'word:reason-twice', 'word:tag-reason']) { const t = sandbox.window.renderStationBriefingAdmin.codeText(c); assert.ok(t !== c && /§11\.10\.17/.test(t), c + ' → ' + t); }
    });
    await check('[§11.10.17-4] 가짜 어댑터 — AI 가 「주의 필요 수준」·「다만 」·마지막 「필요합니다.」로 써도 보정해 받아들인다(다시 시도 없음) · 「기준」을 쓰면 다시 시도 피드백에 S3 이유', async () => {
        const tw = (o) => ({ land: o.land, sea: o.sea.replace('15~24시 비양도 주변 해역 운항에 주의가 필요합니다.', '비양도 주변 해역은 주의 필요 수준입니다.').replace('21시부터는', '다만 21시부터는').replace(/요구됩니다\.$/, '필요합니다.') });
        assert.notEqual(tw(good).sea, good.sea);
        const calls = []; const ad = { vm: { available: () => true, call: async ({ prompt }) => { calls.push('vm'); return respond(idsIn(prompt), tw); } }, gemini: { available: () => true, call: async () => { throw new Error('불리면 안 됨'); } } };
        const r = await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: ad, now: T0 }), ov = Object.values(r.overviews)[0];
        assert.deepStrictEqual([calls.length, ov.source], [1, 'chatgpt'], JSON.stringify(r.errors));
        assert.ok(/주의 수준입니다\. 다만, 21시부터는/.test(ov.sea) && /요구됩니다\.$/.test(ov.sea) && !AI.LEVEL_NEED_RE.test(ov.sea), ov.sea);
        AI.LEVEL_NEED_RE.lastIndex = 0;
        const seen = []; const ad2 = { vm: { available: () => true, call: async ({ prompt }) => { const st = JSON.parse(prompt.slice(prompt.indexOf('\n{') + 1)).stations; seen.push(st[0].retry_feedback || null); return respond(idsIn(prompt), (o) => ({ land: o.land, sea: o.sea.replace('높아져', '기준보다 높아져') })); } }, gemini: { available: () => false, call: async () => '' } };
        await AI.generate({ briefings: stationsFor(1), config: cfg, adapters: ad2, now: T0 });
        assert.ok(seen[1] && seen[1].reasons.some((x) => x.startsWith('word:기준') && /S3/.test(x)), JSON.stringify(seen[1]));
    });
    await check('[§11.10.17-5] 규칙 분석 문단(AI 실패 시 서버 글)이 표를 지킨다 — S1·S2·S3·S4·S5(특보 구역·시각 없음)·S6·S8·S10(이름 셋 이상 「A·B 등」)·S12·S13 · 고정 자료 여럿', () => {
        const many = hallim(), s0 = many.land.spots[0]; many.land.spots = many.land.spots.concat(Array.from({ length: 5 }, (_, i) => ({ ...JSON.parse(JSON.stringify(s0)), id: 'v' + i, name: '가상관광지' + i })));
        const warn4 = hallim(); warn4.sea.warnings.push({ zone: '제주도남부앞바다', kind: '앞바다', type: '강풍', level: '주의보', state: '발효', effective: { start: '2026-10-16T20:00:00+09:00', end: '2026-10-16T20:00:00+09:00', range: false }, release: { start: at(12), end: at(12), range: false } });
        const zw = hallim(); zw.sea.regions = []; zw.sea.warnings = []; zw.sea.weather = { 5099: { label: '5099해구', rows: [{ at: at(9), wh: 0.4, ws: 6.9 }] } };
        const variants = [hallim(), calmInput(), { ...hallim(), seaOnly: true, land: null }, { ...hallim(), sources: { accident: 'error', congestion: 'error', zoneForecasts: 'error', warnings: 'error' } }, many, warn4, { ...zw, zoneWeather: I.collectZoneWeather({ lat: 33.41, lon: 126.26 }, REGIONAL()) }];
        for (const x of variants) {
            const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
            for (const [k, t] of Object.entries(bb.summary.analysis)) {
                if (!t) continue;
                const ss = AI.sentences(t), last = ss[ss.length - 1], tag = k + ' / ' + t;
                AI.LEVEL_NEED_RE.lastIndex = 0; assert.ok(!AI.LEVEL_NEED_RE.test(t), 'S1 ' + tag);
                assert.ok(/^따라서 .+ 요구됩니다\.$/.test(last), 'S2 ' + tag);
                assert.ok(!/기준/.test(t.replace(/\(KOMSA 기준\)|\(KOMSA\) 기준 등급|\d{1,2}:\d{2} 기준|확인된 자료 기준/g, '')), 'S3 ' + tag);
                assert.ok(!/(^|[.!?]\s+)다만\s+(?!,)/.test(t), 'S4 ' + tag);
                assert.ok(!/발효 예정 시각 이후|해제 예고\(|기상특보 소식| 발표\)|— \d/.test(t) && !/(앞바다|먼바다|평수구역) (풍랑|강풍|태풍)/.test(t), 'S5 ' + tag);
                assert.ok(!/근거로/.test(t), 'S6 ' + tag);
                assert.ok(!/\(\d+-\d해구\)|시경/.test(last), 'S8 ' + tag);
                assert.ok(!/[^ ·]+·[^ ·]+·[^ ·]+ 주변/.test(last), 'S10 ' + tag);
                assert.ok(!/공식 사고예보|교통 칸|물이 차오르기 전에/.test(t), 'S12·S13 ' + tag);
            }
        }
        const mb = R.buildBriefing(many, WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(/ 등 인근 연안에서는 /.test(mb.summary.analysis.land), 'S10 — 셋 이상이면 「A·B 등」 ' + mb.summary.analysis.land);
        assert.ok(/로 주의 수준입니다/.test(R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) }).summary.analysis.sea) && /·풍랑주의보 예비특보로 주의 수준입니다/.test(R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) }).summary.analysis.sea), 'S5 — 해역 문장의 특보 근거는 종류만');
    });
    // ── §11.10.19(2026-10-17 사용자 *"소해구 기준으로 기상이 표출되어야 함."* · 추천안 「새 판이 나올 때 미리 받아 두고, 만들 때 저장본이 지난 판이면 한 번 더 받아 보고, 그래도 없으면 그 칸만 대해구로」에 *"진행."*) ──
    //   해역마다 가장 많이 겹치는 소해구 예보로 판정·카드 [기상 예보]·해구 예보 배지·상세 표 · 없으면 그 해역만 대해구 · 실제 기상청 호출 없음(가짜 smallZone·가짜 fetch)
    const tmAt = (ms) => { const d = new Date(ms); return '' + d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()); };
    const szRows = (list) => list.map(([h, wh, ws, d]) => ({ tm: tmAt(Date.parse(at(h, d))), wh, wp: 5, waveDir: 90, ws, windDir: 180 }));
    await check('[§11.10.19-1] 소해구 시각 맞추기 = 대해구 예보와 같은 규칙(실제 risk_store forecast 와 칸마다 같은 값 — 범위 ±1.5시간 · 가장 가까운 행 · 같으면 이른 행 · 빈 칸 null)', () => {
        const rows = szRows([[6, 0.8, 5], [9, 1.0, null], [15, 2.4, 13], [18, 2.6, 14], [21, 1.8, 10]]);   // 12시 행 없음(빠진 발효시각) · 9시 풍속 null(-999)
        const d = fs.mkdtempSync(path.join(tmp, 'rs-')), dd = path.join(d, 'data'); fs.mkdirSync(dd);
        fs.writeFileSync(path.join(dd, 'zone_forecasts.json'), JSON.stringify({ updatedAt: '2026-10-17 07:00:00', baseTmUtf: '2026101621', data: { 232: rows } }));
        const store = require('../services/risk_store').createStore({ dir: d, dataDir: dd, clock: () => T0 }), big = store.marineInputs().weather;
        const times = [at(3), at(4), at(5), at(6), at(9), at(12), at(13), at(15), at(21), at(22), at(23), at(0, '2026-10-18')];
        for (const t of times) assert.deepStrictEqual(I.smallRowAt(rows, t), (({ wh, ws, forecastAt }) => ({ wh, ws, forecastAt }))(big(232, t)), t);
        assert.deepStrictEqual(I.smallRowAt(rows, at(12)), { wh: 1.0, ws: null, forecastAt: at(9) }, '12시 행이 없으면 가까운 행 중 이른 9시(대해구와 같음)');
        assert.deepStrictEqual(I.smallRowAt(rows, at(3)), { wh: null, ws: null, forecastAt: null }, '범위 밖(06시 −1.5시간 앞)');
    });
    await check('[§11.10.19-2] 수집: 해역마다 가장 많이 겹치는 소해구(haegu.sub) 예보 행을 weatherSmall 에 · 육지 소해구(전부 null)·없는 대해구·찾기 함수 없음은 넣지 않음(→ 대해구)', () => {
        const box = (x0, y0, dd) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x0, y0 + dd], [x0 + dd, y0 + dd], [x0 + dd, y0], [x0, y0]]] });
        const A = { i: 0, id: '9001', lat: 33.425, lon: 126.225, haegu: { major: 232, sub: 2, label: '232-2' }, ref: { name: '화순항', distNm: 13.3, bearingWord: '북북서' }, warnZone: '제주도서부앞바다', warnSubZone: null, geometry: box(126.2, 33.4, 0.05) };
        const tb = { id: 'GR4_b', lon: 126.28, lat: 33.48, haegu: { major: 232, sub: 3, label: '232-3' }, ref: { name: '제주', distNm: 7, bearingWord: '서' }, warnZone: '제주도북부앞바다' };
        const tc = { id: 'GR4_c', lon: 126.6, lat: 33.6, haegu: { major: 233, sub: 1, label: '233-1' }, ref: { name: '제주', distNm: 9, bearingWord: '북' }, warnZone: '제주도북부앞바다' };
        const risk = { marineInputs: () => ({ accident: { cells: [A], frames: {} }, cells: { cells: [tb, tc] }, congestion: null, warnings: null, sources: { accident: { status: 'ok' }, congestion: { status: 'ok' }, zoneForecasts: { status: 'ok' }, warnings: { status: 'ok' } }, weather: () => ({ wh: 1, ws: 5, forecastAt: null }) }) };
        const marine = { stationAt: () => ({ id: '0' }), cellHistory: () => ({ count: 0 }) }, st = [{ key: 'K', idx: '0' }];
        const asked = [], small = (m) => { asked.push(String(m)); return String(m) === '232' ? { baseTm: '2026101621', data: { 2: szRows([[6, 2.1, 12.5], [9, 2.1, 12.5], [12, 2.1, 12.5], [15, 2.1, 12.5], [18, 2.1, 12.5], [21, 2.1, 12.5]]), 3: szRows([[6, null, null], [21, null, null]]) } } : null; };
        const s = I.collectSea(st, { risk, marine, win: WIN, now: T0, smallZone: small }).bySt.get('K');
        assert.deepStrictEqual(Object.keys(s.weatherSmall), ['232-2'], '232-3 은 육지(전부 null) · 233 은 찾기 함수가 주지 않음 → 넣지 않음');
        const w = s.weatherSmall['232-2'];
        assert.deepStrictEqual([w.label, w.major, w.sub, w.baseTm, w.rows.length], ['232-2해구', '232', 2, '2026101621', 6]);
        assert.deepStrictEqual(w.rows.map((q) => q.at), WIN.slots, '대해구 weather[major].rows 와 같은 꼴(창 칸마다)');
        assert.deepStrictEqual(w.rows[0], { at: at(6), wh: 2.1, ws: 12.5, forecastAt: at(6) });
        assert.deepStrictEqual([...new Set(asked)].sort(), ['232', '233']);
        assert.equal(s.weather[232].rows.length, 6, '대해구 행은 그대로(후퇴·관할 해구 문장용)');
        assert.deepStrictEqual(I.collectSea(st, { risk, marine, win: WIN, now: T0 }).bySt.get('K').weatherSmall, {}, '찾기 함수 없음 → 빈 객체');
    });
    // 한림 고정 입력 — 232해구 와 해역 소해구 값을 바꿔 판정이 어느 값을 따르는지 본다. A:1003(232-6) = 다른 근거 없이 기상만 볼 해역.
    const szIn = (major, small) => {
        const x = hallim();
        x.sea.regions.push({ rid: 'A:1003', gridId: null, accidentGridId: '1003', lat: 33.30, lon: 126.15, haegu: { major: 232, sub: 6, label: '232-6' }, ref: { name: '모슬포', distNm: 6.0, bearingWord: '서' }, zone: null, zones: [], slots: {}, history: { count: 0 } });
        x.sea.weather = { 232: { label: '232해구', rows: major.map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } };
        x.sea.weatherSmall = Object.fromEntries(Object.entries(small).map(([k, list]) => [k, { label: k + '해구', major: '232', sub: Number(k.split('-')[1]), baseTm: '2026101621',
            rows: WIN.slots.map((s) => { const r = list.find(([h]) => at(h) === s); return { at: s, wh: r ? r[1] : null, ws: r ? r[2] : null, forecastAt: r ? s : null }; }) }]));
        return x;
    };
    const LOW = [[6, 0.8, 5], [9, 1.0, 6], [12, 1.4, 9], [15, 1.8, 10], [18, 1.9, 11], [21, 1.6, 9]], HIGH = [[6, 0.8, 5], [9, 1.0, 6], [12, 1.4, 9], [15, 2.4, 13], [18, 2.6, 14], [21, 1.8, 10]];
    const cardOf = (b, sub) => b.sea.cards.find((c) => c.name.includes('(232-' + sub + '해구)'));
    await check('[§11.10.19-3] 판정 — 대해구는 기준 미만인데 소해구는 넘음 → 그 해역만 관심(배지·표 「232-6해구 예보」·[기상 예보] 「(232-6해구 예보)」) · 반대(대해구는 넘는데 소해구는 미만) → 그 해역은 기상 근거 없음 · 소해구 없는 해역은 대해구(「232해구 예보」·「(232해구 예보)」)', () => {
        // ① 대해구 LOW · 232-6해구 은 넘는 값 · 232-2 는 소해구 LOW
        const b1 = R.buildBriefing(szIn(LOW, { '232-6': [[15, 2.7, 13], [18, 2.3, 12.4], [21, 1.5, 9]], '232-2': LOW }), WIN, { generatedAt: R.isoKst(T0) });
        const c6 = cardOf(b1, 6);
        assert.ok(c6, '대해구만이면 카드가 없을 해역이 소해구 값으로 관심 — ' + b1.sea.cards.map((c) => c.name).join(' / '));
        assert.deepStrictEqual([c6.rank, c6.window, c6.badges.length, c6.badges[0].sub], [1, '15~21시', 1, 'zoneForecast']);
        assert.equal(c6.badges[0].text, "15~21시 해구 예보 유의파고 '높음'·풍속 '강함'(기상청)");
        assert.deepStrictEqual(c6.badges[0].detail, [{ title: '232-6해구 예보', head: ['시각', '유의파고', '풍속'], rows: [['15시', '2.7m (높음)', '13m/s (강함)'], ['18시', '2.3m (높음)', '12.4m/s (강함)']] }], '표 = 같은 소해구 값');
        assert.ok(/, 232-6해구 예보\)\.$/.test(c6.today.forecast) && c6.today.forecast.includes('유의파고 2.7m·풍속 13m/s'), c6.today.forecast);
        assert.ok(c6.today.slots.find((q) => q.at === at(15)).labels.includes('해구 예보 유의파고 2.7m·풍속 13m/s'), '판정 근거(slotOf) = 소해구 값');
        const c2 = cardOf(b1, 2);   // 232-2: 사고예보 주의 + 소해구 LOW → 기상 배지 없음 · 꼬리는 소해구
        assert.ok(!c2.badges.some((g) => g.sub === 'zoneForecast') && /232-2해구 예보\)\.$/.test(c2.today.forecast), c2.today.forecast);
        const c5 = cardOf(b1, 5);   // 232-5: 소해구 없음 → 대해구 LOW 로 후퇴(기상 근거 없음) · 꼬리 「(232해구 예보)」
        assert.ok(!c5.badges.some((g) => g.sub === 'zoneForecast') && /232해구 예보\)\.$/.test(c5.today.forecast), c5.today.forecast);
        // 관할 단위 해구 문장(해상 총평·AI haegu_forecasts)은 대해구 그대로
        assert.equal(b1.sea.weather.label, '232해구'); assert.equal(b1.sea.weather.max.wh, 1.9);
        assert.ok(b1.summary.analysis.sea.includes('(232해구)는 유의파고 1.9m·풍속 11m/s'), b1.summary.analysis.sea);
        // ② 반대 — 대해구 HIGH · 232-2해구·232-6 은 LOW → 그 두 해역은 기상 근거 없음(232-6 은 카드 없음) · 소해구 없는 232-5 는 대해구 HIGH 로 기상 근거
        const b2 = R.buildBriefing(szIn(HIGH, { '232-2': LOW, '232-6': LOW }), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(cardOf(b2, 6), undefined, '대해구만이면 관심일 해역이 소해구 값으로 평소 수준');
        assert.ok(!cardOf(b2, 2).badges.some((g) => g.sub === 'zoneForecast'), JSON.stringify(cardOf(b2, 2).badges.map((g) => g.text)));
        const f5 = cardOf(b2, 5).badges.find((g) => g.sub === 'zoneForecast');
        assert.ok(f5 && f5.detail[0].title === '232해구 예보' && f5.detail[0].rows[0][1] === '2.4m (높음)', JSON.stringify(f5));
        assert.ok(/, 232해구 예보\)\.$/.test(cardOf(b2, 5).today.forecast), cardOf(b2, 5).today.forecast);
        // 대해구만(weatherSmall 없음 — 종전 입력)이면 232-6 도 대해구 HIGH 로 관심(바꾸기 전과 같은 판정)
        const b3 = R.buildBriefing((() => { const x = szIn(HIGH, {}); delete x.sea.weatherSmall; return x; })(), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(cardOf(b3, 6).rank, 1); assert.equal(cardOf(b3, 6).badges[0].detail[0].title, '232해구 예보');
        // 해구 예보 원천이 낡으면 소해구 값도 쓰지 않는다(판 비교로 붙인 값)
        const b4 = R.buildBriefing({ ...szIn(LOW, { '232-6': [[15, 2.7, 13]] }), sources: { accident: 'ok', congestion: 'ok', zoneForecasts: 'stale', warnings: 'ok' } }, WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(cardOf(b4, 6), undefined);
    });
    await check('[§11.10.19-4] AI 입력 — 해역 evidence·허용 숫자는 같은 소해구 값 · 관할 해구 문장(haegu_forecasts·sea.weather)은 대해구 · 숫자 검사가 소해구 숫자를 받아들임', () => {
        const b = R.buildBriefing(szIn(LOW, { '232-2': [[15, 2.7, 13], [18, 2.3, 12.4]] }), WIN, { generatedAt: R.isoKst(T0) }), si = AI.stationInput(b);
        const top = si.sea.top.find((t) => t.name.includes('(232-2해구)'));
        assert.ok(top, JSON.stringify(si.sea.top.map((t) => t.name)));
        assert.ok(top.evidence.some((e) => /232-2해구 예보\)\.$/.test(e) && e.includes('유의파고 2.7m·풍속 13m/s')), top.evidence.join(' / '));
        assert.ok(!top.evidence.some((e) => e.includes('232해구 예보')), '그 해역 evidence 에 대해구 값 없음');
        for (const k of ['2.7|m', '13|m/s', '2.3|m', '12.4|m/s']) assert.ok(si.allowed_number_keys.includes(k), k);
        assert.deepStrictEqual([si.sea.haegu_forecasts.length, si.sea.haegu_forecasts[0].haegu, si.sea.haegu_forecasts[0].max_wave], [1, '232해구', '1.9m'], '관할 해구 문장은 대해구');
        assert.ok(si.sea.weather.includes('(232해구)는 유의파고 1.9m'), si.sea.weather);
        const o = { land: null, sea: '유의파고 2.7m·풍속 13m/s로 물결이 높고 바람이 강할 것으로 예상됩니다.' };
        assert.deepStrictEqual(vo(o, si).errors.filter((e) => e.startsWith('number:')), [], '소해구 숫자는 허용');
        assert.ok(vo({ land: null, sea: '유의파고 3.3m로 물결이 매우 높을 것으로 예상됩니다.' }, si).errors.some((e) => e.startsWith('number:')), '입력에 없는 숫자는 여전히 막음');
    });
    // 서비스 — 가짜 smallZone(peek·getStatus·prefetch). 관할 칸 9001 = 232-2해구, 대해구 예보 판 2026101621(가짜 risk 대해구 값 1m·5m/s — 낮음)
    const ZB = '2026101621', szData = (wh, ws) => ({ 232: { 2: Array.from({ length: 26 }, (_, i) => ({ tm: tmAt(Date.UTC(2026, 9, 16, 21) + i * 3 * 3600000), wh, wp: 5, waveDir: 90, ws, windDir: 180 })) } });
    const mkSZ = (base, data, prefetch) => {
        const st = { base, data }, sz = { calls: [] };
        sz.peek = (m) => (st.data && st.data[m] ? { baseTm: st.base, lzone: String(m), data: st.data[m], missingTimes: [] } : null);
        sz.getStatus = () => ({ baseTm: st.base });
        sz.prefetch = (l, b) => { sz.calls.push([l.slice(), b]); return prefetch ? prefetch(st, b) : Promise.resolve({ ok: true }); };
        return sz;
    };
    const riskZB = (zb) => ({ ...fakeRisk, marineInputs: () => { const m = fakeRisk.marineInputs(); return { ...m, warnings: null, sources: { ...m.sources, zoneForecasts: { status: 'ok', ...(zb ? { base: zb } : {}) } } }; } });
    const szRun = async (sz, zb = ZB, extra = {}) => {
        const d = fs.mkdtempSync(path.join(tmp, 'sz-'));
        const s2 = SB.createService({ dir: d, clock: () => Date.parse(at(10)), risk: riskZB(zb), marine: fakeMarine, loadStations: () => fakeStations.slice(0, 1), alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
            adapters: { vm: { available: () => false }, gemini: { available: () => false } }, smallZone: sz, smallZoneWaitMs: 80, ...extra });
        const r = await s2.run({ kind: 'manual' }), b = I.readJson(path.join(d, 'briefings_2026-10-17.json')).stations['제주해양경찰서|한림파출소'];
        return { r, b, card: b.sea.cards[0] || null, last: I.readJson(path.join(d, 'state.json')).lastRun };
    };
    await check('[§11.10.19-5] 서비스 — 저장 판 = 대해구 판이면 받지 않고 소해구 값 · 지난 판이면 그 실행에 필요한 대해구만 한 번 받아 씀 · 저장 판 없음도 받아 봄 · 실패·시간 초과여도 브리핑은 만들고 그 해역만 대해구', async () => {
        const warn = console.warn; console.warn = () => {};
        try {
            // ① 저장 판이 대해구 판과 같다 → 받지 않음 · 소해구 2.7m·13m/s 로 관심 카드
            let sz = mkSZ(ZB, szData(2.7, 13)), o = await szRun(sz);
            assert.equal(o.r.ok, true); assert.deepStrictEqual(sz.calls, []);
            assert.ok(o.card && o.card.rank === 1 && /232-2해구 예보\)\.$/.test(o.card.today.forecast), JSON.stringify(o.card && o.card.today));
            assert.equal(o.card.badges[0].detail[0].title, '232-2해구 예보');
            assert.deepStrictEqual([o.last.smallZone.result, o.last.smallZone.zoneBase, o.last.smallZone.regions, o.last.smallZone.small, o.last.smallZone.fetched], ['stored', ZB, 1, 1, 0]);
            // ② 지난 판(2026101609) → 필요한 대해구(232)만 그 판으로 한 번 → 받은 값 사용
            sz = mkSZ('2026101609', szData(0.5, 4), async (st, b) => { st.base = b; st.data = szData(2.7, 13); return { ok: true, got: 1 }; }); o = await szRun(sz);
            assert.deepStrictEqual(sz.calls, [[['232'], ZB]]);
            assert.ok(/232-2해구 예보\)\.$/.test(o.card.today.forecast) && o.card.today.forecast.includes('2.7m'), o.card.today.forecast);
            assert.deepStrictEqual([o.last.smallZone.result, o.last.smallZone.baseTm, o.last.smallZone.small], ['fetched', ZB, 1]);
            // ③ 저장 판 없음 → 받아 봄
            sz = mkSZ(null, null, async (st, b) => { st.base = b; st.data = szData(2.7, 13); return { ok: true }; }); o = await szRun(sz);
            assert.equal(sz.calls.length, 1); assert.ok(/232-2해구 예보/.test(o.card.today.forecast));
            // ④ 받기가 던짐 → 브리핑은 만듦 · 지난 판은 쓰지 않고 대해구(1m·5m/s → 카드 없음)
            sz = mkSZ('2026101609', szData(2.7, 13), async () => { throw new Error('ECONNRESET'); }); o = await szRun(sz);
            assert.deepStrictEqual([o.r.ok, sz.calls.length, o.card, o.last.smallZone.result, o.last.smallZone.small], [true, 1, null, 'failed', 0], '지난 판 값(2.7m)으로 관심을 만들지 않는다');
            // ⑤ 받기가 끝나지 않음 → smallZoneWaitMs(80ms) 뒤 대해구로 진행
            sz = mkSZ('2026101609', szData(2.7, 13), () => new Promise(() => {})); const t = Date.now(); o = await szRun(sz);
            assert.deepStrictEqual([o.r.ok, o.card, o.last.smallZone.result], [true, null, 'timeout']); assert.ok(Date.now() - t < 5000);
            // ⑥ 받았지만 모두 실패(got 0) — 「failed」 · ⑦ 일부 실패(got 있음) — 「partial」(받은 것은 씀)
            sz = mkSZ('2026101609', null, async () => ({ ok: false, got: 0 })); o = await szRun(sz); assert.equal(o.last.smallZone.result, 'failed');
            sz = mkSZ('2026101609', null, async (st, b) => { st.base = b; st.data = szData(2.7, 13); return { ok: false, got: 1 }; }); o = await szRun(sz); assert.deepStrictEqual([o.last.smallZone.result, o.last.smallZone.small], ['partial', 1]);
            // ⑧ 육지 소해구(232-2 값 전부 null) — 저장 판이 같아도 대해구로(받지 않음)
            sz = mkSZ(ZB, { 232: { 2: [{ tm: ZB, wh: null, ws: null }, { tm: '2026101700', wh: null, ws: null }] } }); o = await szRun(sz);
            assert.deepStrictEqual([sz.calls.length, o.card, o.last.smallZone.small], [0, null, 0]);
            // ⑨ 대해구 판을 모름(원천 상태에 base 없음) → 받지 않고 모두 대해구
            sz = mkSZ(ZB, szData(2.7, 13)); o = await szRun(sz, null);
            assert.deepStrictEqual([sz.calls.length, o.card, o.last.smallZone.result], [0, null, 'no-zone-base']);
            // ⑩ smallZone 을 넘기지 않음(종전·시험 기본) → 모두 대해구 · lastRun 에 smallZone 없음
            o = await szRun(null); assert.deepStrictEqual([o.card, 'smallZone' in o.last], [null, false]);
        } finally { console.warn = warn; }
    });
    await check('[§11.10.19-6] 실제 smallzone_forecast(가짜 fetch) — peek 은 기상청에 묻지 않음 · 서비스가 저장 판 없음이면 prefetch 로 26 요청 받아 소해구 값 · 다음 실행은 저장 판 그대로(요청 0)', async () => {
        const S = require('../services/smallzone_forecast'), d = fs.mkdtempSync(path.join(tmp, 'szr-')), urls = [];
        const head = '#START7777\n# TMA_FC TMA_EF LZONE SZONE LAT_LB LON_LB LAT_LT LON_LT LAT_RT LON_RT LAT_RB LON_RB WH_SIG WVPRD_MAX WVDR WS WD VS RAIN TW SWELL\n';
        const fetchImpl = async (url) => {
            urls.push(url); const q = new URL(url).searchParams; let t = head;
            for (const z of q.get('Lzone').split(',')) for (let s = 1; s <= 9; s++) t += `${q.get('tma_fc')} ${q.get('tma_ef')} ${z} ${s} 33 126 33 126 33 126 33 126 ${s === 1 ? '-999.0' : '2.7'} 6 90 ${s === 1 ? '-999.0' : '13'} 180 -999 0 20 -999\n`;
            return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(t + '#7777END\n', 'utf8') };
        };
        S._reset(); S.configure({ fetchImpl, getKey: () => 'K', dataDir: d, wait: async () => {} });
        const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
        try {
            assert.equal(S.peek('232'), null); assert.equal(urls.length, 0, 'peek 은 요청하지 않는다');
            let o = await szRun(S, ZB, { smallZoneWaitMs: 10000 });
            assert.equal(urls.length, 26, '232해구 하나 × 발효시각 26');
            assert.ok(urls.every((u) => /tma_fc=2026101621&/.test(u) && /Lzone=232&/.test(u)), urls[0].replace(/authKey=[^&]*/, 'authKey=***'));
            assert.ok(o.card && /232-2해구 예보\)\.$/.test(o.card.today.forecast), JSON.stringify(o.card && o.card.today));
            assert.equal(S.peek('232').baseTm, ZB);
            o = await szRun(S, ZB, { smallZoneWaitMs: 10000 }); assert.equal(urls.length, 26, '저장 판이 같으면 다시 받지 않음'); assert.equal(o.last.smallZone.result, 'stored');
        } finally { console.log = log; console.warn = warn; S._reset(); }
    });
    // ── §11.10.20(2026-10-18 사용자 결정 — 시안 Land.dc.html ⑥판, 원문 「좋아. 이대로 반영토록 하자.」) 연안 카드 · 출처·안내 · 「연안 활동」 ──
    // 실제 자료로 만든 두 관광지: 모충사(위험구역 3 — 사고 기록 0건) · 이호테우해변(해수욕장 · 위험구역 4 · 사고 6건). 위험구역 id·종류는 risk_spots.json, 사고는 coast_accidents.json 그대로.
    const realLand = (() => {
        const cfg = path.join(__dirname, '..', 'config', 'coastal_safety'), spotsJ = JSON.parse(fs.readFileSync(path.join(cfg, 'risk_spots.json'), 'utf8')), accJ = JSON.parse(fs.readFileSync(path.join(cfg, 'coast_accidents.json'), 'utf8'));
        const HT = ['연안사고 위험구역', '사망사고 발생구역', '연안사고 다발구역'];
        const detailOf = (id, extra) => {
            const p = spotsJ.spots.find((x) => x.id === id), zones = p.hazard.zones.map((z) => ({ id: z.id, class: z['구역분류'] }));
            return { t: at(15), daily: { peakAt: at(15) }, missing: [], ...extra.top,
                rows: [{ key: 'hazard', count: zones.length, byType: HT.map((c) => ({ class: c, count: zones.filter((z) => z.class === c).length })), zones }].concat(extra.rows),
                notices: extra.notices || [], history: { available: true, from: accJ._about.period[0], to: accJ._about.period[1], accidents: accJ.spots[id] || [] } };
        };
        const D = {
            '50110|모충사': detailOf('50110|모충사', { top: { index: 69, band: '높음' }, rows: [{ key: 'people', ratio: 1.6, score: 0.5, missing: false }] }),
            '50110|이호테우해변': detailOf('50110|이호테우해변', { top: { index: 56, band: '다소 높음' }, rows: [{ key: 'people', ratio: 1.2, score: 0.2, missing: false }], notices: [{ key: 'drift', windMs: 11, target: '튜브·물놀이기구' }] }),   // target = 서버 표류 대상 말(§11.10.36) — 시안 예시 글(여름 말)을 그대로 보려고 여름 말
        };
        const L = I.collectLand([{ id: '50110|모충사', name: '모충사', lat: 33.5161, lon: 126.5455, beach: false }, { id: '50110|이호테우해변', name: '이호테우해변', lat: 33.4974, lon: 126.4531, beach: true }], [], { risk: { coastDayDetail: (id) => D[id] }, t: at(8) });
        return { L, b: R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: L }, WIN, { generatedAt: R.isoKst(T0) }) };
    })();
    await check('[§11.10.20-1] 모충사형(실제 위험구역 3 · 사고 0건) — 딱지 「주의」 · 배지 「연안 위험지수 69 \'높음\'」 · [위험구역] 「3개소」 표(구역 종류 | 개소 수 · 종류마다 id) · 「총 0건」·「기록된 연안사고 없음」·한 줄 없음 · [권고] 이름·배수 되풀이 없이 「연안 활동 시」', () => {
        const c = realLand.b.land.cards.find((x) => x.name === '모충사');
        assert.deepStrictEqual([c.rank, c.word], [2, '주의']);
        assert.deepStrictEqual(c.indexBadge, { text: "연안 위험지수 69 '높음'", rank: 2 });
        assert.deepStrictEqual(c.hazardTable, { count: 3, link: '3개소', head: ['구역 종류', '개소 수'], rows: [
            { class: '연안사고 위험구역', count: 1, text: '1개소', ids: ['제주-2'] }, { class: '사망사고 발생구역', count: 1, text: '1개소', ids: ['제주-1'] }, { class: '연안사고 다발구역', count: 1, text: '1개소', ids: ['제주-8'] }] });
        assert.ok(!JSON.stringify(c.hazardTable).includes("'"), '표 칸 따옴표 없음(T1)');
        assert.deepStrictEqual([c.accidents.label, c.accidents.total, c.accidents.totalText, c.accidents.text, c.accidents.table, c.accidents.note], ["사고현황('20~'24년)", 0, '총 0건', '기록된 연안사고 없음', null, null]);
        assert.deepStrictEqual(c.today.changes, ['사람 평소의 1.6배']);
        assert.equal(c.advice, '방문객이 평소보다 많을 것으로 예상되어 연안 활동 시 주의가 요구됩니다.', '시안 예시 그대로');
        assert.ok(!c.advice.includes('모충사') && !/\d+(\.\d+)?배/.test(c.advice), '이름·배수 되풀이 없음');
        assert.equal(c.sentence, c.advice, '옛 화면이 쓰는 sentence 도 새 글(「물가 접근」 없음)');
    });
    await check('[§11.10.20-2] 이호테우형(실제 사고 6건 · 해수욕장) — 「총 6건」·「익수 3건, 표류 2건, 추락 1건 | 인명피해 사망 2명, 실종 0명」·연도 오름차순 표 · 「이곳에서는 … 익수 사고가 많이 기록되었습니다.」 · 배지 「다소 높음」 노랑 · [권고] 두 이유', () => {
        const c = realLand.b.land.cards.find((x) => x.name === '이호테우해변');
        assert.deepStrictEqual([c.rank, c.word, c.traits.beach], [1, '관심', true]);
        assert.deepStrictEqual(c.indexBadge, { text: "연안 위험지수 56 '다소 높음'", rank: 1 });
        assert.equal(c.hazardTable.link, '4개소'); assert.deepStrictEqual(c.hazardTable.rows.map((r) => r.class + ':' + r.text + ':' + r.ids.join('/')), ['연안사고 위험구역:2개소:제주-12/제주-15', '사망사고 발생구역:2개소:제주-16/제주-7']);
        const A = c.accidents;
        assert.deepStrictEqual([A.label, A.total, A.totalText, A.text], ["사고현황('20~'24년)", 6, '총 6건', '익수 3건, 표류 2건, 추락 1건 | 인명피해 사망 2명, 실종 0명']);
        assert.deepStrictEqual(A.table, { title: '연안사고 발생 현황', head: ['연도', '사고 종류', '건수'], rows: [['2020년', '익수', '2건'], ['2020년', '추락', '1건'], ['2020년', '표류', '1건'], ['2021년', '익수', '1건'], ['2024년', '표류', '1건']] });
        assert.equal(A.table.rows.reduce((n, r) => n + parseInt(r[2], 10), 0), 6, '표 합 = 총 건수');
        assert.equal(A.note, '이곳에서는 집계 기간 중 익수 사고가 많이 기록되었습니다.');
        assert.deepStrictEqual(c.today.changes, ['사람 평소의 1.2배', '해안 바람 11m/s(튜브·물놀이기구 표류 주의)']);
        assert.equal(c.advice, '방문객이 늘고 바람이 강해 튜브·물놀이기구가 표류할 수 있으므로, 연안 활동 시 관심이 요구됩니다.', '시안 예시 그대로');
        // 종전 traits(특성 글)는 그대로 — AI 입력·규칙 분석이 쓴다
        assert.ok(c.traits.text.includes('2020~2024 연안사고 6건') && c.traits.text.endsWith('해수욕장'), c.traits.text);
    });
    await check('[§11.10.20-3] [권고] 이유 꼴 — 특보·예비특보·해제 뒤·행사·너울·이안류, 같은 종류는 한 번, 이유 없음 · 이름·배수·시각 없음 · 끝 「연안 활동 시 …가 요구됩니다.」', () => {
        assert.equal(R.landAdvice([{ kind: 'warning', name: '풍랑주의보' }], 2), '풍랑주의보가 발효 중이어서 연안 활동 시 주의가 요구됩니다.');
        assert.equal(R.landAdvice([{ kind: 'warning', name: '풍랑경보' }, { kind: 'warning', name: '강풍경보' }], 3), '풍랑경보·강풍경보가 발효 중이어서 연안 활동 시 경계가 요구됩니다.');
        assert.equal(R.landAdvice([{ kind: 'prewarn', name: '풍랑주의보' }], 1), '풍랑주의보 예비특보가 있어 연안 활동 시 관심이 요구됩니다.');
        assert.equal(R.landAdvice([{ kind: 'released', name: '풍랑주의보' }], 1), '풍랑주의보가 풀린 직후여서 연안 활동 시 관심이 요구됩니다.');
        assert.equal(R.landAdvice([{ kind: 'event' }, { kind: 'swell' }, { kind: 'rip' }], 1), '행사가 열리고 너울이 밀려오고 이안류가 생길 수 있어, 연안 활동 시 관심이 요구됩니다.');
        assert.equal(R.landAdvice([], 1), '연안 활동 시 관심이 요구됩니다.');
        // landSpot 경유 — 특보 시각·발표 글은 [오늘 예상]에만, [권고]에는 없다
        const x = R.buildBriefing({ ...seaOnlyInput({}), seaOnly: false, land: { spots: [{ id: 'w', name: '가나해수욕장', lat: 33, lon: 126, index: 30, band: '다소 높음', missing: [], people: { ratio: 2.2, score: 1 },
            notices: { effective: ['풍랑주의보'], prelim: [], detail: [{ state: '발효', name: '풍랑주의보', issued: { start: at(5), range: false }, release: { start: at(18), end: at(18), range: false } }] } }], hazardOnly: [] } }, WIN, { generatedAt: R.isoKst(T0) }).land.cards[0];
        assert.equal(x.advice, '방문객이 늘고 풍랑주의보가 발효 중이어서, 연안 활동 시 주의가 요구됩니다.');
        assert.ok(x.today.changes.some((t) => /해제 예고/.test(t)) && !/가나해수욕장|2\.2배|\d+시|발표/.test(x.advice), x.advice);
    });
    await check('[§11.10.20-4] 자료 꼴별 — 사고 자료 없음(집계 불가) · 옛 입력(topTypes 만 — 「외 N건」, 인명피해·표 없음) · 연도 미상은 맨 끝 · 위험구역 종류 미상 묶음 · 0개소 · 지수 없음', () => {
        assert.deepStrictEqual(R.landHistoryRow(null), { label: '사고현황', total: null, totalText: null, text: '연안사고 이력 자료 없음(집계 불가)', table: null, note: null });
        const old = R.landHistoryRow({ count: 5, from: '2020-01-01', to: '2024-12-31', topTypes: [{ type: '익수', count: 2 }, { type: '표류', count: 1 }] });
        assert.deepStrictEqual([old.text, old.casualty, old.table, old.note, old.totalText], ['익수 2건, 표류 1건, 외 2건', null, null, '이곳에서는 집계 기간 중 익수 사고가 많이 기록되었습니다.', '총 5건']);
        const mi = R.landHistoryRow({ count: 3, from: '2020-01-01', to: '2024-12-31', types: { 고립: 3 }, death: 0, missing: 1, byYear: [{ year: '미상', type: '고립', count: 1 }, { year: '2023', type: '고립', count: 2 }] });
        assert.deepStrictEqual(mi.table.rows, [['2023년', '고립', '2건'], ['연도 미상', '고립', '1건']]); assert.equal(mi.text, '고립 3건 | 인명피해 사망 0명, 실종 1명');
        assert.deepStrictEqual(R.landHazardTable({ count: 2, zones: [{ id: 'a', class: null }, { id: 'b', class: null }] }).rows, [{ class: '종류 미상', count: 2, text: '2개소', ids: ['a', 'b'] }]);
        assert.deepStrictEqual(R.landHazardTable({ count: 0, byType: [{ class: '연안사고 위험구역', count: 0 }], zones: [] }), { count: 0, link: '0개소', head: ['구역 종류', '개소 수'], rows: [] });
        assert.equal(R.landHazardTable(null), null); assert.equal(R.landIndexBadge(null, '높음'), null); assert.deepStrictEqual(R.landIndexBadge(100, '매우 높음'), { text: "연안 위험지수 100 '매우 높음'", rank: 3 });
        // 한림 고정 자료(옛 입력 꼴 — types·zones 없음)도 카드가 만들어진다: 표의 ids 는 비어 [위치 보기]가 없다
        const h = R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) }).land.cards[0];
        assert.ok(h.hazardTable.rows.length && h.hazardTable.rows.every((r) => Array.isArray(r.ids) && !r.ids.length) && typeof h.advice === 'string' && h.accidents.label, JSON.stringify(h.hazardTable));
    });
    await check('[§11.10.20-5] 맨 아래 안내 · 규칙 판 v19 · 지시문 v14(S14 「연안 활동」·S15 배수 되풀이 금지) · 브리핑 JSON 어디에도 「물가 접근」·「참고 정보이며」 없음 · (물때)·(고립 주의) 「요구됩니다」', () => {
        const b = realLand.b, h = R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) });
        assert.equal(b.notice, '각종 정보(API, 기상정보 등) 기반 AI 분석 결과로, 실제 현장상황과 다를 수 있습니다.');
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27');
        for (const x of [b, h]) { const j = JSON.stringify(x); assert.ok(!j.includes('물가 접근') && !j.includes('참고 정보이며') && !j.includes('필요합니다'), '「물가 접근」·옛 안내·「필요합니다」 없음'); }
        assert.equal(AI.PROMPT_VERSION, 'sb-prompt-v18'); assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48', '§11.10.22 에서 v12 · §11.10.25 에서 v13 · §11.10.31 에서 v14(이 사례 때는 그대로 v11)');
        const pr = AI.buildPrompt(AI.batchInput([AI.stationInput(h, null)], null));
        assert.ok(pr.includes('S14 해안·관광지에서의 활동은 「연안 활동」이라고 쓴다') && pr.includes('S15 마지막 「따라서」 문장에서 앞 문장에 이미 쓴 방문객 배수'), 'S14·S15');
        assert.ok(h.summary.tide.some((t) => t.endsWith('바위 위 낚시·채취 중 고립에 주의가 요구됩니다.')) || !h.summary.tide.length, h.summary.tide.join(' / '));
    });
    await check('[§11.10.20-6] 분석 문단·[권고] 칠하기(화면 highlightSegments — vm) — 덧붙임 4 핵심 구절 굵게(바다 상태 결론·기상 전망 위험 구절·규칙 분석 전망 인용·「위험이 높아진 해역은 없는」) · 덧붙임 5 따옴표 등급 말(굽은 따옴표·관심·심각) · 덧붙임 8 「경계가,」·「관심이」 · 특보 이름 속 글자는 아님', () => {
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const H = sb.window.StationBriefingRender.highlightSegments, on = (segs) => JSON.parse(JSON.stringify(segs.filter((x) => x.cls).map((x) => x.cls + (x.rank !== undefined ? x.rank : '') + ':' + x.text)));
        // 시안 Main.dc.html 해상 문단 그대로
        const sea = "경북북부앞바다(75해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다. 다만, 기상청 전망에 따르면 오늘 밤부터 동해상에 바람이 강하게 불고 물결이 높아질 수 있어 상황 변화에 유의해야 합니다. 해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있지만, 위험이 높아진 해역은 없는 것으로 나타났습니다.";
        const segs = H(sea, []); assert.equal(segs.map((x) => x.text).join(''), sea, '이으면 원문');
        assert.deepStrictEqual(on(segs), ['b:유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다', 'b:오늘 밤부터 동해상에 바람이 강하게 불고 물결이 높아질 수 있어', "lv2:'주의'", 'b:위험이 높아진 해역은 없는'], '시안의 굵게·주황 자리와 같다');
        assert.deepStrictEqual(on(H('다만, 오늘 오후부터 바람이 강해지고 물결이 높아질 수 있다는 기상 전망이 있습니다.', [])), ['b:오늘 오후부터 바람이 강해지고 물결이 높아질 수 있다는'], 'AI 지시문 예시 꼴');
        assert.deepStrictEqual(on(H('75해구는 유의파고 3.2m·풍속 15m/s로 물결이 매우 높고 바람이 매우 강할 것으로 예상됩니다.', [])), ['b:유의파고 3.2m·풍속 15m/s로 물결이 매우 높고 바람이 매우 강할']);
        // 규칙 분석(seaAnalysis)의 꼴 — 전망 인용 · 채움 문장 「… 위험이 높아진 해역은 0칸입니다.」
        assert.deepStrictEqual(on(H('다만, 기상청 단기 전망에 「동해중부앞바다에서 바람이 강하게 불겠습니다」 내용이 있어 해상 상황의 변화를 살펴야 합니다. 오늘 관할 해역 12칸 중 위험이 높아진 해역은 0칸입니다.', [])),
            ['b:동해중부앞바다에서 바람이 강하게 불겠습니다', 'b:위험이 높아진 해역은 0칸']);
        // 덧붙임 5 — 굽은 따옴표·'관심'·'심각'(가장 높은 색) · 덧붙임 8 — 이/가 붙은 단계 말
        assert.deepStrictEqual(on(H("해양사고 위험예보(KOMSA 기준)만 ‘경계’인 해역과 '관심'인 해역, '심각' 단계가 있습니다.", [])), ["lv3:‘경계’", "lv1:'관심'", "lv3:'심각'"]);
        assert.deepStrictEqual(on(H('하트해변에는 경계가, 봉평해수욕장과 후정해수욕장에는 주의가 요구됩니다.', [])), ['lv3:경계', 'lv2:주의']);
        assert.deepStrictEqual(on(H('죽변파출소 관할 해상은 평소처럼 관심이 요구됩니다.', [])), ['lv1:관심']);
        // 특보 이름 속 「주의」는 단계 말이 아니다(덧붙임 9)
        assert.deepStrictEqual(on(H('15~18시 이 해역은 풍랑주의보(기상청) 근거로 운항 시 주의가 요구됩니다.', [])), ['warn:풍랑주의보', 'lv2:주의']);
    });
    // ── §11.10.22(2026-10-18 사용자 결정 — 후속 묶음 A~F, 원문은 설계서) ──
    await check('[§11.10.22-A] 해구 표기 「75해구」·「232-5해구」(사용자 「대해구 ## 이렇게 표현하지말고 ##해구 … 소해구는 ##-#해구」) — 수집 이름표·해구 문장·[기상 예보] 꼬리·총평 근거·링크 이름 · 브리핑 JSON 어디에도 「대해구 N」·「소해구 N-N」 없음 · 지시문', async () => {
        assert.equal(R.haeguPlace({ label: '75해구', where: '경북북부앞바다' }), '경북북부앞바다(75해구)');
        assert.equal(R.haeguSentence({ label: '75해구', where: '경북북부앞바다', max: { wh: 0.8, ws: 4.8 } }), '경북북부앞바다(75해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.');
        // 수집(실제 collectSea·smallWeather — 서비스 실행)이 만드는 이름표
        const d = fs.mkdtempSync(path.join(tmp, 'haegu22-')); const s = mkSvc(d, () => kt('08:00'));
        await s.run({ kind: 'morning' });
        const day = I.readJson(path.join(d, 'briefings_2026-10-17.json')), h = day.stations[HL];
        assert.equal(h.sea.weatherByHaegu['232'].label, '232해구', '대해구 이름표(station_briefing_inputs.collectSea)');
        assert.deepStrictEqual(I.smallWeather([{ haegu: { major: 232, sub: 5 } }], WIN, () => ({ baseTm: '2026101700', data: { 5: WIN.slots.map((a) => ({ tm: a.slice(0, 4) + a.slice(5, 7) + a.slice(8, 10) + a.slice(11, 13), wh: 1, ws: 5 })) } }))['232-5'].label, '232-5해구', '소해구 이름표(smallWeather)');
        // 규칙 판(한림 고정 자료 — 소해구 232-2 값이 있는 판)
        const x = hallim(); x.sea.weatherSmall = { '232-2': { label: '232-2해구', major: '232', sub: 2, rows: WIN.slots.map((a) => ({ at: a, wh: 1.2, ws: 9 })) } };
        const bb = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) });
        const c2 = bb.sea.cards.find((c) => c.name.includes('(232-2해구)')), c5 = bb.sea.cards.find((c) => c.name.includes('(232-5해구)'));
        assert.ok(/\(232-2해구 예보\)\.$/.test(c2.today.forecast), c2.today.forecast); assert.ok(/[(\s]232해구 예보\)\.$/.test(c5.today.forecast), '소해구 없는 해역은 대해구 — ' + c5.today.forecast);
        assert.ok(bb.summary.sea.basis.includes('232해구 예보 15시부터 유의파고 2.4m·풍속 13m/s로 높아짐(예상), 21시부터 낮아짐'), bb.summary.sea.basis.join(' / '));
        assert.equal(R.haeguPlace(bb.sea.weatherByHaegu['232']), '제주도북부앞바다·제주도서부앞바다(232해구)');   // 링크 이름(summary.sea.haegu — 상자가 있을 때만)은 [§11.10.9-7] 사례가 본다
        for (const j of [JSON.stringify(bb), JSON.stringify(h)]) assert.ok(!/[대소]해구 \d/.test(j), '「대해구 N」·「소해구 N-N」 꼴 없음 — ' + (j.match(/.{20}[대소]해구 \d.{10}/) || [''])[0]);
        // AI 입력·지시문 — haegu_forecasts 이름 · 지시문 예시·S11
        const si22 = AI.stationInput(bb), pr = AI.buildPrompt(AI.batchInput([si22], null));
        assert.deepStrictEqual(si22.sea.haegu_forecasts.map((f) => [f.haegu, f.name]), [['232해구', '제주도북부앞바다·제주도서부앞바다(232해구)']]);
        assert.ok(pr.includes('「○○앞바다(5099해구)는 유의파고 0.4m·풍속 6.9m/s로') && pr.includes('「75해구」·「232-5해구」처럼 번호 뒤에 「해구」를 붙여 쓴다') && pr.includes('S11 해구는 sea.haegu_forecasts 의 name(「경북북부앞바다(75해구)」 꼴)'), '지시문 해구 표기');
        assert.ok(si22.allowed_number_keys.includes('232|해구') && si22.allowed_number_keys.includes('232~2|해구'), 'AI 가 「232해구」·「232-2해구」를 옮겨 써도 숫자 검사 통과');
        // 옛 꼴로 쓰면 숫자 「232」(단위 없음)가 입력에 없어 number: 로 버려진다(다시 시도 — 지시문이 새 꼴을 알린다). 이 동작을 고정해 둔다(설계서 §11.10.22 확인 못 한 것)
        assert.ok(vo({ land: null, sea: '대해구 232는 잔잔한 바다일 것으로 예상됩니다.' }, si22).errors.includes('number:232')); assert.deepStrictEqual(vo({ land: null, sea: '232해구는 잔잔한 바다일 것으로 예상됩니다.' }, si22).errors.filter((e) => e.startsWith('number:')), []);
        // 화면(vm) — 지도 풀이 「232해구」 · 분석 문단 링크는 「75해구」가 「175해구」 안에서 잡히지 않음(앞 글자 숫자·「-」)
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const H = sb.window.StationBriefingRender.highlightSegments, links = [{ text: '75해구', key: '75' }];
        assert.deepStrictEqual(JSON.parse(JSON.stringify(H('175해구와 232-75해구는 멀고 75해구는 가깝습니다.', [], links).filter((q) => q.cls === 'link').map((q) => q.text + '@' + q.key))), ['75해구@75'], '링크는 낱말로 선 「75해구」 하나');
        assert.deepStrictEqual(H('경북북부앞바다(대해구 75)는 …', [], [{ text: '경북북부앞바다(대해구 75)', key: '75' }]).filter((q) => q.cls === 'link').length, 1, '옛 판 글(「…(대해구 75)」)도 그대로 링크');
    });
    await check('[§11.10.22-C] 「유의파고」(사용자 「유의파고로만 반영」) — [기상 예보]·해구 문장 「유의파고 1.7m·풍속 11.1m/s」 · 배지 「해구 예보 유의파고 \'높음\'」 · 표 머리 「유의파고」 · 출처 표 · 값·판정 기준 2m 그대로 · (기상) 칸 「파고 0.5~1.5m」는 다른 자료라 그대로', () => {
        const y = R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }).sea.cards[0];
        assert.ok(y.today.forecast.startsWith('유의파고 0.1m·풍속 7.5m/s로 잔잔한 바다일 것으로 예상됩니다('), y.today.forecast);
        const ch = R.seaStateFlow([{ at: '2026-10-17T21:00:00+09:00', wh: 0.4, ws: 6 }, { at: '2026-10-18T00:00:00+09:00', wh: 1.6, ws: 12 }], '174-3해구', '2026-10-17');
        assert.equal(ch, '21시까지 잔잔하다가 10월 18일 0시부터 물결이 다소 높아지고 바람이 강해질 것으로 예상됩니다(유의파고 1.6m·풍속 12m/s, 174-3해구 예보).');
        assert.equal(R.seaStateFlow([{ at: '2026-10-17T21:00:00+09:00', wh: null, ws: 5 }], '174해구', '2026-10-17'), '풍속 5m/s로 바람이 약할 것으로 예상됩니다(174해구 예보).', '파고 값이 없으면 풍속만(「최대」 없음)');
        // 배지·표 — 판정 기준은 그대로 2m(1.9m 칸은 배지 칸이 아님)
        const hz = card15({}, {}, { weather: { 232: { label: '232해구', rows: [[15, 2.4, 9], [18, 1.9, 6], [21, 0.5, 5]].map(([h, wh, ws]) => ({ at: at(h), wh, ws })) } } });
        const g = hz.badges.find((q) => q.sub === 'zoneForecast');
        assert.equal(g.text, "15~18시 해구 예보 유의파고 '높음'(기상청)"); assert.deepStrictEqual([g.detail[0].head, g.detail[0].rows], [['시각', '유의파고', '풍속'], [['15시', '2.4m (높음)', '9m/s (다소 강함)']]]);
        assert.equal(R.slotOf({ wh: 2.0, ws: 1 }, Date.parse(at(15)), Date.parse(at(18)), { zoneForecasts: true }).sources[0].label, '해구 예보 유의파고 2m', '2.0m 이상 = 근거(기준 그대로)');
        assert.equal(R.slotOf({ wh: 1.99, ws: 1 }, Date.parse(at(15)), Date.parse(at(18)), { zoneForecasts: true }).rank, 0);
        // 브리핑 JSON 에 「최대 파고」·맨 「파고 N」(유의 없이) 없음 — (기상) 칸 단기 해상예보 「파고 0.5~1.5m」는 다른 자료(범위 예보)라 그대로
        const bb = R.buildBriefing(hallim(), WIN, { generatedAt: R.isoKst(T0) }), js = JSON.stringify(bb.sea) + JSON.stringify(bb.summary.sea) + JSON.stringify(bb.summary.analysis);
        assert.ok(!js.includes('최대 파고') && !/(?<!유의)파고 \d/.test(js), (js.match(/.{20}(?<!유의)파고 \d.{10}/) || [''])[0]);
        // 화면(vm) — 출처 표 · 굵게(새 글과 옛 판 글 둘 다)
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const SR = sb.window.StationBriefingRender, on = (segs) => JSON.parse(JSON.stringify(segs.filter((q) => q.cls === 'b').map((q) => q.text)));
        assert.ok(SR.SOURCES.some((r) => r[0] === '해구별 3시간 예보(유의파고·풍속)' && r[1] === '기상청'));
        assert.deepStrictEqual(on(SR.highlightSegments('경북북부앞바다(75해구)는 유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.', [])), ['유의파고 0.8m·풍속 4.8m/s로 잔잔한 바다']);
        assert.deepStrictEqual(on(SR.highlightSegments('75해구는 풍속 7.5m/s로 바람이 약할 것으로 예상됩니다.', [])), ['풍속 7.5m/s로 바람이 약할']);
        assert.deepStrictEqual(on(SR.highlightSegments('경북북부앞바다(대해구 75)는 최대 파고 0.8m·풍속 4.8m/s로 잔잔한 바다일 것으로 예상됩니다.', [])), ['최대 파고 0.8m·풍속 4.8m/s로 잔잔한 바다'], '옛 판 글도');
        assert.ok(AI.buildPrompt(AI.batchInput([AI.stationInput(bb)], null)).includes('파고는 「유의파고」라고 쓴다(「최대 파고」라고 쓰지 않는다)'), '지시문');
    });
    await check('[§11.10.22-D] 만들기 시작 40분 전(사용자 「시각 앞당기자 40분전으로.」) — 06:50 아침 판의 AI 데드라인은 20분 그대로(공개 시각까지 40분 중 이른 것) · 다 못 써도 07:10 에 끝나 공개까지 20분', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'early-')); let fake = 0; const clock = kt('06:50');
        // VM 한 번 21분 — 공개 시각까지(40분) 안이지만 데드라인 20분을 넘는다 → 남은 관할은 규칙 분석
        const s = mkSvc(d, () => clock, { timer: () => fake, adapters: { vm: { available: () => true, call: async ({ prompt }) => { fake += 21 * 60000; return JSON.stringify({ stations: idsIn(prompt).map((q) => ({ id: q.id, land: null, sea: 'x' })) }); } }, gemini: { available: () => true, call: async () => { throw new Error('데드라인 뒤라 불리면 안 됨'); } } } });
        const r = await s.run({ kind: 'morning' });
        assert.deepStrictEqual([r.results[0].stats.deadline, r.results[0].stats.calls, r.results[0].publishAt], [2, 1, '2026-10-17T07:30:00+09:00']);
        assert.equal(s.status().runDeadlineMs, 20 * 60000, '데드라인 20분 그대로');
        assert.deepStrictEqual(R.dueEdition(kt('06:50'), new Set(['2026-10-16|night'])), { kind: 'morning', key: '2026-10-17|morning', date: '2026-10-17' });
    });
    await check('[§11.10.22-E1] 띄어 쓴 관광지 이름(사용자 「1-고쳐」) — 실제 관광지 이름 1,353개 중 마지막 낱말만 쓴 문단이 지명 검사에 걸리던 28곳 → 0 · 「/」로 나눔 · 가짜 이름·접미사만인 낱말은 계속 막힘', () => {
        const spots = I.readJson(path.join(__dirname, '../config/coastal_safety/risk_spots.json')).spots, names = [...new Set(spots.map((q) => q.name))];
        const siOf = (full) => ({ name: '가짜파출소', allowed_places: ['가짜파출소', full], place_stems: [], kma_zones: [], levels: { sea: {}, land: { '가짜파출소': 1, [full]: 1 } }, allowed_number_keys: [], allowed_labels: [], fact_terms: [], land: {} });
        const para = (w) => w + '에는 방문객이 많을 것으로 예상됩니다. 위험구역이 있습니다. 따라서 ' + w + '에는 관심이 요구됩니다.';
        const placeErr = (text, full) => AI.validateOverview({ land: text, sea: null }, siOf(full)).errors.filter((e) => e.startsWith('place:'));
        let tried = 0; const bad = [];
        for (const full of names.filter((n) => /\s/.test(n.trim()))) {
            const last = full.trim().split(/\s+/).pop(), t = para(last);
            if (!AI.placeCandidates(t).length) continue;   // 마지막 낱말이 지명 후보가 아니면 애초에 검사 대상이 아님
            tried++; if (placeErr(t, full).length) bad.push(full);
        }
        // 고치기 전(sb-validate-v11) 이 셈은 마지막 낱말이 지명 후보인 40곳 중 28곳이 걸렸다(「대청도 농여해변」 → place:농여해변 등 — 2026-10-18 이 작업이 같은 셈을 고치기 전 코드로 돌려 확인)
        assert.ok(tried >= 28, '셈 대상 ' + tried); assert.deepStrictEqual(bad, [], bad.join(', '));
        assert.deepStrictEqual(placeErr(para('농여해변'), '대청도 농여해변'), [], '운영 오판 그대로');
        assert.deepStrictEqual(placeErr(para('대포근포항'), '대포항 / 대포근포항'), [], '「/」로 나뉜 이름');
        assert.deepStrictEqual(placeErr(para('산호해변'), '우도 산호해변(서빈백사)'), [], '괄호 앞 조각의 마지막 낱말');
        assert.ok(placeErr(para('가짜해변'), '대청도 농여해변').includes('place:가짜해변'), '가짜 이름은 막힘');
        assert.ok(placeErr(para('농여항'), '대청도 농여해변').includes('place:농여항'), '비슷한 다른 이름도 막힘');
        assert.ok(placeErr(para('무인등대'), '하조대 등대').includes('place:무인등대'), '접미사만인 낱말(「등대」)은 허용 이름에 넣지 않음 — 그랬다면 「…등대」가 모두 통과');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.22-E2] 기상청 큰 묶음 해역 이름 9개(사용자 「진행해보자.」) — 그 관할 입력 글에 낱말로 있을 때만 허용 · 「전남북부서해앞바다」 안의 「서해앞바다」는 아님(낱말 경계) · config/zone_group_map.js 는 그대로(통보문 해석 영향 없음)', () => {
        const nine = ['서해앞바다', '남해앞바다', '동해앞바다', '서해먼바다', '남해먼바다', '동해먼바다', '서해전해상', '남해전해상', '동해전해상'];
        assert.deepStrictEqual([...AI.KMA_BIG_GROUPS], nine); assert.ok(nine.every((n) => AI.KMA_ZONE_NAMES.includes(n)));
        const { ZONE_GROUP_MAP } = require('../config/zone_group_map');
        assert.ok(nine.every((n) => !(n in ZONE_GROUP_MAP)) && Object.keys(ZONE_GROUP_MAP).length === 21, '통보문 해석 표(키 21개)는 바꾸지 않음');
        const bb = R.buildBriefing({ ...seaOnlyInput({}), key: '목포해양경찰서|가짜파출소', name: '가짜파출소', office: '목포해양경찰서', region: '서해지방해양경찰청' }, WIN, { generatedAt: R.isoKst(T0) });
        const siA = AI.stationInput(bb, { excerpt: { 해상: '내일 오후부터 서해앞바다에 바람이 강하게 불겠습니다.' } });
        assert.deepStrictEqual(siA.kma_zones, ['서해앞바다']);
        const sea = (z) => '오후부터 ' + z + '에 바람이 강해질 수 있습니다.';
        assert.deepStrictEqual(vo({ land: null, sea: sea('서해앞바다') }, siA).errors, [], '입력 글에 있는 큰 묶음 이름은 통과(운영 오판 place:서해앞바다)');
        const siB = AI.stationInput(bb, { excerpt: { 해상: '전남북부서해앞바다에 물결이 높게 일겠습니다. 경남서부남해앞바다도.' } });
        assert.deepStrictEqual(siB.kma_zones, ['경남서부남해앞바다', '전남북부서해앞바다'], '긴 이름 안의 「서해앞바다」·「남해앞바다」는 낱말이 아님');
        assert.ok(vo({ land: null, sea: sea('서해앞바다') }, siB).errors.some((e) => e.startsWith('place:') && e.endsWith('서해앞바다')), '입력 글에 낱말로 없으면 막힘');
        assert.ok(vo({ land: null, sea: sea('동해먼바다') }, siA).errors.some((e) => e.startsWith('place:') && e.endsWith('동해먼바다')), '그 관할 글에 없는 큰 묶음 이름은 막힘');
        // 「…전해상」은 지명 후보가 아니다(PLACE_SUFFIX 에 「전해상」·「해상」 없음 — 종전에도 검사에 걸리지 않았다). kma_zones 목록에만 영향(AI 에게 보이는 이름 목록)
        assert.equal(AI.placeCandidates(sea('동해전해상')).length, 0); assert.deepStrictEqual(AI.stationInput(bb, { excerpt: { 해상: '서해전해상에 물결이 높게 일겠습니다.' } }).kma_zones, ['서해전해상']);
        // 낱말 경계 — 종전 이름은 그대로(가운뎃점 뒤 조각·띄어 쓴 이름)
        assert.ok(AI.zoneWord('인천·경기북부앞바다에 바람', '경기북부앞바다') && AI.zoneWord('제주도 남쪽 바깥 먼바다에', '제주도남쪽바깥먼바다') && AI.zoneWord('(서해앞바다)', '서해앞바다'));
        assert.ok(!AI.zoneWord('전남북부서해앞바다', '서해앞바다') && !AI.zoneWord('오늘밤서해앞바다', '서해앞바다'));
    });
    await check('[§11.10.22-F] 분석 문단 글자 상한 460(사용자 「460자로 올리자.」) — 460자 통과 · 461자 탈락 · 관리자 풀이 글 값도 460', () => {
        const pad = (n) => ex.land.replace('. 따라서', '.' + ' '.repeat(n - ex.land.length + 1) + '따라서');
        const l460 = pad(460), l461 = pad(461);
        assert.deepStrictEqual([l460.length, l461.length, AI.MAX_CHARS], [460, 461, 460]);
        assert.deepStrictEqual(AI.validateOverview({ ...ex, land: l460 }, si).errors, [], '460자 통과');
        assert.deepStrictEqual(AI.validateOverview({ ...ex, land: l461 }, si).errors, ['shape:land-too-long-461'], '461자 탈락');
        assert.ok(AI.buildPrompt(AI.batchInput([si], null)).includes('0) 각 분석은 460자 이내'));
    });
    // ── §11.10.23(2026-10-18 사용자 확정 「좋아 이렇게 하자.」 — 시안 Traffic.dc.html ⑦판): 해역 카드 [최근 14일 선박 동향] 한 줄 ──
    await check('[§11.10.23-1] [최근 14일 선박 동향] 글 — 「이 해역 하루 평균 N척 · HH~HH시 가장 많음(평균 N척)」 / 가장 많은 시간대 없음 「… · 뚜렷하게 붐비는 시간대 없음」 · 정수 · null → 줄 없음 · 「필요」·따옴표 없음', () => {
        const T = R.trafficRow;
        assert.deepStrictEqual(T({ dailyAvg: 5.2, peak: { from: '06', to: '09', avg: 12.4 } }), { label: '최근 14일 선박 동향', text: '이 해역 하루 평균 5척 · 06~09시 가장 많음(평균 12척)' });
        assert.deepStrictEqual(T({ dailyAvg: 9.1, peak: null }), { label: '최근 14일 선박 동향', text: '이 해역 하루 평균 9척 · 뚜렷하게 붐비는 시간대 없음' });
        assert.equal(T({ dailyAvg: 1.0, peak: null }).text, '이 해역 하루 평균 1척 · 뚜렷하게 붐비는 시간대 없음', '하루 평균 1.0척(보이는 가장 작은 값)');
        assert.equal(T({ dailyAvg: 4.5, peak: { from: '21', to: '24', avg: 7.5 } }).text, '이 해역 하루 평균 5척 · 21~24시 가장 많음(평균 8척)', '반올림 — 정수');
        assert.equal(T(null), null); assert.equal(T(undefined), null); assert.equal(T({ dailyAvg: null }), null);
        for (const x of [T({ dailyAvg: 5.2, peak: { from: '06', to: '09', avg: 12.4 } }), T({ dailyAvg: 9.1, peak: null })]) assert.ok(!/필요|['"‘’“”]|\d\.\d/.test(x.text), x.text);
    });
    // 진짜 계산기(sea_traffic_profile.createProfile) + 가짜 칸 위치표·기록 — 서비스 실행(szRun)으로 수집 → 규칙 → 저장 판까지
    const trafficOf = (f, { cells = [{ id: 'GR4_T1', lon: 126.3, lat: 33.5 }], warn = [] } = {}) => {
        const seen = [], prof = require('../services/sea_traffic_profile').createProfile({ clock: () => Date.parse(at(10)), cells: () => cells, warnings: () => ({ intervals: warn }),
            readDay: (date) => { const slots = []; for (let s = 0; s < 48; s++) { const v = f(date, s); if (v === null) continue; slots.push({ s, n: 6, idx: [0], tenths: [Math.round(v * 10)] }); } return { date, ids: ['GR4_T1'], slots }; } });
        return { seen, profiles: (regions) => { seen.push(JSON.parse(JSON.stringify(regions))); return prof.profiles(regions); } };
    };
    await check('[§11.10.23-2] 수집 연결 — collectSea 가 해역마다 sea_traffic_profile 결과를 붙임(반올림 전 도형·특보구역) → 카드 traffic · 결과 null 이면 null · 계산기 없으면 필드 없음 · 계산이 던져도 브리핑은 만듦', async () => {
        const warn = console.warn, warns = []; console.warn = (m) => warns.push(String(m));
        try {
            // 06~09시(30분 칸 12~17)만 20척, 나머지 3척 → 하루 평균 (20+3×7)/8 = 5.1 → 5척 · 06~09시 20척(7척 이상·하루 평균 1.5배 이상)
            const tf = trafficOf((d, s) => (s >= 12 && s < 18 ? 20 : 3));
            let o = await szRun(mkSZ(ZB, szData(2.7, 13)), ZB, { traffic: tf });
            assert.deepStrictEqual(o.card.traffic, { label: '최근 14일 선박 동향', text: '이 해역 하루 평균 5척 · 06~09시 가장 많음(평균 20척)' });
            assert.equal(tf.seen.length, 1); assert.deepStrictEqual(tf.seen[0].map((r) => [r.key, r.zones]), [['A:9001', ['제주도서부앞바다']]]);
            assert.deepStrictEqual(tf.seen[0][0].geometry, poly(126.22, 33.42), '반올림 전 도형 그대로(region.box 아님)');
            // 하루 평균 1척 미만 → null(줄 없음) — 카드 필드는 null
            o = await szRun(mkSZ(ZB, szData(2.7, 13)), ZB, { traffic: trafficOf(() => 0.5) }); assert.equal(o.card.traffic, null);
            // 선박 칸 0(먼바다 — 위치표에 칸 없음) → null
            o = await szRun(mkSZ(ZB, szData(2.7, 13)), ZB, { traffic: trafficOf(() => 5, { cells: [{ id: 'GR4_FAR', lon: 124, lat: 32 }] }) }); assert.equal(o.card.traffic, null);
            // 계산기 없음(옛 연결·시험 기본) → 필드 없음 · 계산이 던짐 → null + 경고 한 줄, 브리핑은 그대로
            o = await szRun(mkSZ(ZB, szData(2.7, 13))); assert.ok(o.card && !('traffic' in o.card));
            o = await szRun(mkSZ(ZB, szData(2.7, 13)), ZB, { traffic: { profiles: () => { throw new Error('ENOENT 위치표'); } } });
            assert.ok(o.r.ok && o.card.rank === 1 && o.card.traffic === null); assert.ok(warns.some((m) => m.includes('최근 14일 선박 동향 계산 실패') && m.includes('ENOENT')), warns.join(' / '));
        } finally { console.warn = warn; }
    });
    await check('[§11.10.23-3] AI 입력에는 넣지 않음 — traffic 이 붙어도 stationInput·지시문 JSON 이 같다 · today.lines 그대로 · 규칙 판 v21', () => {
        const plain = hallim(), withT = hallim();
        withT.sea.regions.forEach((r, i) => { r.traffic = i === 1 ? null : { days: 14, oldest: '2026-10-03', dailyAvg: 5.2 + i, blocks: [], peak: i ? null : { from: '06', to: '09', avg: 12.4 }, cells: 2 }; });
        const a = R.buildBriefing(plain, WIN, { generatedAt: R.isoKst(T0) }), b2 = R.buildBriefing(withT, WIN, { generatedAt: R.isoKst(T0) });
        assert.ok(b2.sea.cards.some((c) => c.traffic && c.traffic.text.startsWith('이 해역 하루 평균 ')) && b2.sea.cards.some((c) => c.traffic === null), JSON.stringify(b2.sea.cards.map((c) => c.traffic)));
        assert.ok(a.sea.cards.every((c) => !('traffic' in c)), '수집에 traffic 이 없으면 카드에도 필드 없음(옛 판과 같은 꼴)');
        const ia = AI.stationInput(a), ib = AI.stationInput(b2);
        assert.equal(JSON.stringify(ib), JSON.stringify(ia), 'AI 입력 JSON 같음');
        assert.equal(AI.buildPrompt(AI.batchInput([ib], null)), AI.buildPrompt(AI.batchInput([ia], null)));
        assert.ok(!JSON.stringify(ib).includes('하루 평균'));
        assert.deepStrictEqual(b2.sea.cards.map((c) => c.today.lines), a.sea.cards.map((c) => c.today.lines), 'today.lines 그대로');
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27');
    });
    await check('[§11.10.30] 해구 흐름 글(화면 「해상 분석」 칸 줄 — weatherFlow.text)에 「기준」 없음(사용자 「기준관련된 내용은 뺴기로 했잖니 ? 그냥 11.9m/s입니다.로 끝내」) — 넘지 않음 「…11.9m/s입니다.」 · 넘음 「…, 21시부터 낮아집니다.」 · 끝 마침표 하나 · 보이는 해상 글 어디에도 기준 말 없음 · 판 v23', () => {
        const W = (rows) => R.weatherFlow(rows.map(([h, wh, ws]) => ({ at: at(h), wh, ws })), '222해구', WIN.targetDate);
        // 사용자 화면 문장 그대로(종전 「222해구 예보는 유의파고 1.7m·풍속 11.9m/s로 기준(유의파고 2m·풍속 12m/s) 미만입니다」)
        assert.equal(W([[15, 1.2, 9], [18, 1.7, 11.9], [21, 1.5, 10]]).text, '222해구 예보는 유의파고 1.7m·풍속 11.9m/s입니다.');
        assert.equal(W([[15, null, 9], [18, null, 11.9]]).text, '222해구 예보는 풍속 11.9m/s입니다.', '파고 칸 없음 — 있는 축만');
        assert.equal(W([[15, 1.2, 9], [18, 2.4, 13], [21, 1.5, 10]]).text, '222해구 예보는 18시부터 유의파고 2.4m·풍속 13m/s로 높아집니다(15시 유의파고 1.2m·풍속 9m/s), 21시부터 낮아집니다.', '종전 「21시부터 기준 아래로 내려갑니다」');
        assert.equal(W([[15, 2.4, 13], [18, 2.6, 14]]).text, '222해구 예보는 창 시작(15시)부터 유의파고 2.4m·풍속 13m/s로 높아집니다.', '끝까지 넘음 — 내려가는 꼬리 없음');
        const seen = [];
        for (const [nm, bb] of [['한림', b], ['영목', R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' })]]) {
            const sea = bb.sea, S = bb.summary.sea, texts = [sea.weather && sea.weather.text, ...Object.values(sea.weatherByHaegu || {}).map((f) => f && f.text), S.headline, ...S.basis, S.advice, bb.summary.analysis && bb.summary.analysis.sea];
            for (const c of sea.cards) texts.push(c.today.forecast, ...c.today.weatherLines, ...c.today.otherLines, ...c.today.lines, c.advice, c.sentence, c.historyNote, ...c.badges.flatMap((g) => [g.text, ...(g.detail || []).flatMap((d) => typeof d === 'string' ? [d] : [d.title, ...(d.head || []), ...(d.rows || []).flat().map((x) => (x && typeof x === 'object' ? x.text : x))])]));
            for (const t of texts.filter((x) => typeof x === 'string')) {
                seen.push(t);
                // 「기준」이 남아도 되는 꼴: 사용자가 정한 KOMSA 등급 줄(§11.10.12 「해양사고 위험예보(KOMSA) 기준 등급 '주의'인 해역 N칸」) · 「확인된 자료 기준」(자료가 빠졌을 때 — 기준값이 아니다)
                assert.ok(!/기준/.test(t.replace(/\(KOMSA\) 기준 등급|확인된 자료 기준/g, '')), nm + ' — ' + t);
                assert.ok(!/\.\.$|다\.\.|\.\)$/.test(t), '이중 마침표 없음 — ' + t);
            }
            for (const f of [sea.weather, ...Object.values(sea.weatherByHaegu || {})].filter(Boolean)) assert.ok(/[^.]\.$/.test(f.text) && !/2m·풍속 12m\/s/.test(f.text), f.text);
        }
        assert.ok(seen.includes('174해구 예보는 유의파고 0.1m·풍속 7.5m/s입니다.') && seen.some((t) => /^232해구 예보는 15시부터 .*, 21시부터 낮아집니다\.$/.test(t)), '두 꼴을 다 봤다');
        // AI 입력 — 사실 목록(f.text)에서 기준값이 빠졌으므로 영목(넘지 않는 해구 — 종전 글에 「2m·풍속 12m/s」가 있던 꼴) 허용 숫자에 「2m」·「12m/s」가 없다(실제 예보값에 없는 값 — S3 와 같은 쪽)
        const si = AI.stationInput(R.buildBriefing(yIn(yHist), yWin, { generatedAt: '2026-10-17T17:10:00+09:00' }));
        assert.ok(si.allowed_number_keys.includes('7.5|m/s') && !si.allowed_number_keys.includes('12|m/s') && !si.allowed_number_keys.includes('2|m'), si.allowed_number_keys.filter((k) => /\|m/.test(k)).join(','));
        assert.ok(!JSON.stringify(si.sea).includes('기준(유의파고'));
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27');
    });
    await check('[§11.10.30 표류] 「떠밀림」→「표류」 통일(사용자 「표류로 통일」) — 해안 바람 요소 「…(튜브·물놀이기구 표류 주의)」 · [권고] 이유 「…표류할 수 있으므로」 · 기준 상세 설명 · 브리핑 JSON 어디에도 「떠밀」 없음 · 키 drift 그대로', () => {
        const c = b.land.cards.find((x) => x.today.kinds && x.today.kinds.includes('drift'));
        assert.ok(c && c.today.changes.includes('해안 바람 9m/s(튜브·물놀이기구 표류 주의)'), JSON.stringify(c && c.today.changes));
        assert.ok(!/떠밀/.test(JSON.stringify(b)), (JSON.stringify(b).match(/.{30}떠밀.{10}/) || [''])[0]);
        assert.ok(R.landAdvice([{ kind: 'drift', name: '튜브·물놀이기구' }], 1).includes('바람이 강해 튜브·물놀이기구가 표류할 수 있으므로'));   // name = 서버 표류 대상 말(§11.10.36)
        const basisSrc = fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_basis.js'), 'utf8');
        assert.ok(!/떠밀/.test(basisSrc) && basisSrc.includes('해안 바람(표류)') && basisSrc.includes('튜브·물놀이기구, 10~5월이면 소형 보트·레저기구 표류)'), '기준 상세 설명 두 곳(§11.10.36 부터 계절 구분)');
    });
    // §11.10.36(2026-10-18 사용자 *"6월 ~ 9월이 좋겠어. 튜브, 물놀이기구. 나머지는 소형보트, 레저기구 등이라고 표현 하자."*): 표류 대상 말 = 그 예보 시각의 KST 달(서버 risk_score.driftTarget 한 곳).
    //   실제 저장소(risk_store)로 5/31 밤·9/30 밤에 본 오늘·내일 하루 값을 만들어, 연안 시트가 받는 daily.notices 의 target 과 브리핑 글(dayNoticeSummary → landSpot·landAdvice)이 같은 말인지 본다.
    await check('[§11.10.36] 표류 대상 말 — 5/31(소형 보트·레저기구)·6/1(튜브·물놀이기구)·9/30(튜브·물놀이기구)·10/1(소형 보트·레저기구): 오늘이 아니라 예보 시각의 달 · 시트(daily.notices target)와 브리핑 글이 같은 말 · 바람 기준·점수 그대로 · AI 검사 같은 대우 · 규칙 판 v24', () => {
        const io = require('../services/risk_collector_io'), { createStore } = require('../services/risk_store'), S = '튜브·물놀이기구', Wn = '소형 보트·레저기구';
        const day = (ymd, h) => ymd + 'T' + String(h).padStart(2, '0') + ':00:00+09:00', utcTm = (iso) => new Date(Date.parse(iso)).toISOString().slice(0, 13).replace(/[-T]/g, '');
        const run = (today, tomorrow) => {
            const td = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-drift-')), w = (base, file, v) => io.write(path.join(td, base, file), v), nowMs = Date.parse(day(today, 19) .replace(':00:00', ':17:00'));
            try {
                w('config', 'risk_spots.json', { _about: { hash: 'test' }, spots: [{ id: 'one', name: '해수욕장', lat: 35, lon: 129, sgg_name: '부산광역시 중구', major: 92, warnZone: '부산앞바다', galeZone: null, beach: true, station: null, coastCell: '92-1', ripBeach: null, hazard: { count: 0, zones: [] }, geometry: { type: 'Polygon', coordinates: [] } }] });
                w('client', 'assets/warn_zones.geojson', { features: [] }); w('client', 'assets/warn_zones_land_coastal.geojson', { features: [] });
                w('data', 'weather_alerts.json', { updatedAt: new Date(nowMs).toISOString(), current: {} }); w('data', 'gale_warnings.json', { updatedAt: new Date(nowMs).toISOString(), rows: [] });
                // 해구 예보(tm 은 UTC): 오늘 21시 9m/s · 내일 03시 7.9m/s(기준 8 미만 — 안내 없음) · 내일 09시 11m/s
                const ws = { [utcTm(day(today, 18))]: 5, [utcTm(day(today, 21))]: 9, [utcTm(day(tomorrow, 0))]: 5, [utcTm(day(tomorrow, 3))]: 7.9, [utcTm(day(tomorrow, 6))]: 5, [utcTm(day(tomorrow, 9))]: 11, [utcTm(day(tomorrow, 12))]: 5, [utcTm(day(tomorrow, 15))]: 5, [utcTm(day(tomorrow, 18))]: 5, [utcTm(day(tomorrow, 21))]: 5 };
                w('data', 'zone_forecasts.json', { updatedAt: new Date(nowMs).toISOString(), data: { 92: Object.entries(ws).map(([tm, v]) => ({ tm, wh: 1, ws: v })) } });
                const st = createStore({ dir: path.join(td, 'risk'), dataDir: path.join(td, 'data'), configDir: path.join(td, 'config'), clientDir: path.join(td, 'client'), clock: () => nowMs });
                const a = st.coastDayDetail('one', R.isoKst(nowMs)), b2 = st.coastDayDetail('one', day(tomorrow, 0));
                // 점수는 바람과 무관(종전 그대로): 바람 9m/s 칸과 5m/s 칸의 점수가 같다
                assert.equal(st.coastDetail('one', day(tomorrow, 9)).score, st.coastDetail('one', day(tomorrow, 12)).score, '표류 바람은 점수 밖');
                return [a, b2];
            } finally { fs.rmSync(td, { recursive: true, force: true }); }
        };
        const cases = [['2026-05-31', '2026-06-01', Wn, S], ['2026-09-30', '2026-10-01', S, Wn]];
        const seen = [];
        for (const [today, tomorrow, wantToday, wantTomorrow] of cases) {
            const [a, b2] = run(today, tomorrow);
            for (const [d, want, wantWinds] of [[a, wantToday, [9]], [b2, wantTomorrow, [11]]]) {
                const drift = d.daily.notices.filter((n) => n.key === 'drift');
                assert.deepStrictEqual(drift.map((n) => [n.windMs, n.target]), wantWinds.map((v) => [v, want]), d.daily.date + ' 시트가 받는 하루 안내(daily.notices)의 표류 대상 말 · 7.9m/s 칸은 안내 없음(기준 8 그대로)');
                const nt = I.dayNoticeSummary(d), j = R.landSpot({ band: '다소 높음', notices: nt }, d.daily.date);
                assert.equal(nt.driftTarget, want, d.daily.date + ' 브리핑 입력');
                const c = j.changes.find((x) => x.kind === 'drift');
                assert.equal(c.text, '해안 바람 ' + wantWinds[0] + 'm/s(' + want + ' 표류 주의)', d.daily.date + ' 브리핑 요소 글');
                assert.ok(R.landAdvice(j.changes, j.rank).includes('바람이 강해 ' + want + '가 표류할 수 있으므로'), d.daily.date + ' [권고] 이유');
                assert.equal(R.expectText('drift', c.text), '해안 바람 ' + wantWinds[0] + 'm/s(예상, ' + want + ' 표류 주의)', '근거 줄 「예상」');
                seen.push(d.daily.date + ':' + want);
            }
        }
        assert.deepStrictEqual(seen, ['2026-05-31:' + Wn, '2026-06-01:' + S, '2026-09-30:' + S, '2026-10-01:' + Wn], '5/31 밤에 본 6/1 예보는 6월 말 · 9/30 밤에 본 10/1 예보는 10월 말');
        // AI 가 서버 글의 겨울 말을 옮겨 써도 여름 말과 같은 대우(지명·사실 낱말 검사에 걸리지 않음) — 위 견본(good)에서 바꾼 꼴 둘의 오류 목록이 같다
        const errs = (w) => AI.validateOverview({ ...good, land: good.land.replace('튜브가 떠밀릴 수 있습니다', w + '가 표류할 수 있습니다') }, si).errors;
        assert.deepStrictEqual(errs(Wn), errs(S)); assert.ok(!errs(Wn).some((e) => /^(place|fact|word|level)/.test(e)), errs(Wn).join(','));
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27');
    });
    // §11.10.33(2026-10-18 사용자 *"우리가 아까 기준 상세 수정하지 않았니 ? 왜 수정 지침대로 반영이 되지 않은거지 ?"* → *"수정해"*): 위험예측 기준 상세와 같은 모양 지침(문안 글은 그대로)
    await check('[§11.10.33] [기준 상세] 문안 — 문장 여럿인 <p> 없음(문장마다 ul.rf-pts li) · 「단계 말」 없음 → 「위험 단계」 표(5단계 · 브리핑 colorOf 색) · 점은 글자가 아님', () => {
        const sb = { window: { StationBriefingRender: { SOURCES: [], colorOf: (r, w) => (String(w).indexOf('확인 불가') === 0 ? '#64748b' : ['#2fb36b', '#f2c230', '#fb923c', '#e0322c'][r]) } } };
        require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_basis.js'), 'utf8'), sb);
        const c = sb.window.RiskBasisContent.briefing, strip = (h) => h.replace(/<[^>]+>/g, ''), ends = (t) => (t.match(/다\.(\s|$)/g) || []).length;
        assert.deepStrictEqual([...c.matchAll(/<p(?: [^>]*)?>([\s\S]*?)<\/p>/g)].map((m) => strip(m[1])).filter((t) => ends(t) > 1), [], '문장 여럿인 <p>');
        const lis = [...c.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => strip(m[1]));
        assert.ok(lis.length >= 50, '글머리 줄 ' + lis.length); assert.deepStrictEqual(lis.filter((t) => ends(t) > 1), [], '한 줄에 문장 하나'); assert.ok(!c.includes('•'), '점은 CSS');
        assert.ok(c.includes('<h4>위험 단계</h4>') && c.includes('<table class="rf-bands">') && !c.includes('단계 말'), '「단계 말」 → 「위험 단계」 표');
        const rows = [...c.matchAll(/<tr><td class="rf-band"><i aria-hidden="true" style="background:(#[0-9a-f]{6})"><\/i><b style="color:(#[0-9a-f]{6})">([^<]+)<\/b><\/td><td class="n">([^<]+)<\/td><\/tr>/g)].map((m) => [m[3], m[4], m[1], m[2]]);
        assert.deepStrictEqual(rows, [['평소 수준', '초록', '#2fb36b', '#2fb36b'], ['관심', '노랑', '#f2c230', '#f2c230'], ['주의', '주황', '#fb923c', '#fb923c'], ['경계', '빨강', '#e0322c', '#e0322c'], ['확인 불가', '회색', '#64748b', '#64748b']]);
    });
    // §11.10.29(2026-10-18 사용자 시안 A *"이게 낫겠어."*): 화면이 해역 카드 세로 표 두 개를 가로 표 하나로 합칠 때 기대는 서버 배지 꼴 — 서버는 바꾸지 않았다(규칙 판 그대로).
    //   화면(station_briefing_render.js gridDetail·seaGrid)이 쓰는 필드: sub('accident'·'warning') · name · agency · window(4칸이 같을 때 합친 칸 「15~24시 주의」) · detail[0] = {title, head 두 칸, rows [[시각, 칸]]}.
    await check('[§11.10.29-1] 가로 표의 재료 = 서버 배지 — 해양사고 위험예보·풍랑주의보 배지마다 sub·name·agency·window · 상세 머리 두 칸 · 시각 열이 같음 · 특보 표 제목 「기상청 {구역} {특보}」 · 규칙 판 그대로', () => {
        const win = R.editionWindow('evening', Date.parse('2026-10-17T15:10:00+09:00')), at = (h) => '2026-10-17T' + String(h).padStart(2, '0') + ':00:00+09:00';
        const inp = { key: 'k|가로표', name: '가로표파출소', office: 'o', region: 'r', seaOnly: true, sources: { accident: 'ok', congestion: 'ok', zoneForecasts: 'ok', warnings: 'ok' }, places: [], land: null, tide: null,
            sea: { reviewedCells: 1, regions: [{ rid: 'A:1', lat: 33.5, lon: 126.9, haegu: { major: 223, sub: 9, label: '223-9' }, ref: { name: '평대해변', distNm: 2.6, bearingWord: '북' }, zone: { name: '제주도동부앞바다', kind: 'main' }, zones: [],
                slots: { [at(15)]: { accident: '주의' }, [at(18)]: { accident: '주의' }, [at(21)]: { accident: '주의' } }, history: { count: 0 } }],
                weather: {}, warnings: [{ zone: '제주도동부앞바다', kind: '앞바다', type: '풍랑', level: '주의보', state: '발효', effective: { start: at(15), end: at(15), range: false }, release: null }] } };
        const b = R.buildBriefing(inp, win, { generatedAt: '2026-10-17T15:10:00+09:00' }), g = b.sea.cards[0].badges;
        assert.deepStrictEqual(g.map((x) => [x.sub, x.name, x.agency, x.window, x.rank]), [['accident', '해양사고 위험예보', 'KOMSA', '15~24시', 2], ['warning', '풍랑주의보', '기상청', '15~24시', 2]]);
        assert.deepStrictEqual(g.map((x) => x.detail.map((d) => [d.title, d.head.join(',')])), [[['KOMSA 해양사고 위험예보', '시각,등급']], [['기상청 제주도동부앞바다 풍랑주의보', '시각,상태']]]);
        assert.deepStrictEqual(g.map((x) => x.detail[0].rows.map((r) => r[0])), [['15시', '18시', '21시'], ['15시', '18시', '21시']], '두 표의 시각 열이 같다 — 가로 표 열 = 15·18·21시');
        assert.deepStrictEqual(g.map((x) => x.detail[0].rows.map((r) => (r[1] && typeof r[1] === 'object' ? r[1].text + '/' + r[1].rank : r[1]))), [['주의/2', '주의/2', '주의/2'], ['발효 중', '발효 중', '발효 중']], '칸 = 등급 {text, rank} · 특보 상태 글');
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27', '서버 규칙 판 그대로(화면만 바뀜)');
    });
    // ── §11.10.24(2026-10-18 사용자 *"실시간으로 데이터를 업데이트 시킬 수 있는 거 아닌가? … 시간도 계속 바뀌어가면서"*): 「지금 밀집」만 다시 받는 GET /api/station-briefing/now ──
    await check('[§11.10.24-1] GET /now — 노출 판정 그대로(안 보이면 now:null·계산 없음) · station·day 검사(400·404) · since 를 nowLine 에 넘김 · nowLine 값·{unchanged} 그대로 · 던지면 null · no-store', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing');
        const calls = [], picked = { date: '2026-10-17', briefing: { key: 'k' } };
        let exposure = 'user', reply = { at: '2026-10-17T10:05:00+09:00', count: 38, text: '10:05 기준 관할 해역 선박 38척 · 선박이 있는 해역 격자 3개' };
        const fake = { readConfig: () => ({ exposure }), stations: () => [{ key: 'k' }], pick: (q) => { calls.push(['pick', q]); return picked; } };
        const app = express(); app.use(createRouter({ service: fake, isAdminDevice: () => false, verifyToken: () => false, clock: () => T0,
            nowLine: (key, r, o) => { calls.push(['now', key, r, o]); if (reply === 'throw') throw new Error('boom'); return reply; } }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r));
        const base = 'http://127.0.0.1:' + server.address().port + '/api/station-briefing/now';
        const get = async (q) => { const r = await fetch(base + q); return { status: r.status, cache: r.headers.get('cache-control'), j: await r.json() }; };
        try {
            let r = await get('?station=k&day=auto&since=' + encodeURIComponent('2026-10-17T10:00:00+09:00'));
            assert.deepStrictEqual([r.status, r.cache, r.j.display, r.j.now], [200, 'no-store', true, reply]);
            assert.deepStrictEqual(calls.filter((c) => c[0] === 'now').map((c) => [c[1], c[2], c[3]]), [['k', picked, { since: '2026-10-17T10:00:00+09:00' }]], 'since 를 그대로 넘김');
            assert.equal(r.j.briefing, undefined, '브리핑 본문은 주지 않는다(now 만)');
            reply = { unchanged: true, at: '2026-10-17T10:05:00+09:00' }; r = await get('?station=k&since=x'); assert.deepStrictEqual(r.j.now, reply, '같으면 unchanged 그대로');
            calls.length = 0; r = await get('?station=k'); assert.deepStrictEqual(calls.find((c) => c[0] === 'now')[3], { since: '' }, 'since 없으면 빈 글');
            reply = 'throw'; r = await get('?station=k'); assert.deepStrictEqual([r.status, r.j.now], [200, null], 'nowLine 이 던지면 null');
            assert.equal((await get('')).status, 400); assert.equal((await get('?station=k&day=yesterday')).status, 400); assert.equal((await get('?station=zz')).status, 404);
            exposure = 'off'; calls.length = 0; r = await get('?station=k');
            assert.deepStrictEqual([r.status, r.j.display, r.j.now, calls.length], [200, false, null, 0], '노출 안 함이면 계산하지 않는다');
        } finally { server.close(); }
    });
    await check('[§11.10.24-2] 화면 pollNow·updateNow 계약 — 렌더가 updateNow·nowPopupOpen·popupOpen 을 내놓고, 본체가 pollNow 를 내놓는다(1분 주기 · since = 지금 가진 now.at)', () => {
        const src = fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing.js'), 'utf8');
        assert.ok(/var NOW_MS = 60000;/.test(src), '1분 주기'); assert.ok(src.includes("'/api/station-briefing/now?station='") && src.includes("'&since='"), 'since 를 붙여 묻는다');
        assert.ok(/visibilityState === 'hidden'\) return false/.test(src), '화면이 꺼져 있으면 묻지 않는다');
        const sb = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/forecast/station-briefing/station_briefing_render.js'), 'utf8'), sb);
        const SR = sb.window.StationBriefingRender; assert.deepStrictEqual(['updateNow', 'nowPopupOpen', 'popupOpen'].map((k) => typeof SR[k]), ['function', 'function', 'function']);
        assert.equal(SR.updateNow(null, { briefing: null }), false, '브리핑이 없으면 거짓(본문을 다시 그리게)');
    });
    // ── §11.10.37(2026-10-18 운영 21:10 「특보 변경 판」 — 새만금파출소 4번 모두 place:선유도 → 규칙 분석, 영광파출소 number:3.4)
    await check('[§11.10.37] 「무녀도‧선유도」(U+2027 가운뎃점) 조각 이름 허용 · 「3.4해역」 → 「3.4해리 해역」 보정 · 가짜 이름·허용 밖 숫자는 그대로 막힘 · 판 v15', () => {
        const siOf = (full, nums) => ({ name: '가짜파출소', allowed_places: ['가짜파출소', full], place_stems: [], kma_zones: [], levels: { sea: {}, land: { '가짜파출소': 1, [full]: 1 } }, allowed_number_keys: nums || [], allowed_labels: [], fact_terms: [], land: true });
        const para = (w) => w + '에는 방문객이 많을 것으로 예상됩니다. 위험구역이 있습니다. 따라서 ' + w + '에는 관심이 요구됩니다.';
        const placeErr = (text, full) => AI.validateOverview({ land: text, sea: null }, siOf(full)).errors.filter((e) => e.startsWith('place:'));
        const full = '무녀도\u2027선유도';
        assert.deepStrictEqual(AI.placeCandidates(AI.norm('따라서 ' + full + ' 인근 연안에서는 주의가 요구됩니다.')).map((x) => x.cands.pop()), ['선유도'], '운영 꼴: 후보는 「‧」 뒤 「선유도」');
        assert.deepStrictEqual([placeErr(para(full), full), placeErr(para('선유도'), full), placeErr(para('무녀도'), full)], [[], [], []], '운영 오판 place:선유도 — 「‧」로 나눈 조각도 허용');
        assert.ok(placeErr(para('가짜도'), full).includes('place:가짜도'), '가짜 이름은 막힘');
        const spots = I.readJson(path.join(__dirname, '../config/coastal_safety/risk_spots.json')).spots;
        assert.ok(spots.some((q) => q.name === full), 'risk_spots.json 에 U+2027 이 든 이름 그대로 있음');
        const sea = '말도 남동방 2.4해리 해역과 향화도항 북서방 3.4해역은 주의 수준입니다.';
        const p = AI.polishOverview({ land: null, sea }).sea;
        assert.equal(p, '말도 남동방 2.4해리 해역과 향화도항 북서방 3.4해리 해역은 주의 수준입니다.', '해리를 빠뜨린 것만 고침(이미 「해리 해역」인 것은 그대로)');
        assert.deepStrictEqual(AI.numTokens(AI.norm(p)).map((x) => x.key), AI.numTokens(AI.norm('2.4해리 3.4해리')).map((x) => x.key), '고친 글의 숫자는 「N해리」로 읽힘 → 허용 목록과 대조');
        assert.equal(AI.polishOverview({ land: null, sea: '184해구와 1.3m 해역, 5곳 해역' }).sea, '184해구와 1.3m 해역, 5곳 해역', '숫자 바로 뒤 「해역」이 아니면 그대로');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    // ── §11.10.41(2026-10-19 사용자 *"비양도 그러면 화순항 북북서방 11.3해리라고 나오는 게 아니라 비양도를 기준으로 나와야 되잖아"*) ──
    // 2026-10-19 사용자 결정 「위험예측까지 넓힘」 — 해역 이름을 짓는 marine_fusion(위험예측 해상 시트 제목·관할 브리핑 목록·브리핑 팝업 속 시트·「지금 밀집」)이 같은 규칙
    await check('[§11.10.41-1] 해상 통합 해역 이름 = 브리핑 해역 카드와 같은 regionName — 한림항 앞 칸 /sea/analysis 제목(실제 정리판·tide.js·관광지 표·위험구역)은 「화순항 북북서방 11.3해리」가 아니라 「비양도 남방 0.2해리」(공식 항 기준점 없이 — §11.10.43 앞 규칙) · 주요지명 10km 안 칸은 그대로', () => {
        const D = require('../services/risk_sea_cells'), M = require('../services/marine_fusion'), at = R.isoKst(Date.now());
        const table = JSON.parse(fs.readFileSync(path.join(__dirname, '../config/coastal_safety/risk_spots.json'), 'utf8')).spots.map((p) => ({ name: p.name, lat: p.lat, lon: p.lon, police: p.station ? { name: p.station } : null }));   // risk_store.spots() 와 같은 꼴
        const inputs = { version: 1, cells: { cells: [] }, accident: { cells: [], frames: {} }, congestion: null, warnings: null, sources: {}, weather: () => ({ wh: null, ws: null, forecastAt: null }) };
        const store = M.createStore({ risk: { marineInputs: () => inputs, sources: () => ({}), spots: () => ({ v: 'test', spots: table }) }, dir: fs.mkdtempSync(path.join(tmp, 'mf-')), ports: [] });   // ports: [] = 공식 항 기준점 없음(§11.10.41 규칙만 — §11.10.43 는 아래)
        const cell = D.describe({ gridId: 'point', latitude: 33.4125, longitude: 126.2625 });
        assert.equal(M.location(cell), '화순항 북북서방 11.3해리 해역(232-2해구)', '사용자 화면 그대로 — 주요지명(조석 표준항 165곳)만 본 이름');
        const a = store.analysis({ lon: 126.2625, lat: 33.4125, t: at });
        assert.equal(a.title, '비양도 남방 0.2해리 해역(232-2해구)'); assert.equal(a.marine.location, a.title); assert.equal(a.marine.station, '한림파출소');
        const all = I.loadStations(), places = I.placesByStation(all, table, I.readJson(path.join(I.CONFIG, 'coastal_hazard_zones.wgs84.geojson')).features).get(all.find((s) => s.name === '한림파출소').idx);
        assert.ok(places.some((p) => p.name === '비양도'), '한림 관할 관광지에 비양도가 있다');
        assert.equal(a.title, R.regionName(cell, places).name, '브리핑 해역 카드(seaSection ← gather 의 places)와 같은 배정·같은 함수');
        const jeju = D.describe({ gridId: 'point', latitude: 33.5375, longitude: 126.5375 });
        assert.ok(jeju.ref.distNm * 1.852 <= 10); assert.equal(store.analysis({ lon: 126.5375, lat: 33.5375, t: at }).title, M.location(jeju), '주요지명이 10km 안이면 그대로');
    });
    // ── §11.10.43(2026-10-19 사용자 *"항구로 확인하면 그 항구가 기준점이 되어 00항으로부터 몇도 몇마일 해상 이런 부분도 해결할 수 있지 않니"* · 선택 「항구 우선」·「마을공동어항만 제외 (추천)」) ──
    await check('[§11.10.43-1] regionName 항구 우선 — 10km 안 가장 가까운 공식 항이 주요지명(10km 안이어도)·관광지보다 먼저 · 10km 넘는 항은 무시(종전 규칙) · 0.1해리 안은 「○○항 인근 해역」 · ports 없으면 종전과 같음', () => {
        const reg = { lat: 33.44, lon: 126.24, ref: { name: '화순항', distNm: 5.0, bearingWord: '북' }, haegu: { label: '232-2' } }, places = [{ name: '비양도', lat: 33.4067, lon: 126.2275 }];
        const hl = { name: '한림항', kind: '연안항', lat: 33.42046, lon: 126.25364 }, far = { name: '먼항', kind: '지방어항', lat: 33.6, lon: 126.24 };
        const p = R.regionName(reg, places, [far, hl]);
        assert.deepStrictEqual([p.baseKind, p.base], ['port', '한림항'], '주요지명 화순항이 9.3km(10km 안)여도 항구 우선'); assert.ok(/^한림항 \S+방 \d+\.\d해리 해역\(232-2해구\)$/.test(p.name), p.name);
        assert.ok(p.distKm <= 10);
        assert.deepStrictEqual(R.regionName(reg, places, [far]), R.regionName(reg, places), '10km 넘는 항(17.8km)뿐이면 종전 규칙(주요지명 10km 안 → 그대로)');
        assert.deepStrictEqual(R.regionName(reg, places, []), R.regionName(reg, places)); assert.equal(R.regionName(reg, places).baseKind, 'ref');
        assert.equal(R.regionName({ ...reg, lat: 33.4205, lon: 126.2537 }, places, [hl]).name, '한림항 인근 해역(232-2해구)', '0.1해리(185m) 안');
    });
    await check('[§11.10.43-2] 실제 공식 항(official_ports.forNaming — 마을공동어항 제외) · 한림항 앞 칸 = 「한림항 남동방 0.7해리 해역(232-2해구)」 — 위험예측 시트 제목·브리핑 카드 규칙(같은 places·같은 ports) 같음 · 제주 1.3km 칸도 항구 우선 「제주항 북서방 0.9해리」 · 관할 밖 칸(먼바다·대포항 2.4km 연안)은 종전 이름', () => {
        const OP = require('../services/official_ports'), ports = OP.forNaming(), kinds = new Set(ports.map((q) => q.kind));
        assert.ok(ports.length > 400 && !kinds.has('마을공동어항') && ['무역항', '연안항', '국가어항', '지방어항', '어촌정주어항'].every((k) => kinds.has(k)), [...kinds].join());
        const D = require('../services/risk_sea_cells'), M = require('../services/marine_fusion'), at = R.isoKst(Date.now());
        const table = JSON.parse(fs.readFileSync(path.join(__dirname, '../config/coastal_safety/risk_spots.json'), 'utf8')).spots.map((q) => ({ name: q.name, lat: q.lat, lon: q.lon, police: q.station ? { name: q.station } : null }));
        const inputs = { version: 1, cells: { cells: [] }, accident: { cells: [], frames: {} }, congestion: null, warnings: null, sources: {}, weather: () => ({ wh: null, ws: null, forecastAt: null }) };
        const store = M.createStore({ risk: { marineInputs: () => inputs, sources: () => ({}), spots: () => ({ v: 'test', spots: table }) }, dir: fs.mkdtempSync(path.join(tmp, 'mf-')) });   // 기본 = 저장소 정리 파일
        const cell = D.describe({ gridId: 'point', latitude: 33.4125, longitude: 126.2625 }), a = store.analysis({ lon: 126.2625, lat: 33.4125, t: at });
        assert.equal(a.title, '한림항 남동방 0.7해리 해역(232-2해구)'); assert.equal(a.marine.station, '한림파출소');
        const all = I.loadStations(), places = I.placesByStation(all, table, I.readJson(path.join(I.CONFIG, 'coastal_hazard_zones.wgs84.geojson')).features).get(all.find((q) => q.name === '한림파출소').idx);
        assert.equal(a.title, R.regionName(cell, places, ports).name, '브리핑 해역 카드(seaSection ← gather 의 places·ports)와 같은 함수·같은 목록');
        assert.equal(store.analysis({ lon: 126.5375, lat: 33.5375, t: at }).title, '제주항 북서방 0.9해리 해역(223-7해구)', '주요지명 「제주」가 1.3km 여도 공식 항(1.6km)이 먼저 — 「항구 우선」');
        const off = D.describe({ gridId: 'point', latitude: 32.1125, longitude: 125.1875 });   // 먼바다(공식 항 10km 밖, 관할 밖)
        assert.equal(store.analysis({ lon: 125.1875, lat: 32.1125, t: at }).title, M.location(off), '관할 밖 먼바다 → 종전 이름(주요지명만)');
        // 관할 밖 연안(대포항 2.4km — 공식 항 10km 안) — 사용자 *"관할 밖 바다에 대해서는 논외로 남기는게 좋을 것 같은데 관할 내 주요지명을 기준으로 설명토록 하는게 좋겠는걸"*
        const outCoast = D.describe({ gridId: 'point', latitude: 33.2375, longitude: 126.4125 }), oc = store.analysis({ lon: 126.4125, lat: 33.2375, t: at });
        assert.equal(oc.marine.station, null, '관할 밖'); assert.equal(R.regionName(outCoast, [], ports).base, '대포항', '규칙만 보면 항 기준이 되는 칸');
        assert.equal(oc.title, M.location(outCoast)); assert.equal(oc.title, '화순항 동방 4.0해리 해역(232-6해구)', '관할 밖은 항이 가까워도 종전 이름(주요지명만)');
    });
    await check('[§11.10.43-3] 브리핑 카드·AI — input.ports 가 있으면 해역 카드 이름이 항구 기준(nameBase 한림항·nameBaseKind port) · AI 허용 지명에 「한림항」 · 그 이름을 쓴 해설이 검증 통과(검증·지시문 판 그대로) · gather 가 기본 ports 를 넘김', () => {
        const ports = [{ name: '한림항', kind: '연안항', lat: 33.42046, lon: 126.25364 }];
        const bp = R.buildBriefing({ ...hallim(), ports }, WIN, { generatedAt: R.isoKst(T0) }), c = bp.sea.cards[0];
        assert.ok(c.name.startsWith('한림항 ') && c.name.endsWith('해리 해역(232-2해구)'), c.name); assert.deepStrictEqual([c.nameBase, c.nameBaseKind], ['한림항', 'port']);
        const s2 = AI.stationInput(bp); assert.ok(s2.allowed_places.includes('한림항') && s2.allowed_places.includes(c.name), s2.allowed_places.join());
        const sea = good.sea.replace(/비양도 주변 해역/g, '한림항 주변 해역');
        assert.deepStrictEqual(vo({ land: good.land, sea }, s2).errors, [], '항구 이름을 쓴 해설 통과');
        assert.ok(vo({ land: good.land, sea: sea.replace(/한림항/g, '가짜항') }, s2).errors.some((e) => e.startsWith('place:')), '입력에 없는 항 이름은 계속 막음');
        assert.deepStrictEqual([AI.PROMPT_VERSION, AI.VALIDATOR_VERSION, R.RULES_VERSION], ['sb-prompt-v18', 'sb-validate-v48', 'station-briefing-rules-v27'], '규칙 판만 올림(카드 이름이 바뀜) — 허용 지명은 종전 길(카드 이름·nameBase)로 들어가 검증·지시문은 그대로');
        assert.ok(/ports = require\('\.\/official_ports'\)\.forNaming\(\)/.test(fs.readFileSync(path.join(__dirname, '../services/station_briefing_inputs.js'), 'utf8')), 'gather 기본값');
    });
    await check('[§11.10.41-2] placesByStation — 실행(gather)이 해역 카드 이름에 넘기는 input.places 와 같은 목록(관광지, 없으면 위험구역 장소명) · 관할 순번(idx) 열쇠', () => {
        const spot = { name: '비양도', lat: 33.4154, lon: 126.2621, police: { name: '한림파출소' } };
        const hz = [{ properties: { '관할파출소': '한림파출소', '소속서': '제주해양경찰서', name: 'Z1', '장소명': '한림항', '장소형태': '항포구', '구역분류': '위험' }, geometry: { type: 'Point', coordinates: [126.26, 33.41] } }];
        assert.deepStrictEqual(I.placesByStation(fakeStations, [spot], hz).get('0'), [{ name: '비양도', lat: 33.4154, lon: 126.2621 }], '관광지가 있으면 관광지만(gather 와 같음)');
        assert.deepStrictEqual(I.placesByStation(fakeStations, [], hz).get('0'), [{ name: '한림항', lat: 33.41, lon: 126.26 }], '관광지가 없으면 위험구역 장소명(gather 와 같음)');
    });
    // ── §11.10.31(2026-10-18 사용자 「진행해줘.」 — 운영 14:08 「특보 변경 판」 대청파출소 「multiplier:1.1~1.2배」·「number:4.2」, 서버가 탈락 글을 남기지 않아 원인 확인 불가): 배수 범위 · 탈락한 글 보관 ──
    await check('[§11.10.31-1] 배수 범위 — 양 끝이 둘 다 그 문단 허용 배수(작은 수~큰 수)면 통과 · 한쪽 없음·뒤집힘·같은 수·다른 문단 배수는 multiplier: · 낱개는 그대로 · 판 v14', () => {
        const s1 = { ...si, allowed_multiplier_keys: { sea: si.allowed_multiplier_keys.sea, land: ['1.1|배', '1.2|배'] } };   // 운영 대청파출소 연안 허용 배수와 같은 꼴(사용자 실측)
        const land = (x) => good.land.replace('1.8배', x), mErr = (x) => AI.validateOverview({ ...good, land: land(x) }, s1).errors.filter((e) => e.startsWith('multiplier:'));
        assert.deepStrictEqual(AI.validateOverview({ ...good, land: land('1.1~1.2배') }, s1).errors, [], '운영 실패 꼴 「평소의 1.1~1.2배」 — 문단 전체 통과');
        assert.deepStrictEqual(mErr('1.1배~1.2배'), [], '단위를 양쪽에 붙여도');
        assert.deepStrictEqual([mErr('1.1 ~ 1.2 배'), mErr('1.1 배 ~ 1.2 배')], [[], []], '띄어 써도');
        // 독립 검토 D1: numTokens 는 범위 단위를 오른쪽 것으로 잡는다 — 왼쪽에 다른 단위가 붙은 「1.1m~1.2배」·「1.1시~1.2배」는 배 범위가 아니다(fa5fa4aeb 에서 통과하던 우회)
        assert.deepStrictEqual([mErr('1.1m~1.2배'), mErr('1.1시~1.2배')], [['multiplier:1.1m~1.2배'], ['multiplier:1.1시~1.2배']], '왼쪽 숫자 단위가 배가 아니면 막는다');
        for (const [x, code] of [['1.1~1.3배', 'multiplier:1.1~1.3배'], ['1.0~1.2배', 'multiplier:1.0~1.2배'], ['1.2~1.1배', 'multiplier:1.2~1.1배'], ['1.2~1.2배', 'multiplier:1.2~1.2배']]) assert.deepStrictEqual(mErr(x), [code], x + ' — 한쪽 없음·뒤집힘·같은 수는 막는다');
        assert.deepStrictEqual([mErr('1.2배'), mErr('1.1배'), mErr('1.3배')], [[], [], ['multiplier:1.3배']], '낱개는 종전 그대로');
        assert.ok(AI.validateOverview({ ...good, land: land('1.2배'), sea: good.sea.replace('15시부터', '평소의 1.1~1.2배 사고와 15시부터') }, s1).errors.includes('multiplier:1.1~1.2배'), '연안 배수 범위를 해상 문단에 쓰면 막는다(문단별)');
        assert.deepStrictEqual(vErr(sea0('해제 뒤 이틀 동안 사고가 약 1.2~1.3배 많았습니다.')), [], '해상 해제 칸 범위(허용 목록에 범위 열쇠 그대로)는 종전처럼 통과');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48', '검사 규칙이 바뀌어 판을 올림(재사용 해시) — 지시문은 그대로');
        assert.equal(AI.PROMPT_VERSION, 'sb-prompt-v18');
    });
    await check('[§11.10.31-2] 탈락한 글 보관 — 검사 탈락 오류에 검사가 본 글(연안·해상)·그 관할 허용 숫자·배수 · 응답에 관할이 없으면 글 없음 · 호출 실패엔 없음 · 문단 1,000자까지', async () => {
        const st1 = stationsFor(1), sI = AI.stationInput(st1[0]), badLand = good.land.replace('1.8배', '1.1~1.3배');
        let n = 0;
        const ad = { vm: { available: () => true, call: async ({ prompt }) => { n++; const ids = idsIn(prompt); if (n === 1) return JSON.stringify({ stations: ids.map((s) => ({ id: s.id, land: badLand, sea: good.sea })) }); if (n === 2) return JSON.stringify({ stations: [] }); throw new Error('fetch failed'); } }, gemini: { available: () => false } };
        const r = await AI.generate({ briefings: st1, config: cfg, adapters: ad, now: T0 });
        const v = r.errors.filter((e) => e.stage === 'validate');
        assert.deepStrictEqual(v.map((e) => [e.attempt, e.reason]), [[1, 'multiplier:1.1~1.3배'], [2, 'missing:station']]);
        const want = AI.polishOverview({ land: badLand, sea: good.sea });
        assert.deepStrictEqual(v[0].text, { land: want.land, sea: want.sea }, '검사가 본 글(보정 뒤) 그대로');
        assert.deepStrictEqual(v[0].allowed, { numbers: sI.allowed_numbers, multipliers: sI.allowed_multipliers }, '그 관할 허용 숫자·배수(사람이 읽는 꼴)');
        assert.ok(v[0].allowed.multipliers.land.includes('1.8배') && !v[0].allowed.multipliers.land.includes('1.1배') && !v[0].allowed.multipliers.land.includes('1.3배'), '왜 떨어졌는지 기록만으로 보인다(허용 배수는 1.4배 이상만 — §11.10.54): ' + v[0].allowed.multipliers.land);
        assert.ok(!('text' in v[1]) && !('allowed' in v[1]), '응답에 관할이 없으면 남길 글 없음');
        assert.ok(r.errors.filter((e) => e.stage === 'call').every((e) => !('text' in e)), '호출 실패에는 글 없음');
        assert.deepStrictEqual(Object.keys(v[0]).sort(), ['allowed', 'at', 'attempt', 'provider', 'reason', 'stage', 'stations', 'text'], '지시문·응답 원문·설정은 싣지 않는다');
        const long = AI.rejectedOf({ land: '가'.repeat(1500), sea: '나'.repeat(1000) }, sI);
        assert.equal(AI.REJECTED_TEXT_MAX, 1000);
        assert.equal(long.text.land, '가'.repeat(1000) + '…(전체 1500자 중 앞 1000자)', '1,000자 넘으면 앞 1,000자 + 전체 글자 수');
        assert.equal(long.text.sea, '나'.repeat(1000), '1,000자는 그대로');
        assert.equal(AI.rejectedOf({ land: null, sea: 'x' }, sI).text.land, null);
        assert.deepStrictEqual(AI.rejectedOf(null, sI), {});
    });
    await check('[§11.10.31-3] 보관 기한 — 탈락 글은 오류와 같이 3일(KST 오늘·어제·그제)이 지나면 상태 응답·state.json 에서 빠진다 · 글 실린 오류는 최근 1,000건만(그 전은 textDropped)', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'rej-'));
        const vm = { available: () => true, call: async ({ prompt }) => JSON.stringify({ stations: idsIn(prompt).map((s) => ({ id: s.id, ...bad1 })) }) };
        const s2 = mkSvc(d, () => kt('14:08'), { adapters: { vm, gemini: { available: () => false } } });
        await s2.run({ kind: 'manual' });
        const kept = s2.status().errors.filter((e) => e.stage === 'validate');
        assert.ok(kept.length > 0 && kept.every((e) => e.text && /하저리해수욕장/.test(e.text.sea) && Array.isArray(e.allowed.numbers) && Array.isArray(e.allowed.multipliers.land)), '상태 응답(관리자 오류 목록)에 글·허용 목록');
        assert.ok(/하저리해수욕장/.test(fs.readFileSync(path.join(d, 'state.json'), 'utf8')), 'state.json 에 남는다');
        assert.equal(mkSvc(d, () => kt('23:59', '2026-10-19')).status().errors.filter((e) => e.text).length, kept.length, '그제(10-17) 것은 10-19 끝까지 남는다');
        const s3 = mkSvc(d, () => kt('00:00', '2026-10-20'));
        assert.deepStrictEqual(s3.status().errors, [], '3일 지나면 상태 응답에서 빠짐');
        s3.writeConfig({ method: 'template' }); await s3.run({ kind: 'manual' });
        assert.ok(!/하저리해수욕장/.test(fs.readFileSync(path.join(d, 'state.json'), 'utf8')), '다음 기록 때 state.json 에서도 지워진다');
        // 글 실린 오류 건수 상한(1,000) — 오래된 것만 글·허용 목록을 빼고 표시(오류 줄은 남김) · 글 없는 오류는 그대로 · 원본은 바꾸지 않음
        assert.equal(SB.REJECTED_KEEP, 1000);
        const list = Array.from({ length: 1002 }, (_, i) => ({ at: '2026-10-17T14:08:00+09:00', stage: 'validate', reason: 'r' + i, text: { land: null, sea: 's' + i }, allowed: { numbers: [], multipliers: { sea: [], land: [] } } })).concat([{ at: '2026-10-17T14:08:00+09:00', stage: 'call', reason: 'x' }]);
        const t = SB.keepErrors(list, kt('15:00')).errors;
        assert.deepStrictEqual(t.slice(0, 3).map((e) => [e.reason, !!e.text, !!e.allowed, !!e.textDropped]), [['r0', false, false, true], ['r1', false, false, true], ['r2', true, true, false]]);
        assert.equal(t.filter((e) => e.text).length, 1000); assert.deepStrictEqual(t[t.length - 1], list[list.length - 1], '글 없는 오류는 그대로');
        assert.ok(list[0].text && !list[0].textDropped, '원래 목록은 바꾸지 않는다');
    });
    await check('[§11.10.31-4] 관리자 [복사]·[md로 저장] 마크다운 — 표 아래 「탈락한 AI 글」 절(이유·허용 배수·허용 숫자·글) · 글 속 백틱보다 긴 울타리 · 보관 상한으로 지운 글은 한 줄 · 글 없는 오류만이면 절 없음', () => {
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const A = sandbox.window.renderStationBriefingAdmin, ms = kt('15:00', '2026-10-18');
        const e1 = { at: '2026-10-18T14:08:00+09:00', edition: 'warning', date: '2026-10-18', stage: 'validate', provider: 'chatgpt', stations: ['인천해양경찰서|대청파출소'], attempt: 1, reason: 'multiplier:1.1~1.2배',
            text: { land: '대청도 농여해변은 방문객이 평소의 1.1~1.2배로 예상됩니다. ```코드``` 따라서 농여해변 인근 연안에서는 관심이 요구됩니다.', sea: '해상 글입니다.' }, allowed: { numbers: ['1.1배', '1.2배', '15~18시'], multipliers: { sea: [], land: ['1.1배', '1.2배'] } } };
        const e2 = { at: '2026-10-18T14:08:00+09:00', edition: 'warning', stage: 'validate', provider: 'gemini', stations: ['인천해양경찰서|대청파출소'], attempt: 4, reason: 'number:4.2', textDropped: true };
        const e3 = { at: '2026-10-18T14:08:00+09:00', edition: 'warning', stage: 'call', provider: 'vm', stations: ['인천해양경찰서|대청파출소'], attempt: 2, reason: 'vm 시간초과(320초)' };
        const md = A.errorsMarkdown([e1, e2, e3], ms, { days: 3 });
        assert.ok(md.includes('\n## 탈락한 AI 글 — 검사가 본 글과 그 관할의 허용 숫자·배수(2건)\n'), md);
        assert.ok(md.includes('### 1. 2026-10-18 14:08:00 · 인천해양경찰서 대청파출소 · 1번째 시도(ChatGPT)\n\n- 이유: `multiplier:1.1~1.2배`\n- 허용 배수 — 연안: `1.1배` · `1.2배` / 해상: (없음)\n- 허용 숫자: `1.1배` · `1.2배` · `15~18시`\n'), md);
        assert.ok(md.includes('연안 분석:\n\n````text\n' + e1.text.land + '\n````\n'), '글 속 ``` 보다 긴 울타리(4개) — 글이 울타리를 닫지 못한다');
        assert.ok(md.includes('해상 분석:\n\n```text\n해상 글입니다.\n```\n'));
        assert.ok(md.includes('### 2. 2026-10-18 14:08:00 · 인천해양경찰서 대청파출소 · 4번째 시도(Gemini)\n\n- 이유: `number:4.2`\n- 글: 보관 상한(최근 1,000건)을 넘어 서버가 지웠습니다'), md);
        assert.ok(md.indexOf('| 시각(KST) |') < md.indexOf('## 탈락한 AI 글'), '표가 먼저');
        assert.ok(A.errorsMarkdown([{ ...e1, reason: 'place:가`나' }], ms, { days: 3 }).includes('- 이유: `` place:가`나 ``\n'), '이유 속 백틱 — 더 긴 백틱 코드 칸');
        assert.ok(!A.errorsMarkdown([e3], ms, { days: 3 }).includes('탈락한 AI 글'), '글 실린 오류가 없으면 절 없음(종전 md 그대로)');
    });
    // ── §11.10.51 AI 순서 = 관리자 「AI 모델 설정 → ④ 연안 안전 브리핑」(2026-11-16 사용자 — 다른 AI 로도 · 줄마다 시도 횟수 · 클로드 키2→키1→업스테이지→ChatGPT→Gemini) ──
    const cfg51 = { method: 'ai', batchUnit: 'office', onlyChanged: true };
    const C51 = (over) => [{ id: 'claude2', model: 'claude-sonnet-5-5', effort: 'medium', runner: null, attempts: 1 }, { id: 'claude1', model: 'claude-sonnet-5-5', effort: 'medium', runner: null, attempts: 1 }, { id: 'upstage', model: 'solar-pro4', effort: 'medium', runner: null, attempts: 1 }, { id: 'chatgpt', model: 'gpt-6-luna', effort: null, runner: 'fly', attempts: 3 }, { id: 'gemini', model: 'gemini-2.5-flash', effort: null, runner: null, attempts: 1 }].map((c) => ({ ...c, ...((over || {})[c.id] || {}) }));
    const fake51 = (calls, behave, why) => Object.fromEntries(['claude2', 'claude1', 'upstage', 'chatgpt', 'gemini'].map((id) => [id, {
        available: () => behave[id] !== 'off', why: () => (why || {})[id] || '키 없음',
        call: async ({ prompt, model, effort, runner }) => { calls.push([id, model, effort || null, runner || null, idsIn(prompt).length]); const b = behave[id]; if (b === 'throw') throw new Error(id + ' HTTP 500'); return b === 'bad' ? respond(idsIn(prompt), () => ({ land: null, sea: '짧은 글.' })) : respond(idsIn(prompt)); },
    }]));
    await check('[§11.10.51-1] 사슬 순서대로 — 못 쓰는 AI(키 없음)는 오류 없이 건너뛰고 skipped 한 번 · 검사에 떨어지면 다음 칸 · 칸마다 모델·노력·실행 위치를 어댑터에 · 통과한 공급자 수(byProvider)', async () => {
        const calls = [];
        const r = await AI.generate({ briefings: stationsFor(3), config: { ...cfg51, chain: C51() }, adapters: fake51(calls, { claude1: 'off', claude2: 'bad', upstage: 'ok' }), now: T0 });
        assert.deepStrictEqual(calls.map((c) => c[0]), ['claude2', 'claude2', 'upstage', 'upstage'], '클로드 키2(떨어짐) → 클로드 키1 건너뜀 → 업스테이지 — 묶음 2개');
        assert.deepStrictEqual(calls[0].slice(1, 4), ['claude-sonnet-5-5', 'medium', null]); assert.deepStrictEqual(calls[2].slice(1, 4), ['solar-pro4', 'medium', null]);
        assert.ok(Object.values(r.overviews).every((o) => o.source === 'upstage' && o.model === 'solar-pro4'));
        assert.deepStrictEqual(r.stats.byProvider, { upstage: 3 }); assert.deepStrictEqual(r.skipped, [{ id: 'claude1', reason: '키 없음' }]);
        assert.ok(!r.errors.some((e) => e.provider === 'claude1'), '건너뛴 AI 는 묶음마다 오류를 남기지 않는다');
        assert.ok(r.errors.filter((e) => e.stage === 'validate').every((e) => e.provider === 'claude2'), '떨어진 글은 공급자 claude2 로 기록');
    });
    await check('[§11.10.51-2] 줄마다 시도 횟수 — ChatGPT 3번(떨어진 관할만 다시, 실행 위치 전달) 뒤 Gemini · 시도 1번 칸은 한 번만', async () => {
        const calls = [];
        const r = await AI.generate({ briefings: stationsFor(1), config: { ...cfg51, chain: C51() }, adapters: fake51(calls, { claude2: 'off', claude1: 'off', upstage: 'off', chatgpt: 'bad', gemini: 'ok' }), now: T0 });
        assert.deepStrictEqual(calls.map((c) => c[0]), ['chatgpt', 'chatgpt', 'chatgpt', 'gemini']);
        assert.deepStrictEqual(calls[0].slice(1, 4), ['gpt-6-luna', null, 'fly']);
        assert.equal(Object.values(r.overviews)[0].source, 'gemini'); assert.equal(r.stats.retried, 1);
        const c2 = []; await AI.generate({ briefings: stationsFor(1), config: { ...cfg51, chain: C51({ claude2: { attempts: 2 } }) }, adapters: fake51(c2, { claude2: 'bad', claude1: 'off', upstage: 'off', chatgpt: 'off', gemini: 'ok' }), now: T0 });
        assert.deepStrictEqual(c2.map((c) => c[0]), ['claude2', 'claude2', 'gemini'], '클로드 키2 시도 2번');
    });
    await check('[§11.10.51-3] 쓸 수 있는 AI 가 하나도 없으면 오류 한 줄 + 모두 규칙 분석 · 연속 실패 차단기는 Gemini 를 뺀 칸마다', async () => {
        const r = await AI.generate({ briefings: stationsFor(3), config: { ...cfg51, chain: C51() }, adapters: fake51([], { claude2: 'off', claude1: 'off', upstage: 'off', chatgpt: 'off', gemini: 'off' }, { chatgpt: '작업자 연결 없음(Fly 서버)' }), now: T0 });
        assert.equal(r.stats.template, 3); assert.equal(r.errors.length, 1);
        assert.ok(/^쓸 수 있는 AI 없음 — 클로드 키2\(키 없음\), .*ChatGPT\(작업자 연결 없음\(Fly 서버\)\)/.test(r.errors[0].reason), r.errors[0].reason);
        const calls = []; const many = Array.from({ length: 4 }, (_, i) => { const x = hallim(); x.key = '해경' + i + '|파출소' + i; x.office = '해경' + i; return R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }); });
        const r2 = await AI.generate({ briefings: many, config: { ...cfg51, chain: C51() }, adapters: fake51(calls, { claude2: 'throw', claude1: 'off', upstage: 'off', chatgpt: 'off', gemini: 'ok' }), now: T0 });
        assert.equal(calls.filter((c) => c[0] === 'claude2').length, 3, '클로드 키2 3번 연속 실패 뒤 차단');
        assert.ok(r2.errors.some((e) => /^클로드 키2 연속 실패 3회 — 이번 실행은 건너뜀$/.test(e.reason)));
        assert.ok(Object.values(r2.overviews).every((o) => o.source === 'gemini'), 'Gemini 는 차단하지 않는다');
    });
    await check('[§11.10.51-6] 독립 검토 2·3·5 — 앞칸이 응답 없이 시간초과면 그 칸은 한 번에 차단(130초×3번 안 기다림) · 차단은 오류 한 줄 · 게이지 시도 번호는 칸 안에서', async () => {
        const calls = [], prog = [], many = Array.from({ length: 4 }, (_, i) => { const x = hallim(); x.key = '해경' + i + '|파출소' + i; x.office = '해경' + i; return R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }); });
        const ad = fake51(calls, { claude2: 'ok', claude1: 'throw', upstage: 'off', chatgpt: 'bad', gemini: 'ok' });
        ad.claude2.call = async ({ prompt }) => { calls.push(['claude2']); return new Promise(() => {}); };   // 응답 없음
        const r = await AI.generate({ briefings: many, config: { ...cfg51, chain: C51() }, adapters: ad, now: T0, timeouts: { claude2: 15, claude1: 1000, chatgpt: 1000, gemini: 1000 }, onProgress: (e) => { if (e.type === 'call') prog.push(e.provider + ':' + e.attempt); } });
        assert.equal(calls.filter((c) => c[0] === 'claude2').length, 1, '클로드 키2 시간초과 한 번에 차단 ' + JSON.stringify(calls.map((c) => c[0])));
        assert.equal(calls.filter((c) => c[0] === 'claude1').length, 3, '클로드 키1 은 던짐(빠른 실패) — 종전대로 3번 뒤 차단');
        assert.deepStrictEqual(r.errors.filter((e) => /이번 실행은 건너뜀/.test(e.reason)).map((e) => e.reason), ['클로드 키2 시간초과 — 이번 실행은 건너뜀', '클로드 키1 연속 실패 3회 — 이번 실행은 건너뜀'], '차단은 칸마다 한 줄(묶음 4개여도)');
        assert.ok(Object.values(r.overviews).every((o) => o.source === 'gemini'), 'ChatGPT(떨어짐) 뒤 Gemini 까지 닿음');
        assert.ok(prog.includes('claude1:1') && prog.includes('chatgpt:1') && prog.includes('chatgpt:3') && !prog.some((x) => /^chatgpt:[4-9]/.test(x)), '게이지 시도 번호는 칸 안에서 ' + JSON.stringify(prog));
    });
    await check('[§11.10.51-4] 재사용 — 같은 입력·같은 사슬이고 지난 글이 지금 1순위(쓸 수 있는 첫 칸) 것이면 재사용 · 아래 칸 글이면 위 칸이 살아난 뒤 다시 · 사슬(모델)이 바뀌면 다시', async () => {
        const b1 = stationsFor(1), chain = C51();
        const first = await AI.generate({ briefings: b1, config: { ...cfg51, chain }, adapters: fake51([], { claude2: 'ok' }), now: T0 });
        const prev = { [b1[0].key]: { overview: Object.values(first.overviews)[0] } };
        const c1 = []; const again = await AI.generate({ briefings: b1, config: { ...cfg51, chain }, previous: prev, adapters: fake51(c1, { claude2: 'ok' }), now: T0 });
        assert.equal(c1.length, 0); assert.equal(again.stats.reused, 1);
        const low = await AI.generate({ briefings: b1, config: { ...cfg51, chain }, adapters: fake51([], { claude2: 'off', claude1: 'off', upstage: 'off', chatgpt: 'off', gemini: 'ok' }), now: T0 });
        const c2 = []; await AI.generate({ briefings: b1, config: { ...cfg51, chain }, previous: { [b1[0].key]: { overview: Object.values(low.overviews)[0] } }, adapters: fake51(c2, { claude2: 'ok' }), now: T0 });
        assert.deepStrictEqual(c2.map((c) => c[0]), ['claude2'], 'Gemini 글 → 클로드 키2 가 살아나면 다시');
        const c3 = []; await AI.generate({ briefings: b1, config: { ...cfg51, chain: C51({ claude2: { model: 'claude-opus-5-5' } }) }, previous: prev, adapters: fake51(c3, { claude2: 'ok' }), now: T0 });
        assert.equal(c3.length, 1, '모델이 바뀌면 다시');
    });
    await check('[§11.10.51-5] 서비스 — aiChain 이 있으면 그 순서(옛 저장값 chatgpt 도) · 실행 기록에 method ai·사슬·skipped · 「규칙 분석만」이면 AI 안 부름 · aiChain 이 없으면 종전 사슬', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'chain51-')); I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-16|night'] });
        const calls = [], mk = (aiChain) => SB.createService({ dir: d, clock: () => Date.parse(at(8)), risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, aiChain,
            adapters: { ...fake51(calls, { claude2: 'off', claude1: 'off', upstage: 'ok' }), vm: { available: () => true, call: async ({ prompt }) => { calls.push(['vm']); return respond(idsIn(prompt)); } } } });
        const s1 = mk(() => C51()); s1.writeConfig({ method: 'chatgpt' }); await s1.run({ kind: 'manual' });
        let lr = I.readJson(path.join(d, 'state.json')).lastRun;
        assert.equal(lr.method, 'ai'); assert.deepStrictEqual(lr.chain, ['claude2', 'claude1', 'upstage', 'chatgpt', 'gemini']);
        assert.deepStrictEqual(lr.skipped.map((x) => x.id), ['claude2', 'claude1']);
        assert.equal(calls[0][0], 'upstage', '건너뛴 두 칸 다음 업스테이지부터 — ' + JSON.stringify(calls)); assert.ok(!calls.some((c) => c[0] === 'claude2' || c[0] === 'claude1' || c[0] === 'vm'));
        assert.ok(lr.results.every((x) => x.stats.byProvider && typeof x.stats.byProvider === 'object'), '실행 기록에 공급자별 통과 수');
        calls.length = 0; s1.writeConfig({ method: 'template' }); await s1.run({ kind: 'manual' }); assert.equal(calls.length, 0, '규칙 분석만 — AI 안 부름');
        lr = I.readJson(path.join(d, 'state.json')).lastRun; assert.equal(lr.method, 'template'); assert.ok(!('chain' in lr));
        calls.length = 0; const s2 = mk(null); s2.writeConfig({ method: 'ai' }); await s2.run({ kind: 'manual' });
        assert.equal(calls[0] && calls[0][0], 'vm', 'aiChain 없음 → 종전 사슬(VM 먼저) — ' + JSON.stringify(calls)); assert.ok(!calls.some((c) => ['claude2', 'claude1', 'upstage', 'chatgpt'].includes(c[0])));
    });
    // ── §11.10.49 운영 누적 오류 E20261116-003253(2026-11-13~15, 122건) — 검사 오판 고침·사용자 결정 3건·지시문 S17~S25. 운영 글은 관리자 누적 md 「탈락한 AI 글」 원문 ──
    const si49 = (o) => ({ name: '관할파출소', allowed_places: [], place_stems: [], kma_zones: [], allowed_number_keys: [], allowed_labels: [], allowed_multiplier_keys: { sea: [], land: [] }, levels: { sea: {}, land: {} }, fact_sentences: [], fact_terms: [], land: null, sea: { haegu_forecasts: [] }, ...o });
    const errs49 = (o, si, re) => AI.validateOverview(o, si).errors.filter((e) => re.test(e));
    await check('[§11.10.49-1] 기상청 줄임 해역 이름(G01 서해바깥먼바다 21건) — 그 관할 기상청 전망 글에 낱말로 있으면 통과, 없으면 그대로 실패 · 통보문 해석 표(ZONE_GROUP_MAP)는 그대로', () => {
        for (const n of ['서해바깥먼바다', '동해바깥먼바다', '남해바깥먼바다', '제주도바깥먼바다', '동해남부남쪽먼바다']) assert.ok(AI.KMA_ZONE_NAMES.includes(n), n);
        assert.ok(!Object.prototype.hasOwnProperty.call(require('../config/zone_group_map').ZONE_GROUP_MAP, '서해바깥먼바다'), '통보문 해석 표는 바꾸지 않는다');
        const sea = '오늘은 흐리고 오후에 비가 예상되며, 모레 오후부터 서해바깥먼바다의 바람과 물결이 강해질 전망입니다.';   // 운영 마검포 글
        const kz = (raw) => AI.KMA_ZONE_NAMES.filter((n) => n !== '제주도' && AI.zoneWord(AI.norm(raw), n));
        assert.deepStrictEqual(errs49({ sea }, si49({ kma_zones: kz('모레 오후부터 서해바깥먼바다에 바람이 강해지겠습니다.') }), /^place:/), []);
        assert.deepStrictEqual(errs49({ sea }, si49({ kma_zones: kz('') }), /^place:/), ['place:서해바깥먼바다'], '전망 글에 없으면 실패');
        assert.deepStrictEqual(errs49({ sea: '모레 동해바깥먼바다에 바람이 강해집니다.' }, si49({ kma_zones: kz('서해바깥먼바다') }), /^place:/), ['place:모레동해바깥먼바다'], '다른 줄임 이름은 실패');
    });
    await check('[§11.10.49-2] 지명 후보 오판(G01 다른해구·장소도·상태가잔잔해도·해제예고가있어도·물결이밀려오거나갯바위·부엌도) — 후보가 안 생기거나 조사 붙은 허용 이름으로 통과 · 실제 섬 이름·지어낸 이름은 그대로', () => {
        for (const t of ['…(204해구)은 잔잔한 바다일 것으로 예상되지만, 다른 해구에는 물결이 다소 높고 바람이 다소 강할 것으로 예상됩니다.', '이들 장소도 연안 활동에 유의해야 합니다.', '바다 상태가 잔잔해도 해상 상황에 유의해야 합니다.', '풍랑주의보 해제 예고가 있어도 해안 바람이 강합니다.', '너울에 의한 높은 물결이 밀려오거나 갯바위와 방파제를 넘는 곳이 있을 수 있습니다.'])
            assert.deepStrictEqual(AI.placeCandidates(t), [], t);
        assert.deepStrictEqual(AI.placeCandidates('남해도 앞 · 세어도 앞 · 마라도 해역 · 가세도 앞').map((x) => x.cands[0]), ['남해도', '세어도', '마라도', '가세도'], '실제 섬 이름은 계속 후보');
        assert.deepStrictEqual(AI.placeCandidates('가짜 해구 앞 · 가짜장소도 연안').length > 0, true, '지어낸 이름은 계속 후보');
        const land = '외할머니의 부엌도 연안 위험지수가 다소 높아 관심 수준입니다.';   // 운영 대명 글 꼴
        assert.deepStrictEqual(errs49({ land, sea: 'x' }, si49({ land: {}, allowed_places: ['외할머니의 부엌'] }), /^place:/), [], '「외할머니의 부엌」 + 조사 도');
        assert.deepStrictEqual(errs49({ land, sea: 'x' }, si49({ land: {}, allowed_places: ['할머니 텃밭'] }), /^place:/), ['place:부엌도'], '허용 이름이 아니면 그대로');
    });
    await check('[§11.10.49-3] 숫자 — 사고 종류별 「N건」(G02 변산 9건 — 관광지 특성 「연안사고 11건(고립 9·…)」) · 시각 칸 정확히 이으면 통과(사용자 「칸이 정확히 이어지면 허용」 — 20건) · 빈 칸·거꾸로·다른 단위는 그대로', () => {
        const x = hallim(); x.land.spots[0].history = { from: '2020-01-01', to: '2024-12-31', count: 23, topTypes: [{ type: '고립', count: 13 }, { type: '익수', count: 10 }], death: 0, missing: 0 };   // 고정 자료에 없는 수(13·10)로 — 운영 변산은 11건(고립 9)
        const b = R.buildBriefing(x, WIN, { generatedAt: R.isoKst(T0) }), s1 = AI.stationInput(b);
        const top = b.summary ? b.summary : R.buildSummary(b); assert.ok(top);
        assert.ok(s1.allowed_number_keys.includes('13|건') && s1.allowed_number_keys.includes('10|건'), '종류별 건수 허용 — ' + s1.allowed_number_keys.filter((k) => /건$/.test(k)).join(','));
        assert.ok(!s1.allowed_number_keys.includes('14|건'), '없는 건수는 그대로 막음 — ' + s1.allowed_number_keys.filter((k) => /건$/.test(k)).join(','));
        const keys = ['6~9|시', '9~12|시', '12~15|시', '0~3|시', '3~6|시'], s2 = si49({ allowed_number_keys: keys });
        const n = (t) => errs49({ sea: t }, s2, /^number:/);
        assert.deepStrictEqual(n('06~15시 혼잡이 예상됩니다.'), [], '6~9·9~12·12~15 이음');
        assert.deepStrictEqual(n('00~09시 혼잡이 예상됩니다.'), []);
        assert.deepStrictEqual(n('00~12시 혼잡이 예상됩니다.').length, 0, '0~3·3~6·6~9·9~12 이음');
        assert.deepStrictEqual(n('06~16시 혼잡이 예상됩니다.'), ['number:06~16시'], '칸 끝과 안 맞으면 실패');
        assert.deepStrictEqual(n('15~06시 혼잡이 예상됩니다.'), ['number:15~06시'], '거꾸로는 실패');
        assert.deepStrictEqual(errs49({ sea: '06~15시 혼잡' }, si49({ allowed_number_keys: ['6~9|시', '12~15|시'] }), /^number:/), ['number:06~15시'], '빈 칸(9~12)이 있으면 실패 — 운영 진도 「00~12시」 꼴');
        assert.deepStrictEqual(errs49({ sea: '유의파고 0.1~0.3m' }, si49({ allowed_number_keys: ['0.1|m', '0.3|m'] }), /^number:/), ['number:0.1~0.3m'], '해구 값 묶기(다른 단위)는 그대로 실패');
    });
    await check('[§11.10.49-4] 셈말 — 「…예상되며 두 곳 모두」(구절 첫머리 「-며·-고」 — 10건) · 이름이 앞 두 문장에 나뉜 「세 곳 모두」(사용자 「앞 문장 전부까지」 — 3건) 통과 · 틀린 수·「위험구역 두 곳」은 그대로', () => {
        const lv = { land: { '안흥항': 2, '신진도': 1, '국립태안해양유물전시관': 1, '관할파출소': 2 }, sea: {} }, s = si49({ land: {}, levels: lv });
        const h = (land) => errs49({ land, sea: 'x' }, s, /^number:hangul:/);
        assert.deepStrictEqual(h('안흥항은 방문객이 평소의 2.9배로, 신진도는 1.4배로 예상되며 두 곳 모두 위험구역이 있습니다.'), []);
        assert.deepStrictEqual(h('안흥항은 방문객이 늘고 두 곳 모두 위험구역이 있습니다.'), ['number:hangul:두 곳'], '이름 1개인데 두 곳');
        assert.deepStrictEqual(h('안흥항과 신진도는 늘고 위험구역 두 곳이 있습니다.'), ['number:hangul:두 곳'], '다른 것을 셈(첫머리 아님)');
        // 독립 검토 1: 끝 글자만 보면 「에서」·「창고」·「해양경찰서」 뒤도 첫머리가 됐다 — 용언 어간 + 어미만
        for (const t of ['안흥항과 신진도 주변에서 두 곳의 위험구역이 확인됩니다.', '안흥항과 신진도에는 창고 두 곳이 있습니다.', '안흥항과 신진도 사이 해양경찰서 두 곳이 있습니다.']) assert.deepStrictEqual(h(t), ['number:hangul:두 곳'], t);
        assert.deepStrictEqual(h('안흥항과 신진도는 연안 위험지수가 높고 두 곳 모두 위험구역이 있습니다.'), [], '「높고」 뒤');
        assert.deepStrictEqual(h('안흥항은 주의 수준입니다. 신진도와 국립태안해양유물전시관은 관심 수준입니다. 세 곳 모두 위험구역이 있습니다.'), [], '앞 두 문장에 나뉜 이름 3');
        assert.deepStrictEqual(h('안흥항은 주의 수준입니다. 신진도는 관심 수준입니다. 세 곳 모두 위험구역이 있습니다.'), ['number:hangul:세 곳'], '이름 2개인데 세 곳');
    });
    await check('[§11.10.49-5] 「…해구도 잔잔할 것으로 예상됩니다」 — 가리키는 해구가 모두 서버 판정 잔잔이면 통과(사용자 「잔잔일 때만 허용」 — 5건) · 해구 없음·잔잔 아님·「평온」은 그대로 · 서버 사실 문장 대목의 단계 말(추자 바위 문장) 통과', () => {
        const hf = (st) => [{ haegu: '87해구', where: '경북남부앞바다', name: '경북남부앞바다(87해구)', sea_state: st }];   // 실제 입력의 haegu 칸은 「87해구」 꼴(stationInput)
        const lvSea = { '관할파출소': 2, '구룡포항 동방 3해리 해역': 2 };
        const f = (sea, st) => errs49({ sea }, si49({ levels: { sea: lvSea, land: {} }, sea: { haegu_forecasts: hf(st) } }), /^forbidden:결론과/);
        const t = '경북남부앞바다(87해구)도 유의파고 0.6m·풍속 4.5m/s로 잔잔할 것으로 예상됩니다.';   // 운영 구룡포 글 꼴
        assert.deepStrictEqual(f(t, '잔잔한 바다일 것으로 예상됩니다'), []);
        assert.deepStrictEqual(f(t, '물결이 다소 높을 것으로 예상됩니다'), ['forbidden:결론과 다른 단정'], '잔잔 아님');
        assert.deepStrictEqual(f('관할 해상은 잔잔할 것으로 예상됩니다.', '잔잔한 바다일 것으로 예상됩니다'), ['forbidden:결론과 다른 단정'], '해구 없음');
        assert.deepStrictEqual(f('87해구도 잔잔할 것으로 예상되어 평온합니다.', '잔잔한 바다일 것으로 예상됩니다'), ['forbidden:결론과 다른 단정'], '「평온」은 그대로');
        // 독립 검토 2: 같은 문장의 다른 대상·관할 전체까지 풀리면 안 된다 · 해구 번호 경계
        for (const t of ['경북남부앞바다(87해구)와 구룡포항 동방 3해리 해역도 잔잔할 것으로 예상됩니다.', '87해구를 비롯한 관할 해상 전체가 잔잔할 것으로 예상됩니다.', '87해구는 잔잔할 것으로 예상되고 관할 해역도 잔잔할 것으로 예상됩니다.', '187해구도 잔잔할 것으로 예상됩니다.', '87-1해구도 잔잔할 것으로 예상됩니다.'])
            assert.deepStrictEqual(f(t, '잔잔한 바다일 것으로 예상됩니다'), ['forbidden:결론과 다른 단정'], t);
        const rock = '추자도 신양항 앞 간출암은 08:10~10:40 물에 잠깁니다. 바위 위 낚시·채취 중 고립에 주의가 요구됩니다.';
        const s = si49({ land: {}, levels: { land: { '관할파출소': 1 }, sea: {} }, fact_sentences: [rock] });
        const l = (land) => errs49({ land, sea: 'x' }, s, /^level(?:-para)?:/);   // 문단 맺음(level-last·max)은 이 한 문장 시험 밖
        assert.deepStrictEqual(l('잠기는 바위가 있어 바위 위 낚시·채취 중 고립에도 주의가 요구됩니다.'), [], '서버 문장 대목(「에도」)');
        assert.ok(l('바위 위 낚시·채취 중 고립에 경계가 요구됩니다.').length > 0, '다른 단계 말은 그대로');
        assert.ok(l('바위 주변 연안 활동에도 주의가 필요합니다.').length > 0, '서버 문장이 아닌 대목은 그대로');
        // 독립 검토 3: 대목에 다른 대상 이름이 있으면 그 이름이 서버 문장에도 있어야 한다
        const s3 = si49({ land: {}, levels: { land: { '관할파출소': 1, '추자해수욕장': 1, '신양항': 1 }, sea: {} }, fact_sentences: [rock] });
        const l3 = (land) => errs49({ land, sea: 'x' }, s3, /^level(?:-para)?:/);
        assert.deepStrictEqual(l3('추자해수욕장은 방문객이 많아 낚시·채취 중 고립에도 주의가 요구됩니다.'), ['level:주의>1'], '서버 문장에 없는 대상');
        assert.deepStrictEqual(l3('신양항 갯바위 낚시·채취 중 고립에 주의가 요구됩니다.'), [], '서버 문장에 있는 대상(신양항)');
    });
    await check('[§11.10.52] 셈말 첫머리에 지시어 「이」(운영 누적 오류 E20261116-142221 G01 — 방어진·진하 「…. 이 세 곳에는 …」) · 이름 수가 다르거나 첫머리가 아니면 그대로 실패', () => {
        const L1 = "화암추 등대·방어진항·슬도는 연안 위험지수 '다소 높음'으로 관심 수준이며, 화암추 등대는 방문객이 평소의 1.2배로 예상됩니다. 12~18시 풍랑주의보 예비특보가 있어 연안 활동에 유의해야 합니다. 이 세 곳에는 사망사고 발생구역과 연안사고 다발구역이 있고 과거 익수·추락 사고 이력도 있습니다. 따라서 화암추 등대·방어진항·슬도 인근 연안에서는 관심이 요구됩니다.";
        const s1 = si49({ name: '방어진파출소', levels: { sea: {}, land: { '화암추 등대': 1, '방어진항': 1, '슬도': 1 } }, land: {} }), h = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, s1, /^number:hangul:/);
        assert.deepStrictEqual(h(L1), [], '운영 방어진 글 그대로 통과');
        const L2 = '진하해수욕장·솔개공원·솔개해수욕장은 관심 수준입니다. 이 세 곳에는 사망사고 발생구역이 있습니다. 따라서 진하해수욕장 인근 연안에서는 관심이 요구됩니다.';
        assert.deepStrictEqual(errs49({ land: L2, sea: '해상은 평소 수준입니다.' }, si49({ name: '진하파출소', levels: { sea: {}, land: { '진하해수욕장': 1, '솔개공원': 1, '솔개해수욕장': 1 } }, land: {} }), /^number:hangul:/), [], '진하(이름 속 「솔개」 겹침) 통과');
        assert.deepStrictEqual(h(L1.replace('이 세 곳에는', '이 네 곳에는')), ['number:hangul:네 곳'], '수가 다르면 실패');
        assert.deepStrictEqual(h(L1.replace('이 세 곳에는', '주변에서 이 세 곳에는')), ['number:hangul:세 곳'], '문장 가운데(「주변에서 이」)는 첫머리 아님 — 실패');
        assert.deepStrictEqual(h(L1.replace('이 세 곳에는', '사람이 많이 세 곳에')), ['number:hangul:세 곳'], '낱말 끝 「이」(「많이」)는 지시어 아님 — 실패');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.54] 세션 시험 지명 오판 12건(동사·부사 앞 낱말·몽돌·입출항·「신도해안도로 갯바위」) 통과 · 지어낸 이름은 그대로 실패 · 위험지수 숫자·확인 못 한 자료 언급은 실패 · 방문객 1.4배 미만은 입력·허용 배수에서 빠짐 · 지시문 S26~S30', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        // 2026-11-18 세션 시험(job t-202611180153-457a)에서 실제로 떨어진 문장들 — 검사기 쪽 오판
        assert.deepStrictEqual(pl('저녁부터 풍랑주의보 예비특보가 있고 이안류 자료가 없어 해변 연안 활동에 유의해야 합니다.'), [], '「없어 해변」은 이미 통과(어미 어)');
        for (const t of ['너울 자료는 확인하지 못해 해변과 방파제의 연안 활동에 유의해야 합니다.', '오후로 갈수록 해변 연안 활동에 유의해야 합니다.', '상시 위험 장소로 꼽히는 곳이라 갯바위와 몽돌 해안에서의 연안 활동에 유의해야 합니다.',
            '상시 위험 장소로 꼽혀 부두 가장자리 연안 활동에 유의해야 합니다.', '해안 절벽과 몽돌 해변의 연안 활동에 유의해야 합니다.', '충돌 사고 이력이 있어 저녁 입출항이 몰리는 때를 살펴야 합니다.', '바람이 강해질 수 있으니 포구 주변 연안 활동에 유의해야 합니다.']) assert.deepStrictEqual(pl(t), [], t);
        assert.deepStrictEqual(pl('신항 입출항 선박이 몰리는 해역이라 항로 상황을 살펴야 합니다.', ['신항']), [], '「입출항」은 일반 낱말');
        assert.deepStrictEqual(pl('오전부터 풍랑주의보 예비특보가 있고 신도해안도로 갯바위 같은 상시 위험 장소도 있습니다.', ['신도해안도로 갯바위']), [], '허용 이름이 다음 낱말까지 이어짐');
        assert.deepStrictEqual(pl('신도해안도로 앞 갯바위 같은 상시 위험 장소도 있습니다.', ['신도해안도로 갯바위']), ['place:신도해안도'], '이어지지 않으면 종전대로(이름이 깨진 꼴)');
        // 지어낸 이름은 그대로 막힌다
        assert.deepStrictEqual(pl('가짜리 해변은 연안 활동에 유의해야 합니다.'), ['place:가짜리해변']);
        assert.deepStrictEqual(pl('가짜해수욕장은 연안 활동에 유의해야 합니다.'), ['place:가짜해수욕장']);
        assert.deepStrictEqual(pl('함목몽돌해변은 연안 활동에 유의해야 합니다.'), ['place:함목몽돌해변'], '붙여 쓴 이름은 그대로 검사');
        // 독립 검토 상1 — 모양 말 앞에 이름다운 낱말이 있으면 그대로 검사(다른 관할 이름·지어낸 이름)
        assert.deepStrictEqual(pl('강동 몽돌 해변과 망치 몽돌 해수욕장은 연안 활동에 유의해야 합니다.'), ['place:강동몽돌해변', 'place:망치몽돌해수욕장']);
        assert.deepStrictEqual(pl('가짜리 모래 해변은 연안 활동에 유의해야 합니다.'), ['place:가짜리모래해변']);
        assert.deepStrictEqual(pl('강동 몽돌 해변은 연안 활동에 유의해야 합니다.', ['강동 몽돌 해변']), [], '허용 이름이면 통과');
        assert.deepStrictEqual(pl('남해 해변은 연안 활동에 유의해야 합니다.'), ['place:남해해변'], '「…해」로 끝나는 이름 앞 낱말은 그대로 검사(어미 목록은 못해·위해 등만)');
        // 위험지수 숫자 · 확인 못 한 자료
        const w = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {} }), /^word:(?:riskindex-number|missing-source)$/);
        assert.deepStrictEqual(w("넛출선착장은 연안 위험지수 67로 '높음'이 예상됩니다."), ['word:riskindex-number']);
        assert.deepStrictEqual(w("연안 위험지수가 72 '높음'입니다."), ['word:riskindex-number']);
        assert.deepStrictEqual(w("넛출선착장은 연안 위험지수 '높음'이 예상됩니다."), []);
        assert.deepStrictEqual(w('이안류 자료는 확인하지 못했습니다.'), ['word:missing-source']);
        assert.deepStrictEqual(w('너울 자료를 확인하지 못해 그 부분은 판단하지 못했습니다.'), ['word:missing-source']);
        assert.deepStrictEqual(w('확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다.'), [], 'S21·규칙 4 의 꼴은 통과');
        assert.ok(/위험지수는 숫자 없이 등급만/.test(AI.explainError('word:riskindex-number')) && /확인하지 못한 자료는 쓰지 않는다/.test(AI.explainError('word:missing-source')));
        // 방문객 1.4배 미만 — 입력(changes)·허용 배수에서 빠짐, 출처 꼬리표는 숫자 없이
        const b0 = stationsFor(1)[0], c0 = b0.land.overviewTop[0];
        const keep = c0.today.changes.slice(); c0.today.changes = ['사람 평소의 1.3배', '사람 평소의 1.4배', '사람 평소의 1.1~1.3배', '풍랑주의보 예비특보(12~18시 발효 예정)'];
        const s0 = AI.stationInput(b0); c0.today.changes = keep;
        assert.deepStrictEqual(s0.land.top[0].changes, ['사람 평소의 1.4배', '풍랑주의보 예비특보(12~18시 발효 예정)']);
        assert.ok(s0.allowed_multipliers.land.includes('1.4배') && !s0.allowed_multipliers.land.includes('1.3배') && !s0.allowed_multipliers.land.some((x) => x.includes('1.1')), String(s0.allowed_multipliers.land));
        assert.ok(!/\d/.test(String(s0.land.top[0].source || '').replace(/'[^']*'/g, '')), '출처 꼬리표에 위험지수 숫자 없음: ' + s0.land.top[0].source);
        // 독립 검토 중2·중3 — 서버 근거 줄(shown)·허용 숫자에도 위험지수 숫자·1.4배 미만 배수가 없다(화면 줄은 그대로)
        const s1 = AI.stationInput(stationsFor(1)[0]), basis = (s1.shown.land && s1.shown.land.basis) || [];
        assert.ok(basis.length && basis.every((l) => !/위험\s*지수\s*\d/.test(l)), '근거 줄 위험지수 숫자 없음: ' + basis.join(' | '));
        const rawBasis = (R.buildSummary(stationsFor(1)[0]).land || {}).basis || [];
        assert.ok(rawBasis.some((l) => /위험\s*지수\s*\d/.test(l)), '화면 줄(서버 summary)은 그대로 숫자가 있다');
        const idxNums = rawBasis.flatMap((l) => [...l.matchAll(/위험\s*지수\s*(\d+)/g)].map((m) => m[1]));
        const wR = (t) => AI.validateOverview({ ...good, land: t }, s1).errors.filter((e) => /^(?:number|word:riskindex)/.test(e));
        if (idxNums.length) for (const t of ["연안 위험지수(" + idxNums[0] + ")는 '높음'입니다. ", "연안 위험지수 '높음'(" + idxNums[0] + ")입니다. "]) assert.ok(wR(t + good.land).length > 0, '다른 꼴의 위험지수 숫자도 실패: ' + t);
        // 지시문
        const pr = AI.buildPrompt(AI.batchInput([AI.stationInput(stationsFor(1)[0])], null));
        for (const k of ['S26 ', 'S27 ', 'S28 ', 'S29 ', 'S30 ']) assert.ok(pr.includes(k), k);
        assert.ok(pr.includes('확인하지 못한 자료(missing_sources)는 문단에 쓰지 않는다') && pr.includes('평소의 1.4배 이상') && pr.includes('소형 보트·레저기구 표류'));
        assert.deepStrictEqual([AI.PROMPT_VERSION, AI.VALIDATOR_VERSION], ['sb-prompt-v18', 'sb-validate-v48']);
    });
    await check('[§11.10.54 덧] 규칙 분석 문단(AI 가 다 실패했을 때)도 같은 기준 — 위험지수 등급만 · 1.4배 미만 방문객 배수 없음(그것뿐이면 단계까지만) · 「확인하지 못한 자료」 문장 없음 · 그래도 3문장 이상 · 화면 근거 줄은 그대로', () => {
        const b = stationsFor(1)[0], A = R.ruleAnalysis(b, R.buildSummary(b));
        assert.ok(!/위험\s*지수\s*\d/.test(A.land) && /연안 위험지수 '높음'\(예상\)/.test(A.land), A.land);
        const c0 = b.land.overviewTop[0], keep = [c0.today.changes, c0.today.kinds];
        c0.today.changes = ['사람 평소의 1.3배']; c0.today.kinds = ['people'];
        const low = R.ruleAnalysis(b, R.buildSummary(b)).land;
        c0.today.changes = ['사람 평소의 1.3배', '사람 평소의 1.5배']; c0.today.kinds = ['people', 'people'];
        const mix = R.ruleAnalysis(b, R.buildSummary(b)).land;
        [c0.today.changes, c0.today.kinds] = keep;
        assert.ok(!/1\.3배/.test(low) && /주의 수준입니다\./.test(low) && !/바뀐 요소는 없습니다/.test(low), '1.4배 미만뿐이면 단계까지만: ' + low);
        assert.ok(!/1\.3배/.test(mix) && /방문객 평소의 1\.5배\(예상\)/.test(mix), mix);
        // 빠진 자료 — 문단에 「확인하지 못」 없음, 해상 자료가 다 없어도 3문장
        const m = stationsFor(1)[0]; m.land.missing = ['swell']; m.sea.missing = ['zoneForecasts']; m.sea.weather = null; m.sea.overviewTop = []; m.special = [];
        const S = R.buildSummary(m), M = R.ruleAnalysis(m, { weather: null });
        for (const k of ['land', 'sea']) { assert.ok(!/(?:확인|판단)(?:하지|되지)\s*못/.test(M[k]), k + ': ' + M[k]); const n = AI.sentences(M[k]).length; assert.ok(n >= 3 && n <= 5, k + ' ' + n + '문장: ' + M[k]); }
        assert.ok([...(S.land.basis || []), ...(S.sea.basis || [])].some((l) => /확인하지 못한 자료/.test(l)), '화면 「분석 근거」 줄은 그대로');
        assert.equal(R.RULES_VERSION, 'station-briefing-rules-v27'); assert.equal(R.VISITOR_MULT_MIN, 1.4);
    });
    await check('[§11.10.55] 누적 오류 E20261118-104914 — 실제 탈락 글로: G01 「그래도」·「갯바위나 방파제」·「백사장이나 방파제」·「남쪽 먼바다」 통과(「전남 서해앞바다」 지어낸 묶음 이름은 계속 실패) · G02 괄호 꼬리 뗀 이름·괄호 속 별칭 셈 · G03 자정 넘는 칸 잇기·연안 풍속 범위', () => {
        const pl = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, ...(o || {}) }), /^place:/);
        assert.deepStrictEqual(pl('그래도 연안 활동에서는 늘 상황 변화에 유의해야 합니다.'), [], 'G01 고성 「그래도」');
        assert.deepStrictEqual(pl('그래도 해수욕장과 스카이워크 같은 곳은 늘 연안 활동에 유의해야 합니다.'), [], 'G01 광암 「그래도해수욕장」');
        assert.deepStrictEqual(pl('동해안은 내일까지 너울에 의한 높은 물결이 백사장으로 강하게 밀려오거나 갯바위나 방파제를 넘는 곳이 있을 수 있어 연안 활동에 유의해야 합니다.'), [], 'G01 주문진');
        assert.deepStrictEqual(pl('동해안에는 오늘까지 너울에 의한 높은 물결이 갯바위나 방파제를 넘는 곳이 있다는 전망도 있습니다.'), [], 'G01 구룡포·방어진 「물결이갯바위나방파제」');
        assert.deepStrictEqual(pl('동해안은 내일까지 너울이 백사장이나 방파제를 넘는 곳이 있을 수 있어 연안 활동에 유의해야 합니다.'), [], 'G01 강릉');
        assert.deepStrictEqual(pl('가짜리 방파제는 연안 활동에 유의해야 합니다.'), ['place:가짜리방파제'], '이름다운 앞 낱말은 계속 검사');
        const seongsan = si49({ kma_zones: ['제주도남쪽바깥먼바다', '제주도동부앞바다'] });
        const sp = (t, si) => errs49({ land: null, sea: t }, si, /^place:/);
        assert.deepStrictEqual(sp('오늘 오후부터 남쪽 먼바다에서 바람이 강해지고 물결이 높아질 수 있다는 기상 전망이 있습니다.', seongsan), [], 'G01 성산 「남쪽 먼바다」 — 관할 기상청 해역 이름에 「남쪽…먼바다」가 있음');
        assert.deepStrictEqual(sp('오늘 오후부터 북쪽 먼바다에서 바람이 강해질 수 있습니다.', seongsan), ['place:북쪽먼바다'], '그 방위의 해역 이름이 없으면 실패');
        assert.deepStrictEqual(sp('12~18시에는 전남 서해앞바다 풍랑주의보 예비특보도 있습니다.', si49({ kma_zones: ['전남중부서해앞바다', '전남남부서해앞바다'] })), ['place:전남서해앞바다'], 'G01 남항 — 공식 해역 이름이 아닌 묶음은 그대로 실패(AI 어김)');
        // G02 셈말 — 실제 탈락 글
        const gp = si49({ name: '감포파출소', levels: { sea: {}, land: { '경주 양남 주상절리 전망대': 2, '양남 주상절리군 (경북 동해안 국가지질공원)': 2, '관성솔밭해변': 2 } }, land: {} });
        const h = (t, si) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si, /^number:hangul:/);
        assert.deepStrictEqual(h('경주 양남 주상절리 전망대·양남 주상절리군·관성솔밭해변은 풍랑주의보가 발효 중이어서 주의 수준입니다. 세 곳 모두 사망사고 발생구역과 연안사고 위험구역이 있습니다. 따라서 경주 양남 주상절리 전망대 등 인근 연안에서는 주의가 요구됩니다.', gp), [], 'G02 감포 — 괄호 꼬리 뗀 이름');
        const im = si49({ name: '임원파출소', levels: { sea: {}, land: { '용화해변': 2, '장호항': 2, '장호해수욕장(장호항, 장호해변)': 2 } }, land: {} });
        assert.deepStrictEqual(h('용화해변은 방문객이 늘 것으로 예상되고, 장호항과 장호해수욕장(장호항, 장호해변)도 풍랑주의보 영향으로 주의 수준입니다. 세 곳 모두 사망사고 발생구역을 포함한 위험구역이 있습니다. 따라서 용화해변 등 인근 연안에서는 주의가 요구됩니다.', im), [], 'G02 임원 — 괄호 속 별칭은 한 곳');
        assert.deepStrictEqual(h('용화해변은 방문객이 늘 것으로 예상되고, 장호항과 장호해수욕장(장호항, 장호해변)도 주의 수준입니다. 네 곳 모두 위험구역이 있습니다. 따라서 용화해변 등 인근 연안에서는 주의가 요구됩니다.', im), ['number:hangul:네 곳'], '수가 틀리면 그대로 실패');
        const ds = si49({ name: '대산파출소', levels: { sea: {}, land: { '도비도항': 1, '삼길포 선상어시장(삼길포 어시장)': 1, '삼길포항': 1 } }, land: {} });
        assert.deepStrictEqual(h('도비도항·삼길포 선상어시장(삼길포 어시장)·삼길포항은 관심 수준입니다. 풍랑주의보 예비특보가 있고, 네 곳의 위험구역에는 사망사고 발생구역도 포함되어 있습니다. 따라서 도비도항 등 인근 연안에서는 관심이 요구됩니다.', ds), ['number:hangul:네 곳'], 'G02 대산 — 세 곳을 넷이라 쓴 것은 AI 어김(실패 유지)');
        // G03 숫자
        const tm = si49({ allowed_number_keys: ['21~24|시', '0~3|시', '3~6|시', '21|시', '6|시', '0.8|해리'] });
        const nn = (o, si) => AI.validateOverview(o, si).errors.filter((e) => /^number:/.test(e));
        assert.deepStrictEqual(nn({ land: null, sea: '따라서 21시~6시 주문진항 남남서방 0.8해리 해역 운항에 주의가 요구됩니다.' }, tm), [], 'G03 주문진·강릉 — 21~24시 + 0~3시 + 3~6시');
        assert.deepStrictEqual(nn({ land: null, sea: '따라서 21시~9시 주문진항 남남서방 0.8해리 해역 운항에 주의가 요구됩니다.' }, tm), ['number:21시~9시'], '6~9시 칸이 없으면 실패');
        assert.deepStrictEqual(nn({ land: null, sea: '따라서 18시~6시 주문진항 남남서방 0.8해리 해역 운항에 주의가 요구됩니다.' }, tm), ['number:18시~6시'], '18~21시 칸이 없으면 실패');
        const wd = si49({ land: {}, allowed_number_keys: ['8|m/s', '10|m/s', '11|m/s'] });
        assert.deepStrictEqual(nn({ land: '상주은모래비치와 설리해수욕장은 해안 바람이 8~10m/s로 예상됩니다.', sea: '해상은 평소 수준입니다.' }, wd), [], 'G03 남해 — 연안 풍속 범위(양 끝 허용)');
        assert.deepStrictEqual(nn({ land: '해안 바람이 9~10m/s로 예상됩니다.', sea: '해상은 평소 수준입니다.' }, wd), ['number:9~10m/s'], '한쪽 끝이 허용 숫자가 아니면 실패');
        assert.deepStrictEqual(nn({ land: '해안 바람이 10~8m/s로 예상됩니다.', sea: '해상은 평소 수준입니다.' }, wd), ['number:10~8m/s'], '뒤집힌 범위는 실패');
        assert.deepStrictEqual(nn({ land: null, sea: '두 해구는 풍속 8~10m/s로 예상됩니다.' }, wd), ['number:8~10m/s'], '해상 문단은 S24 그대로(해구마다 따로)');
        // 독립 검토(v21) 반영 — 새 구멍 막힘
        for (const t of ['왕산마리나 부두는 연안 활동에 유의해야 합니다.', '가짜마리나 방파제는 연안 활동에 유의해야 합니다.', '코나 해변은 연안 활동에 유의해야 합니다.']) assert.equal(pl(t).length, 1, '「나」로 끝나는 이름은 계속 검사: ' + t);
        assert.deepStrictEqual(sp('가짜 남쪽 먼바다에서 바람이 강해질 수 있습니다.', seongsan), ['place:가짜남쪽먼바다'], '앞에 지어낸 이름이 붙으면 실패');
        assert.deepStrictEqual(sp('동쪽 먼바다에서 바람이 강해질 수 있습니다.', si49({ kma_zones: ['제주도남동쪽안쪽먼바다'] })), ['place:동쪽먼바다'], '「동쪽」이 「남동쪽」 안에서 맞지 않음');
        const day = si49({ allowed_number_keys: ['0~3|시', '3~6|시', '6~9|시', '9~12|시', '12~15|시', '15~18|시', '18~21|시', '21~24|시'] });
        assert.deepStrictEqual(nn({ land: null, sea: '따라서 9시~6시 해역 운항에 주의가 요구됩니다.' }, day), ['number:9시~6시'], '자정 너머는 21시 이후 시작만');
        assert.deepStrictEqual(nn({ land: '해안 바람이 8시~10m/s로 예상됩니다.', sea: '해상은 평소 수준입니다.' }, wd), ['number:8시~10m/s'], '왼쪽 단위가 다르면 실패');
        const jh = si49({ name: '진해파출소', levels: { sea: {}, land: { '우도(창원 진해)': 1, '진해루': 1, '속천항': 1 } }, land: {} });
        assert.deepStrictEqual(h('진해루와 속천항은 관심 수준입니다. 바람이 강해지는 경우도 있어 세 곳 모두 유의해야 합니다. 따라서 진해루 인근 연안에서는 관심이 요구됩니다.', jh), ['number:hangul:세 곳'], '괄호 뗀 짧은 이름(우도)은 흔한 낱말 속에서 세지 않음');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.57] 세션 정시 판 첫 운영(11-19 17:30 판) 지명 오판 4건 — 「상시 위험 장소에서도 연안 활동」·「장소 주변에서도 연안 활동」 통과(원문 문장) · 지어낸 섬 이름은 계속 실패', () => {
        const pl = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {} }), /^place:/);
        assert.deepStrictEqual(pl('이들 해변에서는 소형 보트·레저기구 표류에 유의해야 하며, 등 상시 위험 장소에서도 연안 활동에 유의해야 합니다.'), [], '속초 「상시위험장소에서도」');
        assert.deepStrictEqual(pl('등 상시 위험 장소에서도 연안 활동에 유의해야 합니다.'), [], '호미곶·구룡포');
        assert.deepStrictEqual(pl('등 상시 위험 장소 주변에서도 연안 활동에 유의해야 합니다.'), [], '남항 「주변에서도」');
        assert.deepStrictEqual(pl('가짜섬도 연안 활동에 유의해야 합니다.').length, 1, '「…도」 섬 이름 꼴은 계속 검사');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.58] 누적 오류 E20261120-110944 — 실제 탈락 글로: G01 「있었던 해수욕장」·「사고였던 해수욕장」·「포함된 해수욕장」(관형 어미 -던·-된)·「바깥쪽 해구」·「잔잔하더라도」·「잔잔해 보여도」 통과 · v23 에서 이미 풀린 「기상청 전망에서도」·「주변에서도」 그대로 통과 · 지어낸 이름·「동해 쪽 먼바다」·AI 가 어긴 숫자(8~9곳·4~5곳·6~9시·2건·3곳·2곳)·따옴표 단계·6문장·「기준」은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [] }), /^place:/);
        // G01 — 운영 글 그대로(관할 이름은 허용 이름으로 줌 — md 에 관할 입력이 남지 않아 글에 나온 관광지 이름만)
        assert.deepStrictEqual(pl("칠포해수욕장은 연안 위험지수 '다소 높음'이 예상되어 관심 수준입니다. 이곳은 위험구역이 있고 과거 연안사고 2건(익수 1건·표류 1건)이 있었던 해수욕장이라 연안 활동에 유의해야 합니다. 이 밖의 관광지는 평소와 달라진 요소가 확인되지 않았습니다. 따라서 칠포해수욕장 인근 연안에서는 관심이 요구됩니다.", ['칠포해수욕장']), [], '영일만 「있었던해수욕장」');
        assert.deepStrictEqual(pl("흥환간이해수욕장은 연안 위험지수 '다소 높음'이 예상되고, 해안 바람이 11m/s로 예상되어 관심 수준입니다. 과거 연안사고 6건(익수 2건·고립 1건·기타 1건)이 있었던 해수욕장이라 소형 보트·레저기구 표류에 유의해야 합니다. 따라서 흥환간이해수욕장 인근 연안에서는 관심이 요구됩니다.", ['흥환간이해수욕장']), [], '호미곶');
        assert.deepStrictEqual(pl("오류고아라해변은 연안 위험지수 '다소 높음'이 예상되고 해안 바람이 10m/s로 예상되어 관심 수준입니다. 위험구역이 있고 과거 연안사고 6건(익수 2건·고립 1건·기타 1건)이 있었던 해수욕장이라 소형 보트·레저기구 표류에 유의해야 합니다. 따라서 오류고아라해변 인근 연안에서는 관심이 요구됩니다.", ['오류고아라해변']), [], '감포');
        const seongsan = ['광치기해변', '성산포성당', '표선 해비치 해변'];
        assert.deepStrictEqual(pl('광치기해변은 풍랑주의보가 발효 중이고 방문객이 평소의 1.4배로 예상되어 주의 수준입니다. 이곳은 위험구역과 사망사고 발생구역이 있는 해수욕장이며, 해안 바람이 11m/s로 강할 것으로 예상되어 소형 보트·레저기구 표류에 유의해야 합니다. 성산포성당은 같은 풍랑주의보 영향으로 주의 수준이고 위험구역이 있습니다. 표선 해비치 해변은 과거 연안사고 6건 중 익수 3건·표류 2건이 있었던 해수욕장으로, 강한 바람 속 표류에 유의해야 합니다. 따라서 광치기해변·성산포성당·표선 해비치 해변 인근 연안에서는 주의가 요구됩니다.', seongsan), [], '성산 11-18 「있었던해수욕장」');
        assert.deepStrictEqual(pl('광치기해변·성산포성당·표선 해비치 해변은 풍랑주의보가 발효 중이어서 주의 수준입니다. 이들 장소는 위험구역이 있고, 광치기해변은 사망사고 발생구역이 포함된 해수욕장이며, 표선 해비치 해변은 2020~2024 연안사고 6건(익수 3건·표류 2건 등)이 있었던 곳입니다. 해안 바람이 11m/s로 강할 것으로 예상되어 광치기해변과 표선 해비치 해변에서는 소형 보트·레저기구 표류에 유의해야 합니다. 풍랑주의보는 21일 9~12시에 해제될 예정이어서 그때까지 연안 상황 변화를 살펴야 합니다. 따라서 광치기해변·성산포성당·표선 해비치 해변 인근 연안에서는 주의가 요구됩니다.', seongsan), [], '성산 11-19 「발생구역이포함된해수욕장」');
        assert.deepStrictEqual(pl("솔개해수욕장은 연안 위험지수 '다소 높음'이 예상되어 관심 수준입니다. 이곳은 위험구역이 있고 2020~2024년 연안사고 1건이 표류 사고였던 해수욕장이라 연안 활동에 유의해야 합니다. 따라서 솔개해수욕장 인근 연안에서는 관심이 요구됩니다.", ['솔개해수욕장']), [], '진하 「표류사고였던해수욕장」');
        assert.deepStrictEqual(sp("전남서부남해앞바다중 평수구역의 213해구는 유의파고 1.1m·풍속 11.3m/s로 물결이 다소 높고 바람이 강할 것으로, 5213해구는 유의파고 0m·풍속 7.4m/s로 잔잔한 바다일 것으로 예상됩니다. 해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있지만, 확인된 자료에서는 그 밖에 평소와 달라진 요소가 확인되지 않았습니다. 바깥쪽 해구는 바람이 강할 것으로 예상되어 나가는 방향에 따라 바다 상태가 달라질 수 있습니다. 따라서 출항 전 기상 확인에 평소처럼 관심이 요구됩니다."), [], '회진(세션 글) 「바깥쪽해구」');
        assert.deepStrictEqual(sp("전남동부남해앞바다중 서부평수구역·전남동부남해앞바다(214해구)는 유의파고 1.1m·풍속 11.9m/s로 물결이 다소 높고 바람이 강할 것으로 예상됩니다. 해양사고 위험예보(KOMSA 기준)만 '경계'인 해역이 있지만, 확인된 자료에서는 그 밖에 평소와 달라진 요소가 확인되지 않았습니다. 안쪽 평수구역은 잔잔하더라도 바깥쪽으로 나갈수록 바람이 강해질 수 있어 가는 방향의 바다 상태를 살펴야 합니다. 따라서 출항 전 기상 확인에 평소처럼 관심이 요구됩니다.", ['전남동부남해앞바다']), [], '녹동(세션 글) 「잔잔하더라도」');
        assert.deepStrictEqual(pl('돝섬해상유원지는 연안 위험지수가 다소 높을 것으로 예상되고 너울도 예상되어 관심 수준이며, 과거 연안사고 4건 중 3건이 익수 사고였던 곳입니다. 황덕도는 방문객이 평소의 1.6배로 예상되고, 물안해수욕장은 해안 바람 9m/s가 예상되어 소형 보트·레저기구 표류에 유의해야 합니다. 이들 장소 모두 너울이 밀려올 수 있어 잔잔해 보여도 연안 상황 변화를 살펴야 합니다. 따라서 돝섬해상유원지·황덕도·물안해수욕장 인근 연안에서는 관심이 요구됩니다.', ['돝섬해상유원지', '황덕도', '물안해수욕장']), [], '마산(세션 글) 「잔잔해보여도」');
        // v23(§11.10.57 「…에서도」)에서 이미 풀린 것 — 운영 글 그대로
        assert.deepStrictEqual(sp('기상청 전망에서도 동해상에 바람이 강하고 물결이 높아질 수 있다고 하므로 해상 상황의 변화에 유의해야 합니다.'), [], '영일만 「기상청전망에서도」');
        assert.deepStrictEqual(sp('오늘 06시부터 풍랑주의보가 발효 중이고, 기상청 전망에서도 동해상은 바람이 강하고 물결이 높게 일겠다고 합니다.'), [], '축산 「기상청전망에서도」');
        assert.deepStrictEqual(pl('부산 송도해수욕장 등 상시 위험 장소 주변에서도 연안 활동에 유의해야 합니다.', ['부산 송도해수욕장']), [], '남항(세션 글) 「주변에서도」');
        // 막혀야 할 것은 그대로 — 지어낸 이름이 붙은 꼴 · 다른 접미사 · 낱말째가 아닌 「보여도」
        assert.equal(pl('과거 연안사고가 있었던 가짜 해수욕장이라 연안 활동에 유의해야 합니다.').length, 1, '「있었던」 뒤 이름다운 낱말은 그대로 검사');
        assert.equal(pl('표류 사고였던 가짜해수욕장이라 연안 활동에 유의해야 합니다.').length, 1, '붙여 쓴 이름은 그대로 검사');
        assert.deepStrictEqual(pl('가짜리 해수욕장이라 연안 활동에 유의해야 합니다.'), ['place:가짜리해수욕장']);
        assert.equal(sp('가짜 바깥쪽 해구는 바람이 강할 것으로 예상됩니다.').length, 1, '앞에 이름다운 낱말이 붙으면 검사');
        assert.deepStrictEqual(sp('바깥쪽 먼바다는 바람이 강할 것으로 예상됩니다.'), ['place:바깥쪽먼바다'], '「바깥쪽」은 해구에만 — 먼바다·앞바다는 그대로');
        assert.deepStrictEqual(sp('가짜보여도 해역은 바람이 강할 것으로 예상됩니다.'), ['place:가짜보여도'], '「보여도」는 띄어 쓴 낱말째일 때만');
        assert.deepStrictEqual(sp('기상청 해상 전망에서는 동해 쪽 먼바다에 바람이 강하고 물결이 높아질 수 있다고 해, 이후 해상 상황의 변화를 살펴야 합니다.', ['울산앞바다']), ['place:동해쪽먼바다'], '진하 「동해 쪽 먼바다」 — 공식 이름이 아닌 줄임(사용자 결정 전까지 그대로 실패)');
        // 사용자 「1- 허용」(2026-11-20): 바다 이름 + 쪽 + 먼바다 — 그 관할 기상청 해역에 「동해…먼바다」가 있을 때만
        const kzs = (t, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: ['울산앞바다'], kma_zones: kz }), /^place:/);
        const JH = '기상청 해상 전망에서는 동해 쪽 먼바다에 바람이 강하고 물결이 높아질 수 있다고 해, 이후 해상 상황의 변화를 살펴야 합니다.';
        assert.deepStrictEqual(kzs(JH, ['동해남부남쪽먼바다']), [], '진하 운영 글 — 동해…먼바다 해역이 있으면 통과');
        assert.deepStrictEqual(kzs(JH, ['남해동부먼바다']), ['place:동해쪽먼바다'], '그 바다 해역이 없으면 실패');
        assert.deepStrictEqual(kzs('동해 쪽 앞바다에 바람이 강합니다.', ['동해남부남쪽먼바다']), ['place:동해쪽앞바다'], '꼬리(앞바다·먼바다)가 다르면 실패');
        assert.deepStrictEqual(kzs('동해 쪽 안쪽먼바다에 바람이 강합니다.', ['동해남부남쪽먼바다']), ['place:동해쪽안쪽먼바다'], '안쪽·바깥을 품은 해역이 없으면 실패');
        assert.deepStrictEqual(kzs('가짜 쪽 먼바다에 바람이 강합니다.', ['동해남부남쪽먼바다']), ['place:가짜쪽먼바다'], '바다 이름이 아니면 실패');
        assert.deepStrictEqual(kzs('동해가짜 쪽 먼바다에 바람이 강합니다.', ['동해남부남쪽먼바다']), ['place:동해가짜쪽먼바다'], '바다 이름 뒤에 다른 말이 붙으면 실패');
        // G02 — AI 가 어긴 숫자(md 의 허용 숫자 가운데 관련 값)
        const nn = (o, keys) => AI.validateOverview(o, si49({ land: o.land ? {} : null, allowed_number_keys: keys })).errors.filter((e) => /^number:/.test(e));
        // 사용자 「(가) 허용 … 이것으로 진행」(2026-11-20): 장소 수 범위는 양 끝이 둘 다 허용 숫자이고 작은 수~큰 수일 때만 통과
        assert.deepStrictEqual(nn({ land: '이들 장소는 위험구역이 8~9곳이고 과거 익수·표류 등 연안사고 이력이 있어 연안 활동에 유의해야 합니다.', sea: '해상은 평소 수준입니다.' }, ['8|곳', '9|곳', '14|곳']), [], '임원 운영 글 — 8곳·9곳 둘 다 있음 → 통과');
        assert.deepStrictEqual(nn({ land: '위험구역이 7~9곳입니다.', sea: '해상은 평소 수준입니다.' }, ['8|곳', '9|곳']), ['number:7~9곳'], '없는 숫자(7곳)가 끼면 실패');
        assert.deepStrictEqual(nn({ land: '위험구역이 9~8곳입니다.', sea: '해상은 평소 수준입니다.' }, ['8|곳', '9|곳']), ['number:9~8곳'], '거꾸로는 실패');
        assert.deepStrictEqual(nn({ land: '위험구역이 8~9개입니다.', sea: '해상은 평소 수준입니다.' }, ['8|곳', '9|곳']), ['number:8~9개'], '단위가 다르면 실패');
        assert.deepStrictEqual(nn({ land: '위험구역이 4~5곳씩 있어 연안 활동에 유의해야 합니다.', sea: '해상은 평소 수준입니다.' }, ['4|곳', '5|곳', '19|곳']), [], '울릉 — 4곳·5곳 둘 다 있음 → 통과');
        assert.deepStrictEqual(nn({ land: null, sea: '이 바람과 물결은 18일 21시부터 높아지기 시작해 6~9시부터 낮아질 것으로 예상됩니다.' }, ['18|일', '21|시', '0|시', '3|시', '6|시', '9|시', '12|시', '15|시', '18|시']), ['number:6~9시'], '완도 — 허용 칸(x~y시)이 없는 새 범위');
        assert.deepStrictEqual(nn({ land: null, sea: '과거 접촉 1건·침수 2건의 사고 이력이 있습니다.' }, ['1|건', '3|곳']), ['number:2건'], '영광');
        assert.deepStrictEqual(nn({ land: '이들 장소에는 사망사고 발생구역이 3곳씩 포함되어 있습니다.', sea: '해상은 평소 수준입니다.' }, ['3|', '3|건', '8|곳', '9|곳', '10|곳', '11|곳']), ['number:3곳'], '축산');
        assert.deepStrictEqual(nn({ land: '위험구역 6곳 중 사망사고 발생구역이 2곳이며, 풍랑주의보 예비특보도 있습니다.', sea: '해상은 평소 수준입니다.' }, ['6|곳', '1|곳', '2|', '8|곳']), ['number:2곳'], '서귀포');
        // G05·G07·G08 — AI 가 어긴 꼴
        assert.deepStrictEqual(errs49({ land: null, sea: "거문도항 동방 1.8해리 해역(214-9해구)은 같은 예비특보로 '주의' 수준입니다." }, si49({ allowed_labels: ["'경계'"] }), /^label:/), ["label:'주의'"], '거문 — 자료에 없는 따옴표 단계');
        assert.equal(AI.sentences("목포항 서방 3.8해리 해역(204-5해구)은 15~21시 해양사고 위험예보가 '주의'로 예상되고, 같은 시간대 혼잡 예보도 '높음'으로 충돌·접촉 주의 안내가 있습니다. 이 해역에는 과거 충돌·좌초 사고 이력이 있습니다. 목포항 서남서방 4.3해리 해역(204-5해구)은 15~24시 혼잡 예보가 '높음'이어서 관심 수준입니다. 바다 상태는 전남중부서해앞바다중 앞평수구역·전남남부서해앞바다중 평수구역(204해구)이 잔잔한 바다일 것으로 예상됩니다. 해양사고 위험예보(KOMSA 기준)만 '주의'인 해역도 있습니다. 따라서 15~21시 목포항 서방 3.8해리 해역 운항에 주의가 요구됩니다.").length, 6, '남항 — 실제로 6문장');
        assert.deepStrictEqual(errs49({ land: '용화해변은 연안 위험지수 기준으로 주의 수준이고, 연안 활동에 유의해야 합니다.', sea: '해상은 평소 수준입니다.' }, si49({ land: {} }), /^word:기준$/), ['word:기준'], '임원 「기준」');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
        // 독립 검토(2026-11-20) 반례 — 끝 글자 「던·된」·「더라」만 보면 지어낸 이름이 통과했다(v24 처음 판). 관형 어미 꼴·용언 「더라」만 허용으로 좁힌 뒤 모두 실패해야 한다.
        for (const [t, want] of [['원던 해변은 관심 수준입니다.', 'place:원던해변'], ['영도던 해수욕장은 관심 수준입니다.', 'place:영도던해수욕장'], ['황된 갯바위는 관심 수준입니다.', 'place:황된갯바위'],
            ['삼척된 해수욕장에서는 관심이 필요합니다.', 'place:삼척된해수욕장'], ['동해된 먼바다는 물결이 높습니다.', 'place:동해된먼바다'], ['포항된 앞바다는 물결이 높습니다.', 'place:포항된앞바다'],
            ['마더라도 연안에 관심이 필요합니다.', 'place:마더라도'], ['가덕더라도 연안에 관심이 필요합니다.', 'place:가덕더라도']]) {
            assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        }
    });
    await check('[§11.10.61] 누적 오류 E20261121-083439 — 세션 글 지명 오판 「전망해 먼바다」(3)·「해안도로와」·「전망대 아래 갯바위」 통과 · 지어낸 이름·「몽돌해변」(붙여 쓴 꼴 — 실제 이름과 같아 사용자 결정 전)·「남동쪽 연안바다」(결정 전)·AI 가 어긴 꼴은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 운영 글 그대로(세션 정시 판 11-20 17:30 판) — 관할 입력은 export 에 남지 않아 글에 나온 해역·관광지 이름을 허용 이름으로 준다
        assert.deepStrictEqual(sp('전남동부남해앞바다중 동부평수구역의 97해구는 유의파고 0.1m·풍속 7.9m/s로 잔잔한 바다일 것으로, 5214해구는 유의파고 0m·풍속 7.1m/s로 잔잔한 바다일 것으로 예상됩니다. 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 다만, 기상청은 남해먼바다에 내일까지 바람이 강하게 불 것으로 전망해 먼바다로 나가는 선박은 기상 변화를 살펴야 합니다. 따라서 여호파출소 관할 해상에서는 평소처럼 출항 전 기상 확인에 관심이 요구됩니다.', ['전남동부남해앞바다중 동부평수구역', '여호파출소'], ['남해먼바다']), [], '여호 「전망해먼바다」');
        assert.deepStrictEqual(sp('울산앞바다중 연안바다·울산앞바다(5087해구)는 유의파고 0.6m·풍속 8.2m/s로 바람이 다소 강할 것으로 예상됩니다. 관할 해역에서 위험이 높아진 해역은 없어 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 다만, 기상청은 동해먼바다에 바람이 강하게 불 것으로 전망해 먼바다로 나가는 선박은 기상 변화를 살펴야 합니다. 따라서 강동파출소 관할 해상에서는 평소처럼 출항 전 기상 확인에 관심이 요구됩니다.', ['울산앞바다중 연안바다', '울산앞바다', '강동파출소'], ['동해먼바다']), [], '강동 「전망해먼바다」');
        assert.deepStrictEqual(pl('장승포 해안일주도로는 연안 위험지수가 다소 높게 예상되는 관심 수준이고, 과거 고립 사고가 있었던 곳입니다. 능포수변공원과 장승포항도 사망사고 발생구역과 연안사고 다발구역이 있는 곳으로 연안 위험지수가 다소 높게 예상되어 관심 수준입니다. 바람이 다소 강한 저녁에는 해안도로와 항구 주변 연안 활동에 유의해야 합니다. 따라서 장승포 해안일주도로·능포수변공원·장승포항 인근 연안에서는 관심이 요구됩니다.', ['장승포 해안일주도로', '능포수변공원', '장승포항']), [], '고현 「해안도로와」');
        assert.deepStrictEqual(sp('다만, 기상청은 남해먼바다에 내일까지 바람이 강하게 불 것으로 전망해 먼바다로 나가는 선박은 기상 변화를 살펴야 합니다.', [], ['남해먼바다']), [], '거제남부 해상 「전망해먼바다」');
        assert.deepStrictEqual(pl('다만, 바람이 다소 강하게 부는 저녁에는 전망대 아래 갯바위 주변 연안 활동에 유의해야 합니다.'), [], '거제남부 연안 「전망대아래갯바위」');
        // 같은 운영 글의 「몽돌해변」(붙여 씀)은 그대로 실패 — 관광지 이름에 「몽돌해수욕장/몽돌해변」이 실제로 있어 사용자 결정 전에는 풀지 않는다
        assert.deepStrictEqual(pl('다만, 바람이 다소 강하게 부는 저녁에는 몽돌해변과 전망대 아래 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:몽돌해변'], '거제남부 「몽돌해변」 — 결정 전 그대로');
        assert.deepStrictEqual(sp('남동쪽 연안바다는 특보가 풀린 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대이며, 종달항 인근 해역은 주의 수준입니다.', ['종달항'], ['제주도동부앞바다']), ['place:남동쪽연안바다'], '성산 「남동쪽 연안바다」 — 결정 전 그대로');
        // 막혀야 할 것은 그대로 — 붙여 쓴 「…전망해」 · 이름다운 앞 낱말이 있는 해안도로·붙여 쓴 해안도로 · 「아래」 앞이 「전망대」가 아닌 꼴(「바람 아래 해수욕장」 — 실제 이름 「바람아래해수욕장」을 띄어 쓴 꼴)
        assert.deepStrictEqual(sp('가짜전망해 먼바다로 나가는 선박은 기상 변화를 살펴야 합니다.'), ['place:가짜전망해먼바다'], '「전망해」는 낱말째만');
        assert.deepStrictEqual(pl('가짜 해안도로와 항구 주변 연안 활동에 유의해야 합니다.'), ['place:가짜해안도'], '이름다운 앞 낱말이 있는 해안도로는 검사');
        assert.deepStrictEqual(pl('저녁에는 가짜해안도로와 항구 주변 연안 활동에 유의해야 합니다.'), ['place:가짜해안도'], '붙여 쓴 이름은 검사');
        assert.deepStrictEqual(pl('저녁에는 바람 아래 해수욕장 주변 연안 활동에 유의해야 합니다.'), ['place:바람아래해수욕장'], '「아래」만으로는 일반 말로 보지 않음');
        assert.deepStrictEqual(pl('저녁에는 가짜 아래 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:가짜아래갯바위']);
        assert.deepStrictEqual(pl('저녁에는 전망대 아래 가짜갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:전망대아래가짜갯바위'], '붙여 쓴 이름은 검사');
        // 독립 검토 반례 — 처음 판(「해안도로」로 시작하는 낱말 모두 · 「전망대」 앞 이름 안 봄)에서 통과하던 것
        for (const [t, want] of [['저녁에는 해안도로변항 주변 연안 활동에 유의해야 합니다.', 'place:해안도로변항'], ['저녁에는 해안도로해수욕장 주변 연안 활동에 유의해야 합니다.', 'place:해안도로해수욕장'],
            ['부산, 해안도로가짜항 주변 연안 활동에 유의해야 합니다.', 'place:해안도로가짜항'], ['저녁에는 아미산 전망대 아래 갯바위 주변 연안 활동에 유의해야 합니다.', 'place:전망대아래갯바위'],
            ['저녁에는 가짜리 전망대 아래 해수욕장 주변 연안 활동에 유의해야 합니다.', 'place:전망대아래해수욕장']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        assert.deepStrictEqual(pl('저녁에는 해안도로에서는 연안 활동에 유의해야 합니다.'), [], '「해안도로 + 조사」');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.63] 누적 오류 E20261123-054849 — 세션 글 「통항 흐름을 살펴야」·「보여 통항」(통항 = 배가 지나다님 — 운항·출항과 같은 일반 말) 통과 · 실제 항구 이름 「홀통항」·「봉통항」·지어낸 「가짜통항」·「바깥먼바다」(결정 전)·「남해서부쪽먼바다」(AI 가 이름을 틀림)는 계속 실패', () => {
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 운영 글 그대로(세션 정시 판 11-22 22:20 시작 — place:통항 8건·place:보여통항 6건 중 꼴마다 하나씩). 관할 입력은 export 에 남지 않아 글에 나온 해역·항구 이름을 허용 이름으로 준다
        assert.deepStrictEqual(sp("전남중부서해앞바다중 앞평수구역·전남남부서해앞바다중 평수구역(204해구)은 유의파고 0.1m·풍속 7.4m/s로 잔잔한 바다일 것으로 예상됩니다. 신월항 서방 3.9해리 해역은 새벽부터 낮까지 혼잡 예보 '높음'으로 충돌·접촉 주의 안내가 이어지는 해역이고, 과거 좌초/좌주 1건·침수 1건이 있었습니다. 바다는 잔잔하더라도 선박이 몰리는 시간대의 통항 흐름을 살펴야 합니다. 따라서 03~24시 신월항 서방 3.9해리 해역 운항에 관심이 요구됩니다.", ['전남중부서해앞바다중 앞평수구역', '전남남부서해앞바다중 평수구역', '신월항']), [], '북항 「시간대의 통항 흐름을」');
        assert.deepStrictEqual(sp("전남동부남해앞바다중 동부평수구역(97해구)은 유의파고 0.4m·풍속 6m/s로 잔잔한 바다일 것으로 예상됩니다. 광양항 서북서방 0.8해리 해역은 밤사이부터 아침까지 혼잡 예보 '높음'으로 충돌·접촉 주의 안내가 있고, 과거 좌초 7건·좌초/좌주 7건 등 선박사고가 있었던 해역입니다. 신덕항 북북서방 3.3해리 해역은 밤사이 혼잡 예보 '매우높음'이 예상되어 선박이 몰리는 시간대의 통항을 살펴야 합니다. 따라서 11월 22일 21시~11월 24일 00시 광양항 서북서방 0.8해리 해역 운항에 관심이 요구됩니다.", ['전남동부남해앞바다중 동부평수구역', '광양항', '신덕항']), [], '광양 「시간대의 통항을」');
        assert.deepStrictEqual(sp("울산앞바다중 평수구역·울산앞바다(92해구)는 유의파고 1.4m·풍속 9.9m/s로 물결이 다소 높고 바람이 다소 강할 것으로, 울산앞바다중 연안바다·울산앞바다(5087해구)는 유의파고 0.9m·풍속 8.2m/s로 바람이 다소 강할 것으로 예상됩니다. 방어진항 남동방 1.7해리 해역은 새벽부터 낮까지 혼잡 예보 '높음'으로 충돌·접촉 주의 안내가 있고, 과거 충돌 13건이 있었던 해역입니다. 12시까지 잔잔하다가 15시부터 물결이 다소 높아질 것으로 보여 통항 흐름을 살펴야 합니다. 따라서 03~24시 방어진항 남동방 1.7해리 해역 운항에 관심이 요구됩니다.", ['울산앞바다중 평수구역', '울산앞바다중 연안바다', '울산앞바다', '방어진항']), [], '방어진 「보여 통항 흐름을」');
        assert.deepStrictEqual(sp("이곳은 과거 충돌 11건·좌초/좌주 10건 등 선박사고가 잦았고, 15시부터 물결이 다소 높아질 것으로 보여 통항을 살펴야 합니다."), [], '울산항 「보여 통항을」');
        assert.deepStrictEqual(sp("3시까지 물결이 다소 높다가 6시부터 잔잔해질 것으로 보이지만 선박이 몰리는 시간대의 통항을 살펴야 합니다."), [], '포항 「시간대의 통항을」');
        assert.deepStrictEqual(sp("미조항 남서방 4.8해리 해역도 같은 시간대 혼잡이 예상되어 통항 흐름을 살펴야 합니다.", ['미조항']), [], '여수바다 「예상되어 통항 흐름을」');
        // 막혀야 할 것은 그대로 — 「통항」으로 끝나는 실제 항구 이름(official_ports 「홀통항」·「봉통항」·「신월4통항」 — 다른 관할 이름)·지어낸 이름은 낱말째 「통항」이 아니라 검사된다
        assert.deepStrictEqual(sp('홀통항 주변 해역은 선박이 몰리는 시간대입니다.'), ['place:홀통항'], '실제 항구 이름(이 관할 허용 이름에 없음)');
        assert.deepStrictEqual(sp('봉통항과 가짜통항 인근 해역은 선박이 몰리는 시간대입니다.'), ['place:봉통항', 'place:가짜통항']);
        assert.deepStrictEqual(sp('홀통항 주변 해역은 선박이 몰리는 시간대입니다.', ['홀통항']), [], '허용 이름이면 통과');
        // 독립 검토 반례 — 처음 판(NOT_PLACE 에 「통항」)에서 통과하던 띄어 쓴 이름. 이름다운 앞 낱말이 있으면 검사한다
        for (const [t, want] of [['홀 통항 주변 해역은 선박이 몰리는 시간대입니다.', 'place:홀통항'], ['봉 통항 인근 해역에서는 선박이 몰립니다.', 'place:봉통항'], ['가짜 통항 앞 해상은 선박이 몰립니다.', 'place:가짜통항'],
            ['가덕 통항 앞 해상은 선박이 몰립니다.', 'place:가덕통항'], ['신월4통항 인근 해역은 물결이 높습니다.', 'place:신월4통항'], ['신월4 통항 인근 해역은 물결이 높습니다.', 'place:통항'], ['통항 방파제 주변은 물결이 높습니다.', 'place:통항방파제']]) assert.ok(sp(t).includes(want), t + ' → ' + JSON.stringify(sp(t)));
        assert.deepStrictEqual(sp('홀 통항 주변 해역은 선박이 몰리는 시간대입니다.', ['홀통항']), [], '띄어 쓴 허용 이름은 통과');
        assert.deepStrictEqual(sp('선박 통항이 많은 시간대입니다. 통항은 낮에 몰립니다.'), [], '「선박 통항」·낱말째 「통항은」');
        // 같은 내보내기의 AI 어김·결정 전 꼴은 그대로 실패 — 「바깥먼바다」(해역 이름 없이 — §11.10.58 「안쪽 먼바다」처럼 결정 없이는 풀지 않음) · 「남해서부쪽먼바다」(「남해서부서쪽먼바다」를 틀리게 씀)
        // 「바깥먼바다」(해역 이름 없이)는 그때 결정 전이라 실패로 고정했었다 → 사용자 결정 d3 「맞다 — 허용」(2026-11-23, §11.10.64)으로 통과
        assert.deepStrictEqual(sp('오늘 밤까지 바깥먼바다에 풍랑특보가 이어지고, 내일에는 남해동부바깥먼바다와 동해바깥먼바다에 강한 바람과 높은 물결이 예상됩니다.', [], ['남해동부바깥먼바다', '동해바깥먼바다']), [], '감포 「바깥먼바다」 — 결정 d3 뒤 통과');
        assert.deepStrictEqual(sp('남해서부쪽먼바다(212해구)는 유의파고 0.8m·풍속 7.9m/s로 잔잔한 바다일 것으로 예상됩니다.', [], ['남해서부서쪽먼바다', '남해서부동쪽먼바다']), ['place:남해서부쪽먼바다'], '추자 「남해서부쪽먼바다」 — AI 가 이름을 틀림');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.64] 누적 오류 E20261124-054857 — 세션 글 지명 오판 8건(「있었던 만큼 방파제」·「만큼 갯바위」·「높은 날 갯바위」·「물때에 따라 갯바위」·「트인 해변」·「물살이 빠른 해협」·「섬 둘레 갯바위」·「이 가운데 해수욕장」)·셈말 「있었으며 두 곳 모두」 통과 · 사용자 결정 d2 「남동쪽 연안바다」·d3 「바깥먼바다」 · 지어낸 이름·AI 가 어긴 꼴은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 운영 세션 글 그대로(11-23 07:30 판·17:30 판·22:20 시작 판) — 관할 입력은 export 에 남지 않아 글에 나온 관광지 이름을 허용 이름으로 준다
        assert.deepStrictEqual(pl("삼천포유람선·삼천포신항·삼천포 팔포항은 연안 위험지수 '높음'이 예상되어 주의 수준입니다. 이들 장소에는 주기가 긴 너울이 예상되어 잔잔해 보이는 때에도 갑자기 높은 물결이 밀려올 수 있습니다. 항 주변에서는 과거 익수와 고립 사고가 있었던 만큼 방파제와 선착장 가까이의 연안 활동에 유의해야 합니다. 따라서 삼천포유람선·삼천포신항·삼천포 팔포항 인근 연안에서는 주의가 요구됩니다.", ['삼천포유람선', '삼천포신항', '삼천포 팔포항']), [], '사천 「있었던만큼방파제」');
        assert.deepStrictEqual(pl('물결이 높은 날 사람이 늘어나는 만큼 갯바위와 백사장 연안 활동에 유의해야 합니다.'), [], '다대 「만큼갯바위」');
        assert.deepStrictEqual(pl('이곳은 과거 연안사고 4건이 모두 익수였던 곳으로, 물결이 높은 날 갯바위에서 물에 빠지는 사고에 유의해야 합니다.'), [], '감천 「날갯바위」');
        assert.deepStrictEqual(pl('다만, 물때에 따라 갯바위와 해변의 상황은 달라질 수 있어 연안 활동에 유의해야 합니다.'), [], '광암 「따라갯바위」');
        assert.deepStrictEqual(pl('특보는 없지만 동쪽으로 트인 해변이라 바람에 따라 물결이 달라질 수 있습니다.'), [], '장승포 「트인해변」');
        assert.deepStrictEqual(pl('다만, 물살이 빠른 해협 주변은 물때에 따라 상황이 달라질 수 있어 연안 활동에 유의해야 합니다.'), [], '하동 「물살이빠른해협」');
        assert.deepStrictEqual(pl('풍랑주의보와 강풍주의보 예비특보가 함께 있어 내일은 섬 둘레 갯바위에서의 연안 활동에 유의해야 합니다.'), [], '추자 「둘레갯바위」');
        assert.deepStrictEqual(pl('백령도 끝섬전망대는 방문객이 평소의 1.8배로, 사곶해변은 평소의 1.7배로 예상되고 풍랑주의보와 강풍주의보가 발효 중이어서 심청각과 함께 주의 수준입니다. 이 가운데 해수욕장 쪽은 해안 바람 11m/s가 예상되어 소형 보트·레저기구 표류에 유의해야 합니다.', ['백령도 끝섬전망대', '사곶해변', '심청각']), [], '백령 「가운데해수욕장」');
        // 막혀야 할 것은 그대로 — 붙여 쓴 낱말·이름다운 앞 낱말이 있는 꼴·붙여 쓴 이름
        for (const [t, want] of [['가짜만큼 방파제와 선착장 가까이의 연안 활동에 유의해야 합니다.', 'place:가짜만큼방파제'], ['가짜따라 갯바위와 해변의 상황은 달라질 수 있습니다.', 'place:가짜따라갯바위'],
            ['가짜트인 해변이라 물결이 달라질 수 있습니다.', 'place:가짜트인해변'], ['가짜빠른 해협 주변은 상황이 달라질 수 있습니다.', 'place:가짜빠른해협'],
            ['내일은 가짜 날 갯바위에서 유의해야 합니다.', 'place:가짜날갯바위'], ['내일은 가짜 둘레 갯바위에서 유의해야 합니다.', 'place:가짜둘레갯바위'], ['내일은 가짜 가운데 해수욕장 쪽은 유의해야 합니다.', 'place:가짜가운데해수욕장'],
            ['내일은 섬 둘레 가짜갯바위에서 유의해야 합니다.', 'place:둘레가짜갯바위'], ['물살이 빠른 가짜해협 주변은 유의해야 합니다.', 'place:물살이빠른가짜해협'], ['사고가 있었던 만큼 가짜방파제 주변은 유의해야 합니다.', 'place:있었던만큼가짜방파제'],
            ['내일은 가운데해수욕장 쪽은 유의해야 합니다.', 'place:가운데해수욕장'], ['내일은 둘레갯바위에서 유의해야 합니다.', 'place:둘레갯바위'], ['내일은 날갯바위에서 유의해야 합니다.', 'place:날갯바위']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // 독립 검토 반례 — 처음 판(만큼·따라·트인·빠른 앞 낱말을 안 봄)에서 새로 통과하던 꼴. 이름다운 앞 낱말이 있으면 검사한다
        for (const [t, want] of [['해운대 만큼 해변은 물결이 높습니다.', 'place:해운대만큼해변'], ['강릉 빠른 해협에 물결이 높습니다.', 'place:강릉빠른해협'], ['울돌목 빠른 해협 주변은 물살이 셉니다.', 'place:울돌목빠른해협'],
            ['홍길 따라 갯바위와 해변은 유의해야 합니다.', 'place:홍길따라갯바위'], ['가짜 트인 해변이라 물결이 달라질 수 있습니다.', 'place:가짜트인해변'], ['강동 만큼 방파제와 선착장은 유의해야 합니다.', 'place:강동만큼방파제']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // 셈말(G06 마검포 — 사용자 결정 §11.10.46 「문장·구절 첫머리 + 앞 이름 수」): 「…있었으며 두 곳 모두」 — 같은 문장 앞 대목 이름 2
        const lv = { land: { 마검포파출소: 1, 삼봉해수욕장: 1, 곰섬해수욕장: 1, 드르니항: 1 }, sea: {} };
        const hn = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ name: '마검포파출소', land: {}, levels: lv, count_keys: { sea: [], land: [] }, ...o }), /^number:hangul/);
        assert.deepStrictEqual(hn("삼봉해수욕장과 곰섬해수욕장은 연안 위험지수 '다소 높음'이 예상되고, 위험구역과 과거 연안사고가 각각 7건·4건 있었으며 두 곳 모두 고립 사고가 잦았습니다."), [], '마검포 「있었으며 두 곳 모두」');
        assert.deepStrictEqual(hn('삼봉해수욕장과 곰섬해수욕장과 드르니항은 과거 연안사고가 있었으며 두 곳 모두 고립 사고가 잦았습니다.'), ['number:hangul:두 곳'], '이름 수(3)와 다름');
        assert.deepStrictEqual(hn('삼봉해수욕장과 곰섬해수욕장은 과거 연안사고가 있었으며 위험구역 두 곳이 있습니다.'), ['number:hangul:두 곳'], '첫머리 아님 — 다른 것을 셈');
        assert.deepStrictEqual(hn('삼봉해수욕장과 곰섬해수욕장 주변으며 두 곳 모두 고립 사고가 잦았습니다.'), ['number:hangul:두 곳'], '용언 어미 「었·았·였·했·됐·있·없 + 으며」만');
        assert.equal(AI.anaphoraCountOk('두 곳', '삼봉해수욕장과 곰섬해수욕장은 사고가 있었으며 ', '', ['삼봉해수욕장', '곰섬해수욕장'], '마검포파출소'), true);
        assert.equal(AI.anaphoraCountOk('두 곳', '삼봉해수욕장과 곰섬해수욕장 창고으며 ', '', ['삼봉해수욕장', '곰섬해수욕장'], '마검포파출소'), false);
        // 사용자 결정 d2 「맞다 — 허용」(2026-11-23): 「남동쪽 연안바다」 — 같은 방위의 「…연안바다」 구역 이름이 이 관할에 있을 때만
        const d2 = '남동쪽 연안바다는 특보가 풀린 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대이며, 종달항 인근 해역은 주의 수준입니다.';
        assert.deepStrictEqual(sp(d2, ['종달항', '제주도동부앞바다중 남동연안바다'], ['제주도동부앞바다']), [], '성산 「남동쪽 연안바다」 — 구역 이름 있음');
        assert.deepStrictEqual(sp(d2, ['종달항'], ['제주도동부앞바다']), ['place:남동쪽연안바다'], '그 구역이 없는 관할은 그대로 막음');
        assert.deepStrictEqual(sp(d2, ['종달항', '제주도동부앞바다중 북동연안바다'], ['제주도동부앞바다']), ['place:남동쪽연안바다'], '방위가 다름');
        assert.deepStrictEqual(sp('동쪽 연안바다는 물결이 높습니다.', ['제주도동부앞바다중 남동연안바다']), ['place:동쪽연안바다'], '방위 낱자 경계 — 「동」이 「남동」 안에서 맞지 않음');
        assert.deepStrictEqual(sp('가짜 남동쪽 연안바다는 물결이 높습니다.', ['제주도동부앞바다중 남동연안바다']), ['place:가짜남동쪽연안바다'], '앞에 이름다운 낱말이 붙으면 검사');
        assert.deepStrictEqual(sp('남동쪽 앞바다는 물결이 높습니다.', ['제주도동부앞바다중 남동연안바다']), ['place:남동쪽앞바다'], '연안바다 구역으로 앞바다 줄임이 풀리지 않음');
        assert.deepStrictEqual(sp(d2, ['종달항', '남동연안바다']), ['place:남동쪽연안바다'], '구역 이름 꼴(…앞바다중 방위연안바다)이 아닌 허용 이름은 근거가 아님(독립 검토)');
        assert.deepStrictEqual(sp(d2, ['종달항', '가짜포구 (남동연안바다)']), ['place:남동쪽연안바다']);
        // 사용자 결정 d3 「맞다 — 허용」(2026-11-23): 해역 이름 없이 쓴 「바깥먼바다」·「안쪽먼바다」 — 앞에 이름다운 낱말이 없을 때만
        assert.deepStrictEqual(sp('오늘 밤까지 바깥먼바다에 풍랑특보가 이어지고, 내일에는 남해동부바깥먼바다와 동해바깥먼바다에 강한 바람과 높은 물결이 예상됩니다.', [], ['남해동부바깥먼바다', '동해바깥먼바다']), [], '감포 운영 글');
        assert.deepStrictEqual(sp('내일은 안쪽먼바다에도 바람이 강해집니다.'), [], '「안쪽먼바다」');
        assert.deepStrictEqual(sp('바깥 먼바다는 물결이 높고 안쪽 먼바다는 물결이 낮습니다.'), [], '띄어 쓴 꼴 — v27 때는 결정 글에 없어 막았고, §11.10.75 사용자 결정 d6 「맞다 — 허용」으로 통과');
        for (const [t, want] of [['가짜 바깥먼바다에 풍랑특보가 이어집니다.', 'place:가짜바깥먼바다'], ['가짜바깥먼바다에 풍랑특보가 이어집니다.', 'place:가짜바깥먼바다'], ['남해동부 바깥먼바다에 풍랑특보가 이어집니다.', 'place:남해동부바깥먼바다'],
['바깥쪽 먼바다는 물결이 높습니다.', 'place:바깥쪽먼바다'], ['바깥앞바다는 물결이 높습니다.', 'place:바깥앞바다'], ['안쪽 앞바다는 물결이 높습니다.', 'place:안쪽앞바다']]) assert.ok(sp(t).includes(want), t + ' → ' + JSON.stringify(sp(t)));
        assert.deepStrictEqual(sp('남해동부 바깥먼바다에 풍랑특보가 이어집니다.', [], ['남해동부바깥먼바다']), [], '이 관할 기상청 해역이면 종전대로 통과');
        // 같은 내보내기의 AI 어김·결정 전 꼴은 그대로 실패
        assert.deepStrictEqual(sp('남해서부쪽먼바다(223해구)는 12시부터 물결이 높고 바람이 매우 강할 것으로 예상됩니다.', [], ['남해서부서쪽먼바다', '남해서부동쪽먼바다']), ['place:남해서부쪽먼바다'], '추자 — AI 가 이름을 틀림');
        // 「충남남부앞바다」(「…중 평수구역」의 윗구역 이름)는 그때 결정 전이라 실패로 고정했었다 → 사용자 결정 d4 「맞다 — 허용」(2026-11-24, §11.10.65)으로 통과
        assert.deepStrictEqual(sp('오늘 9시부터 충남남부앞바다에 풍랑주의보가 발효될 전망입니다.', ['전북북부앞바다중 평수구역', '충남남부앞바다중 평수구역', '해망파출소']), [], '해망 「충남남부앞바다」');
        assert.deepStrictEqual(errs49({ land: null, sea: "진산항과 추자도 주변 해역에는 03~24시 해양사고 위험예보 '주의'가 있습니다." }, si49({ allowed_labels: ["'경계'"] }), /^label:/), ["label:'주의'"], '노화 — 자료에 없는 따옴표 단계');
        assert.deepStrictEqual(errs49({ land: null, sea: '진두항 동북동방 2.1해리 해역은 과거 좌초·충돌·표류 사고 7건 이력이 있습니다.' }, si49({ allowed_number_keys: ['2.1|해리', '3|건', '4|건'] }), /^number:/), ['number:7건'], '안산 — 종류별 건수를 더한 수');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.65] 누적 오류 E20261125-054926 — 지명 오판 「풍랑주의보 발효만으로 연안」 통과 · 사용자 결정 d4 윗구역 이름 「충남남부앞바다」(「…앞바다중 평수구역」이 이 관할에 있을 때만) · 지어낸 이름·AI 가 어긴 꼴은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 운영 글 그대로(성산 11-24 06:50 판 업스테이지 4번째 시도 — 연안 문단) — 관할 입력은 export 에 남지 않아 글에 나온 이름을 허용 이름으로 준다
        assert.deepStrictEqual(pl('풍랑주의보가 발효되어 오늘 성산파출소 관할 연안에서 파도와 바람이 높게 일 것으로 보입니다. 광치기해변은 방문객이 평소의 1.4배로 예상되고 해안 바람이 11m/s로 예상돼 소형 보트·레저기구 표류에 유의해야 합니다. 성산포성당과 천진항은 풍랑주의보 발효만으로 연안 위험 요소가 높아졌고, 천진항에는 과거 연안사고 1건(익수 1)이 있습니다. 따라서 광치기해변·성산포성당·천진항 인근 연안에서는 주의가 요구됩니다.', ['성산파출소', '광치기해변', '성산포성당', '천진항']), [], '성산 「풍랑주의보발효만」');
        assert.deepStrictEqual(pl('특보 발효만으로는 연안 상황을 단정할 수 없습니다.'), [], '「발효만으로는」');
        // 막혀야 할 것은 그대로 — 붙여 쓴 낱말·「만으로」가 아닌 꼴·다른 낱말·실제 만 이름 꼴
        for (const [t, want] of [['가짜발효만으로 연안 위험 요소가 높아졌습니다.', 'place:가짜발효만'], ['풍랑주의보 발효만 앞 해역은 물결이 높습니다.', 'place:풍랑주의보발효만'], ['풍랑주의보 발효만에서 연안 위험 요소가 높아졌습니다.', 'place:풍랑주의보발효만'],
            ['가짜만으로 연안 위험 요소가 높아졌습니다.', 'place:가짜만'], ['선박이 영일만으로 연안 가까이 들어옵니다.', 'place:선박이영일만'], ['풍랑주의보 해제만으로 연안 위험 요소가 낮아졌습니다.', 'place:풍랑주의보해제만']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        assert.deepStrictEqual(pl('선박이 영일만으로 연안 가까이 들어옵니다.', ['영일만']), [], '허용 이름인 만은 종전대로 통과');
        // 독립 검토 반례 — 처음 판(앞 낱말을 안 봄)에서 새로 통과하던 꼴. 앞 낱말이 특보 말이 아닌 이름다운 낱말이면 검사한다
        for (const [t, want] of [['가짜 발효만으로 연안 위험이 높아졌습니다.', 'place:가짜발효만'], ['영일 발효만으로 연안 위험이 높아졌습니다.', 'place:영일발효만'], ['제주도 발효만으로는 연안 위험이 높아졌습니다.', 'place:제주도발효만']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        assert.deepStrictEqual(pl('강풍경보 발효만으로 해안 위험 요소가 높아졌습니다.'), [], '앞 낱말이 특보 말');
        // 사용자 결정 d4 「맞다 — 허용」(2026-11-24): 이 관할 구역 이름이 「○○앞바다중 △△」 꼴일 때 앞부분 「○○앞바다」만 쓴 글 — 해망 11-23 운영 문장
        const d4 = "해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있지만, 오늘 9시부터 충남남부앞바다에 풍랑주의보가 발효될 전망입니다.";
        const hm = ['전북북부앞바다중 평수구역', '충남남부앞바다중 평수구역', '해망파출소'];
        assert.deepStrictEqual(sp(d4, hm), [], '해망 「충남남부앞바다」 — 「충남남부앞바다중 평수구역」이 이 관할에 있음');
        assert.deepStrictEqual(sp('전북북부앞바다와 충남남부앞바다는 물결이 높을 것으로 예상됩니다.', hm), [], '두 윗구역 모두');
        assert.deepStrictEqual(sp('제주도동부앞바다에 풍랑주의보가 발효 중입니다.', ['제주도동부앞바다중 남동연안바다']), [], '「…앞바다중 남동연안바다」의 윗구역');
        assert.deepStrictEqual(sp(d4, ['전북북부앞바다중 평수구역', '해망파출소']), ['place:충남남부앞바다'], '그 구역이 없는 관할은 그대로 막음');
        assert.deepStrictEqual(sp('오늘 9시부터 충남북부앞바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:충남북부앞바다'], '다른 구역 이름');
        assert.deepStrictEqual(sp('오늘 9시부터 충남앞바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:충남앞바다'], '더 줄인 이름은 결정 글에 없는 꼴');
        assert.deepStrictEqual(sp('가짜 충남남부앞바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:가짜충남남부앞바다'], '앞에 이름다운 낱말이 붙으면 검사');
        assert.deepStrictEqual(sp('가짜충남남부앞바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:가짜충남남부앞바다'], '붙여 쓴 지어낸 이름');
        assert.deepStrictEqual(sp('충남남부먼바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:충남남부먼바다'], '앞바다 구역으로 먼바다가 풀리지 않음');
        assert.deepStrictEqual(sp('가짜앞바다에 풍랑주의보가 발효될 전망입니다.', ['가짜앞바다중 평수구역']), ['place:가짜앞바다'], '앞부분이 기상청 해역 이름이 아니면 근거가 아님');
        assert.deepStrictEqual(sp('가짜앞바다에 풍랑주의보가 발효될 전망입니다.', ['가짜앞바다중학교']), ['place:가짜앞바다']);
        // 독립 검토 반례 — 처음 판은 허용 이름 조각에서도 윗구역을 만들어 「인천」을 뗀 「경기북부앞바다」가 새로 통과했다. 허용 이름 전체로만 본다
        assert.deepStrictEqual(sp('경기북부앞바다에 풍랑주의보가 발효될 전망입니다.', ['인천·경기북부앞바다중 평수구역']), ['place:경기북부앞바다'], '가운뎃점 조각은 근거가 아님');
        assert.deepStrictEqual(sp('서해 충남남부앞바다에 풍랑주의보가 발효될 전망입니다.', hm), ['place:서해충남남부앞바다']);
        assert.deepStrictEqual(sp('전북북부앞바다와 충남남부앞바다, 충남남부앞바다중 평수구역에 풍랑주의보가 발효될 전망입니다.', hm), [], '조사·쉼표로 이어진 꼴');
        // 같은 내보내기의 AI 어김은 그대로 실패
        assert.deepStrictEqual(sp('강원북부앞바다중 연안바다·강원중부앞바다중 연안바다에는 풍랑주의보 예비특보가 있고, 강릉중부앞바다의 바람과 물결 변화도 살펴야 합니다.', ['강원북부앞바다중 연안바다', '강원중부앞바다중 연안바다'], ['강원북부앞바다', '강원중부앞바다']), ['place:강릉중부앞바다'], '주문진 — AI 가 이름을 틀림(강원중부앞바다)');
        assert.deepStrictEqual(sp('오늘 21~24시 풍랑주의보 해제 예고와 서해남부남쪽안쪽먼바다 풍랑주의보 발효가 있어 상황 변화에 유의해야 합니다.', ['전남남부서해앞바다중 평수구역'], ['전남남부서해앞바다']).filter((e) => /먼바다/.test(e)), ['place:서해남부남쪽안쪽먼바다'], '땅끝 — 이 관할 자료에 없는 해역 이름');
        assert.deepStrictEqual(pl('날씨가 바뀔 수 있어 몽돌해변과 선착장 주변 연안 상황의 변화는 살펴야 합니다.'), ['place:몽돌해변'], '거제남부 — 붙여 쓴 「몽돌해변」(사용자 결정 d1 「아니다 — 막기」)');
        assert.deepStrictEqual(errs49({ land: "노봉해변은 방문객이 평소의 1.2배 이상으로 예상됩니다.", sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: ['노봉해변'] }), /^multiplier:/), ['multiplier:1.2배'], '묵호 — 연안 허용 배수에 없는 배수');
        const lv = { land: { 홍성파출소: 2, '수룡항 포구': 2, 남당항: 2, '보령 천북굴단지': 2 }, sea: {} };
        assert.deepStrictEqual(errs49({ land: '수룡항 포구와 남당항은 주의 수준이며, 위험구역과 과거 연안사고 이력이 있고 풍랑주의보 해제가 예고되어 있습니다. 보령 천북굴단지는 주의 수준으로, 과거 연안사고 이력과 풍랑주의보·강풍주의보 해제 예고가 있습니다. 두 곳은 오늘 밤 해제가 예고된 특보가 풀린 직후 출항이 몰려 사고가 늘어날 수 있는 시간대와 겹칠 수 있습니다.', sea: '해상은 평소 수준입니다.' }, si49({ name: '홍성파출소', land: {}, levels: lv, count_keys: { sea: [], land: [] } }), /^number:hangul/), ['number:hangul:두 곳'], '홍성 — 바로 앞 문장 이름 1·앞 문장 전부 3, 「두 곳」과 안 맞음');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.66] 누적 오류 E20261130-054852 — 단계 말 대목: 대상 이름 속 쉼표에서 끊지 않음(울릉) · 지명 오판: 괄호가 든 허용 이름 + 조사(방어진 「과개안(너븐개) 해안도」)·「잦았던 항포구」·「밀집한 부두」·「되풀이된 해변」·「기록된 해수욕장」·「보여도 갯바위」·「해구 예보」 통과 · 지어낸 이름·AI 가 어긴 꼴은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // ① 울릉 11-25 11:34 판 ChatGPT 1번째 시도 연안 문단 그대로 — 단계 이름은 export 에 남지 않아 글에 적힌 단계대로 꾸몄다(두 곳 주의·한 곳 관심)
        const GB = '거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원)';
        const ul = (t, lv) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ name: '울릉파출소', land: {}, levels: { sea: {}, land: lv || { 울릉파출소: 2, '울릉 대아리조트': 2, [GB]: 2, 내수전일출전망대: 1, '행남 해안산책로': 1 } } }), /^level(?:-para)?:/);
        const ulLand = "울릉 대아리조트와 거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원)는 연안 위험지수 '높음'으로 주의 수준이고, 방문객이 평소의 3.3배와 2.7배로 각각 예상됩니다. 두 장소는 위험구역이며, 거북바위 일대는 과거 익수 사고 2건이 있어 연안 활동에 유의해야 합니다. 내수전일출전망대는 연안 위험지수 '다소 높음'으로 관심 수준이고 방문객이 평소의 1.6배로 예상되며, 풍랑주의보 해제 직후로 연안 상황 변화에 유의해야 합니다. 따라서 울릉 대아리조트와 거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원) 인근 연안에서는 주의가, 내수전일출전망대 인근 연안에서는 관심이 요구됩니다.";
        assert.deepStrictEqual(ul(ulLand), [], '울릉 「…(울릉도, 독도 국가지질공원) 인근 연안에서는 주의가, 내수전일출전망대 …관심이」');
        assert.deepStrictEqual(ul('따라서 거북바위 및 향나무 자생지 (울릉도,독도 국가지질공원) 인근 연안에서는 주의가, 내수전일출전망대 인근 연안에서는 관심이 요구됩니다.'), [], '띄어쓰기만 다른 이름');
        assert.deepStrictEqual(ul('거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원)는 주의 수준이며, 내수전일출전망대는 관심 수준입니다. 따라서 거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원) 인근 연안에서는 주의가 요구됩니다.'), [], '이름 뒤 단계 말');
        // 막혀야 할 것은 그대로 — 이름 밖 쉼표는 종전처럼 대목 경계 · 관심 장소에 주의 · 이름을 다 쓰지 않은 꼴 · 쉼표가 든 이름이 관심 단계
        assert.deepStrictEqual(ul('따라서 내수전일출전망대 인근 연안에서는 주의가, 울릉 대아리조트 인근 연안에서는 관심이 요구됩니다.'), ['level:주의>1'], '관심 장소에 주의');
        assert.deepStrictEqual(ul('따라서 울릉 대아리조트와 거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원), 행남 해안산책로 인근 연안에서는 주의가 요구됩니다.'), ['level:주의>1'], '울릉 11-26 Gemini — 이름 뒤 쉼표는 대목 경계(관심 장소만 남은 대목에 주의)');
        assert.deepStrictEqual(ul('따라서 독도 국가지질공원) 인근 연안에서는 주의가, 내수전일출전망대 인근 연안에서는 관심이 요구됩니다.'), ['level:주의>1'], '이름 전체가 아니면 종전 그대로');
        assert.deepStrictEqual(ul('따라서 거북바위 및 향나무 자생지 (울릉도, 독도 국가지질공원) 인근 연안에서는 주의가, 울릉 대아리조트 인근 연안에서는 주의가 요구됩니다.', { 울릉파출소: 2, '울릉 대아리조트': 2, [GB]: 1 }), ['level:주의>1'], '쉼표가 든 이름이 관심 단계면 주의는 실패');
        assert.deepStrictEqual(ul('따라서 가짜바위 (울릉도, 독도 국가지질공원) 인근 연안에서는 경계가, 내수전일출전망대 인근 연안에서는 관심이 요구됩니다.'), ['level:경계>1'], '단계 이름이 아닌 괄호 속 쉼표는 종전 그대로');
        // 독립 검토 반례 — 괄호 속 쉼표를 모두 가리는 변이를 가르는 글 · 쉼표 이름이 서로 앞부분을 품은 꼴(열쇠 순서와 상관없이)
        assert.deepStrictEqual(ul('따라서 울릉 대아리조트 옆 가짜바위 (울릉도, 독도 국가지질공원) 인근 연안에서는 주의가, 내수전일출전망대 인근 연안에서는 관심이 요구됩니다.'), ['level:주의>1'], '단계 이름이 아닌 괄호 속 쉼표는 대목 경계 그대로');
        for (const lv2 of [{ 울릉파출소: 2, '가, 나': 1, '가, 나, 다 해변': 2 }, { 울릉파출소: 2, '가, 나, 다 해변': 2, '가, 나': 1 }]) assert.deepStrictEqual(ul('따라서 가, 나, 다 해변 인근 연안에서는 주의가, 가, 나 인근 연안에서는 관심이 요구됩니다.', lv2), [], '긴 이름부터 가림');
        // ② 방어진 11-25 세션 글·11-25 22:20 ChatGPT 글 그대로 — 허용 이름 「과개안(너븐개) 해안」 + 조사 「도」
        const bp = ['화암추 등대', '과개안(너븐개) 해안', '방어진파출소'];
        assert.deepStrictEqual(pl('화암추 등대는 연안 위험지수가 다소 높음으로 예상되는 관심 수준이며, 과거 연안사고 6건 중 4건이 익수 사고였던 곳입니다. 과개안(너븐개) 해안도 연안 위험지수가 다소 높음으로 예상되는 관심 수준이고, 고립·익수 이력이 있습니다. 이들 장소는 연안사고 다발구역을 끼고 있어 연안 활동에 유의해야 합니다. 따라서 화암추 등대와 과개안(너븐개) 해안 인근 연안에서는 관심이 요구됩니다.', bp), [], '방어진 세션 글');
        assert.deepStrictEqual(pl("과개안(너븐개) 해안도 연안 위험지수가 '다소 높음'으로 예상돼 관심 수준이고, 위험구역과 연안사고 2건(고립 1건·익수 1건)이 있었습니다.", bp), [], '방어진 ChatGPT 글');
        assert.deepStrictEqual(pl('과개안(너븐개)해안도 연안 위험지수가 다소 높습니다.', bp), [], '붙여 쓴 꼴');
        for (const [t, places, want] of [['과개안(너븐개) 해안도 연안 위험지수가 다소 높습니다.', ['화암추 등대'], 'place:해안도'], ['너븐개 해안도 연안 위험지수가 다소 높습니다.', bp, 'place:너븐개해안도'], ['가짜 해안도 연안 위험지수가 다소 높습니다.', bp, 'place:가짜해안도'],
            ['과개안(가짜) 해안도 연안 위험지수가 다소 높습니다.', bp, 'place:해안도'], ['과개안(너븐개) 가짜 해안도 연안 위험지수가 다소 높습니다.', bp, 'place:가짜해안도'], ['과개안(너븐개) 해안섬도 연안 위험지수가 다소 높습니다.', bp, 'place:해안섬'],
            ['화암추 가짜도 연안 위험지수가 다소 높습니다.', bp, 'place:화암추가짜도']]) assert.ok(pl(t, places).includes(want), t + ' → ' + JSON.stringify(pl(t, places)));
        // ③ 접미사만 있는 낱말 앞의 일반 말 — 세션 정시 판 11-24·25 글·남해 ChatGPT 글의 그 문장 그대로
        for (const t of ['익수 사고가 잦았던 항포구에 사람이 늘어나는 날이고, 밤부터는 곳에 따라 바람이 강해질 수 있다는 기상 전망이 있어 연안 활동에 유의해야 합니다.', '익수가 잦았던 항포구와 방파제 주변에서는 발을 헛디디기 쉬운 곳의 연안 활동에 유의해야 합니다.',
            '익수와 추락이 많았던 항포구에 사람이 늘어나는 날이어서 방파제와 선착장 주변 연안 활동에 유의해야 합니다.', '바람이나 너울에서 달라진 흐름은 보이지 않지만, 위험구역이 밀집한 부두와 해안 주변에 사람이 늘어나는 만큼 연안 상황 변화에 유의해야 합니다.',
            '이들 장소에는 주기가 긴 너울이 밀려올 것으로 예상되어, 바다가 잔잔해 보여도 갯바위와 선착장에서의 연안 활동에 유의해야 합니다.', '표류가 되풀이된 해변에 바람이 부는 날이어서 소형 보트·레저기구 표류에 유의해야 합니다.',
            '과거 익수 사고 1건이 기록된 해수욕장으로, 내일 방문객이 늘어나는 만큼 연안 활동에 유의해야 합니다.', '항포구 주변에서는 연안 활동에 유의해야 합니다.']) assert.deepStrictEqual(pl(t), [], t);
        assert.deepStrictEqual(pl('마도 항포구에 사람이 늘어납니다.', ['마도 항포구 (물양장)']), [], '허용 이름 「마도 항포구」는 종전대로 통과');
        for (const [t, want] of [['가짜 항포구에 사람이 늘어납니다.', 'place:가짜항포구'], ['궁리항포구에 사람이 늘어납니다.', 'place:궁리항포구'], ['영도 밀집한 부두와 해안 주변에 사람이 늘어납니다.', 'place:영도밀집한부두'],
            ['가짜밀집한 부두와 해안 주변에 사람이 늘어납니다.', 'place:가짜밀집한부두'], ['가짜기록된 해수욕장으로 방문객이 늘어납니다.', 'place:가짜기록된해수욕장'], ['가짜되풀이된 해변에 바람이 붑니다.', 'place:가짜되풀이된해변'], ['가짜보여도 갯바위와 선착장은 살펴야 합니다.', 'place:가짜보여도갯바위'],
            ['영일 항포구에 사람이 늘어납니다.', 'place:영일항포구']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // ④ 「해구 예보」(예보 이름) — 백령·대청 11-26 ChatGPT 글의 그 문장 그대로
        assert.deepStrictEqual(sp("용기포항 서남서방 5.0해리 해역은 같은 시간 해양사고 위험예보 '주의'이며, 용기포항 남서방 3.4해리 해역도 해구 예보에 따라 유의파고가 높아질 것으로 예상됩니다.", ['용기포항']), [], '백령 「해역도 해구 예보에 따라」');
        assert.deepStrictEqual(sp('대청도 남서방 5.9해리 해역도 같은 시간대 해구 예보에 따라 유의파고가 높아질 것으로 예상됩니다.', ['대청도']), [], '대청 「같은 시간대 해구 예보에 따라」');
        assert.deepStrictEqual(sp('해구 예보에 따라 유의파고가 높아질 것으로 예상됩니다.'), [], '앞 낱말 없는 「해구 예보」');
        for (const [t, want] of [['먼평수구역 해구는 유의파고 0.9m·풍속 10.7m/s로 바람이 다소 강할 것으로 예상됩니다.', 'place:먼평수구역해구'],
            ['가짜 해구에 예보가 있습니다.', 'place:가짜해구'], ['가짜 해구 예보에 따라 물결이 높아집니다.', 'place:가짜해구'], ['먼평수구역 해구 예보에 따라 물결이 높아집니다.', 'place:먼평수구역해구'], ['울릉도 해구 예보에 따라 물결이 높아집니다.', 'place:울릉도해구'], ['가짜 해구 예보구역에 물결이 높아집니다.', 'place:가짜해구'], ['가짜해구 예보에 따라 물결이 높아집니다.', 'place:가짜해구'], ['가짜 해구의 예보에 따라 물결이 높아집니다.', 'place:가짜해구']]) assert.ok(sp(t).includes(want), t + ' → ' + JSON.stringify(sp(t)));
        assert.deepStrictEqual(sp('서쪽 해구는 물결이 다소 이는 흐름이어서 작은 배는 해상 상황 변화를 살펴야 합니다. 서쪽 해구 예보에 따라 물결이 높아집니다.'), [], '한림 「서쪽 해구는」 — 이때는 막았고, §11.10.81 결정 d11 「맞다 — 허용」으로 통과(「지난 「서쪽 해구」 판정도 바뀝니다」)');
        // ⑤ 같은 내보내기의 AI 어김·결정 전 꼴은 그대로 실패
        assert.deepStrictEqual(sp('다만, 바깥 먼바다에는 바람이 강한 날이어서 먼 쪽으로 나갈수록 해상 상황 변화를 살펴야 합니다.'), [], '띄어 쓴 「바깥 먼바다」 — 이때는 막았고(결정 d3 은 붙여 쓴 꼴만), §11.10.75 결정 d6 「맞다 — 허용」으로 통과');
        assert.deepStrictEqual(sp('오늘 오후부터 바람이 강해지고 물결이 높아질 수 있으며, 내일 동해중·남부앞바다에 풍랑특보가 발표될 가능성이 있습니다.', [], ['동해중부앞바다']), ['place:남부앞바다'], '거진·속초·낙산 「동해중·남부앞바다」');
        assert.deepStrictEqual(sp('따라서 오늘 오전 어청도항 서방 1.7해리 해역 운항에 주의가, 오후에는 군산파출소 관할 해상의 바람과 물결 변화에 주의가 요구됩니다.', ['어청도항', '비응파출소']), ['place:군산파출소'], '비응 — 다른 관할 이름');
        assert.deepStrictEqual(pl('따라서 장항도시탐험역·장항항·진포해양테마공원 인근 연안에서는 관심이 요구됩니다.', ['대천항']), ['place:장항항'], '대천 — 이 관할 자료에 없는 항 이름');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.67] 누적 오류 E20261201-054913 — 지명 오판 「다발구역이 가까운 해변도」(변산 세션 글) 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·AI 가 이름을 틀린 「남해서부쪽먼바다」는 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 변산 11-30 22:20 시작 판 세션 글 연안 문단 그대로(허용 이름은 글에 나온 세 해수욕장으로 꾸몄다 — 운영 관할 입력은 export 에 없다)
        const by = ['격포해수욕장', '상록해수욕장', '모항해수욕장', '변산파출소'];
        assert.deepStrictEqual(pl('격포해수욕장은 연안 위험지수가 다소 높을 것으로 예상되어 관심 수준이고, 상록해수욕장과 모항해수욕장은 해안 바람 때문에 관심 수준입니다. 이들 장소에는 해안 바람이 8m/s로 예상되어 소형 보트·레저기구 표류에 유의해야 하며, 연안사고 다발구역이 가까운 해변도 있습니다. 따라서 격포해수욕장·상록해수욕장·모항해수욕장 인근 연안에서는 관심이 요구됩니다.', by), [], '변산 세션 글');
        for (const t of ['가까운 해변에서는 연안 활동에 유의해야 합니다.', '위험구역이 가까운 방파제와 갯바위에서는 연안 활동에 유의해야 합니다.', '사고가 있었던 가까운 해변에서는 연안 활동에 유의해야 합니다.']) assert.deepStrictEqual(pl(t), [], t);
        // 막혀야 할 것은 그대로 — 이름다운 앞 낱말 · 붙여 쓴 꼴 · 접미사만 있는 낱말이 아닌 이름
        for (const [t, want] of [['가짜 가까운 해변에서는 유의해야 합니다.', 'place:가짜가까운해변'], ['영도 가까운 해변에서는 유의해야 합니다.', 'place:영도가까운해변'], ['가짜가까운 해변에서는 유의해야 합니다.', 'place:가짜가까운해변'],
            ['다발구역이 가까운 가짜해변도 있습니다.', 'place:다발구역이가까운가짜해변'], ['다발구역이 가까운 가짜 해변도 있습니다.', 'place:가까운가짜해변'], ['가짜도가 가까운 해변도 있습니다.', 'place:가짜도'], ['다발구역이 먼 해변도 있습니다.', 'place:다발구역이먼해변']]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // 같은 내보내기의 AI 어김 — 추자 11-30 ChatGPT 「남해서부쪽먼바다」(기상청 이름은 남해서부서쪽·동쪽먼바다)
        assert.ok(!AI.KMA_ZONE_NAMES.includes('남해서부쪽먼바다') && AI.KMA_ZONE_NAMES.includes('남해서부서쪽먼바다'));
        assert.deepStrictEqual(sp('남해서부쪽먼바다(212해구)는 유의파고 1.3m·풍속 7.8m/s로 물결이 다소 높을 것으로 예상됩니다.', [], ['남해서부서쪽먼바다', '제주도북부앞바다']), ['place:남해서부쪽먼바다'], '추자 — 이름을 틀림');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.68] 누적 오류 E20261202-054849 — 지명 오판 8건(세션 글 「이어졌던·표류였던 해수욕장」·「강해 방파제」·「보여 해변」·「맞아 포구」·「너울이 해변」·「안쪽 포구·부두」) 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·「안쪽 먼바다」·다른 관할 이름 「신항」은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const sp = (t, places, kz) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [], kma_zones: kz || [] }), /^place:/);
        // 12-01 07:30 판·22:20 시작 판 세션 글 연안 문단 그대로(허용 이름은 글에 나온 이름으로 꾸몄다 — 운영 관할 입력은 export 에 없다)
        for (const [who, t, places] of [
            ['하늘바다', '을왕리해수욕장·왕산해수욕장·선녀바위해수욕장은 연안 위험지수가 다소 높음으로 예상되고 해안 바람 9m/s도 예상되어 관심 수준입니다. 이들 장소는 과거 고립과 익수 사고가 이어졌던 해수욕장으로, 그중 고립 사고가 20건으로 가장 많았던 곳도 있어 바람 속 소형 보트·레저기구 표류와 함께 유의해야 합니다. 따라서 을왕리해수욕장·왕산해수욕장 등 인근 연안에서는 관심이 요구됩니다.', ['을왕리해수욕장', '왕산해수욕장', '선녀바위해수욕장']],
            ['홍성(아침)', '수룡항 포구·남당항·보령 천북굴단지 등 관할 관광지는 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 다만, 만 안쪽 포구 연안은 물때에 따라 갯벌이 드러나고 잠기므로 연안 활동 중 변화를 살펴야 합니다. 따라서 홍성파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['수룡항 포구', '남당항', '보령 천북굴단지', '홍성파출소']],
            ['거진', '가진항·거진11리해변·거진1리해변은 강풍경보가 발효 중이어서 경계 수준입니다. 이들 장소는 과거 익수와 표류 사고가 있었던 곳으로, 가진항에서는 연안사고 3건이 있었습니다. 강풍경보는 오전 중 해제 예고가 있지만 풀리기 전까지는 바람이 매우 강해 방파제와 해변의 연안 활동에 유의해야 합니다. 따라서 가진항·거진11리해변 등 인근 연안에서는 경계가 요구됩니다.', ['가진항', '거진11리해변', '거진1리해변']],
            ['주문진', '북분리해수욕장·애견전용해수욕장 멍비치·휴휴암(강원)은 강풍경보가 발효 중이어서 경계 수준입니다. 이들 장소에는 연안사고 위험구역이 있고, 그중에는 과거 연안사고 2건이 모두 표류였던 해수욕장도 있어 매우 강한 바람 속 연안 활동에 유의해야 합니다. 강풍경보는 오전 중 해제 예고가 있어 낮부터는 바람이 차츰 약해질 것으로 보입니다. 따라서 북분리해수욕장·애견전용해수욕장 멍비치 등 인근 연안에서는 경계가 요구됩니다.', ['북분리해수욕장', '애견전용해수욕장 멍비치', '휴휴암(강원)']],
            ['모항', '모항파출소 관할 연안은 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 모항항·만리포전망타워·만리포해수욕장은 늘 사고 우려가 있는 장소로 꼽히는 곳입니다. 내일은 구름이 많은 가운데 오후에 바람이 남서쪽으로 바뀔 것으로 보여 해변에서는 바람 변화를 살펴야 합니다. 따라서 모항파출소 관할 연안사고에 평소처럼 관심이 요구됩니다.', ['모항항', '만리포전망타워', '만리포해수욕장', '모항파출소']],
            ['신진', '신진파출소 관할 연안은 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 신진항·국립태안해양유물전시관·안흥항은 늘 사고 우려가 있는 장소이고, 항 안쪽 부두와 방파제에서의 연안 활동에 유의해야 합니다. 따라서 신진파출소 관할 연안사고에 평소처럼 관심이 요구됩니다.', ['신진항', '국립태안해양유물전시관', '안흥항', '신진파출소']],
            ['홍성(밤)', '홍성파출소 관할 연안은 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 수룡항 포구·남당항·보령 천북굴단지는 늘 사고 우려가 있는 장소이고, 굴 철을 맞아 포구를 찾는 사람이 있는 만큼 부두 가장자리의 연안 활동에 유의해야 합니다. 따라서 홍성파출소 관할 연안사고에 평소처럼 관심이 요구됩니다.', ['수룡항 포구', '남당항', '보령 천북굴단지', '홍성파출소']],
            ['성산', '오조포구·표선 해비치 해변·성산일출봉 [유네스코 세계자연유산]은 연안 위험지수가 다소 높음 등급으로 예상되고 너울(파주기 12초)이 예상되어 관심 수준입니다. 이들 장소는 과거 익수와 표류·추락 사고가 있었던 곳으로, 주기가 긴 너울이 해변과 갯바위로 갑자기 밀려올 수 있습니다. 내일 오전은 맑지만 낮부터 곳에 따라 비가 예보되어 연안 활동에 유의해야 합니다. 따라서 오조포구·표선 해비치 해변 등 인근 연안에서는 관심이 요구됩니다.', ['오조포구', '표선 해비치 해변', '성산일출봉 [유네스코 세계자연유산]']],
        ]) assert.deepStrictEqual(pl(t, places), [], who + ' 세션 글');
        // 막혀야 할 것은 그대로 — 이름다운 앞 낱말 · 붙여 쓴 꼴 · 접미사만 있는 낱말이 아닌 이름 · 다른 접미사
        for (const [t, want] of [
            ['가짜 안쪽 포구 연안은 유의해야 합니다.', 'place:가짜안쪽포구'], ['영도 안쪽 부두와 방파제는 유의해야 합니다.', 'place:영도안쪽부두'], ['가짜안쪽 포구 연안은 유의해야 합니다.', 'place:가짜안쪽포구'],
            ['안쪽 가짜포구 연안은 유의해야 합니다.', 'place:안쪽가짜포구'], ['안쪽 해변에서는 유의해야 합니다.', 'place:안쪽해변'], ['바깥쪽 포구 연안은 유의해야 합니다.', 'place:바깥쪽포구'],
            ['정강해 방파제와 해변에서는 유의해야 합니다.', 'place:정강해방파제'], ['가짜보여 해변에서는 유의해야 합니다.', 'place:가짜보여해변'], ['가짜맞아 포구를 찾는 사람이 있습니다.', 'place:가짜맞아포구'],
            ['가짜표류였던 해수욕장도 있습니다.', 'place:가짜표류였던해수욕장'], ['매우 강해 가짜방파제와 해변은 유의해야 합니다.', 'place:매우강해가짜방파제'], ['보여 가짜 해변에서는 유의해야 합니다.', 'place:보여가짜해변'],
            ['긴 가짜너울이 해변과 갯바위로 밀려옵니다.', 'place:긴가짜너울이해변'], ['긴 너울이 가짜해변과 갯바위로 밀려옵니다.', 'place:긴너울이가짜해변'], ['긴 물살이 해변과 갯바위로 밀려옵니다.', 'place:긴물살이해변'],
        ]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // ↑ 「긴 물살이 해변과」는 자연스러운 일반 글이지만 운영 사례가 없어 그대로 둔 것이다(「너울이」만 낱말째로 푼 경계를 고정 — 독립 검토). 나중에 「물살이」를 풀면 이 줄을 고친다.
        // 「안쪽 먼바다」·「안쪽 앞바다」는 그대로 막는다(띄어 쓴 「안쪽 먼바다」는 결정 d6 답 대기 — 이번 고침이 넘지 않는다)
        assert.deepStrictEqual(sp('안쪽 먼바다에는 풍랑특보가 이어집니다.'), [], '§11.10.75 결정 d6 「맞다 — 허용」으로 통과(이때는 막았다)');
        assert.deepStrictEqual(sp('안쪽 앞바다에는 풍랑특보가 이어집니다.'), ['place:안쪽앞바다']);
        // 같은 내보내기의 그대로 막는 것 — 명지 12-01 세션 글 「신항을 드나드는」(입력에 없는 이름 — 장소 자료에는 다른 관할 「신항파출소」가 있다)
        assert.deepStrictEqual(sp('오전에는 달라진 요소가 확인되지 않지만 낮 12시 이후로는 신항을 드나드는 선박의 움직임을 살펴야 합니다.', ['대항항', '명지파출소'], ['부산앞바다']), ['place:신항'], '명지 — 입력에 없는 이름');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.69] 누적 오류 E20261203-054911 — 지명 오판 1건(세션 글 「높은 물결이 갯바위와 방파제를」) 통과 · 붙여 쓴 꼴·지어낸 이름·다른 주어 말은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        // 12-02 22:20 시작 판 세션 글(축산) 연안 문단 그대로(허용 이름은 글에 나온 이름으로 꾸몄다 — 운영 관할 입력은 export 에 없다)
        assert.deepStrictEqual(pl('죽도산전망대와 경정리 백악기 퇴적암 (경북 동해안 국가지질공원), 축산항은 연안 위험지수가 다소 높음으로 예상되고 풍랑주의보 예비특보도 있어 관심 수준입니다. 이들 장소 주변에는 사망사고 발생구역과 연안사고 다발구역이 겹쳐 있어 저녁부터 물결이 높아질 때 연안 활동에 유의해야 합니다. 밤에는 너울로 높은 물결이 갯바위와 방파제를 넘을 수 있다는 기상 전망도 있습니다. 따라서 죽도산전망대·축산항 등 인근 연안에서는 관심이 요구됩니다.',
            ['죽도산전망대', '경정리 백악기 퇴적암 (경북 동해안 국가지질공원)', '축산항']), [], '축산 세션 글');
        assert.deepStrictEqual(pl('높은 물결이 해변과 방파제를 넘을 수 있습니다.'), [], '「물결이 해변과」');
        // 막혀야 할 것은 그대로 — 붙여 쓴 꼴 · 접미사만 있는 낱말이 아닌 이름 · 풀지 않은 다른 주어 말 · 허용 이름에 없는 이름
        for (const [t, want] of [
            ['높은 가짜물결이 갯바위와 방파제를 넘을 수 있습니다.', 'place:가짜물결이갯바위'], ['높은 물결이 가짜갯바위와 방파제를 넘을 수 있습니다.', 'place:물결이가짜갯바위'],
            ['높은 물결이 가짜 갯바위와 방파제를 넘을 수 있습니다.', 'place:물결이가짜갯바위'], ['높은 파도가 갯바위와 방파제를 넘을 수 있습니다.', 'place:파도가갯바위'],
            ['높은 물결이 가짜도 갯바위를 넘을 수 있습니다.', 'place:물결이가짜도'], ['가짜항 물결이 갯바위와 방파제를 넘습니다.', 'place:가짜항'],
            ['높은 물결 갯바위를 넘을 수 있습니다.', 'place:물결갯바위'],   // 조사 없는 「물결」까지 넓힌 변이를 잡는다(독립 검토)
        ]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        // ↑ 「파도가 갯바위와」는 자연스러운 일반 글이지만 운영 사례가 없어 그대로 둔 것이다(「물결이」만 낱말째로 푼 경계를 고정). 나중에 「파도가」를 풀면 이 줄을 고친다.
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.70] 누적 오류 E20261204-054904 — 지명 오판 5건(세션 글 「이어져 통항」·「저녁 이후 해변」·「바깥 해구」·「쪽에서만」·「주변에서만」) 통과 · 지어낸 이름·붙여 쓴 꼴·띄어 쓴 「바깥 먼바다」는 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const ps = (t, places) => errs49({ land: null, sea: t }, si49({ allowed_places: places || [] }), /^place:/);
        // 12-03 세션 정시 판 글 그대로(허용 이름은 글에 나온 이름으로 꾸몄다 — 운영 관할 입력은 export 에 없다)
        assert.deepStrictEqual(ps('송도항 남동방 1.5해리 해역(194-8해구)은 09~24시 혼잡 예보 \'높음\'이 예상되어 관심 수준이고, 과거 침수 2건 등 선박사고가 있었던 해역입니다. 이곳은 물결이 잔잔할 것으로 예상되지만 선박이 몰리는 시간대가 밤까지 이어져 통항 상황을 살펴야 합니다. 따라서 09~24시 송도항 남동방 1.5해리 해역 운항에 관심이 요구됩니다.', ['송도항']), [], '지도 세션 글(e502)');
        assert.deepStrictEqual(pl('칠포해수욕장과 오도1리해수욕장, 칠포해오름전망대는 상시 위험 장소로 꼽히는 곳입니다. 오늘 방문객·행사·너울에서 평소와 달라진 요소는 확인되지 않았습니다. 다만, 오후부터 바람이 강해지고 물결이 높아지는 흐름이어서 저녁 이후 해변의 물결 변화를 살펴야 합니다. 따라서 영일만파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['칠포해수욕장', '오도1리해수욕장', '칠포해오름전망대', '영일만파출소']), [], '영일만 세션 글(e503)');
        assert.deepStrictEqual(ps('해양사고 위험예보(KOMSA 기준)만 \'주의\'인 해역이 있고, 저녁부터 바깥 해구의 바람과 물결이 강해지는 흐름을 살펴야 합니다. 따라서 호미곶파출소 관할 해상에서는 출항 전 기상 확인에 평소처럼 관심이 요구됩니다.', ['호미곶파출소']), [], '호미곶 세션 글(e504)');
        assert.deepStrictEqual(pl('삼익비치수변공원·민락수변공원·신선대(부산)는 연안 위험지수가 다소 높을 것으로 예상되어 관심 수준입니다. 이들 장소는 과거 익수와 추락 사고가 이어졌던 곳으로, 수변공원 쪽에서만 연안사고 7건과 6건이 있었습니다. 마린시티·광안리해수욕장 등 상시 위험 장소에서는 평소와 달라진 요소가 확인되지 않았습니다. 따라서 삼익비치수변공원·민락수변공원 등 인근 연안에서는 관심이 요구됩니다.', ['삼익비치수변공원', '민락수변공원', '신선대(부산)', '마린시티', '광안리해수욕장']), [], '광안리 세션 글(e511)');
        assert.deepStrictEqual(pl('주문진해변·주문진 등대·주문진해양박물관은 풍랑주의보가 발효 중이어서 주의 수준이며, 내일 오전에 해제 예고가 있습니다. 이들 장소는 과거 표류·추락·익수 사고가 있었던 곳으로, 박물관 주변에서만 연안사고 4건이 있었습니다. 기상청은 내일까지 너울성 물결이 해안으로 강하게 밀려올 수 있다고 전망하고 있어 특보가 풀린 뒤에도 연안 활동에 유의해야 합니다. 따라서 주문진해변·주문진 등대 등 인근 연안에서는 주의가 요구됩니다.', ['주문진해변', '주문진 등대', '주문진해양박물관']), [], '주문진 세션 글(e512)');
        assert.deepStrictEqual(pl('오후 이후 해변의 물결 변화를 살펴야 합니다.'), [], '「오후 이후 해변」(오후는 앞 낱말로 붙지 않는다)');
        assert.deepStrictEqual(pl('한림항에서만 연안사고 4건이 있었습니다.', ['한림항']), [], '허용 이름 + 에서만');
        // 독립 검토 반영 — 「에서만」을 뗀 뒤에도 「에서는」과 같게: 허용 이름 + 에서만(해안도로·문장부호 든 이름·괄호 뒤·만 이름)
        assert.deepStrictEqual(pl('삼양해안도로에서만 사고가 있었습니다.', ['삼양해안도로']), [], '「삼양해안도로에서만」');
        assert.deepStrictEqual(pl('해안도로에서만 사고가 있었습니다.'), [], '「해안도로에서만」');
        assert.deepStrictEqual(pl('두곡.월포 해수욕장에서만 사고가 있었습니다.', ['두곡.월포 해수욕장']), [], '문장부호 든 허용 이름 + 에서만');
        assert.deepStrictEqual(pl('신선대(부산)에서만 연안사고 4건이 있었습니다.', ['신선대(부산)']), [], '괄호 뒤 에서만');
        assert.deepStrictEqual(pl('영일만에서만 사고가 있었습니다.', ['영일만']), [], '허용 만 이름 + 에서만');
        // 막혀야 할 것은 그대로 — 지어낸 이름 · 붙여 쓴 꼴 · 풀지 않은 이웃 꼴 · 띄어 쓴 「바깥 먼바다」(결정 d6 답 대기)
        for (const [t, want] of [
            ['시간대가 밤까지 가짜이어져 통항 상황을 살펴야 합니다.', 'place:가짜이어져통항'], ['밤까지 이어져 홀 통항 상황을 살펴야 합니다.', 'place:이어져홀통항'], ['밤까지 이어져 가짜통항 상황을 살펴야 합니다.', 'place:이어져가짜통항'],
            ['밤까지 늘어나 통항 상황을 살펴야 합니다.', 'place:늘어나통항'],
            ['가짜 이후 해변의 물결 변화를 살펴야 합니다.', 'place:가짜이후해변'], ['영도 이후 해변의 물결 변화를 살펴야 합니다.', 'place:영도이후해변'], ['저녁 가짜이후 해변의 물결 변화를 살펴야 합니다.', 'place:저녁가짜이후해변'],
            ['저녁 이후 가짜해변의 물결 변화를 살펴야 합니다.', 'place:저녁이후가짜해변'], ['저녁 이전 해변의 물결 변화를 살펴야 합니다.', 'place:저녁이전해변'], ['가짜 저녁 이후 해변의 물결을 살펴야 합니다.', 'place:저녁이후해변'],
            ['저녁부터 가짜 바깥 해구의 바람이 강해집니다.', 'place:가짜바깥해구'], ['저녁부터 가짜바깥 해구의 바람이 강해집니다.', 'place:가짜바깥해구'], ['저녁부터 바깥 가짜해구의 바람이 강해집니다.', 'place:바깥가짜해구'],
            ['저녁부터 바깥 앞바다의 바람이 강해집니다.', 'place:바깥앞바다'],   // 띄어 쓴 「바깥 먼바다」·「안쪽 먼바다」는 §11.10.75 결정 d6 으로 통과 — 그 시험으로 옮김
            ['가짜항에서만 연안사고 4건이 있었습니다.', 'place:가짜항'], ['가짜해변 쪽에서만 연안사고 4건이 있었습니다.', 'place:가짜해변'], ['가짜해변쪽에서만 연안사고 4건이 있었습니다.', 'place:가짜해변'],
            ['가짜항에서만 사고가 있었습니다.', 'place:가짜항'], ['가짜도에서만 사고가 있었습니다.', 'place:가짜도'], ['가짜만에서만 사고가 났습니다.', 'place:가짜만'], ['가짜항(부산)에서만 연안사고 4건이 있었습니다.', 'place:가짜항'],
            ['가짜해안도로에서만 사고가 있었습니다.', 'place:가짜해안도'], ['홀 통항에서만 사고가 있었습니다.', 'place:홀통항'],
            ['가짜도에서만 연안사고 4건이 있었습니다.', 'place:가짜도'], ['가짜만에서만 연안사고 4건이 있었습니다.', 'place:가짜만'], ['가짜만 주변에서만 연안사고 4건이 있었습니다.', 'place:가짜만'],
        ]) assert.ok(pl(t).includes(want), t + ' → ' + JSON.stringify(pl(t)));
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.71] 누적 오류 E20261205-054923 — 지명 오판 10건(허용 이름 「장승포항 벽화골목(장승포 기적의 길)」 가운데 낱말 · 세션 글 「약해도 방파제」·「흐름이라 저녁 이후 갯바위」) 통과 · 지어낸 이름·이름을 끝까지 안 쓴 꼴은 계속 실패', () => {
        const pl = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ allowed_places: places || [], land: {} }), /^place:/);
        const G = ['장승포항 벽화골목(장승포 기적의 길)', '동백섬 지심도터미널', '능포수변공원', '고현파출소'];   // 장소 자료(coastal_spots.json)의 이름 그대로 — 운영 관할 입력은 export 에 없다
        // 고현 12-04 22:20 시작 판 글 그대로(8번 시도 모두 place:장승포 — 세션·ChatGPT 3·업스테이지·클로드 2·Gemini)
        assert.deepStrictEqual(pl('장승포항 벽화골목(장승포 기적의 길)과 동백섬 지심도터미널은 연안 위험지수가 다소 높게 예상되는 관심 수준이고 방문객이 평소의 1.9배로 예상됩니다. 능포수변공원도 방문객이 평소의 1.8배로 예상되어 관심 수준입니다. 내일 밤 풍랑주의보와 강풍주의보 예비특보가 있어 저녁 이후 방파제와 선착장 주변 연안 활동에 유의해야 합니다. 따라서 장승포항 벽화골목(장승포 기적의 길)·능포수변공원 등 인근 연안에서는 관심이 요구됩니다.', G), [], '고현 세션 글(e521)');
        assert.deepStrictEqual(pl('장승포항 벽화골목(장승포 기적의 길), 동백섬 지심도터미널, 능포수변공원은 연안 위험지수 \'다소 높음\'이 예상되고, 방문객도 평소의 1.9배·1.9배·1.8배로 예상되어 관심 수준입니다. 따라서 장승포항 벽화골목(장승포 기적의 길) 등 인근 연안에서는 관심이 요구됩니다.', G), [], '고현 ChatGPT 글(e522)');
        assert.deepStrictEqual(pl('장승포항 벽화골목(장승포 기적의 길)·동백섬 지심도터미널·능포수변공원은 연안 위험지수가 다소 높음으로 예상되어 관심 수준입니다.', G), [], '고현 클로드 글(e526)');
        assert.deepStrictEqual(pl('장승포 기적의 길은 관심 수준입니다.', G), [], '괄호 속 이름만 끝까지 쓴 꼴');
        // 이름을 끝까지 그대로 쓰지 않으면 종전대로 막는다
        assert.deepStrictEqual(pl('장승포 기적의 다리는 관심 수준입니다.', G), ['place:장승포'], '이름과 다른 뒷말');
        assert.deepStrictEqual(pl('장승포 기적의 인근 연안에서는', G), ['place:장승포'], '이름을 중간까지만');
        assert.deepStrictEqual(pl('장승포 앞 연안은 관심 수준입니다.', G), ['place:장승포'], '가운데 낱말만');
        assert.deepStrictEqual(pl('장승포는 관심 수준입니다.', G), ['place:장승포'], '가운데 낱말 + 조사');
        assert.deepStrictEqual(pl('가짜포 기적의 길은 관심 수준입니다.', G), ['place:가짜포'], '지어낸 첫 낱말');
        assert.deepStrictEqual(pl('장승포 기적의 길항은 관심 수준입니다.', G), ['place:길항'], '이름 뒤에 붙여 쓴 지어낸 이름은 제 낱말로 검사');
        assert.deepStrictEqual(pl('장승포 기적의 길은 관심 수준입니다.', ['동백섬 지심도터미널']), ['place:장승포'], '그 이름이 허용 목록에 없는 관할');
        // 12-04 세션 정시 판 글 그대로
        assert.deepStrictEqual(pl('삼천포신항은 연안 위험지수 \'높음\'이 예상되고 너울(파주기 19.9초)이 예상되어 주의 수준이며, 과거 연안사고 3건 가운데 고립이 2건이었던 곳입니다. 삼천포항과 삼천포유람선도 같은 너울이 예상되는 관심 수준으로, 연안 위험지수가 다소 높을 것으로 예상됩니다. 너울은 바람이 약해도 방파제와 물가로 갑자기 밀려올 수 있어 연안 활동에 유의해야 합니다. 따라서 삼천포신항 인근 연안에서는 주의가, 삼천포항과 삼천포유람선 인근 연안에서는 관심이 요구됩니다.', ['삼천포신항', '삼천포항', '삼천포유람선']), [], '사천 세션 글(e513)');
        assert.deepStrictEqual(pl('두도 (부산 국가지질공원)는 연안 위험지수가 다소 높게 예상되고 풍랑주의보와 강풍주의보 예비특보가 있어 관심 수준이며, 과거 연안사고 4건이 모두 익수 사고였던 곳입니다. 내일 오전부터 비가 오고 밤부터 바람과 물결이 강해지는 흐름이라 저녁 이후 갯바위 주변 연안 활동에 유의해야 합니다. 그 밖의 장소에서는 평소와 달라진 요소가 확인되지 않았습니다. 따라서 두도 (부산 국가지질공원) 인근 연안에서는 관심이 요구됩니다.', ['두도 (부산 국가지질공원)']), [], '감천 세션 글(e520)');
        assert.deepStrictEqual(pl('가짜약해도 방파제와 물가로 밀려올 수 있습니다.'), ['place:가짜약해도방파제'], '붙여 쓴 「가짜약해도」');
        // 독립 검토 반영 — 앞 낱말이 이름다운 낱말이면 그대로 검사 · 허용 이름이 그 낱말 바로 뒤가 아니라 더 뒤에 나오면 통과시키지 않는다
        assert.deepStrictEqual(pl('가짜 약해도 방파제와 물가로 밀려올 수 있습니다.'), ['place:가짜약해도방파제'], '「약해도」 앞 지어낸 낱말');
        assert.deepStrictEqual(pl('영도 약해도 방파제와 물가로 밀려올 수 있습니다.'), ['place:영도약해도방파제'], '「약해도」 앞 다른 이름');
        assert.deepStrictEqual(pl('가짜 흐름이라 저녁 이후 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:저녁이후갯바위'], '「흐름이라」 앞 지어낸 낱말');
        assert.deepStrictEqual(pl('장승포 앞 연안과 장승포 기적의 길은 관심 수준입니다.', G), ['place:장승포'], '이름이 더 뒤에 나오는 꼴 — 앞의 「장승포」는 막힘');
        assert.deepStrictEqual(pl('바람이 약해도 가짜방파제와 물가로 밀려올 수 있습니다.'), ['place:바람이약해도가짜방파제'], '「약해도」 뒤 지어낸 이름');
        assert.deepStrictEqual(pl('바람이 강해도 방파제와 물가로 밀려올 수 있습니다.'), ['place:바람이강해도방파제'], '「강해도」는 운영 사례가 없어 넓히지 않음');
        assert.deepStrictEqual(pl('가짜 저녁 이후 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:저녁이후갯바위'], '때 낱말 앞 이름다운 낱말(§11.10.70 그대로)');
        assert.deepStrictEqual(pl('가짜흐름이라 저녁 이후 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:저녁이후갯바위'], '붙여 쓴 「가짜흐름이라」');
        assert.deepStrictEqual(pl('흐름이라 가짜 이후 갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:가짜이후갯바위'], '「이후」 앞 지어낸 낱말');
        assert.deepStrictEqual(pl('흐름이라 저녁 이후 가짜갯바위 주변 연안 활동에 유의해야 합니다.'), ['place:저녁이후가짜갯바위'], '지어낸 갯바위 이름');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.72] 누적 오류 E20261206-054902 — 셈말 「…위험구역이며 두 곳 모두」(이름씨 + 「이며」 뒤 구절 첫머리) 통과 · 이름 수가 다르거나 첫머리가 아닌 꼴은 계속 실패', () => {
        // 사용자 결정 §11.10.46 「문장·구절 첫머리 + 앞 이름 수」 — 화순 12-05 15:05 판 연안 글(e545, ChatGPT) 그대로. 운영 관할 입력은 export 에 없어 단계(levels)·문단 셈 열쇠는 글에 적힌 대로 꾸몄다
        const lv = { land: { 화순파출소: 2, 섯알오름: 2, 화순금모래해변: 2, 하모해변: 2 }, sea: {} };
        const hn = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ name: '화순파출소', land: {}, levels: lv, count_keys: { sea: [], land: [] }, ...o }), /^number:hangul/);
        assert.deepStrictEqual(hn('섯알오름은 연안 위험구역과 과거 연안사고 4건이 있고 풍랑주의보가 발효 중이며 해제 예고가 있습니다. 화순금모래해변은 위험구역과 과거 익수 사고 4건이 있고, 하모해변도 위험구역이며 두 곳 모두 해안 바람 12m/s로 소형 보트·레저기구 표류에 유의해야 합니다. 풍랑주의보 해제 예고가 있어 연안 상황 변화를 살펴야 합니다. 따라서 섯알오름·화순금모래해변·하모해변 인근 연안에서는 주의가 요구됩니다.'), [], '화순 「위험구역이며 두 곳 모두」(e545)');
        // 막혀야 할 반례 — 이름 수가 다름 · 첫머리가 아님(다른 것을 셈) · 「이며」가 아닌 이름씨 끝
        assert.deepStrictEqual(hn('섯알오름과 화순금모래해변과 하모해변은 위험구역이며 두 곳 모두 해안 바람이 강합니다.'), ['number:hangul:두 곳'], '이름 수(3)와 다름');
        assert.deepStrictEqual(hn('하모해변도 위험구역이며 두 곳 모두 해안 바람이 강합니다.'), ['number:hangul:두 곳'], '이름 수(1)와 다름');
        assert.deepStrictEqual(hn('해안은 위험구역이며 두 곳 모두 해안 바람이 강합니다.'), ['number:hangul:두 곳'], '앞에 이름이 없음');
        assert.deepStrictEqual(hn('화순금모래해변과 하모해변은 위험구역이며 방파제 두 곳이 있습니다.'), ['number:hangul:두 곳'], '첫머리 아님 — 다른 것을 셈');
        assert.deepStrictEqual(hn('화순금모래해변과 하모해변 주변에서 두 곳의 위험구역이 있습니다.'), ['number:hangul:두 곳'], '「이며」 아님(§11.10.49 독립 검토 1 그대로)');
        assert.deepStrictEqual(hn('화순금모래해변과 하모해변 위험구역이면 두 곳 모두 해안 바람이 강합니다.'), ['number:hangul:두 곳'], '「이면」은 아님');
        assert.equal(AI.anaphoraCountOk('두 곳', '화순금모래해변은 위험구역이 있고, 하모해변도 위험구역이며 ', '', ['섯알오름', '화순금모래해변', '하모해변'], '화순파출소'), true);
        assert.equal(AI.anaphoraCountOk('두 곳', '화순금모래해변은 위험구역이 있고, 하모해변도 위험구역 이며 ', '', ['섯알오름', '화순금모래해변', '하모해변'], '화순파출소'), false, '띄어 쓴 「이며」(앞이 한글이 아님)는 아님');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.73] 누적 오류 E20261207-054916 — 셈말 「…6건이 있었고 두 곳 모두」(지난 때 어미 + 「고」 뒤 구절 첫머리)·지명 「여러 곳인 해수욕장으로」 통과 · 이름 수가 다르거나 첫머리가 아닌 꼴·이름다운 앞 낱말은 계속 실패', () => {
        // 사용자 결정 §11.10.46 「문장·구절 첫머리 + 앞 이름 수」 — 서귀포 12-06 17:04 판 연안 글(e576, ChatGPT) 그대로. 운영 관할 입력은 export 에 없어 단계(levels)·문단 셈 열쇠는 글에 적힌 대로 꾸몄다
        const lv = { land: { 서귀포파출소: 1, '이중섭 거주지': 1, '자구리문화예술공원 (자구리공원)': 1, 새섬공원: 1 }, sea: {} };
        const hn = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ name: '서귀포파출소', land: {}, levels: lv, count_keys: { sea: [], land: [] }, ...o }), /^number:hangul/);
        assert.deepStrictEqual(hn("이중섭 거주지는 연안 위험지수 '다소 높음'이 예상되고 위험구역이 있어 관심 수준입니다. 자구리문화예술공원 (자구리공원)은 과거 연안사고 14건, 새섬공원은 과거 연안사고 6건이 있었고 두 곳 모두 위험구역이 있어 관심 수준입니다. 풍랑주의보 해제 뒤 연안 활동에 유의해야 합니다. 따라서 이중섭 거주지·자구리문화예술공원 (자구리공원)·새섬공원 인근 연안에서는 관심이 요구됩니다."), [], '서귀포 「있었고 두 곳 모두」(e576)');
        // 막혀야 할 반례 — 이름 수가 다름 · 첫머리가 아님(다른 것을 셈) · 어미가 아닌 「고」
        assert.deepStrictEqual(hn('이중섭 거주지와 자구리문화예술공원 (자구리공원)과 새섬공원은 과거 연안사고가 있었고 두 곳 모두 위험구역이 있습니다.'), ['number:hangul:두 곳'], '이름 수(3)와 다름');
        assert.deepStrictEqual(hn('새섬공원은 과거 연안사고 6건이 있었고 두 곳 모두 위험구역이 있습니다.'), ['number:hangul:두 곳'], '이름 수(1)와 다름');
        assert.deepStrictEqual(hn('해안에는 과거 연안사고가 있었고 두 곳 모두 위험구역이 있습니다.'), ['number:hangul:두 곳'], '앞에 이름이 없음');
        assert.deepStrictEqual(hn('자구리문화예술공원 (자구리공원)과 새섬공원은 과거 연안사고가 있었고 방파제 두 곳이 있습니다.'), ['number:hangul:두 곳'], '첫머리 아님 — 다른 것을 셈');
        assert.deepStrictEqual(hn('자구리문화예술공원 (자구리공원)과 새섬공원 창고 두 곳의 위험구역이 있습니다.'), ['number:hangul:두 곳'], '어미가 아닌 「고」(§11.10.49 독립 검토 1 그대로)');
        const nm = ['이중섭 거주지', '자구리문화예술공원 (자구리공원)', '새섬공원'];
        for (const e of ['있었고', '많았고', '사고였고', '발생했고', '지정됐고']) assert.equal(AI.anaphoraCountOk('두 곳', '자구리문화예술공원 (자구리공원)은 사고가 14건, 새섬공원은 사고가 ' + e + ' ', '', nm, '서귀포파출소'), true, e);
        assert.equal(AI.anaphoraCountOk('두 곳', '자구리문화예술공원 (자구리공원)과 새섬공원 창고 ', '', nm, '서귀포파출소'), false, '「창고」');
        assert.equal(AI.anaphoraCountOk('두 곳', '자구리문화예술공원 (자구리공원)과 새섬공원 입구 었 고 ', '', nm, '서귀포파출소'), false, '띄어 쓴 꼴은 아님');
        // 지명 — 성산 12-06 15:07 판 연안 글(e574, ChatGPT) 첫 문장 그대로
        const pl = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: ['광치기해변'] }), /^place:/);
        assert.deepStrictEqual(pl('광치기해변은 연안 위험구역이 여러 곳인 해수욕장으로, 풍랑주의보가 발효 중이며 17:00 해제가 예고되어 주의 수준입니다.'), [], '성산 「여러 곳인 해수욕장으로」(e574)');
        assert.deepStrictEqual(pl('가짜 곳인 해수욕장으로 사람이 몰립니다.'), ['place:가짜곳인해수욕장'], '이름다운 앞 낱말은 계속 검사');
        assert.deepStrictEqual(pl('위험구역이 있는 가짜곳인 해수욕장으로 사람이 몰립니다.'), ['place:가짜곳인해수욕장'], '붙여 쓴 앞 낱말은 계속 검사');
        assert.deepStrictEqual(pl('위험구역이 여러 곳인 가짜해수욕장으로 사람이 몰립니다.'), ['place:곳인가짜해수욕장'], '지어낸 해수욕장 이름');
        assert.deepStrictEqual(pl('위험구역이 여러 곳인 가짜 해수욕장으로 사람이 몰립니다.'), ['place:곳인가짜해수욕장'], '「곳인」 뒤 지어낸 이름(띄어 씀)');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.74] 누적 오류 E20261208-054845 — 지명 「확인된 해구 예보에서는」 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·「예보」가 아닌 뒤 낱말은 계속 실패', () => {
        // 고성(통영서) 12-07 16:50 판 연안 글(e607, ChatGPT) 둘째 문장 그대로 — 「해구 예보」는 예보 이름(§11.10.66), 「확인된」은 관형 어미 꼴 일반 말
        const pl = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: ['가오치선착장'] }), /^place:/);
        assert.deepStrictEqual(pl('확인된 해구 예보에서는 경남서부남해앞바다중 서부평수구역(98해구)이 유의파고 0.8m·풍속 7.3m/s로 잔잔한 바다일 것으로 예상됩니다.'), [], '고성 「확인된 해구 예보에서는」(e607)');
        assert.deepStrictEqual(pl('가짜 확인된 해구 예보에서는 물결이 낮습니다.'), ['place:가짜확인된해구'], '확인된 앞 이름다운 낱말은 계속 검사');
        assert.deepStrictEqual(pl('가짜확인된 해구 예보에서는 물결이 낮습니다.'), ['place:가짜확인된해구'], '붙여 쓴 앞 낱말은 계속 검사');
        assert.deepStrictEqual(pl('확인된 해구는 물결이 낮습니다.'), ['place:확인된해구'], '「예보」가 뒤에 없으면 계속 검사');
        assert.deepStrictEqual(pl('확인된 가짜해구 예보에서는 물결이 낮습니다.'), ['place:확인된가짜해구'], '지어낸 해구 이름');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.75] 누적 오류 E20261209-054925 · 사용자 결정 d5~d9 — 해상 520자까지 · 띄어 쓴 「바깥·안쪽 먼바다」 · 바다 이름 관할의 「서쪽·동쪽·남쪽 먼바다」 · 「서해남부바깥먼바다」 꼴 · 정각 「17:00」→「17시」 · 지명 「보여 항구 방파제」·「강한 가운데 갯바위」 통과 · 결정 밖 꼴·지어낸 이름은 계속 실패', () => {
        const sp = (t, o) => errs49({ sea: t }, si49(o || {}), /^place:/);
        const lp = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, ...(o || {}) }), /^place:/);
        const nu = (t, keys) => errs49({ sea: t }, si49({ allowed_number_keys: keys }), /^number:/);
        const len = (o) => errs49(o, si49({ land: {} }), /too-long/);
        // d5 — 해상만 검사 520자(지시문·이유 글은 460자 그대로), 연안은 460자 그대로
        const mk = (n) => { const tail = ' 따라서 관심이 요구됩니다.'; return '가'.repeat(n - tail.length) + tail; };
        assert.deepStrictEqual(len({ sea: mk(462), land: '연안은 평소 수준입니다.' }), [], '성산 d5 예시 길이(462자)');
        assert.deepStrictEqual(len({ sea: mk(520), land: '연안은 평소 수준입니다.' }), [], '520자');
        assert.deepStrictEqual(len({ sea: mk(521), land: '연안은 평소 수준입니다.' }), ['shape:sea-too-long-521'], '521자는 실패');
        assert.deepStrictEqual(len({ sea: '해상은 평소 수준입니다.', land: mk(461) }), ['shape:land-too-long-461'], '연안은 460자 그대로');
        assert.equal(AI.MAX_CHARS, 460); assert.ok(/460자 이내/.test(AI.explainError('shape:sea-too-long-480')), '다시 쓰기 이유 글은 460자 그대로');
        // d6 — 앞 이름 없는 띄어 쓴 「바깥 먼바다」·「안쪽 먼바다」(감천·마산·장승포 예시 · 흑산 e578 · 마검포 e609 꼴)
        assert.deepStrictEqual(sp('다만, 바깥 먼바다에는 바람이 강한 날이어서 먼 쪽으로 나갈수록 해상 상황 변화를 살펴야 합니다.'), [], 'd6 예시');
        assert.deepStrictEqual(sp('내일 오후부터 바깥 먼바다 쪽 물결이 더 높아질 수 있다는 기상 전망이 있습니다.'), [], '흑산 e578 꼴');
        assert.deepStrictEqual(sp('내일 새벽부터 안쪽 먼바다에 바람이 강해질 수 있다는 전망이 있습니다.'), [], '안쪽 먼바다');
        for (const [t, e] of [['가짜 바깥 먼바다에는 바람이 강합니다.', 'place:가짜바깥먼바다'], ['남해동부 바깥 먼바다에는 바람이 강합니다.', 'place:남해동부바깥먼바다'], ['바깥쪽 먼바다에는 바람이 강합니다.', 'place:바깥쪽먼바다'],
            ['바깥 앞바다에는 바람이 강합니다.', 'place:바깥앞바다'], ['가짜바깥 먼바다에는 바람이 강합니다.', 'place:가짜바깥먼바다'], ['바깥 가짜먼바다에는 바람이 강합니다.', 'place:바깥가짜먼바다']]) assert.deepStrictEqual(sp(t), [e], t);
        assert.deepStrictEqual(sp('남해동부 바깥 먼바다에는 바람이 강합니다.', { kma_zones: ['남해동부바깥먼바다'] }), [], '앞 이름이 그 관할 해역 이름이면 종전대로 통과');
        // d7 — 안쪽·바깥 없는 「서쪽·동쪽·남쪽 먼바다」: 그 바다 이름(서해·동해·남해)으로 시작하는 먼바다가 이 관할 해역 이름에 있을 때만(대청 e577 · 여호 e610 꼴)
        const z7 = { kma_zones: ['서해중부북쪽바깥먼바다'] };
        assert.deepStrictEqual(sp('다만, 내일 오후부터 서해중부북쪽바깥먼바다의 물결이 높아질 수 있다는 기상 전망이 있어 서쪽 먼바다의 변화를 살펴야 합니다.', z7), [], 'd7 예시(대청)');
        assert.deepStrictEqual(sp('다만, 남쪽 먼바다에는 아직 바람이 강한 해역이 남아 있습니다.', { kma_zones: ['남해서부서쪽먼바다'] }), [], '남해 관할 「남쪽 먼바다」');
        assert.deepStrictEqual(sp('동쪽 먼바다는 물결이 높습니다.', { kma_zones: ['동해남부북쪽안쪽먼바다'] }), [], '동해 관할 「동쪽 먼바다」');
        for (const [t, o, e] of [['서쪽 먼바다는 물결이 높습니다.', {}, 'place:서쪽먼바다'], ['서쪽 먼바다는 물결이 높습니다.', { kma_zones: ['서해중부앞바다'] }, 'place:서쪽먼바다'], ['동쪽 먼바다는 물결이 높습니다.', z7, 'place:동쪽먼바다'],
            ['북서쪽 먼바다는 물결이 높습니다.', z7, 'place:북서쪽먼바다'], ['북쪽 먼바다는 물결이 높습니다.', { kma_zones: ['남해서부서쪽먼바다'] }, 'place:북쪽먼바다'], ['서쪽 바깥 먼바다는 물결이 높습니다.', z7, 'place:서쪽바깥먼바다'],
            ['서쪽 앞바다는 물결이 높습니다.', { kma_zones: ['서해중부앞바다', '서해중부북쪽바깥먼바다'] }, 'place:서쪽앞바다'], ['가짜 서쪽 먼바다는 물결이 높습니다.', z7, 'place:가짜서쪽먼바다'], ['서쪽 먼바다는 물결이 높습니다.', { kma_zones: ['제주도남쪽먼바다'] }, 'place:서쪽먼바다']]) assert.deepStrictEqual(sp(t, o), [e], t + ' ' + JSON.stringify(o));
        // d8 — 남쪽·북쪽 나눔만 뺀 이름: 그 관할 기상청 글에 그 이름이 낱말로 있을 때만(비응 e583)
        for (const n of ['서해남부바깥먼바다', '서해중부안쪽먼바다', '동해남부안쪽먼바다', '동해남부바깥먼바다']) assert.ok(AI.KMA_ZONE_NAMES.includes(n), n);
        const kz = (raw) => AI.KMA_ZONE_NAMES.filter((n) => n !== '제주도' && AI.zoneWord(AI.norm(raw), n));
        assert.deepStrictEqual(kz('오늘 오후부터 서해남부북쪽바깥먼바다에서 바람이 강하게 불겠습니다.'), ['서해남부북쪽바깥먼바다'], '정식 이름만 있는 글에서는 줄인 이름이 생기지 않음');
        const s8 = "해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있으며, 오늘 오후부터 서해남부바깥먼바다 물결이 높아질 수 있다는 전망이 있습니다.";
        assert.deepStrictEqual(sp(s8, { kma_zones: kz('오늘 오후부터 서해남부바깥먼바다에서 바람이 강하게 불겠습니다.') }), [], 'd8 예시 — 기상청 글에 그 이름이 있으면 통과');
        assert.deepStrictEqual(sp(s8, { kma_zones: kz('오늘 오후부터 서해남부북쪽바깥먼바다에서 바람이 강하게 불겠습니다.') }), ['place:서해남부바깥먼바다'], '기상청 글에 없으면 계속 실패');
        assert.deepStrictEqual(sp('가짜서해남부바깥먼바다 물결이 높습니다.', { kma_zones: ['서해남부바깥먼바다'] }), ['place:가짜서해남부바깥먼바다']);
        // d9 — 허용 숫자에 정각 「17:00」이 있으면 「17시」(제주 e573 · 백령·대청 e623·e624 「오늘 2시 해제 예고」)
        assert.deepStrictEqual(nu('제주도동부앞바다는 17시 해제 예고 전후로 물결 변화에 유의해야 합니다.', ['17:00|:']), [], 'd9 예시');
        assert.deepStrictEqual(nu('풍랑주의보는 오늘 2시 해제 예고가 있어 해제 직후 출항이 몰려 사고가 늘어날 수 있습니다.', ['2:00|:']), [], '백령 e623');
        for (const [t, k, e] of [['제주도동부앞바다는 17시 해제 예고 전후로 유의해야 합니다.', ['17:30|:'], 'number:17시'], ['15~17시 물결이 높습니다.', ['17:00|:'], 'number:15~17시'], ['18시 물결이 높습니다.', ['17:00|:'], 'number:18시'], ['17:00 물결이 높습니다.', ['17|시'], 'number:17:00'],
            // 독립 검토 반영 — 12시간제 「오후 2시」(02:00 을 오후로 옮김) · 「17시 30분」 · 「17.0시」 · 단위가 시가 아닌 「17분」은 정각 허용으로 통과하지 않음
            ['오후 2시부터 물결이 높습니다.', ['2:00|:'], 'number:2시'], ['밤 5시부터 물결이 높습니다.', ['5:00|:'], 'number:5시'], ['17시 30분부터 물결이 높습니다.', ['17:00|:', '30|분'], 'number:17시'], ['17.0시부터 물결이 높습니다.', ['17:00|:'], 'number:17.0시'], ['17분 뒤 물결이 높습니다.', ['17:00|:'], 'number:17분']]) assert.deepStrictEqual(nu(t, k), [e], t + ' ' + k);
        assert.deepStrictEqual(nu('오후 17시부터 물결이 높습니다.', ['17:00|:']), [], '24시간제 시각은 앞에 「오후」가 있어도 통과(12 이상)');
        // 지명 오판 — 울릉 e615 · 호미곶 e616(세션 정시 판 12-08 07:30) 운영 문장 그대로
        assert.deepStrictEqual(lp('오후로 갈수록 물결이 더 높아질 것으로 보여 항구 방파제 주변 연안 활동에 유의해야 합니다.'), [], '울릉 「보여 항구 방파제」(e615)');
        assert.deepStrictEqual(lp('바람이 강한 가운데 갯바위와 방파제 주변 연안 활동에 유의해야 합니다.'), [], '호미곶 「강한 가운데 갯바위」(e616)');
        for (const [t, e] of [['가짜 항구 방파제 주변에 유의해야 합니다.', 'place:가짜항구방파제'], ['영도 항구 방파제 주변에 유의해야 합니다.', 'place:영도항구방파제'], ['물결이 보여 가짜항구 방파제 주변에 유의해야 합니다.', 'place:보여가짜항구방파제'],
            ['물결이 보여 항구 가짜방파제 주변에 유의해야 합니다.', 'place:보여항구가짜방파제'], ['가짜 강한 가운데 갯바위에 유의해야 합니다.', 'place:강한가운데갯바위'], ['가짜강한 가운데 갯바위에 유의해야 합니다.', 'place:가짜강한가운데갯바위'],
            ['바람이 약한 가운데 갯바위에 유의해야 합니다.', 'place:약한가운데갯바위'], ['바람이 강한 가운데 가짜갯바위에 유의해야 합니다.', 'place:강한가운데가짜갯바위'], ['영도 강한 가운데 갯바위에 유의해야 합니다.', 'place:강한가운데갯바위']]) assert.deepStrictEqual(lp(t), [e], t);
        // 같은 내보내기의 AI 어김은 그대로 실패 — 허용 이름을 줄여 씀(만리포·당항포·솔밭해변) · 결정 d1 「막기」의 「몽돌해변」 · 빠진 자료를 말한 글
        assert.deepStrictEqual(sp('다만, 만리포 바깥 해역은 바람이 다소 강해 소형 선박은 바람 변화를 살펴야 합니다.', { allowed_places: ['만리포해수욕장'] }), ['place:만리포'], '모항 e613');
        assert.deepStrictEqual(sp('당항포 주변 해상에서도 평소와 달라진 요소가 확인되지 않았습니다.', { allowed_places: ['당항포관광지'] }), ['place:당항포'], '고성 e614');
        assert.deepStrictEqual(lp('해수욕장인 솔밭해변 쪽은 해안 바람이 11m/s로 예상됩니다.', { allowed_places: ['관성솔밭해변'] }), ['place:해수욕장인솔밭해변'], '감포 e620');
        assert.deepStrictEqual(lp('전망대와 몽돌해변 쪽은 과거 고립 사고가 1건씩 있었던 곳입니다.', { allowed_places: ['함목몽돌해변'] }), ['place:몽돌해변'], '거제남부 e618(결정 d1 막기)');
        assert.deepStrictEqual(lp('다만, 일부 자료가 빠진 상태라 포구와 갯벌 주변에서는 물때와 바람 변화를 살펴야 합니다.'), ['place:빠진상태라포구'], '평택 e612');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.77] 누적 오류 E20261211-054859 — 지명 「사고가 이어진 해수욕장」·「(허용 해역 이름) 해구 예보」 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·허용되지 않은 이름·AI 가 어긴 꼴은 계속 실패', () => {
        const lp = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 마검포(태안서) 12-10 07:30 판 연안 글(e639, 세션) 그대로 — 「이어진」(이어지다의 꾸밈 꼴)은 「이어졌던」(§11.10.68)과 같은 일반 말
        assert.deepStrictEqual(lp('삼봉해수욕장·곰섬해수욕장·백사장해수욕장은 해안 바람 9m/s가 예상되어 관심 수준이며, 소형 보트·레저기구 표류에 유의해야 합니다. 이곳에는 사망사고 발생구역이 있고 과거 익수·고립 사고가 이어진 해수욕장도 있어 연안 활동에 유의해야 합니다. 10:23 저조 뒤부터 물이 차올라 16:29에 고조에 이르므로 잠기는 바위 위 낚시·채취 중 고립에도 유의해야 합니다. 따라서 삼봉해수욕장 등 인근 연안에서는 관심이 요구됩니다.', ['삼봉해수욕장', '곰섬해수욕장', '백사장해수욕장']), [], '마검포 「사고가 이어진 해수욕장」(e639)');
        assert.deepStrictEqual(lp('표류가 이어진 해변은 관심 수준입니다.'), [], '앞 낱말이 「이·가」로 끝나면 일반 말');
        for (const [t, want] of [['가짜 이어진 해수욕장도 있습니다.', 'place:가짜이어진해수욕장'], ['영도 이어진 해수욕장도 있습니다.', 'place:영도이어진해수욕장'],
            ['가짜이어진 해수욕장도 있습니다.', 'place:가짜이어진해수욕장'], ['사고가 이어진 가짜해수욕장도 있습니다.', 'place:사고가이어진가짜해수욕장']]) assert.deepStrictEqual(lp(t), [want], t);
        // 홍성(보령서) 12-10 16:50 판 연안 글(e647, ChatGPT) 둘째 문장 — 「천수만 평수구역」은 이 관할 허용 해역 이름, 「해구 예보」는 예보 이름(§11.10.66)
        const HS = ['수룡항 포구', '남당항', '보령 천북굴단지', '천수만 평수구역', '홍성파출소'];
        assert.deepStrictEqual(lp('수룡항 포구·남당항·보령 천북굴단지 등 상시 위험 장소가 있으나, 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 오늘 충남북부앞바다는 흐리고 가끔 비가 오며, 바다 상태는 천수만 평수구역 해구 예보를 통해 살펴볼 수 있습니다. 따라서 홍성파출소 관할 연안사고에 평소처럼 관심이 요구됩니다.', HS.concat(['충남북부앞바다'])), [], '홍성 「천수만 평수구역 해구 예보」(e647)');
        assert.deepStrictEqual(errs49({ land: null, sea: '바다 상태는 천수만 평수구역 해구 예보로 살펴볼 수 있습니다.' }, si49({ kma_zones: ['천수만 평수구역'] }), /^place:/), [], '기상청 해역 이름(kma_zones)도 같음');
        for (const [t, want] of [['바다 상태는 가짜 평수구역 해구 예보를 통해 살펴볼 수 있습니다.', 'place:가짜평수구역해구'], ['바다 상태는 태안 평수구역 해구 예보를 통해 살펴볼 수 있습니다.', 'place:태안평수구역해구'],
            ['바다 상태는 가짜천수만 평수구역 해구 예보를 통해 살펴볼 수 있습니다.', 'place:평수구역해구'], ['바다 상태는 천수만 평수구역 해구는 물결이 낮습니다.', 'place:평수구역해구'],
            ['바다 상태는 천수만 평수구역 가짜해구 예보를 통해 살펴볼 수 있습니다.', 'place:평수구역가짜해구']]) assert.deepStrictEqual(lp(t, ['천수만 평수구역']), [want], t);
        assert.deepStrictEqual(lp('바다 상태는 천수만 평수구역 해구 예보를 통해 살펴볼 수 있습니다.'), ['place:평수구역해구'], '허용 이름이 아니면 계속 실패');
        // 같은 내보내기의 AI 어김 — 그대로 실패
        assert.ok(AI.validateOverview({ land: null, sea: '인천·경기남부앞바다중 남부앞평수구역(5154해구)은 유의파고 0m·풍속 4.3m/s로 잔잔한 바다일 것으로 예상됩니다. 오늘 오후 흐리고 한때 비가 오며 늦은 밤까지 이어질 전망입니다. 해양사고 위험예보 자료가 확인되지 않아 평소 수준으로 단정할 수 없으며, 따라서 대부파출소 관할 해상의 상황 변화에 관심이 요구됩니다.' }, si49({})).errors.includes('shape:sea-no-conclusion'), '대부 e644 — 「따라서」로 시작하지 않는 마지막 문장');
        assert.ok(AI.validateOverview({ land: '명지동근린공원·울림공원은 평소와 달라진 요소가 확인되지 않았습니다. 따라서 명지파출소 관할 연안사고에 평소처럼 관심이 요구됩니다.', sea: '해상은 평소 수준입니다.' }, si49({ land: {} })).errors.includes('shape:land-sentences-2'), '명지 e648 — 2문장');
        assert.deepStrictEqual(errs49({ land: null, sea: '12~24시 전남북부서해앞바다에, 15~24시 서해남부북쪽안쪽먼바다에 풍랑주의보 예비특보가 있어 상황 변화를 살펴야 합니다.' }, si49({ allowed_number_keys: ['12~24|시', '12|시', '15|시', '18|시', '21|시', '24|시'] }), /^number:/), ['number:15~24시'], '영광 e641 — 이을 칸 없는 범위(§11.10.49)');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.87] 누적 오류 E20270103-054848 — 지명 「물결이 강한 포구」(한림) 통과 · 다른 앞 낱말·붙여 쓴 꼴·지어낸 이름은 실패 · AI 어김·결정 대기는 계속 실패', () => {
        const pe = (t, places) => errs49({ land: t, sea: null }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 01-02 06:50 시작 세션 정시 판 글 연안 문단 그대로
        const HL = "자구내포구는 과거 익수 사고 2건이 있었던 곳으로, 풍랑주의보에 방문객이 평소의 2.3배로 예상되어 주의 수준입니다. 금능석물원은 풍랑주의보와 평소의 2.2배 방문객이 예상되어 주의 수준이고, 월령포구도 과거 익수 사고 이력이 있는 곳으로 풍랑주의보 영향의 주의 수준입니다. 바람과 물결이 강한 포구 주변에서는 연안 활동에 유의해야 합니다. 따라서 자구내포구·금능석물원 등 인근 연안에서는 주의가 요구됩니다.";
        assert.deepStrictEqual(pe(HL, ['자구내포구', '금능석물원', '월령포구']), [], '한림 e1098');
        // 반례 — 그대로 막는다
        for (const [t, want] of [['가짜 강한 포구는 살펴야 합니다.', 'place:가짜강한포구'], ['물결이 가짜강한 포구는 살펴야 합니다.', 'place:물결이가짜강한포구'], ['가짜물결이 강한 포구는 살펴야 합니다.', 'place:가짜물결이강한포구'], ['물결이 강한 가짜포구는 살펴야 합니다.', 'place:물결이강한가짜포구'],
            ['물결이 강한포구는 살펴야 합니다.', 'place:물결이강한포구'], ['물결이 강한 가짜 포구는 살펴야 합니다.', 'place:강한가짜포구'], ['물결이 영도 강한 포구는 살펴야 합니다.', 'place:영도강한포구'], ['물결이 강한 서쪽 먼바다는 살펴야 합니다.', 'place:강한서쪽먼바다'],
            // 독립 검토 — 시험이 못 잡던 변이(「물결…」로 시작하는 낱말 · 「물결이」만) · 운영에 없던 꼴
            ['물결가짜 강한 포구는 살펴야 합니다.', 'place:물결가짜강한포구'], ['물결이 다소 강한 포구는 살펴야 합니다.', 'place:다소강한포구'], ['너울이 강한 포구는 살펴야 합니다.', 'place:너울이강한포구']]) assert.deepStrictEqual(pe(t), [want], t);
        // 같은 내보내기의 AI 어김 — 그대로 실패
        const er = (o, x) => AI.validateOverview({ land: null, sea: null, ...o }, si49({ land: {}, ...(x || {}) })).errors;
        assert.ok(er({ land: "월령포구 역시 연안 위험지수 '높음'으로 주의 수준이고 위험구역과 과거 연안사고 1건이 있습니다." }).includes("label:'높음'"), '한림 e1099 — 입력에 없는 지수 등급');
        assert.ok(er({ sea: "해양사고 위험예보만 '주의'인 해역은 확인되지 않았습니다." }).includes("label:'주의'"), '장항 e1115');
        assert.ok(er({ sea: '따라서 효자도항 남동방 0.5해리·남당항 남남서방 3.4해리·영목항 북북동방 2.9해리 해역 인근에서는 경계와 관심이 요구됩니다.' }, { levels: { sea: { 관할: 3 }, land: {} }, name: '관할' }).includes('level-last:관심≠3'), '오천 e1107 — 어느 해역이 어느 단계인지 없이 묶음');
        assert.ok(er({ sea: "해양사고 위험예보(KOMSA 기준)만 '경계'인 해역이 있지만, 따라서 홍원항 남남서방 2.5해리 해역 운항에 경계가 요구됩니다." }).includes('shape:sea-no-conclusion'), '홍원 e1114');
        // 사용자 결정 d18 답 대기 — 대천 e1055
        assert.equal(AI.anaphoraCountOk('세 곳', '확인된 자료에서는 이 ', '가항·나항·다항은 주의 수준입니다.', ['가항', '나항', '다항'], '관할'), false);
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.86] 누적 오류 E20270102-054901 — 지명 「위험구역인 해수욕장」(강릉)·「예상되더라도 해상」(완도) 통과 · 이름다운 앞 낱말·붙여 쓴 꼴은 실패 · AI 어김·결정 대기는 계속 실패', () => {
        const pe = (o, places) => errs49({ land: null, sea: null, ...o }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 01-01 17:05·19:04 시작 판 ChatGPT 글 문단 그대로
        const GN = "염전해변은 위험구역인 해수욕장으로 방문객이 평소의 3.1배로 예상되고, 해안 바람에 따른 소형 보트·레저기구 표류에 유의해야 합니다. 모래시계공원은 사망사고 발생구역이며 과거 연안사고 1건(추락 1건) 이력이 있고, 호린파크(경포대허브농장)도 위험구역으로 방문객이 평소의 2.8배로 예상됩니다. 풍랑주의보가 발효 중이고 해제 예고가 있어 연안 상황 변화에 유의해야 합니다. 따라서 염전해변·모래시계공원·호린파크(경포대허브농장) 인근 연안에서는 주의가 요구됩니다.";
        const WD = "남해서부동쪽먼바다(224해구)는 18시부터 유의파고 2.1m·풍속 12.4m/s로 높아지고 21시부터 낮아지며, 물결이 높고 바람이 강할 것으로 예상됩니다. 거문도 서북서방 7.5해리 해역(214-7해구)은 풍랑주의보 해제 예고가 있고 과거 접촉 2건·충돌 1건이 있었으며, 거문도 서방 9.4해리 해역(214-7해구)은 같은 특보 해제 예고와 과거 충돌 2건이 있습니다. 여서항 서남서방 4.2해리 해역(223-3해구)에도 풍랑주의보 해제 예고가 있고 과거 충돌 2건이 있어, 21시부터 바람이 약해질 것으로 예상되더라도 해상 상황을 살펴야 합니다. 따라서 거문도 서북서방 7.5해리 해역 운항에는 주의가 요구됩니다.";
        assert.deepStrictEqual(pe({ land: GN }, ['염전해변', '모래시계공원', '호린파크(경포대허브농장)']), [], '강릉 e1092');
        assert.deepStrictEqual(pe({ sea: WD }, ['남해서부동쪽먼바다', '거문도 서북서방 7.5해리 해역', '거문도 서방 9.4해리 해역', '여서항 서남서방 4.2해리 해역', '거문도', '여서항']), [], '완도 e1095');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름·다른 꼴은 그대로 막는다
        for (const [t, want] of [['가짜 위험구역인 해수욕장은 살펴야 합니다.', 'place:가짜위험구역인해수욕장'], ['영도 위험구역인 해변은 살펴야 합니다.', 'place:영도위험구역인해변'], ['가짜위험구역인 해수욕장은 살펴야 합니다.', 'place:가짜위험구역인해수욕장'], ['위험구역인해수욕장은 살펴야 합니다.', 'place:위험구역인해수욕장'],
            ['위험구역인 가짜해수욕장은 살펴야 합니다.', 'place:위험구역인가짜해수욕장'], ['위험구역인 가짜 해수욕장은 살펴야 합니다.', 'place:위험구역인가짜해수욕장'], ['다발구역인 해수욕장은 살펴야 합니다.', 'place:다발구역인해수욕장'],
            ['가짜예상되더라도 해상 상황을 살펴야 합니다.', 'place:가짜예상되더라도'], ['가덕되더라도 해상 상황을 살펴야 합니다.', 'place:가덕되더라도'],
            // 독립 검토 — 띄어 쓴 앞 이름 · 운영에 없던 꼴
            ['무의도 예상되더라도 해상 상황을 살펴야 합니다.', 'place:무의도예상되더라도'], ['바람이 약할 것으로 예보되더라도 해상 상황을 살펴야 합니다.', 'place:예보되더라도'], ['상시 위험구역인 해수욕장은 살펴야 합니다.', 'place:상시위험구역인해수욕장'], ['예상되더도 해상 상황을 살펴야 합니다.', 'place:예상되더도']]) assert.deepStrictEqual(pe({ land: t }), [want], t);
        // 같은 내보내기의 AI 어김 — 그대로 실패
        const er = (o, x) => AI.validateOverview({ land: null, sea: null, ...o }, si49({ land: {}, ...(x || {}) })).errors;
        assert.ok(er({ land: "도비도항은 방문객이 평소의 4.1배, 삼길포 선상어시장(삼길포 어시장)은 평소의 3.9배, 삼길포항은 평소의 3.1배로 예상되어 모두 주의 수준입니다. 풍랑주의보와 강풍주의보가 있으며, 도비도항에는 위험구역이 있고 과거 연안사고 11건 중 고립 4건과 익수 4건이 발생했습니다. 왜목해수욕장 등 다른 관할의 지명은 이 분석에 포함하지 않았습니다. 따라서 도비도항·삼길포 선상어시장(삼길포 어시장)·삼길포항 인근 연안에서는 주의가 요구됩니다." }, { allowed_places: ['도비도항', '삼길포항'] }).includes('place:왜목해수욕장'), '대산 e1058 — 다른 파출소(당진) 해수욕장');
        assert.ok(er({ land: "공현진1리해변은 연안 위험지수 '높음'으로 주의 수준이고, 방문객이 평소의 3.7배로 예상됩니다." }).includes("label:'높음'"), '거진 e1059 — 입력에 없는 지수 등급');
        assert.ok(er({ sea: '풍랑주의보와 풍랑경보 예비특보가 있어, 따라서 가진항 동방 4.2해리 해역 운항에 경계가 요구됩니다.' }).includes('shape:sea-no-conclusion'), '거진 e1059');
        assert.ok(er({ land: '풍랑주의보 해제가 예고된 가운데, 따라서 대평포구·섯알오름·용머리해안 인근 연안에서는 주의가 요구됩니다.' }).includes('shape:land-no-conclusion'), '화순 e1074');
        assert.ok(er({ sea: '해당 해역은 바람이 다소 강할 것으로 예상되다가 18시부터 잔잔한 바다일 것으로 예상됩니다.' }).includes('fact:잔잔한 바다'), '거제남부 e1091 — 입력에 없는 서버 판정');
        const H = { haegu_forecasts: [{ haegu: '97해구', where: '전남동부남해앞바다중 동부평수구역', name: '전남동부남해앞바다중 동부평수구역(97해구)', sea_state: '바람이 다소 강할 것으로 예상됩니다' }] };
        assert.ok(er({ sea: "노량항 서방 3.3해리 해역(97-2해구)과 신덕항 북북서방 3.3해리 해역(97-2해구)도 혼잡 예보 '높음'이 이어지는 관심 수준이고, 이들 해역의 바다는 잔잔할 것으로 예상됩니다." }, { sea: H }).includes('forbidden:결론과 다른 단정'), '광양 e1096 — 그 해구 판정이 잔잔이 아님');
        // 사용자 결정 대기 — 「확인된 자료에서는 이 세 곳의」는 문장·구절 첫머리가 아니라 그대로 실패(대천 e1055)
        assert.equal(AI.anaphoraCountOk('세 곳', '확인된 자료에서는 이 ', '가항·나항·다항은 주의 수준입니다.', ['가항', '나항', '다항'], '관할'), false);
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.85] 누적 오류 E20270101-054843 — 위험구역 종류별 수 「연안사고 다발구역 2곳」·셈말 「위 세 곳은」(대천) 통과 · 특성 글에 없는 수·다른 종류·다른 관광지·해상 문단은 실패 · AI 어김은 계속 실패', () => {
        const WT = '위험구역 3곳(사망사고 발생구역 1·연안사고 다발구역 2) · 2020~2024 연안사고 3건(고립 1·기타 1·추락 1)', DT = '위험구역 3곳(사망사고 발생구역 2·연안사고 다발구역 1)';   // risk_spots.json 의 대천 세 관광지 구역 분류 그대로
        const dc = (o) => si49({ name: '대천파출소', allowed_number_keys: ["13|곳", "34|곳", "3|곳"], count_keys: { sea: [], land: [] }, levels: { sea: { 대천파출소: 3 }, land: { 대천파출소: 2, '왕대사(보령)': 2, 분수광장: 2, 대천항: 2 } },
            land: { top: [{ name: '왕대사(보령)', traits: WT }, { name: '분수광장', traits: DT }, { name: '대천항', traits: DT }], constant: ['용두해수욕장'] }, ...(o || {}) });
        const nt = (land, o) => errs49({ land, sea: null }, dc(o), /^number:(?:hangul:.*곳|\d+곳)$/);
        // 12-31 19:04·20:04 시작 판 업스테이지 글 연안 문단 그대로
        const L16 = "왕대사(보령)·분수광장·대천항 등 연안 관광지는 방문객이 평소의 1.8배·1.7배로 늘어날 것으로 예상되고 풍랑주의보가 있어 주의 단계입니다. 왕대사(보령)는 위험구역 3곳 중 연안사고 다발구역 2곳이 있고 2020~2024 연안사고 3건 중 1건이 고립 사고였던 곳입니다. 분수광장과 대천항도 위험구역 3곳이 있고 연안사고 이력이 있어 사람이 많은 날 연안 상황 변화에 유의해야 합니다. 15:11 저조 뒤부터 물이 차오르고 20:57 고조되며, 03:49~20:14 사이 잠기는 바위 13곳이 있어 바위 위 낚시·채취 중 고립에 주의해야 합니다. 따라서 왕대사(보령)·분수광장·대천항 등 인근 연안에서는 주의가 요구됩니다.";
        const L21 = "대천파출소 관할 연안은 오늘 주의 단계이며, 왕대사(보령)·분수광장·대천항이 모두 주의입니다. 왕대사(보령)는 방문객이 평소의 1.8배로 예상되고 위험구역과 2020~2024년 연안사고 이력이 있으며, 분수광장과 대천항은 방문객이 평소의 1.7배로 예상되고 위험구역과 과거 연안사고 이력이 있습니다. 풍랑주의보 발효와 해제 예고가 있어 해제 전까지는 파도와 바람 변화, 방문객 증가에 따른 연안 상황 변화를 살펴야 합니다. 확인된 자료에서는 평소와 달라진 요소가 확인되지 않은 곳도 있지만, 위 세 곳은 방문객 증가와 특보가 겹친 오늘입니다. 따라서 왕대사(보령)·분수광장·대천항 등 인근 연안에서는 주의가 요구됩니다.";
        assert.deepStrictEqual(nt(L16), [], '대천 e1016 「연안사고 다발구역 2곳」');
        assert.deepStrictEqual(nt(L21), [], '대천 e1021 「위 세 곳은」');
        // 종류별 수 — 반례
        for (const [x, want] of [['왕대사(보령)에는 사망사고 발생구역 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)에는 위험구역 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)에는 연안사고 다발구역 5곳이 있습니다.', 'number:5곳'],
            ['대천항에는 연안사고 다발구역 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)와 대천항에는 연안사고 다발구역 2곳이 있습니다.', 'number:2곳'], ['이곳에는 연안사고 다발구역 2곳이 있습니다.', 'number:2곳'],
            // 독립 검토 중1·중2·하1 — 상시 위험 장소에 붙인 수 · 수 뒤에 나온 다른 관광지 · 두 곳을 합친 수
            ['왕대사(보령)는 주의 수준이고 용두해수욕장에는 연안사고 다발구역 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)는 주의 수준이며 연안사고 다발구역 2곳이 있는 대천항도 주의 수준입니다.', 'number:2곳'], ['분수광장과 대천항에는 모두 합쳐 사망사고 발생구역 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)에는 선착장-2곳이 있습니다.', 'number:2곳'],
            ['왕대사(보령)에는 연안사고 다발구역 2곳과 선착장 2곳이 있습니다.', 'number:2곳'], ['왕대사(보령)에는 연안사고 다발구역 12곳이 있습니다.', 'number:12곳']]) assert.deepStrictEqual(nt(x), [want], x);
        assert.deepStrictEqual(errs49({ land: null, sea: '왕대사(보령) 앞에는 연안사고 다발구역 2곳이 있습니다.' }, dc(), /^number:/), ['number:2곳'], '해상 문단');
        assert.deepStrictEqual(nt(L16, { land: { top: [{ name: '왕대사(보령)', traits: DT }] } }), ['number:2곳'], '특성 글의 수가 다르면 실패');
        assert.deepStrictEqual(nt(L16, { land: { top: [{ name: '왕대사(보령)', traits: '기록된 위험구역·연안사고 없음' }] } }), ['number:2곳']);
        assert.deepStrictEqual(errs49({ land: '왕대사(보령)에는 연안사고 다발구역 2곳이 있고 고립 2건이 있었습니다.', sea: null }, dc(), /^number:/), ['number:2건'], '「곳」만');
        assert.deepStrictEqual(nt('왕대사(보령)에는 사망사고 발생구역 1곳이 있습니다.', { land: { top: [{ name: '왕대사(보령)', traits: '위험구역 12곳(사망사고 발생구역 12)' }] } }), ['number:1곳'], '12 의 앞자리 1');
        // 셈말 「위 세 곳」 — 이름 수가 다르거나 첫머리가 아니면 실패
        const nm = ['가항', '나항', '다항'], ac = (w, b, prev) => AI.anaphoraCountOk(w, b, prev, nm, '관할');
        assert.deepStrictEqual([ac('세 곳', '위 ', '가항·나항·다항은 관심 수준입니다.'), ac('두 곳', '위 ', '가항·나항·다항은 관심 수준입니다.'), ac('세 곳', '바위 위 ', '가항·나항·다항은 관심 수준입니다.'), ac('세 곳', '바위 ', '가항·나항·다항은 관심 수준입니다.'), ac('세 곳', '위험구역 ', '가항·나항·다항은 관심 수준입니다.')], [true, false, false, false, false]);
        // 같은 내보내기의 AI 어김 — 그대로 실패
        const sea = (x, o) => AI.validateOverview({ land: null, sea: x }, si49(o || {})).errors;
        assert.ok(sea('남해서부쪽먼바다(223해구)는 물결이 매우 높을 것으로 예상됩니다.', { kma_zones: ['남해서부서쪽먼바다'], allowed_places: ['남해서부서쪽먼바다'] }).includes('place:남해서부쪽먼바다'), '추자 e1041 — 이름에서 한 글자 빠짐');
        assert.ok(sea('오늘 밤 동해남부북쪽 먼바다에 풍랑 예비특보가 있습니다.', { kma_zones: ['동해남부북쪽안쪽먼바다', '동해남부북쪽바깥먼바다'] }).includes('place:동해남부북쪽먼바다'), '울산항 e1009 — 받은 글에 그 이름이 없을 때');
        assert.ok(AI.validateOverview({ land: "화순금모래해변은 연안 위험지수 '높음'으로 주의 수준입니다.", sea: null }, si49({ land: {}, allowed_labels: ["'경계'"] })).errors.includes("label:'높음'"), '화순 e1025 — 입력에 없는 지수 등급');
        assert.ok(sea('문암1리항 동방 0.3해리 해역에는 충돌 2건이 있었던 만큼, 따라서 대진항 북방 4.9해리 해역 운항에 주의가 요구됩니다.').includes('shape:sea-no-conclusion'), '거진 e1048');
        const jj = AI.validateOverview({ land: "김만덕기념관은 연안 위험지수 '다소 높음'이 예상되고 방문객이 평소의 2.2배로 예상돼 주의가 필요하며, 사라봉과 제주항은 연안 위험지수 '다소 높음'이 예상돼 관심 수준입니다. 세 장소 모두 위험구역이 있고, 제주항은 과거 연안사고 4건 중 익수 3건·추락 1건이 발생한 곳입니다. 오늘 밤 풍랑주의보 예비특보가 있어 연안 상황 변화에 유의해야 합니다. 따라서 김만덕기념관 인근 연안에서는 관심이, 사라봉과 제주항 인근 연안에서는 관심이 요구됩니다.", sea: null }, si49({ name: '제주파출소', land: {}, levels: { sea: {}, land: { 제주파출소: 1, 김만덕기념관: 1, 사라봉: 1, 제주항: 1 } } })).errors;
        assert.ok(jj.includes('level:주의>1') && jj.includes('level-max:주의≠1'), '제주 e1018');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.84] 사용자 결정 d13~d16 — 파출소 이름 항구·만·섬 · 「동해 먼바다」 · 「울릉도 연안바다」 · 「동해 쪽 갯바위」 통과 · 조건 밖·앞에 이름이 붙은 꼴은 계속 실패', () => {
        const pe = (t, o) => errs49({ land: null, sea: t }, si49(o || {}), /^place:/);
        // d13 — 그 파출소 글에서만, 자료에 있는 이름만
        for (const [st, n] of [['묵호파출소', '묵호항'], ['진해파출소', '진해만'], ['흑산파출소', '흑산도'], ['죽변파출소', '죽변항'], ['후포파출소', '후포항'], ['포항파출소', '포항항'], ['비응파출소', '비응항'], ['평택파출소', '평택항'], ['다대파출소', '다대포']]) {
            assert.deepStrictEqual(pe(n + ' 앞 해상은 물결이 높습니다.', { name: st }), [], st + ' ' + n);
            assert.deepStrictEqual(pe(n + ' 앞 해상은 물결이 높습니다.', { name: '한림파출소' }), ['place:' + n], '다른 파출소 글의 ' + n);
            assert.deepStrictEqual(pe('가짜 ' + n + ' 앞 해상은 물결이 높습니다.', { name: st }), ['place:가짜' + n], '가짜 ' + n);
        }
        for (const [st, n] of [['마산파출소', '마산만'], ['묵호파출소', '묵호도'], ['대부파출소', '대부항'], ['속초파출소', '속초도'], ['남해파출소', '남해항'], ['명지파출소', '명지항'], ['묵호파출소', '가짜묵호항']]) assert.deepStrictEqual(pe(n + ' 앞 해상은 물결이 높습니다.', { name: st }), ['place:' + n], '자료에 없거나 다른 지역 이름 ' + n);
        // 표의 파출소 이름은 관할 자료에 있고, 이름은 그 파출소 이름 + 항·만·도·포 꼴뿐
        const stNames = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, '../config/coastal_safety/coastguard_stations.geojson'), 'utf8')).features.map((f) => f.properties.name));
        for (const [st, ns] of Object.entries(AI.STATION_PLACES)) { assert.ok(stNames.has(st), st); for (const n of ns) assert.ok(['항', '만', '도', '포'].some((x) => n === st.replace(/(?:파출소|출장소)$/, '') + x), st + ' ' + n); }
        // d14
        for (const [t, z] of [['동해 먼바다', '동해중부안쪽먼바다'], ['서해 먼바다', '서해남부먼바다'], ['남해 먼바다', '남해동부먼바다'], ['동해먼바다', '동해남부먼바다']]) assert.deepStrictEqual(pe('내일 ' + t + '에 바람이 강하겠습니다.', { kma_zones: [z] }), [], t);
        for (const [t, z, w] of [['동해 먼바다', '서해남부먼바다', '동해먼바다'], ['동해 먼바다', '동해중부앞바다', '동해먼바다'], ['가짜 동해 먼바다', '동해중부안쪽먼바다', '가짜동해먼바다'], ['동해 앞바다', '동해중부안쪽먼바다', '동해앞바다']]) assert.deepStrictEqual(pe('내일 ' + t + '에 바람이 강하겠습니다.', { kma_zones: [z] }), ['place:' + w], t + ' / ' + z);
        // d15
        const UL = { name: '울릉파출소', allowed_places: ['울릉도북면연안바다', '울릉도서면연안바다'] };
        assert.deepStrictEqual(pe('울릉도 연안바다에 풍랑주의보가 있습니다.', UL), []);
        assert.deepStrictEqual(pe('울릉도 연안바다에 풍랑주의보가 있습니다.', { name: '울릉파출소', allowed_places: ['울릉도'] }), ['place:울릉도연안바다'], '구역 이름이 없으면 실패');
        assert.deepStrictEqual(pe('울릉도 연안바다에 풍랑주의보가 있습니다.', { name: '울릉파출소', allowed_places: ['울산앞바다중 연안바다'] }), ['place:울릉도연안바다'], '다른 연안바다는 근거가 아님');
        assert.deepStrictEqual(pe('독도 연안바다에 풍랑주의보가 있습니다.', UL), ['place:독도연안바다']);
        assert.ok(pe('가짜 울릉도 연안바다에 풍랑주의보가 있습니다.', UL).includes('place:가짜울릉도연안바다'));
        // d16 — 강동 e1005 운영 글 문장 그대로
        const GD = '다만, 동해 쪽 갯바위와 낚시 시설은 겨울철 너울이 들어오면 상황이 빠르게 바뀔 수 있어 연안 활동에 유의해야 합니다.', E = { kma_zones: ['동해남부먼바다'] };
        assert.deepStrictEqual(pe(GD, E), [], '강동 e1005');
        assert.deepStrictEqual(pe(GD, { allowed_places: ['동해남부북쪽안쪽먼바다'] }), [], '허용 해역 이름으로도');
        assert.deepStrictEqual(pe(GD, { kma_zones: ['울산앞바다'] }), ['place:동해쪽갯바위'], '동해로 시작하는 해역이 없으면 실패');
        assert.deepStrictEqual(pe(GD.replace('동해', '서해'), { kma_zones: ['서해중부앞바다'] }), []);
        for (const t of ['오늘은 동해 쪽 갯바위를', '특히 동해 쪽 갯바위에서는', '관할 동해 쪽 갯바위도', '너울이 있습니다. 동해 쪽 갯바위와']) assert.deepStrictEqual(pe(t + ' 살펴야 합니다.', E), [], t);
        for (const t of ['영도 관할 동해 쪽 갯바위', '영도 특히 동해 쪽 갯바위', '영도 밤 동해 쪽 갯바위', '가짜 오늘 동해 쪽 갯바위', '동해 쪽 갯바위포구', '동해 쪽 갯바위해변']) assert.ok(pe(t + '는 살펴야 합니다.', E).length >= 1, t);
        assert.deepStrictEqual(pe(GD, { allowed_places: ['동해시 전망대'] }), ['place:동해쪽갯바위'], '해역 이름이 아닌 「동해…」는 근거가 아님');
        for (const t of ['가짜 동해 쪽 갯바위', '영도의 동해 쪽 갯바위', '가짜동해 쪽 갯바위', '동해 쪽 가짜 갯바위', '동해 쪽 가짜갯바위', '서쪽 갯바위', '서해 쪽 갯바위', '동해 쪽 해변', '동해 쪽 방파제', '동해안 갯바위']) assert.equal(pe(t + '는 살펴야 합니다.', E).length, 1, t);
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.83] 누적 오류 E20261231-054850 — 지명 「위험구역이 많아 갯바위」 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·「동해안 갯바위」·「서해중바깥먼바다」는 계속 실패', () => {
        const pe = (o, places) => errs49({ land: null, sea: null, ...o }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 12-30 22:20 시작 판 세션 글 문단 그대로 — 축산 e1008
        const CS = "죽도산전망대는 연안 위험지수 '높음'에 방문객이 평소의 1.9배로 예상되는 주의 수준이며, 과거 연안사고 3건(기타 2·추락 1)이 있었던 곳입니다. 축산항은 방문객이 평소의 1.6배, 경정리 백악기 퇴적암 (경북 동해안 국가지질공원)은 평소의 1.5배로 예상되는 주의 수준입니다. 이들 장소는 사망사고 발생구역을 포함한 위험구역이 많아 갯바위와 방파제에서의 연안 활동에 유의해야 합니다. 따라서 죽도산전망대·축산항 등 인근 연안에서는 주의가 요구됩니다.";
        assert.deepStrictEqual(pe({ land: CS }, ['죽도산전망대', '축산항', '경정리 백악기 퇴적암 (경북 동해안 국가지질공원)']), [], '축산 「위험구역이 많아 갯바위와」(e1008)');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름은 그대로 막는다
        for (const [t, want] of [['가짜 많아 갯바위는 살펴야 합니다.', 'place:가짜많아갯바위'], ['영도 많아 갯바위는 살펴야 합니다.', 'place:영도많아갯바위'], ['가짜많아 갯바위는 살펴야 합니다.', 'place:가짜많아갯바위'],
            ['위험구역이 많아 가짜갯바위는 살펴야 합니다.', 'place:위험구역이많아가짜갯바위'], ['위험구역이 많아 가짜 갯바위는 살펴야 합니다.', 'place:많아가짜갯바위'], ['위험구역이 많아갯바위는 살펴야 합니다.', 'place:위험구역이많아갯바위']]) assert.deepStrictEqual(pe({ land: t }), [want], t);
        // 같은 내보내기의 나머지 — 「동해 쪽 갯바위」(e1005)·「동해안 갯바위」(e1006)는 사용자 결정 d16 대기, 「서해중바깥먼바다」(e1007)는 해역 이름 목록에 없는 꼴: 그대로 실패
        assert.deepStrictEqual(pe({ land: '다만, 동해 쪽 갯바위와 낚시 시설은 겨울철 너울이 들어오면 상황이 빠르게 바뀔 수 있어 연안 활동에 유의해야 합니다.' }), ['place:동해쪽갯바위'], '강동 e1005');
        assert.deepStrictEqual(pe({ land: '다만, 동해안 갯바위는 물결이 갑자기 높아지면 미끄러지거나 휩쓸릴 수 있어 연안 활동에 유의해야 합니다.' }), ['place:동해안갯바위'], '강동 e1006');
        assert.deepStrictEqual(pe({ sea: '내일 새벽부터 서해중바깥먼바다 등에서 바람과 물결이 강해질 수 있고, 내일부터 그 밖의 해상도 거칠어질 전망입니다.' }, ['서해중부바깥먼바다']), ['place:서해중바깥먼바다'], '비응 e1007');
        assert.equal(AI.KMA_ZONE_NAMES.includes('서해중바깥먼바다'), false, '기상청 해역 이름 목록에 없음');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.82] 누적 오류 E20261229-054857 — 지명 「물살이 센 해협」·「항구라 방파제」·「여객선도」·「조업선도」 통과 · 이름다운 앞 낱말·붙여 쓴 꼴·연안 2문장은 계속 실패', () => {
        const pe = (o, places) => errs49({ land: null, sea: null, ...o }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 12-28 07:30 판(06:50 시작) 세션 글 문단 그대로 — 대명 e986 · 대산 e987 · 오천 e988 · 새만금 e989 · 고창 e990 · 추자 e991(「물결 속 갯바위」는 v42 가 이미 고침)
        assert.deepStrictEqual(pe({ land: "대명파출소 관할 관광지에서는 평소와 달라진 요소가 확인되지 않았습니다. 다만, 강화 초지진·김포 대명항·강화 덕진진 등은 늘 연안사고 위험이 있는 상시 위험 장소입니다. 물살이 센 해협과 갯벌이 맞닿은 곳이라 물때에 따라 연안 활동에 유의해야 합니다. 따라서 대명파출소 관할 연안사고에 평소처럼 관심이 요구됩니다." }, ['강화 초지진', '김포 대명항', '강화 덕진진', '대명파출소']), [], '대명 「물살이 센 해협과」(e986)');
        assert.deepStrictEqual(pe({ land: "삼길포항은 연안 위험지수 '다소 높음'이 예상되어 관심 수준입니다. 이곳은 사망사고 발생구역과 연안사고 다발구역이 있는 항구라 방파제와 선착장 주변 연안 활동에 유의해야 합니다. 바람이 강한 날에는 낚시객의 미끄러짐도 살펴야 합니다. 따라서 삼길포항 인근 연안에서는 관심이 요구됩니다." }, ['삼길포항']), [], '대산 「항구라 방파제와」(e987)');
        assert.deepStrictEqual(pe({ land: "오천항은 연안 위험지수 '다소 높음'이 예상되어 관심 수준입니다. 이곳은 과거 연안사고 7건 중 4건이 익수 사고였고 사망사고 발생구역이 있는 항구라 방파제와 선착장 주변 연안 활동에 유의해야 합니다. 겨울철 낚시객이 찾는 곳이라 미끄러짐도 살펴야 합니다. 따라서 오천항 인근 연안에서는 관심이 요구됩니다." }, ['오천항']), [], '오천 「항구라 방파제와」(e988)');
        assert.deepStrictEqual(pe({ sea: "새만금파출소 관할 해역에서는 확인된 자료로 위험이 높아진 해역이 확인되지 않았습니다. 기상청 전망으로는 풍랑특보가 발효된 서해안쪽먼바다에 오늘까지 바람이 매우 강하고 물결이 매우 높게 일 것으로 예상되어, 섬을 오가는 유람선과 여객선도 바깥 바다 기상 변화를 살펴야 합니다. 따라서 출항 전 기상청 특보·예보를 직접 확인하는 데 관심이 요구됩니다." }, ['새만금파출소', '서해안쪽먼바다']), [], '새만금 「유람선과 여객선도」(e989)');
        assert.deepStrictEqual(pe({ sea: "고창파출소 관할 해역에서는 확인된 자료로 위험이 높아진 해역이 확인되지 않았습니다. 기상청 전망으로는 풍랑특보가 발효된 서해안쪽먼바다에 오늘까지 바람이 매우 강하고 물결이 매우 높게 일 것으로 예상되어, 연안 조업선도 바깥 바다 쪽 기상 변화를 살펴야 합니다. 따라서 출항 전 기상청 특보·예보를 직접 확인하는 데 관심이 요구됩니다." }, ['고창파출소', '서해안쪽먼바다']), [], '고창 「연안 조업선도」(e990)');
        assert.deepStrictEqual(pe({ land: "추자도와 추자도 등대는 풍랑주의보가 발효 중이라 주의 수준입니다. 추자도는 과거 고립·추락 사고가 있었고, 추자도 등대는 과거 익수 사고가 있었던 곳이라 높은 물결 속 갯바위 연안 활동에 유의해야 합니다. 풍랑주의보는 08:00 해제 예고가 있지만 그 전까지는 해안으로 밀려드는 물결을 살펴야 합니다. 따라서 추자도·추자도 등대 인근 연안에서는 주의가 요구됩니다." }, ['추자도', '추자도 등대']), [], '추자 「높은 물결 속 갯바위」(e991)');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름은 그대로 막는다
        for (const [t, want] of [['가짜 센 해협과 갯벌은 살펴야 합니다.', 'place:가짜센해협'], ['영도 센 해협과 갯벌은 살펴야 합니다.', 'place:영도센해협'], ['가짜센 해협과 갯벌은 살펴야 합니다.', 'place:가짜센해협'], ['물살이 센 가짜해협은 살펴야 합니다.', 'place:물살이센가짜해협'],
            ['가짜 항구라 방파제와 선착장은 살펴야 합니다.', 'place:가짜항구라방파제'], ['영도 항구라 방파제와 선착장은 살펴야 합니다.', 'place:영도항구라방파제'], ['가짜항구라 방파제와 선착장은 살펴야 합니다.', 'place:가짜항구라방파제'], ['있는 항구라 가짜방파제는 살펴야 합니다.', 'place:항구라가짜방파제'],
            ['가짜여객선도 바깥 바다 기상을 살펴야 합니다.', 'place:가짜여객선도'], ['가짜조업선도 바깥 바다 기상을 살펴야 합니다.', 'place:가짜조업선도'], ['여객선도는 바깥 바다 기상을 살펴야 합니다.', 'place:여객선도'], ['조업선도 등대는 살펴야 합니다.', 'place:조업선도'],
            ['거문도 여객선도 앞 해상은 살펴야 합니다.', 'place:거문도여객선도'], ['가짜 여객선도 바깥 바다는 살펴야 합니다.', 'place:가짜여객선도'], ['조업선도 북방 해상은 살펴야 합니다.', 'place:조업선도'], ['가짜선도 바깥 바다는 살펴야 합니다.', 'place:가짜선도']]) assert.deepStrictEqual(pe({ land: t }).slice(0, 1), [want], t);
        assert.ok(pe({ land: '가덕도가 항구라 방파제는 살펴야 합니다.' }).some((e) => /항구라방파제$/.test(e)), '앞 낱말이 「가」로 끝나도 「항구라」는 그대로 검사');
        // 같은 내보내기의 AI 어김 — 연안 분석 2문장(백령 e992 등 ChatGPT 11건)은 그대로 실패
        for (const t of ["사곶해변은 연안 위험지수 '다소 높음'이 예상되어 관심 수준이며, 연안사고 위험구역이 있습니다. 따라서 사곶해변 인근 연안에서는 관심이 요구됩니다.", "명지동근린공원·울림공원은 확인된 자료에서 평소와 달라진 요소가 확인되지 않았습니다. 따라서 명지파출소 관할 연안에는 평소처럼 관심이 요구됩니다."]) assert.ok(AI.validateOverview({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {} })).errors.includes('shape:land-sentences-2'), t);
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.81] 누적 오류 E20261228-054840 · 결정 d11 — 「남쪽 해구」 통과 · 지명 「바람이 강한 해변」·「강한 바람 속 방파제」·「다소 높아 갯바위」 등 · 셈말 「위험구역으로 두 곳 모두」 통과 · 반례·AI 가 어긴 꼴은 계속 실패', () => {
        const pe = (t, o) => errs49({ land: null, sea: t }, si49(o || {}), /^place:/);
        const AP = ["송도해수욕장", "신항", "한림공원", "분옥담과 선녀탕", "옥돌해수욕장", "용두해수욕장", "후포항", "백석항", "직산항", "남해서부서쪽먼바다", "남해서부동쪽먼바다", "봉래시장", "동명항", "거제시동부앞바다", "동해앞바다"];
        // 세션·ChatGPT 운영 글의 그 문장 그대로(12-13 22:20 ~ 12-27 22:20 판)
        for (const [who, t] of [
            ["e683 하늘바다", "다만, 바람이 다소 강한 해구가 있어 소형 선박은 바람 변화를 살펴야 합니다."],
            ["e688 여호", "물결은 낮지만 바람이 다소 강한 해구가 있어 작은 배는 바람 변화를 살펴야 합니다."],
            ["e687 회진", "안쪽 바다는 잔잔해도 바깥쪽 해구는 물결이 다소 높아 해상 상황 변화를 살펴야 합니다."],
            ["e935 녹동", "해양사고 위험예보(KOMSA 기준)만 '경계'인 해역이 있어 바람이 강한 해구 쪽 변화는 살펴야 합니다."],
            ["e775 백령", "다만, 바람이 다소 강한 먼바다와 맞닿은 섬 해역이라 출항 전에 바람 흐름을 살펴야 합니다."],
            ["e719 대천", "바람이 강한 해변에서는 소형 보트·레저기구 표류에 유의해야 합니다."],
            ["e961 호미곶", "바람이 강한 갯바위와 방파제 주변에서는 연안 활동에 유의해야 합니다."],
            ["e962 구룡포", "바람이 강한 해수욕장 주변에서는 소형 보트·레저기구 표류에 유의해야 합니다."],
            ["e714 백령", "이들 장소는 연안사고 위험구역이 있는 해수욕장이라 바람이 강한 날 해변의 연안 활동도 살펴야 합니다."],
            ["e812 한림", "한림공원도 연안 위험지수 '다소 높음'이 예상되는 관심 수준이라, 바람이 다소 강한 날 해변의 연안 활동에 유의해야 합니다."],
            ["e919 신진", "풍랑주의보는 12월 28일 3~6시 해제가 예고되어 그때까지 강한 바람 속 방파제와 갯바위 연안 활동에 유의해야 합니다."],
            ["e779 영도", "충무동 새벽시장 주변은 과거 연안사고 13건 중 12건이 익수 사고였고, 영도봉래시장 / 봉래시장도 익수 5건 등 7건의 이력이 있어 높은 물결 속 부두 가장자리 연안 활동에 유의해야 합니다."],
            ["e925 서귀포", "너울과 높은 물결 속 갯바위와 방파제 연안 활동에 유의해야 합니다."],
            ["e924 제주", "풍랑주의보는 12월 28일 오후 해제가 예고되어 그때까지 높은 물결 속 해안도로와 방파제 연안 활동을 살펴야 합니다."],
            ["e922 묵호", "동해앞바다는 내일까지 너울로 높은 물결이 해안도로와 방파제를 넘을 수 있다는 기상 전망이 있어 연안 활동에 유의해야 합니다."],
            ["e882 제주", "높은 물결이 해안으로 밀려들 것으로 보여 해안도로와 포구의 연안 활동에 유의해야 합니다."],
            ["e791 거제남부", "관할 내 잠기는 바위(간출암)가 02:02부터 18:07 사이에 물에 잠기고 앞바다 물결이 다소 높아 갯바위 낚시 중 고립과 파도에 유의해야 합니다."],
            ["e793 속초", "앞바다 물결이 다소 높아 포구 방파제와 바위 해안의 연안 활동에 유의해야 합니다."],
            ["e799 제주", "풍랑주의보 해제 예고가 있지만 오늘 오후 바람이 강하고 물결이 높아 해변의 연안 활동과 표류에 유의해야 합니다."],
            ["e880 포항", "풍랑경보와 강풍주의보가 겹쳐 부두와 해안 산책로의 연안 활동에 유의해야 합니다."],
            ["e698 영도", "영도봉래시장 / 봉래시장과 부산공동어시장은 풍랑주의보가 발효 중이어서 주의 수준이고, 과거 연안사고가 대부분 익수였던 부두 주변입니다."],
            ["e711 마검포", "겨울 해변은 찾는 사람이 적지만 물때에 따라 갯벌 상황이 바뀌는 점은 살펴야 합니다."],
            ["e809 진하", "겨울 해변 산책과 갯바위 낚시 같은 연안 활동 중에는 밀려드는 파도를 살펴야 합니다."],
            ["e697 성산", "마지막 포구는 과거 연안사고 6건 가운데 익수가 4건이었던 곳이고, 이들 장소에는 연안사고 위험구역이 여럿 있어 높은 물결이 밀려오는 동안 연안 활동에 유의해야 합니다."],
            ["e783 화순", "사계해안·용머리해안 등은 평소와 달라진 요소가 확인되지 않았지만, 바람이 강한 밤사이에는 해안 갯바위도 살펴야 합니다."],
            ["e801 속초", "영금정·동명항 등 상시 위험 장소에서도 앞바다 물결이 다소 높아 연안 활동에 유의해야 합니다."],
            ["e806 영일만", "해변 산책이나 갯바위 주변의 연안 활동에 유의해야 합니다."],
            ["e765 변산", "물이 차오르는 시간대에 해식 절벽 아래 갯바위로 들어가는 연안 활동은 고립에 유의해야 합니다."],
            ["e766 사천", "바다를 보러 해안으로 사람이 몰리는 낮 시간에는 다리 아래 갯바위와 선착장 주변 연안 활동에 유의해야 합니다."],
            ["e810 거진", "다만, 기상청은 오늘 밤부터 내일 새벽 사이 강한 바람이 부는 곳이 있겠다고 전망해 밤사이 해변의 연안 활동에 유의해야 합니다."],
            ["e792 사천", "관할 내 잠기는 바위(간출암)가 00:48부터 16:47 사이에 물에 잠기고 18:43 고조를 향해 물이 차오르므로 저녁 무렵 방파제와 바위 위 연안 활동에 유의해야 합니다."],
            ["e717 신항", "신항을 드나드는 대형 선박과 소형 선박이 함께 다니는 해역이라 통항 흐름을 살펴야 합니다."],
            ["e764 후포", "풍랑주의보 예비특보가 있고, 06~24시에는 후포항 남방 1.1해리 해역과 백석항 동방 2.0해리 해역에서 물결이 매우 높아질 것으로 예상되며, 직산항 남동방 2.0해리 해역도 해상 위험이 이어질 것으로 예상됩니다."],
            ["e778 완도", "남해서부동쪽먼바다(224해구)는 오늘 밤부터 유의파고 1.8m·풍속 13.4m/s로 높아졌다가 12시부터 낮아질 것으로 예상되며, 기상청도 남해서부서쪽먼바다에 내일까지 바람이 매우 강하고 물결이 매우 높을 것으로 전망했습니다."],
            ["e981 남항", "부산 송도해수욕장·부산 암남공원 등 주변 장소를 찾는 사람도 연안 활동에 유의해야 합니다."],
            ["e710 구룡포", "남쪽 해구의 높은 물결은 오늘 밤에 이어지다가 0시부터 낮아질 것으로 예상됩니다."],
        ]) assert.deepStrictEqual(pe(t, { allowed_places: AP }), [], who);
        for (const d of ['동쪽', '서쪽', '북쪽']) assert.deepStrictEqual(pe(d + ' 해구로 갈수록 물결이 높아지는 흐름입니다.'), [], d + ' 해구(d11)');
        // 네 낱말 이상 허용 이름 — 서귀포 e749(위험구역 장소 이름 그대로). 허용 이름이 아니면 그대로 실패
        const SG = "지귀도·태흥2리 포구 서쪽 갯바위 등은 평소와 같은 수준이지만, 내일 오후부터 바람이 강해질 것이라는 기상 전망이 있어 갯바위의 연안 활동에 유의해야 합니다.";
        assert.deepStrictEqual(pe(SG, { allowed_places: ['지귀도', '태흥2리 포구 서쪽 갯바위'] }), [], '서귀포 e749');
        assert.ok(pe('가짜태흥2리 포구 서쪽 갯바위는 살펴야 합니다.', { allowed_places: ['태흥2리 포구 서쪽 갯바위'] }).includes('place:서쪽갯바위'), '네 낱말 이름 앞에 글자를 붙인 꼴');
        for (const t of ['오늘은 남쪽 해구로 갈수록 높습니다.', '밤사이 해변은 살펴야 합니다.', '공원의 전망대 아래 갯바위는 살펴야 합니다.']) assert.deepStrictEqual(pe(t), [], t);
        assert.ok(pe(SG, { allowed_places: ['지귀도'] }).includes('place:서쪽갯바위'), '허용 이름이 아니면 실패');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름·결정에 없는 꼴
        for (const [t, want] of [
            ["강한 해변에서는 유의해야 합니다.", "place:강한해변"],
            ["가짜 강한 해변에서는 유의해야 합니다.", "place:가짜강한해변"],
            ["영도 다소 강한 해구가 있습니다.", "place:다소강한해구"],
            ["바람이 가짜강한 해변에서는 유의해야 합니다.", "place:바람이가짜강한해변"],
            ["바람이 강한 가짜해변에서는 유의해야 합니다.", "place:바람이강한가짜해변"],
            ["바람이 강한 가짜 해변에서는 유의해야 합니다.", "place:강한가짜해변"],
            ["가짜 강한 날 해변의 활동은 살펴야 합니다.", "place:강한날해변"],
            ["가짜 물결 속 방파제는 살펴야 합니다.", "place:물결속방파제"],
            ["가짜 강한 바람 속 방파제는 살펴야 합니다.", "place:바람속방파제"],
            ["숲 속 방파제는 살펴야 합니다.", "place:숲속방파제"],
            ["가짜 물결 속 해안도로와 공원은 살펴야 합니다.", "place:물결속해안도"],
            ["강한 바람 속 가짜방파제는 살펴야 합니다.", "place:바람속가짜방파제"],
            ["가짜높아 갯바위는 살펴야 합니다.", "place:가짜높아갯바위"],
            ["가짜겹쳐 부두는 살펴야 합니다.", "place:가짜겹쳐부두"],
            ["가짜익수였던 부두는 살펴야 합니다.", "place:가짜익수였던부두"],
            ["가짜 겨울 해변은 살펴야 합니다.", "place:가짜겨울해변"],
            ["영도 마지막 포구는 살펴야 합니다.", "place:영도마지막포구"],
            ["영도 해안 갯바위는 살펴야 합니다.", "place:영도해안갯바위"],
            ["가짜해안 갯바위는 살펴야 합니다.", "place:가짜해안갯바위"],
            ["가짜 절벽 아래 갯바위는 살펴야 합니다.", "place:절벽아래갯바위"],
            ["가짜 해식 절벽 아래 갯바위는 살펴야 합니다.", "place:절벽아래갯바위"],
            ["콰이강의 다리 아래 갯바위는 살펴야 합니다.", "place:다리아래갯바위"],
            ["가짜 밤사이 해변은 살펴야 합니다.", "place:가짜밤사이해변"],
            ["가짜 저녁 무렵 방파제는 살펴야 합니다.", "place:저녁무렵방파제"],
            ["가짜 무렵 방파제는 살펴야 합니다.", "place:가짜무렵방파제"],
            ["가짜해역이라 통항 흐름을 살펴야 합니다.", "place:가짜해역이라통항"],
            ["가짜사람도 해상 활동에 유의해야 합니다.", "place:가짜사람도"],
            ...['영도의', '대구면', '여수 인근', '가짜(부산)', '104해구'].map((x) => [x + ' 남쪽 해구는 높습니다.', 'place:남쪽해구']),
            ["영일만 다리 아래 갯바위는 살펴야 합니다.", "place:다리아래갯바위"], ["콰이강(저도) 다리 아래 갯바위는 살펴야 합니다.", "place:다리아래갯바위"], ["콰이강의 해식 절벽 아래 갯바위는 살펴야 합니다.", "place:절벽아래갯바위"], ["해식 절벽 가짜 갯바위는 살펴야 합니다.", "place:절벽가짜갯바위"], ["잔잔해도 바깥쪽 먼바다는 높습니다.", "place:잔잔해도바깥쪽먼바다"], ["사람도에서는 유의합니다.", "place:사람도"],
            ["가짜 남쪽 해구로 갈수록 높습니다.", "place:가짜남쪽해구"],
            ["남동쪽 해구로 갈수록 높습니다.", "place:남동쪽해구"],
            ["남쪽 가짜해구로 갈수록 높습니다.", "place:남쪽가짜해구"],
            ["남쪽 먼바다는 높습니다.", "place:남쪽먼바다"],
            ["남쪽 앞바다는 높습니다.", "place:남쪽앞바다"],
            ["가짜 잔잔해도 바깥쪽 해구는 높습니다.", "place:잔잔해도바깥쪽해구"],
            ["서쪽 갯바위는 살펴야 합니다.", "place:서쪽갯바위"],
            ["물결이 주상절리 갯바위로 밀려듭니다.", "place:물결이주상절리갯바위"],
            ["터미널 부두에서는 살펴야 합니다.", "place:터미널부두"],
            ["몽돌해변 쪽은 바람이 강합니다.", "place:몽돌해변"],
        ]) assert.ok(pe(t).includes(want), t + ' → ' + JSON.stringify(pe(t)));
        // 셈말 「…으로 두 곳 모두」 — 울릉 e685·제주 e788·화순 e785 문단 그대로
        const he = (land, names) => errs49({ land, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, count_keys: { land: [], sea: [] }, levels: { sea: {}, land: Object.fromEntries(names.map((n) => [n, 2])) } }), /^number:hangul/);
        assert.deepStrictEqual(he("독도전망대 케이블카는 위험구역이 있고 과거 연안사고 1건(추락)이 발생한 곳으로, 풍랑주의보 발효와 풍랑경보 예비특보가 있어 주의 수준입니다. 내수전일출전망대는 위험구역과 과거 고립 사고 1건이 있으며, 도동등대(행남등대)는 위험구역으로 두 곳 모두 주의 수준입니다. 동해안에는 당분간 너울에 의한 높은 물결이 밀려올 수 있어 연안 상황 변화를 살펴야 합니다. 따라서 독도전망대 케이블카·내수전일출전망대·도동등대(행남등대) 인근 연안에서는 주의가 요구됩니다.", ["독도전망대 케이블카", "내수전일출전망대", "도동등대(행남등대)"]), [], '울릉 e685');
        assert.deepStrictEqual(he("세화해변은 위험구역이 있고 과거 연안사고 11건 중 표류 6건이 발생한 곳으로, 풍랑주의보가 발효돼 주의 수준입니다. 평대해변은 과거 연안사고 3건이 모두 표류 사고였고, 월정리해변(월정리해수욕장)은 과거 연안사고 12건 중 표류 9건으로 두 곳 모두 풍랑주의보에 따른 주의 수준입니다. 풍랑주의보는 오늘 17:00 해제가 예고돼 있어 해제 직후 출항이 이어질 수 있는 시간대에도 연안 상황 변화에 유의해야 합니다. 따라서 세화해변·평대해변·월정리해변(월정리해수욕장) 인근 연안에서는 주의가 요구됩니다.", ["세화해변", "평대해변", "월정리해변(월정리해수욕장)"]), [], '제주 e788');
        assert.deepStrictEqual(he("섯알오름은 연안 위험구역과 과거 연안사고 이력이 있고, 하모해변은 해안 바람 12m/s가 예상돼 소형 보트·레저기구 표류에 유의해야 하며, 송악산도 위험구역으로 세 곳 모두 주의 수준입니다. 풍랑주의보 해제 예고가 있어 연안 상황 변화에 유의해야 합니다. 따라서 섯알오름·하모해변·송악산 인근 연안에서는 주의가 요구됩니다.", ["섯알오름", "하모해변", "송악산"]), [], '화순 e785');
        const AB = ['가해변', '나해변'];
        for (const t of ['가해변은 넓고 나해변은 위험구역으로 세 곳 모두 주의 수준입니다.', '가해변과 나해변은 해안으로 두 곳에 너울이 옵니다.', '가해변과 나해변에서는 사고가 부두 쪽으로 두 곳 모두 몰렸습니다.', '가해변과 나해변은 주의, 나머지 위험구역으로 두 곳 모두 관심입니다.', '가해변과 나해변은 위험구역으로 두 곳의 방파제가 있습니다.', '가해변과 나해변은 위험구역으로 두 곳 모두가짜입니다.', '가해변과 나해변은 위험구역 두 곳 모두 넓습니다.', '가해변은 위험구역으로 두 곳 모두 주의 수준입니다.']) assert.equal(he(t, AB).length, 1, t);
        // 같은 내보내기의 AI 어김 — 이름 셋 중 일부를 센 꼴(낙산 e709 「해수욕장 두 곳은」 · 고창 e829 「이 중 한 곳은」 — 결정 d12 「막기」와 같은 종류)
        assert.deepStrictEqual(he("물치해수욕장, 정암해수욕장, 대포항은 풍랑주의보 해제 뒤 관심 수준이며, 모두 위험구역이 포함되어 있습니다. 물치해수욕장에는 과거 연안사고 5건, 정암해수욕장에는 4건, 대포항에는 3건이 있었고 해수욕장 두 곳은 연안 활동에 유의해야 합니다. 오늘 20:00 풍랑주의보가 해제된 뒤 연안 상황의 변화를 살펴야 합니다. 따라서 물치해수욕장, 정암해수욕장, 대포항 인근 연안에서는 관심이 요구됩니다.", ["물치해수욕장", "정암해수욕장", "대포항"]), ['number:hangul:두 곳'], '낙산 e709');
        assert.deepStrictEqual(he("동호해수욕장, 고창갯벌 (전북 서해안 국가지질공원), 상하농원 등 관할 관광지에서는 방문객이 평소의 2.6배·2.2배·2배로 예상되고 풍랑주의보 발효와 해제 예고, 강풍주의보 발효가 있어 주의 수준입니다. 이 중 한 곳은 해안 바람 16m/s로 소형 보트·레저기구 표류에 유의해야 하고, 2020~2024년 연안사고 2건 중 고립 1건이 있었습니다. 위험구역과 해안 관광지의 혼잡에 유의하며, 특보 해제 예고 뒤에는 상황 변화를 살펴야 합니다. 따라서 동호해수욕장·고창갯벌 (전북 서해안 국가지질공원)·상하농원 등 인근 연안에서는 주의가 요구됩니다.", ["동호해수욕장", "고창갯벌 (전북 서해안 국가지질공원)", "상하농원"]), ['number:hangul:한 곳'], '고창 e829');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.80] 누적 오류 E20261213-125803 · 결정 d10 — 「북부앞바다」가 있으면 「북쪽 앞바다」 · 지명 「시간대 부두」·「저녁 시간대 방파제」·「해 질 무렵 갯바위」 통과 · 반례·AI 가 어긴 꼴은 계속 실패', () => {
        const lp = (t, o) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, ...(o || {}) }), /^place:/);
        // 결정 d10(2026-12-12 「맞다 — 허용」) — 제주 e665 글 그대로(12-11 17:30 판) + 남부·동부·서부도 같은 방식
        const KJ = { allowed_places: ['도두항'], kma_zones: ['제주도북부앞바다', '제주도동부앞바다'] };
        assert.deepStrictEqual(lp('도두항은 관심 수준입니다. 북쪽 앞바다 물결이 다소 높을 것으로 예상되어 해안 절벽과 방파제 주변 연안 활동에 유의해야 합니다. 따라서 도두항 인근 연안에서는 관심이 요구됩니다.', KJ), [], '제주 e665 「북쪽 앞바다」(d10)');
        assert.deepStrictEqual(lp('동쪽 앞바다 물결이 높습니다.', KJ), [], '「동부앞바다」 → 「동쪽 앞바다」');
        for (const [t, o, want] of [['남쪽 앞바다 물결이 높습니다.', KJ, 'place:남쪽앞바다'], ['서쪽 앞바다 물결이 높습니다.', KJ, 'place:서쪽앞바다'], ['가짜 북쪽 앞바다 물결이 높습니다.', KJ, 'place:가짜북쪽앞바다'],
            ['북쪽 바깥 앞바다 물결이 높습니다.', KJ, 'place:북쪽바깥앞바다'], ['북동쪽 앞바다 물결이 높습니다.', KJ, 'place:북동쪽앞바다'], ['북쪽 먼바다 물결이 높습니다.', KJ, 'place:북쪽먼바다'],
            ['북쪽 앞바다 물결이 높습니다.', { kma_zones: ['충남북부앞바다중 평수구역'] }, 'place:북쪽앞바다'], ['북쪽 앞바다 물결이 높습니다.', { allowed_places: ['제주도북부앞바다'] }, 'place:북쪽앞바다'], ['북쪽 앞바다 물결이 높습니다.', {}, 'place:북쪽앞바다'], ['동쪽 앞바다 물결이 높습니다.', { kma_zones: ['남동부앞바다'] }, 'place:동쪽앞바다']]) assert.deepStrictEqual(lp(t, o).slice(0, 1), [want], t + ' ' + JSON.stringify(o));
        // 12-12 17:30 판(16:50 시작) 세션 글 그대로 — 영도 e672 · 비응 e671 · 하늘바다 e670 · 축산 e676 · 성산 e678
        assert.deepStrictEqual(lp('부산 자갈치시장은 방문객 변화는 없지만 과거 익수 사고가 잦았던 곳입니다. 이들 장소 주변에는 사망사고 발생구역이 있어 어두워지는 시간대 부두와 물양장 주변 연안 활동에 유의해야 합니다. 따라서 부산 자갈치시장 인근 연안에서는 주의가 요구됩니다.', { allowed_places: ['부산 자갈치시장'] }), [], '영도 「어두워지는 시간대 부두」(e672)');
        assert.deepStrictEqual(lp('새만금 비응공원은 관심 수준입니다. 이곳은 과거 익수와 추락 사고가 잦았던 곳이어서 어두워지는 저녁 시간대 방파제 주변 연안 활동에 유의해야 합니다. 따라서 새만금 비응공원 인근 연안에서는 관심이 요구됩니다.', { allowed_places: ['새만금 비응공원'] }), [], '비응 「저녁 시간대 방파제」(e671)');
        assert.deepStrictEqual(lp('왕산마리나는 주의 수준입니다. 이들 장소는 과거 고립과 익수 사고가 이어졌던 곳이어서 해 질 무렵 갯바위와 해변의 연안 활동에 유의해야 합니다. 따라서 왕산마리나 인근 연안에서는 주의가 요구됩니다.', { allowed_places: ['왕산마리나'] }), [], '하늘바다 「해 질 무렵 갯바위」(e670)');
        // 축산 e676·성산 e678 「남쪽 해구로 갈수록」 — §11.10.66 「서쪽 해구」(AI 어김)와 같은 꼴이라 고치지 않고 사용자 결정으로 올림 → 이때는 막았고, §11.10.81 결정 d11 「맞다 — 허용」으로 통과
        const sp = (t) => errs49({ land: null, sea: t }, si49({}), /^place:/);
        assert.deepStrictEqual(sp('혼잡 예보와 해양사고 위험예보에서도 평소와 달라진 요소는 확인되지 않았습니다. 남쪽 해구로 갈수록 바람이 조금 강해지는 흐름이고, 내일 오전까지 물결이 높게 인다는 기상 전망이 있어 변화를 살펴야 합니다.'), [], '축산 「남쪽 해구로」(e676 — 결정 d11)');
        assert.deepStrictEqual(sp('남쪽 해구로 갈수록 물결이 높아지는 흐름입니다.'), [], '성산 「남쪽 해구로」(e678 — 결정 d11)');
        assert.deepStrictEqual(lp('질 무렵 갯바위는 살펴야 합니다.'), [], '「해」 없는 「질 무렵 갯바위」(설계 — 그 앞이 없을 때)');
        assert.deepStrictEqual(lp('아침 시간대 부두는 살펴야 합니다.'), [], '「아침 시간대 부두」');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름·결정에 없는 꼴은 그대로 막는다
        for (const [t, want] of [['해 질 영도 갯바위는 살펴야 합니다.', 'place:질영도갯바위'], ['가짜 해 질 무렵 갯바위는 살펴야 합니다.', 'place:질무렵갯바위'], ['영도 해 질 무렵 갯바위는 살펴야 합니다.', 'place:질무렵갯바위'], ['가짜 질 무렵 갯바위는 살펴야 합니다.', 'place:질무렵갯바위'], ['가짜해 질 무렵 갯바위는 살펴야 합니다.', 'place:질무렵갯바위'],
            ['해 질 무렵 가짜갯바위는 살펴야 합니다.', 'place:질무렵가짜갯바위'], ['해 뜰 무렵 갯바위는 살펴야 합니다.', 'place:뜰무렵갯바위'],
            ['가짜 시간대 부두는 살펴야 합니다.', 'place:가짜시간대부두'], ['가짜시간대 부두는 살펴야 합니다.', 'place:가짜시간대부두'], ['가짜 저녁 시간대 방파제는 살펴야 합니다.', 'place:저녁시간대방파제'], ['영도 저녁 시간대 방파제는 살펴야 합니다.', 'place:저녁시간대방파제'], ['저녁 시간대 가짜방파제는 살펴야 합니다.', 'place:저녁시간대가짜방파제'],
            ['남쪽 먼바다는 물결이 높습니다.', 'place:남쪽먼바다']]) assert.deepStrictEqual(lp(t).slice(0, 1), [want], t);
        // 같은 내보내기의 AI 어김 — 그대로 실패: 해구 없이 「잔잔할 것」 단정(장승포 e673·고성 e674·추자 e677·남항 e669) · 「나머지 두 곳」(대부 e679 — 사용자 결정 대기)
        for (const t of ['장승포파출소 관할 관광지에서는 평소와 달라진 요소가 확인되지 않았습니다. 앞바다는 잔잔할 것으로 예상되고 해안 바람도 강하지 않을 것으로 예상됩니다. 따라서 장승포파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.',
            '고성파출소 관할 관광지에서는 평소와 달라진 요소가 확인되지 않았습니다. 앞바다는 잔잔할 것으로 예상됩니다. 따라서 고성파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.',
            '추자파출소 관할 관광지에서는 평소와 달라진 요소가 확인되지 않았습니다. 주변 바다는 잔잔할 것으로 예상됩니다. 따라서 추자파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.']) assert.ok(AI.validateOverview({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {} })).errors.includes('forbidden:결론과 다른 단정'), t);
        assert.ok(AI.validateOverview({ land: null, sea: "해양사고 위험예보(KOMSA 기준)만 '주의'인 해역이 있으며, 바다 상태는 잔잔할 것으로 예상됩니다. 가 해역은 혼잡합니다. 따라서 가 해역 운항에 관심이 요구됩니다." }, si49({})).errors.includes('forbidden:결론과 다른 단정'), '남항 e669');
        const DB = { land: { level: '주의' }, levels: { sea: {}, land: { '제부도 해안산책로(제비꼬리길)': 2, '제부도': 2, '제부도선착장  (탄도선착장)': 2 } }, allowed_places: ['제부도 해안산책로(제비꼬리길)', '제부도', '제부도선착장  (탄도선착장)'], allowed_number_keys: ['3|건', '1|건'] };
        assert.ok(AI.validateOverview({ land: "제부도 해안산책로(제비꼬리길), 제부도, 제부도선착장  (탄도선착장)은 연안 위험지수 '높음'으로 주의 수준입니다. 이들 장소는 위험구역에 포함되고 과거 연안사고가 있었으며, 제부도 해안산책로에서는 고립 3건과 표류 1건, 나머지 두 곳에서는 고립 사고가 각각 1건 있었습니다. 따라서 제부도 해안산책로(제비꼬리길)·제부도·제부도선착장  (탄도선착장) 인근 연안에서는 주의가 요구됩니다.", sea: '해상은 평소 수준입니다.' }, si49(DB)).errors.includes('number:hangul:두 곳'), '대부 e679 — 「나머지 두 곳」(사용자 결정 대기)');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.79] 누적 오류 E20261212-054854 — 지명 「물때에 따른 갯바위」·「겨울철 갯바위」·「마주한 갯바위」·「저녁 시간 해안도로와」·「밤 시간 부두」 통과 · 마침표 「。」 보정 · 이름다운 앞 낱말·붙여 쓴 꼴·AI 가 어긴 꼴은 계속 실패', () => {
        const lp = (t, places) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: places || [] }), /^place:/);
        // 12-11 07:30 판(06:50 시작) 세션 글 그대로 — 대산 e659 · 영목 e660 · 장승포 e661
        assert.deepStrictEqual(lp('대산파출소 관할 연안은 평소 수준으로 예상됩니다. 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 물때에 따른 갯바위·갯벌 주변 연안 활동은 상황을 살펴야 합니다. 따라서 대산파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['대산파출소']), [], '대산 「물때에 따른 갯바위」(e659)');
        assert.deepStrictEqual(lp('영목파출소 관할 연안은 평소 수준으로 예상됩니다. 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 겨울철 갯바위 낚시 등 연안 활동은 물때 변화를 살펴야 합니다. 따라서 영목파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['영목파출소']), [], '영목 「겨울철 갯바위」(e660)');
        assert.deepStrictEqual(lp('장승포파출소 관할 연안은 평소 수준으로 예상됩니다. 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 바깥 바다를 마주한 갯바위와 방파제 연안 활동은 물결 변화를 살펴야 합니다. 따라서 장승포파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['장승포파출소']), [], '장승포 「바다를 마주한 갯바위」(e661)');
        // 12-11 17:30 판(16:50 시작) 고현 e664 · 22:20 시작 판 영도 e667 — 세션 글 그대로
        assert.deepStrictEqual(lp('동백섬 지심도터미널·장승포 해안일주도로·능포수변공원 등 관할 관광지에서는 확인된 자료에서 평소와 달라진 요소가 확인되지 않았습니다. 바람은 약할 것으로 예상되지만 저녁 시간 해안도로와 수변공원 주변 연안 활동에 유의해야 합니다. 따라서 고현파출소 관할 연안에서는 평소처럼 관심이 요구됩니다.', ['동백섬 지심도터미널', '장승포 해안일주도로', '능포수변공원', '고현파출소']), [], '고현 「저녁 시간 해안도로와」(e664)');
        assert.deepStrictEqual(lp('영도 청학배수지 전망대는 방문객이 늘 것으로 예상되어 주의 수준입니다. 부두와 물양장이 가까운 번화가라 밤 시간 부두 가장자리에서의 연안 활동에 유의해야 합니다. 따라서 영도 청학배수지 전망대 인근 연안에서는 주의가 요구됩니다.', ['영도 청학배수지 전망대']), [], '영도 「밤 시간 부두」(e667)');
        assert.deepStrictEqual(lp('아침 시간 방파제 주변은 연안 활동에 유의해야 합니다.'), [], '「아침 시간 방파제」');
        // 반례 — 이름다운 앞 낱말·붙여 쓴 꼴·지어낸 이름은 그대로 막는다
        for (const [t, want] of [['가짜 따른 갯바위 주변은 살펴야 합니다.', 'place:가짜따른갯바위'], ['영도 따른 갯바위 주변은 살펴야 합니다.', 'place:영도따른갯바위'], ['가짜따른 갯바위 주변은 살펴야 합니다.', 'place:가짜따른갯바위'], ['물때에 따른 가짜갯바위 주변은 살펴야 합니다.', 'place:따른가짜갯바위'],
            ['가짜 마주한 갯바위와 방파제는 살펴야 합니다.', 'place:가짜마주한갯바위'], ['영도 마주한 갯바위와 방파제는 살펴야 합니다.', 'place:영도마주한갯바위'], ['가짜마주한 갯바위와 방파제는 살펴야 합니다.', 'place:가짜마주한갯바위'], ['가짜도를 마주한 갯바위와 방파제는 살펴야 합니다.', 'place:가짜도'],
            ['가짜 겨울철 갯바위 낚시는 살펴야 합니다.', 'place:가짜겨울철갯바위'], ['가짜겨울철 갯바위 낚시는 살펴야 합니다.', 'place:가짜겨울철갯바위'], ['겨울철 가짜갯바위 낚시는 살펴야 합니다.', 'place:겨울철가짜갯바위'], ['여름철 갯바위 낚시는 살펴야 합니다.', 'place:여름철갯바위'],
            ['가짜 시간 부두 가장자리는 살펴야 합니다.', 'place:가짜시간부두'], ['가짜 저녁 시간 부두 가장자리는 살펴야 합니다.', 'place:저녁시간부두'], ['가짜시간 부두 가장자리는 살펴야 합니다.', 'place:가짜시간부두'], ['영도 저녁 시간 해안도로와 부두는 살펴야 합니다.', 'place:저녁시간해안도'],
            ['가짜 시간 해안도로와 공원은 살펴야 합니다.', 'place:가짜시간해안도'], ['저녁 시간 가짜해안도로와 공원은 살펴야 합니다.', 'place:저녁시간가짜해안도'], ['밤 시간 가짜부두 가장자리는 살펴야 합니다.', 'place:시간가짜부두']]) assert.deepStrictEqual(lp(t).slice(0, 1), [want], t);
        // 임원 e668(ChatGPT 12-12 04:05) — 마지막 마침표가 「。」(U+3002). 보정(polishOverview)이 「.」로 바꾼 뒤 검사한다 — 검사기는 그대로(보정 없이 넣으면 계속 실패)
        const IW = '강원남부앞바다중 연안바다(69해구)는 물결이 높고 바람이 다소 강할 것으로 예상됩니다. 풍랑주의보 해제 직후로 출항이 몰려 사고가 늘어날 수 있는 시간대입니다. 따라서 임원항 동북동방 1.2해리 해역 운항에는 관심이 요구됩니다。';
        assert.ok(AI.validateOverview({ land: null, sea: IW }, si49({})).errors.includes('shape:sea-no-conclusion'), '보정 전 글은 계속 실패');
        const pol = AI.polishOverview({ land: '가입니다。나입니다。 따라서 관심이 요구됩니다。', sea: IW });
        assert.equal(pol.sea, IW.slice(0, -1) + '.'); assert.equal(pol.land, '가입니다.나입니다. 따라서 관심이 요구됩니다.');
        assert.ok(!AI.validateOverview(pol, si49({ land: {} })).errors.some((e) => /no-conclusion|sentences/.test(e)), '보정 뒤 결론·문장 수 통과');
        assert.equal(AI.polishOverview({ land: null, sea: '파고 2.4m입니다. 따라서 관심이 요구됩니다.' }).sea, '파고 2.4m입니다. 따라서 관심이 요구됩니다.', '보통 마침표 글은 그대로');
        // 독립 검토 반영 — 숫자 사이 「。」는 소수점으로 읽힌다: 허용 숫자에 없는 수는 보정 뒤에도 막힌다 · 이름다운 낱말 + 때 낱말 + 시간은 그대로 막는다
        const numE = (allowed) => errs49(AI.polishOverview({ land: null, sea: '파고는 2。4m로 예상됩니다.' }), si49({ allowed_number_keys: allowed }), /^number:/);
        assert.deepStrictEqual(numE([]), ['number:2.4m']); assert.deepStrictEqual(numE(['2|', '4|m']), ['number:2.4m']); assert.deepStrictEqual(numE(['2.4|m']), []);
        for (const [t, want] of [['영도 저녁 시간 부두 가장자리는 살펴야 합니다.', 'place:저녁시간부두'], ['영도 밤시간 부두 가장자리는 살펴야 합니다.', 'place:영도밤시간부두'], ['겨울철 마주한 갯바위와 방파제는 살펴야 합니다.', 'place:겨울철마주한갯바위']]) assert.deepStrictEqual(lp(t).slice(0, 1), [want], t);
        // 같은 내보내기의 AI 어김 — 그대로 실패
        assert.deepStrictEqual(errs49({ land: '도두항은 관심 수준입니다. 북쪽 앞바다 물결이 다소 높을 것으로 예상되어 해안 절벽과 방파제 주변 연안 활동에 유의해야 합니다. 따라서 도두항 인근 연안에서는 관심이 요구됩니다.', sea: '해상은 평소 수준입니다.' }, si49({ land: {}, allowed_places: ['도두항'], kma_zones: ['제주도동부앞바다'] }), /^place:/), ['place:북쪽앞바다'], '제주 e665 꼴 — 이 관할 기상청 해역 이름에 「북부앞바다」가 없으면 그대로 실패(결정 d10 반영 뒤 — §11.10.80)');
        assert.deepStrictEqual(lp('해제 예고가 있지만 주상절리 갯바위로 높은 물결이 밀려올 수 있어 연안 활동에 유의해야 합니다.', ['경주 양남 주상절리 전망대', '양남 주상절리군 (경북 동해안 국가지질공원)', '관성솔밭해변']), ['place:주상절리갯바위'], '감포 e662 — 허용 이름 속 낱말 + 갯바위로 만든 이름');
        assert.ok(AI.validateOverview({ land: '띠섬목해변은 관심 수준이며, 위험구역과 연안사고 이력이 있습니다. 따라서 띠섬목해변 인근 연안에서는 관심이 요구됩니다.', sea: '해상은 평소 수준입니다.' }, si49({ land: {} })).errors.includes('shape:land-sentences-2'), '홍원 e666 — 2문장');
        assert.ok(AI.validateOverview({ land: null, sea: '가 해상은 관심 수준입니다. 나 해구는 물결이 다소 높을 것으로 예상됩니다. 다 해역은 혼잡한 시간대입니다. 라 해역은 출항이 몰리는 시간대입니다. 마 해역도 있습니다. 따라서 가 해역 운항에 관심이 요구됩니다.' }, si49({})).errors.includes('shape:sea-sentences-6'), '암태 e658 — 6문장');
        assert.ok(AI.validateOverview({ land: '영일대해수욕장은 주의 수준입니다. 너울 정보는 확인하지 못했으므로 평소 수준이라고 단정하지 않고, 확인된 자료에서는 평소와 달라진 요소가 확인되지 않았습니다. 따라서 영일대해수욕장 인근 연안에서는 주의가 요구됩니다.', sea: '해상은 평소 수준입니다.' }, si49({ land: {} })).errors.includes('word:missing-source'), '포항 e663 — 확인 못 한 자료를 말함');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.56] 세션 시험 3차 지명 오판 2건 — 「부는 동안 해변의」·「세지 않아도 방파제와」 통과 · 지어낸 이름은 계속 실패', () => {
        const pl = (t) => errs49({ land: t, sea: '해상은 평소 수준입니다.' }, si49({ land: {} }), /^place:/);
        assert.deepStrictEqual(pl('바람이 해안 쪽으로 강하게 부는 동안 해변의 연안 활동에 유의해야 합니다.'), [], '장승포 「동안해변」 — 세션 글 원문 문장');
        assert.deepStrictEqual(pl('너울은 바람이 세지 않아도 방파제와 갯바위로 갑자기 밀려올 수 있어 연안 활동에 유의해야 합니다.'), [], '사천 「바람이세지않아도」·「세지않아도방파제」 — 세션 글 원문 문장');
        assert.deepStrictEqual(pl('물결이 높지 않아도 해변에서는 유의해야 합니다.'), [], '「않아도 해변」');
        assert.deepStrictEqual(pl('가짜리 해변은 연안 활동에 유의해야 합니다.'), ['place:가짜리해변'], '이름다운 앞 낱말은 계속 검사');
        assert.deepStrictEqual(pl('가짜어도 해변은 연안 활동에 유의해야 합니다.'), ['place:가짜어도해변'], '「-어도」로 끝나는 낱말을 넓게 빼지 않음(세어도 같은 섬 이름)');
        assert.equal(AI.VALIDATOR_VERSION, 'sb-validate-v48');
    });
    await check('[§11.10.49-6] 지시문 S17~S25(AI 가 실제로 어긴 꼴) · S14 예시 「연안 활동에 유의해야 합니다」 · 문장 수 이유 글 · 판 v18/v17', () => {
        const pr = AI.buildPrompt(AI.batchInput([AI.stationInput(stationsFor(1)[0])], null));
        for (const k of ['S17 ', 'S18 ', 'S19 ', 'S20 ', 'S21 ', 'S22 ', 'S23 ', 'S24 ', 'S25 ']) assert.ok(pr.includes(k), k);
        assert.ok(pr.includes('예: 「연안 활동에 유의해야 합니다」') && !pr.includes('연안 활동 시 주의가 요구됩니다」).'), 'S14 예시');
        assert.ok(/늘릴 때 shown\.weather 숫자는 옮기지 말고/.test(AI.explainError('shape:sea-sentences-2')) && !/늘릴 때/.test(AI.explainError('shape:sea-sentences-6')));
        assert.deepStrictEqual([AI.VALIDATOR_VERSION, AI.PROMPT_VERSION], ['sb-validate-v48', 'sb-prompt-v18']);
    });
    // ── §11.10.48 누적 오류(2026-11-15 사용자 결정 — 처리 완료 전까지 최대 90일 · 날짜별·유형별 누적 md · 고친 유형만 머지 시 자동 처리 완료 + 관리자 버튼) ──
    const EL = require('../services/station_briefing_errlog');
    const K = (s) => Date.parse(s.length === 16 ? s + ':00+09:00' : s);
    const ve = (at, st, reason, extra) => ({ at, edition: 'evening', date: at.slice(0, 10), stage: 'validate', provider: 'chatgpt', stations: [st], attempt: 1, reason, ...(extra || {}) });
    await check('[§11.10.48-1] 유형 열쇠 — 값(지명·숫자·문장 수)을 떼어 묶음 · 한 오류가 여러 유형 · 호출 실패는 단계·공급자·숫자를 # 로 · 실행 실패는 판 열쇠·횟수를 뗌', () => {
        assert.deepStrictEqual(['shape:sea-sentences-2', 'shape:land-too-long-480', 'number:0.5~1.5m', 'number:hangul:세 곳', 'place:장승포', 'level-para:주의>1', 'level:경계>2', 'multiplier:1.1배', 'word:level-need:주의 필요', 'fact:결빙', 'label:「주의」', 'markup', 'forbidden:출항 지시'].map(EL.codeFamily),
            ['shape:sea-sentences', 'shape:land-too-long', 'number', 'number:hangul', 'place', 'level-para', 'level', 'multiplier', 'word:level-need', 'fact', 'label', 'markup', 'forbidden:출항 지시']);
        assert.deepStrictEqual(EL.familiesOf(ve('2026-11-15T16:51:00+09:00', 'a|b', 'shape:sea-sentences-2,number:0.5m,number:4m/s')), ['shape:sea-sentences', 'number']);
        assert.deepStrictEqual(EL.familiesOf({ stage: 'call', provider: 'vm', reason: 'vm 시간초과(320초)' }), EL.familiesOf({ stage: 'call', provider: 'vm', reason: 'vm 시간초과(310초)' }));
        assert.deepStrictEqual(EL.familiesOf({ stage: 'run', reason: '2026-11-15|night 실행 실패(2번째): ENOSPC: no space left on device, write' }), ['@run:ENOSPC: no space left on device, write']);
        assert.deepStrictEqual(EL.familiesOf({ stage: 'deadline', reason: '실행 데드라인 넘음 — 3곳은 규칙 분석' }), ['@deadline']);
    });
    await check('[§11.10.48-2] 보관 — 번호(id) 붙임 · 최근 90일(KST 날짜)만 · 안전 상한은 지운 수를 남김', () => {
        const lg = EL.emptyLog(), now = K('2026-11-15T22:00');
        const out = EL.append(lg, [ve('2026-08-18T07:00:00+09:00', 'a|b', 'place:x'), ve('2026-08-17T23:59:00+09:00', 'a|b', 'place:y'), ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:z')], now);
        assert.deepStrictEqual(out.map((e) => e.id), ['e1', 'e2', 'e3']); assert.equal(lg.seq, 3);
        assert.deepStrictEqual(lg.errors.map((e) => e.id), ['e1', 'e3'], '89일 전(08-18)은 남고 90일 전(08-17)은 지움');
        assert.equal(EL.append(lg, [out[2]], now)[0].id, 'e3'); assert.equal(lg.errors.length, 2, '번호가 이미 있는 오류는 두 번 넣지 않음');
        const big = EL.emptyLog(); EL.append(big, Array.from({ length: EL.LOG_HARD_CAP + 2 }, (_, i) => ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:' + i)), now);
        assert.deepStrictEqual([big.errors.length, big.capped.dropped, big.errors[0].reason], [EL.LOG_HARD_CAP, 2, 'place:2']);
    });
    await check('[§11.10.48-3] 내보내기·처리 완료 — 유형 번호는 많은 순 · 그 내보내기에 든 오류만 처리(뒤에 난 같은 유형은 남음) · 유형이 둘인 오류는 둘 다 처리돼야 끝 · 끝난 오류는 탈락 글을 지움 · 이미·없는 번호', () => {
        const lg = EL.emptyLog(), now = K('2026-11-15T22:10');
        EL.append(lg, [ve('2026-11-15T16:51:00+09:00', '인천해양경찰서|강화파출소', 'shape:sea-sentences-2', { text: { sea: 'x' }, allowed: {} }),
            ve('2026-11-15T16:51:00+09:00', '인천해양경찰서|대명파출소', 'shape:sea-sentences-2,number:0.5~1.5m', { text: { sea: 'y' } }),
            ve('2026-11-15T16:51:00+09:00', '군산해양경찰서|해망파출소', 'shape:sea-sentences-6')], now);
        const ex = EL.exportOpen(lg, now);
        assert.equal(ex.exp.id, 'E20261115-221000');
        assert.deepStrictEqual(ex.exp.groups.map((g) => [g.code, g.family, g.ids.join()]), [['G01', 'shape:sea-sentences', 'e1,e2,e3'], ['G02', 'number', 'e2']]);
        assert.deepStrictEqual(ex.stats[0].values, [['2', 2], ['6', 1]]); assert.equal(ex.stats[0].stations, 3);
        assert.equal(EL.exportOpen(lg, now).exp.id, 'E20261115-221000-2', '같은 초 두 번째');
        EL.append(lg, [ve('2026-11-15T22:20:00+09:00', '인천해양경찰서|강화파출소', 'shape:sea-sentences-1')], now);   // 내보낸 뒤 새 오류
        const r = EL.resolve(lg, ex.exp.id, ['G01', 'G09'], 'manual', '문장 수 검사 고침', now);
        assert.deepStrictEqual([r.resolved, r.unknown], [['G01'], ['G09']]);
        const by = Object.fromEntries(lg.errors.map((e) => [e.id, e]));
        assert.deepStrictEqual([EL.isOpen(by.e1), EL.isOpen(by.e2), EL.isOpen(by.e3), EL.isOpen(by.e4)], [false, true, false, true], 'e2(숫자 유형 남음)·e4(뒤에 난 것)는 남음');
        assert.ok(!by.e1.text && !by.e1.allowed && by.e2.text, '끝난 오류만 글을 지움');
        assert.deepStrictEqual(EL.resolve(lg, ex.exp.id, ['G01'], 'manual', '', now).already, ['G01']);
        assert.equal(EL.resolve(lg, 'E20990101-000000', null, 'manual', '', now).ok, false);
        const sm = EL.summary(lg, now, []);
        assert.deepStrictEqual(sm.families.map((f) => [f.family, f.count]), [['number', 1], ['shape:sea-sentences', 1]]);
        assert.deepStrictEqual(sm.exports.find((x) => x.id === ex.exp.id).groups.map((g) => [g.code, g.open, !!g.resolved]), [['G01', 0, true], ['G02', 1, false]]);
    });
    await check('[§11.10.48-4] 머지된 처리 완료 목록 — 고친 유형만 · 여러 번 적용해도 같음 · 꼴 틀림·이 서버에 없는 번호·없는 유형은 알림 · 90일 지난 번호는 조용히 건너뜀', () => {
        const lg = EL.emptyLog(), now = K('2026-11-16T09:00');
        EL.append(lg, [ve('2026-11-15T16:51:00+09:00', 'a|b', 'shape:sea-sentences-2,place:장승포')], now);
        const ex0 = EL.exportOpen(lg, K('2026-11-15T22:10')), id = ex0.exp.id, shapeCode = ex0.exp.groups.find((g) => g.family === 'shape:sea-sentences').code;
        const entries = [{ export: id, groups: [shapeCode], note: '문장 수' }, { export: 'E20261114-000000', groups: ['G01'] }, { export: 'E20250101-000000', groups: ['G01'] }, { export: id, groups: ['G07'] }, { bad: 1 }, { export: id, groups: [] }, { export: id, groups: 'all' }];
        const a = EL.applyRepo(lg, entries, now);
        assert.equal(a.changed, true);
        assert.deepStrictEqual(a.issues.map((x) => [x.index, x.problem.slice(0, 8)]), [[1, '이 서버에 없는'], [3, '그 내보내기에 '], [4, '꼴이 틀림 — '], [5, '꼴이 틀림 — '], [6, '꼴이 틀림 — ']]);
        assert.deepStrictEqual(EL.openFamilies(lg.errors[0]), ['place'], '고친 유형(문장 수)만 — 지명 유형은 남음');
        assert.equal(lg.exports[0].resolved[shapeCode].by, 'merge'); assert.equal(lg.exports[0].resolved[shapeCode].note, '문장 수');
        assert.equal(EL.applyRepo(lg, entries, now).changed, false, '두 번째는 바뀐 것 없음');
        assert.deepStrictEqual(EL.openFamilies(lg.errors[0]), ['place'], "'all' 은 받지 않음(「고친 유형만」 — 검토 ⑪)");
    });
    await check('[§11.10.48-5] 서비스 — 처음엔 상태 파일의 최근 3일 오류를 옮김(양쪽 같은 번호) · 실행 오류가 누적 기록에도 · 상태의 실행별 오류에 resolved:true · 저장소 파일은 첫 점검·상태 때 적용 · 깨진 기록은 지우지 않고 옮겨 둠', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'errlog-')); let clock = K('2026-10-17T08:00');
        I.writeJson(path.join(d, 'state.json'), { done: ['2026-10-17|morning'], errors: [ve('2026-10-17T07:00:00+09:00', '제주해양경찰서|한림파출소', 'place:옛날')] });
        const resolvedFile = path.join(d, 'resolved.json'); fs.writeFileSync(resolvedFile, JSON.stringify({ resolved: [] }));
        const mk = () => SB.createService({ dir: d, clock: () => clock, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, resolvedFile,
            adapters: { vm: { available: () => true, call: async ({ prompt }) => JSON.stringify({ stations: idsIn(prompt).map((x) => ({ id: x.id, land: null, sea: 'x' })) }) }, gemini: { available: () => false } } });
        const s2 = mk();
        let st = s2.status();
        assert.equal(st.errors[0].id, 'e1', '상태 쪽 오류에도 번호'); assert.equal(I.readJson(path.join(d, 'state.json')).errors[0].id, 'e1', '상태 파일에 저장됨');
        assert.equal(st.errorLog.open, 1); assert.equal(st.errorLog.keepDays, 90);
        await s2.run({ kind: 'manual' });
        const lg = I.readJson(path.join(d, 'error_log.json'));
        assert.ok(lg.errors.length > 1 && lg.errors.every((e) => /^e\d+$/.test(e.id)), '실행 오류가 번호와 함께 누적 기록에');
        const stState = I.readJson(path.join(d, 'state.json'));
        assert.deepStrictEqual(stState.errors.map((e) => e.id), lg.errors.map((e) => e.id), '최근 3일 목록과 같은 번호');
        const ex = s2.exportErrors(); assert.ok(ex.export.groups[0].count > 0 && ex.export.groups[0].top.length > 0, '응답에는 관할·값 집계');
        const saved = I.readJson(path.join(d, 'error_log.json')).exports[0]; assert.deepStrictEqual(Object.keys(saved.groups[0]).sort(), ['code', 'family', 'ids'], '기록에는 번호·유형·오류 번호만');
        const placeCode = ex.export.groups.find((g) => g.family === 'place').code;
        fs.writeFileSync(resolvedFile, JSON.stringify({ resolved: [{ export: ex.export.id, groups: [placeCode] }, { export: 'E20261016-000000', groups: 'all' }] }));
        st = s2.status();
        assert.equal(st.errors.find((e) => e.id === 'e1').resolved, true, '머지로 처리된 유형만 있던 오류 → resolved');
        assert.deepStrictEqual(st.errorLog.issues.map((x) => x.index), [1], '이 서버에 없는 번호 알림');
        const left = st.errorLog.open;
        const r = s2.resolveExport(ex.export.id); assert.equal(r.ok, true); assert.ok(r.already.includes(placeCode));
        assert.equal(s2.status().errorLog.open, 0, '버튼 — 남은 유형 전부'); assert.ok(left > 0);
        assert.equal(s2.exportErrors(), null, '처리 안 된 오류가 없으면 null');
        // 첫 점검(tick) 때 한 번 적용 — 새 서비스(서버가 다시 켜진 것)
        const s3 = mk(); fs.writeFileSync(resolvedFile, '{'); await s3.tick();
        assert.ok(/읽지 못함/.test(s3.status().errorLog.issues[0].problem), '깨진 목록 파일은 알림');
        // 깨진 누적 기록 — 지우지 않고 이름을 바꿔 둔 뒤 새로 시작
        fs.writeFileSync(path.join(d, 'error_log.json'), '{'); clock = K('2026-10-17T09:00'); const s4 = mk(); s4.status();
        assert.ok(fs.readdirSync(d).some((f) => /^error_log\.broken-.*\.json$/.test(f)), '깨진 파일을 옮겨 둠');
    });
    await check('[§11.10.48-6] 라우터 — POST error-log/export(없으면 404) · 자동 처리 세션 경로 automation/error-export(자동화 열쇠만, §11.10.59) · resolve(없는 번호 404 · groups 넘김) · 관리자만 · md 맡기기는 글 그대로(text/markdown, 5MB 넘어도)', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing'); let got = null, has = true;
        const afCalls = [], afake = { started: (id) => afCalls.push(['started', id]), done: async (b) => (afCalls.push(['done', b]), b && b.outcome ? { ok: true, tracked: null } : { ok: false, status: 400, error: 'outcome' }),
            refresh: async () => afCalls.push(['refresh']), status: () => ({ lastRun: null, runs: [], prs: [] }), mergeNow: async (n) => (afCalls.push(['merge', n]), { ok: n === 9, status: 409 }), dismiss: (n) => ({ ok: n === 9, status: 409 }) };
        const fake = { readConfig: () => ({ exposure: 'admin' }), stations: () => [], exportErrors: () => (has ? { export: { id: 'E1', groups: [] }, errors: [] } : null), resolveExport: (id, g, n) => { got = [id, g, n]; return id === 'E1' ? { ok: true, resolved: ['G01'], already: [], unknown: [] } : { ok: false }; } };
        const app = express(); app.use(express.json({ limit: '5mb' })); app.use(createRouter({ service: fake, isAdminDevice: () => false, verifyToken: () => false, authorize: (req, res, next) => req.get('X-Admin-Token') === 'tok-ok' ? next() : res.status(401).json({ ok: false }), authorizeTrial: (req, res, next) => req.get('X-Automation-Token') === 'auto-ok' ? next() : res.status(401).json({ ok: false }), autofix: afake }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port + '/api/admin/station-briefing';
        const H = { 'X-Admin-Token': 'tok-ok' };
        try {
            assert.equal((await fetch(base + '/error-log/export', { method: 'POST' })).status, 401);
            assert.equal((await (await fetch(base + '/error-log/export', { method: 'POST', headers: H })).json()).export.id, 'E1');
            has = false; assert.equal((await fetch(base + '/error-log/export', { method: 'POST', headers: H })).status, 404);
            const r = await fetch(base + '/error-log/exports/E1/resolve', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ groups: ['G01', 3], note: 'n' }) });
            assert.equal(r.status, 200); assert.deepStrictEqual(got, ['E1', ['G01'], 'n']);
            await fetch(base + '/error-log/exports/E1/resolve', { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(got[1], null, 'groups 없으면 전부');
            assert.equal((await fetch(base + '/error-log/exports/E9/resolve', { method: 'POST', headers: H })).status, 404);
            // §11.10.59 — 자동 처리 세션 경로: 자동화 열쇠(authorizeTrial)로만 · 관리자 내보내기와 같은 결과 · 없으면 404
            has = true; const ab = 'http://127.0.0.1:' + server.address().port + '/api/station-briefing/automation/error-export';
            assert.equal((await fetch(ab, { method: 'POST' })).status, 401, '열쇠 없으면 401');
            assert.equal((await fetch(ab, { method: 'POST', headers: H })).status, 401, '관리자 토큰 자리(authorize)가 아니라 authorizeTrial 로 지킨다');
            assert.equal((await (await fetch(ab, { method: 'POST', headers: { 'X-Automation-Token': 'auto-ok' } })).json()).export.id, 'E1');
            has = false; assert.equal((await fetch(ab, { method: 'POST', headers: { 'X-Automation-Token': 'auto-ok' } })).status, 404);
            assert.deepStrictEqual(afCalls.filter((c) => c[0] === 'started'), [['started', 'E1']], '자동화 경로 내보내기만 「시작」 기록(관리자 내보내기는 아님) · 없으면 기록 안 함');
            const ad = 'http://127.0.0.1:' + server.address().port + '/api/station-briefing/automation/autofix-done', AJ = { 'X-Automation-Token': 'auto-ok', 'Content-Type': 'application/json' };
            assert.equal((await fetch(ad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"outcome":"nothing"}' })).status, 401);
            assert.equal((await fetch(ad, { method: 'POST', headers: AJ, body: '{"outcome":"nothing"}' })).status, 200);
            assert.equal((await fetch(ad, { method: 'POST', headers: AJ, body: '{}' })).status, 400, '본문 검사 실패는 400');
            assert.equal((await fetch(base + '/autofix')).status, 401, '「오류 자동 처리」 칸은 관리자만');
            assert.equal((await fetch(base + '/autofix', { headers: H })).status, 200); assert.ok(afCalls.some((c) => c[0] === 'refresh'), '열 때 PR 을 새로 읽음');
            assert.equal((await fetch(base + '/autofix/prs/9/merge', { method: 'POST' })).status, 401);
            assert.equal((await fetch(base + '/autofix/prs/9/merge', { method: 'POST', headers: H })).status, 200); assert.equal((await fetch(base + '/autofix/prs/8/merge', { method: 'POST', headers: H })).status, 409);
            assert.equal((await fetch(base + '/autofix/prs/9/dismiss', { method: 'POST', headers: H })).status, 200);
            const big = '# 누적\n' + 'ㄱ'.repeat(2 * 1024 * 1024);   // 약 6MB(UTF-8) — 전역 JSON 5MB 상한을 넘는다
            const j = await (await fetch(base + '/download?name=station_briefing_open_errors_E1.md', { method: 'POST', headers: { ...H, 'Content-Type': 'text/markdown; charset=utf-8' }, body: big })).json();
            const g = await fetch('http://127.0.0.1:' + server.address().port + j.path); assert.equal(g.status, 200);
            assert.ok(g.headers.get('content-disposition').includes('station_briefing_open_errors_E1.md')); assert.equal((await g.text()).length, big.length);
        } finally { server.close(); }
    });
    await check('[§11.10.59-1] 자동 처리 기록 — 본문 검사(400) · 자동화 경로로 내보낸 세션의 PR 만 자동 머지 후보(owner·runSince·표식 번호) · 같은 내보내기로 두 번째 PR 은 후보 아님 · 마지막 세션 검사 기록 · 실패는 운영에서만 푸시', async () => {
        const AF = require('../services/station_briefing_autofix'), f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'sbaf-')), 'af.json');
        let t = Date.parse('2026-11-20T05:48:00+09:00'); const tracks = [], pushes = [];
        const merger = { track: (d, o) => (tracks.push([d, o]), { tracked: true, mode: o.owner ? 'auto' : 'human', status: 'waiting' }), list: () => ({ prs: [{ number: 9 }], counts: { needs_human: 0, waiting: 1 }, tokenConfigured: true }), refresh: async () => {}, mergeNow: async () => ({ ok: true }), dismiss: () => ({ ok: true }) };
        const mk = (env) => AF.createAutofix({ file: f, now: () => t, merger, push: async (a, b, c) => pushes.push([a, b, c]), env });
        const a = mk({});
        assert.equal((await a.done({ outcome: 'pr', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/9' })).status, 400, 'pr 인데 export_id 없음');
        assert.equal((await a.done({ outcome: 'pr', export_id: 'E20261120-054812', pr_url: 'https://github.com/evil/x/pull/9' })).status, 400, '다른 저장소 PR');
        assert.equal((await a.done({ outcome: 'hack' })).status, 400);
        a.started('E20261120-054812'); const since = t; t += 40 * 60000;
        const r1 = await a.done({ outcome: 'pr', export_id: 'E20261120-054812', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/9', fixed: ['G01', 'X1'], left: ['G02'], summary: '고침\u202e', needs_decision: [] });
        assert.equal(r1.ok, true); assert.equal(r1.owner, true);
        assert.deepStrictEqual([tracks[0][0].run_id, tracks[0][1].owner, tracks[0][1].runSince], ['E20261120-054812', true, since], '표식 번호 = 내보내기 번호 · 시작 시각');
        const r2 = await a.done({ outcome: 'pr', export_id: 'E20261120-054812', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/10' });
        assert.equal(r2.owner, false, '같은 내보내기로 두 번째 PR 은 자동 머지 후보 아님');
        const r3 = await a.done({ outcome: 'pr', export_id: 'E20261121-054812', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/11' });
        assert.equal(r3.owner, false, '자동화 경로로 받은 기록이 없는 내보내기(관리자가 내려받은 md 등) — 후보 아님');
        t += 60000; await a.done({ outcome: 'skipped', summary: '이전 PR 머지 대기' });
        const st = mk({}).status();   // 파일에서 다시 읽어도
        assert.equal(st.lastRun.outcome, 'skipped'); assert.equal(st.runs.length, 4); assert.equal(st.lastStart.export_id, 'E20261120-054812');
        const pr1 = st.runs.find((r) => r.pr_url && r.pr_url.endsWith('/9'));
        assert.deepStrictEqual(pr1.fixed, ['G01'], '유형 번호 꼴만'); assert.equal(pr1.summary, '고침', '방향 바꿈 문자 제거'); assert.equal(st.prs.length, 1);
        await a.done({ outcome: 'failed', summary: 'x' }); assert.equal(pushes.length, 0, '운영 아님 — 푸시 없음');
        await mk({ FLY_APP_NAME: 'seagnal-server' }).done({ outcome: 'failed', summary: '저장소 clone 실패' });
        assert.equal(pushes.length, 1); assert.ok(/세션 실패/.test(pushes[0][0]) && /저장소 clone 실패/.test(pushes[0][1]) && /「오류 자동 처리」 칸/.test(pushes[0][1]));
        // 독립 검토 (D) — 서버에 GitHub 열쇠가 없어 머지 담당이 지켜보지 못하는 PR(how secrets)도 푸시
        const sec = AF.createAutofix({ file: f, now: () => t, merger: { ...merger, track: () => ({ tracked: true, mode: 'human', how: 'secrets', status: 'needs_human' }) }, push: async (a, b, c) => pushes.push([a, b, c]), env: { FLY_APP_NAME: 'seagnal-server' } });
        sec.started('E20261122-054812'); await sec.done({ outcome: 'pr', export_id: 'E20261122-054812', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/12' });
        assert.equal(pushes.length, 2); assert.ok(/자동 머지 불가/.test(pushes[1][0]) && /GitHub 열쇠/.test(pushes[1][1]), pushes[1][1]);
    });
    await check('[§11.10.62] 결정 답·판정 자동 닫기 — 세션이 그대로 둔 유형은 close 로 돌려줌(결정이 걸린 유형은 빼고) · 결정 저장·푸시 · 답(막기는 곧바로 끝·close / 맞다·기타는 세션 몫) · answers · answer_ids 로 끝 · 결정은 자동 머지를 막지 않음 · brief', async () => {
        const AF = require('../services/station_briefing_autofix'), f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'sbaf2-')), 'af.json');
        let t = Date.parse('2026-11-23T05:48:00+09:00'); const tracks = [], pushes = [];
        const merger = { track: (d, o) => (tracks.push([d, o]), { tracked: true, mode: o.owner ? 'auto' : 'human', status: 'waiting' }), list: () => ({ prs: [{ number: 21, status: 'waiting' }], counts: {}, tokenConfigured: true }), refresh: async () => {}, mergeNow: async () => ({ ok: true }), dismiss: () => ({ ok: true }) };
        const a = AF.createAutofix({ file: f, now: () => t, merger, push: async (x, y, z) => pushes.push([x, y, z]), env: { FLY_APP_NAME: 'seagnal-server' } });
        a.started('E20261123-054812');
        const dec = { group: 'G04', title: '붙여 쓴 「몽돌해변」을 통과시킬지', background: '배경 글', example: '몽돌해변은 …', allow: '허용하면 …', block: '막으면 …', recommend: 'block', why: '실제 관광지 이름과 같다' };
        const r = await a.done({ outcome: 'pr', export_id: 'E20261123-054812', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/21', fixed: ['G01'], left: ['G02', 'G03', 'G04'], left_kinds: { G02: 'ai', G03: 'external', G04: 'ai', X9: 'ai' }, decisions: [dec, { title: '' }], needs_decision: [] });
        assert.equal(r.ok, true);
        assert.deepStrictEqual(r.close, { exportId: 'E20261123-054812', groups: [{ code: 'G02', kind: 'ai' }, { code: 'G03', kind: 'external' }] }, '결정이 걸린 G04 는 닫지 않음 · 고친 G01 은 머지 때 닫힘');
        assert.deepStrictEqual(r.decisions, ['d1'], '제목 없는 결정은 버림');
        assert.deepStrictEqual(tracks[0][0].needs_decision, [], '결정은 머지 담당의 「결정 필요」(자동 머지 막힘)로 넘기지 않음');
        assert.equal(pushes.length, 1); assert.ok(/정하실 것 1건/.test(pushes[0][0]) && /몽돌해변/.test(pushes[0][1]) && /\[맞다\]/.test(pushes[0][1]) && /「오류 자동 처리」 칸/.test(pushes[0][1]), pushes[0]);
        // 같은 세션이 같은 결정을 또 보내도 하나
        await a.addDecisions({ export_id: 'E20261123-054812', decisions: [dec] }); assert.equal(a.status().decisions.length, 1); assert.equal(pushes.length, 1);
        let st = a.status(); assert.equal(st.openDecisions, 1); assert.equal(st.decisions[0].title, dec.title); assert.equal(st.decisions[0].recommend, 'block');
        assert.deepStrictEqual(a.brief().decisions, [{ export_id: 'E20261123-054812', group: 'G04', answered: false }]);
        assert.deepStrictEqual(a.brief().pendingFix, [{ export_id: 'E20261123-054812', codes: ['G01'], pr: 21, status: 'waiting' }]);
        assert.equal(a.brief().waiting, 1, '사장님이 답할 결정 수(§11.10.76)');
        // 답 — 잘못된 것
        assert.equal(a.answer('d9', 'allow', '', 'x').status, 404); assert.equal(a.answer('d1', 'maybe', '', 'x').status, 400); assert.equal(a.answer('d1', 'other', '  ', 'x').status, 400, '기타는 글 필요');
        // 맞다 → 세션 몫(answers 에 나옴) · 바꿀 수 있음
        assert.equal(a.answer('d1', 'allow', '', '관리자(앱)').close, null);
        assert.deepStrictEqual(a.answers().map((x) => [x.id, x.answer.choice]), [['d1', 'allow']]);
        assert.equal(a.answer('d1', 'other', '앞에 지명이 없을 때만 허용', '관리자(앱)').ok, true); assert.equal(a.answers()[0].answer.text, '앞에 지명이 없을 때만 허용');
        // 세션이 반영 → 끝
        const at1 = a.answers()[0].answer.at;
        t += 86400000; await a.done({ outcome: 'pr', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/22', answer_ids: ['d1'], answer_ats: { d1: at1 } });
        assert.deepStrictEqual(a.answers(), []); st = a.status(); assert.ok(st.decisions[0].handledAt); assert.equal(st.decisions[0].handledPr, 'https://github.com/cantatapream/SEAGNAL/pull/22');
        assert.equal(a.answer('d1', 'block', '', 'x').status, 409, '끝난 결정은 다시 답할 수 없음');
        assert.equal((await a.done({ outcome: 'pr', pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/23' })).status, 400, '내보내기 번호도 answer_ids 도 없는 PR 은 거절');
        // 막기 → 곧바로 끝 + close
        await a.addDecisions({ export_id: 'E20261123-054812', decisions: [{ ...dec, title: '「남동쪽 연안바다」를 통과시킬지', group: 'G05' }] });
        const b = a.answer('d2', 'block', '', '관리자(앱)'); assert.deepStrictEqual(b.close, { exportId: 'E20261123-054812', code: 'G05' }); assert.equal(b.decision.result, 'block');
        assert.deepStrictEqual(a.answers(), [], '막기는 세션 몫이 아님');
        // 보류(deferred) → 화면에 보이고 답을 바꿔 다시 보낼 수 있음
        await a.addDecisions({ decisions: [{ title: '세 번째' }] }); a.answer('d3', 'allow', '', 'x');
        await a.done({ outcome: 'nothing', deferred_answer_ids: ['d3'], summary: '답이 모호' });
        assert.ok(a.status().decisions.find((x) => x.id === 'd3').deferredAt); assert.equal(a.answers().length, 1, '보류된 답도 다음 세션이 다시 본다');
        a.answer('d3', 'block', '', 'x'); assert.equal(a.status().decisions.find((x) => x.id === 'd3').deferredAt, null);
        // 실패·건너뜀은 닫지 않음
        assert.equal((await a.done({ outcome: 'skipped', export_id: 'E20261123-054812', left: ['G02'] })).close, null);
        // 파일에서 다시 읽어도
        const a2 = AF.createAutofix({ file: f, now: () => t, merger, push: async () => {}, env: {} }); assert.equal(a2.status().decisions.length, 3);
    });
    await check('[§11.10.62] 독립 검토 반영 — 옛 지침 꼴(판정 없이 left)은 닫지 않음 · fixed 와 겹친 유형·이 세션이 받지 않은 내보내기는 닫지 않음 · 같은 질문은 날이 달라도 하나·푸시 1통 · 받아 간 뒤 바뀐 답은 반영으로 안 찍고 자동 머지 막음 · 보류는 푸시·「정하실 것」에 셈 · known', async () => {
        const AF = require('../services/station_briefing_autofix'), f = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'sbaf3-')), 'af.json');
        let t = Date.parse('2026-11-23T05:48:00+09:00'); const tracks = [], pushes = [];
        const merger = { track: (d, o) => (tracks.push([d, o]), { tracked: true, mode: o.owner && !d.needs_decision.length ? 'auto' : 'human', status: 'waiting' }), list: () => ({ prs: [], counts: {}, tokenConfigured: true }), refresh: async () => {}, mergeNow: async () => ({ ok: true }), dismiss: () => ({ ok: true }) };
        const a = AF.createAutofix({ file: f, now: () => t, merger, push: async (x, y) => pushes.push([x, y]), env: { FLY_APP_NAME: 'seagnal-server' } });
        const E = 'E20261123-054812', E2 = 'E20261124-054812';
        a.started(E);
        // 상1 — 옛 꼴: 판정(left_kinds) 없이 left 만 + needs_decision 글 → 닫지 않음(결정이 걸린 유형일 수 있다)
        assert.equal((await a.done({ outcome: 'nothing', export_id: E, left: ['G02', 'G04'], needs_decision: ['G04 몽돌해변 허용할지'] })).close, null);
        // 중4 — fixed 와 left 에 같은 번호면 그 번호는 머지 때 닫힘(바로 닫지 않음)
        assert.deepStrictEqual((await a.done({ outcome: 'pr', export_id: E, pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/31', fixed: ['G01'], left: ['G01', 'G02'], left_kinds: { G01: 'ai', G02: 'ai' } })).close.groups, [{ code: 'G02', kind: 'ai' }]);
        // 하8 — 자동화 경로로 받지 않은 내보내기는 닫지 않음
        assert.equal((await a.done({ outcome: 'nothing', export_id: 'E20261125-054812', left: ['G02'], left_kinds: { G02: 'ai' } })).close, null);
        // 중2 — 같은 질문은 날(내보내기)이 달라도 열려 있으면 하나 · 푸시 1통
        const q = { group: 'G04', title: '「몽돌해변」을 통과시킬지' };
        await a.done({ outcome: 'nothing', export_id: E, decisions: [q] }); a.started(E2); t += 86400000;
        await a.done({ outcome: 'nothing', export_id: E2, decisions: [{ ...q, group: 'G03' }] });
        assert.equal(a.status().decisions.length, 1); assert.equal(pushes.filter((x) => /정하실 것/.test(x[0])).length, 1);
        assert.deepStrictEqual(a.known().map((x) => [x.title, x.status]), [['「몽돌해변」을 통과시킬지', 'open']], '세션이 같은 질문을 다시 올리지 않게 known 으로 준다');
        // 중3 — 받아 간 뒤 답이 바뀌면 반영으로 찍지 않고, 그 PR 은 「확인 필요」로 자동 머지 막음
        a.answer('d1', 'allow', '', 'x'); const seen = a.answers()[0].answer.at; t += 60000; a.answer('d1', 'other', '앞에 지명이 없을 때만', 'x');
        tracks.length = 0;
        await a.done({ outcome: 'pr', export_id: E2, pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/32', answer_ids: ['d1'], answer_ats: { d1: seen } });
        assert.equal(a.status().decisions[0].handledAt, null, '바뀐 답은 아직 반영 안 됨 — 다음 세션이 새 답을 받는다');
        assert.equal(tracks[0][1].owner, true); assert.ok(/답이 세션 처리 중에 바뀌었습니다/.test(tracks[0][0].needs_decision[0]), '자동 머지를 막는 「확인 필요」');
        // 받아 간 뒤 「막기」로 바꿔도 같은 꼴
        await a.done({ outcome: 'nothing', decisions: [{ title: '둘째', group: 'G05' }] }); a.answer('d2', 'allow', '', 'x'); const seen2 = a.answers().find((x) => x.id === 'd2').answer.at; a.answer('d2', 'block', '', 'x');
        tracks.length = 0; await a.done({ outcome: 'pr', export_id: E2, pr_url: 'https://github.com/cantatapream/SEAGNAL/pull/33', answer_ids: ['d2'], answer_ats: { d2: seen2 } });
        assert.ok(tracks[0][0].needs_decision.some((x) => /둘째/.test(x)), '막기로 바뀐 답과 반대인 PR 은 자동 머지 막음');
        // 중6 — 보류는 푸시 + 「정하실 것」 수에 셈
        pushes.length = 0; await a.done({ outcome: 'nothing', deferred_answer_ids: ['d1'], summary: '모호' });
        assert.ok(pushes.some((x) => /답을 다시 정해 주세요 1건/.test(x[0]))); assert.equal(a.status().openDecisions, 1);
    });
    await check('[§11.10.62] 라우터 — autofix-done 의 close 를 판정 글과 함께 처리 완료(by auto) · 결정 답(관리자만 · 막기는 by decision 으로 닫음) · autofix-answers·autofix-decisions(자동화 열쇠만) · 상태에 autofixBrief', async () => {
        const express = require('express'), { createRouter } = require('../routes/station_briefing'); const resolved = [];
        const afake = { started: () => {}, refresh: async () => {}, status: () => ({ decisions: [] }), brief: () => ({ pendingFix: [], decisions: [] }),
            done: async () => ({ ok: true, close: { exportId: 'E1', groups: [{ code: 'G02', kind: 'ai' }, { code: 'G03', kind: 'external' }, { code: 'G06', kind: 'ai' }] } }),
            answer: (id, c) => (id === 'd1' ? { ok: true, decision: { id, title: '몽돌' }, close: c === 'block' ? { exportId: 'E1', code: 'G04' } : null } : { ok: false, status: 404, error: '없는 결정' }),
            answers: () => [{ id: 'd1' }], known: () => [{ id: 'd0', status: 'block' }], closeIssue: (t) => issues.push(t), addDecisions: async (b) => (b && b.decisions ? { ok: true, added: ['d2'] } : { ok: false, status: 400, error: 'x' }) };
        const issues = [];
        const fake = { readConfig: () => ({ exposure: 'admin' }), stations: () => [], status: () => ({ errorLog: { open: 0 } }), resolveExport: (id, g, n, by) => { resolved.push([id, g, n, by]); return { ok: true, resolved: g.filter((c) => c !== 'G06'), already: [], unknown: g.filter((c) => c === 'G06') }; } };
        const app = express(); app.use(express.json()); app.use(createRouter({ service: fake, autofix: afake, isAdminDevice: () => false, verifyToken: () => false, authorize: (req, res, next) => req.get('X-Admin-Token') === 'tok-ok' ? next() : res.status(401).json({}), authorizeTrial: (req, res, next) => req.get('X-Automation-Token') === 'auto-ok' ? next() : res.status(401).json({}) }));
        const server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const root = 'http://127.0.0.1:' + server.address().port;
        const H = { 'X-Admin-Token': 'tok-ok', 'Content-Type': 'application/json' }, AJ = { 'X-Automation-Token': 'auto-ok', 'Content-Type': 'application/json' };
        try {
            assert.equal((await fetch(root + '/api/station-briefing/automation/autofix-done', { method: 'POST', headers: AJ, body: '{"outcome":"nothing"}' })).status, 200);
            assert.deepStrictEqual(resolved.map((x) => [x[0], x[1], x[3]]), [['E1', ['G02', 'G06'], 'auto'], ['E1', ['G03'], 'auto']]);
            assert.ok(/AI 가 실제로 규칙을 어김/.test(resolved[0][2]) && /AI 호출 문제/.test(resolved[1][2]), '판정 글이 처리 완료 기록에');
            assert.ok(issues.length === 1 && /G06 가 없음/.test(issues[0]), '닫지 못한 유형은 화면에 알림(독립 검토 하7) ' + issues);
            const u = root + '/api/admin/station-briefing/autofix/decisions/d1/answer';
            assert.equal((await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"choice":"block"}' })).status, 401, '관리자만');
            resolved.length = 0; assert.equal((await fetch(u, { method: 'POST', headers: H, body: '{"choice":"allow"}' })).status, 200); assert.equal(resolved.length, 0, '맞다는 닫지 않음');
            assert.equal((await fetch(u, { method: 'POST', headers: H, body: '{"choice":"block"}' })).status, 200);
            assert.deepStrictEqual([resolved[0][0], resolved[0][1], resolved[0][3]], ['E1', ['G04'], 'decision']); assert.ok(/아니다\(막기\)/.test(resolved[0][2]));
            assert.equal((await fetch(root + '/api/admin/station-briefing/autofix/decisions/d9/answer', { method: 'POST', headers: H, body: '{"choice":"block"}' })).status, 404);
            assert.equal((await fetch(root + '/api/station-briefing/automation/autofix-answers', { headers: H })).status, 401, '자동화 열쇠만');
            const aj = await (await fetch(root + '/api/station-briefing/automation/autofix-answers', { headers: AJ })).json(); assert.equal(aj.count, 1); assert.deepStrictEqual(aj.known, [{ id: 'd0', status: 'block' }]);
            assert.equal((await fetch(root + '/api/station-briefing/automation/autofix-decisions', { method: 'POST', headers: AJ, body: '{"decisions":[{"title":"x"}]}' })).status, 200);
            assert.equal((await fetch(root + '/api/station-briefing/automation/autofix-decisions', { method: 'POST', headers: AJ, body: '{}' })).status, 400);
            const sj = await (await fetch(root + '/api/admin/station-briefing/status', { headers: H })).json(); assert.deepStrictEqual(sj.autofixBrief, { pendingFix: [], decisions: [] });
        } finally { server.close(); }
    });
    await check('[§11.10.62] 화면 — 결정 상태 글 · 처리한 오류(늦은 것부터·누가 어떻게) · 처리 안 된 오류 꼬리표(고침 PR 머지 대기·결정 대기)', () => {
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const A = sandbox.window.renderStationBriefingAdmin;
        assert.equal(A.decisionState({ answer: null }), null);
        assert.ok(/다음 새벽 05:48 세션이 반영/.test(A.decisionState({ answer: { choice: 'allow', at: '2026-11-22T10:00:00+09:00' } })));
        assert.ok(/처리 완료로 닫았습니다/.test(A.decisionState({ answer: { choice: 'block', at: '2026-11-22T10:00:00+09:00' }, result: 'block', handledAt: 'x' })));
        assert.ok(/PR #22/.test(A.decisionState({ answer: { choice: 'other', text: '조건부', at: '2026-11-22T10:00:00+09:00' }, handledAt: '2026-11-23T06:20:00+09:00', handledPr: 'https://github.com/cantatapream/SEAGNAL/pull/22' })));
        assert.ok(/반영하지 못했습니다/.test(A.decisionState({ answer: { choice: 'allow', at: 'a' }, deferredAt: '2026-11-23T06:20:00+09:00' })));
        // 2026-12-10 끝난 결정 한 줄 · 다음 자동 점검 글
        assert.equal(A.decisionShort({ answer: { choice: 'allow', at: 'a' }, handledAt: '2026-12-09T06:46:00+09:00', handledPr: 'https://github.com/cantatapream/SEAGNAL/pull/1697' }), '맞다 — 허용 · 반영(PR #1697) · 12-09 06:46');
        assert.equal(A.decisionShort({ answer: { choice: 'block', at: 'a' }, result: 'block', handledAt: '2026-12-08T22:50:00+09:00' }), '아니다 — 막기 · 그 오류를 닫음 · 12-08 22:50');
        assert.equal(A.decisionShort({ answer: { choice: 'other', text: 'x', at: 'a' }, handledAt: '2026-12-08T22:50:00+09:00' }), '기타 의견 · 끝남 · 12-08 22:50');
        assert.equal(A.nextAutofixText(Date.parse('2026-12-10T05:47:00+09:00')), '오늘 05:48');
        assert.equal(A.nextAutofixText(Date.parse('2026-12-10T05:48:00+09:00')), '내일 05:48');
        assert.equal(A.nextAutofixText(Date.parse('2026-12-10T19:14:00+09:00')), '내일 05:48');
        assert.equal(A.nextAutofixText(Date.parse('2026-12-10T23:59:00+09:00')), '내일 05:48');
        assert.equal(A.nextAutofixText(Date.parse('2026-12-11T00:10:00+09:00')), '오늘 05:48');
        // 사장님 할 일(§11.10.76 독립 검토 중1) — 보류·유형 없는 결정은 waiting 에 들어 있다 · 머지 버튼·검사 실패·충돌·상태 모름 PR · 못 읽으면 null(「없음」이라 말하지 않음)
        assert.equal(JSON.stringify(A.ownerTodo({ waiting: 0, pendingFix: [{ pr: 7, status: 'waiting' }, { pr: 8, status: 'merged' }] })), '[]');   // vm 안 배열 — 글로 견준다
        const LL = { exports: [{ id: 'E1', groups: [{ code: 'G01', open: 2 }, { code: 'G02', resolved: { at: '2026-12-01T00:00:00Z', by: 'merge' } }] }] };
        assert.equal(A.ownerTodo({ waiting: 2, pendingFix: [{ pr: 9, status: 'needs_human' }, { pr: 10, status: 'failed_checks' }, { pr: 11, status: 'conflict_fixing' }, { export_id: 'E1', codes: ['G01'], pr: 12, status: null }] }, LL).join('|'), '「정하실 것」 2건에 답|PR #9 머지 버튼|PR #10 검사 실패 확인|PR #11 충돌 확인|PR #12 GitHub 에서 상태 확인');
        // 2026-12-11 사용자 화면 — 이미 머지돼 PR 저장소(최근 30개)에서 빠진 옛 고침 PR 13개가 「상태 확인」으로 떴다: 그 PR 이 고친 유형이 처리 완료(G02)거나 기록에 없으면(E0) 할 일이 아니다
        assert.equal(JSON.stringify(A.ownerTodo({ waiting: 0, pendingFix: [{ export_id: 'E1', codes: ['G02'], pr: 1559, status: null }, { export_id: 'E0', codes: ['G01'], pr: 1569, status: null }] }, LL)), '[]', '이미 처리된·사라진 유형의 옛 PR 은 할 일 아님');
        assert.equal(JSON.stringify(A.ownerTodo({ waiting: 0, pendingFix: [{ export_id: 'E1', codes: ['G01'], pr: 12, status: null }] })), '[]', '오류 기록을 못 받으면 상태 모르는 PR 을 할 일로 세지 않는다 — 머지 버튼·결정은 그대로 센다');
        assert.equal(A.ownerTodo(null), null); assert.equal(A.ownerTodo({ pendingFix: [] }), null, '옛 서버(waiting 없음)');
        assert.equal(A.resolvedHow({ by: 'auto', note: '세션 판정: AI 가 실제로 규칙을 어김 — 고칠 코드 없음' }), '세션 판정: AI 가 실제로 규칙을 어김 — 고칠 코드 없음');
        assert.equal(A.resolvedHow({ by: 'merge', note: 'v25' }), '검사기 고침(머지) — v25'); assert.equal(A.resolvedHow({ by: 'manual' }), '관리자 버튼');
        const L = { exports: [{ id: 'E2', groups: [{ code: 'G01', family: 'number', count: 11, resolved: { at: '2026-11-23T06:00:00+09:00', by: 'auto', note: '세션 판정: AI' } }, { code: 'G04', family: 'place', count: 5, resolved: null }] },
            { id: 'E1', groups: [{ code: 'G02', family: 'shape:sea-too-long', count: 7, resolved: { at: '2026-11-21T09:58:00+09:00', by: 'merge', note: 'v25' } }] }] };
        const rows = A.processedRows(L); assert.deepStrictEqual(Array.from(rows, (x) => x.code), ['G01', 'G02'], '늦은 것부터 · 안 닫힌 유형은 빠짐'); assert.equal(rows[1].how, '검사기 고침(머지) — v25');
        const tg = A.familyTags(L, { pendingFix: [{ export_id: 'E2', codes: ['G04'], pr: 21, status: 'waiting' }], decisions: [{ export_id: 'E1', group: 'G02', answered: false }] });
        assert.equal(tg.place.text, '고침 — PR #21 머지 대기'); assert.equal(tg['shape:sea-too-long'], undefined, 'E1 G02 는 이미 처리 완료 — 꼬리표 없음');
        assert.ok(/답 받음/.test(A.familyTags({ exports: [{ id: 'E3', groups: [{ code: 'G04', family: 'place', count: 2, open: 2, resolved: null }] }] }, { decisions: [{ export_id: 'E3', group: 'G04', answered: true }] }).place.text));
        assert.deepStrictEqual(Object.keys(A.familyTags(L, null)), [], '꼬리표 재료가 없으면 「세션 처리 전」(화면 기본)');
        // 독립 검토 중5 — 처리 완료된 유형엔 옛 PR 꼬리표 안 붙음 · 결정 대기가 먼저 · PR 상태 모름은 그렇게 밝힘
        assert.equal(A.familyTags(L, { pendingFix: [{ export_id: 'E1', codes: ['G02'], pr: 9, status: 'merged' }] })['shape:sea-too-long'], undefined, 'E1 G02 는 이미 처리 완료');
        const L2 = { exports: [{ id: 'E3', groups: [{ code: 'G04', family: 'place', count: 2, open: 2, resolved: null }] }] };
        assert.ok(/사장님 결정 대기/.test(A.familyTags(L2, { pendingFix: [{ export_id: 'E3', codes: ['G04'], pr: 21, status: 'waiting' }], decisions: [{ export_id: 'E3', group: 'G04', answered: false }] }).place.text), '결정 대기가 먼저');
        assert.ok(/상태를 알 수 없음/.test(A.familyTags(L2, { pendingFix: [{ export_id: 'E3', codes: ['G04'], pr: 21, status: null }] }).place.text));
    });
    await check('[§11.10.48-7] 화면 md — 누적 md(내보내기 번호·처리 완료 기록 방법·저장소 파일 경로·유형별 요약·날짜별·유형 번호 칸·탈락 글) · 서버 유형 열쇠가 모두 한글로 풀림 · 실행별 md 에 「(처리 완료)」', () => {
        const sandbox = { window: {} }; require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8'), sandbox);
        const A = sandbox.window.renderStationBriefingAdmin;
        const e1 = { id: 'e1', ...ve('2026-11-15T16:51:00+09:00', '인천해양경찰서|강화파출소', 'shape:sea-sentences-2', { text: { land: null, sea: '해상 글.' }, allowed: { numbers: ['1.5m'], multipliers: { sea: [], land: [] } } }) };
        const e2 = { id: 'e2', ...ve('2026-11-14T22:20:00+09:00', '군산해양경찰서|해망파출소', 'number:0.5~1.5m'), edition: 'night' };
        const data = { export: { id: 'E20261115-221034', at: '2026-11-15T22:10:34+09:00', groups: [{ code: 'G01', family: 'shape:sea-sentences', ids: ['e1'], count: 1, stations: 1, top: [['강화파출소', 1]], values: [['2', 1]], first: e1.at, last: e1.at }, { code: 'G02', family: 'number', ids: ['e2'], count: 1, stations: 1, top: [['해망파출소', 1]], values: [['0.5~1.5m', 1]], first: e2.at, last: e2.at }] }, errors: [e2, e1] };
        const md = A.cumulativeMarkdown(data, K('2026-11-15T22:10'));
        assert.ok(md.startsWith('# 연안 안전 브리핑 — AI 브리핑 누적 오류(처리 완료 전 전부)\n'));
        assert.ok(md.includes('- 내보내기 번호: `E20261115-221034`') && md.includes('- 건수: 오류 2건 · 유형 2개 · 실행 2번') && md.includes('2026-11-14 ~ 2026-11-15'));
        assert.ok(md.includes('`local_server/config/station_briefing_resolved.json`') && md.includes('{ "export": "E20261115-221034", "groups": ["G01", "G03"]'), '처리 완료 기록 방법');
        assert.ok(md.includes('| G01 | 해상 분석 문장 수가 3\\~5문장이 아님 (shape:sea-sentences) | 1 | 강화 1 (1곳) |'), md);
        assert.ok(md.includes('「0.5\\~1.5m」 1'), '표 칸의 ~ 는 이스케이프(GFM 취소선 방지 — 검토 ⑬)');
        assert.ok(md.indexOf('### 2026-11-15 — 오류 1건') < md.indexOf('### 2026-11-14 — 오류 1건'), '최근 날짜부터');
        assert.ok(md.includes('#### 16:51 시작 · 17:30 판 · 2026-11-15 — 1건') && md.includes('#### 22:20 시작 · 23:00 판 · 2026-11-14 — 1건'));
        assert.ok(md.includes('| 인천해양경찰서 강화파출소 | 1번째 시도(ChatGPT) | G01 | shape:sea-sentences-2 |'), '유형 번호 칸');
        assert.ok(md.includes('## 탈락한 AI 글') && md.includes('해상 글.'), '탈락 글 절');
        // 서버가 만드는 유형 열쇠(검사 열쇠 전부 · 호출·시간 초과·실행 실패)가 모두 한글로 풀리는가 — 열쇠가 그대로 나오면 풀리지 않은 것
        const codes = ['shape:land-sentences-2', 'shape:sea-too-long-470', 'shape:land-no-conclusion', 'shape:land-missing', 'shape:sea-missing', 'shape:land-not-allowed', 'word:level-need:주의 필요', 'word:기준', 'word:reason-twice', 'word:tag-reason', 'markup', 'missing:station', 'parse', 'number:hangul:세 곳', 'number:3m', 'multiplier:1.2배', 'place:x', 'level:주의>1', 'level-para:주의>1', 'level-last:없음≠2', 'level-max:주의≠1', 'fact:결빙', 'label:「주의」', 'forbidden:안전 단정', 'forbidden:결론과 다른 단정', 'forbidden:출항 지시', 'forbidden:절대', 'required:land'];
        for (const c of codes) { const f = EL.codeFamily(c); assert.notEqual(A.familyText(f), f, '풀리지 않은 유형 ' + f); }
        for (const e of [{ stage: 'call', provider: 'vm', reason: 'vm 시간초과(320초)' }, { stage: 'parse', provider: 'gemini', reason: 'bad json' }, { stage: 'deadline' }, { stage: 'run', reason: 'k 실행 실패(1번째): ENOSPC' }]) { const f = EL.familiesOf(e)[0]; assert.notEqual(A.familyText(f), f, f); }
        assert.equal(A.familyText('@call:vm:vm 시간초과(#초)'), 'AI 호출 실패(ChatGPT) — vm 시간초과(#초)');
        assert.ok(A.errorsMarkdown([{ ...e1, resolved: true }], K('2026-11-15T22:10'), { days: 3 }).includes('| (처리 완료) 1번째 시도(ChatGPT) — '), '실행별 md 의 처리 완료 표시');
    });
    await check('[§11.10.48-8] 독립 검토 반영(순수) — 유형은 넣을 때 정해 둠(규칙이 바뀌어도 처리 완료가 되살아나지 않음) · 상한은 처리 완료된 것부터 · 탈락 글은 처리 안 된 것 최근 5,000건만 · 새 번호는 넘겨받은 번호보다 크게 · 내보내기 목록(남은 것 전부)·지워진 수·남은 오류 수(중복 없이)', () => {
        const now = K('2026-11-15T22:10');
        // 규칙이 바뀌어도: 넣을 때 fam 을 정해 둔다 → reason 을 바꿔도(= 규칙이 다르게 읽어도) 처리 완료 그대로
        const lg = EL.emptyLog(); EL.append(lg, [ve('2026-11-15T16:51:00+09:00', 'a|b', 'shape:sea-sentences-2')], now);
        assert.deepStrictEqual(lg.errors[0].fam, ['shape:sea-sentences']);
        const ex = EL.exportOpen(lg, now); EL.resolve(lg, ex.exp.id, null, 'manual', '', now);
        lg.errors[0] = { ...lg.errors[0], reason: 'shape:sea-sentences-2,새규칙:x' }; assert.equal(EL.isOpen(lg.errors[0]), false, '되살아나지 않음');
        // 상한 — 처리 완료된 것부터 지움(처리 안 된 오래된 것은 남김)
        const big = EL.emptyLog(), N = EL.LOG_HARD_CAP;
        big.errors = [{ id: 'e1', fam: ['place'], at: '2026-11-01T07:00:00+09:00', stage: 'validate', reason: 'place:old-open' }].concat(Array.from({ length: N - 1 }, (_, i) => ({ id: 'e' + (i + 2), fam: ['place'], resolved: { place: 'E1' }, at: '2026-11-02T07:00:00+09:00', stage: 'validate', reason: 'place:x' })));
        EL.append(big, [ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:new1'), ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:new2')], now);
        assert.equal(big.errors.length, N); assert.ok(big.errors.some((e) => e.reason === 'place:old-open'), '처리 안 된 오래된 오류는 남음'); assert.equal(big.capped.dropped, 2);
        // 탈락 글 — 처리 안 된 것 최근 LOG_TEXT_KEEP 건만
        const t = EL.emptyLog(); EL.append(t, Array.from({ length: EL.LOG_TEXT_KEEP + 2 }, (_, i) => ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:' + i, { text: { sea: 's' } })), now);
        assert.deepStrictEqual([t.errors.filter((e) => e.text).length, t.errors.filter((e) => e.textDropped).length, !!t.errors[0].textDropped, !!t.errors[t.errors.length - 1].text], [EL.LOG_TEXT_KEEP, 2, true, true]);
        // 번호 — 넘겨받은 오류에 e7 이 있으면 새 번호는 e8 부터(깨진 기록을 되살릴 때 겹치지 않게 — 검토 ①)
        const r = EL.emptyLog(); const out = EL.append(r, [{ id: 'e7', ...ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:a') }, ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:b')], now);
        assert.deepStrictEqual(out.map((e) => e.id), ['e7', 'e8']);
        // 내보내기 목록 — 남은 것이 있는 내보내기는 10개가 넘어도 모두, 끝난 것은 최근 5개 · 지워진 수 · 남은 오류 수(유형이 둘인 오류는 한 번)
        const x = EL.emptyLog(); EL.append(x, [ve('2026-11-15T16:51:00+09:00', 'a|b', 'place:p,number:3m'), ve('2026-11-15T16:51:00+09:00', 'a|c', 'place:q')], now);
        const first = EL.exportOpen(x, now).exp.id; for (let i = 0; i < 12; i++) EL.exportOpen(x, now + (i + 1) * 1000);
        let sm = EL.summary(x, now, []);
        assert.equal(sm.exports.length, 13, '남은 것 있는 내보내기 13개 모두'); assert.ok(sm.exports.some((e) => e.id === first)); assert.equal(sm.exports[0].openErrors, 2, '오류 2건(유형 3칸이지만)');
        x.errors = x.errors.filter((e) => e.reason !== 'place:q');   // 보관 기간으로 지워진 셈
        sm = EL.summary(x, now, []); const g = sm.exports.find((e) => e.id === first).groups.find((gg) => gg.family === 'place');
        assert.deepStrictEqual([g.count, g.open, g.gone], [2, 1, 1]);
    });
    await check('[§11.10.48-9] 독립 검토 반영(서비스) — 깨진 기록은 최근 3일로 되살리되 번호가 겹치지 않고 「되살림」 알림 · 일시적 읽기 실패는 파일을 치우지 않고 상태는 「읽지 못함」 · 누적 기록 쓰기 실패여도 실행 실패 기록(재시도 대기)은 저장', async () => {
        const d = fs.mkdtempSync(path.join(tmp, 'errlog9-')); const clock = K('2026-10-17T08:00');
        I.writeJson(path.join(d, 'state.json'), { done: [], errors: [{ id: 'e5', fam: ['place'], ...ve('2026-10-17T07:00:00+09:00', '제주해양경찰서|한림파출소', 'place:옛날') }] });
        fs.writeFileSync(path.join(d, 'error_log.json'), '{');
        const mk = () => SB.createService({ dir: d, clock: () => clock, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] },
            adapters: { vm: { available: () => true, call: async () => { throw new Error('down'); } }, gemini: { available: () => false } } });
        const s1 = mk(); let st = s1.status();
        assert.ok(st.errorLog.recovered && /^error_log\.broken-/.test(st.errorLog.recovered.file), '되살림 알림'); assert.equal(st.errorLog.open, 1, '최근 3일 오류(e5)로 되살림');
        const lg = I.readJson(path.join(d, 'error_log.json')); assert.deepStrictEqual(lg.errors.map((e) => e.id), ['e5']); assert.equal(lg.seq, 5, '다음 번호는 e6 — 겹치지 않음');
        // 일시적 읽기 실패(EIO 흉내 — 기록 자리를 폴더로) → 상태는 응답하되 누적 칸만 「읽지 못함」, 아무것도 치우지 않음
        const d2 = fs.mkdtempSync(path.join(tmp, 'errlog9b-')); I.writeJson(path.join(d2, 'state.json'), { done: [], errors: [] }); fs.mkdirSync(path.join(d2, 'error_log.json'));
        const s2 = SB.createService({ dir: d2, clock: () => clock, risk: fakeRisk, marine: fakeMarine, loadStations: () => fakeStations, alertsFile: path.join(d2, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } } });
        st = s2.status(); assert.ok(st.errorLog.unavailable, '읽지 못함: ' + JSON.stringify(st.errorLog)); assert.ok(Array.isArray(st.errors) && st.config, '상태 응답은 그대로');
        assert.ok(fs.statSync(path.join(d2, 'error_log.json')).isDirectory() && !fs.readdirSync(d2).some((f) => /broken/.test(f)), '치우지 않음');
        // 쓰기 실패여도 실행 실패 기록(재시도 대기)은 저장 — 실행이 던지는 경우(어댑터 아님: 관할 목록이 던짐)
        const d3 = fs.mkdtempSync(path.join(tmp, 'errlog9c-')); I.writeJson(path.join(d3, 'state.json'), { done: ['2026-10-16|night'] }); fs.mkdirSync(path.join(d3, 'error_log.json'));
        const s3 = SB.createService({ dir: d3, clock: () => K('2026-10-17T06:50'), risk: fakeRisk, marine: fakeMarine, loadStations: () => { throw new Error('관할 목록 실패'); }, alertsFile: path.join(d3, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } }, adminPush: async () => ({ delivered: true }) });
        const r = await s3.tick(); assert.ok(r.failed, JSON.stringify(r));
        const st3 = I.readJson(path.join(d3, 'state.json')); assert.equal(st3.failures[r.failed].count, 1, '재시도 대기 기록이 저장됨(매분 다시 실행 안 함)');
        assert.ok(st3.errors.some((e) => e.stage === 'run' && !e.id), '오류는 번호 없이 최근 3일 목록에');
        assert.ok(s3.status().errorLog.writeIssue && /누적 오류 기록에 쓰지 못함/.test(s3.status().errorLog.writeIssue.what), '쓰기 실패 알림');
        // 기록이 다시 되면 번호 없던 오류도 함께 들어감
        fs.rmdirSync(path.join(d3, 'error_log.json')); const s3b = SB.createService({ dir: d3, clock: () => K('2026-10-17T07:01'), risk: fakeRisk, marine: fakeMarine, loadStations: () => { throw new Error('관할 목록 실패'); }, alertsFile: path.join(d3, 'none.json'), hazardFeatures: () => [], kma: () => null, tideDeps: { anchors: [] }, adapters: { vm: { available: () => false }, gemini: { available: () => false } }, adminPush: async () => ({ delivered: true }) });
        s3b.status(); assert.ok(I.readJson(path.join(d3, 'state.json')).errors.every((e) => e.id), '처음 읽을 때 번호 없던 오류도 옮김');
    });
    await check('[§11.10.48-10] 화면 — 누적 칸: 읽지 못함·되살림·쓰기 실패는 빨간 줄(초록 「없습니다」 아님) · 지워진 것은 「다른 내보내기로 처리」가 아님', () => {
        const src = fs.readFileSync(path.join(__dirname, '../../client/js/admin/admin_station_briefing.js'), 'utf8');
        assert.ok(/if \(L\.unavailable\) \{ red\(/.test(src) && /data-sb-open-recovered/.test(src) && /data-sb-open-write/.test(src));
        assert.ok(/g\.gone >= g\.count \? '보관 기간·상한으로 모두 지워짐'/.test(src));
    });
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
