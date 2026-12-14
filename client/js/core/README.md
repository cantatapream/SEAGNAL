# core  `local_server/js/core/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `app_init.js` | 앱 초기화, 시간 표시, 폰트 크기, 헤더 새로고침, 방문자 카운터 | `updateTimeDisplay`, `handleHeaderRefresh`, `openSettingsModal`, `updateVisitorStats`, `markVisitorCounterError`, `checkCollectFailures` |
| `backbutton.js` | 하드웨어 뒤로가기 버튼 처리 + 팝업 스택 관리 | `wrapSettingsModal`, `wrapKmaIframeModal`, `wrapSeagnalModal`, `wrapAlertHistoryPopup`, `wrapWindyPopup`, `wrapSeaZoneInfoPopup` |
| `config.js` | 전역 설정(CONFIG), 해역 상수, 윈디 매핑, 해역 분류 체계 | `slideDown`, `slideUp`, `showBuoyLocationOnMap`, `showBlinkingMarker`, `getWindyEmbedUrl`, `getSubRegion` |
| `zone_split.js` | 기상청 특보구역 개편(제주도남쪽바깥먼바다 → 남서쪽·남동쪽바깥먼바다)을 화면에 반영한다(늘 적용 — 「전환 대기 장치」는 2026-12-14 걷어냄) — 구역 이름 바꾸기·저장값 이어받기·「수정 진행 중」 버튼. 상세 `zone_split.design.md` | `isPending`, `splitNames`, `migrateSettings`, `makeDisabledButton` |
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

## 아이폰 홈 화면 앱 — 밀 때 보이는 화면 사진을 새로 찍는다 (2026-12-14)
> ⚠**같은 날 바꿨다** — 아래 ②(팝업이 없을 때도 0.5초마다 쌓기)는 걷어냈다. 지금 방식은 이 문서 맨 아래 「아이폰 홈 화면 앱 — 팝업이 열려 있는 동안에만 기록을 둔다」. 원인 설명(사진이 찍히는 때)은 그대로 맞다.
- 사용자 2026-12-14 「아직 뒤로 스와이프 문제는 고쳐지지않은것같은데?」(영상) — 팝업을 밀어 닫거나 탭에서 밀 때, 직전 화면이 아니라 다른 탭·예전 화면이 잠깐 보였다. 위 「남은 한계」가 실제로 드러난 것이다.
- 원인(WebKit 원본으로 확인, 기기 재확인 전): 아이폰은 밀 때 '돌아갈 기록'의 화면 사진을 깐다(`ViewGestureControllerIOS.mm` `beginSwipeGesture` → `targetItem->snapshot()`).
  그 사진은 **그 기록 위에 새 기록을 쌓는 순간** 찍힌다(`WebBackForwardList::addItem` → `recordAutomaticNavigationSnapshot`).
  함정은 뒤로 간 뒤 첫 누름 때 한 번만 쌓였으므로(`pushOnTap`), 사진이 그때 화면에 멈춰 있었다.
- 고친 것(`backbutton.js` `initHistoryTrapBackButton`, `navigator.standalone === true` 일 때만): 함정을 한 칸 더 쌓아 아래 칸의 사진을 바꾼다.
  ① 팝업이 열리는 순간(`PopupStack.push`, 그려지기 전) → 밀면 팝업 직전 화면 ② 팝업이 없을 때 누름·스크롤·뒤로가기가 잦아든 0.5초 뒤 → 밀면 지금 화면.
  팝업이 열려 있는 동안에는 ②를 하지 않는다. 1초에 한 번을 넘지 않는다. 첫 화면 중에는 쌓지 않는다.
- 기록이 계속 는다(브라우저가 100칸으로 자른다) — 홈 화면 앱은 뒤로 나갈 곳이 없어 해가 없다. 사파리 탭·다른 브라우저에서는 뒤로가기 횟수가 늘므로 켜지 않는다.
- 검사: `test_back_trap_after_splash.js` 의 「홈 화면 앱:」 7건 — **언제 쌓는가만** 본다. 사진이 실제로 맞게 보이는지는 아이폰에서만 확인할 수 있다(⚠검사 없다).
- ⚠`PopupStack` 에 등록하지 않는 겹침 화면은 ①을 못 받는다 — 그런 화면을 밀면 그 화면이 찍힌 사진이 보일 수 있다.

