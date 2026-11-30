'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/news_collector.js
 * 역할  : 「뉴스·공지·어황」 탭의 오늘의 뉴스 — 1시간마다 네이버 뉴스에서 해양 기사를 모아, 확실한 것만 거르고,
 *         AI 판정(services/news_judge)으로 해양종사자에게 영향이 있는 기사만 카드로 만들어 날짜별로 저장한다.
 *         같은 사건은 한 장으로 묶고, 대표 기사 페이지에서 미리보기 사진(og:image)·언론사 이름만 읽어 둔다. 30일이 지나면 지운다.
 * 사용자 확정(원문은 client/js/notice/news_hub.design.md §1·§1-2):
 *   「1시간 간격으로 업데이트」 · 날짜 하나 = 그날 0~24시 KST · 「최신순」 · 하루 상한 없음 · 「푸시는 보내지말자」 · 「그냥 대표사진으로 받아와」 ·
 *   묶음 카드 = 대표 기사 시각 + 「○○ 외 N건」 · 「각 카드마다 … 아코디언 열어본 횟수도 기록」 · 「뉴스는 1개월치」 · 관리자가 검색어 추가·삭제(「추천대로」)
 * 동작(run — 매시 2분 KST):
 *   ① 검색어마다 최신순 한 쪽(100건)을 받는다. 그 쪽이 모두 지난 확인 뒤 기사면 다음 쪽(최대 3쪽 — 기사가 많은 검색어는 100건이 하루가 안 된다, 실측 2026-11-20 「어선 사고」 100건 = 약 29시간).
 *   ② 주소·제목으로 겹친 기사를 지우고, 이미 판정한 기사(seen)를 뺀다. 마트 할인 기사처럼 확실한 것만 기계로 버린다
 *      (낱말로 넓게 거르지 않는다 — 견본에서 「수상」이 「수상레저」 법안 기사를 잘못 버렸다).
 *   ③ AI 판정(BATCH 개씩 — 앞 묶음에서 만든 카드도 다음 묶음에 「이미 실은 카드」로 준다. 실제 시험 2026-11-21: 묶음끼리 못 보면 해광호가 카드 3장으로 갈라졌다).
 *      3점 이상만 카드. 같은 사건은 묶는다. 이미 실은 카드와 같은 사건이면: 같은 날이면 그 카드에 더하고(새 사실이면 카드 머리를 최신 소식으로 바꾼다),
 *      다른 날이면 새 사실이 있을 때만 새 카드(사용자 「사고 보도의 경우 새소식 있을 때만」 — 질문이 「매일 다시 올릴까요」였다).
 *      판정이 끝까지 실패한 기사는 pending 에 두고 다음 시간에 다시 묻는다(26시간이 지나면 버린다).
 *   ③-2 새 카드가 생긴 날은 그날 카드 전체(숨긴 것 빼고)를 news_judge.groupDuplicates 로 한 번 더 묶어 같은 사건 카드를 합친다
 *      (사용자 2026-11-22 「중복내용 제외」 — 판정 묶음에서 빠뜨려 해수부 원산지 점검 한 발표가 카드 4장으로 실렸다).
 *   ①-2 (2026-11-30) 기업마당 지원사업 공고(BIZINFO_API_KEY) 중 어업·수산 것을 뉴스와 같은 판정으로 · 보강 검색어를 운영 검색어에 한 번만 더함(addKeywordsOnce)
 *   ③-0 (2026-11-30 피클 기준) 3점 이상 기사는 페이지를 미리 읽어 실제 입력일(parsePublished)이 목록 날짜보다 24시간 넘게 앞서면 「옛 기사 다시 올림」으로 뺀다 ·
 *        대표 기사는 1차 출처 우선(hostTier: 정부 보도자료 > 통신사 > 그 밖)
 *   ④ 새 카드의 대표 기사 페이지에서 og:image·og:site_name 을 읽는다(사진 파일은 저장하지 않는다 — 주소만).
 *   ⑤ 30일이 지난 날짜 파일·조회 수를 지운다. 결과를 state.json 에 남긴다(관리자 화면이 「마지막 갱신·결과」를 띄운다 — 조용한 실패를 막는다).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : services/naver_search(searchNews) · services/news_judge(judge · groupDuplicates) · services/atomic_write
 *  - 저장          : data/news/<YYYY-MM-DD>.json(그날 카드·뺀 기사) · state.json · views.json(펼친 횟수) · seen.json(판정한 기사 열쇠 3일) · pending.json · kwstate.json(검색어마다 마지막으로 받은 때) · data/news_config.json(검색어)
 *  - 나를 쓰는 곳  : server.js(운영에서만 start) · routes/news.js(앱 · 관리자) · 검사 scripts/test_news_collector.js
 *  관리자(2026-11-21 시안 8-3 · 사용자 「뺀기사는 원문 링크 볼수있는 버튼 [원문] 반영」): 실린 카드 숨기기·다시 보이기 · AI 가 뺀 기사 싣기 · 검색어 · 지금 갱신.
 *   숨긴 카드도 「이미 실은 카드」로 판정에 주어 같은 사건 후속 기사는 숨긴 카드에 합쳐진다(같이 숨겨짐 — 사용자 2026-11-21 「이대로 두기」).
 *   매시 수집이 도는 중에 바꾸면 그 수집이 끝난 뒤에 적용한다(afterRun — 도는 쪽이 날짜 파일을 다시 쓰며 관리자 변경을 덮지 않게).
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeFileAtomic } = require('./atomic_write');

const DATA = path.join(__dirname, '..', 'data');
const KEEP_DAYS = 30;                       // 사용자 「뉴스는 1개월치」
const STALE_MS = 24 * 3600000;               // 기사 페이지의 실제 입력일이 네이버가 알려 준 날짜보다 이만큼 넘게 앞서면 「옛 기사 다시 올림」으로 뺀다(피클 기준 「24시간 밖의 기사는 무조건 버립니다」)
const FIRST_WINDOW_MS = 26 * 3600000;       // 처음 돌 때·오래 멈췄다 다시 돌 때 거슬러 보는 길이(어제 아침부터)
const OVERLAP_MS = 15 * 60000;              // 지난 확인과 15분 겹쳐 본다 — 네이버 색인이 늦게 올라오는 기사를 놓치지 않게(겹친 것은 seen 이 거른다)
const SEEN_MS = 3 * 86400000, PENDING_MS = 26 * 3600000;
const MAX_PAGES = 3, REJECT_MAX = 400, MIN_SCORE = 3;
const DEFAULT_KEYWORDS = [
    // 조업 규칙
    '금어기', '금채기', '총허용어획량', '금지체장', '어구 규제', '조업구역', '수산자원보호구역',
    // 돈
    '어업 보조금', '수산 보조금', '어업인 지원금', '수산 지원사업', '면세유 어업', '어선 감척', '수산직불금', '어선보험', '양식 재해보험', '수산물 가격',
    // 처벌·의무
    '불법조업 단속', '해경 단속', '수산업법 개정', '어선법 개정', '선원법 개정', '수상레저안전법', '낚시관리법', '해양 과태료',
    // 안전
    '어선 전복', '어선 침몰', '어선 화재', '어선 충돌', '선원 실종', '해상 사고', '낚시어선 사고', '수상레저 사고', '연안사고 위험예보',
    // 바다 여건
    '적조', '고수온', '해파리', '양식 피해', '어획량',
    // 갈등·제도
    '해상풍력 어민', '공유수면 점용', '외국인 선원', '어민 집회', '해양수산부 입법예고',
];
/**
 * 검색어 보강(2026-11-30) — 운영에서 놓친 기사 4건(낚시어선 승선자명부 법안 · KOMSA 윤활유 무료 분석 · 수산업법 시행령 동해 3해리 조업분리 ·
 * 어선 교체 취득세 감면)이 관리자 「AI 가 뺀 기사」에도 없었다 = 검색에 안 걸렸다(사용자 확인 「승선자명부 komsa 3해리, 취득세 모두 없어」).
 * 운영은 관리자가 고친 검색어(news_config.json)를 쓰므로 기본 목록만 바꿔서는 안 들어간다 → 한 번만 더해 넣는다(addKeywordsOnce — 관리자가 나중에 지우면 다시 넣지 않는다).
 */
