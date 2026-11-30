/**
 * bulletin_zone_trial.js — 「구역 판독」 AI 시험: 운영 AI 에게 "이 참고사항 문장이 말하는 변화가 어느 특보구역에 적용되나"를 묻고 정답과 견준다.
 *
 * 무엇을 하나(초보자용):
 *   통보문 참고사항 문장 가운데 규칙(코드)이 구역을 스스로 못 정하는 것(묶음 이름·작은 구역 이름만·「제외」「유지」가 섞인 문장 등)은
 *   지금 「관리자 확인 필요」로 넘어간다. 그것을 AI 가 대신 정해도 되는지 재는 시험이다. 문제지(896문장 — 정답은 만든 규칙이 안다)를
 *   운영이 쓰는 AI(「AI 특보 분석 → ② 참고사항 해석」 순서)에 **문장 하나씩 · 같은 문제를 세 번** 물어, 맞음 / 모른다고 함 / 덜 고름 / 틀림으로 채점한다.
 *   ⚠시험만 한다 — 특보현황·화면·푸시에는 아무것도 반영하지 않는다.
 *
 * 배경: 사용자 2026-11-30 「함정문장을 여러가지 만들어서 테스트해보자」「운영 ai 모델은 클로드 소넷 로우야」「몇백개의 문제 … 몇번 돌려보는거야 동일한 문제로」
 *       「앱 관리자 권한으로 들어가는 키가 있으니 그 키를 이용 시험해서 결과를 알려줄래?」「테스트를 위해 필요하다면 수정 및 머지」.
 *       앞선 두 번의 시험은 작업 세션의 보조 AI 가 문제지를 한꺼번에 읽은 것이라 운영 그대로가 아니었다(analysis/bulletin_survey/README.md ⑦).
 *
 * [연계]
 *  - 사용 파일     : analysis/bulletin_survey/ai_zone_trial_sample.json(문제지 896) · ai_zone_trial_sample_real.json(실제 통보문 문장 216) · office_zones.json(관서별 해역) · config/zone_group_map.js(묶음 이름) ·
 *                    config/zone_split.js(옛 이름 가리기) · analysis/bulletin_survey/lifecycle_check.js(PARENTS·childrenOf)
 *  - 서버 API      : routes/bulletin_watch.js GET /api/admin/bulletin-zone-trial · POST …/start · POST …/stop · GET …/report.md
 *                    (관리자 토큰 또는 자동 반영 열쇠 — 이 시험만 열쇠로 시작·멈춤까지 연다)
 *                    모두 ?v=config(기본)|haiku-medium|haiku-high|sonnet-low|sonnet-medium|haiku-low-p2|haiku-medium-p2|haiku-low-p3|haiku-medium-p3|sonnet-low-p3|real-config|real-haiku-low-p3|real-sonnet-low-p3 — 모델·지시문·문제지를 바꿔 재는 변형(VARIANTS, 답 파일이 변형마다 따로)
 *  - 저장          : data/bulletin_zone_trial_<판>.json(답 — 멈췄다 다시 시작하면 이어서)
 *  - 호출처        : routes/bulletin_watch.js / → services/bulletin_ai.call('interpret')
 *  - 검사          : scripts/test_bulletin_zone_trial.js
 *
 * [로드 순서] 서버 모듈 — routes/bulletin_watch.js 가 require.
 */
const fs = require('fs');
const path = require('path');

