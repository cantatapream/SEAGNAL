/**
 * ============================================================================
 * 파일명: local_server/services/cctv_status.js
 * 역할  : 해안 CCTV 가 지금 영상을 내보내는지 30분마다 확인해, 안 나오는 곳 목록을 만든다.
 *         앱은 그 목록의 CCTV 를 「금지 표시(빨간 원 + 대각선)」 마커로 그린다(ocean_cctv.js).
 *         2026-12-06 사용자 지시 — 「안나오는 CCTV는 빨간 동그라미 안에 CCTV가 들어가있고 대각선 선이 그려진 그런 느낌으로 마커를 표출하게
 *         할 수 있을까 ? … 그렇다면 CCTV 작동현황을 확인하는 로직이 필요할 것 같아.」
 *         사용자 결정: ①옹진군 85곳(원래 새 창으로만 보는 곳)은 점검하지 않고 보통 마커(→ 2026-12-09 중계 재생이 되며 풀림: 「점검에 넣자」) ②KBS·부산시는 기관 화면이 속으로 쓰는 영상 주소까지 확인.
 *
 *   판정은 셋이다 — ok(나온다) · down(안 나온다) · unknown(모른다). **모르는 것을 안 나온다고 하지 않는다.**
 *     · 상대 서버가 「없다·오류」라고 답했거나 사진이 STALE_MS 넘게 그대로 → down
 *     · 답 자체를 못 받음(접속 끊김·시간 초과) → unknown — 해외 서버를 막는 기관이 있다(2026-12-06 작업 컴퓨터에서 거제시 사이트 전체·부산시 영상 포트가 끊겼다).
 *     · 한 기관에서 ok 가 하나도 없으면 그 기관 전부 unknown — 우리 서버가 막힌 것과 전부 고장난 것을 가릴 수 없어서다.
 *       이 규칙이 없으면 우리 서버가 차단당한 날 그 기관 CCTV 가 전부 금지 표시로 바뀐다.
 *
 *   기관별 확인 방법(2026-12-06 조사)
 *     · coastal(연안침식 사진) : 사진 파일의 「마지막으로 바뀐 시각」(Last-Modified). 보통 5분 안쪽 — 조사 때 소돌 2.5일·영진 14.7일 전에서 멈춰 있었다.
 *     · seafog(해양조사원)     : 2026-12-09~ 관측소 코드(khoaCode)가 있으면 실시간 영상(checkKhoa — 공식 창구 → 재생목록, 안 되면 사진).
 *                                코드가 없으면 우리 서버가 10분마다 받아 둔 사진 목록의 마지막 촬영 시각(routes/cctv_seafog.js).
 *     · kbs                    : 공유 화면이 열리는가(조사 때 30곳 중 13곳이 「페이지를 찾을 수 없습니다」 500) → 열리면 그 화면이 쓰는 영상 주소 요청·재생목록.
 *     · busan · geoje          : 영상 재생목록(.m3u8) 주소. ⚠작업 컴퓨터에서는 접속이 끊겨 「고장난 카메라가 무엇을 답하는지」 직접 보지 못했다.
 *     · kma_sea(기상청 해상)   : 사진 주소 요청(JSON) — 「존재하지 않는 자료」(9003)면 down(그 밖의 code·비-200 은 unknown), 사진 이름의 촬영 시각이 STALE_MS 넘으면 down(since).
 *       2026-12-09 사용자 「사진 없는 동안도 지도에서 표출하되 우리 금지표시 마커」 — 밤에는 사진이 없는 곳이 많다(새벽 1시대 100곳 중 99곳, 낮 11시 13곳).
 *     · kma_bridge(기상청 교량): 교량 목록 한 번(52곳)에서 그 카메라의 사진 시각.
 *
 *   ★멈춘 사진(2026-12-07 사용자 결정 ③) — 「금지 표시는 유지하고, 눌렀을 때 창에 ○월 ○일에 멈춘 사진입니다 안내」.
 *     사진이 오래돼 down 인 곳은 멈춘 시각(since)을 함께 내보낸다 → snapshot().stale → 앱 창(cctv4.js)이 안내 줄을 띄운다.
 *     영진 사진이 화면엔 잘 뜨는데 금지 표시라는 사용자 지적에서 나왔다 — 그 사진은 2026-11-21 08:38 에 멈춘 것이었다.
 *
 *   ★휴대폰 재생 신고(2026-12-07 사용자 지시) — 거제는 운영 서버(도쿄)에서도 접속이 안 된다(UND_ERR_CONNECT_TIMEOUT).
 *     그래서 앱이 거제 영상을 열 때 재생 결과를 알려 준다(POST /api/cctv-report → report()).
 *       · 재생됨(playing) → 정상 · 거제 서버가 HTTP 오류 코드로 거절 → 안 나옴 · 시간 초과·접속 실패(코드 없음) → 앱이 알리지 않는다
 *         (휴대폰 쪽 통신이 나쁜 것과 카메라 고장을 가릴 수 없어서 — 「모르는 것을 안 나온다고 하지 않는다」 그대로).
 *       · 서버 판정이 「모름」인 카메라에만 쓴다 — 서버가 직접 확인한 결과가 있으면 그쪽이 이긴다.
 *       · 가장 최근 신고가 이긴다(성공 한 번이면 금지 표시가 풀린다). REPORT_TTL_MS 가 지난 신고는 버린다 → 다시 보통 마커 →
 *         누군가 다시 열면 그 결과로 바뀐다(고쳐졌는데 아무도 안 열어 계속 금지 표시인 채로 남지 않게).
 *       · 신고는 data/cctv_reports.json 에 남긴다(배포로 서버가 다시 켜져도 이어지게).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : client/js/ocean-map/cctv/cctv1.js(CCTV 목록 — 목록을 두 벌 두지 않으려고 그 파일을 그대로 읽는다)
 *  - 서버 API      : routes/cctv_seafog.js GET /api/cctv-status(이 파일의 snapshot 을 그대로 내보낸다) · POST /api/cctv-report(report) · 같은 파일이 setSeafogSource 로 해무 목록을 넘긴다
 *  - 데이터 파일   : data/cctv_reports.json — 휴대폰 재생 신고 { '기관키:cctvId': {okAt, failAt, failCode} } (services/atomic_write.js 로 씀)
 *  - 나를 쓰는 곳  : routes/cctv_seafog.js · server.js(운영 start) · scripts/test_cctv_status.js
 * [로드 순서] require 부작용 없음. start() 는 운영(FLY_ALLOC_ID)에서만 점검을 켠다 — 개발·시험 서버는 바깥에 요청하지 않는다(목록은 빈 채).
 * ============================================================================
 */
