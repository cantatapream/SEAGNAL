/**
 * ============================================================================
 * 파일명: services/gemini_client.js
 * 역할: Gemini API 공용 클라이언트 (라운드로빈 + 폴백 + 공유 쿨다운)
 * ============================================================================
 *
 * [설명]
 * - 단일 키(GEMINI_API_KEY_26_8)를 관리
 * - 429 발생 시 쿨다운 + 재시도
 * - 키 소진 시 관리자에게 푸시 알림
 *
 * [사용처]
 * - ai_report_parser.js (특보 분석)
 * - marine_forecast_processor.js (해상 전망 분석)
 *
 * [반환 형식]
 *   { success: boolean, text: string|null, error: string|null,
 *     isRateLimited: boolean, keyLabel: string|null }
 * ============================================================================
 */

const { GoogleGenAI } = require('@google/genai');
// [Codex 개발자 모드] 관리자 본인 요청에 한해 AI 호출을 VM 의 ChatGPT(Codex)로 돌린다.
//   표시가 없는 호출(= 평소의 모든 호출)은 아래 코드가 그대로 돈다. 설계: services/codex_client.design.md
const codexBridge = require('./codex_bridge');
// [답변 AI 사슬 · 2026-11-02] 사슬 표시가 있는 요청(/api/legal/ask, ChatGPT 와 같은 범위)은 관리자 센터 순서대로
//   업스테이지 → 클로드2 → 클로드1 → ChatGPT → Gemini(기본, 관리자 센터에서 변경)를 시도한다. 표시가 없는 호출은 아래 코드가 그대로 돈다.
const llmChain = require('./llm_chain');
// 검색 그라운딩(tools)·음성(responseModalities) 같은 Gemini 전용 기능은 사슬을 타지 않는다.
const geminiOnly = (config) => !!(config && (config.tools || config.responseModalities));

// [쿨다운 정책] 429 의 종류에 따라 차등 적용.
//   기존엔 무조건 1시간이라, 분당 한도(RPM, 1분이면 회복)엔 과하게 길어 불필요한
//   장시간 블랙아웃을 만들고, 일일 한도(RPD)엔 모자라 의미가 약했음.
const COOLDOWN_MINUTE_MS  = 70 * 1000;          // 분당 한도(RPM): ~1분이면 회복 → 70초
const COOLDOWN_DEFAULT_MS = 5 * 60 * 1000;      // 종류 불명 429: 5분
const COOLDOWN_DAILY_MS   = 3 * 60 * 60 * 1000; // 일일 한도(RPD): 길게(다음 리셋까지 보수적 재시도)
const AI_COOLDOWN_MS = COOLDOWN_DEFAULT_MS;      // (구버전 export 호환용 별칭)
// 같은 알림이 과도하게 반복되지 않도록 종류별 최소 간격 유지
const NOTIFY_THROTTLE_MS = 10 * 60 * 1000; // 10분

// [키 로딩] 환경변수에서 키 읽어 등록 (없는 키는 목록에 추가하지 않음)
//
// ★**챗봇이 쓰는 키는 `GEMINI_API_KEY_26_8` **하나뿐이다** (2026-09-23 사용자 확정, G-48)
//   운영(Fly.io) 시크릿 목록을 직접 확인했다 — `GEMINI_API_KEY_26_8` 만 있고
//   맷반 `GEMINI_API_KEY` 는 **없다**. 그래서 여기서도 그 하나만 받는다.
//   ⚠한때 「둘 다 받게」 바꿨다가 되돌렸다 — 이름을 늘리면 **어느 키가 쓰이는지 흐려진다.**
//     문제는 「이름이 하나인 것」이 아니었고, 「로그가 이름을 안 말한 것」이었다(아래 ★).
//
// [왜 이 주석이 있나] 2026-08-16 HANDOFF 가 이미 *"⚠함정 하나: 이 파일은 `GEMINI_API_KEY` 가
//   아니라 `_26_8` 을 읽는다"* 고 적어 두었다. 그런데 **적기만 하고 끝냈기에**
//   38일 뒤 CI 가 `GEMINI_API_KEY` 를 넣고 서버는 `키 0개` 로 부팅하는 일이 또 일어났다.
//   → 그래서 고칠 것은 **이름이 아니라 로그**다. 아래 두 줄이 그것이다.
const PLACEHOLDER = 'YOUR_GEMINI_API_KEY_HERE';
const KEY_ENV = 'GEMINI_API_KEY_26_8';      // ← 챗봇이 쓰는 유일한 이름
const keys = [];
if (process.env[KEY_ENV] && process.env[KEY_ENV] !== PLACEHOLDER) {
    keys.push({ label: '기본', apiKey: process.env[KEY_ENV], cooldownUntil: 0 });
}