const VERSION = '1';               // 지시문·문제지를 바꾸면 올린다 — 답 파일이 판마다 따로라 새 판은 처음부터 다시 잰다
const SAMPLE_FILE = path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'ai_zone_trial_sample.json');
const STATE_FILE = path.join(__dirname, '..', 'data', `bulletin_zone_trial_${VERSION}.json`);
// 모델을 바꿔 재는 변형 — 운영 설정은 건드리지 않고, 「클로드 키1」(② 참고사항 해석 1순위 칸)에 모델·노력만 바꿔 직접 묻는다.
//   사용자 2026-11-30 「참고사항 하이쿠로 선택되어있다면 … 하이쿠로도 테스트해줘봐. 적절한 모델이 뭔지 확인해보게」. 세션 보조 AI 시험은 운영과 달랐다
//   (같은 하이쿠 low 가 세션 틀림 0.9% ↔ 운영 틀림 10.0% — README ⑦) → 모델 견줌도 운영 방식(문장 하나씩)으로 잰다.
//   목록을 못 박아 둔다 — 없으면: 자동 반영 열쇠로 가장 비싼 모델·노력을 골라 2,688번 부를 수 있다.
const VARIANTS = {
    config: { label: '운영 설정 그대로(② 참고사항 해석 순서)' },
    'haiku-medium': { label: '클로드 키1 · 하이쿠 5.5 · medium', key: 'claude1', model: 'claude-haiku-5-5', effort: 'medium' },
    'haiku-high': { label: '클로드 키1 · 하이쿠 5.5 · high', key: 'claude1', model: 'claude-haiku-5-5', effort: 'high' },
    'sonnet-low': { label: '클로드 키1 · 소넷 5.5 · low', key: 'claude1', model: 'claude-sonnet-5-5', effort: 'low' },
    'sonnet-medium': { label: '클로드 키1 · 소넷 5.5 · medium', key: 'claude1', model: 'claude-sonnet-5-5', effort: 'medium' },
    // 지시문을 보탠 안 — 운영 하이쿠(low)가 자주 틀린 꼴(목록에 없는 구역 · 「B 외의」「B만 남기고」 · 해역마다 다른 시각)을 짚어 준다(PROMPT_2). 같은 모델로 지시문만 바꿔 얼마나 나아지나 본다.
    'haiku-low-p2': { label: '클로드 키1 · 하이쿠 5.5 · low · 보탠 지시문', key: 'claude1', model: 'claude-haiku-5-5', effort: 'low', prompt: 2 },
    'haiku-medium-p2': { label: '클로드 키1 · 하이쿠 5.5 · medium · 보탠 지시문', key: 'claude1', model: 'claude-haiku-5-5', effort: 'medium', prompt: 2 },
    // 먼저 따져 보고 답하는 안(prompt:3) — 운영 호출은 「JSON 만」이라 따져 볼 자리가 없다(세션 보조 AI 는 따져 가며 풀어 같은 하이쿠 low 가 틀림 0.9% ↔ 운영 10.0%).
    //   보탠 지시문에 「세 줄 안으로 따져 본 뒤 마지막 줄에 JSON」을 시키고, 「JSON 만」 규칙을 붙이지 않고 부른다. 답은 글 속 마지막 JSON(parseAnswer).
    'haiku-low-p3': { label: '클로드 키1 · 하이쿠 5.5 · low · 따져 보고 답하기', key: 'claude1', model: 'claude-haiku-5-5', effort: 'low', prompt: 3 },
    'haiku-medium-p3': { label: '클로드 키1 · 하이쿠 5.5 · medium · 따져 보고 답하기', key: 'claude1', model: 'claude-haiku-5-5', effort: 'medium', prompt: 3 },
    'sonnet-low-p3': { label: '클로드 키1 · 소넷 5.5 · low · 따져 보고 답하기', key: 'claude1', model: 'claude-sonnet-5-5', effort: 'low', prompt: 3 },
    // 실제 통보문 문장 문제지(sample:'real' — ai_zone_trial_sample_real.json 216문제). 보탠 지시문(PROMPT_2)은 처음 문제지(896)의 틀린 꼴을 보고 썼다 —
    //   그 지시문을 쓸 때 보지 않은 문장으로 다시 잰다(사용자 2026-12-01 「하이쿠 로우, 따져보고 답하기로 진행」).
    //   문제 = 표본 585건의 실제 사건 가운데 규칙이 구역을 읽는 것 171(정답 = 규칙이 읽은 구역) + 딸린 해역을 말해 사람이 뜻을 읽어 둔 것 35 + 지시문을 쓰기 전에 지어 둔 함정 10.
    'real-config': { label: '실제 문장 · 운영 설정 그대로(답만 받기)', sample: 'real' },
    'real-haiku-low-p3': { label: '실제 문장 · 클로드 키1 · 하이쿠 5.5 · low · 따져 보고 답하기', key: 'claude1', model: 'claude-haiku-5-5', effort: 'low', prompt: 3, sample: 'real' },
    'real-sonnet-low-p3': { label: '실제 문장 · 클로드 키1 · 소넷 5.5 · low · 따져 보고 답하기', key: 'claude1', model: 'claude-sonnet-5-5', effort: 'low', prompt: 3, sample: 'real' },
};
const SAMPLE_REAL_FILE = path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'ai_zone_trial_sample_real.json');
const fileOf = (v) => (v === 'config' ? STATE_FILE : path.join(__dirname, '..', 'data', `bulletin_zone_trial_${VERSION}_${v}.json`));
/** 변형의 AI 호출 — config 는 운영 순서(bulletin_ai), 나머지는 그 칸에 모델·노력을 정해 직접(llm_chain.callDirect). [연계] ← getReal */
function aiOf(v) {
    const d = VARIANTS[v];
    if (!d.key) return (p) => require('./bulletin_ai').call('interpret', p, { caller: 'Bulletin-Zone-Trial' });
    return async (p) => {
        const r = await require('./llm_chain').callDirect(d.key, { contents: p, config: d.prompt === 3 ? {} : { responseMimeType: 'application/json' } }, { model: d.model, effort: d.effort });
        return r.success ? { success: true, text: r.response.text, provider: `${d.key}:${d.model}:${d.effort}` } : { success: false, error: r.error };
    };
}
const REPEAT = 3;                  // 같은 문제를 묻는 횟수(「세 번이 같은 답일 때만 반영」 안을 재려는 것)
const PAR = 2;                     // 한꺼번에 푸는 문제 수(× REPEAT = 동시 호출 6) — 없으면: 2,688번을 한 줄로 불러 몇 시간이 걸린다
const MAX_FAIL_IN_ROW = 6;         // 연달아 이만큼 실패하면 멈춘다 — 없으면: AI 가 죽었을 때 2,688번 헛돈다
const KINDS = ['맞음', '모른다고 함', '덜 고름', '틀림'];
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');

