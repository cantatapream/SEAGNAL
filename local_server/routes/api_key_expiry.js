/**
 * ============================================================================
 * 파일명: local_server/routes/api_key_expiry.js
 * 역할  : 관리자 센터 「API 설정」 탭이 부르는 서버 경로 — API 키 만료일 목록과 갱신, API 호출 횟수.
 *         (초보자용: 날짜를 새로 저장하면 만료 푸시알림이 그 날짜로 다시 계산되어 멈춘다. 저장·계산은 서비스가 한다.)
 * ----------------------------------------------------------------------------
 * [경로] 관리자 열쇠(X-Admin-Token) 필요
 *   GET /api/admin/api-key-expiry            → {today:'YYYY-MM-DD'(한국 날짜), warnDays:푸시가 시작되는 남은 날 수, items:[{id,name,expires,use,issuer,updatedAt}]}
 *   PUT /api/admin/api-key-expiry/:id {expires:'YYYY-MM-DD'} → {item}
 *   GET /api/admin/api-calls                 → {at, today, since, dates:[7일], units:[{id,name,use,keys,counted,max,days:[{n,f}|null],parts,last,lastOk}]}
 * [연계]
 *  - 사용하는 파일 : services/api_key_expiry.js(list · setExpiry · WARN_DAYS) · services/api_call_count.js(summary) · services/admin_auth.js requireAdminToken
 *  - 나를 쓰는 곳  : server.js app.use · client/js/admin/admin_api_keys.js
 *  - 검사          : scripts/test_admin_api_tab.js
 * [로드 순서] server.js 의 다른 라우트와 같은 자리.
 * ============================================================================
 */
'use strict';
const express = require('express');
const { requireAdminToken } = require('../services/admin_auth');
const Expiry = require('../services/api_key_expiry');
const Calls = require('../services/api_call_count');

const router = express.Router();

router.get('/api/admin/api-key-expiry', requireAdminToken, (req, res) => {
    try { res.json({ today: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), warnDays: Expiry.WARN_DAYS, items: Expiry.list() }); }
    catch (e) { res.status(500).json({ error: e.message }); }
});
router.put('/api/admin/api-key-expiry/:id', requireAdminToken, express.json(), (req, res) => {
    try { res.json({ item: Expiry.setExpiry(req.params.id, (req.body || {}).expires) }); }
    catch (e) { res.status(400).json({ error: e.message }); }
});
router.get('/api/admin/api-calls', requireAdminToken, (req, res) => {
    try { res.json(Calls.summary()); }
    catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
