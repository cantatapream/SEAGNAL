# warnings  `local_server/js/ocean-map/warnings/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `ocean_warn_active1.js` | 해양종합정보 지도 위에 "현재 활성/다가오는 특보"를 색칠하고, | — |
| `ocean_warn_active2.js` | appState.alerts 배열을 부모 zoneName 단위로 묶어 "활성 맵(activeMap)" | `_ensureSubToParent` |
| `ocean_warn_active3.js` | OceanWarnZone.setActiveStyler 에 등록할 스타일 함수 구현. | `_stripeFillPattern`, `_getHoledOlGeom`, `_coloredStyle`, `_dimmedOutlineStyle`, `_subLabelOnlyStyle` |
| `ocean_warn_active4.js` | 우측 컨트롤 스택의 "🚨 ON/OFF" 토글 버튼을 바인딩하고, | `_getButton`, `_isWarnZoneOn`, `_setLegendVisible`, `_onToggleClick` |
| `ocean_warn_active5.js` | 부모 zone 클릭 시 어두운 남색 정보 박스 표출, 외부 클릭 자동 close, | `_fmtTime`, `_findHitParentZone`, `_findHit`, `_buildTypeText`, `_renderAlertBlock`, `_esc` |
| `ocean_warn_vsby.js` | 해역별 특보 현황 아코디언의 각 특보구역 카드에 "시정(visibility) 뱃지" | `_normName`, `_hexToRgb`, `_bucketIndex`, `_fmtKm`, `_clamp`, `_parseTm` |
| `ocean_warn_zone.js` | 해양종합정보 지도에 KMA 해상 예특보구역 폴리곤 outline 표출 | `_normalizeZoneName`, `_zoneStyle`, `_shortLabel`, `_buildSubZoneTextStyle`, `_subZoneStyle`, `_onlyFill` |

## 시정 뱃지 — 최신 자료가 아니면 「정보 없음」 (2026-10-15)

지금과 1시간 안에 시정 예보 frame 이 없으면(MMIS 수집 정지 등) 옛 값 대신 회색 **「시정 정보 없음」** 뱃지를 띄운다.
누르면 소해구 팝업 대신 「최신 시정 예보가 없어 표시하지 않습니다」 안내만 뜬다. 10분마다 서버에 다시 물어 새 자료가 들어오면 정상 값으로 돌아온다.
앱을 오래 켜 둬 계산해 둔 값이 지금과 1시간 넘게 벌어져도 다시 받아 계산한다.
예전엔 거리 제한 없이 가장 가까운 frame 을 골라, 수집이 멈춘 동안 하루 전 예보(20km)가 오늘 값처럼 보였다.
시험: `local_server/scripts/test_vsby_stale.js`.

### 서버에는 한 번만 묻는다 (2026-12-14)

예전에는 해역 카드마다 `GET /api/vsby-smallzone?zone=코드` 를 따로 불러, 앱을 한 번 열 때 35번 요청이 나갔다(실측).
지금은 `GET /api/vsby-smallzone/zones` 한 번으로 모든 특보구역의 시정을 받아 나눠 쓴다(`ocean_warn_vsby.js` `_loadAllZones`).
받은 묶음을 붙잡아 두지는 않는다 — 위의 「다시 받기」(값이 낡았을 때·10분마다)는 그때마다 서버에 새로 묻는다.
서버는 수집이 끝날 때만 묶음을 다시 만들고, 안 바뀌었으면 본문 없이 304 로 답한다(`local_server/services/vsby_smallzone.js` `getAllZonesPacked`).
옛 주소(`?zone=`)는 그대로 둔다(옛 화면 코드를 가진 기기용). 시험: `test_vsby_stale.js` · `test_packed_body.js`.

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 구역 자료 받기 실패 → 스스로 다시 받기 (2026-12-07)