'use strict';
const fs = require('fs'), path = require('path');
const { writeFileAtomic } = require('./atomic_write');

const CCTV1_PATH = path.join(__dirname, '..', '..', 'client', 'js', 'ocean-map', 'cctv', 'cctv1.js');
// 30분마다: 카메라 고장은 며칠 단위라 더 잦을 까닭이 없고, 남의 서버(KBS 화면 30곳 등)를 덜 두드린다.
const CHECK_MS = 30 * 60000, FIRST_MS = 2 * 60000;
// 기상청(해상·교량)만 10분마다 따로 다시 본다 — 밤이 되면 사진이 사라지는 곳이 많아 30분이면 지도가 낡는다
// (사용자 2026-12-10 「주기적으로 체크하는거야 10분 간격처럼」). 해상 125곳은 작은 JSON 한 번씩, 교량 52곳은 목록 한 번 → 10분에 약 126번 요청.
const KMA_MS = 10 * 60000, KMA_KEYS = ['kma_sea', 'kma_bridge'];
// 사진이 이보다 오래 그대로면 멈춘 것으로 본다. 정상은 5분(연안침식)·10분(해무) 안쪽이라 잠깐의 끊김은 넘기고, 멈춘 곳(조사 때 2.5일·14.7일)은 잡는다.
const STALE_MS = 60 * 60000;
// 우리 해무 수집이 이보다 오래 멈췄으면 해무는 unknown — 카메라가 아니라 우리 수집이 죽은 것이다.
const SEAFOG_COLLECT_MAX_MS = 30 * 60000;
const TIMEOUT_MS = 12000, POOL = 5;
// 한 기관의 처음 PROBE 곳이 전부 답이 없으면 나머지는 묻지 않는다(막힌 서버를 계속 두드리지 않는다).
const PROBE = 5;
// 점검하지 않는 기관. 옛 사용자 결정 ①(옹진·제주는 새 창으로만 보는 곳이라 보통 마커)은 2026-12-09 풀었다 —
// 두 곳 다 우리 서버 중계로 앱 안에서 재생되고, 사용자 「점검에 넣자」. 중계 주소 대신 원래 영상 주소를 직접 묻는다(checkItem).
const SKIP = {};
// 휴대폰 재생 신고를 받는 기관 — 서버가 직접 확인할 수 없는 곳(2026-12-07 거제: 운영 서버에서도 접속 시간 초과).
const REPORT_PROVIDERS = { geoje: true };
// 신고를 믿는 기간. 지나면 버린다(→ 보통 마커 → 누가 다시 열면 그 결과로). 거제를 여는 사람이 하루 몇 명뿐이라 너무 짧으면 금지 표시가 금방 사라진다.
const REPORT_TTL_MS = 48 * 3600000;
const REPORTS_PATH = path.join(__dirname, '..', 'data', 'cctv_reports.json');
const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const COASTAL_REFERER = 'https://coast.mof.go.kr/coastScene/coastMediaService.do';
// 기상청 해양기상포털 API(로그인 필요 없음) — 해상·교량 CCTV 사진(2026-12-09)
const KMA_API = 'https://marine.kma.go.kr/mmis_marine_api/v1';

const ok = (why) => ({ state: 'ok', why: why || '' });
const down = (why, since) => (since ? { state: 'down', why, since } : { state: 'down', why });   // since = 사진이 멈춘 시각(ISO) — 창 안내용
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
 * 예: judgeImage({status:200, lastModified:'Thu, 03 Dec 2026 02:32:13 GMT'}, 12-06 00:55 KST) → down('사진이 61시간째 그대로', since '2026-12-03T02:32:13.000Z')
 * @param {{status:number, lastModified:?string, error?:string}|null} res - null 이거나 status 0 이면 답을 못 받은 것 @param {number} now
 * @returns {{state:string, why:string}} [연계] ← checkCoastal
 */
