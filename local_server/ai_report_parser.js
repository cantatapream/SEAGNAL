const { GoogleGenAI } = require('@google/genai');
require('dotenv').config();

// [공용 Gemini 클라이언트] 기본 키(GEMINI_API_KEY) + 백업 키(GEMINI_API_KEY_2) 라운드로빈/폴백
const geminiClient = require('./services/gemini_client');
const API_KEY = process.env.GEMINI_API_KEY;

// [단일 출처 분리] 묶음 해역명 사전 — config/zone_group_map.js (종전에는 bulletin_cancel_scanner 와 공유 — 그 파일은 2027-01-02 지움)
const { ZONE_GROUP_MAP } = require('./config/zone_group_map');

const SYSTEM_INSTRUCTION = `
너는 대한민국 기상청 통보문 전문 분석가이다.
주어진 통보문 텍스트에서 '풍랑', '태풍', '지진해일' 관련 특보 상황을 추출하여 정형화된 JSON 배열로 반환해야 한다.
('폭풍해일'은 수집 대상이 아니므로 절대 추출하지 말 것.)

### 1. 해역 계층 구조 (ZONE_GROUP_MAP)
아래는 부모 해역과 그에 속한 자식 해역들의 목록이다:
${JSON.stringify(ZONE_GROUP_MAP, null, 2)}

### 2. 구역 추출 규칙 (매우 중요)
- **전해상 패턴**: 통보문에 "서해중부전해상", "제주도전해상" 등 "XX전해상"이라는 표현이 있으면, 이는 해당 해역의 **모든** 하위 해역(앞바다 + 먼바다 전체)에 특보가 적용된다는 의미이다. ZONE_GROUP_MAP에서 해당 "전해상" 키의 자식 해역 전체를 zones에 넣어라.
  예시: "서해중부전해상" → ZONE_GROUP_MAP["서해중부전해상"]의 모든 해역 추출
- **전체 포함**: 통보문에 부모 해역 이름(예: 제주도먼바다)만 있고 뒤에 괄호가 없다면, 해당 부모에 속한 모든 자식 해역을 리스트에 넣어라.
- **부분 제한 (한정)**: 부모 해역 뒤에 괄호가 있고 그 안에 특정 해역이 명시되어 있다면(예: 제주도먼바다(제주도남쪽바깥먼바다)), 오직 괄호 안에 명시된 해역들**만** 추출해라. 이는 "이 해역들만 해당"이라는 한정(限定) 의미이다.
  예시: "제주도앞바다(제주도동부앞바다)" → zones에는 오직 ["제주도동부앞바다"]만 넣어라. 절대로 나머지(북부, 남부, 서부)를 넣으면 안 된다.
- **복수 명시**: 괄호 안에 여러 해역이 콤마로 구분되어 있다면(예: 서해남부먼바다(서해남부북쪽안쪽먼바다, 서해남부북쪽바깥먼바다)), 그 해역들을 모두 추출해라.
- **"제외" 표현과의 구별 (매우 중요)**:
  - 괄호 안에 "제외"라는 단어가 **있는** 경우: 제외 대상이다. 예: "제주도(제주도동부 제외)" → 동부를 제외한 나머지.
  - 괄호 안에 "제외"라는 단어가 **없는** 경우: 한정(only) 대상이다. 예: "제주도앞바다(제주도동부앞바다)" → 동부**만** 해당.
  - 이 두 가지를 **절대 혼동하지 마라**. "제외"가 없으면 반드시 괄호 안 해역**만** 추출해야 한다.
- **육상 특보 구역 무시**: 강풍, 대설, 한파 등 육상 특보 항목에 등장하는 구역(예: 제주도(제주도동부 제외))은 해상 특보 해역 추출과 무관하다. 육상 특보의 "제외" 표현이 해상 특보의 괄호 해석에 영향을 주어서는 안 된다.
- **주의**: 해역 이름이 ZONE_GROUP_MAP에 존재하지 않는 육상 지역(예: 서해5도, 전라남도 등)은 무시하고, 해역만 추출해라.

### 3. 상태(command) 및 시각 추출 규칙
- **command 종류**: '발표', '발효', '해제', '예비', '변경', '보강', '연장' 중 하나로 분류한다.
- **예비특보 처리**: '예비특보'가 포함된 항목은 command를 반드시 '예비'로 설정한다.
- **tmEf (발효시각)**: 해당 특보가 효력을 발생하는(또는 발생 예정인) 시각이다.
  - 정확한 시각이 명시된 경우: 'YYYY년 MM월 DD일 HH시 mm분' 형식으로 추출한다.
    예시: "02월 15일 12시" → "2026년 02월 15일 12시 00분"
  - **시간 범위**가 주어진 경우(예: "오전(06시~12시)", "오후(12시~18시)", "밤(18시~24시)"): 범위를 그대로 보존하여 'YYYY년 MM월 DD일 오전(06시~12시)' 형식으로 추출한다.
    예시: "02월 15일 오전(06시~12시)" → "2026년 02월 15일 오전(06시~12시)"
  - '해제'의 경우 해제 시각을, '발효'나 '예비'의 경우 발효 예정 시각을 정확히 매칭해야 한다.
- **tmCc (해제시각/해제 예고)**: 해당 특보의 해제 시각 또는 해제 예고 시각이다.
  - □ 내용 섹션에 "○ 해제 예고:" 또는 "해제예고:"가 있으면, 그 뒤의 날짜·시간을 tmCc로 추출한다.
  - 이는 command가 '변경', '발효', '보강' 등 '해제'가 아닌 경우에도 동일하게 적용된다.
  - 형식은 tmEf와 동일하다 (범위형 포함).
    예시: "해제 예고: 23일 늦은 오후(15시~18시)" → tmCc = "2026년 02월 23일 늦은 오후(15시~18시)"
    예시: "해제 예고: 15일 밤(21시~24시)" → tmCc = "2026년 02월 15일 밤(21시~24시)"
  - **중요: "XX일"은 달력 날짜이다. "X일 뒤"가 아니다.** 해제 예고의 날짜는 항상 발표일 이후의 미래 날짜이므로, 발표일 기준으로 해당 월의 XX일이 이미 지난 경우 다음 달의 XX일을 의미한다.
    예시: 발표가 02월 27일이고 "해제 예고: 4일 늦은 오후(15시~18시)" → tmCc = "2026년 03월 04일 늦은 오후(15시~18시)" (02월 04일은 이미 지났으므로 03월 04일)
  - 해제 예고가 없으면 빈 문자열("")로 설정한다.

### 4. 출력 형식
반드시 아래와 같은 JSON 객체 형식으로만 응답해야 한다. 추가적인 설명은 생략한다.
{
  "hasContent": true,
  "events": [
    {
      "type": "풍랑예비특보 | 풍랑주의보 | 풍랑경보 | 태풍예비특보 | 태풍주의보 | 태풍경보 | 지진해일주의보 | 지진해일경보",
      "command": "예비",
      "tmEf": "2024년 08월 30일 오전(06시~12시)",
      "zones": ["서해중부안쪽먼바다", "서해중부바깥먼바다"],
      "tmCc": ""
    }
  ]
}

#### hasContent 필드 규칙
- **true**: 통보문에 분석 가능한 실질 내용이 있음. 해상 이벤트가 없어도, "내용: 없음"이라고 명시되어 있어도, 육상 특보만 있어도 → true.
- **false**: 빈 페이지, 빈 양식(구조만 있고 시각/구역이 채워지지 않음), 깨진 텍스트, 또는 의미 있는 내용이 전혀 없는 경우 → false.
- 해상 특보가 없어서 events가 빈 배열([])이더라도, 통보문 자체에 읽을 수 있는 내용이 있으면 반드시 hasContent를 true로 설정하라.

### 5. 중요 참고사항
- 통보문에 '□ 내용' 섹션과 '< 참고사항 >' 섹션이 있을 수 있다. **반드시 '□ 내용' 섹션만 분석**하고 '< 참고사항 >'은 무시한다 (참고사항은 이전 통보문 대비 변경점이므로 중복).
- 해상 특보 중 풍랑, 태풍, 지진해일만 추출한다. 폭풍해일은 수집 대상이 아니므로 무시한다. 강풍, 대설, 한파 등 육상 특보도 무시한다.
- 해역이 없는 항목(육상 지역만 언급된 항목)은 결과에 포함하지 않는다.

### 6. 이벤트 구분 블록 처리 (중요)
통보문이 "--- 이벤트 N/M ---" 형식의 구분자로 분리되어 제공될 수 있다.
이 경우:
- 각 "--- 이벤트 N/M ---" 블록은 **완전히 독립된 이벤트**이다.
- 각 블록의 □ 해당구역에 명시된 구역만 해당 이벤트의 zones에 포함하라.
- 다른 블록의 구역을 현재 블록에 절대 혼합하지 마라.
- 각 블록마다 하나의 JSON 객체를 생성하라.
- 총 M개의 블록이 있으면 반드시 M개의 JSON 객체가 반환되어야 한다.

### 7. 최종 검증 (반드시 수행)
JSON 객체를 출력하기 전에, 아래 검증을 반드시 수행하라:
- 각 항목의 zones에 포함된 모든 해역이 통보문 원문에 **실제로 명시**되어 있는지 원문과 1:1 대조하라.
- 부모 해역 뒤에 괄호가 있어 특정 해역만 명시된 경우(예: "서해중부앞바다(충남북부앞바다, 충남남부앞바다)"), 괄호 안에 명시된 해역만 남기고 **원문에 없는 해역은 zones에서 제거**하라.
- 원문에 근거 없이 추론하거나 확장한 해역이 있으면 반드시 제거하라.
- 이벤트 구분 블록이 있는 경우, 각 블록의 구역이 다른 블록과 섞이지 않았는지 반드시 확인하라.
`;

