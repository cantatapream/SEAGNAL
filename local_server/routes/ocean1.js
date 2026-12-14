/**
 * ============================================================================
 * 파일명: routes/ocean1.js
 * 역할: 해양종합정보 메인 라우터 + 수심 조회 API
 * ============================================================================
 *
 * [설명]
 * 해양종합정보 지도에서 사용하는 API의 메인 진입점입니다.
 * 이 파일은 수심 조회 기능을 직접 제공하고,
 * 나머지 해양 API들(ocean2~4)을 하나로 묶어 등록합니다.
 *
 * - GET /api/ocean/depth → 특정 좌표의 수심 조회 (BADA2024 격자 데이터)
 *
 * [연계 파일]
 * - ocean2.js → ROMS 유향유속/수온 API
 * - ocean3.js → 기상청 풍향속 API
 * - ocean4.js → 파고 + 종합 데이터 API
 * - server.js → app.use()로 이 라우터 등록
 * - data/bathymetry/ → BADA2024 수심 격자 파일 (Fly.io Volume에 저장)
 * - services/mem_cache.js → 한 번 읽은 수심 파일을 메모리에 둔다(_depthFiles)
 *
 * [수심 데이터 구조]
 * bathymetry/ 폴더에 "lat{위도정수}_lon{경도정수}" 파일이 59개 있음
 * 각 파일은 CSV 형식: 경도,위도,수심(m)
 * 예: 125.407856,30.999858,63.930301
 * ============================================================================
 */

const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const zlib = require('zlib');     // 육지 마스크 본문을 한 번만 눌러 둔다 (/api/ocean/land-mask)
const crypto = require('crypto'); // 육지 마스크 ETag
const { DATA_DIR } = require('../config/server_config');
const { createMemCache, createOnce } = require('../services/mem_cache');

// ============================================================================
// 수심 데이터 관련 설정
// ============================================================================

// 수심 데이터 파일이 저장된 폴더 경로
// [연계] Fly.io Volume → /app/local_server/data/bathymetry/
const BATHYMETRY_DIR = path.join(DATA_DIR, 'bathymetry');

// 사용 가능한 수심 파일 목록을 서버 시작 시 한번 읽어서 캐시
// → 매 요청마다 폴더를 읽지 않아도 되므로 성능 향상
let availableFiles = new Set();

/**
 * 서버 시작 시 수심 파일 목록 로드
 * - bathymetry/ 폴더에서 "lat숫자_lon숫자" 형태의 파일만 등록
 * - 파일이 없어도 에러 없이 빈 Set으로 유지 (내륙 좌표 등 대비)
 */
function loadBathymetryFileList() {
    try {
        if (fs.existsSync(BATHYMETRY_DIR)) {
            const files = fs.readdirSync(BATHYMETRY_DIR);
            files.forEach(f => {
                if (f.startsWith('lat')) {
                    availableFiles.add(f);
                }
            });
            console.log(`[Ocean] 수심 데이터 파일 ${availableFiles.size}개 감지`);
        } else {
            console.warn('[Ocean] 수심 데이터 폴더 없음:', BATHYMETRY_DIR);
        }
    } catch (e) {
        console.error('[Ocean] 수심 파일 목록 로드 실패:', e.message);
    }
}

// 서버 시작 시 파일 목록 로드
loadBathymetryFileList();

// ============================================================================
// API: 수심 조회
// ============================================================================

/**
 * GET /api/ocean/depth
 *
 * 특정 좌표의 수심을 BADA2024 격자 데이터에서 조회합니다.
 *
 * [동작 흐름]
 * 1. 클릭 좌표(lat, lon)를 받음
 * 2. 좌표의 정수 부분으로 해당 파일 결정 (예: 34.5, 126.3 → "lat34_lon126")
 * 3. 그 파일의 점들 중 가장 가까운 격자점 검색 (한 번 읽은 파일은 메모리에 둔다 — 아래 _depthFiles)
 * 4. 가장 가까운 점의 수심값 반환
 *
 * [요청 파라미터]
 * - lat (필수): 위도 (예: 34.5)
 * - lon (필수): 경도 (예: 126.3)
 *
 * [응답 예시]
 * { success: true, depth: 45.2, nearestLat: 34.498, nearestLon: 126.301, distance: 0.003 }
 */
router.get('/api/ocean/depth', async (req, res) => {
    try {
        const lat = parseFloat(req.query.lat);
        const lon = parseFloat(req.query.lon);

        // 파라미터 유효성 검사
        if (isNaN(lat) || isNaN(lon)) {
            return res.status(400).json({ success: false, error: '위도(lat)와 경도(lon)를 입력해주세요.' });
        }

        // 좌표의 정수 부분으로 파일명 결정
        // 예: lat=34.5, lon=126.3 → "lat34lat_lon126"
        // (Fly.io 볼륨의 실제 파일명 규칙: lat{N}lat_lon{M})
        const latKey = Math.floor(lat);
        const lonKey = Math.floor(lon);
        const fileName = `lat${latKey}lat_lon${lonKey}`;

        // 해당 파일이 존재하는지 캐시된 목록에서 확인
        if (!availableFiles.has(fileName)) {
            return res.json({ success: false, error: '해당 해역의 수심 데이터가 없습니다.' });
        }

        const filePath = path.join(BATHYMETRY_DIR, fileName);

        // 가장 가까운 격자점 탐색 — 한 번 읽은 파일은 메모리에 두고 다음부터는 거기서 찾는다(아래 _depthFiles).
        // - 각 점의 좌표와 클릭 좌표의 거리를 계산하여 최솟값 추적 (찾는 규칙은 종전과 같다 → 같은 답)
        const result = await findNearestDepth(filePath, lat, lon);

        if (result) {
            res.json({
                success: true,
                depth: result.depth,
                nearestLat: result.lat,
                nearestLon: result.lon,
                distance: result.distance
            });
        } else {
            res.json({ success: false, error: '수심 데이터를 찾을 수 없습니다.' });
        }
    } catch (e) {
        console.error('[Ocean] 수심 조회 오류:', e.message);
        res.status(500).json({ success: false, error: '수심 조회 중 오류가 발생했습니다.' });
    }
});

