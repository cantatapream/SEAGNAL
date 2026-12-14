# pc-layout — PC 화면 (왼쪽 막대 + 탭 11개)

## 이 기능은 무엇인가
마우스를 쓰는 넓은 PC 브라우저에서만 켜지는 **PC 전용 화면**이다. 화면 왼쪽에 아이콘 막대(64px)가 서고,
막대의 단추로 화면 11개를 고른다: **내 바다 · 특보현황 · 일기도 · 해양지도 · 안전 · 생활 · 통계 · CCTV · 공지사항 · 뉴스 · 어황정보.**
휴대폰·앱에서는 켜지지 않는다. 모든 꾸밈(CSS)은 `body.pc-mode` 아래에 있어 평소(휴대폰) 화면은 바뀌지 않는다.

사용자가 PC 의 체험판 폴더에서 만든 것을 2026-12-12 에 이 저장소로 옮겼다(묶음 `_서버반영_묶음_20261212` — 저장소에는 넣지 않음).

## 들어가는 법 · 나가는 법
- **들어가기**: PC 브라우저(마우스 · 터치 없음 · 앱 아님 · 창 폭 1200px 이상)에서 아래 탭 **「해양종합정보」를 10번** 누른다
  (누름과 누름 사이가 3초를 넘거나 다른 탭을 누르면 처음부터). 판정은 `pc_layout.js` `_isPcDevice()`·`_canShow()` 한 곳.
- **나가기**: 위 막대의 **[모바일 화면으로]** 또는 새로고침(F5). PC 화면에서는 아래 탭 줄이 숨으므로 10번 누름으로는 나가지 않는다.
- **켠 상태는 저장하지 않는다** — 새로고침하면 평소 화면이다(사용자 2026-11-23 「새모드는 저장하지 않음. 껐다 켜면 원래대로」).
- 사용자 원문(2026-11-23): 「해양종합정보를 10회 터치하여야만 들어갈 수 있도록」 · 「휴대폰에서는 표출하지말고 pc에서만 10회누르면 나타나는 것으로」

## 파일 구성
| 파일 | 하는 일 |
|---|---|
| `pc_layout.js` · `pc_layout.css` | 켜고 끄기(판정 · 10번 누름 · `window.PcLayout`) · 기본 배치 |
| `pc_shell.js` · `pc_shell.css` | 공통 뼈대 — 왼쪽 막대(`#pcx-rail`) · 위 막대 · 화면 고르기(`window.PcShell`) |
| `pc_home.js` · `pc_home_data.js` · `pc_home_typhoon.js` · `pc_home.css` | 「내 바다」 — 관심 해역 · 관심 지점 카드 · 지도 · 태풍 띠 |
| `pc_warn.js` · `pc_warn.css` · `pc_alert_map.js` | 「특보현황」 — 해역 표 · 3일 막대 · 통보 이력 · AI 해상 기상 요약 · 기상부이 |
| `pc_warn_overlay.js` | 「특보현황」 지도의 **겹쳐 보기** — 왼쪽 위 알약 단추(파고 · 파향 / 풍향 · 풍속 / 유향 · 유속)로 지금 값의 색칠 + 흰 입자, 오른쪽 위 범례(`window.PcWarnOverlay`. 모양은 `pc_warn.css` 8) |
| `pc_map.js` · `pc_map.css` · `pc_spot_list.js` · `pc_place.js` | 「해양지도」 — 지점 정보 칸 · 칸 폭 끌기 · [보기] 화면의 전체 목록 · 지점↔해역 도우미 |
| `pc_safe.js` · `pc_safe.css` | 「안전」 — 왼쪽 메뉴에 안전 정보만 남긴 화면 |
| `pc_life.js` · `pc_life.css` | 「생활」 — 해양생활지수 표 |
| `pc_acc.js` · `pc_acc.css` | 「통계」 — 사고분석 |
| `pc_cctv.js` · `pc_cctv.css` | 「CCTV」 상황실 — 칸 1~16개로 나눠 한꺼번에 보기 · 지도 머리의 [이름 검색] · 카메라 2대인 곳은 칸 2개 |
| `pc_news.js` · `pc_news.css` | 「공지사항 · 뉴스 · 어황정보」 — 목록 + 읽기 칸 |
| `pc_search.js` | 단축키 안내( ? ) |