// ★「없다」고만 말하지 않는다 — **어떤 이름을 찾았는지**까지 적는다 (G-48 · G-40 과 같은 마디).
//   종전의 `키 0개 등록됨: 없음` 은 **키가 없는 것**과 **이름이 틀린 것**을 같은 말로 했고,
//   그 한 줄이 가르지 못해서 38일을 버렸다.
console.log(keys.length
    ? `[Gemini] 키 ${keys.length}개 등록됨: ${keys.map(k => k.label).join(', ')} (환경변수 ${KEY_ENV})`
    : `[Gemini] 키 0개 등록됨: 없음 — 찾은 이름: ${KEY_ENV}` +
      (process.env.GEMINI_API_KEY ? ' ⚠`GEMINI_API_KEY` 는 있지만 챗봇은 그걸 안 쓴다(의도적 — 운영 시크릿이 `_26_8`)' : ''));

let nextIdx = 0;                // 라운드로빈 포인터
let lastSwitchNotifyAt = 0;     // 전환 알림 스로틀
let lastAllExhaustedNotifyAt = 0; // 전체 소진 알림 스로틀

// [사용량 카운터] 관리자 AI 탭 "호출량" 표시용. 일(KST) 단위 자동 리셋. 인메모리.
let usage = null;
function _todayKST() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
function _ensureUsage() {
    const d = _todayKST();
    if (!usage || usage.date !== d) usage = { date: d, requests: 0, apiCalls: 0, success: 0, rateLimited: 0, inputTokens: 0, outputTokens: 0, byCaller: {}, byCallerTokens: {} };
    return usage;
}
function bumpUsage(field, caller) {
    const u = _ensureUsage();
    if (field) u[field] = (u[field] || 0) + 1;
    if (caller) u.byCaller[caller] = (u.byCaller[caller] || 0) + 1;
}
/** Gemini 응답의 usageMetadata를 오늘자 누적 토큰수(전체+호출자별)에 더한다.
 *  출력=candidatesTokenCount+thoughtsTokenCount(둘 다 출력 단가로 과금됨, thinking 모델용). */
function bumpTokens(caller, usageMetadata) {
    if (!usageMetadata) return;
    const u = _ensureUsage();
    const input = usageMetadata.promptTokenCount || 0;
    const output = (usageMetadata.candidatesTokenCount || 0) + (usageMetadata.thoughtsTokenCount || 0);
    u.inputTokens += input; u.outputTokens += output;
    if (caller) {
        const c = u.byCallerTokens[caller] || (u.byCallerTokens[caller] = { inputTokens: 0, outputTokens: 0 });
        c.inputTokens += input; c.outputTokens += output;
    }
}
/** 오늘(KST) Gemini 사용량 스냅샷 — 관리자 UI에서 사용 */
function getUsageStats() { return Object.assign({}, _ensureUsage()); }

/** 등록된 키가 하나라도 있는지 */
function hasAnyKey() {
    if (codexBridge.active()) return true;   // codex 요청은 Gemini 키 유무와 무관
    if (llmChain.active()) return true;      // 사슬 요청 — 앞 순서 AI 가 답할 수 있다
    return keys.length > 0;
}

