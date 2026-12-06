/**
 * ============================================================================
 * 파일명: local_server/services/cctv_status.js
 * 역할  : 해안 CCTV 가 지금 영상을 내보내는지 30분마다 확인해, 안 나오는 곳 목록을 만든다.
 *         앱은 그 목록의 CCTV 를 「금지 표시(빨간 원 + 대각선)」 마커로 그린다(ocean_cctv.js).
 *         2026-12-06 사용자 지시 — 「안나오는 CCTV는 빨간 동그라미 안에 CCTV가 들어가있고 대각선 선이 그려진 그런 느낌으로 마커를 표출하게
 *         할 수 있을까 ? … 그렇다면 CCTV 작동현황을 확인하는 로직이 필요할 것 같아.」
 *         사용자 결정: ①옹진군 85곳(원래 새 창으로만 보는 곳)은 점검하지 않고 보통 마커 ②KBS·부산시는 기관 화면이 속으로 쓰는 영상 주소까지 확인.
 *
 *   판정은 셋이다 — ok(나온다) · down(안 나온다) · unknown(모른다). **모르는 것을 안 나온다고 하지 않는다.**
 *     · 상대 서버가 「없다·오류」라고 답했거나 사진이 STALE_MS 넘게 그대로 → down
 *     · 답 자체를 못 받음(접속 끊김·시간 초과) → unknown — 해외 서버를 막는 기관이 있다(2026-12-06 작업 컴퓨터에서 거제시 사이트 전체·부산시 영상 포트가 끊겼다).
 *     · 한 기관에서 ok 가 하나도 없으면 그 기관 전부 unknown — 우리 서버가 막힌 것과 전부 고장난 것을 가릴 수 없어서다.
 *       이 규칙이 없으면 우리 서버가 차단당한 날 그 기관 CCTV 가 전부 금지 표시로 바뀐다.
 *
 *   기관별 확인 방법(2026-12-06 조사)
 *     · coastal(연안침식 사진) : 사진 파일의 「마지막으로 바뀐 시각」(Last-Modified). 보통 5분 안쪽 — 조사 때 소돌 2.5일·영진 14.7일 전에서 멈춰 있었다.
 *     · seafog(해무 사진)      : 우리 서버가 10분마다 받아 둔 목록의 마지막 촬영 시각(routes/cctv_seafog.js).
 *     · kbs                    : 공유 화면이 열리는가(조사 때 30곳 중 13곳이 「페이지를 찾을 수 없습니다」 500) → 열리면 그 화면이 쓰는 영상 주소 요청·재생목록.
 *     · busan · geoje          : 영상 재생목록(.m3u8) 주소. ⚠작업 컴퓨터에서는 접속이 끊겨 「고장난 카메라가 무엇을 답하는지」 직접 보지 못했다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : client/js/ocean-map/cctv/cctv1.js(CCTV 목록 — 목록을 두 벌 두지 않으려고 그 파일을 그대로 읽는다)
 *  - 서버 API      : routes/cctv_seafog.js GET /api/cctv-status(이 파일의 snapshot 을 그대로 내보낸다) · 같은 파일이 setSeafogSource 로 해무 목록을 넘긴다
 *  - 나를 쓰는 곳  : routes/cctv_seafog.js · server.js(운영 start) · scripts/test_cctv_status.js
 * [로드 순서] require 부작용 없음. start() 는 운영(FLY_ALLOC_ID)에서만 점검을 켠다 — 개발·시험 서버는 바깥에 요청하지 않는다(목록은 빈 채).
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path');

const CCTV1_PATH = path.join(__dirname, '..', '..', 'client', 'js', 'ocean-map', 'cctv', 'cctv1.js');
// 30분마다: 카메라 고장은 며칠 단위라 더 잦을 까닭이 없고, 남의 서버(KBS 화면 30곳 등)를 덜 두드린다.
const CHECK_MS = 30 * 60000, FIRST_MS = 2 * 60000;
// 사진이 이보다 오래 그대로면 멈춘 것으로 본다. 정상은 5분(연안침식)·10분(해무) 안쪽이라 잠깐의 끊김은 넘기고, 멈춘 곳(조사 때 2.5일·14.7일)은 잡는다.
const STALE_MS = 60 * 60000;
// 우리 해무 수집이 이보다 오래 멈췄으면 해무는 unknown — 카메라가 아니라 우리 수집이 죽은 것이다.
const SEAFOG_COLLECT_MAX_MS = 30 * 60000;
const TIMEOUT_MS = 12000, POOL = 5;
// 한 기관의 처음 PROBE 곳이 전부 답이 없으면 나머지는 묻지 않는다(막힌 서버를 계속 두드리지 않는다).
const PROBE = 5;
const SKIP = { ongjin: true };   // 사용자 결정 ① — 원래 앱 안에서 안 나오는 곳이라 보통 마커
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const COASTAL_REFERER = 'https://coast.mof.go.kr/coastScene/coastMediaService.do';

const ok = (why) => ({ state: 'ok', why: why || '' });
const down = (why) => ({ state: 'down', why });
const unknown = (why) => ({ state: 'unknown', why });
/** 답을 못 받았을 때의 판정 — 왜 못 받았는지(접속 끊김·시간 초과 등)를 사유에 싣는다. @param {?{error?:string}} res @returns {{state:string, why:string}} [연계] ← judgeImage·judgePlaylist·checkKbs */
const noAnswer = (res) => unknown('답 없음' + (res && res.error ? '(' + res.error + ')' : ''));
/** 답을 받았는가(상태 코드가 있는가). @param {?{status?:number}} res @returns {boolean} */
const answered = (res) => !!(res && res.status);

