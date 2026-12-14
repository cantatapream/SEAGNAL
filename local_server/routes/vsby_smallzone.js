/**
 * ============================================================================
 * routes/vsby_smallzone.js
 * MMIS 해구별예측(소해구) 시정 캐시 제공 API.
 *
 *   GET /api/vsby-smallzone/status            → 캐시 상태(baseTm, 셀 수, 마지막 프레임 lastFctTm, 마지막 imgList 확인 결과 lastCheck*·failStreak)
 *   GET /api/vsby-smallzone?zone=S1251100     → 특보구역의 소해구별 시정 시계열(프리페치 캐시)
 *   GET /api/vsby-smallzone/zones             → 모든 특보구역의 위 묶음을 한 번에(첫 화면 시정 뱃지 — 35번 묻던 것을 1번으로, 2026-12-14)
 *   GET /api/vsby-smallzone?cells=144-1,145-2 → 지정 소해구들의 시정 시계열(캐시)
 *   GET /api/vsby-smallzone/point?lat=&lon=   → [B1] 임의 해점이 속한 소해구 시정(지연 로딩)
 *   GET /api/vsby-smallzone/cell?key=144-9    → [B1] 특정 소해구 시정(지연 로딩)
 *
 * 응답 시계열은 원값(vs km, 소수1자리). 표기 규칙(20km 상한 클램프 / >10km
 * 투명+텍스트만)은 클라이언트가 적용한다.
 * ============================================================================
 */
'use strict';

const express = require('express');
const router = express.Router();
const sz = require('../services/vsby_smallzone');

router.get('/api/vsby-smallzone/status', (req, res) => {
    res.json({ success: true, ...sz.getStatus() });
});

// [2026-12-14] 모든 특보구역 시정을 한 번에 — 첫 화면의 해역 카드 뱃지가 구역마다 따로 묻던 것(앱 한 번 열 때 35건)을 대신한다.
//   본문은 수집이 끝날 때만 다시 만들어 눌러 둔다(services/vsby_smallzone.getAllZonesPacked). no-cache + ETag 라
//   앱은 열 때마다 서버에 묻고, 안 바뀌었으면 본문 없이 304 를 받는다(휴대폰이 옛 값을 혼자 믿고 쓰는 시간이 없다).
//   구역 하나씩 묻는 옛 주소(?zone=)는 그대로 둔다 — 아직 옛 화면 코드를 가진 기기가 쓴다.
router.get('/api/vsby-smallzone/zones', (req, res) => {
    try {
        const packed = sz.getAllZonesPacked();
        // 매핑 파일을 못 읽었다 — 옛 주소(?zone=)가 이때 주던 것과 같은 모양(200 · success:false)으로 답한다. 화면은 「자료 없음」으로 다룬다.
        if (!packed) return res.json({ success: false, error: '해당 특보구역 없음' });
        require('../services/packed_body').send(req, res, packed, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
    } catch (e) {
        console.error('[vsby-smallzone/zones] 실패:', e.message);
        res.status(500).json({ success: false, error: 'server error' });
    }
});

// [B1] 임의 해점 → 그 점이 속한 소해구 시정 (지연 로딩: 캐시 우선, 없으면 MMIS 즉시 1회)
router.get('/api/vsby-smallzone/point', async (req, res) => {
    const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon);
    if (!isFinite(lat) || !isFinite(lon)) {
        return res.json({ success: false, error: 'lat/lon 필요' });
    }
    try {
        const r = await sz.getByPoint(lat, lon);
        if (!r) return res.json({ success: false, error: '격자 밖 좌표' });
        res.json({ success: true, ...r });
    } catch (e) {
        console.error('[vsby-smallzone/point] 실패:', e.message);
        res.status(500).json({ success: false, error: 'server error' });
    }
});

// [선 차트] 대해구 1시간 시정 시계열 — 소해구·오버레이와 동일한 RDPS 래스터로 통일
//           (그 대해구 9개 소해구 래스터의 프레임별 최악값 집계, 완전 래스터화)
router.get('/api/vsby-smallzone/major', async (req, res) => {
    try {
        const no = (req.query.no || '').trim();
        let r;
        if (no) r = await sz.getMajorForGraph(no);
        else {
            const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon);
            if (!isFinite(lat) || !isFinite(lon)) return res.json({ success: false, error: 'no 또는 lat/lon 필요' });
            r = await sz.getMajorForGraphByPoint(lat, lon);
        }
        if (!r) return res.json({ success: false, error: '격자 밖 좌표' });
        res.json({ success: true, ...r });
    } catch (e) {
        console.error('[vsby-smallzone/major] 실패:', e.message);
        res.status(500).json({ success: false, error: 'server error' });
    }
});

// [B1] 특정 소해구 키 → 시정 (지연 로딩)
router.get('/api/vsby-smallzone/cell', async (req, res) => {
    const key = (req.query.key || '').trim();
    if (!key) return res.json({ success: false, error: 'key 필요 (예: 144-9)' });
    try {
        const r = await sz.getCellLazy(key);
        res.json({ success: true, ...r });
    } catch (e) {
        console.error('[vsby-smallzone/cell] 실패:', e.message);
        res.status(500).json({ success: false, error: 'server error' });
    }
});

router.get('/api/vsby-smallzone', async (req, res) => {
    try {
        const zone = (req.query.zone || '').trim();
        const cellsParam = (req.query.cells || '').trim();

        if (zone) {
            const data = await sz.getZone(zone);
            if (!data) return res.json({ success: false, error: '해당 특보구역 없음' });
            return res.json({ success: true, ...data });
        }
        if (cellsParam) {
            const keys = cellsParam.split(',').map(s => s.trim()).filter(Boolean);
            return res.json({ success: true, baseTm: sz.getStatus().baseTm, cells: sz.getCells(keys) });
        }
        return res.json({ success: false, error: 'zone 또는 cells 파라미터 필요' });
    } catch (e) {
        console.error('[vsby-smallzone] 실패:', e.message);
        res.status(500).json({ success: false, error: 'server error' });
    }
});

module.exports = router;