/** 현재 키 상태 스냅샷 반환 (관리자 UI에서 사용) */
function getKeysStatus() {
    const now = Date.now();
    return keys.map((k, i) => ({
        index: i,
        label: k.label,
        cooldownUntil: k.cooldownUntil,
        onCooldown: k.cooldownUntil > now,
        remainingMs: Math.max(0, k.cooldownUntil - now)
    }));
}

/**
 * 라운드로빈 순서로 사용 가능한 다음 키를 선택
 * @param {number[]} excludeIndices 이번 호출에서 이미 시도했다가 실패한 인덱스
 * @returns 선택된 키 정보 또는 null(사용 가능 키 없음)
 */
function pickNextKey(excludeIndices) {
    const now = Date.now();
    const n = keys.length;
    for (let step = 0; step < n; step++) {
        const idx = (nextIdx + step) % n;
        if (excludeIndices.includes(idx)) continue;
        if (keys[idx].cooldownUntil > now) continue;
        nextIdx = (idx + 1) % n;
        return { index: idx, label: keys[idx].label, apiKey: keys[idx].apiKey };
    }
    return null;
}

/**
 * 429 오류 메시지로 한도 종류를 추정해 쿨다운 길이를 차등 결정.
 *   일일(RPD)=길게 / 분당(RPM)=짧게 / 불명=기본(5분).
 *   구글 429 메시지엔 보통 "per day"/"per minute" 또는 quota metric 명이 포함된다.
 */
function classifyCooldown(errorMsg) {
    const m = String(errorMsg || '');
    if (/per\s*day|perday|requests?\s*per\s*day|PerDay|daily/i.test(m)) return { ms: COOLDOWN_DAILY_MS, kind: '일일(RPD)' };
    if (/per\s*minute|perminute|requests?\s*per\s*minute|PerMinute/i.test(m)) return { ms: COOLDOWN_MINUTE_MS, kind: '분당(RPM)' };
    return { ms: COOLDOWN_DEFAULT_MS, kind: '불명' };
}

/** 특정 키를 429(쿨다운) 상태로 표시 — 한도 종류(일일/분당/불명)에 따라 쿨다운 차등 */
function markRateLimited(index, errorMsg) {
    if (index < 0 || index >= keys.length) return;
    const { ms, kind } = classifyCooldown(errorMsg);
    keys[index].cooldownUntil = Date.now() + ms;
    const untilStr = new Date(keys[index].cooldownUntil).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
    console.error(`[Gemini] ⚠️ ${keys[index].label} 키 429(${kind}) → ${untilStr}까지 쿨다운(${Math.round(ms / 60000)}분). err=${String(errorMsg).slice(0, 180)}`);
}

/** 관리자 푸시 (순환 참조 방지용 lazy require) */
function notifyAdmin(title, body) {
    try {
        const { sendAdminPush } = require('./admin_push');
        sendAdminPush(title, body, { adminScreen: 'alert.error-list' }).catch(err => console.error('[Gemini] 관리자 푸시 오류:', err.message));
    } catch (e) { /* 무시 */ }
}

/**
 * Gemini 호출 (자동 키 선택 + 폴백)
 * @param {object} params
 * @param {string} params.model - 'gemini-2.5-flash-lite' 등
 * @param {string|object} params.contents - 프롬프트 텍스트 또는 contents 객체
 * @param {object} params.config - responseMimeType 등
 * @param {string} params.caller - 호출자 식별용 라벨(예: 'AI Parser', 'MarineForecast')
 * @returns {Promise<{success, text, error, isRateLimited, keyLabel}>}
 */