**로드 순서**(`client/index2.html`): CSS 는 `<head>` 의 다른 css 뒤(`pc_warn.css` 는 `pc_shell.css` 뒤).
script 는 `ocean_menu.js` **바로 다음**, 적힌 순서 그대로 — `pc_home_data.js` → `pc_home_typhoon.js` → `pc_home.js` 순서가 바뀌면 「내 바다」가 안 열린다.
`pc_warn_overlay.js` 는 `pc_warn.js` **바로 앞**(지도를 만들 때 `window.PcWarnOverlay` 가 있어야 겹쳐 보기 단추가 붙는다).
시험: `node local_server/scripts/test_pc_layout_ui.js`(verify_all SUITES 등록).

## 앱 파일에 넣은 「고리」 (PC 화면이 기대는 줄 — 휴대폰 동작은 바뀌지 않는다)
| 파일 | 무엇 | 없으면 |
|---|---|---|
| `forecast/alerts/render.js` | 특보 카드에 `data-zone` | 특보현황에서 카드와 해역을 잇지 못함 |
| `notice/news/news.js` | 뉴스 카드에 `data-news-link` | 뉴스 탭에서 원문 주소를 못 읽음 |
| `ocean-map/bottom-sheet/ocean_bottom_sheet1.js` | ① `pc-mode` 면 지점 창을 닫았다 다시 엶 ② 칸 값을 `OS.state._cardVals` 에 적어 둠(읽기 전용) | PC 에서 다른 바다를 눌러도 창이 안 바뀜 |
| `ocean-map/map/ocean_map.js` | `pc-mode` 면 「창이 이미 열려 있음」 누름 막기를 건너뜀 | 위와 같음 |
| `ocean-map/warnings/ocean_warn_active3.js` | `ns._styleAlways`(`_styler` 에서 갈라 냄 — `_styler` 동작은 그대로) | 내 바다 · 특보현황 지도의 해역 색칠 |
| `ocean-map/warnings/ocean_warn_zone.js` | `MAIN_URL` · `SUB_URL` · `loadFeatures` · `onlyFill` · `onlyStrokeAndText` 내어 주기 | 위와 같음 |
| `ocean-map/warnings/ocean_warn_vsby.js` | `window.OceanWarnVsby.calc`(시정 계산 — 읽기 전용) | 내 바다의 시정이 안 나옴 |
| `ocean-map/cctv/ocean_cctv.js` | `locationAdd(item, opts)` 의 `opts.allowNear` · `window.oceanCctv.pc` | CCTV 상황실의 말풍선 묶음 · 임의 지점 |
| `ocean-map/layers/tide_points_layer.js` | `pc: { groupPoints, bubble, … }` 내어 주기 | 내 바다의 조석 지점 고르기 |
| `onboarding/zone_setup.js` | `open(onDone, opts)` 의 `opts.keepCurrent` | 내 바다의 「관심 해역 추가」 |
| `forecast/outlook/marine_forecast.js` | 파일 끝 `window.RegionalForecast`(읽기 전용) | 특보현황의 「AI 해상 기상 요약」 상자만 안 나옴 |

## 수정 시 주의
- **CSS 는 전부 `body.pc-mode` 아래.** 예외는 PC 전용 요소를 평소 화면에서 숨기는 `display:none` 뿐이다(시험 ⑤가 지킨다).
- **켠 상태를 저장하지 않는다.** 브라우저에 저장하는 것은 사용자가 허락한 것뿐이다(2026-12-12):
  내 바다 카드 순서(`pcx_home_order_v1`) · 특보현황 칸 폭/비율/지방청(`pcx_warn_listw`·`pcx_warn_inspw`·`pcx_warn_colw`·`pcx_warn_fcoffice`) ·
  해양지도 폭(`pcx_map_menuw`·`pcx_map_sidew`) · 소식 목록 폭(`seagnal_pc_news_list_w`) · CCTV 배치(`pcx_cctv_wall_v1`).
- **앱의 단추를 프로그램으로 누르지 않는다** — 화면 바꾸기는 앱의 함수(`switchMainTab` · `OceanMenu.closeView` 등)를 부른다.
- **공지 · 어황 글은 열 때마다 조회수가 오른다.** PC 는 공지사항 탭에 들어올 때 맨 위 글을 저절로 열고(새로 고치기 전까지 한 번),
  어황정보 · 뉴스는 눌러야 연다 — 사용자가 이대로 두기로 했다. 확인할 때 운영의 글을 여러 번 열지 않는다.
- 체험판에만 있던 「지난 태풍 미리 보기」(주소 끝 `#pctyphoon=…` · `PcHomeTy.demo`)는 뺐다(사용자 2026-12-12). 실제 태풍 표시는 그대로.

