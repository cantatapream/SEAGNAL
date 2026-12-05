'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/bulletin_escalation_push.js
 * 역할  : 「격상 가능성」 푸시 — 기상청이 「풍랑경보·태풍특보로 변경될 가능성」을 알린 해역(메인 화면 카드에 🔺 가 붙는 해역)의
 *         구독자에게 푸시를 보낸다. 매분 격상 가능성 계산(bulletin_escalation) 결과를 앞 분과 견줘, 새로 생긴 안내와
 *         내용(시점)이 바뀐 안내만 묶어 보낸다. 누르면 앱이 그 사람이 받은 해역 중 가장 위 카드를 연다(client/fix_popup_logic.js).
 * 사용자 2026-12-05:
 *   「풍랑이나 태풍으로 격상될 가능성에 대해서 언급한다면 해당 해역을 구독하고있는 사람에 대해서 푸시알림을 보내고자 하고,
 *     푸시 알림을 누르고 들어온 사람은 해당 구역의 특보 카드가 열리도록 … 4개 중 가장 상단에 있는 특보구역 카드가 열리도록」
 *   「주요 내용이 바뀌는경우, 기존에는 가능성만 있었다면 다음 안내에 시점이 추가된다던지, 기존과 변경된 내용이 있다면 추가 푸시 알림」
 *   「따로 보내도록 하자」(같은 통보문의 발표 푸시와) · 「권장대로 하자」(🔺 가 실제로 붙는 해역만 · 「발표 정보」 설정 + 야간 거부 · 밤사이 건은 건너뜀)
 *   「맞아 낮아졌다고 하면 별도 푸시 불필요. 경보 발표가 나오면 그때는 격상 푸시 기존에 있던게 나가면 돼」
 *   「예상시점 : 정보 없음 이라고 하는게 좋겠는데 ?」 · 「그냥 예상시점만 표시하고 (이전:시점없음)은 표시하지 않도록」 ·
 *   (날씨해설에서 온 안내는 처음 한 번만) 「좋아. 진행하자」
 * 규칙:
 *   · 보내는 해역 = 격상 가능성 목록에 있고 **카드에 🔺 가 보이는** 해역 — 그 해역에 풍랑 특보(발효·발효 전·예비)가 있고,
 *     풍랑 가능성은 경보·태풍이 아닐 때 / 태풍 가능성은 태풍특보가 아닐 때(client/js/forecast/alerts/escalation.js zoneEscalations 와 같은 조건).
 *   · 같은 해역·같은 종류: 처음 보이면 보낸다. 통보문에서 온 안내는 시점(날짜 + 시간대)이 생기거나 달라지면 「(시점 변경)」으로 다시 보낸다.
 *     날씨해설(단기·초단기 전망)에서 온 안내는 처음 한 번만 — 같은 안내를 12시간마다 다시 쓰며 「새벽부터」 같은 글자가 붙었다 빠진다
 *     (2026년 본청 단기전망 680편 모의: 「내용 바뀜」 10건 중 7건이 글자 차이).
 *   · 시점 견주기는 「월-일 + 시간대 낱말」 — 「오후」와 「오후(12시~18시)」·「오후부터」는 같은 것(글자로 견주면 같은 내용이 다시 나간다 — 22개월 모의 4건).
 *   · 처음 켠 때 · 통보문 기준으로 막 바꾼 때 · 통보문을 못 받다가(10분 넘게·보충 중) 다시 받은 첫 회차는 **기준선만**(푸시 없음).
 *   · 안내가 사라진 해역은 KEEP_MS 동안 기억한다 — 없으면: 그 해역 특보가 잠깐 비었다 돌아오는 때(해제 3분 뒤 다시 발효 — 2026-11-29 전남북부서해앞바다)
 *     같은 안내가 「새 안내」로 또 나간다.
 *   · 시점이 **빠지는** 쪽(시점 있음 → 없음)은 다시 보내지 않는다 — 「예상시점 : 정보 없음」으로 바뀌었다고 알릴 것이 없다(사용자 말은 「시점이 추가된다던지」. 22개월 실자료에 0건).
 *   · 보충(끊긴 동안의 통보문을 몰아 받기)이 끝난 첫 회차도 기준선만 — 보충은 한 회차 안에서 시작해 끝나기도 한다(bulletin_watch.catchUpEndMs).
 *   · 서버를 켠 뒤 첫 회차에는 「시점 변경」을 보내지 않고 기록만 고친다 — 없으면: 배포로 시점 글 읽는 법이 바뀐 날, 살아 있는 안내가 전부 「(시점 변경)」으로 한꺼번에 나간다.
 *     (다만 끄기 전에 보내려다 못 보낸 시점 변경은 첫 회차에도 보낸다 — 없으면: 실패 직후 재시작하면 그 변경이 영영 안 나간다. 3차 독립 검토 S1)
 *   · 보내기는 묶음마다 따로, **미발송 보관함(pending)을 쓰지 않는다**(push_sender noPending). 못 보낸 묶음(서버 오류 · 점검 모드)은 기록을 되돌려 다음 분에 다시 판단한다 —
 *     없으면: 보관함은 24시간까지 다시 보내면서 「아직 🔺 가 붙는가」를 다시 보지 않아 낡은 안내가 나가고, 밤에 못 보낸 것이 아침에 야간 거부자에게 나간다(독립 검토 2026-12-05).
 *     다시 보내 보는 것은 MAX_TRY 번까지 — 없으면: 발송 창구가 「다 보낸 뒤」 오류로 답하는 고장(푸시 기록 파일 깨짐 등)에서 같은 푸시가 매분 모두에게 나간다(2차 독립 검토).
 *     점검 모드로 못 보낸 것은 횟수에 세지 않는다(보낸 것이 없다 — 점검이 풀린 첫 분에, 아직 살아 있는 안내면 보낸다).
 * MMIS 코드와 엮지 않는다 — 통보문 기준(services/warning_source)일 때만 보낸다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/bulletin_escalation(run 결과 items) · services/bulletin_status(zones · STALE_MS) · services/warning_source(isBulletin) ·
 *                   services/bulletin_watch(catchingUp) · push_sender.sendGroups(→ /api/push-custom → services/push_helpers.generateMessage 'escalation')
 *  - 저장          : data/bulletin_escalation_push.json(보낸 안내 — 해역|종류 → 시점·출처)
 *  - 나를 쓰는 곳  : scheduler.js(격상 가능성 계산 다음 매분 tick) · 검사 scripts/test_bulletin_escalation_push.js
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'bulletin_escalation_push.json');
const KEEP_MS = 6 * 3600e3;   // 사라진 안내를 기억하는 시간 — 머리 주석 「안내가 사라진 해역은」
const BANDS = ['늦은 오후', '늦은 밤', '이른 새벽', '새벽', '아침', '오전', '낮', '오후', '저녁', '밤'];
const MAX_TRY = 3;             // 같은 안내를 다시 보내 보는 횟수 — 머리 주석 「못 보낸 묶음」
const KIND = { wave: { typeName: '풍랑', level: '경보' }, typhoon: { typeName: '태풍', level: '특보' } };