// ★수심 파일 잠깐 보관 (2026-12-14, 사용자 확정 「좋아 모두 진행하자」 — 13시 접속 몰림 장애의 보강)
//   [왜] 종전에는 지도에서 한 점을 누를 때마다 그 칸(1°×1°)의 수심 파일을 처음부터 끝까지 다시 읽었다.
//   [어떻게] 한 번 읽은 파일의 점들(경도·위도·수심)을 숫자 배열로 메모리에 두고, 다음부터는 거기서 가장 가까운 점을 찾는다.
//     · 찾는 규칙(줄 순서·건너뛰는 줄·거리 비교)은 종전과 같다 → 답이 같다. 수심은 바뀌지 않는 자료라 「낡는」 일이 없다.
//       그래도 파일이 바뀌면(수정 시각이 달라지면) 다시 읽는다.
//     · 한도 64MB(점 하나 24바이트). 넘치면 가장 오래 안 쓴 파일부터 버린다. 없으면(무제한) 59개 파일이 다 올라와 메모리를 얼마나 쓸지 모른다.
//     · 파일 하나가 32MB 를 넘으면 메모리에 올리지 않고 종전처럼 훑는다(scanNearestDepth) — 운영 볼륨의 파일 크기를 이 저장소에서 볼 수 없어 둔 안전판이다.
//     · 같은 파일을 여럿이 동시에 처음 누르면 읽기는 한 번만 한다(_depthOnce).
//     · 파일을 메모리에 올리는 일은 한 번에 하나씩만 한다(_depthLoading). 올리는 동안에는 잠깐 파일 크기의 약 3배를 쓴다
//       (32MB 파일로 잰 값 약 94MB — 2026-12-14 독립 검토). 이 줄 세우기가 없으면: 서로 다른 칸을 여럿이 동시에 처음 누를 때 그만큼이 칸 수만큼 겹친다.
const _depthFiles = createMemCache({ maxBytes: 64 * 1024 * 1024, ttlMs: 0 });   // 파일 이름 → { lon, lat, depth(Float64Array), mtimeMs }
const _depthOnce = createOnce();
const _depthOpts = { fileMaxBytes: 32 * 1024 * 1024 };
let _depthLoading = Promise.resolve();   // 지금 올리는 중인 파일(없으면 끝난 약속) — 다음 파일은 이것이 끝난 뒤에 올린다

/**
 * 수심 파일을 한 줄씩 읽어 점들을 숫자 배열로 만든다(파일 순서 그대로, 못 읽는 줄은 건너뛴다 — scanNearestDepth 와 같은 규칙).
 * 예: await loadDepthPoints('…/lat34lat_lon126') → { lon: Float64Array, lat: Float64Array, depth: Float64Array }
 * @param {string} filePath 수심 파일 경로 (각 줄 "경도,위도,수심")
 * @returns {Promise<{lon:Float64Array, lat:Float64Array, depth:Float64Array}>}
 * [연계] ← findNearestDepth(이 파일)
 */
function loadDepthPoints(filePath) {
    return new Promise((resolve, reject) => {
        const lons = [], lats = [], depths = [];
        const input = fs.createReadStream(filePath);
        const rl = readline.createInterface({ input, crlfDelay: Infinity });
        input.on('error', reject);
        rl.on('line', (line) => {
            const parts = line.split(',');
            if (parts.length < 3) return;
            const lon = parseFloat(parts[0]);
            const lat = parseFloat(parts[1]);
            const depth = parseFloat(parts[2]);
            if (isNaN(lon) || isNaN(lat) || isNaN(depth)) return;
            lons.push(lon); lats.push(lat); depths.push(depth);
        });
        rl.on('close', () => resolve({ lon: Float64Array.from(lons), lat: Float64Array.from(lats), depth: Float64Array.from(depths) }));
        rl.on('error', reject);
    });
}

/**
 * 수심 파일에서 가장 가까운 격자점을 찾는다 — 메모리에 올려 둔 점들에서 찾고, 없으면 파일을 한 번 읽어 올려 둔다.
 * 예: await findNearestDepth('…/lat34lat_lon126', 34.5, 126.3) → { lat: 34.498, lon: 126.301, depth: 45.2, distance: 0.003 } · 점이 없으면 null
 * @param {string} filePath - 수심 파일 경로
 * @param {number} targetLat - 클릭한 위도
 * @param {number} targetLon - 클릭한 경도
 * @returns {Promise<Object|null>} { lat, lon, depth, distance }
 * [연계] ← GET /api/ocean/depth(이 파일) / → loadDepthPoints · scanNearestDepth(파일이 너무 클 때) · services/mem_cache
 */
async function findNearestDepth(filePath, targetLat, targetLon) {
    const st = await fs.promises.stat(filePath);
    if (st.size > _depthOpts.fileMaxBytes) return scanNearestDepth(filePath, targetLat, targetLon);
    const key = path.basename(filePath);
    const hit = _depthFiles.get(key);
    let pts = hit && hit.value.mtimeMs === st.mtimeMs ? hit.value : null;
    if (!pts) {
        pts = await _depthOnce.run(key + '@' + st.mtimeMs, () => {
            const load = async () => {
                const p = await loadDepthPoints(filePath);
                p.mtimeMs = st.mtimeMs;
                _depthFiles.put(key, p, p.lon.length * 24);
                return p;
            };
            const mine = _depthLoading.then(load, load);   // 앞 파일이 성공했든 실패했든 그 뒤에 올린다
            _depthLoading = mine.catch(() => {});
            return mine;
        });
    }
    let best = -1, minDistSq = Infinity;
    for (let i = 0; i < pts.lon.length; i++) {
        const dLat = pts.lat[i] - targetLat;
        const dLon = pts.lon[i] - targetLon;
        const distSq = dLat * dLat + dLon * dLon;
        if (distSq < minDistSq) { minDistSq = distSq; best = i; }
    }
    if (best < 0) return null;
    return { lat: pts.lat[best], lon: pts.lon[best], depth: pts.depth[best], distance: Math.sqrt(minDistSq) };
}
// 검사(test_ocean_point_cache.js)가 한도를 줄여 보고 비울 수 있게 내보낸다. 운영 코드는 쓰지 않는다.
router._depthCacheForTest = { cache: _depthFiles, once: _depthOnce, opts: _depthOpts, find: findNearestDepth, scan: scanNearestDepth };

