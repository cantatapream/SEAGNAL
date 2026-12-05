# layers  `local_server/js/ocean-map/layers/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `shrt_forecast_layer.js` | KMA 단기예보 (천기 — 강수확률/강수량/적설/하늘상태/강수형태) 오버레이 + | `_trackShrtUsage`, `_getTmpRange`, `_getTmpThresholds`, `_getTmpLabels`, `$`, `_toast` |
| `tide_points_layer.js` (+ `.css`) | [전체 메뉴] 「조석」 스위치 — 바다타임 지점 약 1,560곳을 대표 표준항 21곳 구역으로 묶어 해안도 위에 그림(멀면 구역·가까우면 지점 점·이름). 지점을 누르면 바텀시트 조석 칸을 지점 파일(`tide_data/points_<연도>/p/<id>.json`)로 바로 채움(제목은 지명, 제목 줄 오른쪽 끝에 출처 뱃지 「국립해양조사원 제공」/「SEA:GNAL 자체 산출」 — `srcBadgeHtml`). 그 아래 「조차」 영역(그날 물 기운 % 게이지, 지점 파일 `flow`·`range`)과 「조류」 영역(ㆍ정조 시각들 · ㆍ최강 유속 시각·방향·m/s — 서버 `GET /api/ocean/khoa-stream-day`, `services/tidal_current_day.js`; 가장 가까운 예측 칸이 15km(`FAR_KM`)보다 멀면 영역 자체를 안 보임)이 있고, i 버튼은 앱 안내 팝업으로 쉬운 설명을 띄움. 「월별 물때」 버튼은 달 단위 창(머리 가운데 [<] N월 [>] — 2026-12~2027-12 밖으로는 못 감)을 띄우고, 날짜 줄을 누르면 아래로 조차·조류가 펼쳐짐. 시험: `local_server/scripts/test_tide_points_layer.js` · `test_tidal_current_day.js` | `regionOf`, `pointAt`, `dayData`, `sheetRowsHtml`, `srcBadgeHtml`, `flowBoxHtml`, `curBoxHtml`, `monthRows`, `openMonth`, `tryHandleMapClick` |
| `tide_field.js` | "서해·남해 물빠짐(갯벌 노출) 예측" 프론트 레이어 (Phase 3) | `$`, `depthToFill`, `drawFieldCanvas`, `isUnlocked`, `setUnlocked`, `getUnlockClicks` |
| `vsby_forecast_layer.js` | KMA RDPS 시정예측 (visibility, 안개) PNG raster 오버레이 + | `$`, `_toast`, `fmtFcstTm`, `setSliderProgress`, `updateTooltip`, `getOceanMap` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