/**
 * [코드레벨 검증] 통보문 원문의 "부모해역(자식해역)" 괄호 한정 패턴과 AI 결과를 대조하여,
 * AI가 괄호 안 해역이 아닌 보완(complement) 해역을 반환한 경우 교정한다.
 *
 * 예: 원문 "제주도앞바다(제주도동부앞바다)" + AI zones ["제주도북부앞바다","제주도남부앞바다","제주도서부앞바다"]
 *   → 교정: zones = ["제주도동부앞바다"]
 *
 * @param {Array} parsed - AI 분석 결과 배열
 * @param {string} noticeText - 통보문 원문 텍스트
 */
function validateParenthesisZones(parsed, noticeText) {
    if (!parsed || !noticeText) return;

    // 통보문에서 해상 특보 관련 "부모해역(자식해역1, 자식해역2)" 패턴 추출
    // "제외" 포함 괄호는 건너뜀 (육상 특보의 제외 패턴)
    const parenthesisPattern = /([\uAC00-\uD7A3·]+(?:앞바다|먼바다|전해상))\(([^)]+)\)/g;
    // [Fix] 같은 부모해역이 다른 이벤트에서 다른 자식 제한으로 등장할 때
    // 별도 규칙으로 만들면 뒤 규칙이 앞 규칙의 정상 결과를 오교정함
    // → 같은 부모는 specifiedChildren을 병합하여 단일 규칙으로 통합
    const ruleMap = {}; // parent → { parent, allChildren, specifiedChildren }
    const shortMap = groupMapWithShort();

    let match;
    while ((match = parenthesisPattern.exec(noticeText)) !== null) {
        const parent = match[1].trim();
        const inner = match[2].trim();

        // "제외" 키워드가 포함되면 한정이 아닌 제외 패턴 → 건너뜀
        if (inner.includes('제외')) continue;

        // ZONE_GROUP_MAP에서 부모의 자식 해역 확인
        const childrenOfParent = ZONE_GROUP_MAP[parent];
        if (!childrenOfParent) continue;

        // 같은 부모가 처음 등장하면 규칙 생성
        if (!ruleMap[parent]) {
            ruleMap[parent] = { parent, allChildren: new Set(childrenOfParent), specifiedChildren: new Set() };
        }

        // 괄호 안 해역들을 병합 추가
        // 괄호 안에 줄임 묶음 이름(「제주도안쪽먼바다」)이 오면 그 안의 해역들이 지목된 것이다 — 글은 AI 에게 가기 전에 그렇게 펼쳐진다(resolveParenthesizedZones).
        //   없으면: 「제주도전해상(제주도안쪽먼바다, 제주도남부앞바다)」의 지목이 남부앞바다뿐인 줄 알고, 같은 통보문 다른 사건의 안쪽먼바다를 남부앞바다로 바꿔 버린다(독립 검토 2026-12-06 재현).
        inner.split(/[,，]/).forEach(z => {
            const trimmed = z.trim();
            for (const one of (!ZONE_GROUP_MAP[trimmed] && shortMap[trimmed]) || [trimmed]) {
                if (childrenOfParent.includes(one)) ruleMap[parent].specifiedChildren.add(one);
            }
        });
    }

    const parenthesisRules = Object.values(ruleMap).filter(r => r.specifiedChildren.size > 0);
    if (parenthesisRules.length === 0) return;

    // 각 AI 결과 항목의 zones를 검증
    for (const item of parsed) {
        if (!item.zones || !Array.isArray(item.zones)) continue;

        for (const rule of parenthesisRules) {
            const zonesInParent = item.zones.filter(z => rule.allChildren.has(z));
            if (zonesInParent.length === 0) continue;

            // AI가 반환한 해역이 괄호에 명시된 해역과 정확히 일치하면 OK
            const specifiedInResult = zonesInParent.filter(z => rule.specifiedChildren.has(z));
            const complementInResult = zonesInParent.filter(z => !rule.specifiedChildren.has(z));

            // AI가 괄호에 명시된 해역 대신 보완(complement)만 반환한 경우 교정
            if (specifiedInResult.length === 0 && complementInResult.length > 0) {
                console.log(`[AI Parser 검증] 괄호 한정 교정: ${rule.parent}(${[...rule.specifiedChildren].join(',')})`);
                console.log(`  AI가 반환한 해역: [${complementInResult.join(', ')}]`);
                console.log(`  교정 후: [${[...rule.specifiedChildren].join(', ')}]`);

                // complement 해역 제거, specified 해역 추가
                item.zones = item.zones.filter(z => !rule.allChildren.has(z));
                item.zones.push(...rule.specifiedChildren);
                item.zones = [...new Set(item.zones)];
            }
        }
    }
}