/** KST 월·일. 예: mdOf(Date.parse('2026-12-06T00:00:00+09:00')) → { m:12, d:6 } */
const mdOf = (ms) => { const d = new Date(ms + 9 * 3600e3); return { m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };

/**
 * 안내 하나의 시점을 견줄 값으로 — 「월-일 시간대」. 시점이 없으면 ''.
 * 예: sigOf({ dayMs: 12월 6일, label:'새벽(00시~06시)' }) → '12-6 새벽' · sigOf({ dayMs:null, label:'' }) → ''
 * @param {{dayMs:number|null, label:string}} it @returns {string}
 * [연계] ← tick(이 파일)
 */
function sigOf(it) {
    const label = String((it && it.label) || '').replace(/\s+/g, '');   // 「늦은오후」와 「늦은 오후」는 같은 것 — 띄어쓰기는 견주지 않는다
    const band = BANDS.find((b) => label.includes(b.replace(/\s+/g, ''))) || label.replace(/\([^)]*\)/g, '').replace(/부터$/, '');
    const day = it && it.dayMs != null ? (() => { const x = mdOf(it.dayMs); return x.m + '-' + x.d; })() : '';
    return [day, band].filter(Boolean).join(' ');
}

/**
 * 푸시에 적을 예상시점 글. 시점이 없으면 ''(문구 쪽이 「정보 없음」으로 적는다).
 * 예: whenOf({ dayMs: 12월 8일, label:'새벽(00시~06시)' }) → '12월 8일 새벽(00시~06시)' · whenOf({ dayMs:null, label:'' }) → ''
 * @param {{dayMs:number|null, label:string}} it @returns {string}
 * [연계] ← tick(이 파일) → push_helpers.generateMessage(items[].escWhen)
 */