- **증상(사용자 보고)**: 「특보구역·현황」 스위치는 켜져 있고 범례도 나오는데 구역선·색칠이 없다.
- **원인**: `ocean_warn_zone.js` 의 `_loadMain`·`_loadSub`(`/api/warn-zones`·`/api/warn-zones-sub`)가 한 번 실패하면 콘솔에만 적고 끝났다.
  스위치를 껐다 켜기 전에는 다시 받지 않았다. 운영 웹에서 두 주소를 막고 열어 같은 화면을 재현했다(연결이 돌아와도 20초 뒤까지 그대로).
  사용자 기기에서 그 한 번이 왜 실패했는지(서버가 다시 켜지는 순간·통신 끊김)는 확인하지 못했다.
- **고침**: 실패하면 `_retryLoadSoon` 이 2초 뒤 다시 받고, 계속 실패하면 간격을 두 배씩 30초까지 늘린다(멈추지 않는다 — 멈추면 다시 「켜졌는데 안 나옴」이 된다).
  특보구역이 꺼져 있으면 받지 않는다. 통신 복구(`online`) 때는 기다리지 않고 바로 받는다. 이미 받은 쪽은 다시 받지 않는다.
- **시험**: `local_server/scripts/test_warn_zone_retry.js`(SUITES 등록) · 스크립트 번호 `ZoneRetry_20261207`.

## 특보 ON 지도 — 특보구역명·경계선은 또렷하게, 연안바다·평수구역 이름은 확대해야 보임 (2026-12-11)

- **사용자 원문**: 「특보구명 명이 회색이고 평수구역 연안바다가 진한색이라서 특보구역명이 잘 눈에 안띄는데, 특보구역명이 눈에 더 잘띄게,
  연안바다 평수구역이 지금보다는 덜 띄게 만들어주고, 또한 특보구역 선이 희미해서 눈에 잘 안들어오는데 눈에 잘 들어도록」 ·
  「묶음 1이 좋겠어. 그렇지만 연안바다와 평수구역은 충분히 확대된 상태에서 명칭이 나오도록 수정 필요.」 · 「확대 8단계가 좋겠어.」
- **바꾼 것**(`ocean_warn_active3.js` — 「특보 ON」 상태만. 「특보 OFF」 기본 모양 `ocean_warn_zone.js` 는 그대로):
  | 요소 | 전 | 후 |
  |---|---|---|
  | 특보 안 걸린 구역 이름(`_dimmedOutlineStyle`) | 옅은 회색 10 + 검은 테두리 | 진한 남색 `#0b2545` 굵게 11 + 흰 테두리 |
  | 특보 안 걸린 구역 경계선(같은 함수) | 옅은 회색 점선 1.0 | 진한 회색 실선 1.4 |
  | 연안바다·평수구역 이름(`SUB_LABEL_LOOK`) | 흰 글자 10 + 검은 테두리 | 회색 `#475569` 9 + 흰 테두리 |
  | 연안바다·평수구역 이름이 보이는 때(`_subLabelShown`) | 늘 | 지도 확대 8단계 이상(`SUB_LABEL_MIN_ZOOM`) |
- 멀리서 숨기는 것은 **이름뿐**이다. 연안바다·평수구역의 경계선과 특보 색칠은 멀리서도 그대로 보인다.
- 특보가 걸려 색칠된 구역의 이름(흰 글자)과 굵은 색 테두리는 손대지 않았다. 색칠된 구역 안의 연안바다·평수구역 이름은 같이 바뀐다.
- 특보 안 걸린 먼바다 이름표가 구역에 들어가는지 재는 크기(`farLabelFits`)도 글자에 맞춰 10 → 11 로 올렸다.
- **시험**: `local_server/scripts/test_zone_split.js`(코드 글자 대조) · 화면은 운영 지도에 새 파일을 입혀 확대 7.9 / 8 을 찍어 확인. 스크립트 번호 `ZoneLook_20261211`.