async function callGeminiRaw({ model, contents, config, caller = 'unknown' }) {
    if (codexBridge.active()) return codexBridge.callRaw({ contents, config, caller });
    if (llmChain.active() && !geminiOnly(config)) return llmChain.callRaw({ model, contents, config, caller }, geminiDirect);
    return geminiDirect({ model, contents, config, caller });
}

/** 원래의 Gemini 호출(키 선택·쿨다운). 사슬의 Gemini 칸도 이것을 부른다 — 사슬을 다시 타지 않는다. */
async function geminiDirect({ model, contents, config, caller = 'unknown' }) {
    if (!keys.length) {
        return {
            success: false, response: null,
            error: 'GEMINI_API_KEY가 설정되지 않았습니다.',
            isRateLimited: false, keyLabel: null
        };
    }

    bumpUsage('requests', caller);
    const triedIndices = [];
    let firstFailedKeyLabel = null;

    while (true) {
        const picked = pickNextKey(triedIndices);
        if (!picked) {
            // [모든 키 쿨다운] 전체 소진 알림 (10분 스로틀)
            const now = Date.now();
            if (now - lastAllExhaustedNotifyAt >= NOTIFY_THROTTLE_MS) {
                lastAllExhaustedNotifyAt = now;
                notifyAdmin(
                    '⛔ 모든 Gemini 키 소진',
                    `기본/백업 키 모두 쿨다운 중입니다. (${caller}) 수동 반영 또는 할당량 회복 대기 필요.`
                );
            }
            return {
                success: false, response: null,
                error: '모든 Gemini API 키가 쿨다운 중입니다.',
                isRateLimited: true, keyLabel: null
            };
        }

        try {
            bumpUsage('apiCalls');
            const genAI = new GoogleGenAI({ apiKey: picked.apiKey });
            const result = await genAI.models.generateContent({ model, contents, config });
            bumpUsage('success');
            bumpTokens(caller, result && result.usageMetadata);
            // 성공: 이전 키에서 실패 후 전환된 경우 관리자에게 알림 (스로틀 10분)
            if (firstFailedKeyLabel && firstFailedKeyLabel !== picked.label) {
                const now = Date.now();
                if (now - lastSwitchNotifyAt >= NOTIFY_THROTTLE_MS) {
                    lastSwitchNotifyAt = now;
                    notifyAdmin(
                        '🔄 Gemini 키 자동 전환',
                        `${firstFailedKeyLabel} 키 429 → ${picked.label} 키로 전환 성공 (${caller})`
                    );
                }
            }
            return {
                success: true, response: result,
                error: null, isRateLimited: false, keyLabel: picked.label
            };
        } catch (e) {
            const errorMsg = e.message || '';
            const isRateLimited = errorMsg.includes('429') || errorMsg.includes('RESOURCE_EXHAUSTED');
            // [진단 로그] 모든 실패를 호출자/키/상태와 함께 남겨 원인(429 종류/404/인증 등)을 추적.
            //   "모든 키 소진"이 진짜 한도인지, 설정/일시 오류인지 로그로 바로 판별 가능.
            console.error(`[Gemini] 호출 실패 caller=${caller} key=${picked.label} rateLimited=${isRateLimited} err=${String(errorMsg).slice(0, 250)}`);
            if (isRateLimited) {
                bumpUsage('rateLimited');
                markRateLimited(picked.index, errorMsg);
                triedIndices.push(picked.index);
                if (!firstFailedKeyLabel) firstFailedKeyLabel = picked.label;
                // 다음 키로 폴백 시도 (루프 계속)
                continue;
            }
            // 429 외 오류: 폴백하지 않고 즉시 실패 반환 (구글 장애, 네트워크 등)
            return {
                success: false, response: null,
                error: e.message, isRateLimited: false, keyLabel: picked.label
            };
        }
    }
}