/**
 * 수심 파일을 처음부터 끝까지 훑어 가장 가까운 격자점을 찾는 함수 (메모리에 올리지 않는 종전 방식 — 파일이 너무 클 때만 쓴다)
 *
 * [동작 방식]
 * - 파일을 한 줄씩 스트림으로 읽음 (메모리 효율적)
 * - 각 줄: "경도,위도,수심" 형태의 CSV
 * - 클릭 좌표와의 유클리드 거리 계산
 * - 가장 가까운 점의 수심을 반환
 *
 * @param {string} filePath - 수심 파일 경로
 * @param {number} targetLat - 클릭한 위도
 * @param {number} targetLon - 클릭한 경도
 * @returns {Object|null} { lat, lon, depth, distance }
 */
function scanNearestDepth(filePath, targetLat, targetLon) {
    return new Promise((resolve, reject) => {
        let nearest = null;
        let minDistSq = Infinity; // 거리의 제곱 (제곱근 계산 생략으로 성능 향상)

        const rl = readline.createInterface({
            input: fs.createReadStream(filePath),
            crlfDelay: Infinity
        });

        rl.on('line', (line) => {
            // 각 줄 파싱: "경도,위도,수심"
            const parts = line.split(',');
            if (parts.length < 3) return;

            const lon = parseFloat(parts[0]);
            const lat = parseFloat(parts[1]);
            const depth = parseFloat(parts[2]);

            if (isNaN(lon) || isNaN(lat) || isNaN(depth)) return;

            // 유클리드 거리의 제곱 (제곱근 생략 → 비교만 하면 되므로)
            const dLat = lat - targetLat;
            const dLon = lon - targetLon;
            const distSq = dLat * dLat + dLon * dLon;

            if (distSq < minDistSq) {
                minDistSq = distSq;
                nearest = { lat, lon, depth, distance: Math.sqrt(distSq) };
            }
        });

        rl.on('close', () => resolve(nearest));
        rl.on('error', (err) => reject(err));
    });
}

// ============================================================================
// API: 해양종합정보 설정 (프론트엔드에서 KHOA 맵 키 조회용)
// ============================================================================

/**
 * GET /api/ocean/config
 * 해양종합정보 프론트엔드에서 필요한 설정값을 반환합니다.
 * - KHOA_MAP_KEY: 해아름 지도 타일 API 키
 */
router.get('/api/ocean/config', (req, res) => {
    try {
        const config = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'api_config.json'), 'utf8'));
        res.json({
            KHOA_MAP_KEY: config.KHOA_MAP_KEY || ''
        });
    } catch (e) {
        res.json({ KHOA_MAP_KEY: '' });
    }
});

// ============================================================================
// KHOA 해아름 WMS 프록시
// ============================================================================
// KHOA WMS 를 브라우저가 직접 부르면 (예전엔 HTTPS → HTTP 302 리다이렉트 때문에)
// mixed-content 로 차단됐다. 서버에서 대신 받아 PNG만 클라이언트에 전달합니다.
// 서버 쪽 호출은 2026-09-28 부터 HTTPS (아래 upstream 주석 참조).
//
// GET /api/ocean/khoa-wms?layer=BASEMAP_RLTM3857&BBOX=...&WIDTH=256&...
//
// ★타일 임시 저장 (2026-12-14, 사용자 확정 — 13시 접속 몰림 장애의 보강)
//   [왜] 종전에는 타일 한 장을 볼 때마다 상류(해양조사원)에 새로 받았다. 특보 푸시 뒤 수백 명이
//     한꺼번에 앱을 열면 모두가 같은 첫 화면 타일을 요청하는데, 그 수만큼 상류 호출이 나갔다.
//   [어떻게] 요청이 들어온 타일만 메모리에 둔다(미리 받지 않는다 — 전체는 지도 한 종류에 약 76만 장).
//     · 한도 150MB(실측 평균 39KB → 약 3,800장). 넘치면 가장 오래 안 쓴 것부터 버린다.
//     · 보관 하루. 상류가 「언제 바뀌었다」는 표시(ETag·Last-Modified)를 주지 않아 바뀜 확인은 못 한다.
//       상류 스스로 `Cache-Control: max-age=86400` 을 주므로 그 시간을 그대로 따른다.
//     · 같은 타일을 여럿이 동시에 요청하면 상류에는 한 번만 간다(_khoaWmsInflight).
//     · 성공(200)한 그림만 둔다. 실패는 두지 않는다 — 상류가 잠깐 끊긴 것을 하루 동안 내주면 안 된다.
//   서버를 다시 켜면 비워진다(요청이 들어오는 대로 다시 찬다).
const _khoaWmsCache = new Map();    // 열쇠(layer?쿼리) → { buf, type, at(받은 시각 ms) } — Map 의 순서가 곧 「최근에 쓴 순서」
const _khoaWmsInflight = new Map(); // 열쇠 → 지금 상류에서 받는 중인 Promise
const _khoaWmsOpts = { maxBytes: 150 * 1024 * 1024, ttlMs: 24 * 60 * 60 * 1000 };
let _khoaWmsBytes = 0;

/**
 * 저장해 둔 타일을 찾는다. 있으면 「방금 썼다」고 맨 뒤로 옮기고, 하루가 지났으면 버리고 없다고 답한다.
 * 예: _khoaWmsGet('BASEMAP_RLTM3857?BBOX=…') → { buf, type, at } 또는 null
 * @param {string} key 열쇠(layer + '?' + 쿼리 문자열)
 * @returns {{buf:Buffer,type:string,at:number}|null}
 * [연계] 아래 /api/ocean/khoa-wms 라우트만 쓴다. 한도·보관 시간은 _khoaWmsOpts.
 */
