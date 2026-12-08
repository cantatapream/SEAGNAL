# core  `local_server/js/core/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `app_init.js` | 앱 초기화, 시간 표시, 폰트 크기, 헤더 새로고침, 방문자 카운터 | `updateTimeDisplay`, `handleHeaderRefresh`, `openSettingsModal`, `updateVisitorStats`, `markVisitorCounterError`, `checkCollectFailures` |
| `backbutton.js` | 하드웨어 뒤로가기 버튼 처리 + 팝업 스택 관리 | `wrapSettingsModal`, `wrapKmaIframeModal`, `wrapSeagnalModal`, `wrapAlertHistoryPopup`, `wrapWindyPopup`, `wrapSeaZoneInfoPopup` |
| `config.js` | 전역 설정(CONFIG), 해역 상수, 윈디 매핑, 해역 분류 체계 | `slideDown`, `slideUp`, `showBuoyLocationOnMap`, `showBlinkingMarker`, `getWindyEmbedUrl`, `getSubRegion` |
| `zone_split.js` | 기상청 특보구역 개편(제주도남쪽바깥먼바다 → 남서쪽·남동쪽바깥먼바다)을 서버가 전환한 순간부터 화면이 스스로 따르게 한다 — 전환 여부 받기·저장값 이어받기·켜 둔 화면 새로고침·「수정 진행 중」 버튼. 상세 `zone_split.design.md` | `isActive`, `isPending`, `splitNames`, `migrateSettings`, `makeDisabledButton` |
| `index2_patch.js` | (역할 헤더 없음 — STEP 6 에서 작성 필요) | `updateSubTabsBottomPosition`, `_closeAllBottomSubTabs`, `_openSubTabsFor`, `_syncSubTabHeightVar`, `_applyScrollHeight`, `_applyOffsetHeight` |

## 휴대폰 아래 시스템 바 피하기 (2026-12-08)

> 사용자 사진(폴더블 펼침): 삼성 **작업표시줄**이 하단 메인탭(특보정보·해양종합정보·뉴스·공지·어황)을 가렸다.
> 사용자 말: *「스와이프 형식과 하단 네비게이션바 형식의 경우 모두 고려해서 각 페이지 ui별로 발생가능성 검토해」*

**왜 생겼나** — 앱은 targetSdk 36 이라 Android 15 부터 화면 끝까지(edge-to-edge) 그려지고, Capacitor 7 은
웹뷰를 바 밖으로 비켜 주지 않는다(`adjustMarginsForEdgeToEdge` 기본 `disable`). 웹은 `env(safe-area-inset-*)` 로
비키는데 **안드로이드 WebView 140 미만은 시스템 바 두께를 제대로 주지 않는다**(Capacitor 8 이 같은 이름의 변수를 넣는 까닭).

**어떻게 막나**
1. 앱(`android/.../MainActivity.java` `installSafeAreaInsets`·`pushSafeAreaInsets`)이 시스템 바 + 카메라 구멍 두께를
   잴 때마다 `<html>` 에 **`--safe-area-inset-top/right/bottom/left`**(CSS px)를 넣고 `seagnal-safe-area` 이벤트를 쏜다.
   웹뷰가 이미 바 안쪽에 놓인 옛 안드로이드는 겹치는 만큼(0)만 준다. 키보드는 넣지 않는다(키보드는 visualViewport 로 따로 맞춘다).
   ⚠ **앱을 새로 깔아야(스토어 업데이트) 들어간다.** 옛 앱은 변수가 없어 종전처럼 `env()` 로 돈다.
2. 웹은 늘 **`var(--safe-area-inset-X, env(safe-area-inset-X, …))`** 꼴로 쓴다 — 앱 값이 먼저, 브라우저(아이폰·크롬)는 `env()`.
   `env(safe-area-inset-*)` 만 홀로 쓰지 않는다(검사 `test_safe_area_inset` ⑤가 막는다).
3. `index2_patch.js` `updateSubTabsBottomPosition` 이 `seagnal-safe-area` 를 듣고 메인탭 높이 `--main-tab-height` 를 다시 잰다
   (바 두께가 바뀌어도 창 크기는 그대로라 `resize` 가 안 온다).

**새 화면을 만들 때**
- 화면 아래에 붙는 것은 ①메인탭 위에 놓으면 `var(--main-tab-height)`(바 두께가 이미 들어 있다 — 또 더하지 않는다),
  ②화면 바닥에 직접 붙이면 `padding-bottom`/`bottom` 에 위 `var(--safe-area-inset-bottom, env(…))` 를 더한다.
- 화면 아래에서 고정 px(예: `bottom: 80px` 안내 띠)로 띄우면 바 두께만큼 메인탭을 덮는다 → `calc(80px + var(--safe-area-inset-bottom, …))`.
- 가운데 큰 팝업(높이 90vh 등)은 아래 여백(5vh)이 바보다 얇을 수 있다 → `min(90vh, calc(100vh - 2 * var(--safe-area-inset-bottom, …) - 16px))`.
- JS 로 높이를 계산하는 창(키보드 맞춤 등)은 바 두께를 읽어 뺀다 — 예 `ai-chat/ai_chat.js` `fitChat`·`_safeArea`.

**점검한 것**(2026-12-08, 바 24px=제스처 · 48px=3버튼 · 64px=폴더블 작업표시줄 흉내): 메인탭 3개·서브탭 전부, 각 화면 버튼을
눌러 열리는 창(설정·AI 챗봇·관리자와 대화 등), 해양종합 「전체 메뉴」 항목마다 열리는 화면. 고친 곳 = 위 1~3 + 안내 띠 5곳
(뒤로가기 종료·관심해역 설정 완료·해역 안내·국립해양조사원 자료 없음·사고 판독 패널) · AI 챗봇 창 · 게시글 상세 아래 여백 ·
가운데 큰 팝업 5곳(Windy 바람 지도·해역 Windy 지도·해역 상세 예보 `showMarineZoneModal`·해상 예보 표 `showSeaForecastTable`·관리자 센터) · 사고 통계 상세 판 · 관리자 글쓰기 창 아래 여백.
시험 `local_server/scripts/test_safe_area_inset.js`(verify_all SUITES).

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