const KEYWORD_ADDS = { id: 'kw-20261130', list: ['낚시어선', '승선자명부', '해루질', '어선 취득세', '어업인 감면', '면세유', '수산업법 시행령', '조업금지구역', '어선 검사', '해양교통안전공단', '직불제 어업인', '어업인 경영안정', '청년어촌정착', '수산자원관리법'] };
DEFAULT_KEYWORDS.push(...KEYWORD_ADDS.list.filter((k) => !DEFAULT_KEYWORDS.includes(k)));
/**
 * 기업마당(정부 지원사업 공고) — 뉴스가 아닌 공고라 네이버 뉴스 검색에 안 잡힌다(사용자 2026-11-30 「1 2 3 모두 진행」의 2).
 * 공고 제목·개요·대상·기관에 이 낱말이 있는 것만 뉴스와 같은 판정으로 보낸다. 열쇠는 운영 비밀 BIZINFO_API_KEY.
 */
const BIZ_URL = 'https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do';
const BIZ_RE = /어업|수산|어선|양식|어촌|어민|어항|해양수산|해녀|낚시|선원|수협|해조|패류|김\s?양식/;
// 확실한 것만 기계로 버린다(②). 넓은 낱말 거르기는 하지 않는다.
const DROP_RE = [
    /(이마트|롯데마트|홈플러스|코스트코|쿠팡|컬리|GS25|CU|세븐일레븐|이마트24)[^.]{0,30}(할인|특가|세일|반값)/,
    /(할인|특가|세일|반값)[^.]{0,20}(이마트|롯데마트|홈플러스|코스트코)/,
];

/** KST 날짜. 예: kstDate(Date.parse('2026-11-20T16:00Z')) → '2026-11-21' */
const kstDate = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
/** 카드에 보일 시각. 예: '11.20 14:36' */
const kstShort = (ms) => { const d = new Date(ms + 9 * 3600000); return String(d.getUTCMonth() + 1).padStart(2, '0') + '.' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
/** 검색 결과의 <b> 강조·엔티티를 걷는다. 예: '<b>금어기</b> &quot;해제&quot;' → '금어기 "해제"' */
function clean(s) {
    return String(s || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ').trim();
}
/** 같은 기사인지 볼 열쇠 — 주소(쿼리 중 추적용 꼬리 뺌). */
function urlKey(u) {
    try { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|from$|fbclid$)/i.test(k)) x.searchParams.delete(k); return (x.host.replace(/^www\./, '') + x.pathname + (x.search || '')).toLowerCase(); }
    catch (_) { return String(u || '').toLowerCase(); }
}
/** 제목 열쇠 — 띄어쓰기·문장부호를 뺀다(같은 기사를 여러 매체가 그대로 받아 쓴 경우). */
const titleKey = (t) => String(t || '').replace(/\[[^\]]*\]|【[^】]*】/g, '').replace(/[^0-9A-Za-z가-힣]/g, '').slice(0, 60);
const hostOf = (u) => { try { return new URL(u).host.replace(/^(www|m|news|mnews)\./, ''); } catch (_) { return ''; } };
const idOf = (s) => 'n' + crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 10);

/**
 * 기사 페이지에서 미리보기 사진·언론사 이름을 읽는다. 실패하면 빈 값(사진 없이 기본 그림이 나간다).
 * 로고로 보이는 사진(주소에 logo·favicon·default)은 버린다 — 견본에서 방송사 로고가 대표사진으로 온 일이 있었다(포항MBC).
 * 예: await realMeta('https://www.kbmaeil.com/article/…') → { image:'https://…/20261120500144.jpg', site:'경북매일' }
 */
/**
 * 기사 페이지에서 실제 입력일을 읽는다 — 메타(article:published_time 등)·JSON-LD datePublished·본문 「입력/등록 2026.11.27 10:00」 중 **가장 이른 것**.
 * (다시 올린 기사는 메타는 새 날짜·본문 「입력」은 옛 날짜인 경우가 있다 — 이른 쪽이 원래 날짜)
 * 시간대가 없으면 한국 시각. 날짜만 있으면 그날 끝(23:59)으로 본다 — 시각을 모를 때 멀쩡한 기사를 옛것으로 오판하지 않게.
 * 예: parsePublished('<meta property="article:published_time" content="2026-08-01T10:00:00+09:00">') → Date.parse('2026-08-01T01:00Z') · 못 찾으면 NaN
 * @param {string} html @returns {number}
 * [연계] ← realMeta · 검사 test_news_collector
 * [왜] 사용자 2026-11-30(다른 앱 피클 기준) 「본문 안의 실제 '입력 YYYY-MM-DD'를 확인해서 24시간 밖의 기사는 무조건 버립니다」
 */