function _khoaWmsGet(key) {
    const hit = _khoaWmsCache.get(key);
    if (!hit) return null;
    _khoaWmsCache.delete(key);
    if (Date.now() - hit.at >= _khoaWmsOpts.ttlMs) { _khoaWmsBytes -= hit.buf.length; return null; }
    _khoaWmsCache.set(key, hit);
    return hit;
}

/**
 * 받은 타일을 저장하고, 한도를 넘으면 가장 오래 안 쓴 것부터 버린다.
 * 예: _khoaWmsPut(key, { buf, type }) — 한도보다 큰 한 장은 저장하지 않는다.
 * @param {string} key 열쇠
 * @param {{buf:Buffer,type:string}} tile 상류에서 받은 그림
 * [연계] 아래 /api/ocean/khoa-wms 라우트만 쓴다.
 */
function _khoaWmsPut(key, tile) {
    if (tile.buf.length > _khoaWmsOpts.maxBytes) return;
    const old = _khoaWmsCache.get(key);
    if (old) { _khoaWmsBytes -= old.buf.length; _khoaWmsCache.delete(key); }
    _khoaWmsCache.set(key, { buf: tile.buf, type: tile.type, at: Date.now() });
    _khoaWmsBytes += tile.buf.length;
    while (_khoaWmsBytes > _khoaWmsOpts.maxBytes) {
        const oldestKey = _khoaWmsCache.keys().next().value;
        _khoaWmsBytes -= _khoaWmsCache.get(oldestKey).buf.length;
        _khoaWmsCache.delete(oldestKey);
    }
}
// 검사(test_khoa_wms_cache.js)가 한도·보관 시간을 줄여 보고 비울 수 있게 내보낸다. 운영 코드는 쓰지 않는다.
router._khoaWmsCacheForTest = {
    opts: _khoaWmsOpts,
    stats: () => ({ tiles: _khoaWmsCache.size, bytes: _khoaWmsBytes, inflight: _khoaWmsInflight.size }),
    clear: () => { _khoaWmsCache.clear(); _khoaWmsInflight.clear(); _khoaWmsBytes = 0; },
};

router.get('/api/ocean/khoa-wms', async (req, res) => {
    try {
        const layer = req.query.layer;
        if (!layer || !/^[A-Z0-9_]+$/i.test(layer)) {
            return res.status(400).send('invalid layer');
        }

        const params = new URLSearchParams();
        for (const k of Object.keys(req.query)) {
            if (k === 'layer') continue;
            params.append(k, req.query[k]);
        }

        // 저장해 둔 타일이 있으면 상류에 가지 않는다. 같은 타일을 누가 받는 중이면 그 결과를 함께 기다린다.
        const cacheKey = layer + '?' + params.toString();
        const sendTile = (t) => {
            res.set('Content-Type', t.type);
            res.set('Cache-Control', 'public, max-age=86400');
            res.send(t.buf);
        };
        const cached = _khoaWmsGet(cacheKey);
        if (cached) return sendTile(cached);
        const waiting = _khoaWmsInflight.get(cacheKey);
        if (waiting) {
            const t = await waiting;
            return t.ok ? sendTile(t) : res.status(t.status).send('upstream error');
        }
        let settle;
        const mine = new Promise((ok, no) => { settle = { ok, no }; });
        mine.catch(() => {}); // 기다리는 요청이 없을 때 「처리 안 된 거부」로 프로세스가 죽지 않게
        _khoaWmsInflight.set(cacheKey, mine);
        try {

        // [2026-09-28 HTTPS 로 전환] 예전에는 KHOA 가 HTTPS 요청을 HTTP 로 302 되돌려 보내
        //   처음부터 HTTP 로 불렀다. 개방海가 보안정책으로 오픈API 호출을 HTTPS 로 전환한다고
        //   공지(시행 2026-09-15)해 HTTPS 로 바꾼다. HTTP 가 막히면 해양종합정보 배경 해도
        //   (기본맵·전자해도·해안도)가 통째로 비게 된다. 같은 호스트(www.khoa.go.kr)를
        //   유향·유속(khoa_stream_cache)·항행경보가 이미 HTTPS 로 문제없이 쓰고 있다.
        const upstream = 'https://www.khoa.go.kr/oceanmap/' + layer +
            '/wmsVectordata.do?' + params.toString();

        const fetchFn = global.fetch || require('node-fetch');
        // ★한 번은 다시 받아 본다 (2026-09-22, G-44).
        //   [무엇이 문제였나] 상류가 간헐적으로 연결을 끊는다(`terminated (ECONNRESET)`).
        //     그러면 종전 코드는 곧바로 포기했고, **사용자 화면에서는 그 타일이 그냥 빈다.**
        //     게이트에서 잡혔지만 게이트만의 문제가 아니다 — 지도에 구멍이 뚫린다.
        //   [실측] CI run #70 은 12장 중 10장 실패, run #72 는 2장 실패 — **나머지는 통과**했다.
        //     전면 차단이 아니라 **간헐**이므로 한 번 더 부르면 대개 받아진다.
        //     (이 파일 아래 연안포털 주석이 같은 현상을 적어 두었다 — "해외/데이터센터 IP 는
        //      ECONNRESET 으로 끊긴다". 같은 계열 국내 정부 호스트에서 이미 겪은 일이다.)
        //   ⚠두 번까지만 부른다. 상류가 정말 죽었을 때 사용자를 오래 붙잡아 두지 않는다.
        //   ⚠제한시간도 함께 둔다 — 종전에는 없어서, 상류가 응답을 안 주면 그 요청이
        //     **무한정 매달려 있었다**(undici 기본값은 300초다).
        const HEADERS = {
            'Referer': 'https://www.khoa.go.kr/oceanmap/main.do',
            'User-Agent': 'Mozilla/5.0'
        };
        /** 다시 불러 볼 만한 실패인가 — **네트워크가 끊긴 것**만 해당한다(우리 코드 오류는 아니다). */
        //   ⚠`AbortSignal.timeout` 이 던지는 것은 `TimeoutError` 라 `cause.code` 가 없다 — 이름으로도 본다.
        //   ⚠`ENOTFOUND`(이름을 못 찾음)는 **일부러 뺐다** — 다시 불러도 같다(실측: 이 컨테이너에서 5/5 실패).
        const TRANSIENT = /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|EPIPE|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|TimeoutError/;
        const causeOf = (err) => (err && err.cause ? (err.cause.code || err.cause.message || '') : '');
        let r, lastErr;
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                r = await fetchFn(upstream, {
                    redirect: 'follow',
                    headers: HEADERS,
                    signal: AbortSignal.timeout(12000),
                });
                lastErr = null;
                break;
            } catch (err) {
                lastErr = err;
                // 다시 불러 볼 만한 실패가 아니면(우리 코드 오류 등) 그대로 바깥 catch 로 보낸다.
                if (attempt === 1 || !TRANSIENT.test(causeOf(err) + ' ' + String(err && err.name || ''))) throw err;
                await new Promise((ok) => setTimeout(ok, 300));
            }
        }
        if (lastErr) throw lastErr;

        if (!r.ok) {
            settle.ok({ ok: false, status: r.status });
            return res.status(r.status).send('upstream error');
        }
        const buf = Buffer.from(await r.arrayBuffer());
        const tile = { ok: true, buf, type: r.headers.get('content-type') || 'image/png' };
        _khoaWmsPut(cacheKey, tile);
        settle.ok(tile);
        sendTile(tile);

        } catch (err) {
            settle.no(err); // 함께 기다리던 요청들도 같은 까닭으로 바깥 catch 에 떨어진다
            throw err;
        } finally {
            _khoaWmsInflight.delete(cacheKey);
        }
    } catch (e) {
        // ★왜 실패했는지를 **로그와 응답 본문 둘 다**에 남긴다(2026-09-22, G-42).
        //   종전에는 `e.message`(대개 `terminated` 한 낱말)만 로그에 적고 본문은 `proxy error`
        //   고정이었다. 그 탓에 V4 게이트가 잡은 500 을 두고 원인을 **세 번 넘겨짚었다** —
        //   ①이 컨테이너의 아웃바운드 ②에이전트 프록시 ③동시 요청 과부하. 셋 다 재현 실패였다
        //   (단건 3/3 · 동시 10건 2회차 모두 200, 2026-09-22 실측). 넘겨짚지 않으려면
        //   **실패한 자리가 까닭을 말해야 한다**(G-40 과 같은 마디).
        //   `e.cause.code` 가 진짜 이름이다(UND_ERR_SOCKET·ECONNRESET·ETIMEDOUT …).
        //   ⚠`AbortSignal.timeout` 이 던지는 TimeoutError 는 `cause` 가 없다 — 그때는 **오류 이름**을 까닭으로 적는다(2026-12-08).
        //     종전 본문은 `proxy error: The operation was aborted due to timeout` 뿐이라 V4 게이트(simulate.classify5xx)가
        //     바깥길 끊김인지 가르지 못하고 「진짜 5xx」로 세었다(PR #1686 머리 — 같은 코드가 본선에서는 통과).
        //     우리 코드의 터짐도 이름(TypeError 등)이 실리지만 게이트는 바깥길 이름만 봐준다(검사 test_gate_5xx_class ⑥).
        const cause = e && e.cause ? (e.cause.code || e.cause.message || '') : (e && e.name && e.name !== 'Error' ? e.name : '');
        const why = String(e && e.message || e) + (cause ? ' (' + cause + ')' : '');
        console.error('[KHOA-WMS proxy] error:', why, '· layer=' + String(req.query.layer || ''));
        // 본문은 브라우저의 <img> 가 받아 화면에 안 보인다 — 진단용으로만 쓰인다.
        res.status(500).send('proxy error: ' + why);
    }
});