/**
 * 스트리밍 호출(비동기 제너레이터) — 키 선택·쿨다운 로직은 callGeminiRaw와 동일하나,
 * 전체 응답을 기다리지 않고 청크가 오는 대로 바로 넘겨준다(체감 대기시간 단축용).
 * 429는 스트림을 열기 *전*에만 다음 키로 폴백한다 — 스트림이 이미 시작된 뒤 중간에
 * 끊기면 그 시점까지 텍스트가 클라이언트에 이미 전달됐을 수 있어 재시도하지 않고
 * 에러를 그대로 던진다(호출부가 "여기까지만 받았다"로 처리).
 * @param {object} params - { model, contents, config, caller }
 * @yields {string} 텍스트 조각(delta)
 */
async function* callGeminiStream({ model, contents, config, caller = 'unknown' }) {
    // codex 는 조각 스트리밍이 없다 — 완성된 답을 한 번에 넘긴다(실패는 Gemini 스트림 실패와 같게 throw).
    if (codexBridge.active()) {
        const r = await codexBridge.callRaw({ contents, config, caller });
        if (!r.success) throw new Error(r.error || 'codex 실패');
        yield r.response.text;
        return;
    }
    // 사슬은 조각을 흘린다(2026-11-02 사용자 확정) — Claude·업스테이지·Gemini 칸은 조각, ChatGPT 칸만 완성본 한 번.
    //   첫 조각 전 실패만 다음 AI 로, 첫 조각 뒤 실패는 throw(아래 Gemini 스트림과 같은 관례). 상세: llm_chain.callStream
    if (llmChain.active() && !geminiOnly(config)) {
        yield* llmChain.callStream({ model, contents, config, caller }, geminiStreamDirect);
        return;
    }
    if (!hasAnyKey()) throw new Error('GEMINI_API_KEY가 설정되지 않았습니다.');
    yield* geminiStreamDirect({ model, contents, config, caller });
}

/**
 * 원래의 Gemini 스트림(키 선택·쿨다운). 사슬의 Gemini 칸도 이것을 부른다 — 사슬을 다시 타지 않는다.
 * hasAnyKey() 대신 keys.length 를 본다 — 사슬 요청 안에서는 hasAnyKey() 가 늘 true 라서.
 * @param {object} params - { model, contents, config, caller } @yields {string} 텍스트 조각
 * [연계] ← callGeminiStream(사슬 밖) · llm_chain.callStream(Gemini 칸)
 */
async function* geminiStreamDirect({ model, contents, config, caller = 'unknown' }) {
    if (!keys.length) throw new Error('GEMINI_API_KEY가 설정되지 않았습니다.');

    bumpUsage('requests', caller);
    const triedIndices = [];

    while (true) {
        const picked = pickNextKey(triedIndices);
        if (!picked) {
            const now = Date.now();
            if (now - lastAllExhaustedNotifyAt >= NOTIFY_THROTTLE_MS) {
                lastAllExhaustedNotifyAt = now;
                notifyAdmin('⛔ 모든 Gemini 키 소진', `기본/백업 키 모두 쿨다운 중입니다. (${caller})`);
            }
            throw new Error('모든 Gemini API 키가 쿨다운 중입니다.');
        }

        let stream;
        try {
            bumpUsage('apiCalls');
            const genAI = new GoogleGenAI({ apiKey: picked.apiKey });
            stream = await genAI.models.generateContentStream({ model, contents, config });
        } catch (e) {
            const errorMsg = e.message || '';
            const isRateLimited = errorMsg.includes('429') || errorMsg.includes('RESOURCE_EXHAUSTED');
            console.error(`[Gemini] 스트림 시작 실패 caller=${caller} key=${picked.label} rateLimited=${isRateLimited} err=${String(errorMsg).slice(0, 250)}`);
            if (isRateLimited) {
                bumpUsage('rateLimited');
                markRateLimited(picked.index, errorMsg);
                triedIndices.push(picked.index);
                continue; // 스트림 열기 전 실패만 다음 키로 폴백
            }
            throw e;
        }

        bumpUsage('success');
        let lastChunk = null;
        for await (const chunk of stream) {
            lastChunk = chunk;
            const t = chunk.text;
            if (t) yield t;
        }
        // 스트림 마지막 청크에 누적 usageMetadata가 실림(SDK 실측 확인 필요분 — 없으면 조용히 스킵).
        bumpTokens(caller, lastChunk && lastChunk.usageMetadata);
        return;
    }
}