function whenOf(it) {
    const label = String((it && it.label) || '').replace(/\s+/g, ' ').trim();
    if (!it || it.dayMs == null) return label;
    const x = mdOf(it.dayMs);
    return `${x.m}월 ${x.d}일${label ? ' ' + label : ''}`;
}

/**
 * 그 해역 카드에 그 종류 🔺 가 보이는가(앱 escalation.js zoneEscalations 와 같은 조건 — 통보문 기준 상태로 본다).
 * 예: shows({ kind:'formal', type:'풍랑', level:'주의보' }, 'wave') → true · shows({ type:'풍랑', level:'경보' }, 'wave') → false · shows(undefined, 'wave') → false
 * @param {object|undefined} z bulletin_status 의 해역 상태 @param {'wave'|'typhoon'} kind @returns {boolean}
 * [연계] ← tick(이 파일)
 */
function shows(z, kind) {
    if (!z) return false;
    const st = [z, z.next, z.upYebi].filter(Boolean);
    const wave = st.some((a) => a.type === '풍랑'), typhoon = st.some((a) => a.type === '태풍'), warning = st.some((a) => a.level === '경보');
    if (!wave) return false;
    return kind === 'typhoon' ? !typhoon : !typhoon && !warning;
}

/**
 * 보낼 안내들을 발송 묶음으로 — 종류 · 새 안내/시점 변경 · 출처가 같은 것끼리 한 묶음, 묶음 안에서는 예상시점이 같은 해역끼리 한 줄.
 * 예: toGroups([{ zone:'A', kind:'wave', changed:false, source:'통보문', when:'12월 6일 밤(18시~24시)' }, { zone:'B', … 같은 값 }])
 *       → [{ templateId:'escalation', typeName:'풍랑', level:'경보', items:[{ zones:['A','B'], escWhen:'12월 6일 밤(18시~24시)', escSource:'통보문' }] }]
 * @param {Array<{zone:string, kind:string, changed:boolean, source:string, when:string}>} list @returns {Array<object>}
 * [연계] ← tick(이 파일) → push_sender.sendGroups
 */
function toGroups(list) {
    const groups = new Map();
    for (const x of list) {
        const k = [x.kind, x.changed ? 'c' : 'n', x.source].join('|');
        if (!groups.has(k)) groups.set(k, Object.assign({ templateId: x.changed ? 'escalation_change' : 'escalation', items: [] }, KIND[x.kind]));
        const g = groups.get(k);
        let it = g.items.find((i) => i.escWhen === x.when);
        if (!it) { it = { zones: [], escWhen: x.when, escSource: x.source }; g.items.push(it); }
        if (!it.zones.includes(x.zone)) it.zones.push(x.zone);
    }
    return [...groups.values()];
}

/**
 * 실행기를 만든다. 검사에서는 발송·스위치·관찰기·저장 위치·시계를 바꿔 끼운다.
 * @param {{file?:string, source?:{isBulletin:function}, watch?:{catchingUp?:function}, send?:function(Array):Promise<boolean>, blocked?:function():boolean, staleMs?:number, now?:function():number}} [o]
 * @returns {{tick:function(object, object):Promise<object>, _state:function():object}}
 * [연계] ← module.exports.tick(실제) · 검사
 */
