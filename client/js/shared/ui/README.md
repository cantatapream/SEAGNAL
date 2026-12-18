# ui  `local_server/js/shared/ui/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `ui_modal.js` | 공통 UI 모달 (기상청 iframe, SEAGNAL 시스템 모달). iframe 모달은 `{ download: { url, name } }` 를 주면 머리줄 ✕ 왼쪽에 「⬇ PDF」 받기 버튼을 둔다(2026-11-19 — 통보문 원문. PC·휴대폰 브라우저 = 내려받기, 앱 = 시스템 브라우저로 넘겨 받기) | `handleKmaLinkClick`, `openKmaIframeModal`, `downloadKmaFile`, `closeKmaIframeModal`, `showSeagnalModal`, `closeSeagnalModal` |
| `pull_refresh.js` | **당겨서 새로고침** — 화면 맨 위에서 손가락으로 아래로 당기면 파란 동그라미 자리가 벌어지고(배경 띠 없음 — 사용자 「로딩 스피너만」), 60px 넘게 당겼다 놓으면 동그라미가 돌며 쓰는 쪽이 준 다시 받기를 부른다(2026-11-22 사용자 「아래로 내려서 당기는 모션이 반영되는 것은 오늘의 뉴스, 공지사항, 그리고 어항 정보」). 옆으로·위로 미는 손짓, 화면을 내려 둔 상태, 팝업이 열린 상태(쓰는 쪽 `enabled`)에서는 움직이지 않는다. 쓰는 곳: 「뉴스·공지·어황」 세 칸(notice_hub.js — 띠 index2.html `#nhub-ptr`). 시험 `test_news_hub_ui` | `PullRefresh.attach` |
| `text_fit.js` | 긴 안내 글의 줄 맞춤 — 다음 줄로 넘어갈 낱말이 2~3글자만 모자라면 그 줄의 글자 간격을 좁혀(한도 0.12em) 한 줄에 넣는다. 숨은 칸은 보이게 될 때, 폭이 바뀌면 다시 맞춘다(ResizeObserver — 맞추기는 다음 그림 차례로 미룬다. 알림 안에서 바로 맞추면 「ResizeObserver loop」 화면 오류가 난다, 2026-12-18). `textFitInfo` 는 지도 「안내」 팝업 문단에 tf-ic(아이콘 문단 — 둘째 줄을 글자 시작점에)·tf-h(굵은 제목) 표시를 달고 맞춘다. 쓰는 곳: 게시판 마크다운 글 보기 칸(promo.js) · 해상 기상 전망(marine_forecast.js) · 안내 팝업(ocean_cctv.js·life_safety.js) · 패치노트 미리보기(build_notice.js). 낱말 중간 줄바꿈 금지(word-break:keep-all)는 각 화면 CSS. ⚠편집기 칸에는 걸지 않는다(낱말마다 span). 규칙 전체: 저장소 NOTICE.md 「줄 정렬」. 시험 `test_text_fit` | `textFit`, `textFitInfo` |
| `map_font.js` | 설정 「글자 크기」를 지도 위에 직접 그리는 글자에도 적용하기 위한 배율(작게 1 · 보통 1.125 · 크게 1.25). 바뀌면 CSS 변수 `--map-font-scale` 과 `fontsizechange` 신호를 낸다. 쓰는 곳: ocean-map 의 지도 글자·말풍선·묶음 간격(아래 절). 시험 `test_map_font` | `MapFont.scale`, `MapFont.px`, `MapFont.font`, `MapFont.set` |
| ↳ `textFitOneLine(el)` | (같은 파일) 짧은 글 한 칸이 좁은 화면에서 두 줄이 되면 글자 간격을 좁혀 한 줄로. 한도(0.12em)를 넘으면 두 줄 그대로. 쓰는 곳: 새 모드 안내 줄 · 사고 통계 칩 |
| `ios_ui.js` | 아이폰·아이패드(사파리 탭·홈 화면 앱)로 접속했을 때만 켜지는 화면 보정 — `<html>` 에 `sg-ios` 표시 → `css/ios_ui.css` 의 둥근 닫기 단추(보이는 30·닿는 44)·손잡이가 걸린다. 머리줄을 끌어내려 닫기, 해양지도 시트가 「전체 메뉴」 밑으로 들어가면 메뉴 감추기, `SeagnalIosUi.safeTop()`(카메라 자리 여백), 입력칸을 누를 때 자동 확대 막기(viewport 에 `maximum-scale=1` — 아이폰·아이패드만). 안드로이드 앱·다른 브라우저는 그대로. 설계·결정·미확인은 `ios_ui.design.md` · 시험 `test_ios_ui.js` |
| `sheet_pull_close.js` | **바텀시트 본문을 아래로 당겨 닫기**(2026-12-15 사용자 「바텀시트 정보 표출이 맨 윗쪽에 위치하고 있다면 그 상태에서 손잡이 외 바텀시트 화면을 아래로 당겨도 바텀시트가 닫히도록」) — 시트 내용이 맨 위일 때 손잡이가 아닌 아무 곳이나 아래로 끌면 시트가 따라 내려오고, 80 넘게 내리고 놓으면 그 시트의 닫기 단추를 대신 누른다(× 와 같은 닫기). 내용을 내려 본 상태·첫 움직임이 위/옆인 손짓·손잡이(원래 코드가 맡음)·밀대·입력칸·그래프·지도·두 손가락·PC 화면(`body.pc-mode`)은 그대로. 아이폰·갤럭시 같다. 대상: 해양종합정보 `#ocean-bottom-sheet` · 사고 통계 `#accident-stats-sheet` · 위험예측 `.rf-sheet`(해양안전·관서 브리핑 지도 창) · 「특보 중 사고 내역」 `.ash-detail`. 뺀 것: 바다낚시류 지점 창 5개(이름만 bottomsheet, 실제는 화면 가운데 창) · 날짜 돌림판(돌리는 손짓과 부딪힌다). 시험 `test_sheet_pull_close` | `SheetPullClose.findSheet`(시험용) |
| `locate_toast.js` | 「내 위치」(GPS) 버튼 진행 토스트 — 「위치정보를 확인하고 있어요」 스피너 → 성공 시 초록 체크 + 「위치정보를 확인했어요」 → fade out / 실패 시 주황 느낌표 + 「위치를 확인하지 못했어요」 두 줄 → fade out (2026-11-18 사용자 확정, 종전 5곳 alert 경고창 대체). **자리**: 놓을 때마다 화면에 떠 있는 버튼·범례를 재서 아래쪽 요소 중 가장 높은 것 바로 위, 옆쪽 버튼 줄이 걸치면 남은 가로 공간 가운데(2026-11-18 사용자 「다른 버튼들이나 인터페이스와 겹치지 않게」). 위치는 콜백으로만 넘기고 서버로 보내지 않는다(`test_guide_tabs` [2b] 가 확인) | `locateWithToast` |
| `wheel_date_picker.js` | 앱의 모든 날짜칸(`<input type="date">`)·날짜시각칸(`datetime-local`)을 누르면 기본 달력 대신 화면 아래에서 올라오는 **휠 선택기**(년·월·일, 날짜시각칸은 시·분까지)를 띄운다(2026-11-18 사용자 요청 「캘린더 방식 → 휠 피커로 년월일 선택」). 칸마다 고치지 않고 문서 전체에서 누름을 가로채므로 새로 만드는 날짜칸도 자동 적용. 값 형식(`YYYY-MM-DD`)·`change` 이벤트는 원래와 같아 각 화면 코드는 그대로. 빼고 싶은 칸은 `data-native-picker` 속성. 원래 readonly·disabled 칸은 건드리지 않음. `min`·`max` 를 넘는 값은 끝으로 맞춤. 시험: `local_server/scripts/test_wheel_date_picker.js` | `WheelDatePicker.open`, `WheelDatePicker.close` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## map_font.js — 설정 「글자 크기」를 지도 위 글자에도 (2026-12-11)