/**
 * 단발 텍스트 응답 헬퍼 — callGeminiRaw 를 감싸 기존 { success, text } 계약을 유지.
 */
async function callGemini(args) {
    const r = await callGeminiRaw(args);
    if (r.success) {
        let text = null;
        try { text = r.response.text; } catch (e) { text = null; }
        return { success: true, text, error: null, isRateLimited: false, keyLabel: r.keyLabel };
    }
    return { success: false, text: null, error: r.error, isRateLimited: r.isRateLimited, keyLabel: r.keyLabel };
}

/**
 * 단발 호출 — 그 모델을 한 번 부르고 끝낸다. 키 쿨다운·키 전환·관리자 알림을 건드리지 않고, AI 사슬·ChatGPT 다리도 타지 않는다.
 * Gemma(같은 키로 부르는 다른 모델)에 쓴다: Gemma 의 한도 초과(429)가 공용 키를 쿨다운시키면 챗봇·색칠의 Gemini 까지 함께 멈춘다 — 모델마다 한도가 따로다.
 * 예: await callPlain({ model:'gemma-4-31b-it', contents:'…', caller:'Bulletin-forecast-Gemma' }) → { success:true, text:'…' } | { success:false, error:'…', isRateLimited:true }
 * @param {{model:string, contents:string|object, config?:object, caller?:string, timeoutMs?:number}} a
 *   timeoutMs = 이만큼 답이 없으면 실패로 돌려준다(기본 60초). 없으면: Gemma 가 답이 없을 때 색칠·격상 AI 가 거기서 멈춘다
 *   (실측 2026-11-19: gemma-4-26b 는 「생각」을 기본으로 두면 글 한 편에 147~203초, gemma-4-31b 는 짧은 글에도 38~45초·「수요 과다」 503).
 * @returns {Promise<{success:boolean, text:string|null, error:string|null, isRateLimited:boolean}>}
 * [연계] ← services/bulletin_ai.js(Gemma 칸 · 관리자 「시험 호출」)
 */
async function callPlain({ model, contents, config, caller = 'unknown', timeoutMs = 60000 }) {
    if (!keys.length) return { success: false, text: null, error: 'GEMINI_API_KEY가 설정되지 않았습니다.', isRateLimited: false };
    bumpUsage('requests', caller);
    let timer = null;
    try {
        bumpUsage('apiCalls');
        const result = await Promise.race([
            new GoogleGenAI({ apiKey: keys[0].apiKey }).models.generateContent({ model, contents, config: config || {} }),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${Math.round(timeoutMs / 1000)}초 안에 답이 없다(시간 초과)`)), timeoutMs); }),
        ]);
        bumpUsage('success');
        bumpTokens(caller, result && result.usageMetadata);
        const text = result.text;   // 읽다가 던지면 아래 catch 가 실패로 돌려준다(조용히 삼키지 않는다)
        return { success: true, text: typeof text === 'string' ? text : null, error: null, isRateLimited: false };
    } catch (e) {
        const msg = String((e && e.message) || e), limited = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
        console.error(`[Gemini] 단발 호출 실패 caller=${caller} model=${model} rateLimited=${limited} err=${msg.slice(0, 250)}`);
        return { success: false, text: null, error: msg, isRateLimited: limited };
    } finally { clearTimeout(timer); }
}

module.exports = {
    callGemini,
    callPlain,
    callGeminiRaw,
    callGeminiStream,
    getKeysStatus,
    getUsageStats,
    hasAnyKey,
    AI_COOLDOWN_MS
};
