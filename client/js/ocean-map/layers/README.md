# layers  `local_server/js/ocean-map/layers/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `shrt_forecast_layer.js` | KMA 단기예보 (천기 — 강수확률/강수량/적설/하늘상태/강수형태) 오버레이 + | `_trackShrtUsage`, `_getTmpRange`, `_getTmpThresholds`, `_getTmpLabels`, `$`, `_toast` |
| `tide_points_layer.js` (+ `.css`) | [전체 메뉴] 「조석」 스위치 — 바다타임 지점 약 1,560곳을 대표 표준항 21곳 구역으로 묶어 보던 배경지도 위에(2026-12-12 — 조석을 켜도 배경을 바꾸지 않는다) 말풍선으로 그림(멀면 구역 말풍선 「목포 192곳」 — 테두리 없음 · 가까우면 지점 말풍선, 화면에서 겹치는 지점은 「○○ 등 N개소」 묶음 — 누르면 확대되며 풀림 · 축척이 바뀌어 묶음이 갈라지거나 합쳐질 때 말풍선이 이전 자리에서 제자리로 0.3초 동안 움직임(`_glide`) · 줌 14.5 부터는 거리로 묶지 않되 같은 자리 지점(19묶음 39곳)은 「○○ 등 N개소」로 남고, 누르면 (지도 최대 15 까지) 확대되며 지점마다 말풍선이 옆으로 펼쳐지고 꼬리가 길어져 같은 자리를 가리킴). 즐겨찾기(조석 지점 시트의 ☆ — `ocean_cctv.js` 가 `isFav`·`toggleFav` 호출, 기기 저장 `seagnal_tide_fav_v1`)는 노란 ★ 말풍선으로 묶이지 않고 전국 화면에서도 따로 보임(멀리서 누르면 축척 12 로 확대하며 시트를 엶 — 이미 가까우면 축척 그대로). [전체 메뉴] 「조석」 아래 「★ 즐겨찾기만 보기」(`isFavOnly`·`setFavOnly`·`favCount`, 기기 저장 `seagnal_tide_favonly_v1`)를 켜면 구역·지점·묶음은 숨고 ★ 만 남음(0곳이면 안 켜짐 · 마지막을 지우면 전체 보기로)(화면 하단 즐겨찾기 줄에는 안 들어감). 켠 채로 앱을 다시 켜면 지도가 만들어지는 때(해양종합정보 탭을 처음 여는 때 — 몇 분 뒤여도)까지 횟수 제한 없이 기다렸다가 그려 줌(`_apply`). 지점 말풍선을 누르면 바텀시트 조석 칸을 지점 파일(`tide_data/points_<연도>/p/<id>.json`)로 바로 채움(제목은 지명, 제목 줄 오른쪽 끝에 출처 뱃지 「국립해양조사원 제공」/「SEA:GNAL 산출」(2026-12-11 사용자 「seagnal 자체산출은 seagnal 산출로 바꿔줘. 뱃지를.」 — 전에는 「SEA:GNAL 자체 산출」) — `srcBadgeHtml` · 「SEA:GNAL 산출」 뱃지를 누르면 산출 방법 설명(기준 항구·조시차·조고비·높이 보정·계산식 — `srcInfoHtml`, 값은 `tide_data/points_2027/verify_detail.json`)). 그 아래 「조차」 영역(두 줄 — 제목·막대·값 한 줄; 그날 물 기운 % 게이지, 지점 파일 `flow`·`range`)과 「조류」 영역(ㆍ정조 시각들 · ㆍ최강 유속 시각·방향·m/s — 서버 `GET /api/ocean/khoa-stream-day`, `services/tidal_current_day.js`; 가장 가까운 예측 칸이 15km(`FAR_KM`)보다 멀면 영역 자체를 안 보임 · 남은 시간 안에 정조·최강 유속이 없으면 그 줄을, 둘 다 없으면 영역을 안 보임)이 있고, i 버튼은 앱 안내 팝업으로 쉬운 설명을 띄움. 「월별 물때」 버튼은 달 단위 창(머리 가운데 [<] N월 [>] — 2026-12~2027-12 밖으로는 못 감)을 띄우고, 날짜 줄을 누르면(한 번에 하나만 펼침 — 다른 날은 접힘 · 부드럽게 열리고 닫힘 `.mm-wrap` · 조류를 받는 동안은 뼈대 `.tp-skel`) 아래로 조차·조류가 펼쳐짐. 시험: `local_server/scripts/test_tide_points_layer.js` · `test_tidal_current_day.js` | `regionOf`, `pointAt`, `dayData`, `sheetRowsHtml`, `flowBoxHtml`, `curBoxHtml`, `monthRows`, `openMonth`, `tryHandleMapClick` 조류 칸은 10km 안에 국립해양조사원 조류예보 지점이 있으면 그 예보(「제주항 기준」, 정조 예측의 시각과 시작~끝, 날짜 제한 없음 — 서버 `services/current_points.js`), 없으면 40km 안 주변 지점의 특성으로 어림(「약」), 그것도 없으면 1시간 간격 예측(2027-01-01). |
| `fav_weather.js` | 즐겨찾기(★) 위 파고·풍향·풍속 말풍선(이름 + 「9시 예보」, 2026-12-29). 앱을 켜면 24시간치를 `GET /api/ocean/fav-forecast` 한 번으로 받아 휴대폰에 저장하고, 지도가 뜰 때 저장된 값으로 바로 그린다. 30분마다, 그리고 즐겨찾기한 곳의 창을 열 때 새로 받고 지금과 가장 가까운 예보 시각(10:40 이면 12시)의 값을 쓴다 — ★ 를 눌러 여는 바텀시트와 같은 해구·같은 시각. 멀리서 겹치면 먼저 담은 곳만 말풍선. ★ 자체는 `cctv/ocean_cctv.js` 가 그린다 | `refresh`, `syncWithSheet`, `styleFor`, `_card`, `_now`, `setOn` |
| `tide_field.js` | "서해·남해 물빠짐(갯벌 노출) 예측" 프론트 레이어 (Phase 3). 켜면 대한민국 전체 보기로 옮기고 「보고 싶은 곳을 누르세요」 안내 → 누른 곳으로 확대(갯벌 자료가 없는 곳이면 알림만). 확대된 뒤에는 최소 확대를 표출 줌(11.5)으로 잠가 멀리 못 나간다 — 끄면 풀린다(2026-12-12 사용자 「확대 잠금 되살려」, 시험 `test_tide_field_floor`) | `$`, `depthToFill`, `drawFieldCanvas`, `isUnlocked`, `setUnlocked`, `getUnlockClicks` |
| `vsby_forecast_layer.js` | KMA RDPS 시정예측 (visibility, 안개) PNG raster 오버레이 + | `$`, `_toast`, `fmtFcstTm`, `setSliderProgress`, `updateTooltip`, `getOceanMap` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