- **사용자 원문**: 「이것 선택에 따라 각 요소들의 텍스트가 커져야 하는데 지도 위에서는 커지지 않는 것 같아. 커지지 않는 요소를 모두 파악하고,
  그 설정에 따라 커지도록. 또한 말풍선 등 인터페이스가 커진 텍스트에 의해 텍스트가 밖으로 튀어나간다던가, … 조석같은 경우 … 텍스트가 켜지면 겹쳐지니,
  그때 클러스터가 텍스트 크기에 맞추어 적절하게 적용되어야」 · 기준 「2안이 좋겠어.」 · 범위 「해양종합정보 먼저」 · 즐겨찾기 말풍선 「묶어」 ·
  「말풍선 좌우가 여백이 좀 남는데 여백을 반으로 줄이면 좀 여유가 있지 않을까 ?」
- **왜 안 커졌나**: 설정은 `<html>` 의 font-size 하나만 바꾼다(`core/app_init.js` FontSizeManager). 화면 글자는 rem 이라 따라오지만,
  지도에 직접 그리는 글자는 `'bold 12px …'` 처럼 숫자가 박혀 있고 그 값을 읽는 지도 코드가 없었다. 설정을 저장해도 지도는 다시 그려지지 않았다.
- **방법**: `MapFont` 가 배율 하나를 들고 있다(`scale()` · `px(n)` · `font('bold 12px …')`). `FontSizeManager.apply()` 가 `MapFont.set(최종 글자 ÷ 「작게」 글자)` 를 부른다.
  배율이 달라지면 `<html style="--map-font-scale:…">` 을 고치고 `window` 에 `fontsizechange` 를 낸다 — 지도 모듈이 받아 바로 다시 그린다.