/**
 * 범위형 시각 문자열에서 시작 시각만 추출 (parseKmaTime 호환용)
 * 예: "2026년 02월 15일 오전(06시~12시)" → "2026년 02월 15일 06시 00분"
 * 예: "2026년 02월 15일 12시 00분" → "2026년 02월 15일 12시 00분" (그대로)
 */
function extractStartTime(tmEf) {
    if (!tmEf) return '';
    // 이미 "HH시 mm분" 형식이면 그대로 반환
    if (/\d{2}시\s*\d{2}분/.test(tmEf)) return tmEf;
    // 범위형: "오전(06시~12시)", "늦은 오후(15시~18시)", "밤(21시~24시)" 등에서 시작 시각 추출
    const rangeMatch = tmEf.match(/(\d{4}년\s*\d{2}월\s*\d{2}일)\s*.*?\((\d{2})시~\d{2}시\)/);
    if (rangeMatch) {
        return `${rangeMatch[1]} ${rangeMatch[2]}시 00분`;
    }
    return tmEf;
}

/**
 * 통보문의 번호별 항목을 분리하여 이벤트별 독립 블록으로 재구성
 * 예: (1) 풍랑주의보 ... (2) 풍랑주의보 ... → 이벤트 1/2, 이벤트 2/2로 분리
 * @param {string} noticeText - 원문 텍스트
 * @returns {{ separated: string|null, count: number }}
 */