/**
 * 앱의 CCTV 목록(cctv1.js)을 서버에서 그대로 읽는다.
 * 예: loadProviders().kbs.items[0] → {cctvId:9986, name:'속초 등대전망대', …}
 * @param {string} [file] @returns {object} CCTV_PROVIDERS [연계] ← createChecker · cctv1.js 는 브라우저용이라 window 자리에 빈 객체를 넣어 실행한다
 */
function loadProviders(file = CCTV1_PATH) {
    return new Function('window', fs.readFileSync(file, 'utf8') + '\n;return CCTV_PROVIDERS;')({});
}

/**
 * 사진 한 장의 판정 — 「마지막으로 바뀐 시각」으로 본다.
 * 예: judgeImage({status:200, lastModified:'Thu, 03 Dec 2026 02:32:13 GMT'}, 12-06 00:55 KST) → down('사진이 61시간째 그대로')
 * @param {{status:number, lastModified:?string, error?:string}|null} res - null 이거나 status 0 이면 답을 못 받은 것 @param {number} now
 * @returns {{state:string, why:string}} [연계] ← checkCoastal
 */
function judgeImage(res, now) {
    if (!answered(res)) return noAnswer(res);
    if (res.status !== 200) return down('사진 요청 ' + res.status);
    const t = Date.parse(res.lastModified || '');
    if (!Number.isFinite(t)) return unknown('사진 시각 없음');
    const age = now - t;
    return age > STALE_MS ? down('사진이 ' + Math.round(age / 3600000) + '시간째 그대로') : ok();
}

/**
 * 해무 지점 하나의 판정 — 우리 수집 목록의 마지막 촬영 시각(KST 문자열)으로 본다.
 * 예: judgeSeafog({lastUpdated:방금, stations:{'대산항':[{imgDt:'2026-12-06 00:30'}]}}, '대산항', 00:50 KST) → ok
 * @param {{lastUpdated:?string, stations:object}|null} src @param {string} obsName @param {number} now
 * @returns {{state:string, why:string}} [연계] ← checkProvider(seafog) · routes/cctv_seafog.js 의 _cache 모양
 */
function judgeSeafog(src, obsName, now) {
    const collected = src && Date.parse(src.lastUpdated || '');
    if (!Number.isFinite(collected) || now - collected > SEAFOG_COLLECT_MAX_MS) return unknown('우리 해무 수집이 멈춤');
    const list = (src.stations && src.stations[obsName]) || [];
    if (!list.length) return down('수집 목록에 사진 없음');
    const t = Date.parse(String(list[list.length - 1].imgDt || '').replace(' ', 'T') + ':00+09:00');
    if (!Number.isFinite(t)) return unknown('촬영 시각 못 읽음');
    return now - t > STALE_MS ? down('마지막 사진이 ' + Math.round((now - t) / 3600000) + '시간 전') : ok();
}