- **기준(2안)**: 지금까지의 지도 글자 크기 = 「작게」(1). 「보통」·「크게」는 화면 글자와 같은 비율(폭 431 이상 1.125·1.25, 좁은 화면은 조금 더 큼).
  기본값이 「보통」이라, 설정을 건드린 적 없는 사용자도 지도 글자가 약 12% 커진다.
- **같이 커지는 것**(해양종합정보):
  | 요소 | 파일 | 같이 바꾼 길이 |
  |---|---|---|
  | 조석 말풍선(구역·지점·묶음·즐겨찾기) | `ocean-map/layers/tide_points_layer.js` | 높이·좌우 여백(절반 4.5)·묶는 간격 `GROUP_PX`(88×34 × 배율) |
  | CCTV 말풍선(묶음·하나·즐겨찾기·안 나옴) | `ocean-map/cctv/ocean_cctv.js` | 높이·카메라 그림·묶는 간격 `CCTV_GROUP_PX`(120×40 × 배율)·이름 줄임 폭 |
  | 위치 즐겨찾기 ★·이름 | 같은 파일 | 이름을 띄우는 높이 |
  | 부이·관측소 이름 | `ocean-map/observation/ocean_buoy.js`(·`map/ocean_markers.js`) | 띄우는 높이·솎아내는 칸(`cellPx` × 배율) |
  | 특보구역 이름·연안바다/평수구역 이름·격상/격하 세모 | `ocean-map/warnings/ocean_warn_zone.js` · `ocean_warn_active3.js` | 먼바다 이름표가 들어가는지 재는 폭·세모 자리 |
  | 가시거리 숫자 · 해구 번호 · 검색 위치 라벨 · 「내 위치」 | `ocean_warn_vsby.js` · `map/ocean_map.js` | 라벨 높이 |
  | 풍속·파고 선 위 숫자 · 유향·유속 숫자 | `map/ocean_overlay_labels.js` | 알약 높이·라벨 사이 간격·화살표 |
  | 특보 팝업 · 태풍 말풍선(작게/보통) · 조석 시트·월별 물때 창 | `index2.html` · `layers/tide_points_layer.css` | CSS `calc(Npx * var(--map-font-scale, 1))` |
  | 태풍 경로 점 안 숫자 | `typhoon/ocean_typhoon.js` | 원 반지름(그릴 때의 크기) |
- **즐겨찾기 말풍선**: 조석 ★·CCTV ★ 는 일반 묶음에는 들지 않고 언제나 보이되, ★ 끼리 겹칠 만큼 가까우면 ★ 묶음(「★ ○○ 등 N개소」·노란 「○○ 외 N」)으로 묶인다.
  누르면 풀리는 쪽으로 확대. 가장 가까운 확대(조석 14.5 이상 · CCTV 15)에서는 하나씩.
- **조석 묶는 간격을 88 로 정한 근거**(2026-12-11 실측 — 지도 화면 30장, 화면 안 말풍선 몸통끼리 겹치는 쌍 / 말풍선 수, 작게·보통·크게):
  종전(92·여백 9·글자 고정) 37/416 → 83: 40/441 · 40/397 · 31/347 → **88: 34/433 · 35/384 · 24/337** → 92: 30/416 · 28/376 · 24/331.
- **일부러 안 키운 것**: 조석 시트의 출처 뱃지(`.tp-badge`)·조차 막대 아래 작은 글(`.tp-gauge-sub`) — 자리가 좁아 키우면 폭 360 에서 줄이 바뀐다(찍어서 확인).
  태풍 패널(`index2.html` 의 `.tphn-*` 중 말풍선 밖) · 「특보 ON/OFF」 등 지도 버튼(큰 글자 모드 전용 모양이 따로 있다).
- **아직 안 한 것**: 해양생활(낚시·서핑·해수욕·스쿠버·갯벌…)·안전 지도의 이름표 — 사용자 「해양종합정보 먼저」.
  설정을 바꾸는 순간 이미 떠 있던 검색 위치 라벨·태풍 경로 점은 다음에 다시 그릴 때 새 크기가 된다.
- **시험**: `local_server/scripts/test_map_font.js`(SUITES 등록) · 함께 고친 시험 `test_tide_points_layer.js`(⑥-2) · `test_cctv_favcluster.js`(②③) · `test_zone_split.js`.