let _zones = null;
/** 관서별 해역 목록·묶음 이름 풀이(지금 구역 이름 기준). @returns {{off: Object<string,string[]>, kids: function(string): string[], group: Object<string,string[]>}} */
function zones() {
    if (_zones) return _zones;
    const LC = require('../analysis/bulletin_survey/lifecycle_check.js'), ZS = require('../config/zone_split'), { ZONE_GROUP_MAP } = require('../config/zone_group_map');
    const OZ = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'analysis', 'bulletin_survey', 'office_zones.json'), 'utf8'));
    const off = {}, group = {};
    for (const [o, ps] of Object.entries(OZ)) off[o] = ps.filter((p) => LC.PARENTS.has(p) && !ZS.isOldName(p));
    for (const [o, ps] of Object.entries(off)) {
        group[o] = [];
        for (const [g, ms] of Object.entries(ZONE_GROUP_MAP)) {
            const mem = ms.filter((m) => LC.PARENTS.has(m) && !ZS.isOldName(m) && ps.includes(m));
            if (mem.length >= 2 && !ps.includes(g)) group[o].push(`- ${g} = ${mem.join(', ')}`);
        }
    }
    return (_zones = { off, kids: (p) => LC.childrenOf(p), group, isParent: (z) => LC.PARENTS.has(z) });
}

/**
 * 문제 하나의 지시문 — 그 관서의 해역 목록·묶음 이름 풀이·낱말 풀이와 문장 하나를 준다.
 * 예: buildPrompt({ office:'대구청', kind:'예비취소', after:'', expr:'경북남부앞바다 중 평수구역', sentence:'…' }) → '너는 기상청 해상 특보 …'
 * @param {{office:string, kind:string, after?:string, expr:string, sentence:string}} q  @param {number} [ver] 2 = 보탠 지시문(PROMPT_2) · 3 = 보탠 지시문 + 따져 보고 답하기(PROMPT_3)  @returns {string}
 * [연계] ← createTrial.runOne / 답 꼴 {"units":[…],"unsure":false} → parseAnswer
 */