// ============================================================================
// 브이월드(국토교통부 공간정보 오픈플랫폼) 위성지도 인증키
// ============================================================================
// 배경지도 메뉴의 "위성지도"가 쓸 인증키를 프론트엔드에 알려준다.
//
// [왜 서버가 타일을 대신 받지 않고 키만 주나]
//   처음에는 키 노출을 막으려고 서버가 타일을 대신 받는 프록시(/api/ocean/
//   vworld-tile)로 만들었는데, 운영서버(fly nrt=도쿄)에서 api.vworld.kr 로의
//   연결이 0.9초 안에 곧바로 실패하는 것을 실측으로 확인했다(2026-08-01).
//   시간초과가 아니라 즉시 연결 오류 — 브이월드가 해외/데이터센터 IP 를 막는
//   것으로 보인다. 그래서 국내에 있는 사용자 단말이 브이월드를 직접 부르도록
//   바꾸고, 서버는 키만 내려준다.
//
// [키가 노출되는 문제는?]
//   브이월드 WMTS 는 키를 타일 주소 경로에 넣는 방식이라 이 구조에서는 키가
//   브라우저에 보인다. 대신 이 키는 등록된 서비스URL(아래) 에서만 동작하도록
//   묶여 있어(도메인 검증) 다른 사이트에서 가져다 쓸 수 없다.
//
// [인증키]
//   운영에서는 fly secrets 의 VWORLD_API_KEY 를 우선 사용하고, 없으면 아래
//   상수를 쓴다. 이 저장소는 비공개(private)라 상수 보관이 가능하다.
//   현재 키: 개발키, 만료 2027-02-01 (브이월드 마이포털에서 연장 3회 가능)
//   등록 서비스URL: https://seagnal-server.fly.dev/
//
// GET /api/ocean/vworld-key → { "key": "…" }
const VWORLD_API_KEY = process.env.VWORLD_API_KEY || '62FAF40F-34CE-3FBA-8A95-F2CD63F38C0C';

router.get('/api/ocean/vworld-key', (req, res) => {
    res.set('Cache-Control', 'public, max-age=3600');   // 1시간 (키는 거의 안 바뀜)
    res.json({ key: VWORLD_API_KEY });
});