/**
 * 영상 재생목록(.m3u8) 요청 한 번의 판정.
 * 예: judgePlaylist({status:200, text:'#EXTM3U\n…'}) → ok · judgePlaylist({status:404, text:''}) → down('재생목록 404') · judgePlaylist(null) → unknown
 * @param {{status:number, text:string}|null} res @returns {{state:string, why:string}} [연계] ← checkHls · checkKbs
 */
function judgePlaylist(res) {
    if (!answered(res)) return noAnswer(res);
    if (res.status !== 200) return down('재생목록 ' + res.status);
    return /#EXTM3U/.test(res.text || '') ? ok() : down('재생목록 아님');
}

/**
 * 여러 화면(채널)을 가진 한 지점의 판정을 하나로 — 하나라도 나오면 ok, 전부 안 나올 때만 down(팝업에 한 화면이라도 나오면 「안 나오는 곳」이 아니다).
 * 예: mergeAny([down('a'), ok()]) → ok · mergeAny([down('a'), unknown('b')]) → unknown · mergeAny([down('a'), down('b')]) → down('a')
 * @param {Array<{state:string, why:string}>} list @returns {{state:string, why:string}} [연계] ← checkCoastal(하맹방 2대) · checkHls(부산 다채널)
 */
function mergeAny(list) {
    return list.find((r) => r.state === 'ok') || list.find((r) => r.state === 'unknown') || list[0] || unknown('확인할 화면 없음');
}

/**
 * 한 기관의 결과를 정리한다 — ok 가 하나도 없으면 전부 unknown(우리가 막힌 것과 전부 고장을 가릴 수 없다).
 * 예: settle({a:ok(), b:down('x')}) → 그대로 · settle({a:down('x'), b:unknown('y')}) → {a:unknown, b:unknown}
 * @param {Object<string,{state:string, why:string}>} results @returns {Object<string,{state:string, why:string}>} [연계] ← runOnce
 */
function settle(results) {
    const ids = Object.keys(results);
    if (ids.some((id) => results[id].state === 'ok')) return results;
    const out = {};
    for (const id of ids) out[id] = unknown('이 기관에서 정상 확인이 한 곳도 없음(' + results[id].why + ')');
    return out;
}

/**
 * 점검기를 만든다. 바깥 요청·시계·목록을 주입할 수 있다(시험용).
 * @param {object} [opt] - fetchFn(url, {method, headers}) → fetch 응답 · now() · providers · log
 * @returns {{runOnce:Function, snapshot:Function, setSeafogSource:Function, start:Function, stop:Function}} [연계] ← forDefault · scripts/test_cctv_status.js
 */
