/**
 * ============================================================================
 * 파일명: routes/marine_chart.js
 * 역할: KMA 날씨누리 해상일기도 GIF 자료 메타데이터 프록시
 * ============================================================================
 *
 * [설명]
 * 기상청 날씨누리(weather.go.kr)가 일반 공개 페이지에 노출하는 해상일기도
 * GIF 자료의 "가용 시각 목록(JSON)" 만 받아서 그대로 클라이언트에 전달한다.
 * 이미지(GIF) 자체는 클라이언트가 KMA 호스트에서 직접 로드하므로 서버 부담 없음.
 *
 * - GET /api/marine-chart/list
 *     ?type=R3                       (영역 코드: G6/A6/R3/C/RWW3)
 *     &data=kim_rww3_wave_ft03_pa4_  (자료 prefix)
 *
 * [왜 프록시가 필요한가?]
 * KMA JSON 엔드포인트는 X-Requested-With + Referer 헤더 검증이 있어
 * 브라우저가 다른 출처에서 직접 호출하면 CORS 또는 차단으로 실패한다.
 * 서버에서 한 번 받아 그대로 전달하는 방식이 가장 가볍다.
 *
 * [캐시] (2026-12-14 — 사용자 「좋아 모두 진행하자」)
 * 같은 목록(같은 카테고리·같은 조건)은 서버 메모리에 1분 들고 있다가 그대로 준다. 동시에 여럿이 달라고 해도
 * 기상청에는 한 번만 간다. 브라우저 보관 시간(max-age)은 「1분 − 서버가 들고 있던 시간」으로 줄여 보내므로
 * 합쳐서 늦어지는 시간은 예전(브라우저 1분)과 같다. 실패와 목록이 아닌 응답은 보관하지 않는다.
 *  - 1분이 없으면: 기상청에 새 일기도가 올라와도 서버가 옛 목록을 계속 준다.
 *  - 200개 한도가 없으면: 조건 조합이 쌓여 메모리가 계속 는다(자료 이름 data 는 글자 종류만 확인하므로 가짓수에 끝이 없다).
 *  - 쓰는 도구: services/mem_cache.js · 검사: scripts/test_proxy_cache.js
 *
 * [업스트림]
 * https://www.weather.go.kr/w/wnuri-img/rest/cht/images/ocean-wave.do
 *
 * [응답 예시]
 * [
 *   {
 *     "name": "2026년 04월 26일 21 (KST) 지역(3시간간격) 해상풍과 파고-지역",
 *     "tm":   "2026042621",
 *     "stm":  "s000",
 *     "url":  "/w/repositary/image/cht/img/kim_rww3_wave_ft03_pa4_s000_2026042612.gif",
 *     "ftm":  "2026042621"
 *   },
 *   ...
 * ]
 *
 * url 은 KMA 도메인 기준 상대경로. 클라이언트에서 'https://www.weather.go.kr'
 * 를 prefix 로 붙여 <img src> 에 그대로 사용하면 된다.
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fetch = require('node-fetch');
const { createMemCache, createOnce } = require('../services/mem_cache');

const LIST_TTL_MS = 60 * 1000;
const _listCache = createMemCache({ maxBytes: 200, ttlMs: LIST_TTL_MS });   // 한 건을 1로 센다 → 최대 200건
const _listOnce = createOnce();
// 검사(scripts/test_proxy_cache.js)가 비우고 들여다볼 수 있게 내보낸다. 운영 코드는 쓰지 않는다.
router._listCacheForTest = { cache: _listCache, once: _listOnce };

const KMA_HOST = 'https://www.weather.go.kr';
// 카테고리별 KMA 엔드포인트
// - wave/surge/current: 해양 차트 계열 (cht/images/...)
// - sst: 위성 영상 계열 (sat/images/water-temp) — 다른 경로 + 다른 form 필드 (type 없음)
const KMA_ENDPOINTS = {
    wave:    `${KMA_HOST}/w/wnuri-img/rest/cht/images/ocean-wave.do`,
    surge:   `${KMA_HOST}/w/wnuri-img/rest/cht/images/ocean-forecast.do`,
    current: `${KMA_HOST}/w/wnuri-img/rest/cht/images/ocean-forecast.do`,
    sst:     `${KMA_HOST}/w/wnuri-img/rest/sat/images/water-temp.do`,
};
// 카테고리별 Referer (KMA 가 referer 검증 시 페이지 URL 일치 필요)
const KMA_REFERERS = {
    wave:    `${KMA_HOST}/w/image/chart/ocean/wave-model.do`,
    surge:   `${KMA_HOST}/w/image/chart/ocean/surge-height.do`,
    current: `${KMA_HOST}/w/image/chart/ocean/current.do`,
    sst:     `${KMA_HOST}/w/image/chart/ocean/water-temp.do`,
};

// 허용 영역 코드 화이트리스트 (오타·임의값 방어)
// wave: G6/A6/R3/C/RWW3, 그 외 카테고리: S(단기) / 해수면온도 영역코드(ea020lc, ko020lc)
const ALLOWED_TYPES = new Set(['G6', 'A6', 'R3', 'C', 'RWW3', 'S', 'ea020lc', 'ko020lc']);

// 허용 카테고리
const ALLOWED_CATS = new Set(['wave', 'surge', 'current', 'sst']);

// 자료 prefix 검증: 영문/숫자/언더스코어/대괄호/하이픈만 허용 (KMA 카탈로그 패턴)
// 하이픈은 SST 자료(sst-1dm, sst-5dm, sst-10dm) 등에서 사용됨.
const DATA_PATTERN = /^[A-Za-z0-9_\[\]\-]+$/;

router.get('/api/marine-chart/list', async (req, res) => {
    const { type, data, area, stn, cat } = req.query;
    // 카테고리 (wave/surge/current/sst) — 미지정 시 wave 호환성 유지
    const category = cat && ALLOWED_CATS.has(cat) ? cat : 'wave';

    if (!type || !ALLOWED_TYPES.has(type)) {
        return res.status(400).json({ error: 'invalid type' });
    }
    if (!data || !DATA_PATTERN.test(data)) {
        return res.status(400).json({ error: 'invalid data' });
    }

    // 카테고리별로 KMA 가 받는 query 형식이 다름 — 분기 처리.
    let params;
    if (category === 'sst') {
        // 해수면온도는 위성영상 계열 — type 필드 없이 area + data 만 보냄.
        // 프론트의 state.type 을 KMA 의 area 로 매핑 (영역 코드 ea020lc/ko020lc).
        if (!/^[a-z0-9]+$/.test(type)) {
            return res.status(400).json({ error: 'invalid type for sst' });
        }
        params = new URLSearchParams({
            area: type,    // 프론트 type → KMA area
            data,
            unit: 'km/h',
            leaflet: '0',
            kmap: '0',
        });
    } else {
        // 해양차트 계열 (wave/surge/current) — type + data + 보조 파라미터
        // KMA 는 data 의 [AREA]/[STN] 자리표시자를 server-side 에서 치환.
        params = new URLSearchParams({
            type,
            data,
            unit: 'km/h',
            leaflet: '0',
            kmap: '0',
        });
        // 연안(C) 일 때만 area 전달 — wave 카테고리 한정
        if (category === 'wave' && type === 'C' && area) {
            if (!/^[a-z]+$/.test(area)) {
                return res.status(400).json({ error: 'invalid area' });
            }
            params.set('area', area);
        }
        // 해양순환은 area 가 수심 코드 (000/010 등 3자리 숫자)
        if (category === 'current' && area) {
            if (!/^[0-9]{3}$/.test(area)) {
                return res.status(400).json({ error: 'invalid area' });
            }
            params.set('area', area);
        }
        // BUOY 스펙트럼 / 폭풍해일 시계열-지방청 변수일 때 stn 전달
        if (stn) {
            if (!/^[A-Za-z0-9_]+$/.test(stn)) {
                return res.status(400).json({ error: 'invalid stn' });
            }
            params.set('stn', stn);
        }
    }

    const endpoint = KMA_ENDPOINTS[category];
    const referer = KMA_REFERERS[category];

    try {
        // 같은 목록을 1분 안에 또 달라고 하면 기상청에 다시 가지 않고 들고 있던 것을 준다(_listCache).
        const key = category + '?' + params;
        let kept = _listCache.get(key);
        if (!kept) {
            const got = await _listOnce.run(key, async () => {
                const upstream = await fetch(`${endpoint}?${params}`, {
                    headers: {
                        'User-Agent': 'Mozilla/5.0',
                        'Accept': 'application/json, text/javascript, */*; q=0.01',
                        'X-Requested-With': 'XMLHttpRequest',
                        'Referer': referer,
                    },
                    timeout: 8000,
                });
                if (!upstream.ok) return { status: upstream.status };

                const list = await upstream.json();
                // KMA host 를 클라이언트가 그대로 쓸 수 있게 url 을 절대경로로 보강
                const enriched = Array.isArray(list)
                    ? list.map(item => ({
                        ...item,
                        url: item.url && item.url.startsWith('/') ? KMA_HOST + item.url : item.url,
                    }))
                    : list;
                // 내용이 있는 목록(배열)일 때만 보관한다 — 기상청이 오류 안내를 200 으로 주거나 잠깐 빈 목록을 줄 때
                //   그것을 1분 동안 모든 사용자에게 돌려주지 않으려고(빈 목록은 종전처럼 요청마다 기상청에 다시 묻는다 — 2026-12-14 회귀 검토 지적).
                if (Array.isArray(list) && list.length) _listCache.put(key, enriched, 1);
                return { value: enriched, at: Date.now() };
            });
            if (got.status) return res.status(502).json({ error: `upstream ${got.status}` });
            kept = got;
        }

        // 들고 있던 시간만큼 브라우저 보관 시간을 줄인다 → 서버 보관 + 브라우저 보관을 합쳐도 예전(1분)과 같다.
        const leftSec = Math.max(0, Math.floor((LIST_TTL_MS - (Date.now() - kept.at)) / 1000));
        res.setHeader('Cache-Control', 'public, max-age=' + leftSec);
        res.json(kept.value);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

module.exports = router;