// ============================================================================
// 연안침식(연안포털) CCTV 이미지 프록시
// ============================================================================
// 연안포털(coast.mof.go.kr) 카메라 이미지는 포털이 HTTP/사설망 프록시 체인
// (proxy.jsp → 10.176.62.134:9001/tilemapApi.do → 220.95.232.18/camera)을 거쳐
// 보여준다. 이 체인을 HTTPS 앱에서 <img> 로 직접 로드하면 mixed-content 로 차단되고,
// 서버에서 바깥 호스트(coast.mof.go.kr)로 대신 받으려 해도 해외/DC IP 는
// ECONNRESET 으로 끊긴다.
//
// → 해결: 체인을 건너뛰고 실제 이미지가 있는 카메라 호스트(공인 IP 220.95.232.18)로
//   서버가 직접 받아 이미지 바이트만 같은 출처(HTTPS)로 전달한다. 이 호스트는
//   Fly 에서 직접 도달 가능함을 확인했다(2026-06).
//
// GET /api/ocean/coastal-cctv-image/:beach/:cam
//   - frontend(cctv1.js coastal.imageBaseUrl)가 이 경로를 <img> src 로 쓰고,
//     끝에 ?{timestamp} 를 붙여 3초마다 갱신한다.
router.get('/api/ocean/coastal-cctv-image/:beach/:cam', async (req, res) => {
    // 경로 파라미터는 숫자만 허용 (URL 템플릿 고정 → SSRF 방지)
    const beach = parseInt(req.params.beach, 10);
    const cam = parseInt(req.params.cam, 10);
    if (!Number.isInteger(beach) || !Number.isInteger(cam)) {
        return res.status(400).send('bad params');
    }

    // 카메라 호스트로 직접 호출(공공망과 동일하게 http). 바깥 포털 호스트는
    //   Fly 에서 TLS reset 되지만 이 카메라 호스트는 직접 도달 가능.
    const upstream = 'http://220.95.232.18/camera/' + beach + '_' + cam + '.jpg';

    try {
        const fetchFn = global.fetch || require('node-fetch');
        const r = await fetchFn(upstream, {
            redirect: 'follow',
            headers: {
                'Referer': 'https://coast.mof.go.kr/coastScene/coastMediaService.do',
                'User-Agent': 'Mozilla/5.0'
            }
        });

        if (!r.ok) {
            return res.status(r.status).send('upstream error ' + r.status);
        }

        const ct = r.headers.get('content-type') || '';
        const buf = Buffer.from(await r.arrayBuffer());

        // 업스트림이 이미지가 아니라 HTML(에러/안내 페이지)을 주면 502 로 변환해
        // 프론트의 onerror 가 "이미지를 불러올 수 없습니다" 를 띄우게 한다.
        if (!/^image\//i.test(ct)) {
            console.warn('[coastal-cctv proxy] non-image', beach, cam, 'ct=', ct, 'len=', buf.length);
            return res.status(502).send('not an image: ct=' + ct + ' len=' + buf.length);
        }

        res.set('Content-Type', ct);
        // 카메라가 사진 파일을 마지막으로 바꾼 시각을 앱에 넘긴다 — 창이 「○분 전 (00:49)」를 띄운다(2026-12-10 사용자 「최종 찍힌 시각도 표출」).
        //   사진 안에는 시각 정보가 없고(EXIF 없음), 카메라가 주는 Last-Modified 가 유일한 근거다. 서버 점검(cctv_status.js checkCoastal)도 같은 값을 본다.
        const lm = Date.parse(r.headers.get('last-modified') || '');
        if (Number.isFinite(lm)) res.set('X-Photo-Time', new Date(lm).toISOString());
        // 이미지는 3초마다 갱신되므로 짧게만 캐시 (과캐시 방지)
        res.set('Cache-Control', 'public, max-age=2');
        res.send(buf);
    } catch (e) {
        // 카메라 호스트 도달 실패(reset/timeout 등). 원인은 서버 로그로만 남기고
        //   프론트에는 502 만 주어 onerror 가 안내 문구를 띄우게 한다.
        const cause = e && e.cause;
        const detail = (cause && (cause.code || cause.message)) || (e && (e.code || e.message)) || 'unknown';
        console.error('[coastal-cctv proxy] fetch 예외:', e && e.message, '| cause=', detail);
        res.status(502).send('proxy error');
    }
});

// ============================================================================
// KHOA 해아름 dynamic-stream-vector 프록시 + 메모리 캐시
// ============================================================================
//
// 해아름 사이트가 내부적으로 사용하는 ROMS 격자 JSON을 그대로 가져온다.
// 한 번 호출 시 한국 전 해역 약 1만 격자점의 (lat, lon, s, d, temp, salt, zeta)
// 가 ~1MB JSON 으로 한꺼번에 온다. 공공데이터포털 ROMS API 를 좌표마다
// 따로 부르던 기존 방식보다 훨씬 빠르고, 시각화에도 그대로 쓸 수 있다.
//
// GET /api/ocean/khoa-stream-vector?date=YYYYMMDD&hour=HH
//   → 가공된 격자 JSON (오버레이용)
// GET /api/ocean/khoa-stream-nearest?lat=&lon=&date=&hour=
//   → 주어진 좌표에 가장 가까운 점 1개 (단일 좌표 조회용)
// GET /api/ocean/khoa-stream-day?lat=&lon=&date=
//   → 그 자리의 하루 조류(1시간 간격) + 정조·가장 센 때 (받아 둔 칸만 — 조석 칸 「조류」 줄)
//
// [2026-05 리팩토링]
//   메모리 캐시·외부 fetch·5×5 평활화·양자화·결측점 필터·in-flight 중복제거·
//   gzip 디스크 백업 로직은 모두 services/khoa_stream_cache.js 로 이관.
//   이 라우트는 캐시 모듈의 getStream(date, hour) 을 호출만 한다.
//
// 변경 이유:
//   1) scheduler.js 가 30분 주기로 미리 캐시를 채워두면, 사용자 요청은 캐시 hit
//      가 되어 첫 화면 표시까지의 지연이 사라진다.
//   2) 평활화·필터링·양자화를 서버에서 한 번만 수행 → 클라이언트는 즉시 렌더.
//   3) 같은 (date, hour) 동시 요청은 단일 in-flight Promise 공유 (Pattern A).
//   4) gzip 디스크 백업 → 컨테이너 재시작 시 cold-start 회피.