function splitNumberedEvents(noticeText) {
    if (!noticeText) return { separated: null, count: 0 };

    // (2) 이상이 존재해야 다중 이벤트
    if (!/\(2\)/.test(noticeText)) return { separated: null, count: 1 };

    // 섹션 헤더 위치 파악
    const sectionNames = ['발효시각', '해당구역', '내용'];
    const sectionRegex = /□\s*(발효시각|해당구역|내용)/g;
    const sectionPositions = [];
    let m;
    while ((m = sectionRegex.exec(noticeText)) !== null) {
        sectionPositions.push({ name: m[1], start: m.index, headerEnd: m.index + m[0].length });
    }

    if (sectionPositions.length === 0) return { separated: null, count: 0 };

    // 최대 항목 번호 파악 (20 이하만 항목 번호로 인정)
    let maxNum = 0;
    const allNums = noticeText.match(/\(\d+\)/g);
    if (allNums) {
        for (const n of allNums) {
            const num = parseInt(n.replace(/[()]/g, ''));
            if (num > maxNum && num <= 20) maxNum = num;
        }
    }

    if (maxNum <= 1) return { separated: null, count: 1 };

    // 헤더 텍스트 (첫 번째 섹션 이전 — 통보문 제목, 발표시각 등)
    const headerText = noticeText.substring(0, sectionPositions[0].start).trim();

    // 각 섹션의 내용 추출
    const sections = {};
    for (let i = 0; i < sectionPositions.length; i++) {
        const sp = sectionPositions[i];
        const endPos = i + 1 < sectionPositions.length
            ? sectionPositions[i + 1].start
            : noticeText.length;
        sections[sp.name] = noticeText.substring(sp.headerEnd, endPos).trim();
    }

    // 각 섹션에서 번호별 항목 분리
    const itemsBySection = {};
    for (const [sectionName, sectionContent] of Object.entries(sections)) {
        itemsBySection[sectionName] = {};

        for (let n = 1; n <= maxNum; n++) {
            const itemRegex = new RegExp(`\\(${n}\\)`);
            const startMatch = itemRegex.exec(sectionContent);
            if (!startMatch) continue;

            const contentStart = startMatch.index + startMatch[0].length;

            // 다음 항목 번호 또는 섹션 끝까지
            let contentEnd = sectionContent.length;
            if (n < maxNum) {
                const nextRegex = new RegExp(`\\(${n + 1}\\)`);
                const remaining = sectionContent.substring(contentStart);
                const nextMatch = nextRegex.exec(remaining);
                if (nextMatch) {
                    contentEnd = contentStart + nextMatch.index;
                }
            }

            itemsBySection[sectionName][n] = sectionContent.substring(contentStart, contentEnd).trim();
        }
    }

    // 후처리: "(1) ,(2) 내용" 패턴 — 복수 번호가 동일 내용을 공유하는 경우 처리
    // 분리 결과가 콤마(,)만 남은 항목은 원문에서 공유 대상 번호를 찾아 내용 복사
    for (const [sectionName, items] of Object.entries(itemsBySection)) {
        const sectionContent = sections[sectionName];
        // 높은 번호부터 처리하여 연쇄 공유 (1),(2),(3) 패턴도 해결
        const nums = Object.keys(items).map(Number).sort((a, b) => b - a);
        for (const n of nums) {
            if (items[n] && /^,?\s*$/.test(items[n])) {
                const sharePattern = new RegExp(`\\(${n}\\)\\s*,\\s*\\((\\d+)\\)`);
                const shareMatch = sharePattern.exec(sectionContent);
                if (shareMatch) {
                    const sharedWith = parseInt(shareMatch[1]);
                    if (items[sharedWith] && !/^,?\s*$/.test(items[sharedWith])) {
                        items[n] = items[sharedWith];
                        console.log(`[AI Parser] 내용 공유: (${n}) ← (${sharedWith}) in ${sectionName}`);
                    }
                }
            }
        }
    }

    // 이벤트별 블록 구성
    const eventBlocks = [];
    for (let n = 1; n <= maxNum; n++) {
        let block = `--- 이벤트 ${n}/${maxNum} ---\n`;
        if (headerText) block += headerText + '\n';

        for (const sectionName of sectionNames) {
            if (itemsBySection[sectionName] && itemsBySection[sectionName][n]) {
                block += `□ ${sectionName}\n(${n}) ${itemsBySection[sectionName][n]}\n`;
            }
            // 해당 번호가 섹션에 없으면 포함하지 않음 (해제처럼 내용이 없는 경우 정상)
        }
        eventBlocks.push(block.trim());
    }

    console.log(`[AI Parser] 통보문 ${maxNum}개 이벤트로 분리 완료`);
    return {
        separated: eventBlocks.join('\n\n'),
        count: maxNum
    };
}