function createChecker(opt = {}) {
    const fetchFn = opt.fetchFn || ((url, o) => fetch(url, o));
    const now = opt.now || Date.now;
    const log = opt.log || console.log;
    let providers = opt.providers || null, seafogSource = opt.seafogSource || null;
    let state = { checkedAt: null, providers: {}, down: {} }, timer = null, first = null, running = null;

    /**
     * 요청 한 번. 답을 못 받으면 status 0 + error(왜 못 받았나 — ECONNRESET·TimeoutError 등)를 돌려주고 한 줄 남긴다(=unknown 재료).
     * 예: ask('https://www.geoje.go.kr/…') → {status:0, error:'ECONNRESET', …} (해외 주소를 끊는 서버)
     * @param {string} url @param {object} [o] - method·headers·text(본문도 읽을지) @returns {Promise<{status:number, lastModified:?string, text:string, error?:string}>}
     */
    async function ask(url, o = {}) {
        try {
            const r = await fetchFn(url, { method: o.method || 'GET', headers: { 'User-Agent': UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
            return { status: r.status, lastModified: r.headers && r.headers.get ? r.headers.get('last-modified') : null, text: o.text ? await r.text() : '' };
        } catch (e) {
            const why = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && (e.name || e.message)) || '알 수 없음');
            log('[cctv_status] 답 없음 — ' + url.replace(/^(https?:\/\/[^/]+).*/, '$1') + ' · ' + why);
            return { status: 0, lastModified: null, text: '', error: why };
        }
    }

    /** 연안침식 한 지점(카메라가 여러 대면 하나라도 살아 있으면 ok). @param {object} item @returns {Promise<object>} */
    async function checkCoastal(item) {
        const out = [];
        for (let cam = 0; cam < (item.cameraCount || 1); cam++) {
            out.push(judgeImage(await ask('http://220.95.232.18/camera/' + item.cctvId + '_' + cam + '.jpg', { method: 'HEAD', headers: { Referer: COASTAL_REFERER } }), now()));
        }
        return mergeAny(out);
    }

    /** 재생목록 주소 여럿(부산 다채널) 또는 하나(거제). @param {string[]} urls @returns {Promise<object>} */
    async function checkHls(urls) {
        const out = [];
        for (const u of urls) out.push(judgePlaylist(await ask(u, { text: true })));
        return mergeAny(out);
    }

    /**
     * KBS 한 지점 — 공유 화면이 열리는가, 열리면 그 화면이 쓰는 영상 주소까지.
     * 영상 단계 결과는 stream 에 따로 담는다 — runOnce 가 「영상 단계에서 ok 가 한 곳도 없으면 그 단계는 버린다」(해외에서 영상 주소만 막힌 경우 — 조사 때 전부 500).
     * @param {object} item @returns {Promise<{state:string, why:string, stream?:object}>}
     */
    async function checkKbs(item) {
        const page = await ask('https://md.kbs.co.kr/special/cctvShare?cctvId=' + item.cctvId, { text: true });
        if (!answered(page)) return noAnswer(page);
        if (page.status !== 200) return down('KBS 공유 화면 ' + page.status);
        const m = page.text.match(/https:\/\/kbsapi\.loomex\.net\/v1\/api\/cctvRequest\/[^'"\s]+/);
        if (!m) return down('KBS 공유 화면에 영상 없음');
        const req = await ask(m[0], { text: true, headers: { Referer: 'https://md.kbs.co.kr/' } });
        let stream;
        if (!answered(req)) stream = unknown('영상 주소 ' + noAnswer(req).why);
        else if (req.status !== 200) stream = down('영상 주소 요청 ' + req.status);
        else {
            const u = (req.text.match(/https?:\/\/[^\s"'\\]+/) || [])[0];
            stream = u ? judgePlaylist(await ask(u, { text: true, headers: { Referer: 'https://md.kbs.co.kr/' } })) : down('영상 주소 없음');
        }
        return { ...ok(), stream };
    }

    /** 한 지점 점검. @param {string} key - 기관 키 @param {object} prov @param {object} item @returns {Promise<object>} */
    function checkItem(key, prov, item) {
        if (key === 'coastal') return checkCoastal(item);
        if (key === 'seafog') return Promise.resolve(judgeSeafog(seafogSource ? seafogSource() : null, item.obsName, now()));
        if (key === 'kbs') return checkKbs(item);
        if (key === 'busan') return checkHls(String(item.cctvId).split(',').map((cd) => 'https://safecity.busan.go.kr:30443/play/hls/' + cd.trim() + '/index.m3u8'));
        if (prov.type === 'hls' && typeof prov.streamUrl === 'function') return checkHls([prov.streamUrl(item.cctvId)]);
        return Promise.resolve(unknown('확인 방법 없음'));
    }

    /** 한 기관 전체. 처음 PROBE 곳이 전부 답 없음이면 나머지는 묻지 않고 unknown. @param {string} key @param {object} prov @returns {Promise<Object<string,object>>} */
    async function checkProvider(key, prov) {
        const items = prov.items || [], results = {};
        const runBatch = async (list) => {
            let i = 0;
            await Promise.all(Array.from({ length: Math.min(POOL, list.length) }, async () => {
                while (i < list.length) { const it = list[i++]; results[it.cctvId] = await checkItem(key, prov, it).catch((e) => unknown('점검 오류: ' + (e && e.message))); }
            }));
        };
        await runBatch(items.slice(0, PROBE));
        if (items.length > PROBE && items.slice(0, PROBE).every((it) => results[it.cctvId].state === 'unknown')) {
            for (const it of items.slice(PROBE)) results[it.cctvId] = unknown('앞선 ' + PROBE + '곳이 전부 ' + results[items[0].cctvId].why + ' — 묻지 않음');
        } else await runBatch(items.slice(PROBE));
        // KBS 영상 단계: ok 가 한 곳이라도 있을 때만 믿는다(그때 영상이 안 되는 곳은 down). 한 곳도 없으면 화면 단계 결과만 쓴다.
        const streamOk = Object.values(results).some((r) => r.stream && r.stream.state === 'ok');
        for (const id of Object.keys(results)) {
            const r = results[id];
            if (r.stream && streamOk && r.stream.state === 'down') results[id] = down(r.stream.why);
            else if (r.stream) results[id] = { state: r.state, why: streamOk ? '' : '화면만 확인(영상 주소는 여기서 확인 못 함: ' + r.stream.why + ')' };
        }
        return settle(results);
    }

    /**
     * 전체 한 바퀴. 겹쳐 돌지 않는다(앞 바퀴가 돌고 있으면 그 결과를 같이 기다린다).
     * @returns {Promise<object>} snapshot() 과 같은 모양 [연계] ← start 타이머 · 시험
     */
    function runOnce() {
        if (running) return running;
        running = (async () => {
            if (!providers) providers = loadProviders();
            const next = { checkedAt: null, providers: {}, down: {} };
            for (const key of Object.keys(providers)) {
                if (SKIP[key]) continue;
                let results;
                try { results = await checkProvider(key, providers[key]); }
                catch (e) { console.error('[cctv_status] ' + key + ' 점검 오류:', e && e.message); results = {}; next.providers[key] = { total: (providers[key].items || []).length, ok: 0, down: 0, unknown: 0, note: '점검 오류: ' + (e && e.message) }; continue; }
                const sum = { total: 0, ok: 0, down: 0, unknown: 0, note: '' };
                for (const id of Object.keys(results)) {
                    const r = results[id]; sum.total++; sum[r.state]++;
                    if (r.state === 'down') next.down[key + ':' + id] = r.why;
                    else if (r.why && !sum.note) sum.note = r.why;
                }
                next.providers[key] = sum;
            }
            next.checkedAt = new Date(now()).toISOString();
            state = next;
            log('[cctv_status] 점검 끝 — ' + Object.keys(next.providers).map((k) => k + ' ' + next.providers[k].ok + '/' + next.providers[k].total + '(안 나옴 ' + next.providers[k].down + '·모름 ' + next.providers[k].unknown + ')').join(' · '));
            return state;
        })().finally(() => { running = null; });
        return running;
    }

    return {
        runOnce,
        /** 마지막 점검 결과. 한 번도 안 돌았으면 checkedAt null·빈 목록. @returns {{checkedAt:?string, providers:object, down:Object<string,string>}} [연계] ← routes GET /api/cctv-status */
        snapshot() { return state; },
        /** 해무 수집 목록을 주는 함수를 받는다. @param {function():{lastUpdated:?string, stations:object}} fn [연계] ← routes/cctv_seafog.js */
        setSeafogSource(fn) { seafogSource = fn; },
        /** 운영(Fly)에서만 켠다 — 첫 점검은 2분 뒤(해무 첫 수집이 끝난 뒤), 그다음 30분마다. @returns {boolean} [연계] ← server.js */
        start() {
            if (!process.env.FLY_ALLOC_ID || timer) return false;
            const run = () => { runOnce().catch((e) => console.error('[cctv_status] 점검 실패:', e && e.message)); };
            first = setTimeout(run, FIRST_MS); first.unref(); timer = setInterval(run, CHECK_MS); timer.unref(); return true;
        },
        stop() { if (first) clearTimeout(first); if (timer) clearInterval(timer); timer = first = null; }
    };
}

let def = null;
/** 운영 기본 점검기. @returns {object} [연계] ← routes/cctv_seafog.js · server.js */
function forDefault() { return def || (def = createChecker()); }

module.exports = { loadProviders, judgeImage, judgeSeafog, judgePlaylist, mergeAny, settle, createChecker, forDefault, start: () => forDefault().start(), CHECK_MS, STALE_MS, SEAFOG_COLLECT_MAX_MS, PROBE, SKIP };