function judgeImage(res, now) {
    if (!answered(res)) return noAnswer(res);
    if (res.status !== 200) return down('사진 요청 ' + res.status);
    const t = Date.parse(res.lastModified || '');
    if (!Number.isFinite(t)) return unknown('사진 시각 없음');
    const age = now - t;
    return age > STALE_MS ? down('사진이 ' + Math.round(age / 3600000) + '시간째 그대로', new Date(t).toISOString()) : ok();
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
    return now - t > STALE_MS ? down('마지막 사진이 ' + Math.round((now - t) / 3600000) + '시간 전', new Date(t).toISOString()) : ok();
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
 * 기상청 사진 파일 이름에서 촬영 시각(KST)을 읽는다. 해상·교량 모두 이름에 「_YYYYMMDDHHmm」이 들어 있다(2026-12-09 확인).
 * 예: '/resources/ions/KHOPE2/KMA/CCTV/20261209/ULLD_20261209014000001.jpg' → 2026-12-09 01:40 KST
 *     '/resources/kmas/C5N_DATA/SEA/SEAVIS/202612/09/SEAVIS_IMG_202612091050_44007.jpg' → 2026-12-09 10:50 KST
 * @param {string} file @returns {number} ms (못 읽으면 NaN) [연계] ← judgeKmaSea · judgeKmaBridge · 앱 cctv4.js _kmaPhotoTime 과 같은 규칙
 */
function kmaFileTime(file) {
    const m = /_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(String(file || '').split('/').pop());
    return m ? Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+09:00') : NaN;
}

/**
 * 기상청 해상 CCTV 한 곳의 판정 — 사진 주소 요청의 답(JSON)으로 본다(2026-12-09 사용자 「사진 없는 동안도 … 금지표시 마커」).
 * 예: judgeKmaSea({status:200, text:'{"code":"9003","msg":"존재하지 않는 자료입니다.","data":null}'}) → down('기상청: 지금 사진 없음')
 *     judgeKmaSea({status:200, text:'{"code":"0000","data":{"img_file":"…_202612091050_44007.jpg"}}'}, 11:00 KST) → ok
 *     (같은 사진이 12:30 이면) → down('사진이 2시간 전', since)
 * @param {{status:number, text:string}|null} res @param {number} now @returns {{state:string, why:string, since?:string}} [연계] ← checkItem(kma_sea)
 */
function judgeKmaSea(res, now) {
    if (!answered(res)) return noAnswer(res);
    // 기상청 API 자체의 오류(429·5xx 등)는 카메라 상태가 아니다 → 모름(독립 검토 2026-12-09)
    if (res.status !== 200) return unknown('기상청 사진 주소 요청 ' + res.status);
    let j;
    try { j = JSON.parse(res.text || ''); } catch (e) { return unknown('기상청 답을 못 읽음'); }
    const file = j && j.data && j.data.img_file;
    if (file) return judgeKmaTime(kmaFileTime(file), now);
    // 「사진 없음」으로 확인된 답은 9003(존재하지 않는 자료)뿐이다 — 다른 code 는 모름
    return j && j.code === '9003' ? down('기상청: 지금 사진 없음(9003)') : unknown('기상청 답 code ' + (j && j.code));
}

/**
 * 기상청 교량 CCTV 한 곳의 판정 — 교량 목록(한 번에 52곳) 안에서 그 카메라를 찾는다.
 * 예: judgeKmaBridge({status:200, text:목록}, 'GWANGAN_11', now) — 목록에 없거나 사진 경로가 없으면 down · 사진이 오래면 down(since)
 * @param {{status:number, text:string}|null} res @param {string} engNm @param {number} now @returns {{state:string, why:string, since?:string}} [연계] ← checkItem(kma_bridge)
 */
function judgeKmaBridge(res, engNm, now) {
    if (!answered(res)) return noAnswer(res);
    if (res.status !== 200) return unknown('기상청 교량 목록 요청 ' + res.status);
    let j;
    try { j = JSON.parse(res.text || ''); } catch (e) { return unknown('기상청 답을 못 읽음'); }
    // 목록 자체가 비정상이면(code 오류·빈 목록) 카메라마다 「목록에 없음」이라 하지 않는다 → 모름
    if (!j || j.code !== '0000' || !Array.isArray(j.data) || !j.data.length) return unknown('기상청 교량 목록 비정상(code ' + (j && j.code) + ')');
    let cam = null;
    for (const g of (j && j.data) || []) for (const c of g.svc || []) if (c.eng_nm === engNm) cam = c;
    if (!cam) return down('기상청 교량 목록에 없음');
    if (!cam.img_file_nm) return down('기상청: 지금 사진 없음');
    const t = Date.parse(cam.img_file_time || '');
    return judgeKmaTime(Number.isFinite(t) ? t : kmaFileTime(cam.img_file_nm), now);
}

/** 기상청 사진 시각의 판정(STALE_MS 넘으면 down + 그 시각). @param {number} t @param {number} now @returns {{state:string, why:string, since?:string}} [연계] ← judgeKmaSea · judgeKmaBridge */
function judgeKmaTime(t, now) {
    if (!Number.isFinite(t)) return unknown('사진 시각 없음');
    return now - t > STALE_MS ? down('사진이 ' + Math.round((now - t) / 3600000) + '시간 전', new Date(t).toISOString()) : ok();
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
 * 휴대폰 재생 신고 한 카메라분의 판정 — 믿는 기간 안의 가장 최근 신고가 이긴다.
 * 예: judgeReport({failAt:'…10:00', failCode:404, okAt:'…09:00'}, 11:00) → down('휴대폰에서 재생 안 됨(404)')
 *     judgeReport({okAt:'…10:00', failAt:'…09:00'}, 11:00) → ok · 둘 다 48시간 넘음 → null(신고 없음과 같다)
 * @param {{okAt?:string, failAt?:string, failCode?:(number|string)}|undefined} e @param {number} now
 * @returns {?{state:string, why:string}} [연계] ← snapshot
 */
function judgeReport(e, now) {
    if (!e) return null;
    const fresh = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) && now - t <= REPORT_TTL_MS ? t : -1; };
    const okT = fresh(e.okAt), failT = fresh(e.failAt);
    if (okT < 0 && failT < 0) return null;
    return failT > okT ? down('휴대폰에서 재생 안 됨(' + e.failCode + ')') : ok('휴대폰에서 재생됨');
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
 * 해양조사원 영상 주소의 지점 이름 자리를 바꾼다 — 공식 목록 밖 지점(cctv1.js seafog khoaPath)용(2026-12-09).
 * 예: khoaPathUrl('https://www.khoa.go.kr/SEAFOG/<열쇠>/hls/khoa/SeaFog_Incheon/s.m3u8', 'Jindo') → '…/hls/khoa/Jindo/s.m3u8'
 * 주소 꼴이 다르면 null(짐작해 만들지 않는다). 창 cctv4.js _khoaPathUrl 과 같은 규칙.
 * @param {?string} url @param {string} path @returns {?string} [연계] ← createChecker checkKhoa
 */
function khoaPathUrl(url, path) {
    const re = /^(https:\/\/www\.khoa\.go\.kr\/SEAFOG\/[^/]+\/hls\/khoa\/)[^/]+(\/s\.m3u8)$/;
    return (typeof url === 'string' && re.test(url) && /^[A-Za-z_]+$/.test(path)) ? url.replace(re, '$1' + path + '$2') : null;
}

/**
 * 점검기를 만든다. 바깥 요청·시계·목록을 주입할 수 있다(시험용).
 * @param {object} [opt] - fetchFn(url, {method, headers}) → fetch 응답 · now() · providers · log · reportsFile(휴대폰 신고 파일 — null 이면 파일에 남기지 않음, 시험용)
 * @returns {{runOnce:Function, snapshot:Function, report:Function, setSeafogSource:Function, start:Function, stop:Function}} [연계] ← forDefault · scripts/test_cctv_status.js
 */
function createChecker(opt = {}) {
    const fetchFn = opt.fetchFn || ((url, o) => fetch(url, o));
    const now = opt.now || Date.now;
    const retryMs = opt.retryMs === undefined ? 3000 : opt.retryMs;   // 재생목록이 500대일 때 다시 묻기까지(시험은 0)
    const log = opt.log || console.log;
    let providers = opt.providers || null, seafogSource = opt.seafogSource || null;
    let state = { checkedAt: null, providers: {}, down: {}, stale: {} }, timer = null, first = null, running = null, kmaTimer = null;
    let bridgeList = null;   // 이번 바퀴의 기상청 교량 목록 요청(Promise) — runOnce 가 바퀴마다 비운다
    let khoaKey = null;      // 이번 바퀴의 해양조사원 영상 주소 하나(Promise<?string>) — 공식 목록 밖 지점(khoaPath)이 지점 이름만 바꿔 쓴다
    // 카메라별 서버 판정('기관키:cctvId' → ok/down/unknown) — 휴대폰 신고는 unknown(또는 아직 점검 전)인 곳에만 쓴다
    let serverStates = {};
    const reportsFile = opt.reportsFile === undefined ? REPORTS_PATH : opt.reportsFile;   // null 이면 파일에 남기지 않는다(시험)
    let reports = null, saveTimer = null;

    /** 휴대폰 신고를 (처음 한 번) 파일에서 읽는다. 없으면 빈 것. @returns {object} [연계] ← report · snapshot */
    function loadReports() {
        if (reports) return reports;
        reports = {};
        if (!reportsFile) return reports;
        try { reports = JSON.parse(fs.readFileSync(reportsFile, 'utf8')) || {}; }
        catch (e) { if (e.code !== 'ENOENT') console.error('[cctv_status] 신고 파일 읽기 실패 — 빈 것으로 시작:', e.message); }
        return reports;
    }
    /** 신고를 5초 모아 한 번에 파일로(여러 명이 잇달아 열어도 쓰기는 한 번). @returns {void} [연계] ← report */
    function saveSoon() {
        if (!reportsFile || saveTimer) return;
        saveTimer = setTimeout(() => {
            saveTimer = null;
            try { writeFileAtomic(reportsFile, JSON.stringify(reports)); }
            catch (e) { console.error('[cctv_status] 신고 파일 쓰기 실패:', e.message); }
        }, 5000);
        if (saveTimer.unref) saveTimer.unref();
    }

    /**
     * 요청 한 번. 답을 못 받으면 status 0 + error(왜 못 받았나 — ECONNRESET·TimeoutError 등)를 돌려주고 한 줄 남긴다(=unknown 재료).
     * 예: ask('https://www.geoje.go.kr/…') → {status:0, error:'ECONNRESET', …} (해외 주소를 끊는 서버)
     * @param {string} url @param {object} [o] - method·headers·text(본문도 읽을지) @returns {Promise<{status:number, lastModified:?string, text:string, error?:string}>}
     */
    async function ask(url, o = {}) {
        try {
            const r = await fetchFn(url, { method: o.method || 'GET', headers: { 'User-Agent': UA, ...(o.headers || {}) }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'follow' });
            return { status: r.status, lastModified: r.headers && r.headers.get ? r.headers.get('last-modified') : null, text: o.text ? await r.text() : '',
                setCookie: r.headers && typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [] };
        } catch (e) {
            const why = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && (e.name || e.message)) || '알 수 없음');
            log('[cctv_status] 답 없음 — ' + url.replace(/^(https?:\/\/[^/]+).*/, '$1') + ' · ' + why);
            return { status: 0, lastModified: null, text: '', error: why };
        }
    }

    /**
     * 재생목록을 묻는다 — 서버 오류(500대)는 한 번 더 묻는다(2026-12-09). 점검은 30분마다 한 번뿐이라 일시 오류 한 번이 30분 내내 금지 표시로 남았다
     * (제주 남원어촌계: 점검은 「재생목록 500」, 같은 시각 이후 25번 물으면 전부 200). 404·403 은 다시 묻지 않는다 — 진짜 없는 것이다.
     * 예: askPlaylist('https://…/s.m3u8', {text:true}) → 500 이면 retryMs 뒤 한 번 더 → 그 답
     * @param {string} url @param {object} o - ask 와 같음 @returns {Promise<object>} [연계] ← checkHls · checkKbs · checkKhoa
     */
    async function askPlaylist(url, o) {
        const r = await ask(url, o);
        if (!(r && r.status >= 500 && r.status < 600)) return r;
        if (retryMs > 0) await new Promise((ok) => setTimeout(ok, retryMs));
        return ask(url, o);
    }

    /** 연안침식 한 지점(카메라가 여러 대면 하나라도 살아 있으면 ok). @param {object} item @returns {Promise<object>} */
    async function checkCoastal(item) {
        const out = [];
        for (let cam = 0; cam < (item.cameraCount || 1); cam++) {
            out.push(judgeImage(await ask('http://220.95.232.18/camera/' + item.cctvId + '_' + cam + '.jpg', { method: 'HEAD', headers: { Referer: COASTAL_REFERER } }), now()));
        }
        return mergeAny(out);
    }

    /** 재생목록 주소 여럿(부산 다채널) 또는 하나(거제). @param {string[]} urls @param {object} [headers] - 부산 재생 허가증(Cookie) @returns {Promise<object>} */
    async function checkHls(urls, headers) {
        const out = [];
        for (const u of urls) out.push(judgePlaylist(await askPlaylist(u, { text: true, headers })));
        return mergeAny(out);
    }

    let busanSess = null;
    /**
     * 부산 재생 허가증(쿠키) — 2026-12-08 부터 이게 있어야 영상 주소가 열린다(routes/cctv_relay.js busan 과 같은 방식). 한 번 받으면 만료 1분 전까지 쓴다.
     * @returns {Promise<?string>} 'hls_md5=…; hls_expires=…' · 못 받으면 null [연계] ← checkItem busan
     */
    async function busanCookie() {
        if (busanSess && busanSess.until > now()) return busanSess.cookie;
        const r = await ask('https://safecity.busan.go.kr/api/hls/session.do', { method: 'POST', headers: { Origin: 'https://safecity.busan.go.kr' } });
        if (r.status !== 200) return null;
        const pick = (n) => { for (const c of r.setCookie || []) { const m = String(c).match(new RegExp('^' + n + '=([^;]+)')); if (m) return m[1]; } return null; };
        const md5 = pick('hls_md5'), exp = pick('hls_expires');
        if (!md5 || !exp) return null;
        busanSess = { cookie: 'hls_md5=' + md5 + '; hls_expires=' + exp, until: Math.min(Number(exp) * 1000, now() + 540000) - 60000 };
        return busanSess.cookie;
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
            stream = u ? judgePlaylist(await askPlaylist(u, { text: true, headers: { Referer: 'https://md.kbs.co.kr/' } })) : down('영상 주소 없음');
        }
        return { ...ok(), stream };
    }

    /**
     * 해양조사원 한 곳 — 창이 먼저 트는 실시간 영상(공식 창구 → 재생목록)으로 본다(2026-12-09).
     * 영상이 안 돼도 사진(obsName 이 있는 곳)이 나오면 창이 사진으로 돌아가므로 정상으로 둔다.
     * 예: 204(해양조사원이 영상 안 줌) + 사진 없음(조위관측소) → down · 영상 ok → ok
     * @param {object} prov - cctv1.js seafog(liveApi) @param {object} item - khoaCode·obsName @returns {Promise<{state:string, why:string}>}
     */
    async function checkKhoa(prov, item) {
        const photo = item.obsName ? judgeSeafog(seafogSource ? seafogSource() : null, item.obsName, now()) : null;
        if (item.khoaPath) {
            // 공식 목록 밖(진도 등, 2026-12-09): 공식 지점의 영상 주소를 받아 지점 이름만 바꿔 묻는다 — 창(cctv4.js _initKhoaLive)과 같은 길
            if (!khoaKey) khoaKey = (async () => {
                for (const it of (prov.items || []).filter((x) => x.khoaCode).slice(0, 3)) {
                    const k = await ask(prov.liveApi + encodeURIComponent(it.khoaCode), { text: true });
                    if (!answered(k) || k.status !== 200) continue;
                    let u = null;
                    try { u = JSON.parse(k.text); } catch (e) { u = null; }
                    if (typeof u === 'string') return u;
                }
                return null;
            })();
            const u = khoaPathUrl(await khoaKey, item.khoaPath);
            const v = u ? judgePlaylist(await askPlaylist(u, { text: true })) : unknown('해양조사원 영상 주소(열쇠)를 못 받음');
            return { ...v, khoaVideo: v.state };
        }
        const r = await ask(prov.liveApi + encodeURIComponent(item.khoaCode), { text: true });
        let v;
        if (!answered(r)) v = noAnswer(r);
        else if (r.status === 204) v = down('해양조사원: 영상 제공 안 함(204)');
        else if (r.status !== 200) v = unknown('해양조사원 영상 주소 ' + r.status);
        else {
            let u = null;
            try { u = JSON.parse(r.text); } catch (e) { u = null; }
            v = (typeof u === 'string' && /^https:\/\//.test(u)) ? judgePlaylist(await askPlaylist(u, { text: true })) : unknown('해양조사원 영상 주소 못 읽음');
        }
        // khoaVideo: 영상 단계 결과 — checkProvider 가 「이번 바퀴에 영상 정상이 한 곳도 없으면 영상 때문의 down 은 버린다」에 쓴다.
        if (v.state === 'ok') return { ...v, khoaVideo: 'ok' };
        if (photo && photo.state === 'ok') return { state: 'ok', why: '영상 ' + v.why + ' — 사진으로 보임', khoaVideo: v.state };
        // 영상을 모르면 모름 — 사진이 멈췄어도 창은 영상을 먼저 트니 「안 나옴」이라 하지 않는다(2026-12-09 독립 검토)
        return { ...v, khoaVideo: v.state };
    }

    /** 한 지점 점검. @param {string} key - 기관 키 @param {object} prov @param {object} item @returns {Promise<object>} */
    function checkItem(key, prov, item) {
        if (key === 'coastal') return checkCoastal(item);
        if (key === 'seafog') return (item.khoaCode || item.khoaPath) ? checkKhoa(prov, item) : Promise.resolve(judgeSeafog(seafogSource ? seafogSource() : null, item.obsName, now()));
        if (key === 'kbs') return checkKbs(item);
        if (key === 'kma_sea') return ask(KMA_API + '/kma/obs/vs/cctv/img?eng_cd=' + encodeURIComponent(item.engCd || '') + '&stn_id=' + encodeURIComponent(item.cctvId), { text: true }).then((r) => judgeKmaSea(r, now()));
        if (key === 'kma_bridge') return (bridgeList || (bridgeList = ask(KMA_API + '/kma/svc/bridge-cctv/list', { text: true }))).then((r) => judgeKmaBridge(r, item.cctvId, now()));
        // 부산은 2026-12-08 부터 재생 허가증(쿠키)을 달아야 영상 주소가 열린다 — 허가증 없이 물으면 전부 403 이라 「고장」으로 잘못 나오므로 먼저 받는다(2026-12-09).
        if (key === 'busan') return busanCookie().then((cookie) => cookie
            ? checkHls(String(item.cctvId).split(',').map((cd) => 'https://safecity.busan.go.kr:30443/play/hls/' + cd.trim() + '/index.m3u8'), { Cookie: cookie })
            : unknown('재생 허가증을 못 받음'));
        if (prov.type === 'hls' && typeof prov.streamUrl === 'function') {
            // 중계 주소(/api/cctv-relay/…)는 우리 서버 자신을 가리키니, 중계가 받는 원래 주소에 직접 묻는다(옹진·제주 — 2026-12-09)
            const u = prov.streamUrl(item.cctvId);
            if (/^\/api\/cctv-relay\//.test(u)) {
                const up = require('../routes/cctv_relay').upstreamOfRelay(u);
                return up ? checkHls([up]) : Promise.resolve(unknown('중계 주소를 원래 주소로 못 바꿈'));
            }
            return checkHls([u]);
        }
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
        // 해양조사원 영상 단계(2026-12-09): KBS 와 같은 까닭 — 이번 바퀴에 영상 정상이 한 곳도 없으면(우리 서버가 창구에서 일괄 204 를 받는 경우 등)
        // 영상 때문의 down 은 모름으로 둔다. 사진(다른 출처) 덕에 정상이 생겨 아래 settle 이 안 걸리기 때문에 여기서 따로 막는다.
        if (key === 'seafog') {
            const videoOk = Object.values(results).some((r) => r.khoaVideo === 'ok');
            for (const id of Object.keys(results)) {
                const r = results[id];
                if (!('khoaVideo' in r)) continue;
                results[id] = (!videoOk && r.state === 'down') ? unknown('영상이 이번에 한 곳도 안 나와 우리 쪽 문제일 수 있음 — ' + r.why) : { state: r.state, why: r.why };
                // 영상이 다른 곳에선 나오는데 여기는 안 되고 사진으로 보이면 — 지도에 액자 그림(snapshot().photo, 2026-12-11)
                if (videoOk && r.state === 'ok' && r.khoaVideo !== 'ok') results[id].photo = true;
            }
        }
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
     * 한 기관을 점검해 결과를 next(down·stale·providers)와 states 에 넣는다. runOnce·runKma 가 같이 쓴다.
     * @param {string} key @param {object} next @param {object} states @returns {Promise<void>}
     */
    async function checkInto(key, next, states) {
        let results;
        try { results = await checkProvider(key, providers[key]); }
        catch (e) { console.error('[cctv_status] ' + key + ' 점검 오류:', e && e.message); results = {}; next.providers[key] = { total: (providers[key].items || []).length, ok: 0, down: 0, unknown: 0, note: '점검 오류: ' + (e && e.message) }; return; }
        const sum = { total: 0, ok: 0, down: 0, unknown: 0, note: '' };
        for (const id of Object.keys(results)) {
            const r = results[id]; sum.total++; sum[r.state]++; states[key + ':' + id] = r.state;
            if (r.state === 'down') next.down[key + ':' + id] = r.why;
            if (r.photo) (next.photo = next.photo || {})[key + ':' + id] = true;
            if (r.state === 'down' && r.since) next.stale[key + ':' + id] = r.since;
            else if (r.why && !sum.note) sum.note = r.why;
        }
        next.providers[key] = sum;
    }

    /**
     * 기상청(해상·교량)만 다시 보고 마지막 결과의 그 부분만 바꾼다. 전체 바퀴가 돌고 있으면 건너뛴다(그 바퀴가 기상청도 본다).
     * 한 번도 전체 바퀴가 안 돌았으면 하지 않는다(다른 기관이 빈 채로 「확인했다」처럼 보이지 않게).
     * @returns {Promise<?object>} 바꾼 뒤의 상태(건너뛰면 null) [연계] ← start 의 10분 타이머 · 시험
     */
    async function runKma() {
        if (running || !state.checkedAt) return null;
        if (!providers) providers = loadProviders();
        const next = { providers: {}, down: {}, stale: {} }, states = {};
        bridgeList = null;
        for (const key of KMA_KEYS) if (providers[key] && !SKIP[key]) await checkInto(key, next, states);
        if (running) return null;   // 그새 전체 바퀴가 시작됐다 — 그 결과가 이긴다
        for (const k of Object.keys(next.providers)) if (/^점검 오류/.test(next.providers[k].note)) delete next.providers[k];   // 점검이 실패한 기관은 종전 결과를 둔다
        const mine = (k) => KMA_KEYS.indexOf(k.split(':')[0]) >= 0 && next.providers[k.split(':')[0]];
        const down = {}, stale = {};
        for (const k of Object.keys(state.down)) if (!mine(k)) down[k] = state.down[k];
        for (const k of Object.keys(state.stale || {})) if (!mine(k)) stale[k] = state.stale[k];
        Object.assign(down, next.down); Object.assign(stale, next.stale);
        for (const k of Object.keys(serverStates)) if (mine(k)) delete serverStates[k];
        Object.assign(serverStates, states);
        state = { ...state, providers: { ...state.providers, ...next.providers }, down, stale, kmaCheckedAt: new Date(now()).toISOString() };
        return state;
    }

    /**
     * 전체 한 바퀴. 겹쳐 돌지 않는다(앞 바퀴가 돌고 있으면 그 결과를 같이 기다린다).
     * @returns {Promise<object>} snapshot() 과 같은 모양 [연계] ← start 타이머 · 시험
     */
    function runOnce() {
        if (running) return running;
        running = (async () => {
            if (!providers) providers = loadProviders();
            const next = { checkedAt: null, providers: {}, down: {}, stale: {}, photo: {} }, states = {};
            bridgeList = null;   // 교량 목록은 한 바퀴에 한 번만 받는다(52곳이 한 목록)
            khoaKey = null;
            for (const key of Object.keys(providers)) {
                if (SKIP[key]) continue;
                await checkInto(key, next, states);
            }
            next.checkedAt = new Date(now()).toISOString();
            state = next; serverStates = states;
            log('[cctv_status] 점검 끝 — ' + Object.keys(next.providers).map((k) => k + ' ' + next.providers[k].ok + '/' + next.providers[k].total + '(안 나옴 ' + next.providers[k].down + '·모름 ' + next.providers[k].unknown + ')').join(' · '));
            return state;
        })().finally(() => { running = null; });
        return running;
    }

    return {
        runOnce,
        runKma,
        /**
         * 마지막 점검 결과 + 휴대폰 신고(서버 판정이 모름인 카메라에만). 한 번도 안 돌았으면 checkedAt null·빈 목록.
         * 신고를 쓴 기관은 집계에 phone(신고로 정한 곳 수)이 붙는다.
         * @returns {{checkedAt:?string, providers:object, down:Object<string,string>, stale:Object<string,string>, photo:Object<string,boolean>}} stale = 멈춘 사진의 멈춘 시각(ISO) · photo = 해양조사원 중 영상이 안 돼 사진으로 보이는 곳(2026-12-11)
         * [연계] ← routes GET /api/cctv-status
         */
        snapshot() {
            const r = loadReports(), keys = Object.keys(r);
            if (!keys.length) return state;
            const out = { ...state, providers: {}, down: { ...state.down } };
            for (const k of Object.keys(state.providers)) out.providers[k] = { ...state.providers[k] };
            for (const key of keys) {
                const server = serverStates[key];
                if (server === 'ok' || server === 'down') continue;   // 서버가 직접 확인한 것이 이긴다
                const j = judgeReport(r[key], now());
                if (!j) continue;
                if (j.state === 'down') out.down[key] = j.why;
                const sum = out.providers[key.split(':')[0]];
                if (sum && server === 'unknown') { sum.unknown--; sum[j.state]++; sum.phone = (sum.phone || 0) + 1; }
            }
            return out;
        },
        /**
         * 휴대폰 재생 신고 한 건을 받는다. 받는 기관(REPORT_PROVIDERS)의, 목록에 있는 카메라만.
         * 예: report('geoje:101693', false, 404) → true · report('kbs:9986', true) → false(받지 않는 기관) · report('geoje:1', true) → false(없는 카메라)
         * @param {string} key - '기관키:cctvId' @param {boolean} isOk - 재생됨 @param {number|string} [code] - 실패일 때 HTTP 코드(400~599) 또는 'parse'
         * @returns {boolean} 받았는가 [연계] ← routes POST /api/cctv-report · ← 앱 cctv4.js _reportCctvPlayback
         */
        report(key, isOk, code) {
            const m = /^([a-z]+):(.{1,40})$/.exec(String(key || ''));
            if (!m || !REPORT_PROVIDERS[m[1]] || typeof isOk !== 'boolean') return false;
            if (!isOk && !((Number.isInteger(code) && code >= 400 && code <= 599) || code === 'parse')) return false;
            if (!providers) providers = loadProviders();
            const prov = providers[m[1]];
            if (!prov || !(prov.items || []).some((it) => String(it.cctvId) === m[2])) return false;
            const r = loadReports(), e = r[key] || {}, at = new Date(now()).toISOString();
            if (isOk) e.okAt = at; else { e.failAt = at; e.failCode = code; }
            r[key] = e; saveSoon();
            return true;
        },
        /** 해무 수집 목록을 주는 함수를 받는다. @param {function():{lastUpdated:?string, stations:object}} fn [연계] ← routes/cctv_seafog.js */
        setSeafogSource(fn) { seafogSource = fn; },
        /** 운영(Fly)에서만 켠다 — 첫 점검은 2분 뒤(해무 첫 수집이 끝난 뒤), 그다음 30분마다. 기상청만은 10분마다(runKma). @returns {boolean} [연계] ← server.js */
        start() {
            if (!process.env.FLY_ALLOC_ID || timer) return false;
            const run = () => { runOnce().catch((e) => console.error('[cctv_status] 점검 실패:', e && e.message)); };
            first = setTimeout(run, FIRST_MS); first.unref(); timer = setInterval(run, CHECK_MS); timer.unref();
            kmaTimer = setInterval(() => { runKma().catch((e) => console.error('[cctv_status] 기상청 점검 실패:', e && e.message)); }, KMA_MS); kmaTimer.unref();
            return true;
        },
        stop() { if (first) clearTimeout(first); if (timer) clearInterval(timer); if (kmaTimer) clearInterval(kmaTimer); timer = first = kmaTimer = null; }
    };
}

let def = null;
/** 운영 기본 점검기. @returns {object} [연계] ← routes/cctv_seafog.js · server.js */
function forDefault() { return def || (def = createChecker()); }

module.exports = { loadProviders, khoaPathUrl, judgeImage, judgeSeafog, judgePlaylist, judgeKmaSea, judgeKmaBridge, kmaFileTime, judgeReport, mergeAny, settle, createChecker, forDefault, start: () => forDefault().start(), CHECK_MS, STALE_MS, SEAFOG_COLLECT_MAX_MS, PROBE, SKIP, REPORT_PROVIDERS, REPORT_TTL_MS };