function createEscPush({ file = FILE, source = require('./warning_source'), watch = require('./bulletin_watch'),
    send = (groups) => require('../push_sender').sendGroups(groups, { noPending: true }), blocked = () => require('../push_sender').isPushBlocked(), staleMs = require('./bulletin_status').STALE_MS, now = () => Date.now() } = {}) {
    let s = null, running = false, firstTick = true;
    const load = () => { if (s) return s; try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn('[격상 가능성 푸시] 상태 파일을 못 읽어 기준선부터 다시:', e.message); s = {}; } if (!s || typeof s !== 'object' || Array.isArray(s)) s = {}; if (!s.sent || typeof s.sent !== 'object') s.sent = {}; if (s.tries !== undefined && (!s.tries || typeof s.tries !== 'object' || Array.isArray(s.tries))) delete s.tries; return s; };   // tries 가 깨진 꼴이면 버린다 — 없으면: 아래 delete s.tries[k] 가 매분 던져 영영 멈춘다(3차 독립 검토)
    //   저장에 실패하면 메모리의 기록을 버린다(다음 분에 파일에서 다시 읽는다) — 없으면: 「보냈다」는 기록만 메모리에 남아 그 안내가 영영 안 나간다.
    const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); } catch (e) { s = null; throw e; } };

    /**
     * 한 번 돈다(매분). st = 통보문 기준 특보현황(bulletin_status.run 결과) · esc = 격상 가능성 계산 결과(bulletin_escalation.run 결과).
     * 예: await tick(st, esc) → { sent:[{zone, kind, changed, source, when}], groups:2 } · MMIS 기준이면 { skipped:'mmis' } · 못 받는 중이면 { held:true } · 기준선이면 { baseline:'…' }
     * @returns {Promise<object>}
     * [연계] ← scheduler.js(매분)
     */
    async function tick(st, esc) {
        load();
        if (!source.isBulletin()) { if (s.active) { s.active = false; save(); } return { skipped: 'mmis' }; }
        if (running) return { skipped: 'running' };
        running = true;
        try {
            const t = st && st.updatedAt ? Date.parse(st.updatedAt) : now();
            const catchUp = !!(watch.catchingUp && watch.catchingUp());
            const stale = !st || !st.zones || !(t - (st.listsOkMs || 0) < staleMs) || !esc || !esc.items;
            if (catchUp || stale) { if (!s.held) { s.held = true; save(); } return { held: true }; }
            const baseline = !s.active ? '처음(또는 통보문 기준으로 막 바꿈)' : s.held ? '통보문을 다시 받기 시작함'
                : (watch.catchUpEndMs && watch.catchUpEndMs() > (s.lastOkMs || 0)) ? '보충이 끝남' : null;
            const quietChange = firstTick; firstTick = false;   // 켠 뒤 첫 회차 — 머리 주석 「서버를 켠 뒤 첫 회차에는」
            const out = [], seen = new Set();
            for (const [zone, list] of Object.entries(esc.items)) for (const it of list || []) {
                if (!it || !KIND[it.kind] || !(it.expMs > t) || !shows(st.zones[zone], it.kind)) continue;
                const k = zone + '|' + it.kind, sig = sigOf(it), fromBulletin = it.source === '통보문', prev = s.sent[k];
                if (seen.has(k)) continue;   // 같은 해역·종류가 둘이면 앞의 것(통보문이 먼저 들어 있다)
                seen.add(k);
                if (!prev) { if (!baseline) out.push({ k, prev: null, zone, kind: it.kind, changed: false, source: it.source, when: whenOf(it) }); s.sent[k] = { sig, source: it.source, seenMs: t }; continue; }
                if (fromBulletin && prev.sig !== sig && !sig && prev.sig) { prev.seenMs = t; prev.source = '통보문'; continue; }   // 시점이 빠짐 — 보내지 않고 앞 시점 기록도 그대로(같은 시점이 돌아와도 다시 안 보낸다)
                if (fromBulletin && prev.sig !== sig) { if (!baseline && !(quietChange && !(s.tries && k in s.tries))) out.push({ k, prev, zone, kind: it.kind, changed: true, source: it.source, when: whenOf(it) }); s.sent[k] = { sig, source: it.source, seenMs: t }; continue; }
                prev.seenMs = t;
                if (fromBulletin && prev.source !== '통보문') prev.source = '통보문';
            }
            for (const [k, v] of Object.entries(s.sent)) if (!seen.has(k) && !(t - (v.seenMs || 0) < KEEP_MS)) delete s.sent[k];
            //   횟수는 「지금 보내려는 것」에만 남긴다 — 안내가 사라졌거나, 시점이 원래대로 돌아와 보낼 것이 없어졌으면 지운다.
            //   없으면: 옛 실패 횟수가 해역·종류에 묻어 남아, 나중의 다른 시점 변경이 한두 번 만에 포기된다(3차 독립 검토 S2·S3·S8).
            if (s.tries) { const want = new Set(out.map((x) => x.k)); for (const k of Object.keys(s.tries)) if (!want.has(k)) delete s.tries[k]; }
            s.active = true; s.held = false; s.lastOkMs = t;
            const groups = toGroups(out);
            //   상태를 먼저 저장한다 — 보내는 도중 서버가 꺼졌다 켜지면 같은 안내가 또 나간다. 못 보낸 묶음은 아래에서 기록을 되돌린다.
            save();
            if (baseline) { console.log(`[격상 가능성 푸시] 기준선만 세움(푸시 없음) — ${baseline} · 지금 안내 ${seen.size}곳`); return { baseline, sent: [], groups: 0 }; }
            if (groups.length) {
                console.log(`[격상 가능성 푸시] ${groups.length}묶음: ` + out.map((x) => `${x.zone}(${x.kind === 'wave' ? '풍랑' : '태풍'}${x.changed ? ' 시점 변경' : ''} · ${x.when || '시점 없음'})`).join(', '));
                const failed = [], isBlocked = !!blocked();
                for (const g of groups) {
                    let okSend = false;
                    try { okSend = !isBlocked && await send([g]); } catch (e) { console.warn('[격상 가능성 푸시] 보내기 실패:', e && e.message); }
                    if (okSend) continue;
                    const zs = new Set(g.items.flatMap((i) => i.zones)), changed = g.templateId === 'escalation_change', src = g.items[0].escSource;
                    for (const x of out) if (zs.has(x.zone) && KIND[x.kind].typeName === g.typeName && x.changed === changed && x.source === src) failed.push(x);
                }
                if (s && s.tries) { let cleared = false; for (const x of out) if (!failed.includes(x) && s.tries[x.k]) { delete s.tries[x.k]; cleared = true; } if (cleared && !failed.length) save(); }   // 보냈으면 횟수를 지운다
                if (failed.length && s) {   // 못 보낸 것은 보내기 전 기록으로 되돌린다 → 다음 분에 (아직 🔺 가 붙어 있으면) 다시 보낸다
                    s.tries = s.tries || {};
                    const again = [];
                    for (const x of failed) {
                        s.tries[x.k] = (s.tries[x.k] || 0) + (isBlocked ? 0 : 1);   // 점검 모드는 횟수를 올리지 않되 「못 보낸 것이 있다」는 표시는 남긴다(재시작 뒤 첫 회차가 이 표시를 본다)
                        if (s.tries[x.k] >= MAX_TRY) { delete s.tries[x.k]; continue; }   // 그만 — 「보냄」 기록을 그대로 둔다
                        again.push(x);
                        if (x.prev) s.sent[x.k] = x.prev; else delete s.sent[x.k];
                    }
                    save();
                    console.warn(`[격상 가능성 푸시] ${failed.length}곳을 못 보냄(${isBlocked ? '점검 모드' : '발송 오류'}) — 다음 분에 다시 판단 ${again.length}곳` + (again.length < failed.length ? ` · ${MAX_TRY}번 못 보내 그만둠 ${failed.length - again.length}곳` : '') + ': ' + failed.map((x) => x.zone).join(', '));
                    return { sent: out.filter((x) => !failed.includes(x)), failed, groups: groups.length };
                }
            }
            return { sent: out, groups: groups.length };
        } finally { running = false; }
    }
    return { tick, _state: () => load() };
}

let real = null;
module.exports = {
    tick: (st, esc) => (real = real || createEscPush()).tick(st, esc),
    createEscPush, sigOf, whenOf, shows, toGroups, KEEP_MS, MAX_TRY, FILE,
};