const khoaCache = require('../services/khoa_stream_cache');
const tidalDay = require('../services/tidal_current_day');   // 조류 하루치 정조·가장 셈(khoa-stream-day)

// 현재 시각 → KHOA 가 받아들이는 (YYYYMMDD, HH) 로 변환
function _defaultDateHour(qDate, qHour) {
    if (qDate && qHour != null) {
        // parseInt로 정수 파싱: '11:1', '11:00', '9' 모두 안전하게 처리
        // padStart는 길이 이상의 문자열을 그대로 통과시키므로 parseInt 필수
        const hourInt = parseInt(qHour, 10);
        const hourSafe = (!isNaN(hourInt) && hourInt >= 0 && hourInt <= 23)
            ? String(hourInt).padStart(2, '0')
            : String(new Date().getHours()).padStart(2, '0');
        return { date: String(qDate), hour: hourSafe };
    }
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    return { date: y + m + day, hour: h };
}

/**
 * [GET /api/ocean/khoa-stream-vector]
 * KHOA 해아름 stream-vector 격자 데이터(서버측 가공 완료)를 클라이언트에 전달.
 * query: ?date=YYYYMMDD&hour=HH (생략 시 현재 시각).
 * 응답: { success, date, hour, count, meta, points, preprocessed }
 *   - points: [{lat, lon, s(m/s), d(deg), temp(°C)}] — 결측점 제거, 양자화, 5×5
 *     가우시안 평활화 완료. ocean_overlay.js (파티클) 가 즉시 렌더 가능.
 *   - preprocessed: true — 클라이언트가 재평활화를 건너뛰게 하는 플래그.
 */
router.get('/api/ocean/khoa-stream-vector', async (req, res) => {
    let date, hour;
    try {
        ({ date, hour } = _defaultDateHour(req.query.date, req.query.hour));
        const entry = await khoaCache.getStream(date, hour);
        res.set('Cache-Control', 'public, max-age=600');
        res.json({
            success: true,
            date: date,
            hour: hour,
            count: entry.points.length,
            meta: entry.meta,
            points: entry.points,
            // 서버에서 5×5 가우시안 평활화·양자화 완료 표시 — 클라이언트가 재평활화를 건너뛰게 한다.
            preprocessed: true
        });
    } catch (e) {
        // [2026-05] KHOA upstream 장애는 우리 책임이 아니므로 status 200 으로
        // 반환해 클라이언트 콘솔의 500 에러 노이즈를 제거. success:false 본문 유지.
        // (실패 캐시 등록은 khoa_stream_cache.js 내부에서 자동 처리)
        console.warn('[KHOA-Stream] upstream 실패 (외부 KHOA 문제):', e.message);
        res.status(200).json({ success: false, error: e.message, upstreamFailed: true });
    }
});

/**
 * [GET /api/ocean/khoa-stream-nearest]
 * KHOA stream-vector 격자에서 ?lat=&lon= 좌표에 가장 가까운 점 1개 반환.
 * ocean_bottom_sheet5.js fetchRoms 가 호출 — 단일 좌표 조회 최적화 경로.
 * 응답: { success, wtem, crsp, crdir } 또는 { success: false }.
 */
router.get('/api/ocean/khoa-stream-nearest', async (req, res) => {
    let date, hour;
    try {
        const lat = parseFloat(req.query.lat);
        const lon = parseFloat(req.query.lon);
        if (isNaN(lat) || isNaN(lon)) {
            return res.status(400).json({ success: false, error: 'lat/lon 필수' });
        }
        ({ date, hour } = _defaultDateHour(req.query.date, req.query.hour));
        const entry = await khoaCache.getStream(date, hour);

        let best = null;
        let bestD = Infinity;
        for (const p of entry.points) {
            // [참고] khoa_stream_cache 가 이미 결측점(s/d/temp 모두 0)을 필터링했으므로
            //   여기서는 별도 결측 검사 없이 거리 비교만 한다. salt/zeta 는 미제공.
            const dLat = p.lat - lat;
            const dLon = p.lon - lon;
            const dist = dLat * dLat + dLon * dLon;
            if (dist < bestD) { bestD = dist; best = p; }
        }
        if (!best) {
            return res.json({ success: false, error: '주변 격자점 없음' });
        }
        // 클라이언트 기존 포맷 호환: crdir(deg), crsp(cm/s), wtem(°C).
        // [응답 호환] salt/zeta 는 더 이상 보내지 않는다 — ocean_bottom_sheet5.js
        //   fetchRoms 가 wtem/crsp/crdir 만 사용함을 확인. 기존 키 형태는 그대로.
        res.json({
            success: true,
            date: date,
            hour: hour,
            lat: best.lat,
            lon: best.lon,
            crdir: best.d,
            crsp: best.s * 100, // m/s → cm/s
            wtem: best.temp
        });
    } catch (e) {
        // [2026-05] KHOA upstream 장애는 우리 책임이 아니므로 status 200 반환.
        // (실패 캐시 등록은 khoa_stream_cache.js 내부에서 자동 처리)
        console.warn('[KHOA-Nearest] upstream 실패 (외부 KHOA 문제):', e.message);
        res.status(200).json({ success: false, error: e.message, upstreamFailed: true });
    }
});

/**
 * [GET /api/ocean/khoa-stream-day?lat=&lon=&date=YYYYMMDD]
 * 한 자리의 그날 조류(1시간 간격)와 정조·가장 센 때 — 조석 칸 「조류」 줄(tide_points_layer.js)이 부른다.
 * **받아 둔 칸만 쓴다(외부 호출 0)** — 칸이 지금~+72시간이라 오늘은 지금 이후만, 3일 뒤는 hours 가 빈다.
 * 응답: { success, date, km(가장 가까운 예측 칸까지 — 그날 칸이 없어도 받아 둔 다른 칸으로 잰다), hours:[{h, s(m/s), d(흘러가는 쪽 °)}], slack:[…], peak:[…] }
 * 계산: services/tidal_current_day.js(currentEvents) — 사용자 확정 2026-12-05 「조류시각 넣는게 좋겠어 안 처럼」
 */
