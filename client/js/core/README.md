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

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 웹에서 뒤로가기 '함정 기록'은 첫 화면이 사라진 뒤에 쌓는다 (2026-12-11)
- 앱(Capacitor)이 아닌 곳(브라우저·아이폰 홈 화면 앱)에서는 `backbutton.js` `initHistoryTrapBackButton` 이 `history.pushState` 로 기록을 한 칸 쌓아 뒤로가기를 가로챈다.
- 이 기록을 첫 화면(`#splash-screen`)이 떠 있을 때 쌓으면, 아이폰 홈 화면 앱에서 왼쪽 가장자리 밀기 때마다 **첫 화면 사진**이 길면 3초 보였다
  (사용자 2026-12-11 「휴대폰을 왼쪽에서 오른쪽으로 쓸면 동영상처럼 처음화면으로 갔다가 뒤로가진 모습이 나오는데 원인이 뭘까 ?」).
  아이폰은 밀기를 '기록 한 칸 뒤로'로 처리하면서 돌아갈 기록의 화면 사진을 먼저 보여 주고, 못 치우면 3초 뒤에 치운다
  (WebKit `ViewGestureController.cpp` `swipeSnapshotRemovalWatchdogDuration = 3_s`).
- 그래서 첫 화면이 DOM 에서 떼어진 뒤(`notice/board/promo.js` `hideSplash`)에 쌓는다. 검사: `local_server/scripts/test_back_trap_after_splash.js`.
- ⚠남은 한계(기기에서 확인하지 못함): 고친 뒤에도 밀 때 잠깐 보이는 사진은 「함정을 쌓던 때의 앱 화면」이라, 지금 화면과 다를 수 있다.