function parsePublished(html) {
    const h = String(html || '');
    const out = [];
    const iso = (v) => {   // 2026-11-27T10:00:00+09:00 · 2026-11-27 10:00 · 2026.11.27 · 20261127
        const m = String(v || '').trim().match(/^(\d{4})[-.\/]?(\d{2})[-.\/]?(\d{2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}:?\d{2})?/);
        if (!m) return NaN;
        if (m[4] == null) return Date.UTC(+m[1], m[2] - 1, +m[3], 23 - 9, 59);
        const tz = m[7] ? (m[7] === 'Z' ? 0 : (m[7][0] === '-' ? -1 : 1) * (parseInt(m[7].slice(1, 3), 10) * 60 + parseInt(m[7].slice(-2), 10))) : 540;
        return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - tz * 60000;
    };
    for (const prop of ['article:published_time', 'og:article:published_time', 'og:regDate', 'pubdate', 'publishdate', 'publish-date', 'datePublished']) {
        const m = h.match(new RegExp('<meta[^>]+(?:property|name|itemprop)=["\']' + prop + '["\'][^>]*>', 'i'));
        const c = m && m[0].match(/content=["']([^"']+)["']/i);
        if (c) out.push(iso(c[1]));
    }
    const ld = h.match(/"datePublished"\s*:\s*"([^"]+)"/);
    if (ld) out.push(iso(ld[1]));
    const body = h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const re = /(?:기사\s*입력|입력|등록|작성)\s*(?:일|일시)?\s*[:：]?\s*(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?\.?(?:\s*(?:오전|오후)?\s*(\d{1,2}):(\d{2}))?/g;
    let m, n = 0;
    while ((m = re.exec(body)) && n++ < 5) out.push(iso(m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0') + (m[4] != null ? ' ' + m[4].padStart(2, '0') + ':' + m[5] : '')));
    const ok = out.filter((x) => Number.isFinite(x) && x > Date.UTC(2000, 0, 1));
    return ok.length ? Math.min(...ok) : NaN;
}

/**
 * 출처 등급 — 같은 사건이면 높은 쪽을 카드 대표 기사로(1차 출처 우선). 2 = 정부 보도자료(go.kr·정책브리핑 korea.kr) · 1 = 통신사(연합뉴스·뉴시스·뉴스1) · 0 = 그 밖.
 * 예: hostTier('mof.go.kr') → 2 · hostTier('yna.co.kr') → 1 · hostTier('kbmaeil.com') → 0
 * [왜] 사용자 2026-11-30(피클 기준) 「똑같은 정책 소식이면 일반 언론사 재인용보다 해양수산부·해경청 공식 보도자료나 통신사(연합뉴스 등) 1보를 우선」
 */
function hostTier(host) {
    const h = String(host || '').toLowerCase();
    if (/(^|\.)go\.kr$/.test(h) || /(^|\.)korea\.kr$/.test(h)) return 2;
    if (/(^|\.)(yna\.co\.kr|yonhapnews\.co\.kr|newsis\.com|news1\.kr)$/.test(h)) return 1;
    return 0;
}

async function realMeta(url) {
    try {
        const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
        if (!r.ok) return { image: '', site: '' };
        const html = (await r.text()).slice(0, 400000);
        const meta = (prop) => { const m = html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]*>', 'i')); const c = m && m[0].match(/content=["']([^"']+)["']/i); return c ? clean(c[1]) : ''; };
        let image = meta('og:image');
        try { image = image ? new URL(image, url).href : ''; } catch (_) { image = ''; }
        if (/logo|favicon|default|noimage|no_image|blank/i.test(image)) image = '';
        return { image, site: meta('og:site_name').slice(0, 30), published: parsePublished(html) };
    } catch (e) { console.warn('[오늘의 뉴스] 기사 페이지 읽기 실패(사진 없이 기본 그림):', String((e && e.message) || e).slice(0, 100)); return { image: '', site: '' }; }
}

/**
 * 오늘의 뉴스 수집기를 만든다. 검사에서는 검색·판정·페이지 읽기·저장 위치·시계를 바꿔 끼운다.
 * @param {{dir?:string, configFile?:string, search?:function, judge?:function, meta?:function, now?:function}} [o]
 * @returns {object} run · day · dates · hit · state · keywords · setKeywords · imageKnown · start
 * [연계] ← 모듈 기본(운영) / 검사 test_news_collector
 */
function createNews({ dir = path.join(DATA, 'news'), configFile = path.join(DATA, 'news_config.json'), search = null, judge = null, meta = realMeta, now = Date.now, dedupe = null, bizinfo = realBizinfo } = {}) {
    const doSearch = search || ((q, opt) => require('./naver_search').searchNews(q, opt));
    const doJudge = judge || ((arts, cards) => require('./news_judge').judge(arts, cards));
    const doGroup = dedupe || ((cards) => require('./news_judge').groupDuplicates(cards));
    const f = (n) => path.join(dir, n);
    let running = null, timer = null;
    // 한 줄 세우기 — 매시 확인(run)·관리자 바꾸기(숨기기·삭제·다시 변환·싣기)를 한 번에 하나씩만 한다.
    //   없으면: 「다시 변환」처럼 오래 걸리는 일 도중에 들어온 숨기기·삭제가 바로 적용됐다가, 그 일이 처음에 읽어 둔 날짜 파일을 다시 쓰며 되돌려졌다
    //   (별도 에이전트 검토 2026-11-21 — 지운 글이 되살아나 앱 목록에 다시 보임을 실행으로 재현).
    let chain = Promise.resolve();
    const exclusive = (fn) => { const p = chain.then(fn, fn); chain = p.then(() => {}, () => {}); return p; };
    const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return d; } };
    const write = (p, v) => { fs.mkdirSync(path.dirname(p), { recursive: true }); writeFileAtomic(p, JSON.stringify(v)); };
    const dayFile = (d) => f(d + '.json');
    const readDay = (d) => { const v = readJson(dayFile(d), null); return v && Array.isArray(v.cards) ? Object.assign({ rejected: [] }, v) : { date: d, cards: [], rejected: [] }; };
    const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

    /** 수집 검색어(관리자가 바꾼 것 — 없으면 기본 목록). */
    function keywords() { const v = readJson(configFile, null); return v && Array.isArray(v.keywords) && v.keywords.length ? v.keywords.slice() : DEFAULT_KEYWORDS.slice(); }
    /**
     * 검색어를 저장한다(관리자 화면 — 다음 단계). 빈 글·60자 넘는 글·겹침은 뺀다. 1~200개.
     * @param {string[]} list @returns {{ok:boolean, keywords?:string[], error?:string}}
     */
    function setKeywords(list) {
        if (!Array.isArray(list)) return { ok: false, error: '검색어 목록이 아님' };
        const out = [...new Set(list.map((s) => String(s || '').replace(/\s+/g, ' ').trim()).filter((s) => s && s.length <= 60))];
        if (!out.length || out.length > 200) return { ok: false, error: '검색어는 1~200개' };
        const prev = readJson(configFile, null);
        // 「한 번만 더해 넣기」 기록은 지킨다(관리자가 지운 검색어를 다시 넣지 않게). 처음 저장이면(기본 목록에서 고침) 보강 검색어는 이미 기본 목록에 있었으니 넣은 것으로 친다.
        const added = prev && Array.isArray(prev.added) ? prev.added : prev ? [] : [KEYWORD_ADDS.id];
        write(configFile, { keywords: out, updatedAt: new Date(now()).toISOString(), added });
        return { ok: true, keywords: out };
    }

    /**
     * 관리자가 고친 검색어 목록에 보강 검색어를 한 번만 더해 넣는다(KEYWORD_ADDS). 이미 넣은 묶음(id)은 다시 넣지 않는다 — 관리자가 그 뒤에 지운 검색어가 되살아나지 않게.
     * 고친 목록이 없으면(기본 목록을 쓰면) 기본 목록에 이미 들어 있다. 예: 운영 46개 → 60개(+14) · 두 번째 회차부터 그대로
     * [연계] ← run 시작
     */
    function addKeywordsOnce() {
        const v = readJson(configFile, null);
        if (!v || !Array.isArray(v.keywords) || !v.keywords.length) return 0;
        const done = Array.isArray(v.added) ? v.added : [];
        if (done.includes(KEYWORD_ADDS.id)) return 0;
        const add = KEYWORD_ADDS.list.filter((k) => !v.keywords.includes(k)).slice(0, Math.max(0, 200 - v.keywords.length));
        write(configFile, Object.assign({}, v, { keywords: v.keywords.concat(add), added: done.concat(KEYWORD_ADDS.id) }));
        return add.length;
    }

    /**
     * 기업마당 공고 중 어업·수산 것만, 지난 확인 뒤 등록된 것을 기사 모양으로. 예: → [{ title:'군산시 2026년 3차 어업인 경영안정 지원사업 공고', desc:'… (신청 20261124 ~ 20261210)', link, originallink, pubMs, kw:'@기업마당' }]
     * @param {number} sinceMs @param {object} st 이번 회차 결과(st.bizinfo 에 받은 결과를 남긴다 — 관리자 화면) @returns {Promise<object[]>}
     * [연계] ← run ① · realBizinfo
     */
    async function fetchBiz(sinceMs, st) {
        const r = await bizinfo();
        st.bizinfo = { ok: !!(r && r.ok), skipped: !!(r && r.skipped), error: (r && r.error) || null, items: 0, kept: 0 };
        if (!r || !r.ok) return [];
        st.bizinfo.items = r.items.length;
        const out = [];
        for (const it of r.items) {
            const title = clean(it.pblancNm || it.title), url = it.pblancUrl || it.link || '';
            const text = [title, clean(it.bsnsSumryCn || it.description), clean(it.trgetNm), clean(it.jrsdInsttNm || it.author), clean(it.excInsttNm)].join(' ');
            const ms = bizMs(it.creatPnttm || it.pubDate);
            if (!title || !url || !Number.isFinite(ms) || ms < sinceMs || !BIZ_RE.test(text)) continue;
            const period = clean(it.reqstBeginEndDe || it.reqstDt);
            const desc = (clean(it.bsnsSumryCn || it.description).slice(0, 300) + (period ? ' (신청 ' + period + ')' : '') + ' — ' + (clean(it.jrsdInsttNm || it.author) || '기관 모름') + ' 공고(기업마당)').trim();
            out.push({ title, desc, link: url, originallink: url, pubMs: ms, kw: '@기업마당' });
        }
        st.bizinfo.kept = out.length;
        return out;
    }

    /** ① 검색어 하나 — 지난 확인 뒤 기사만, 필요하면 다음 쪽까지. */
    async function fetchKeyword(q, sinceMs, stat) {
        const out = [];
        for (let page = 0; page < MAX_PAGES; page++) {
            const r = await doSearch(q, { start: 1 + page * 100, display: 100, sort: 'date' });
            if (!r || !r.ok) { stat.keywordErrors.push(q + ': ' + String((r && r.error) || '실패').slice(0, 80)); break; }
            let older = false;
            for (const it of r.items || []) {
                const ms = Date.parse(it.pubDate);
                if (!Number.isFinite(ms)) continue;
                if (ms < sinceMs) { older = true; continue; }
                out.push({ title: clean(it.title), desc: clean(it.description), link: it.link || '', originallink: it.originallink || it.link || '', pubMs: ms, kw: q });
            }
            if (older || (r.items || []).length < 100) break;
        }
        return out;
    }

    /**
     * 한 번 모은다. 절대 던지지 않는다. 겹쳐 부르면 도는 것을 함께 기다린다.
     * 예: await run() → { ok:true, fetched:812, unique:340, candidates:96, judged:96, kept:14, added:9, merged:5, … }
     * [연계] ← start(매시 2분) · 관리자 「지금 갱신」(다음 단계) / → fetchKeyword · judge · meta
     */
    function run() {
        if (running) return running;
        running = exclusive(async () => {
            const t0 = now();
            const st = { lastRun: new Date(t0).toISOString(), ok: false, error: null, keywords: 0, fetched: 0, unique: 0, dropped: 0, candidates: 0, judged: 0, failed: 0, kept: 0, added: 0, merged: 0, rejected: 0, providers: {}, keywordErrors: [], judgeErrors: [] };
            let logged = false;
            try {
                fs.mkdirSync(dir, { recursive: true });
                st.keywordsAdded = addKeywordsOnce();
                const kws = keywords(); st.keywords = kws.length;
                // ① 검색어마다 「그 검색어를 마지막으로 받은 때」부터 — 한 검색어만 실패해도 다음 회차에 그 검색어는 놓친 시간부터 다시 받는다
                //   (종전: 전체 창 하나라 일부 실패가 ok:true 로 지나가고 그 시간 기사를 영영 놓쳤다 — 별도 에이전트 검토 2026-11-21, 실행으로 재현)
                const kwLast = readJson(f('kwstate.json'), {}) || {};
                const raw = [];
                for (const q of kws) {
                    const last = kwLast[q];
                    const sinceMs = Number.isFinite(last) && t0 - last < FIRST_WINDOW_MS ? last - OVERLAP_MS : t0 - FIRST_WINDOW_MS;
                    const errs = st.keywordErrors.length;
                    raw.push(...await fetchKeyword(q, sinceMs, st));
                    if (st.keywordErrors.length === errs) kwLast[q] = t0;   // 이번에 받았다
                }
                {   // 기업마당 공고(뉴스가 아닌 것) — 검색어와 같은 방식으로 「마지막으로 받은 때」부터
                    const last = kwLast['@기업마당'];
                    const sinceMs = Number.isFinite(last) && t0 - last < FIRST_WINDOW_MS ? last - OVERLAP_MS : t0 - FIRST_WINDOW_MS;
                    raw.push(...await fetchBiz(sinceMs, st));
                    if (st.bizinfo.ok) kwLast['@기업마당'] = t0;
                }
                for (const k of Object.keys(kwLast)) if (!kws.includes(k) && !k.startsWith('@')) delete kwLast[k];   // 저장은 판정 결과·pending 을 쓴 뒤에(도중에 죽으면 다음 회차가 같은 창을 다시 받게)
                st.fetched = raw.length;
                // ② 겹침·이미 판정·확실한 것 거르기
                const seen = readJson(f('seen.json'), {}) || {};
                for (const k of Object.keys(seen)) if (t0 - seen[k] > SEEN_MS) delete seen[k];
                const pending = (readJson(f('pending.json'), []) || []).filter((a) => a && t0 - a.pubMs < PENDING_MS);
                const byKey = new Map(), titles = new Set();
                for (const a of pending.concat(raw)) {
                    const uk = urlKey(a.originallink), tk = titleKey(a.title);
                    if (!a.title || seen[uk] || (tk && seen['t:' + tk])) continue;
                    const k = uk || tk;
                    if (byKey.has(k) || (tk && titles.has(tk))) continue;
                    byKey.set(k, a); if (tk) titles.add(tk);
                }
                st.unique = byKey.size;
                const cands = [];
                for (const a of byKey.values()) {
                    if (DROP_RE.some((re) => re.test(a.title + ' ' + a.desc))) { st.dropped++; seen[urlKey(a.originallink)] = t0; continue; }
                    cands.push(a);
                }
                cands.sort((a, b) => a.pubMs - b.pubMs);
                st.candidates = cands.length;
                // ③ 판정 — 오늘·어제 카드를 함께 준다(같은 사건 묶기)
                const today = kstDate(t0), yday = kstDate(t0 - 86400000);
                const days = { [today]: readDay(today), [yday]: readDay(yday) };
                const getDay = (d) => (days[d] = days[d] || readDay(d));
                const known = () => [yday, today].flatMap((d) => days[d].cards.map((c) => ({ id: c.id, title: c.title, date: d })));
                const findCard = (id) => { for (const d of Object.keys(days)) { const c = days[d].cards.find((x) => x.id === id); if (c) return c; } return null; };
                const arts = cands.map((a) => ({ title: a.title, desc: a.desc, source: hostOf(a.originallink), time: kstShort(a.pubMs) }));
                const failedSet = new Set(), judgeErrors = [];
                const groups = new Map();   // 같은 묶음 → 그 묶음 카드
                const fresh = new Set();    // 이번에 새로 만들었거나 대표 기사가 바뀐 카드(사진 읽기)
                const metaCache = new Map();   // 주소 → 기사 페이지 읽은 것(사진·언론사·입력일) — 입력일 확인과 사진 읽기가 같은 페이지를 두 번 받지 않게
                const getMeta = (u) => { if (!metaCache.has(u)) metaCache.set(u, Promise.resolve().then(() => meta(u)).catch((e) => { console.warn('[오늘의 뉴스] 기사 페이지 읽기 실패(입력일 확인·사진 없이 진행):', String((e && e.message) || e).slice(0, 100)); return { image: '', site: '' }; })); return metaCache.get(u); };
                const BATCH = require('./news_judge').BATCH;
                for (let b = 0; b < arts.length; b += BATCH) {
                const J = await doJudge(arts.slice(b, b + BATCH), known());
                for (const [k, v] of Object.entries(J.providers || {})) st.providers[k] = (st.providers[k] || 0) + v;
                judgeErrors.push(...(J.errors || []));
                for (const i of J.failed || []) failedSet.add(b + i);
                // 실을 만한 기사(3점 이상)만 기사 페이지를 미리 읽는다 — 다섯 개씩 함께(본문 입력일 확인 · 사진). 기업마당 공고는 등록일이 정확해 건너뛴다.
                {
                    const urls = [...new Set((J.results || []).filter((x) => x.score >= MIN_SCORE && cands[b + x.i] && cands[b + x.i].kw !== '@기업마당').map((x) => cands[b + x.i].originallink || cands[b + x.i].link))];
                    for (let u = 0; u < urls.length; u += 5) await Promise.all(urls.slice(u, u + 5).map(getMeta));
                }
                for (const r0 of (J.results || []).slice().sort((x, y) => cands[b + x.i].pubMs - cands[b + y.i].pubMs)) {
                    const r = Object.assign({}, r0, { i: b + r0.i, group: r0.group ? 'b' + b + ':' + r0.group : '' });
                    const a = cands[r.i];
                    seen[urlKey(a.originallink)] = t0; if (titleKey(a.title)) seen['t:' + titleKey(a.title)] = t0;
                    const d = kstDate(a.pubMs), host = hostOf(a.originallink);
                    if (r.score < MIN_SCORE) {
                        const day = getDay(d);
                        if (day.rejected.length < REJECT_MAX) day.rejected.push({ title: a.title, desc: a.desc, link: a.originallink || a.link, source: host, pubMs: a.pubMs, score: r.score, reason: r.reason });
                        st.rejected++;
                        continue;
                    }
                    // 날짜 함정 — 기사 페이지의 실제 입력일이 네이버 날짜보다 24시간 넘게 앞서면 옛 기사를 다시 올린 것(피클 기준). 「뺀 기사」에 까닭을 남긴다(관리자가 [싣기]로 되살릴 수 있게).
                    if (a.kw !== '@기업마당') {
                        const pm = await getMeta(a.originallink || a.link);
                        if (pm && Number.isFinite(pm.published) && pm.published < a.pubMs - STALE_MS) {
                            const day = getDay(d);
                            if (day.rejected.length < REJECT_MAX) day.rejected.push({ title: a.title, desc: a.desc, link: a.originallink || a.link, source: host, pubMs: a.pubMs, score: r.score, reason: '옛 기사 다시 올림 — 기사 페이지 입력일 ' + kstDate(pm.published) + '(목록 날짜보다 ' + Math.round((a.pubMs - pm.published) / 86400000) + '일 앞섬)' });
                            st.stale = (st.stale || 0) + 1; st.rejected++;
                            continue;
                        }
                    }
                    st.kept++;
                    // 같은 사건: 같은 묶음이면 그 묶음 카드 · 이미 실은 카드면 같은 날이거나 새 사실이 없을 때 그 카드에 더한다
                    const prevCard = r.same ? findCard(r.same) : null;
                    let card = (r.group && groups.get(r.group)) || (prevCard && (prevCard.date === d || !r.newInfo) ? prevCard : null);
                    if (card && card === prevCard && r.newInfo && card.date === d && a.pubMs > card.rep.pubMs) {
                        // 같은 날 새 소식 — 카드를 새로 만들지 않고 머리를 최신 소식으로(「외 N건」은 그대로 늘린다)
                        card.count = (card.count || 1) + 1;
                        if (host && !card.hosts.includes(host)) card.hosts.push(host);
                        Object.assign(card, { title: a.title, summary: r.summary, summaryFixed: r.summaryFixed, cat: r.cat, score: Math.max(card.score, r.score) });
                        card.rep = { title: a.title, desc: a.desc, link: a.link, originallink: a.originallink, host, pubMs: a.pubMs };
                        fresh.add(card); st.merged++; st.updated = (st.updated || 0) + 1;
                        if (r.group) groups.set(r.group, card);
                        continue;
                    }
                    if (card) {
                        card.count = (card.count || 1) + 1;
                        if (host && !card.hosts.includes(host)) card.hosts.push(host);
                        // 대표 기사 고르기: ① 1차 출처 우선 — 정부 보도자료 > 통신사 > 그 밖(등급이 높은 기사가 오면 이미 실은 카드라도 대표를 바꾼다 · 사용자 2026-11-30 피클 기준)
                        //   ② 같은 등급이면 「요약이 가장 충실한 기사」 — 원문 요약이 더 긴 기사(묶음 안에서만, 이미 실은 카드는 그대로)
                        const tierUp = hostTier(host) > hostTier(card.rep.host);
                        const sameTier = hostTier(host) === hostTier(card.rep.host);
                        if (tierUp || (sameTier && r.group && groups.get(r.group) === card && fresh.has(card) && card.addedAt === new Date(t0).toISOString() && a.desc.length > (card.rep.desc || '').length)) {
                            Object.assign(card, { title: a.title, summary: r.summary, summaryFixed: r.summaryFixed });
                            card.rep = { title: a.title, desc: a.desc, link: a.link, originallink: a.originallink, host, pubMs: a.pubMs };
                            fresh.add(card);   // 대표가 바뀌었으니 사진·언론사 이름을 다시 읽는다
                        }
                        if (r.group && !groups.has(r.group)) groups.set(r.group, card);
                        st.merged++;
                        continue;
                    }
                    card = { id: idOf(urlKey(a.originallink) || a.title), date: d, title: a.title, summary: r.summary, summaryFixed: r.summaryFixed, cat: r.cat, region: r.region, score: r.score,
                        rep: { title: a.title, desc: a.desc, link: a.link, originallink: a.originallink, host, pubMs: a.pubMs }, hosts: host ? [host] : [], count: 1,
                        site: '', image: '', hidden: false, addedAt: new Date(t0).toISOString(), provider: r.provider, followOf: r.same && r.newInfo ? r.same : '' };
                    const day = getDay(d);
                    if (day.cards.some((c) => c.id === card.id)) continue;
                    day.cards.push(card); fresh.add(card); st.added++;
                    if (r.group) groups.set(r.group, card);
                }
                }
                st.judgeErrors = judgeErrors.slice(0, 5);
                st.failed = failedSet.size; st.judged = cands.length - failedSet.size;
                const newPending = cands.filter((_, i) => failedSet.has(i));
                // ③-2 그날 카드 전체에서 같은 사건 한 번 더 합치기(사용자 2026-11-22 「중복내용 제외」) — 판정 묶음에서 빠뜨린 중복을 잡는다.
                //   이번에 새 카드가 생긴 날과 지난 회차에 묶기가 실패한 날만(새 카드가 없으면 지난번에 이미 합쳤다). 숨긴 카드는 건드리지 않는다.
                //   합쳐서 빠진 카드는 지우지 않고 그날 「AI 가 뺀 기사」로 옮긴다(관리자가 [싣기]로 되살릴 수 있게 — 검토 지적: AI 가 잘못 묶으면 되돌릴 길이 없었다).
                //   관리자가 직접 실은 카드(manual)는 묶기에 넣지 않는다(검토 지적 — 관리자가 고른 분류가 사라졌다). AI 가 실패하면 합치지 않는다(기계로 제목을 비교하면 「통영/여수 어선 전복」 같은 다른 사고가 붙었다 — 검토 실측 0.75).
                const retry = new Set(((readJson(f('state.json'), null) || {}).dedupeRetry) || []);   // 지난 회차에 묶기 AI 가 실패한 날 — 새 카드가 없어도 다시 묻는다
                st.dedupeRetry = [];
                const moves = [];   // 펼친 횟수 옮기기 [옛 열쇠, 새 열쇠] — 쓰기 직전에 다시 읽어 적용(AI 를 기다리는 사이 들어온 펼침을 덮지 않게)
                for (const d of Object.keys(days)) {
                    if (!DAY_RE.test(d) || !(retry.has(d) || days[d].cards.some((c) => fresh.has(c)))) continue;
                    const live = days[d].cards.filter((c) => !c.hidden && !c.manual);   // 관리자가 고른 카드(숨김·직접 실음)는 묶지 않는다
                    if (live.length < 2) continue;
                    const G = await doGroup(live.map((c) => ({ title: c.title, summary: c.summary })));
                    st.dedupeBy = G.by;
                    if (G.by === 'failed') { st.dedupeError = G.error || ''; st.dedupeRetry.push(d); }
                    for (const g of G.groups || []) {
                        const members = g.map((i) => live[i]).filter(Boolean);
                        // id 를 남길 카드: 보도가 가장 많은 것 → 원문 요약이 긴 것(펼친 횟수·주소가 이어지게)
                        members.sort((x, y) => (y.count || 1) - (x.count || 1) || (y.rep.desc || '').length - (x.rep.desc || '').length);
                        const main = members[0];
                        // 카드 머리는 묶음에서 가장 최근 기사로(「사고 보도의 경우 새소식」이 묻히지 않게 — 판정 단계의 같은 날 새 소식 규칙과 같다)
                        const newest = members.slice().sort((x, y) => y.rep.pubMs - x.rep.pubMs)[0];
                        const reps = members.map((m) => ({ rep: m.rep, score: m.score }));   // 머리를 바꾸기 전 각 카드의 대표 기사
                        if (newest !== main && newest.rep.pubMs > main.rep.pubMs) {
                            Object.assign(main, { title: newest.title, summary: newest.summary, summaryFixed: newest.summaryFixed, cat: newest.cat, rep: newest.rep, image: newest.image, site: newest.site });
                            if (fresh.has(newest)) fresh.add(main);
                        }
                        for (const other of members.slice(1)) {
                            main.count = (main.count || 1) + (other.count || 1);
                            for (const h of other.hosts || []) if (!main.hosts.includes(h)) main.hosts.push(h);
                            main.score = Math.max(main.score || 0, other.score || 0);
                            moves.push([d + '/' + other.id, d + '/' + main.id]);
                            days[d].cards = days[d].cards.filter((c) => c !== other);
                            if (fresh.has(other) && other.addedAt === new Date(t0).toISOString()) st.added--;   // 이번에 새로 실었다가 합친 카드는 「새 카드」에서 뺀다
                            fresh.delete(other);
                            st.deduped = (st.deduped || 0) + 1;
                        }
                        // 「AI 가 뺀 기사」에는 합친 뒤 화면에 안 보이게 된 대표 기사만 남긴다 — 머리가 된 기사는 넣지 않는다
                        //   (종전: 빠진 카드의 기사를 넣어, 머리가 그 기사로 바뀐 경우 「같은 사건으로 합침 → 자기 자신」이 되고 [싣기]하면 같은 기사가 두 장 — 운영 2026-11-23 관리자 화면)
                        for (const x of reps) {
                            if (x.rep === main.rep) continue;
                            const r = x.rep;
                            days[d].rejected.push({ title: r.title, desc: r.desc, link: r.originallink || r.link, source: r.host, pubMs: r.pubMs, score: x.score, reason: '같은 사건으로 합침 → 「' + main.title + '」' });
                        }
                    }
                }
                if (moves.length) {
                    const vw = readJson(f('views.json'), {}) || {}; vw.count = vw.count || {};
                    for (const [kOld, kNew] of moves) {
                        if (vw.count[kOld]) vw.count[kNew] = (vw.count[kNew] || 0) + vw.count[kOld];
                        delete vw.count[kOld]; if (vw.adminDay) delete vw.adminDay[kOld];
                    }
                    write(f('views.json'), vw);
                }
                // ④ 새 카드의 사진·언론사 이름(사진 파일은 저장하지 않는다)
                for (const c of fresh) { const m = await getMeta(c.rep.originallink || c.rep.link); c.image = m.image || ''; c.site = m.site || ''; }   // 대표 기사가 바뀐 카드도 다시 읽는다(사진이 다른 기사 것이 되지 않게)
                for (const d of Object.keys(days)) if (DAY_RE.test(d) && (days[d].cards.length || days[d].rejected.length)) { days[d].date = d; days[d].updatedAt = new Date(t0).toISOString(); write(dayFile(d), days[d]); }
                write(f('seen.json'), seen);
                write(f('pending.json'), newPending);
                write(f('kwstate.json'), kwLast);
                // ⑤ 30일 정리
                const files = fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n));
                const cut = kstDate(t0 - (KEEP_DAYS - 1) * 86400000);   // 오늘 포함 30개 날짜(종전 31개 — 검토 지적)
                const gone = files.filter((n) => n.slice(0, 10) < cut);
                if (gone.length) {
                    const ids = new Set(gone.flatMap((n) => readDay(n.slice(0, 10)).cards.map((c) => n.slice(0, 10) + '/' + c.id)));
                    for (const n of gone) { try { fs.unlinkSync(f(n)); } catch (_) { /* 이미 없다 */ } }
                    const vw = readJson(f('views.json'), {}) || {};
                    for (const k of Object.keys(vw.count || {})) if (ids.has(k)) { delete vw.count[k]; if (vw.adminDay) delete vw.adminDay[k]; }
                    write(f('views.json'), vw);
                }
                // 검색어가 전부 실패했으면 실패(기사 0건과 구별) · 판정이 전부 실패해도 실패
                if (st.keywordErrors.length && st.keywordErrors.length >= kws.length) st.error = '검색어 ' + kws.length + '개 모두 받지 못함: ' + st.keywordErrors[0];
                else if (st.candidates && st.failed === st.candidates) st.error = 'AI 판정이 모두 실패: ' + (st.judgeErrors[0] || '');
                st.ok = !st.error;
                st.keywordErrors = st.keywordErrors.slice(0, 10);
            } catch (err) {
                st.error = '수집 중 오류: ' + String((err && err.message) || err).split('\n')[0];
                console.error('[오늘의 뉴스] 수집 실패:', st.error); logged = true;
            }
            st.ms = now() - t0;
            try { write(f('state.json'), st); } catch (e) { console.error('[오늘의 뉴스] 상태 파일을 못 씀:', e && e.message); }
            if (!st.ok && !logged) console.warn('[오늘의 뉴스] 수집 실패:', st.error);
            return st;
        }).finally(() => { running = null; });
        return running;
    }

    const readViews = () => { const v = readJson(f('views.json'), null) || {}; return { count: v.count || {}, adminDay: v.adminDay || {} }; };
    /**
     * 그날의 카드(숨긴 것 빼고, 최신순 — 사용자 「최신순으로 하는게 좋겠는데」) + 펼친 횟수.
     * 예: day('2026-11-20') → { date, cards:[{ id, title, summary, cat, catName, region, time, pubMs, source, more, image, views, link }] }
     */
    function day(d) {
        if (!DAY_RE.test(String(d))) return null;
        const CATS = require('./news_judge').CATS, vw = readViews().count;
        const cards = readDay(d).cards.filter((c) => !c.hidden).sort((a, b) => b.rep.pubMs - a.rep.pubMs).map((c) => ({
            id: c.id, title: c.title, summary: c.summary, cat: c.cat, catName: CATS[c.cat] || '', region: c.region, time: kstShort(c.rep.pubMs), pubMs: c.rep.pubMs,
            source: c.site || c.rep.host, more: Math.max(0, (c.count || 1) - 1), image: c.image || '', views: vw[d + '/' + c.id] || 0, link: c.rep.originallink || c.rep.link,
        }));
        return { date: d, cards };
    }
    /** 보관 중인 날짜(달력 — 사용자 「날짜는 보유하고있는 뉴스 기간까지만」). 오래된 것부터. */
    function dates() { try { return fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)).sort(); } catch (_) { return []; } }
    /**
     * 카드를 펼친 횟수를 1 올린다(관리자 기기는 같은 카드 하루 1번 — 공지 조회수와 같은 규칙). 없는 카드면 null.
     * @param {string} d @param {string} id @param {boolean} [isAdmin] @returns {number|null}
     */
    function hit(d, id, isAdmin) {
        if (!DAY_RE.test(String(d)) || !/^n[0-9a-f]{10}$/.test(String(id)) || !readDay(d).cards.some((c) => c.id === id)) return null;
        const vw = readViews(), k = d + '/' + id, today = kstDate(now());
        if (isAdmin && vw.adminDay[k] === today) return vw.count[k] || 0;
        vw.count[k] = (vw.count[k] || 0) + 1;
        if (isAdmin) vw.adminDay[k] = today;
        try { write(f('views.json'), vw); } catch (e) { console.warn('[오늘의 뉴스] 펼친 횟수를 못 씀:', e && e.message); }
        return vw.count[k];
    }
    /** 매시 수집이 도는 중이면 끝난 뒤에 한다. */
    const afterRun = exclusive;   // 관리자 바꾸기도 같은 줄에 선다(앞의 확인·다른 바꾸기가 끝난 뒤에)
    /**
     * 관리자 — 그날의 카드(숨긴 것 포함)와 AI 가 뺀 기사.
     * 예: adminDay('2026-11-21') → { date, cards:[{…day() 카드, hidden, score, provider, summaryFixed, manual}], rejected:[{ index, title, link, source, time, score, reason }] }
     */
    function adminDay(d) {
        if (!DAY_RE.test(String(d))) return null;
        const CATS = require('./news_judge').CATS, vw = readViews().count, raw = readDay(d);
        const cards = raw.cards.slice().sort((a, b) => b.rep.pubMs - a.rep.pubMs).map((c) => ({
            id: c.id, title: c.title, summary: c.summary, cat: c.cat, catName: CATS[c.cat] || '', region: c.region, time: kstShort(c.rep.pubMs), source: c.site || c.rep.host,
            more: Math.max(0, (c.count || 1) - 1), views: vw[d + '/' + c.id] || 0, link: c.rep.originallink || c.rep.link, hidden: !!c.hidden, score: c.score, provider: c.provider || '', summaryFixed: !!c.summaryFixed, manual: !!c.manual,
        }));
        const rejected = raw.rejected.map((r, i) => ({ index: i, title: r.title, link: r.link, source: r.source, time: kstShort(r.pubMs), score: r.score, reason: r.reason || '' })).reverse();
        return { date: d, cards, rejected };
    }
    /** 카드를 숨기거나 다시 보인다. @returns {Promise<boolean>} [연계] ← routes/news.js 관리자 */
    function setHidden(d, id, hidden) {
        return afterRun(() => {
            if (!DAY_RE.test(String(d))) return false;
            const day = readDay(d), c = day.cards.find((x) => x.id === String(id)); if (!c) return false;
            c.hidden = !!hidden; write(dayFile(d), day); return true;
        });
    }
    /**
     * AI 가 뺀 기사를 싣는다(관리자 「싣기」). 요약은 원문 요약(앞 2문장 — 지어낼 AI 없이), 분류는 관리자가 고른 것(없으면 꼬리표 없음).
     * @param {string} d @param {number} index rejected 의 자리 @param {string} [cat] money|duty|rule|safety|sea|conflict
     * @param {string} [link] 그 기사 원문 주소 — 있으면 자리 대신 이것으로 찾는다(앞서 하나를 실어 자리가 밀린 낡은 화면에서 엉뚱한 기사가 실리지 않게 — 검토 지적)
     * @returns {Promise<{ok:boolean, id?:string, error?:string}>}
     */
    function publish(d, index, cat, link) {
        return afterRun(async () => {
            if (!DAY_RE.test(String(d))) return { ok: false, error: '날짜 꼴' };
            const day = readDay(d);
            if (link) index = day.rejected.findIndex((x) => x.link === link);
            const r = day.rejected[index];
            if (!Number.isInteger(index) || !r) return { ok: false, error: '없는 기사(이미 실었거나 목록이 바뀜)' };
            const J = require('./news_judge');
            const id = idOf(urlKey(r.link) || r.title);
            if (day.cards.some((c) => c.id === id)) { day.rejected.splice(index, 1); write(dayFile(d), day); return { ok: true, id }; }
            const card = { id, date: d, title: r.title, summary: J.fixSummary('', '', r.desc || '', r.title).text, summaryFixed: true, cat: Object.prototype.hasOwnProperty.call(J.CATS, cat) ? cat : 'none', region: '', score: MIN_SCORE,
                rep: { title: r.title, desc: r.desc || '', link: r.link, originallink: r.link, host: r.source || hostOf(r.link), pubMs: r.pubMs }, hosts: r.source ? [r.source] : [], count: 1,
                site: '', image: '', hidden: false, addedAt: new Date(now()).toISOString(), provider: 'admin', manual: true, followOf: '' };
            const m = await meta(r.link); card.image = m.image || ''; card.site = m.site || '';
            const fresh = readDay(d);   // 사진을 읽는 사이 바뀌었을 수 있다 — 다시 읽고 적용
            const k = fresh.rejected.findIndex((x) => x.link === r.link && x.pubMs === r.pubMs);
            if (k >= 0) fresh.rejected.splice(k, 1);
            if (!fresh.cards.some((c) => c.id === id)) fresh.cards.push(card);
            write(dayFile(d), fresh);
            return { ok: true, id };
        });
    }
    /** 지금 갱신(관리자) — 기다리지 않고 시작만. */
    function runNow() { const was = !!running; run().catch(() => {}); return { started: !was }; }
    /** 이 사진 주소가 우리 카드에 실린 것인가(http 사진 전달이 아무 주소나 대신 받아 주지 않게). */
    //   사진 주소 목록은 60초 담아 둔다 — 종전에는 요청마다 날짜 파일(최대 30개)을 전부 읽어 아무나 부르면 서버가 막혔다(검토 지적, 요청당 약 47ms 측정)
    let imgCache = null;
    function imageKnown(url) {
        if (!url) return false;
        if (!imgCache || now() - imgCache.at > 60000) imgCache = { at: now(), set: new Set(dates().flatMap((d) => readDay(d).cards.map((c) => c.image).filter(Boolean))) };
        return imgCache.set.has(url);
    }
    function state() { return readJson(f('state.json'), null); }
    /** 운영에서만(FLY_ALLOC_ID) — 시작 2분 뒤 한 번, 그 뒤 매시 2분(KST). @returns {boolean} [연계] ← server.js */
    function start() {
        if (!process.env.FLY_ALLOC_ID || timer) return false;
        setTimeout(() => run().catch(() => {}), 120000).unref();
        timer = setInterval(() => { if (new Date(now() + 9 * 3600000).getUTCMinutes() === 2) run().catch(() => {}); }, 60000);
        timer.unref();
        return true;
    }
    // today: 날짜를 안 고른 화면이 볼 「오늘」(KST) — 수집과 같은 시계를 쓴다(검사에서 시계를 바꿔 끼워도 화면 날짜가 실제 날짜로 어긋나지 않게)
    return { run, day, dates, hit, state, keywords, setKeywords, imageKnown, start, adminDay, setHidden, publish, runNow, running: () => !!running, today: () => kstDate(now()) };
}