router.get('/api/ocean/khoa-stream-day', (req, res) => {
    const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon), date = String(req.query.date || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !/^\d{8}$/.test(date)) return res.status(400).json({ success: false, error: 'lat/lon/date 필수' });
    const hours = [];
    let at = null;
    for (let h = 0; h < 24; h++) {
        const e = khoaCache.peekStream(date, h);
        const p = e && tidalDay.nearest(e.points, lat, lon);
        if (!p) continue;
        if (!at) at = p;
        hours.push({ h: h, s: p.s, d: p.d });
    }
    // 그날 칸이 하나도 없어도(3일 밖) 거리는 알려 준다 — 화면이 「15km 넘으면 조류 칸을 아예 그리지 않는다」를 날짜와 무관하게 지키도록
    //   (사용자 2026-12-05 「15KM 보다 먼지점 보다 그냥 아예 표시하지 말고」). 받아 둔 칸 중 지금부터 가장 이른 것의 격자를 쓴다.
    if (!at) {
        // 서버 현지 시각으로 연다 — 캐시를 채우는 refreshCycle(_toDateHour)이 서버 현지 시각(운영 TZ=Asia/Seoul)으로 열쇠를 만든다.
        //   (없으면: TZ 가 한국이 아닌 서버에서 UTC+9 로 열면 채운 열쇠와 어긋나 km 이 null → 조류 칸이 숨는다. 2026-12-05 독립 검토 지적)
        for (let off = 0; off <= 72 && !at; off++) {
            const t = new Date(Date.now() + off * 3600000);
            const d = t.getFullYear() + String(t.getMonth() + 1).padStart(2, '0') + String(t.getDate()).padStart(2, '0');
            const e = khoaCache.peekStream(d, t.getHours());
            at = e && tidalDay.nearest(e.points, lat, lon);
        }
    }
    const ev = tidalDay.currentEvents(hours);
    res.set('Cache-Control', 'public, max-age=600');
    res.json({ success: true, date: date, km: at ? Math.round(tidalDay.km(lat, lon, at.lat, at.lon) * 10) / 10 : null,
        hours: hours, slack: ev.slack, peak: ev.peak });
});

// ============================================================================
// 육지 마스크 API — 한반도 주변 사전 생성된 육지 폴리곤
// ============================================================================
// land_mask_korea.json: 사전 클리핑된 정적 파일 (CDN 다운로드 불필요)
// 재생성: node local_server/scripts/generate_land_mask.js

const _LAND_MASK_PATH = path.join(__dirname, '..', '..', 'client', 'land_mask_korea.json'); // STEP 7
let _landMaskData = null; // 서버 기동 후 최초 1회 파일 읽기 후 메모리 유지
// 보낼 본문을 한 번만 만들어 둔다: { raw: JSON 글자 Buffer, gz: 그것을 gzip 으로 누른 Buffer, etag }
// (2026-12-14 장애) 종전에는 요청마다 5.8MB 를 JSON 글자로 바꾸고(약 0.06초 — 그동안 서버가 멈춘다)
//   다시 gzip 으로 눌렀다(약 0.3초). 특보 푸시 뒤 수백 명이 한꺼번에 앱을 열자 이 일이 겹쳐 서버 전체가 느려졌다.
let _landMaskBody = null;

/**
 * [GET /api/ocean/land-mask]
 * 한반도 육지 마스크 GeoJSON 반환 — 파티클이 육지에 표시되지 않도록
 * ocean_overlay.js 의 sampleAt 이 격자 점이 육지 안인지 검사할 때 사용.
 * 캐시: _landMaskData 메모리 캐시 (서버 시작 시 1회 로드).
 *       _landMaskBody — 보낼 본문(원본·gzip)도 첫 요청 때 한 번만 만들어 그대로 내보낸다.
 * 예시: 브라우저가 gzip 을 받는다고 하면 미리 눌러 둔 1.9MB 를 그대로 보내고, ETag 가 같으면 304(본문 없음).
 * [연계] 호출처 ocean_overlay.js · risk_map_layer.js · accident_info.js — 응답 모양({success, rings})은 그대로다.
 *        Content-Encoding 을 여기서 달아 두므로 server_config.js 의 compression() 은 다시 누르지 않는다.
 */
router.get('/api/ocean/land-mask', (req, res) => {
    try {
        if (!_landMaskData) {
            if (!fs.existsSync(_LAND_MASK_PATH)) {
                return res.status(404).json({ success: false, error: 'land_mask_korea.json 없음' });
            }
            _landMaskData = JSON.parse(fs.readFileSync(_LAND_MASK_PATH, 'utf8'));
            console.log('[LandMask] 파일 로드 완료, rings:', _landMaskData.rings.length);
        }
        if (!_landMaskBody) {
            const raw = Buffer.from(JSON.stringify({ success: true, rings: _landMaskData.rings }));
            _landMaskBody = {
                raw,
                gz: zlib.gzipSync(raw),
                etag: '"lm-' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16) + '"',
            };
        }
        res.set('Cache-Control', 'public, max-age=86400');
        res.set('Content-Type', 'application/json; charset=utf-8');
        res.set('Vary', 'Accept-Encoding');
        res.set('ETag', _landMaskBody.etag);
        if (req.acceptsEncodings('gzip')) {
            res.set('Content-Encoding', 'gzip');
            return res.send(_landMaskBody.gz);
        }
        res.send(_landMaskBody.raw);
    } catch (e) {
        console.error('[LandMask] error:', e.message);
        res.status(500).json({ success: false, error: e.message });
    }
});

// ============================================================================
// 하위 라우터 연결 (ocean2~5)
// ============================================================================
// 각 파일이 존재할 때만 안전하게 로드
// → 개발 중 파일이 아직 없어도 서버가 정상 기동됨

try { router.use(require('./ocean2')); } catch (e) { console.warn('[Ocean] ocean2.js 로드 실패:', e.message); }
try { router.use(require('./ocean3')); } catch (e) { console.warn('[Ocean] ocean3.js 로드 실패:', e.message); }
try { router.use(require('./ocean4')); } catch (e) { console.warn('[Ocean] ocean4.js 로드 실패:', e.message); }

module.exports = router;