## 뒤로가기 — 방금 닫힌 팝업 · 아이폰 종료 안내 (2026-12-14)
- **방금 다른 길로 닫힌 팝업**: 안드로이드에서 뒤로가기를 가장자리 밀기로 하면, 손이 닿는 순간 「팝업 바깥 누름」이 먼저 처리돼 팝업이 닫히고
  (예: 특보 현황 팝업 `ocean_warn_active5.js` `_bindOutsideClose` 의 `pointerdown`), 손을 뗄 때 오는 뒤로가기는 닫을 팝업이 없어 종료 안내·앱 종료로 넘어갔다
  (사용자 2026-12-14 영상 「나가지는 문제가 있는데 ?」 — 뒤로 한 번에 팝업 닫힘과 종료 안내가 같이 나오고, 다음 팝업에서 뒤로 한 번에 앱이 꺼졌다).
  `PopupStack.remove` 가 실제로 항목을 뺀 시각을 적고, `handleBackPress` 는 그 뒤 1.5초 안의 뒤로가기 한 번을 「그 팝업을 닫으려던 것」으로 보고 삼킨다.
  뒤로가기로 닫은 팝업은 세지 않는다(`popLast` 가 먼저 꺼낸다). ⚠가장자리 밀기가 웹뷰에 `pointerdown` 으로 온다는 것은 영상의 순서로 추정한 것이다(기기 기록으로 확인 전).
- **아이폰·아이패드에는 종료 안내를 띄우지 않는다**(사용자 2026-12-14 「한번더 누르면 뒤로가기가 나오는건 안드로이드에서만 나와야 하는데」) — 닫을 팝업이 없으면 아무것도 하지 않는다(`isAppleTouch`).
- 검사: `test_back_trap_after_splash.js` (23건).

## 아이폰 홈 화면 앱 — 팝업이 열려 있는 동안에만 '뒤로 갈 기록'을 둔다 (2026-12-14 오전, 위 두 절을 바꿈)
- 사용자 2026-12-14 「아이폰이서만 발생하는데 동영상에서 특보현황 켜면 엄청 버벅거리고 또 화면에 잔상남는 현상이 있는데. 코드에 문제가 있는건지 확인해줄수있니?」
  → (오늘 10시 전에도 그랬는지 물음) 「네가 물어본부분에 대해서는 잘 모르겠어. 전방위로 확인해줄래?」
- **영상에서 본 것**(10:17 KST 영상을 0.2초 간격 장면으로): 팝업을 밀어 닫을 때 화면 전체가 옆으로 밀리며 아래에 지도 「화면 사진」이 겹쳐 보인다(아래 탭·범례가 두 겹).
  닫을 팝업이 없을 때도 화면 왼쪽 아래에서 끌면 같은 일이 일어나고 「한번 더 누르면 종료됩니다」가 떴다. 이것이 「잔상」이고, 아이폰에서만 나오는 까닭이다(안드로이드 앱에는 이 동작이 없다).
- **원인**: 종전에는 '함정 기록'을 늘 한 칸 깔아 두었다. 아이폰은 뒤로 갈 기록이 있으면 언제든 가장자리 밀기를 받고, 밀 때 그 기록의 화면 사진을 깐다.
  뒤로 갈 기록이 없으면 밀기를 시작하지 않는다(WebKit `WebBackForwardList::goBackItemSkippingItemsWithoutUserGesture` 가 nullptr → `beginSwipeGesture` 가 그만둔다 — 원본으로 확인, 기기 재확인 전).
  오전의 첫 수정(팝업이 없을 때도 0.5초마다 한 칸 쌓기)은 사진을 「지금 화면」으로 맞췄지만 밀기 자체는 그대로 두었고, 기록을 끝없이 늘렸다.
- **지금 방식**(`backbutton.js` `initPopupSyncedBack`, `navigator.standalone === true` 일 때만): 기록 깊이 = 열려 있는 팝업 수.
  ① 팝업이 열리는 순간 한 칸 쌓는다(상태 `{seagnalTrap:true, n:깊이}`) → 그때 찍히는 사진이 팝업 직전 화면.
  ② 밀어서 뒤로 오면 맨 위 팝업을 닫는다. ③ ✕·바깥 누름으로 닫히면 그 칸을 스스로 물린다(`history.go`, 한 박자 뒤 — 닫자마자 다른 팝업이 열리면 칸을 그대로 쓴다).
  팝업이 없으면 0칸이라 **밀어도 아무 일도 없다** — 종료 안내도, 화면 밀림도 없다. 누름·스크롤로는 쌓지 않는다.