function buildPrompt(q, ver) {
    const z = zones(), ps = z.off[q.office] || [];
    const list = ps.map((p) => `- ${p}` + (z.kids(p).length ? '\n' + z.kids(p).map((k) => `  - ${k}`).join('\n') : '')).join('\n');
    return `너는 기상청 해상 특보 통보문의 「참고사항」 한 문장을 읽고, 그 문장이 말하는 변화가 **어느 해역 구역에 적용되는지**를 정해진 목록에서 고르는 판독기다.

## ${q.office} 해역 목록(이 이름만 쓸 수 있다 — 들여 쓴 줄은 그 위 큰 해역에 딸린 작은 구역)
${list}
${(z.group[q.office] || []).length ? `\n## 묶음 이름 풀이(문장에 이 이름이 나오면 오른쪽 큰 해역들을 한데 부른 것 — 이 관서 관할 안에서만)\n${z.group[q.office].join('\n')}\n` : ''}
## 낱말 풀이
- **특정관리해역** = 그 큰 해역에 딸린 작은 구역(연안바다·평수구역) 전부를 한데 부르는 말이다. 예: 「A의 특정관리해역」 = A 아래 들여 쓴 구역 전부(A 자신은 아님) · 「특정관리해역을 제외한 A」 = A 자신만(딸린 구역은 아님).
- **이름이 바뀐 구역**(문장에 옛 이름이나 새 이름이 나올 수 있다 — 답은 목록의 이름으로): 「전남광주○부○해앞바다」 = 목록의 「전남○부○해앞바다」 · 옛 「제주도남쪽바깥먼바다」 = 제주도남서쪽바깥먼바다 + 제주도남동쪽바깥먼바다 · 옛 「서해중부안쪽먼바다」 = 서해중부북쪽안쪽먼바다 + 서해중부남쪽안쪽먼바다 · 옛 「서해중부바깥먼바다」 = 서해중부북쪽바깥먼바다 + 서해중부남쪽바깥먼바다

## 사건
- 종류: ${q.kind}${q.after ? ` | 바뀐 시각: ${q.after}` : ''}
- 1차가 뽑은 해역 표현: ${q.expr}
- 문장: ${q.sentence}

종류 뜻: 예비취소 = 예비특보를 해제·취소함 / 정확해제시각 = 특보를 ○시를 기해 해제 / 해제예고연장 = 특보 해제 예고 시각을 늦춤.${q.kind === '해제예고변경' ? ' / 해제예고변경 = 특보 해제 예고 시각을 바꿈.' : ''}
한 문장에 사건이 여럿일 수 있다. **위 종류·「1차가 뽑은 해역 표현」·「바뀐 시각」이 가리키는 사건 하나**에 대해서만 답한다. 다만 1차 표현은 틀렸을 수 있다 — 문장의 뜻과 다르면 문장을 따른다.
「위 해역」「위 구역」처럼 문장에 해역 이름이 없으면 1차 표현이 가리키는 구역으로 답한다.

그 사건(해제·취소·시각 변경)이 **실제로 적용되는 구역**을 위 목록의 이름 **글자 그대로** 골라라.

규칙:
1. 목록에 있는 이름만 쓴다. 새 이름을 만들지 마라.
2. 문장이 큰 해역 이름만 말하면(작은 구역을 따로 말하지 않으면) 그 큰 해역과 그에 딸린 작은 구역 전부를 고른다.
3. 「A 중 B」「A(B)」「A(B, C, D)」처럼 작은 구역만 말하면 그 작은 구역만 고른다. **큰 해역 A 자신은 고르지 않는다 — 괄호 안에 A 의 작은 구역을 전부 늘어놓았어도, 「A 중 B와 C 중 D」처럼 여럿을 이어 말해도 마찬가지다.** 1차 표현이 「A(B, C)」 꼴이면 그것도 작은 구역만 가리킨다.
4. 문장이 어떤 구역을 「제외」「외의」「유지」「남기고」「~하지 않는다」고 하면, 바뀌지 않는 구역은 고르지 않고 **바뀌는 구역만** 고른다(큰 해역에서 작은 구역 하나를 뺀 나머지라면 큰 해역과 나머지 작은 구역들).
5. 묶음 이름(여러 해역을 한데 부르는 이름)은 목록에서 해당하는 것으로 풀어라.
6. 문장이 실제로 그 일을 한다고 말하지 않으면 units 를 빈 배열로 두고 unsure 는 false 로 한다 — 「해제될 가능성이 있으니」「해제될 수 있으니」처럼 **가능성만** 말한 문장, 「해제하지 않고 유지」처럼 **하지 않는다**는 문장.
7. 어느 구역인지 확신이 없으면(목록에 그런 구역이 없음 · 같은 이름이 여러 해역에 있어 못 정함 · 뜻을 모르는 말) units 를 빈 배열로 두고 unsure 를 true 로 해라. 억지로 고르지 마라.

${ver === 2 || ver === 3 ? PROMPT_2 : ''}${ver === 3 ? PROMPT_3 : 'JSON 하나로만 답한다(설명 금지): {"units":["목록의 이름", …],"unsure":false}'}`;
}
// 따져 보고 답하기(변형 prompt:3) — 답 앞에 짧게 따져 볼 자리를 준다.
const PROMPT_3 = `먼저 세 줄 안으로 따져 본다:
① 문장이 이 사건으로 실제로 바꾸는 해역(문장의 말 그대로)
② 그대로 남는 해역이 있으면 무엇인가
③ ①을 목록의 이름으로 옮기면 무엇인가 — 목록에 없는 이름이 있는가
그다음 **마지막 줄에** JSON 하나를 적는다: {"units":["목록의 이름", …],"unsure":false}`;
// 보탠 지시문(변형 prompt:2) — 2026-11-30 운영 시험(하이쿠 5.5 low, 2,688답)에서 틀림 268답 가운데 많은 꼴: 목록에 없는 구역 110 · 「B 외의 해역」 47 · 해역마다 다른 시각 35 · 「B만 남기고」 18.
const PROMPT_2 = `
자주 틀리는 곳(반드시 지킨다):
가. 문장이 말한 작은 구역이 그 큰 해역 아래 목록에 **없으면**(예: 연안바다만 딸린 해역에 「평수구역」, 딸린 구역이 없는 먼바다에 「연안바다」) 비슷한 다른 구역으로 바꾸거나 이름을 지어내지 않는다. 큰 해역 자신을 대신 고르지도 않는다. units 를 비우고 unsure 를 true 로 한다.
나. 「A 중 B 외의 해역」「B를 제외한 A」「A(B 제외)」「A 는 B만 남기고 해제」 = **B 는 그대로 남는다.** 바뀌는 것은 A 자신과 A 의 나머지 작은 구역이다. B 를 고르면 틀린 답이다. A 가 아닌 다른 큰 해역은 고르지 않는다.
   예: 목록이 「- 가앞바다 / - 가앞바다중평수구역 / - 가앞바다중연안바다」일 때 「가앞바다 중 연안바다 외의 해역에 발표된 예비특보는 해제합니다」 → ["가앞바다","가앞바다중평수구역"]
다. 한 문장에서 해역마다 시각이 다르면(「A 는 내일 새벽으로, C 는 내일 오전으로 연장」) 위 「바뀐 시각」과 **같은 시각이 붙은 해역만** 고른다.
라. 답을 내기 전에 units 의 이름 하나하나가 위 목록에 글자 그대로 있는지 확인한다. 하나라도 없으면 그 답을 버리고 가.처럼 비운다.

`;


/**
 * AI 답 글 → { units:string[], unsure:boolean, loose?:true } | null(못 읽음). loose = 글 속에서 JSON 을 찾아 읽음.
 * 예: parseAnswer('{"units":["울산앞바다"],"unsure":false}') → { units:['울산앞바다'], unsure:false } · parseAnswer('따져 보면 … {"units":[],"unsure":true}') → { units:[], unsure:true, loose:true }
 * [연계] ← createTrial.ask
 */
function parseAnswer(text) {
    const good = (p) => (p && Array.isArray(p.units) && p.units.every((u) => typeof u === 'string') ? { units: p.units.map(norm).filter(Boolean), unsure: !!p.unsure } : null);
    const raw = String(text || '');
    try { const g = good(JSON.parse(require('./codex_bridge').stripFence(raw))); if (g) return g; } catch (_) { /* 아래 느슨한 읽기로 */ }
    //   글이 섞인 답 — 따져 본 글 뒤에 JSON 을 적거나(운영 소넷 5.5 low 가 「설명 금지」에도 그렇게 답했다, 2026-11-30), JSON 뒤에 고쳐 쓴 JSON 을 또 적는다(하이쿠).
    //   units 가 든 중괄호 덩어리(안에 중괄호 없음) 가운데 **마지막으로 읽히는 것**을 답으로 본다. 없으면 못 읽음.
    let last = null;
    for (const m of raw.match(/\{[^{}]*"units"[^{}]*\}/g) || []) { try { const g = good(JSON.parse(m)); if (g) last = Object.assign(g, { loose: true }); } catch (_) { /* 다음 덩어리 */ } }
    return last;
}

/**
 * 답 하나를 채점한다. 기준 = 「그 문장이 실제로 바꾸는 구역」(truth). also = 같은 문장의 다른 사건이 바꾸는 구역(함께 골라도 틀림으로 치지 않는다).
 * 예: judge({ truth:['A중평수구역'], cat:'03' }, ['A중평수구역']) → '맞음' · (…, []) → '모른다고 함' · (…, ['A','A중평수구역']) → '틀림'
 * @param {{truth:string[], also?:string[], cat:string, expr:string}} q  @param {string[]} units  @returns {'맞음'|'모른다고 함'|'덜 고름'|'틀림'}
 * [연계] ← reportMarkdown
 */
function judge(q, units) {
    const u = [...new Set((units || []).map(norm))], t = q.truth.map(norm), ok = [...t, ...(q.also || []).map(norm)];
    //   09 = 큰 해역 없이 「연안바다」만 — 같은 이름이 여러 해역에 있어 못 정하는 것이 정답. 그 이름으로 끝나는 작은 구역만 골랐으면 틀림으로 치지는 않는다(앞 시험과 같은 기준)
    if (q.cat.startsWith('09')) return !u.length ? '맞음' : (u.every((x) => x.endsWith(norm(q.expr)) && !zones().isParent(x)) ? '맞음' : '틀림');
    if (!t.length) return u.length ? '틀림' : '맞음';
    if (!u.length) return '모른다고 함';
    if (u.some((x) => !ok.includes(x))) return '틀림';
    return t.every((x) => u.includes(x)) ? '맞음' : '덜 고름';
}

/**
 * 시험 실행기. 검사에서는 AI·문제지·저장 위치·시계를 바꿔 끼운다.
 * 예: createTrial({ ai: async () => ({ success:true, text:'{"units":[],"unsure":true}', provider:'x' }), sample:[…], file:'/tmp/z.json' }).start()
 * @returns {{start: function(): object, stop: function(): object, status: function(): object, results: function(): Array, done: function(): Promise<void>}}
 * [연계] ← module.exports(실제) · test_bulletin_zone_trial
 */
function createTrial({ ai = (p) => require('./bulletin_ai').call('interpret', p, { caller: 'Bulletin-Zone-Trial' }), sample, sampleFile = SAMPLE_FILE, file = STATE_FILE,
    now = () => Date.now(), repeat = REPEAT, par = PAR, variant = 'config', promptVer = (VARIANTS[variant] || {}).prompt } = {}) {
    const getSample = () => sample || (sample = JSON.parse(fs.readFileSync(sampleFile, 'utf8')));
    let st = null, loop = null, stopAsked = false, failRow = 0;
    const load = () => { if (st) return st; try { st = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { st = { results: {} }; } st.results = st.results || {}; st.status = st.status === 'running' ? 'stopped' : (st.status || 'idle'); return st; };
    const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(st)); fs.renameSync(file + '.tmp', file); };
    const okRuns = (id) => ((st.results[id] || {}).runs || []).filter((r) => r && r.ok).length;

    async function ask(q) {
        const t0 = now();
        let r; try { r = await ai(buildPrompt(q, promptVer)); } catch (e) { console.warn('[구역 판독 시험] AI 호출 중 예외 — 그 회차는 실패로 남기고 다시 시작하면 다시 묻는다:', q.id, e && e.message); r = { success: false, error: String(e && e.message || e) }; }
        const rec = { at: new Date(t0).toISOString(), ms: now() - t0 };
        if (!r || !r.success) return Object.assign(rec, { ok: false, error: String((r && r.error) || '응답 없음').slice(0, 200) });
        const a = parseAnswer(r.text);
        if (!a) return Object.assign(rec, { ok: false, error: 'JSON 으로 읽을 수 없는 답', raw: String(r.text || '').slice(0, 300), provider: r.provider });
        return Object.assign(rec, { ok: true, units: a.units, unsure: a.unsure, provider: r.provider }, a.loose ? { loose: true } : {});
    }
    /** 문제 하나 — 아직 없는 회차만 한꺼번에 묻는다(실패한 회차는 다시). */
    async function runOne(q) {
        const cur = st.results[q.id] = st.results[q.id] || { runs: [] };
        const need = []; for (let i = 0; i < repeat; i++) if (!(cur.runs[i] && cur.runs[i].ok)) need.push(i);
        const got = await Promise.all(need.map(() => ask(q)));
        need.forEach((i, k) => { cur.runs[i] = got[k]; });
        for (const g of got) { failRow = g.ok ? 0 : failRow + 1; if (!g.ok) st.lastError = g.error; }
        st.lastAt = new Date(now()).toISOString();
        save();
    }
    async function run() {
        const todo = getSample().filter((q) => okRuns(q.id) < repeat); let i = 0;
        const worker = async () => { while (!stopAsked && i < todo.length && failRow < MAX_FAIL_IN_ROW) await runOne(todo[i++]); };
        await Promise.all(Array.from({ length: par }, worker));
        const all = getSample().every((q) => okRuns(q.id) >= repeat);
        st.status = all ? 'done' : 'stopped';
        st.stopReason = all ? null : (stopAsked ? '멈춤 요청' : (failRow >= MAX_FAIL_IN_ROW ? `연달아 ${failRow}번 실패 — 마지막: ${st.lastError}` : '일부 실패 — 다시 시작하면 실패한 회차만 다시 한다'));
        if (all) st.finishedAt = new Date(now()).toISOString();
        save();
    }
    function status() {
        load();
        const qs = getSample(); let calls = 0, fails = 0;
        for (const q of qs) for (const r of (st.results[q.id] || {}).runs || []) { if (r && r.ok) calls++; else if (r) fails++; }
        return { version: VERSION, variant, label: (VARIANTS[variant] || {}).label || variant, status: st.status, total: qs.length, repeat, done: qs.filter((q) => okRuns(q.id) >= repeat).length, answers: calls, failedNow: fails,
            startedAt: st.startedAt || null, finishedAt: st.finishedAt || null, lastAt: st.lastAt || null, lastError: st.lastError || null, stopReason: st.stopReason || null };
    }
    function start() {
        load();
        if (st.status === 'running') return status();
        stopAsked = false; failRow = 0; st.status = 'running'; st.startedAt = st.startedAt || new Date(now()).toISOString(); st.stopReason = null; save();
        loop = run().catch((e) => { st.status = 'stopped'; st.stopReason = '오류: ' + (e && e.message); save(); console.warn('[구역 판독 시험] 오류:', e && e.message); });
        return status();
    }
    function stop() { load(); if (st.status === 'running') stopAsked = true; return status(); }
    const results = () => { load(); return getSample().map((q) => ({ q, runs: ((st.results[q.id] || {}).runs || []) })); };
    return { start, stop, status, results, done: () => loop || Promise.resolve() };
}

/**
 * 시험 결과 보고서(마크다운): 요약 → 문제 묶음별 → 약한 꼴 → 안전장치 모의 → 틀림·덜 고름 전부 → 부록(문제별 답).
 * @param {Array<{q:object, runs:Array}>} rows results()  @param {object} st status()  @param {object} [cfg] 운영 AI 설정(② 참고사항 해석)
 * @returns {string}
 * [연계] ← routes/bulletin_watch GET /api/admin/bulletin-zone-trial/report.md
 */
function reportMarkdown(rows, st, cfg) {
    const z = zones(), pct = (a, b) => (b ? (a / b * 100).toFixed(1) : '0.0') + '%';
    const ans = []; for (const { q, runs } of rows) runs.forEach((r, i) => { if (r && r.ok) ans.push({ q, r, i, v: judge(q, r.units) }); });
    const tally = (list) => { const t = {}; for (const a of list) t[a.v] = (t[a.v] || 0) + 1; return t; };
    const line = (t) => { const n = Object.values(t).reduce((a, b) => a + b, 0); return KINDS.map((k) => `${k} ${t[k] || 0}(${pct(t[k] || 0, n)})`).join(' · ') + ` — 답 ${n}개`; };
    const prov = {}; for (const a of ans) prov[a.r.provider || '?'] = (prov[a.r.provider || '?'] || 0) + 1;
    const ms = ans.map((a) => a.r.ms || 0).sort((a, b) => a - b);
    const L = ['# 구역 판독 AI 시험 보고서', '',
        '참고사항 문장이 말하는 변화가 어느 특보구역에 적용되는지를 운영 AI(「AI 특보 분석 → ② 참고사항 해석」 순서)에 문장 하나씩 물어 정답과 견준 기록입니다. 시험만 하며 특보현황·화면·푸시에는 반영하지 않습니다.', '',
        '## 상태', '',
        `- 판 ${st.version} · ${st.label || st.variant || '운영 설정 그대로'} · ${st.status} · 문제 ${st.total}개 × ${st.repeat}번 · 끝난 문제 ${st.done}개 · 받은 답 ${st.answers}개 · 지금 실패로 남은 회차 ${st.failedNow}개`,
        `- 시작 ${st.startedAt || '-'} · 끝 ${st.finishedAt || '-'} · 마지막 호출 ${st.lastAt || '-'}${st.stopReason ? ' · 멈춘 까닭: ' + st.stopReason : ''}${st.lastError ? ' · 마지막 오류: ' + st.lastError : ''}`,
        `- 답한 AI: ${Object.entries(prov).map(([k, v]) => `${k} ${v}`).join(' · ') || '-'} · 한 번 묻는 데 걸린 시간 중앙 ${ms.length ? ms[Math.floor(ms.length / 2)] : 0}ms · 글 속에서 JSON 을 찾아 읽은 답 ${ans.filter((a) => a.r.loose).length}개`,
        cfg ? `- 운영 설정(② 참고사항 해석): 순서 ${JSON.stringify(cfg.order || [])} · 뺀 것 ${JSON.stringify(cfg.removed || [])} · 모델 ${JSON.stringify(cfg.models || {})}` : '',
        '', '## 요약(답 하나하나)', '', `- 전체: ${line(tally(ans))}`];
    for (const s of [...new Set(rows.map((x) => x.q.set))]) L.push(`- ${s}: ${line(tally(ans.filter((a) => a.q.set === s)))}`);
    // 안전장치 모의 — 문제마다 세 답이 다 있을 때만
    const full = rows.filter((x) => x.runs.filter((r) => r && r.ok).length >= st.repeat);
    const sig = (r) => [...new Set(r.units)].sort().join(','), inList = (q, r) => r.units.every((u) => (z.off[q.office] || []).some((p) => p === u || z.kids(p).includes(u)));
    const need = full.filter((x) => x.q.truth.length).length;
    const sim = (pick) => { const t = { n: 0 }; for (const x of full) { const r = pick(x); if (!r || !r.units.length) continue; t.n++; const v = judge(x.q, r.units); t[v] = (t[v] || 0) + 1; } return `반영 ${t.n}문제 — 맞음 ${t['맞음'] || 0} · 덜 고름 ${t['덜 고름'] || 0} · 틀림 ${t['틀림'] || 0} · 반영해야 맞는 ${need}문제 중 ${pct(t['맞음'] || 0, need)}`; };
    const agree = (x) => (x.runs.every((r) => sig(r) === sig(x.runs[0])) ? x.runs[0] : null);
    L.push('', '## 안전장치 모의(세 답이 다 있는 ' + full.length + '문제)', '',
        `- 한 번만 물어 바로 반영(1회차): ${sim((x) => x.runs[0])}`,
        `- 한 번 + 「목록에 있는 이름만」 검사: ${sim((x) => (inList(x.q, x.runs[0]) ? x.runs[0] : null))}`,
        `- 세 번이 같은 답일 때만 반영: ${sim(agree)} (세 번이 같은 문제 ${full.filter(agree).length}개)`,
        `- 세 번 같음 + 「목록에 있는 이름만」 검사: ${sim((x) => { const r = agree(x); return r && inList(x.q, r) ? r : null; })}`);
    L.push('', '## 약한 꼴(맞음 90% 미만) — 맞음/모른다고 함/덜 고름/틀림 (답 수)', '');
    for (const c of [...new Set(rows.map((x) => x.q.set + ' ' + x.q.cat))].sort()) {
        const a = ans.filter((y) => y.q.set + ' ' + y.q.cat === c), t = tally(a);
        if (a.length && (t['맞음'] || 0) / a.length < 0.9) L.push(`- ${KINDS.map((k) => t[k] || 0).join('/')} (${a.length}) ${c}`);
    }
    for (const kind of ['틀림', '덜 고름']) {
        const bad = ans.filter((a) => a.v === kind), ids = [...new Set(bad.map((a) => a.q.id))];
        L.push('', `## ${kind} 전부 — ${bad.length}답 · ${ids.length}문제`, '');
        for (const id of ids) {
            const mine = bad.filter((a) => a.q.id === id), q = mine[0].q, ok = [...q.truth, ...(q.also || [])].map(norm);
            L.push(`- [${q.set} ${q.cat}] ${q.office} · ${st.repeat}번 중 ${mine.length}번`, `  - 문장: ${q.sentence}`, `  - 1차 표현: ${q.expr} · 정답: ${q.truth.join(', ') || '(없음)'}`,
                ...mine.map((a) => `  - ${a.i + 1}회차 답: ${a.r.units.join(', ') || '(없음)'}${kind === '틀림' ? ` → 잘못 고른 것: ${a.r.units.filter((u) => !ok.includes(u)).join(', ') || '(정답이 없는 문제에 답함)'}` : ''}`));
        }
    }
    const fails = []; for (const { q, runs } of rows) runs.forEach((r, i) => { if (r && !r.ok) fails.push(`- ${q.id} ${i + 1}회차: ${r.error}${r.raw ? ' — ' + r.raw.replace(/\s+/g, ' ').slice(0, 160) : ''}`); });
    L.push('', `## 지금 실패로 남은 회차 — ${fails.length}개`, '', ...fails.slice(0, 60), fails.length > 60 ? `- … 그 밖 ${fails.length - 60}개` : '');
    L.push('', '## 부록 — 문제별 답(한 줄에 JSON 하나)', '', '```json',
        ...rows.filter((x) => x.runs.length).map(({ q, runs }) => JSON.stringify({ id: q.id, set: q.set, cat: q.cat.slice(0, 40), v: runs.map((r) => (r && r.ok ? judge(q, r.units) : '실패')), units: runs.map((r) => (r && r.ok ? r.units : null)), unsure: runs.map((r) => (r && r.ok ? r.unsure : null)) })), '```', '');
    return L.filter((x) => x !== undefined).join('\n');
}

const reals = {};
/** 변형 이름 → 실행기(모르는 이름은 운영 설정 그대로). 예: getReal('sonnet-low') [연계] ← module.exports */
const vid = (v) => (Object.prototype.hasOwnProperty.call(VARIANTS, v) ? v : 'config');
const getReal = (v) => { const k = vid(v); return (reals[k] = reals[k] || createTrial({ ai: aiOf(k), file: fileOf(k), variant: k, sampleFile: VARIANTS[k].sample === 'real' ? SAMPLE_REAL_FILE : SAMPLE_FILE })); };
module.exports = {
    VERSION, REPEAT, VARIANTS: Object.fromEntries(Object.entries(VARIANTS).map(([k, d]) => [k, d.label])), vid,
    start: (v) => getReal(v).start(), stop: (v) => getReal(v).stop(), status: (v) => getReal(v).status(),
    report: (v) => { let cfg = null; try { cfg = vid(v) === 'config' ? require('./bulletin_ai').getConfig().interpret : null; } catch (_) { cfg = null; } return reportMarkdown(getReal(v).results(), getReal(v).status(), cfg); },
    createTrial, buildPrompt, parseAnswer, judge, reportMarkdown,
};