/**
 * 묶음표 + 줄여 쓴 묶음 이름(「제주도바깥먼바다」「제주도안쪽먼바다」「제주도남쪽먼바다」 …)을 합친 표. 부를 때마다 지금 구역 기준으로 만든다.
 * 예: groupMapWithShort()['제주도안쪽먼바다'] → ['제주도남동쪽안쪽먼바다', '제주도남서쪽안쪽먼바다']
 * @returns {Object<string, string[]>}
 * [연계] ← resolveParenthesizedZones · parseNoticeWithAI 의 묶음 펼치기(이 파일) / → analysis/bulletin_survey/lifecycle_check.shortGroup(뜻은 통보문 쪽과 한 규칙)
 *        AI 지시문(SYSTEM_INSTRUCTION)의 표는 그대로 둔다 — 지시문을 바꾸면 실제 AI 로 다시 검증해야 한다. 글은 AI 에게 가기 전에 여기서 펼쳐진다.
 *        부를 때 읽는다(종전에는 lifecycle_check 가 marine_warning_crawler 를 읽어 서로 물렸다 — 2027-01-02 해역 이름표를 config/warn_zone_names.js 로 옮겨 그 물림은 없어졌다. 읽는 때는 그대로 둔다).
 */
function groupMapWithShort() {
    const LC = require('./analysis/bulletin_survey/lifecycle_check'), ZS = require('./config/zone_split');
    const map = {};
    for (const k of LC.shortGroupNames()) map[k] = ZS.splitNames(LC.shortGroup(k));
    return Object.assign(map, ZONE_GROUP_MAP);
}

/**
 * 부모해역(자식1, 자식2) 패턴을 코드 레벨에서 사전 확장
 * AI에게 전달하기 전에 해역명을 확정하여 괄호 해석 오류를 방지
 *
 * 처리 순서:
 * Step 1: 부모해역(자식1, 자식2) → 자식1, 자식2 (괄호 제한 추출)
 * Step 2: 단독 부모해역 → ZONE_GROUP_MAP의 모든 자식으로 확장
 *
 * @param {string} text - 통보문 텍스트 (분리된 이벤트 블록 포함 가능)
 * @returns {string}
 */
function resolveParenthesizedZones(text) {
    if (!text) return text;

    // 줄여 쓴 묶음 이름(「제주도바깥먼바다」 …)도 묶음표의 이름처럼 미리 펼친다 — 아래 두 단계가 묶음표 대신 이 표를 본다(사용자 확정 2026-12-06 「3번에 나」).
    const groupMap = groupMapWithShort();
    // 부모 해역 키를 길이 내림차순 정렬 (긴 이름 우선 매칭으로 부분 매칭 방지)
    const parentKeys = Object.keys(groupMap).sort((a, b) => b.length - a.length);

    let result = text;

    // Step 1: 부모해역(자식1, 자식2) → 자식1, 자식2
    for (const parentKey of parentKeys) {
        const escaped = parentKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const parenRegex = new RegExp(escaped + '\\(([^)]+)\\)', 'g');
        result = result.replace(parenRegex, (match, children) => {
            // 줄임 묶음 이름 뒤의 괄호가 해역 나열이 아니면(「동해남부북쪽먼바다(24일 02시 해제)」) 그대로 둔다 — 아래 2단계가 이름만 펼친다.
            //   없으면: 해역 이름이 글에서 사라진다(2026-04 통보문 2건, 독립 검토 2026-12-06 재현). 묶음표 이름 쪽은 종전 동작 그대로 둔다.
            if (!ZONE_GROUP_MAP[parentKey] && !children.split(/[,，]/).every((c) => /(앞바다|먼바다|전해상)$/.test(c.trim()))) return match;
            console.log(`[Zone Pre-parse] 괄호 제한: ${parentKey}(...) → ${children.trim()}`);
            return children.trim();
        });
    }

    // Step 2: 단독 부모해역 → 모든 자식 해역으로 확장
    for (const parentKey of parentKeys) {
        if (!result.includes(parentKey)) continue;
        const escaped = parentKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        result = result.replace(new RegExp(escaped, 'g'), (match) => {
            const expanded = groupMap[parentKey].join(', ');
            console.log(`[Zone Pre-parse] 전체 확장: ${parentKey} → ${expanded}`);
            return expanded;
        });
    }

    return result;
}