## 특보현황 「겹쳐 보기」 (2026-12-12)
- 사용자 원문: 「지도 좌측 상단에 체크박스로 파고파향, 유향유속, 풍향풍속 화면을 선택해서 지도에 표출되게 하는게 있으면 좋겠는데」 ·
  (알약 단추 시안을 보고) 「이게 제일 나은것같은데 범례를 우측 상단에 배치해줘. 범례에서 시간 움직이는 부분은 없애줘」 · 「흰 입자는 나와줘야하는데」
- 한 번에 하나만 켜지고, 켠 것을 다시 누르면 꺼진다. 켠 상태는 저장하지 않는다. 시각은 「지금」만(시간 넘기기 없음). 등치선 · 숫자 라벨은 없다.
- 자료는 앱 해양지도와 같은 GET 주소(`/api/ocean/zone-forecasts` · `/api/ocean/khoa-stream-vector` · `/api/ocean/land-mask`)를 읽고 5분 안에는 다시 받지 않는다. 색 눈금 · 격자 · 입자 계산은 `ocean-map/map/ocean_overlay.js` 를 베꼈다(그 파일은 고치지 않는다).
- 켠 동안 해역 면 채움만 흐리게(불투명도 0.3) 하고 테두리 · 선택 표시는 위에 그대로 둔다. 범례가 뜨면 출처(© 국립해양조사원)는 범례 아래로 내려간다.
- 탭을 떠나거나 PC 화면을 끄면 입자 애니메이션을 멈추고, 돌아오면 켜 둔 것을 다시 그린다. 자료를 못 받으면 「자료를 받지 못했습니다」를 4초 띄우고 끈다(시험 ③-c).

## 2026-12-13 사용자 답 반영 (체험판 「세션별 확인할것」 PDF 의 물음 10건)
- 물음과 답은 하나씩 받았다. 코드를 바꾼 것은 셋이고, 나머지는 지금 동작 그대로 두기로 했다(C-2 5분 · C-3 밤 사진 없음 안내 · 안-1 ✕ · 소-1 검색 알림 · 틀-2).
- **C-1 「나. 그 카메라를 추가하면 2칸이 자동으로 추가되도록」** — 카메라가 2대인 곳(부산시)을 고르면 첫째 카메라는 고른 칸에, 둘째는 다음 빈 칸에 들어간다.
  칸 이름표는 첫째가 `기관:cctvId`, 둘째부터 `기관:cctvId#2` 이고 칸 머리에는 「이름 · 카메라 N」 이 보인다. 지도 말풍선은 한 곳 그대로이고 번호는 「1·2」 처럼 둘 다 붙는다.
  빈 칸이 모자라면 들어가지 못한 카메라 수를 알린다. 칸 안의 [1][2] 바꾸기 단추는 이제 쓰지 않는다(`pc_cctv.js` `_data` · `_put` · `_keys` · `_nm`).
- **C-6 「나. 넣음」 · 시안 1(돋보기 단추)** — 지도 머리의 [🔍 이름 검색] 을 누르면 지도 위에 검색 칸이 열린다. 이름이나 지역(subtitle)에 쓴 글자가 들어 있으면 맞음(띄어쓰기 무시),
  이름이 그 글자로 시작하는 곳이 먼저, 8곳까지. ↑↓ · Enter 로 고르면 지도가 그곳으로 옮겨 밝히고 말풍선을 누른 것과 같이 칸에 넣는다. Esc · ✕ 로 닫는다. 지도의 유형 · 해역 거르기와 관계없이 전국에서 찾는다.
- **안-3 「나. PC 에서는 감춤」** — 안전 탭 왼쪽 메뉴의 ☆ 를 감춘다(`pc_safe.css` §10). 휴대폰 화면과 넣어 둔 즐겨찾기는 그대로다.
- 보류: **C-4** 한 번에 트는 영상 수의 상한 — 사용자 「나중에 정하자」.
- 시험: `test_pc_layout_ui.js` ③-d(검색 → 카메라 2대인 곳이 칸 2개) · ③-e(안전 ☆ 감춤).

## 알려진 한계 · 확인하지 못한 것
- 터치 화면이 달린 노트북에서는 켜지지 않는다(휴대폰과 구별하려는 판정).
- 「CCTV 상황실」은 16칸까지 한꺼번에 트는데 **줄 수 상한이 없다**(임시). 우리 서버가 나르는 것은 옹진 · 제주 · 부산이다 — 상한은 사용자가 2026-12-13 「나중에 정하자」(C-4 보류).
- 특보현황의 기상부이 「지난 3일 관측」 그래프는 `GET /api/buoy-history` 를 읽는다. 서버에 쌓이기 시작하고 3일 뒤에 찬다.
- 실제 기기(사파리 · 파이어폭스 · 터치 노트북)에서의 판정은 크로뮴 흉내로만 봤다.