- 사파리 탭·안드로이드 브라우저는 종전 `initHistoryTrapBackButton` 그대로(뒤로가기 단추가 있는 곳이라 함정이 필요하다).
- ⚠한계: ①물린 칸은 '앞으로 갈 기록'으로 남는다(웹에서 지울 방법이 없다 — 다음 팝업이 열릴 때 없어진다). 그 사이 **오른쪽** 가장자리를 밀면 그 칸으로 갔다가 스스로 되돌아온다.
  ②팝업을 밀어 닫을 때 화면 전체가 밀리는 것은 아이폰의 동작이라 웹 코드로 바꿀 수 없다(사진이 팝업 직전 화면이라 어긋나 보이지는 않게 했다).
  ③`PopupStack` 에 등록하지 않는 겹침 화면은 밀어서 닫히지 않는다. ④앱을 고친 판으로 바꾼 직후 한 번은 옛 칸이 남아 있을 수 있다(앱을 완전히 껐다 켜면 없어진다).
- 지도 층 자체의 무게(별개): 크롬 390×844·dpr3·CPU 4배 느리게에서 `warn_zones.geojson` 44구역을 끌 때 한 장면 평균 — 층 없음 16.9ms · 단색 채움 27.6ms · 빗금 채움 36.6ms · `VectorImage` 로 바꿔도 40.7ms.
  이 수치는 화면 카드 없이 CPU 로만 그린 값이라 아이폰과 같지 않다. 아이폰에서 층이 실제로 얼마나 무거운지는 재지 못했다(⚠검사 없다).
- 검사: `test_back_trap_after_splash.js` 「홈 화면 앱:」 12건(깊이 = 팝업 수 · 닫힘 때 물림 · 겹친 팝업 · 새로 고침 · 첫 화면). 밀기·화면 사진 자체는 아이폰에서만 확인할 수 있다.

## 특보 팝업은 바깥을 눌렀다 뗄 때만 닫는다 — 위 「방금 닫힌 팝업」의 뿌리 쪽 수정 (2026-12-14)
- 사용자 원문: 「첫번째 이미지 상태에서 휴대폰 뒤로가기를 하면 배경에 한번더 누르면 꺼집니다가 나와서 그 상태에서 빠르게 다른 해역 특보정보를 보고 뒤로가기를 하면 앱 자체가 꺼지는문제 발생」
- 원인: 안드로이드 제스처 탐색에서 화면 가장자리를 밀어 뒤로가기를 하면 손가락 닿음(`pointerdown`)이 앱에 먼저 오고 곧 취소(`pointercancel`)된다.
  해양종합정보 특보 팝업(`ocean-map/warnings/ocean_warn_active5.js`)이 「바깥 누름(`pointerdown`)」으로 닫히게 돼 있어 뒤로가기보다 먼저 닫혔고,
  이어 온 뒤로가기는 `PopupStack` 이 비어 「한번 더 누르면 종료」를 띄웠다. 2.5초 안에 다른 팝업에서 같은 일이 나면 앱이 꺼졌다.
- 고친 것: ① 그 팝업은 바깥을 **눌렀다 뗐을 때(`pointerup`)** 만 닫는다(취소된 닿음은 닫지 않는다) ② `PopupStack.push` 가 종료 대기(`lastBackPressTime`)를 푼다 —
  팝업이 새로 열리면 그 전에 뜬 종료 토스트가 다음 뒤로가기를 '종료'로 만들지 않는다.
- 검사: `local_server/scripts/test_back_popup_edge_swipe.js`(옛 코드에서는 4건 실패 — 사용자 재현 순서에서 앱 종료까지 재현됨).
- ⚠기기에서 직접 확인하지는 못했다. 시험은 「닿음→취소→뒤로」를 Chromium 에 흉내 내어 본 것이다.
- 위 「방금 닫힌 팝업」(1.5초 삼키기)과 함께 둔다 — 이쪽은 그 팝업이 애초에 먼저 닫히지 않게 하고, 그쪽은 다른 팝업에서 같은 일이 나도 받쳐 준다.