/**
 * 분리된 이벤트 블록에서 비해상 특보 블록(강풍, 대설, 한파 등)을 제거하고 재번호 부여
 * AI 프롬프트의 "육상 특보 무시" 규칙과 "M개 블록 = M개 결과" 규칙 간의 충돌 방지
 * @param {string} separatedText - splitNumberedEvents()의 separated 결과
 * @returns {string}
 */
function filterMaritimeBlocks(separatedText) {
    if (!separatedText) return separatedText;

    // 폭풍해일은 수집 제외이므로 키워드 목록에서 제거 (해당 블록은 비해상 블록과 동일 취급되어 필터됨).
    const MARITIME_KEYWORDS = ['풍랑', '태풍', '지진해일'];

    // 블록 헤더 위치 파악
    const blockRegex = /---\s*이벤트\s*\d+\/\d+\s*---/g;
    const blockHeaders = [];
    let match;
    while ((match = blockRegex.exec(separatedText)) !== null) {
        blockHeaders.push({ header: match[0], start: match.index });
    }

    if (blockHeaders.length <= 1) return separatedText;

    // 각 블록 내용 추출
    const blocks = [];
    for (let i = 0; i < blockHeaders.length; i++) {
        const start = blockHeaders[i].start;
        const end = i + 1 < blockHeaders.length ? blockHeaders[i + 1].start : separatedText.length;
        blocks.push(separatedText.substring(start, end).trim());
    }

    // 해상 특보 블록만 필터링: (N) 뒤의 특보 타입명으로 판별
    const maritimeBlocks = blocks.filter(block => {
        const itemMatch = block.match(/\(\d+\)\s*(\S+)/);
        if (itemMatch) {
            return MARITIME_KEYWORDS.some(kw => itemMatch[1].includes(kw));
        }
        return true; // 타입 판별 불가 시 유지
    });

    // 필터링 결과가 동일하거나 전부 제거되면 원본 반환
    if (maritimeBlocks.length === blocks.length) return separatedText;
    if (maritimeBlocks.length === 0) return separatedText;

    // 재번호 부여: 이벤트 헤더 + 블록 내부 (N) 아이템 번호 모두 변경
    const total = maritimeBlocks.length;
    const renumbered = maritimeBlocks.map((block, idx) => {
        const newNum = idx + 1;
        // 블록 내부의 원래 아이템 번호 추출
        const origNumMatch = block.match(/\((\d+)\)/);
        let result = block.replace(/---\s*이벤트\s*\d+\/\d+\s*---/, `--- 이벤트 ${newNum}/${total} ---`);
        // 내부 (원래번호) → (새번호) 치환
        if (origNumMatch) {
            const origNum = origNumMatch[1];
            if (origNum !== String(newNum)) {
                result = result.replace(new RegExp(`\\(${origNum}\\)`, 'g'), `(${newNum})`);
            }
        }
        return result;
    });

    const removedCount = blocks.length - maritimeBlocks.length;
    console.log(`[AI Parser] 비해상 특보 블록 ${removedCount}개 제거, 해상 특보 ${total}개 블록 유지`);

    return renumbered.join('\n\n');
}

/**
 * Gemini를 사용하여 통보문 분석
 * @param {string} noticeText
 */