/**
 * 기업마당 지원사업 공고 목록(최근 200건). 열쇠가 없으면 받지 않는다. 예: await realBizinfo() → { ok:true, items:[{ pblancNm, pblancUrl, creatPnttm, bsnsSumryCn, … }] }
 * 응답: { jsonArray: { item:[…] } } (bizinfo.go.kr/apiDetail.do?id=bizinfoApi — 2026-11-30 문서 확인). 문서 예시가 올바른 JSON 이 아니어서 배열이 바로 와도 받는다.
 * @returns {Promise<{ok:boolean, items:object[], error?:string, skipped?:boolean}>}
 */
async function realBizinfo() {
    const key = process.env.BIZINFO_API_KEY;
    if (!key) return { ok: false, skipped: true, items: [], error: 'BIZINFO_API_KEY 없음(기업마당 열쇠를 운영 비밀에 넣으면 받는다)' };
    try {
        const r = await fetch(BIZ_URL + '?crtfcKey=' + encodeURIComponent(key) + '&dataType=json&searchCnt=200', { signal: AbortSignal.timeout(15000) });
        if (!r.ok) return { ok: false, items: [], error: 'HTTP ' + r.status };
        const j = await r.json();
        const ja = j && j.jsonArray;
        const items = Array.isArray(ja) ? ja : Array.isArray(ja && ja.item) ? ja.item : ja && ja.item ? [ja.item] : [];
        return { ok: true, items };
    } catch (e) {
        console.warn('[오늘의 뉴스] 기업마당 공고 받기 실패(이번 회차 공고만 건너뜀):', String((e && e.message) || e).slice(0, 120));
        return { ok: false, items: [], error: String((e && e.message) || e).slice(0, 120) };
    }
}
/** 기업마당 등록 시각(KST '2026-11-27 15:38:29') → ms. 못 읽으면 NaN. */
const bizMs = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/); return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0) - 9, +(m[5] || 0), +(m[6] || 0)) : NaN; };

let real = null;
const getReal = () => (real = real || createNews());

module.exports = {
    run: () => getReal().run(), day: (d) => getReal().day(d), dates: () => getReal().dates(), hit: (d, id, a) => getReal().hit(d, id, a),
    state: () => getReal().state(), keywords: () => getReal().keywords(), setKeywords: (l) => getReal().setKeywords(l), imageKnown: (u) => getReal().imageKnown(u), start: () => getReal().start(),
    adminDay: (d) => getReal().adminDay(d), setHidden: (d, id, h) => getReal().setHidden(d, id, h), publish: (d, i, c) => getReal().publish(d, i, c), runNow: () => getReal().runNow(), running: () => getReal().running(), today: () => getReal().today(),
    createNews, clean, urlKey, titleKey, kstDate, kstShort, DEFAULT_KEYWORDS, DROP_RE, KEEP_DAYS, KEYWORD_ADDS, BIZ_RE, bizMs, parsePublished, hostTier, STALE_MS,
};
