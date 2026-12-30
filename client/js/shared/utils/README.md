# utils  `local_server/js/shared/utils/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `mappings.js` | 연안바다/평수구역 매핑, 부이 위치 매핑, 부이 타입 정의 | — |
| `accident_codes.js` | 사고정보(선박해경·인명) `_CD` 코드값 → 한글 라벨 매핑(사고유형·발생원인·선박종류·관할해경서) + 주/야간 판정 헬퍼(선박(심판원) 전용이던 해역 라벨과 `accidentIsDaytimeFromTmz`는 2026-08-21 심판원 소스 제외로 함께 삭제) | `accidentLabel`, `accidentIsDaytimeFromHM` |
| `utils.js` | 전역 상태(appState), 유틸리티 함수, 날짜/시간 포맷팅, 사용량 집계 전송(`trackUsage`) | `getSeaArea`, `formatDate`, `formatWarningTime`, `getKfTime`, `getProxiedUrl`, `decodeHtmlEntities`, `trackUsage`, `trackUsageMany`, `withUsageSuppressed`, `seagnalDeviceId`, `seagnalClientKind`, `seagnalClientHeaders` |
| `usage_keys.js` | 사용량 통계 "기능 키 → 한글 이름표" 한 장(관리자 화면·CSV 공용). `trackUsage('키')` 를 새로 달면 같은 커밋에서 여기에 이름을 적는다 — 빠지면 `local_server/scripts/test_usage_keys.js`(verify_all)가 실패. 관리자 화면은 키마다 한 줄이라 묶음은 이름표 앞말로 보인다(예: 「연안 안전 브리핑 · 」·「위험예측 · 」 — 2026-10-18, 실제 클릭 건수는 `test_usage_briefing_risk_ui.js`) | — |
| ↳ 이름표 꼴 (2026-11-23) | 「묶음 · 기능 · 한 일」 — 예 `해양기상정보 · 파고·파향 · 켬`. 묶음 순서는 `__groups`(관리자 막대·CSV 가 이 순서로 모은다). 영문·줄임말 금지, 키(영문)는 과거 기록 때문에 바꾸지 않는다. `utils.js` 의 `USAGE_CLICK_KEYS` 는 「누르면 1건」인 단순 버튼(뉴스 안쪽 탭·AI 챗봇·앱 설정)을 한곳에서 센다 | `test_usage_keys.js` |
| `app_events.js` | 통계용으로 세 가지를 서버에 알린다(화면은 안 바뀐다): 튜토리얼 대목(폰마다 대목당 한 번 — `tutorial_core.js _go` 가 부른다) · 이 폰의 관심해역(하루 한 번 + 바뀐 뒤 화면이 가려질 때) · 한 번 열어 머문 시간(가려질 때, 아래 큰 탭별 초와 함께). 홈 화면 위젯 통계가 쓸 기기 번호·글자 크기도 안드로이드 본체에 넘긴다(`widgetDevice`, 2026-12-29). 기기 번호는 머리글로만 보내고 답을 기다리지 않는다. `POST /api/app-event` → 서버 `services/app_events.js`. 설계 `local_server/services/stats_upgrade.design.md` 8장 (2026-12-14) | `test_app_events.js` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 기기 번호 · 방문 기록 머리글 · 탭 누름 집계 (2026-12-14)
- `seagnalDeviceId()` — 이 기기의 번호(`localStorage.seagnal_device_id`). 없으면 만든다(`survey_user.js` 등과 같은 꼴 `dev_<시각>_<무작위>`). `trackUsage`·`trackUsageMany` 가 이것을 쓴다 — 앱을 처음 켠 직후의 기능 사용이 `anonymous` 로 가던 것을 막는다.
- `seagnalClientKind()` — `android`(안드로이드 앱) · `ios`(아이폰·아이패드 홈 화면 앱) · `web`(브라우저 탭·PC). 서버 `services/device_activity.js KINDS` 와 같은 세 값.
- `seagnalClientHeaders()` — `/api/visit` 에 붙일 머리글(`X-Device-Id`·`X-Client-Kind`·`X-Client-Admin`·`X-App-Version`). 부르는 곳은 `core/app_init.js updateVisitorStats`. 기기 번호를 주소가 아니라 머리글로 보낸다. 앱 버전은 안드로이드 앱 안에서만 붙고, 1초 안에 답이 없으면 버전 없이 보낸다.
- `USAGE_CLICK_KEYS` 에 「화면 이동」 8개(`tab.weather`·`tab.ocean_map`·`tab.ocean_life`·`tab.news_hub`·`tab.sub.weather_alert`·`tab.sub.marine_chart`·`tab.sub.ocean_safety`·`tab.sub.ocean_life`)를 더했다. 사람이 누른 것만, 점검으로 막힌 탭(`data-blocked="true"`)은 세지 않는다. **이 키들은 「총 정보제공 건수」에 들어가지 않는다** — 서버(`routes/usage.js NAV_PREFIX`)가 합계에서 빼고 `byNav` 로 따로 준다.
- 서버 수집 창구(`POST /api/usage`)는 `usage_keys.js` 에 이름표가 있는 키만 그 이름으로 센다. 없는 키는 `_unknown` 한 칸에 모인다(관리자 화면 「이름표 없음」 묶음에 보인다).
- 설계·까닭: `local_server/services/stats_upgrade.design.md` · 검사: `local_server/scripts/test_device_activity.js`.

## 해제예정의 달 — '일'만 적힌 값은 오늘과 가장 가까운 그 날 (2026-12-26)
- `formatWarningTime('18일 밤(21시~24시)')` 처럼 **'일'만 있는 값**(통보문의 해제 예고)은 달을 미루어 붙인다. 종전에는 「가장 가까운 미래」였다 —
  해제 예고 날이 지났는데 기상청이 해제·연장 통보문을 아직 안 낸 자정 직후 몇 분 동안 **다음 달**로 보였다(3월 19일 00:05 → 「4월 18일 21시~24시」).
  이제는 지난달·이번 달·다음 달의 그 날 가운데 **오늘과 가장 가까운 날**이다(같은 거리면 앞날 · 그 달에 없는 날은 후보가 아니다). 같은 때 「3월 18일 21시~24시」.
- 사용자 2026-12-26: 「9번 관련하여 바다와 육상 모두 그런문제가 발생한다는거지? 해결방안은 간단하니?」 → 카드 「이번에 함께 고치기」.
- 쓰는 곳(함께 바뀐다): 해양종합정보 특보 팝업(바다·육지 — `ocean-map/warnings/ocean_warn_active5.js`) · 메인 화면 특보 카드(`forecast/alerts/render.js`·`render_coastal.js`).
  예고 날이 오늘이거나 앞날이면 종전과 같은 글이 나온다.
- 근거: 실제 통보문(2022~2026, 7,704건)의 해제 예고 6,137개는 발표일로부터 0~8일 뒤다(어림 — 본문에서 「○일 + 시간대 말」을 세었다). 보름 넘게 앞선 예고는 없다.
  육지 자료(2024-12~2026-12)에서 예고 날이 지난 채 발효 중이던 것은 59번, 합쳐 11 구역·시간.
- ⚠푸시 글(`local_server/services/push_helpers.js`)에는 같은 옛 계산이 따로 있다. 푸시는 통보문이 들어온 순간에 나가므로 건드리지 않았다.
- 검사: `local_server/scripts/test_gale_map_ui.js` 「해제예정의 달」(시계를 문항 안에서만 고정 — 9가지. 옛 계산·같은 거리 규칙·없는 날 거르기를 되돌리면 각각 실패).