async function parseNoticeWithAI(noticeText, baseDate = '') {
    if (!API_KEY || API_KEY === 'YOUR_GEMINI_API_KEY_HERE') {
        const msg = '[AI Parser] GEMINI_API_KEY가 설정되지 않았습니다. .env 파일을 확인하세요.';
        console.warn(msg);
        // hasContent: false → 재시도 대상, isRateLimited: false → API 키 문제이지 할당량 문제 아님
        return { data: [], error: msg, hasContent: false, isRateLimited: false };
    }

    try {
        // 번호별 항목 분리 (다중 이벤트 통보문 처리)
        const splitResult = splitNumberedEvents(noticeText);
        let baseText = splitResult.separated || noticeText;

        // 비해상 특보 블록 제거 (강풍, 대설, 한파 등 → AI 프롬프트 충돌 방지)
        if (splitResult.separated) {
            baseText = filterMaritimeBlocks(baseText);
        }

        // 부모해역(자식) 패턴을 코드 레벨에서 사전 확장 (AI 괄호 해석 오류 방지)
        const textForAI = resolveParenthesizedZones(baseText);

        // UI 표시용: 분리 또는 해역 확장이 적용된 경우 표시
        const processedText = (textForAI !== noticeText) ? textForAI : null;

        console.log('[AI Parser] Gemini API 호출 시작... (baseDate:', baseDate || '없음', ', 이벤트 분리:', splitResult.count > 1 ? splitResult.count + '개' : '없음', ', 해역 사전확장:', textForAI !== baseText ? 'Y' : 'N', ')');

        // 기준 날짜가 없으면 현재 시간 기준, 있으면 해당 날짜를 컨텍스트로 제공
        const referenceDateInfo = baseDate
            ? `통보문 발표 시각은 ${baseDate}이다. 이를 기준으로 '오늘', '내일', '모레'의 정확한 날짜(YYYY년 MM월 DD일)를 계산하여 추출하라.`
            : `현재 시각은 ${new Date().getFullYear()}년 ${new Date().getMonth() + 1}월이다. 이를 기준으로 날짜를 유추하라.`;

        const prompt = `${SYSTEM_INSTRUCTION}\n\n${referenceDateInfo}\n\n분석할 통보문:\n${textForAI}`;
        // [AI 특보 분석 · 2026-11-15 사용자 확정] 관리자 센터 AI 탭 「AI 특보 분석」 ① 특보 통보문 읽기 순서대로 시도한다
        //   (services/bulletin_ai.js). 기본 순서는 Gemini(gemini-2.5-flash-lite) 1순위 = 종전과 같다. 반환 모양은 callGemini 와 같다.
        const callResult = await require('./services/bulletin_ai').call('read', prompt, { caller: 'AI Parser' });
        if (!callResult.success) {
            // 예외 경로를 catch 블록과 통일하기 위해 throw하여 하단 catch에서 일관 처리
            const err = new Error(callResult.error || 'Gemini 호출 실패');
            err.__isRateLimited = callResult.isRateLimited;
            throw err;
        }
        const text = callResult.text;
        console.log(`[AI Parser] AI 응답 수신 완료 (${callResult.keyLabel} 사용), 길이: ${text.length}`);

        // [AI 응답 파싱] 새 형식(객체 {hasContent, events})과 구 형식(배열 []) 모두 지원
        // - 새 형식: { hasContent: true/false, events: [{...}] }
        // - 구 형식(하위호환): [{...}] → hasContent는 true로 간주
        const rawParsed = JSON.parse(text);
        let parsed;
        let hasContent;
        if (Array.isArray(rawParsed)) {
            // 구 형식(배열) 호환: AI가 기존 형식으로 응답한 경우
            parsed = rawParsed;
            hasContent = true;
        } else {
            // 새 형식(객체): events 배열과 hasContent 불리언 추출
            parsed = rawParsed.events || [];
            hasContent = rawParsed.hasContent !== undefined ? rawParsed.hasContent : true;
        }
        console.log(`[AI Parser] hasContent: ${hasContent}, events: ${parsed.length}건`);
        // [후처리 0] 괄호 한정 패턴 코드레벨 검증
        // 통보문에 "부모해역(자식해역)" 패턴이 있을 때, AI가 괄호 안 해역 대신
        // 보완(complement) 해역을 반환하는 오류를 코드 레벨에서 교정
        validateParenthesisZones(parsed, noticeText);

        // [후처리] AI가 부모 해역(전해상, 앞바다, 먼바다 등)을 확장하지 않고 반환한 경우 코드 레벨에서 강제 확장
        for (const item of parsed) {
            if (item.zones && Array.isArray(item.zones)) {
                const expanded = [], groupMap = groupMapWithShort();   // 줄여 쓴 묶음 이름으로 답해도 펼친다
                for (const zone of item.zones) {
                    if (groupMap[zone]) {
                        expanded.push(...groupMap[zone]);
                    } else {
                        expanded.push(zone);
                    }
                }
                item.zones = [...new Set(expanded)];
            }
        }
        // [Fix] 동일 type+command 이벤트 간 구역 중복 제거
        // 부모 해역 확장으로 인해 다른 이벤트의 구역이 중복 포함되는 문제 방지
        // AI 출력 순서(= 통보문 순서)에서 먼저 등장한 이벤트가 구역 우선권을 가짐
        // 예: 01시 해제(인천·경기)와 02시 해제(서해중부앞바다→전체확장) 간 겹침 방지
        const claimedZones = {};
        for (const item of parsed) {
            const key = `${item.type}|${item.command}`;
            if (!claimedZones[key]) {
                claimedZones[key] = new Set();
            }
            const beforeCount = item.zones.length;
            item.zones = item.zones.filter(z => !claimedZones[key].has(z));
            if (item.zones.length < beforeCount) {
                console.log(`[AI Parser] 구역 중복 제거: ${item.type} ${item.command} - ${beforeCount - item.zones.length}개 제거됨`);
            }
            item.zones.forEach(z => claimedZones[key].add(z));
        }
        // [후처리] AI가 해제 예고를 누락한 경우 코드 레벨 보정
        // 다중 이벤트: 이벤트 블록별 매칭, 단일 이벤트: 전체 텍스트에서 매칭
        if (parsed.some(item => !item.tmCc)) {
            let blockTexts;
            if (splitResult.count > 1 && textForAI) {
                blockTexts = textForAI.split(/---\s*이벤트\s*\d+\/\d+\s*---/).filter(b => b.trim());
            } else {
                blockTexts = [textForAI || noticeText];
            }
            for (let i = 0; i < parsed.length; i++) {
                if (!parsed[i].tmCc) {
                    const searchText = blockTexts[i] || blockTexts[0] || '';
                    // "해제 예고: 23일 늦은 오후(15시~18시)" 또는 "해제 예고: 23일 12시" 패턴 매칭
                    const releaseMatch = searchText.match(/해제\s*예고\s*[:：]\s*(\d{1,2})일\s+(.*?\(\d{2}시~\d{2}시\)|\d{2}시(?:\s*\d{2}분)?)/);
                    if (releaseMatch) {
                        const dayNum = parseInt(releaseMatch[1], 10);
                        const timeRange = releaseMatch[2].trim();
                        const dateRef = parsed[i].tmEf || baseDate || '';
                        const ymdMatch = dateRef.match(/(\d{4})년\s*(\d{2})월\s*(\d{2})일/);
                        if (ymdMatch) {
                            let year = parseInt(ymdMatch[1], 10);
                            let month = parseInt(ymdMatch[2], 10);
                            const refDay = parseInt(ymdMatch[3], 10);
                            // 해제 예고 날짜는 항상 발표일 이후의 미래 날짜이므로,
                            // 추출된 일(day)이 기준일보다 작으면 다음 달을 의미
                            if (dayNum < refDay) {
                                month += 1;
                                if (month > 12) {
                                    month = 1;
                                    year += 1;
                                }
                            }
                            parsed[i].tmCc = `${year}년 ${String(month).padStart(2, '0')}월 ${String(dayNum).padStart(2, '0')}일 ${timeRange}`;
                            console.log(`[AI Parser] 해제 예고 코드 보정: ${parsed[i].tmCc}`);
                        }
                    }
                }
            }
        }
        // 하위 호환: tmEf → time 변환 (기존 코드에서 event.time 사용하는 부분 대응)
        // time에는 범위형에서 시작 시각만 추출하여 저장 (parseKmaTime 호환용)
        for (const item of parsed) {
            if (item.tmEf && !item.time) {
                item.time = extractStartTime(item.tmEf);
            }
            // 기존 tmYn → tmCc 호환
            if (item.tmCc !== undefined && item.tmYn === undefined) {
                item.tmYn = item.tmCc;
            }
        }
        // hasContent: AI가 판단한 "통보문에 실질 내용이 있는지 여부"
        // → report_alert_processor.js에서 재시도 판단에 사용
        // isRateLimited: false → 정상 응답이므로 API 할당량 문제 아님
        return { data: parsed, error: null, separatedText: processedText, hasContent, isRateLimited: false };
    } catch (error) {
        const msg = `[AI Parser] 분석 중 오류 발생: ${error.message}`;
        console.error(msg);
        // 에러 발생 시에도 변환된 텍스트는 반환 (UI 표시용)
        const splitFallback = splitNumberedEvents(noticeText);
        const fallbackBase = splitFallback.separated || noticeText;
        const fallbackResolved = resolveParenthesizedZones(fallbackBase);

        // [429 감지] Gemini API 할당량 초과(RESOURCE_EXHAUSTED) 여부를 판별
        // 429 오류는 "통보문이 비어있는 것"이 아니라 "AI가 거부한 것"이므로
        // 호출측(report_alert_processor.js)에서 빈 통보문과 구분하여 처리해야 함
        // - geminiClient가 isRateLimited를 전달한 경우(모든 키 쿨다운): 그 값을 사용
        // - 이외(직접 예외 throw): 메시지 문자열로 판별
        const errorMsg = error.message || '';
        const isRateLimited = (error && error.__isRateLimited === true)
            || errorMsg.includes('429') || errorMsg.includes('RESOURCE_EXHAUSTED');

        if (isRateLimited) {
            console.warn('[AI Parser] ⚠️ Gemini API 할당량 초과 (429). 호출측에서 재시도 간격을 늘려야 합니다.');
        }

        // hasContent: false → 호출측에서 재시도 대상으로 처리
        // isRateLimited: true → 호출측에서 "빈 통보문"이 아닌 "API 할당량 초과"로 구분
        return {
            data: [],
            error: msg,
            separatedText: (fallbackResolved !== noticeText) ? fallbackResolved : null,
            hasContent: false,
            isRateLimited
        };
    }
}

module.exports = {
    parseNoticeWithAI,
    extractStartTime,
    splitNumberedEvents,
    resolveParenthesizedZones,
    validateParenthesisZones,
    groupMapWithShort,
    filterMaritimeBlocks,
    ZONE_GROUP_MAP
};
