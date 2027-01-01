# SEAGNAL 설계도면 (ARCHITECTURE)

> 이 문서 하나로 앱의 전체 구조·중점 원칙·각 파일의 특징을 파악할 수 있습니다.
> 자동 생성: `node scripts/refactor/gen_architecture.js > ARCHITECTURE.md` (구조 변경 시 재생성)
> 마지막 생성 기준: 프론트 JS 184개 · 코드 추가·수정 규칙은 `DEVELOPMENT_GUIDE.md` 참고.

---

## 1. 이 앱은 무엇인가

SEAGNAL(바다날씨)은 해양 기상특보·해양종합정보·해양생활·공지를 제공하는
**하이브리드 모바일 앱**(Capacitor + 웹)입니다. 하단 4개 메인탭으로 구성됩니다:
특보정보 · 해양종합정보 · 해양안전생활 · 뉴스·공지·어황.

## 2. 설계 중점 사항 (5원칙)

1. **3분리**: `client/`(브라우저 — 정적 서빙 루트) · `local_server/`(Node 서버 전용) ·
   `android/`(네이티브 셸 — 저장소에 `ios/` 폴더는 없음). ※ STEP 7 완료 — 서버 코드는 더 이상 정적 서빙되지 않음.
2. **client 3계층**: `core/`(구동) · `shared/`(공용) · `features/`(기능).
   판단 — 없으면 앱이 안 뜨면 core, 여럿이 쓰면 shared, 하나의 기능이면 features.
3. **기능 폴더 = 자기완결 단위**: 코드 + README + (필요 시) guide/design 콜로케이션.
4. **문서 3종**: `README.md`(개요) · `<파일>.guide.md`(설명서) · `<주제>.design.md`(설계배경).
5. **주석 표준**: 파일 헤더(역할 + [연계] 4종 + 로드순서) + 함수 주석(설명+예시+연계).

## 3. 전체 구조 도면 (프론트 js/)

```
client/js/
├── admin/  ← ⚡ 관리자 센터
│   ├── admin_api_keys.js
│   ├── admin_bulletin_ai.js
│   ├── admin_bulletin_decide.js
│   ├── admin_bulletin_watch.js
│   ├── admin_chat.js
│   ├── admin_claude_relay.js
│   ├── admin_collect.js
│   ├── admin_data_status.js
│   ├── admin_light_entry.js
│   ├── admin_location_status.js
│   ├── admin_news_hub.js
│   ├── admin_report.js
│   ├── admin_station_briefing.js
│   ├── admin_stats_insight.js
│   ├── admin_subscriber_view.js
│   ├── admin_survey.js
│   ├── admin_tide_year.js
│   ├── admin_trigger.js
│   ├── admin_zone_editor.js
│   ├── admin.js
│   ├── cctv7.js
│   └── pagination_helper.js
├── ai-chat/  ← ⚡ AI 챗봇(해양법령)
│   └── ai_chat.js
├── assistant/  ← ⚡ AI 비서
│   └── assistant_deeplink.js
├── core/  ← 앱 구동(부트스트랩·설정·네이티브 브리지)
│   ├── app_init.js
│   ├── backbutton.js
│   ├── config.js
│   ├── index2_patch.js
│   └── zone_split.js
├── engagement/  ← ⚡ 제보·설문
│   ├── report_user.js
│   └── survey_user.js
├── error-report/
│   └── screen_error_report.js
├── forecast/  ← [탭1] 특보정보
│   ├── alerts/
│   │   ├── alert_history.js
│   │   ├── data.js
│   │   ├── escalation.js
│   │   ├── marine.js
│   │   ├── prelim_lapsed.js
│   │   ├── render_coastal.js
│   │   ├── render.js
│   │   ├── warning_delay.js
│   │   └── zone_avg.js
│   ├── main-accordion/
│   │   └── main_accordion_solo.js
│   ├── marine-chart/
│   │   ├── marine_chart1.js
│   │   ├── marine_chart2.js
│   │   ├── marine_chart3.js
│   │   ├── marine_chart4.js
│   │   └── marine_chart5.js
│   ├── outlook/
│   │   ├── forecast.js
│   │   ├── marine_forecast.js
│   │   └── windy.js
│   └── station-briefing/
│       ├── station_briefing_basis.js
│       ├── station_briefing_picker.js
│       ├── station_briefing_render.js
│       ├── station_briefing_riskmap.js
│       └── station_briefing.js
├── location-alert/  ← ⚡ 위치기반 경보
│   ├── location_alert_background.js
│   ├── location_alert_core.js
│   ├── location_alert_runtime.js
│   └── location_alert_ui.js
├── marine-life/  ← [탭3] 해양안전생활
│   ├── fishing/
│   │   └── fishing.js
│   ├── mudflat/
│   │   └── mudflat.js
│   ├── ripcurrent/
│   │   └── ripcurrent.js
│   ├── risk-forecast/
│   │   ├── risk_api.js
│   │   ├── risk_basis_content.js
│   │   ├── risk_basis.js
│   │   ├── risk_forecast.js
│   │   ├── risk_format.js
│   │   ├── risk_map_layer.js
│   │   ├── risk_marine.js
│   │   ├── risk_sheet.js
│   │   └── risk_slider.js
│   ├── safety/
│   │   ├── access_control.js
│   │   ├── accident_geocode_review_person.js
│   │   ├── accident_geocode_review.js
│   │   ├── accident_info.js
│   │   ├── ban_zone.js
│   │   ├── fishing_ban.js
│   │   ├── hazard_rocks.js
│   │   ├── life_safety.js
│   │   ├── navigational_warning.js
│   │   ├── seaway.js
│   │   └── vts_zone.js
│   ├── scuba/
│   │   └── scuba.js
│   ├── sea-parting/
│   │   └── sea_parting.js
│   ├── surfing/
│   │   ├── surfing1.js
│   │   ├── surfing2.js
│   │   ├── surfing3.js
│   │   ├── surfing4.js
│   │   └── surfing5.js
│   ├── swell/
│   │   └── swell.js
│   └── swimming/
│       └── swimming.js
├── notice/  ← [탭4] 뉴스·공지·어황
│   ├── board/
│   │   ├── image_compress.js
│   │   ├── markdown_import.js
│   │   └── promo.js
│   ├── comments/
│   │   ├── promo_comment1.js
│   │   ├── promo_comment2.js
│   │   ├── promo_comment3.js
│   │   ├── promo_comment4.js
│   │   └── promo_comment5.js
│   ├── fishcond/
│   │   └── fishcond.js
│   ├── hub/
│   │   └── notice_hub.js
│   └── news/
│       └── news.js
├── ocean-map/  ← [탭2] 해양종합정보
│   ├── bottom-sheet/
│   │   ├── ocean_bottom_sheet_vsby.js
│   │   ├── ocean_bottom_sheet_weather.js
│   │   ├── ocean_bottom_sheet1.js
│   │   ├── ocean_bottom_sheet2.js
│   │   ├── ocean_bottom_sheet3.js
│   │   ├── ocean_bottom_sheet4.js
│   │   ├── ocean_bottom_sheet5.js
│   │   └── ocean_sheet_timeline.js
│   ├── cctv/
│   │   ├── cctv1.js
│   │   ├── cctv4.js
│   │   └── ocean_cctv.js
│   ├── coastal-risk/
│   │   └── mock/
│   ├── layers/
│   │   ├── fav_weather.js
│   │   ├── shrt_forecast_layer.js
│   │   ├── tide_field.js
│   │   ├── tide_points_layer.js
│   │   └── vsby_forecast_layer.js
│   ├── map/
│   │   ├── ocean_map.js
│   │   ├── ocean_markers.js
│   │   ├── ocean_northup.js
│   │   ├── ocean_overlay_labels.js
│   │   └── ocean_overlay.js
│   ├── menu/
│   │   └── ocean_menu.js
│   ├── observation/
│   │   └── ocean_buoy.js
│   ├── timeline/
│   │   └── ocean_timeline.js
│   └── warnings/
│       ├── ocean_warn_active1.js
│       ├── ocean_warn_active2.js
│       ├── ocean_warn_active3.js
│       ├── ocean_warn_active4.js
│       ├── ocean_warn_active5.js
│       ├── ocean_warn_gale.js
│       ├── ocean_warn_vsby.js
│       └── ocean_warn_zone.js
├── onboarding/
│   ├── tutorial_core.js
│   ├── tutorial_steps.js
│   ├── tutorial_zone.js
│   └── zone_setup.js
├── pc-layout/
│   ├── pc_acc.js
│   ├── pc_alert_map.js
│   ├── pc_cctv.js
│   ├── pc_home_data.js
│   ├── pc_home_typhoon.js
│   ├── pc_home.js
│   ├── pc_layout.js
│   ├── pc_life.js
│   ├── pc_map.js
│   ├── pc_news.js
│   ├── pc_place.js
│   ├── pc_safe.js
│   ├── pc_search.js
│   ├── pc_shell.js
│   ├── pc_spot_list.js
│   ├── pc_warn_overlay.js
│   └── pc_warn.js
├── push/  ← ⚡ 푸시 알림
│   ├── alert_push.js
│   ├── push_open.js
│   ├── push_tap_report.js
│   ├── web_push_general.js
│   └── web_push.js
├── settings/  ← ⚡ 설정
│   ├── settings.js
│   └── zone_guide.js
├── shared/  ← 공용 재료(유틸·UI·데이터)
│   ├── ui/
│   │   ├── ios_ui.js
│   │   ├── locate_toast.js
│   │   ├── map_font.js
│   │   ├── pull_refresh.js
│   │   ├── screen_transitions.js
│   │   ├── sheet_pull_close.js
│   │   ├── text_fit.js
│   │   ├── ui_modal.js
│   │   └── wheel_date_picker.js
│   └── utils/
│       ├── accident_codes.js
│       ├── app_events.js
│       ├── mappings.js
│       ├── usage_keys.js
│       └── utils.js
├── splash/
│   └── splash_water.js
├── typhoon/  ← ⚡ 태풍
│   ├── location_alert_typhoon_runtime.js
│   └── ocean_typhoon.js
└── warn-widget/
    ├── warn_widget_boot.js
    ├── warn_widget_map.js
    ├── warn_widget_run.js
    ├── warn_widget_sync.js
    └── warn_widget_zone.js
```

## 4. 전체 파일 인덱스

> "역할" 문구는 각 파일 헤더의 `역할:` 첫 줄과 동일 — 코드와 도면이 어긋나면 check_headers 가 잡음.

### `client/js/admin/`

| 파일 | 역할 |
|------|------|
| `admin.js` | 통합 관리자 시스템 (인증, 대시보드, 특보 관리) |
| `admin_api_keys.js` | 관리자 센터 「API 설정」 탭 — 세 칸(만료일 · 호출 횟수 · 키 관리)으로 나눠 보인다. |
| `admin_bulletin_ai.js` | 통합관리자 → AI 탭 → 하위 탭 「AI 모델 설정」(2026-11-16 이름 바꿈 — 종전 「AI 특보 분석」). |
| `admin_bulletin_decide.js` | 관리자 → 특보 관리 → 「통보문 관찰」 탭 맨 위의 「⚠ 관리자 확인 필요」 카드 목록과 건 화면(아래에서 올라오는 창). |
| `admin_bulletin_watch.js` | 관리자 → 특보 관리 → 「통보문 관찰」 탭. 방재기상플랫폼 통보문 관련 기능을 한곳에 모은다. |
| `admin_chat.js` | 관리자 센터 → 제보·신고 → 「관리자와 대화」 탭. 사용자와 1:1 대화 목록과 대화방(읽기·답장·사진·종료·차단). |
| `admin_claude_relay.js` | 관리자 센터 「클로드」 탭 — 클로드 앱에 들어가지 않고 여기서 ① 클라우드 Claude 세션에 글을 보내고 답을 받고(대화방 |
| `admin_collect.js` | 특보 수집 테스트, 결과 팝업, 방문자 통계 차트 |
| `admin_data_status.js` | 관리자 → 점검 → 「데이터 수집현황」 화면(수집 목록·현재 원천 상태·오류·복구 이력) |
| `admin_light_entry.js` | 관리자 센터 「가벼운 입구」(/admin.html)의 시작 파일. 이 화면에는 지도·특보 화면이 없고 관리자 센터가 쓰는 파일 |
| `admin_location_status.js` | 관리자 센터 "위치 기반" 탭 — ①설정 화면 「위치 기반 기상 정보 제공」을 누구에게 보일지 고르는 버튼 3개 |
| `admin_news_hub.js` | 통합관리자 → 게시판 관리 → 「어황정보」·「오늘의 뉴스」 칸(2026-11-21 시안 8-2·8-3). |
| `admin_report.js` | 관리자 제보·신고 탭(하위탭 [관리자와 대화]·[댓글 신고]) + 사용자 차단 창 + 차단 관리 탭 |
| `admin_station_briefing.js` | 통합관리자 → AI 탭 → 하위 탭 「AI 브리핑」(설계서 §11.6 결정 16·17 · 화면 정리 §11.10.50) — 연 |
| `admin_stats_insight.js` | 관리자 「종합 통계」의 새 짜임 — 위쪽 주제 탭 6개(요약 · 이용자 · 이용 패턴 · 특보 반응 · 기능 · 직군)를 그리 |
| `admin_subscriber_view.js` | 관리자 「구독 현황」 화면의 **계산만** 한다 — 구독자 수를 합계 / ANDROID(설치 앱) / iOS(아이폰·아이패드  |
| `admin_survey.js` | 통합 관리자 센터 - 설문조사 탭 UI (생성/현황/결과분석/이력관리) |
| `admin_tide_year.js` | 관리자 센터 「조석」 탭 — 다음 해 조석 1년치 수집 진행 게이지(앱을 껐다 켜도 서버가 기억한 진행 그대로)와 |
| `admin_trigger.js` | 관리자 트리거(15회 클릭), 공지/점검/오류 팝업 |
| `admin_zone_editor.js` | 출입통제구역(access_control_zones.json) 폴리곤 점 편집기 — 독립 페이지 |
| `cctv7.js` | 마커 좌표가 잘못된 경우 지도 상에서 직접 위치를 교정합니다. |
| `pagination_helper.js` | 관리자 리스트 화면용 공용 페이지네이션 UI helper |

### `client/js/ai-chat/`

| 파일 | 역할 |
|------|------|
| `ai_chat.js` | 해양법령 챗봇 인앱 모듈. 두 갈래로 나뉜다. |

### `client/js/assistant/`

| 파일 | 역할 |
|------|------|
| `assistant_deeplink.js` | 알림을 눌러 들어온 주소(?assistant=ocean&layer=…)를 읽어 해양종합정보 화면의 |

### `client/js/core/`

| 파일 | 역할 |
|------|------|
| `app_init.js` | 앱 초기화, 시간 표시, 폰트 크기, 헤더 새로고침, 방문자 카운터 |
| `backbutton.js` | 하드웨어 뒤로가기 버튼 처리 + 팝업 스택 관리 |
| `config.js` | 전역 설정(CONFIG), 해역 상수, 윈디 매핑, 해역 분류 체계 |
| `index2_patch.js` | 1. 하단 탭 바 구조에 맞춰 탭 그룹 매핑 데이터를 오버라이드 |
| `zone_split.js` | 기상청 해상 특보구역 개편을 화면에 반영한다(늘 적용). |

### `client/js/engagement/`

| 파일 | 역할 |
|------|------|
| `report_user.js` | 「관리자와 대화」 사용자 화면 — 관리자와 1:1 로 글·사진을 주고받는 대화방(옛 「제보」를 대신, 2026-12-08). |
| `survey_user.js` | 사용자 설문조사 팝업 (앱 접속 시 자동 표시, 완료 시 재표시 방지) |

### `client/js/error-report/`

| 파일 | 역할 |
|------|------|
| `screen_error_report.js` | 화면에서 자바스크립트 오류가 나면 서버에 한 줄로 알린다(세기만 — 화면은 아무것도 바뀌지 않는다). |

### `client/js/forecast/alerts/`

| 파일 | 역할 |
|------|------|
| `alert_history.js` | 특보 히스토리 팝업 모달 (해역별 통보문 이력 조회) |
| `data.js` | 데이터 수집(fetchAllData), 부이 데이터, API 상태 관리 |
| `escalation.js` | 「격상 가능성」 표시 — 기상청이 「풍랑경보로 변경될 가능성」「태풍특보로 변경될 가능성」이 있다고 알린 특보구역의 카드에 |
| `marine.js` | 해구별 기상정보 모달, 해양 차트 렌더링 |
| `prelim_lapsed.js` | 「예고시간 지남」 회색 카드 — 예비특보가 예고한 시간까지 특보로 발표되지도, 취소되지도 않은 해역을 |
| `render.js` | 메인 UI 렌더링 (renderApp, createAlertElement) |
| `render_coastal.js` | 연안 구역 렌더링, 부이 데이터 표시, 로딩/시간 업데이트 |
| `warning_delay.js` | 서버가 특보를 10분 넘게 확인하지 못하면 「17:02 기준 · 특보 확인이 늦어지고 있습니다」 안내 띠를 보인다. |
| `zone_avg.js` | 특보구역별로 매핑된 대해구의 3시간 예보 wh/ws 평균을 계산해 노란 점선 박스 생성 |

### `client/js/forecast/main-accordion/`

| 파일 | 역할 |
|------|------|
| `main_accordion_solo.js` | 특보정보 탭의 큰 아코디언 4개(기상청 해상 기상 전망 · AI 연안 안전 브리핑 · 해역별 특보현황 · 해역별 기상현황)가 |

### `client/js/forecast/marine-chart/`

| 파일 | 역할 |
|------|------|
| `marine_chart1.js` | 해상일기도(KMA 날씨누리) — 카탈로그/상태/DOM 바인딩/드롭다운 |
| `marine_chart2.js` | 해상일기도 — 데이터 fetch / 이미지 render / 시간 점프 / 재생 컨트롤 |
| `marine_chart3.js` | 해상일기도 — 전체화면 진입/종료 (SEAGNAL 통합 PopupStack 패턴) |
| `marine_chart4.js` | 해상일기도 — 전체화면 컨트롤 자동 페이드 (동영상 플레이어 패턴) |
| `marine_chart5.js` | 해상일기도 — 전체화면 제스처 (핀치줌·팬·탭 토글) |

### `client/js/forecast/outlook/`

| 파일 | 역할 |
|------|------|
| `forecast.js` | 해상예보 테이블, 정보 팝업(해구별/특보/조석) |
| `marine_forecast.js` | 기상청 해상 기상 전망 데이터 로드 및 렌더링 |
| `windy.js` | Windy 팝업, 상태 카드 시스템 |

### `client/js/forecast/station-briefing/`

| 파일 | 역할 |
|------|------|
| `station_briefing.js` | 해양예보 탭 「🔭 기상청 해상 기상 전망」 바로 아래의 「HH:MM AI 연안 안전 브리핑」 아코디언(설계서 §11.1~§1 |
| `station_briefing_basis.js` | 「연안 안전 브리핑」(종전 「활동지점 안전 브리핑」 — 2026-10-17 §11.10.4)의 [기준 상세] 문안 — 브리핑이 |
| `station_briefing_picker.js` | 「연안 안전 브리핑 지역 설정」(종전 「활동지점(파출소 관할) 설정」) 화면의 관할 고르기 칸 — 탭 두 개(사용자 2026- |
| `station_briefing_render.js` | 「연안 안전 브리핑」(종전 「활동지점 안전 브리핑」) 본문을 그린다 — 서버가 만든 브리핑(총평과 권고 = 서버 결론 + 연안 |
| `station_briefing_riskmap.js` | 연안 안전 브리핑의 지도(팝업·근거 펼침)에 위험예측 화면과 같은 배경 — 위성지도 위 해상 칸 색·선박 수(혼잡도) / 위험 |

### `client/js/location-alert/`

| 파일 | 역할 |
|------|------|
| `location_alert_background.js` | 위치기반 특보: 이벤트 기반 위치 수집 (② 단계) |
| `location_alert_core.js` | 위치 기반 해상특보 안전 경보: 순수 지오/문구 계산 로직 (외부 의존 없음) |
| `location_alert_runtime.js` | 위치기반 특보: 깨우는 신호 처리·경고 표시 (② 단계) |
| `location_alert_ui.js` | 위치 기반 기상 정보 제공: 동의·활성 UI (③ 단계) |

### `client/js/marine-life/fishing/`

| 파일 | 역할 |
|------|------|
| `fishing.js` | 바다낚시 지수 프론트엔드 전체 로직 |

### `client/js/marine-life/mudflat/`

| 파일 | 역할 |
|------|------|
| `mudflat.js` | 갯벌체험 지수 프론트엔드 전체 로직 (지도형 — 바다낚시/스킨스쿠버 방식) |

### `client/js/marine-life/ripcurrent/`

| 파일 | 역할 |
|------|------|
| `ripcurrent.js` | 이안류 지수 프론트엔드 전체 로직 (지도형 — 스킨스쿠버 방식) |

### `client/js/marine-life/risk-forecast/`

| 파일 | 역할 |
|------|------|
| `risk_api.js` | 위험예측 API의 응답을 제한 시간 안에 받고 입력 시각별로 캐시한다. |
| `risk_basis.js` | 확정된 기준 상세 문안을 대화창으로 열고 휴대폰 뒤로가기·원본 PDF 다운로드를 연결한다. |
| `risk_basis_content.js` | 공식 선박 예보와 연안 분석의 기준 문안을 보관한다. 동적인 API 데이터는 이 문자열에 섞지 않는다. |
| `risk_forecast.js` | 해상 지도 [위험 예측](공식 사고예보)·[혼잡도](지금 밀집도·미래 혼잡예보) 두 칸 선택을 단일 격자 지도와 상세와 연안· |
| `risk_format.js` | 서버가 계산한 점수·배수를 글자와 표시색으로 바꾼다. 점수 판정은 하지 않는다. |
| `risk_map_layer.js` | 해상은 단일 GR4의 연속 면색·확대 척수와 선택 경계로, 연안은 기존 분석으로 표시한다. |
| `risk_marine.js` | 해상 지점 시트 본문(위 카드 위험 예측·밀집도/혼잡도, 지난 2주간 선박교통량 그래프, 이 해역 과거 선박사고 도넛·팝업, |
| `risk_sheet.js` | 해역 종합·공식 예보·해구 기상·선박사고 이력과 연안 분석을 구별하고 연안 합계 배수의 계산 과정을 설명한다. |
| `risk_slider.js` | 서버 KST 시간축 배열을 기존 해양종합정보 슬라이더 모양으로 표시한다. |

### `client/js/marine-life/safety/`

| 파일 | 역할 |
|------|------|
| `access_control.js` | 해양안전 지도에 "출입통제" 토글 버튼을 얹어, 연안사고 예방에 관한 |
| `accident_geocode_review.js` | 사고정보(선박·해경) 지오코딩 대조 검수 화면. 위치텍스트("OO 동방 5마일")가 |
| `accident_geocode_review_person.js` | 인명사고 카카오맵 지오코딩 대조 검수 화면. 위치텍스트("OO 동방 5마일", |
| `accident_info.js` | 해양안전 지도에 "사고정보" 버튼을 얹는다. 클릭하면 왼쪽으로 선박(해경)· |
| `ban_zone.js` | "금지구역" 버튼 하나로 출입통제구역과 낚시금지구역을 함께 켜고 끈다. |
| `fishing_ban.js` | 해양안전 지도에 "낚시금지" 토글 버튼을 얹어, 낚시 관리 및 육성법 |
| `hazard_rocks.js` | 해양안전 지도에 "위험지형" 버튼 하나를 얹어, 항상 드러난 바위(노출암·갯바위)와 |
| `life_safety.js` | "해양안전생활" 화면 — 하단 메인 탭 4개 중 세 번째 정식 탭이다(2026-09-10 사용자 확정. |
| `navigational_warning.js` | 해양안전 지도에 "항행경보" 토글 버튼을 얹어, 선택한 날짜에 발효 중인 항행경보 |
| `seaway.js` | 해양안전 지도에 "항로·해역" 토글 버튼을 얹어, 선박의 입항 및 출항 등에 관한 |
| `vts_zone.js` | 해양안전 지도에 "관제구역" 토글 버튼을 얹어, 해양경찰청이 공고한 |

### `client/js/marine-life/scuba/`

| 파일 | 역할 |
|------|------|
| `scuba.js` | 스킨스쿠버 지수 프론트엔드 전체 로직 |

### `client/js/marine-life/sea-parting/`

| 파일 | 역할 |
|------|------|
| `sea_parting.js` | 바다갈라짐(썰물 때 바닷길이 열리는 명소)의 갈라짐 시간표를 보여준다. |

### `client/js/marine-life/surfing/`

| 파일 | 역할 |
|------|------|
| `surfing1.js` | 서핑지수 프론트엔드 - 기본 구조 / 상태 / 지도 초기화 / 데이터 로드 / 유틸함수 |
| `surfing2.js` | 서핑지수 프론트엔드 - 마커 렌더링 / 범례 / "서핑지수란?" 버튼+팝업 |
| `surfing3.js` | 서핑지수 프론트엔드 - 팝업 열기/닫기 + 이벤트 바인딩 + 날짜 네비게이션 |
| `surfing4.js` | 서핑지수 프론트엔드 - 팝업 콘텐츠 렌더링 (서핑지수 테이블 + 상세정보) |
| `surfing5.js` | 서핑지수 프론트엔드 - 해상특보 맵 구축 + 해상특보 HTML 생성 |

### `client/js/marine-life/swell/`

| 파일 | 역할 |
|------|------|
| `swell.js` | 해양생활 "너울" 탭 — 해안선을 소해구별 너울 위험등급 색으로 칠해 보여준다. |

### `client/js/marine-life/swimming/`

| 파일 | 역할 |
|------|------|
| `swimming.js` | 해수욕 지수 프론트엔드 전체 로직 (스킨스쿠버와 동일한 지도형) |

### `client/js/notice/board/`

| 파일 | 역할 |
|------|------|
| `image_compress.js` | 관리자 게시글 에디터(Quill) 의 이미지 자동 압축 유틸리티 |
| `markdown_import.js` | 공지 게시판 관리자 글쓰기 — 마크다운(.md) 파일 내용을 게시글 본문(HTML)으로 바꾼다. |
| `promo.js` | 홍보 게시판 (렌더링, 검색, 파일첨부, 관리자 편집) |

### `client/js/notice/comments/`

| 파일 | 역할 |
|------|------|
| `promo_comment1.js` | 게시글 댓글 시스템 - 공통 유틸리티 (닉네임, 기기ID, 헬퍼) |
| `promo_comment2.js` | 게시글 댓글 시스템 - 댓글 렌더링 (화면 표시) |
| `promo_comment3.js` | 게시글 댓글 시스템 - 댓글 등록/수정/삭제 (사용자 액션) |
| `promo_comment4.js` | 게시글 댓글 시스템 - 답글 입력 및 관리자 전용 기능 (원문 보기) |
| `promo_comment5.js` | 게시글 댓글 시스템 - 댓글 섹션 초기화 진입점 및 새로고침 |

### `client/js/notice/fishcond/`

| 파일 | 역할 |
|------|------|
| `fishcond.js` | 「뉴스·공지·어황」 탭의 어황정보 화면 — 국립수산과학원 어황정보 글 목록(공지사항과 같은 모양, 시안 7-1 A)과 |

### `client/js/notice/hub/`

| 파일 | 역할 |
|------|------|
| `notice_hub.js` | 「뉴스·공지·어황」 탭의 안쪽 탭 3칸(오늘의 뉴스 · 공지사항 · 어황정보)을 바꾸고, 하단 탭을 누를 때 어느 칸부터 보일 |

### `client/js/notice/news/`

| 파일 | 역할 |
|------|------|
| `news.js` | 「뉴스·공지·어황」 탭의 오늘의 뉴스 화면 — 날짜줄(◀ 날짜 ▶ [오늘] … [달력]), 「최종 업데이트」, 뉴스 카드 목록 |

### `client/js/ocean-map/bottom-sheet/`

| 파일 | 역할 |
|------|------|
| `ocean_bottom_sheet1.js` | 해양종합정보 바텀시트 — 코어/네임스페이스/진입점/공용 유틸 |
| `ocean_bottom_sheet2.js` | 바텀시트 헤더 — 날짜 네비게이션 + 음력 표시 + 📍 토글 + ✕ 닫기 |
| `ocean_bottom_sheet3.js` | 바텀시트 조석 카드 — TideBED 폴링 + 3모드 렌더링(loading/error/detail) |
| `ocean_bottom_sheet4.js` | 동해 북부(36°N+128°E+) IDW 보간 + 천문 카드 (SunCalc) |
| `ocean_bottom_sheet5.js` | 7개 일반 카드 + 전체 오케스트레이터 |
| `ocean_bottom_sheet_vsby.js` | 클릭한 해점(lat/lon)이 속한 '소해구'의 래스터 시정 시계열을 받아, |
| `ocean_bottom_sheet_weather.js` | 바텀시트 천기 카드 — 클릭한 해점의 KMA 단기예보 6 카테고리 종합 표시 |
| `ocean_sheet_timeline.js` | 해양종합정보 바텀시트 내부의 시간 이동 슬라이더 |

### `client/js/ocean-map/cctv/`

| 파일 | 역할 |
|------|------|
| `cctv1.js` | CCTV 제공기관(KBS, 거제시, 추후 지자체·중앙부처)을 키로 구분하여 |
| `cctv4.js` | 1. 지도 마커 클릭 이벤트를 처리합니다. |
| `ocean_cctv.js` | index2 (종합기상 > 해양종합) 에서 CCTV 기능을 oceanMap 위에 통합하는 모듈. |

### `client/js/ocean-map/layers/`

| 파일 | 역할 |
|------|------|
| `fav_weather.js` | 즐겨찾기한 위치(★) 위에 파고·풍향·풍속 예보를 이름과 함께 반투명 말풍선으로 보여 준다. |
| `shrt_forecast_layer.js` | KMA 단기예보 (천기 — 강수확률/강수량/적설/하늘상태/강수형태) 오버레이 + |
| `tide_field.js` | "서해·남해 물빠짐(갯벌 노출) 예측" 프론트 레이어 (Phase 3) |
| `tide_points_layer.js` | 해양종합정보 [전체 메뉴] > 해양기상정보 > 「조석」 스위치. |
| `vsby_forecast_layer.js` | KMA RDPS 시정예측 (visibility, 안개) PNG raster 오버레이 + |

### `client/js/ocean-map/map/`

| 파일 | 역할 |
|------|------|
| `ocean_map.js` | 해양종합정보 지도 초기화 + 베이스맵 전환 + 기본 인터랙션 |
| `ocean_markers.js` | 해양종합정보 조석 표준항 마커 + 클릭 처리 |
| `ocean_northup.js` | 해양종합정보 지도의 "진북(North Up)" 회전 컨트롤 |
| `ocean_overlay.js` | 해양현황 캔버스 오버레이 (해류/바람/파고 색상 + 파티클 애니메이션) |
| `ocean_overlay_labels.js` | 해양종합정보 색칠 지도 위에 "그 자리 값"을 글자로 얹는 그리기 도구. |

### `client/js/ocean-map/menu/`

| 파일 | 역할 |
|------|------|
| `ocean_menu.js` | 해양종합정보의 「새 모드」 — 지도 오른쪽 버튼 줄 대신 [메뉴] 버튼 하나와 |

### `client/js/ocean-map/observation/`

| 파일 | 역할 |
|------|------|
| `ocean_buoy.js` | 해양종합 지도 – 기상부이 + 주요지명 격자 샘플링 레이어 (INDEX2 전용) |

### `client/js/ocean-map/timeline/`

| 파일 | 역할 |
|------|------|
| `ocean_timeline.js` | 해양현황 타임라인 슬라이더 (72시간 예측) |

### `client/js/ocean-map/warnings/`

| 파일 | 역할 |
|------|------|
| `ocean_warn_active1.js` | 해양종합정보 지도 위에 "현재 활성/다가오는 특보"를 색칠하고, |
| `ocean_warn_active2.js` | appState.alerts 배열을 부모 zoneName 단위로 묶어 "활성 맵(activeMap)" |
| `ocean_warn_active3.js` | OceanWarnZone.setActiveStyler 에 등록할 스타일 함수 구현. |
| `ocean_warn_active4.js` | 우측 컨트롤 스택의 "🚨 ON/OFF" 토글 버튼을 바인딩하고, |
| `ocean_warn_active5.js` | 부모 zone 클릭 시 어두운 남색 정보 박스 표출, 외부 클릭 자동 close, |
| `ocean_warn_gale.js` | 해양종합정보 지도의 「특보 현황」 색칠에 **육지 바닷가 구역 82곳의 강풍특보(초록)와 태풍특보(바다 태풍과 같은 빨강)** |
| `ocean_warn_vsby.js` | 해역별 특보 현황 아코디언의 각 특보구역 카드에 "시정(visibility) 뱃지" |
| `ocean_warn_zone.js` | 해양종합정보 지도에 KMA 해상 예특보구역 폴리곤 outline 표출 |

### `client/js/onboarding/`

| 파일 | 역할 |
|------|------|
| `tutorial_core.js` | 첫 실행 튜토리얼의 「엔진」. 실제 앱 화면 위에 어두운 덮개를 씌우고, 눌러야 할 곳만 |
| `tutorial_steps.js` | 첫 실행 튜토리얼의 뒷부분 — 「조석 즐겨찾기」 · 「해양기상정보」(특보구역·파고·기상부이·바다 누르기· |
| `tutorial_zone.js` | 첫 실행 튜토리얼의 앞부분 — 환영 · 이어서 하기 · 글자 크기 고르기 · 「관심해역」을 지도에서 |
| `zone_setup.js` | 앱을 처음 켠 사람이 **관심 해역을 고르는 화면**입니다. |

### `client/js/pc-layout/`

| 파일 | 역할 |
|------|------|
| `pc_acc.js` | PC 화면 2차 — 「사고분석」을 PC 전용 통계 화면으로 새로 그린다. |
| `pc_alert_map.js` | PC 화면 「특보 및 전망」 가운데 칸의 특보 전용 지도(해양종합정보 지도와 따로 논다). |
| `pc_cctv.js` | PC 화면 2차 — 「CCTV 상황실」(왼쪽 막대의 CCTV 단추). CCTV 여러 곳을 칸으로 나눠 한꺼번에 보고, 오른쪽  |
| `pc_home.js` | PC 화면 「내 바다」 첫 화면 — 내가 고른 것만 모아 본다(전국 현황을 늘어놓는 곳이 아니다). |
| `pc_home_data.js` | PC 화면 「내 바다」(pc_home.js)가 쓰는 자료만 모아 읽는 곳 — 화면은 건드리지 않는다. |
| `pc_home_typhoon.js` | PC 화면 「내 바다」의 태풍 — 태풍이 있을 때만 둘째 줄 아래에 **태풍 띠**를 깔고, 오른쪽 지도에 **진로 · 반경* |
| `pc_layout.js` | PC 화면(A안 · 지도 중심형)을 켜고 끈다 — PC 브라우저로 들어오면 처음부터 PC 화면이다(2026-12-14 부터). |
| `pc_life.js` | PC 화면 2차 — 「해양생활지수」를 PC 전용으로 새로 그린다. |
| `pc_map.js` | PC 화면 2차 — 「해양종합정보」 지도 화면에 PC 에만 있는 것. |
| `pc_news.js` | PC 화면 2차 — 「소식」(오늘의 뉴스 · 공지사항 · 어황정보)을 메일함처럼 새로 그린다. |
| `pc_place.js` | PC 화면 2차 — 「지점 ↔ 해역」을 이어 주는 공용 도우미. 화면은 그리지 않는다. |
| `pc_safe.js` | PC 화면 — 왼쪽 막대 「안전」 탭(body.pcx-safe)만의 동작. (설계: PC화면_시안_설계기록_안전.md 6-2  |
| `pc_search.js` | PC 화면 2차 — 단축키 안내( ? ). 왼쪽 막대의 [단축키] 단추나 ? 키로 열고, Esc · ? 로 닫는다. |
| `pc_shell.js` | PC 화면 2차 — 공통 뼈대. 위쪽 탭 대신 왼쪽 아이콘 막대(64px)로 화면을 고른다. |
| `pc_spot_list.js` | PC 화면 — 왼쪽 메뉴의 [보기]로 지도 화면을 볼 때, 오른쪽 빈 칸에 그 화면의 「전체 목록」을 보여 준다. |
| `pc_warn.js` | PC 화면 2차 — 「특보정보」를 PC 전용으로 새로 그린다(휴대폰 아코디언 카드를 옮겨 놓지 않는다). |
| `pc_warn_overlay.js` | PC 화면 「특보현황」 지도의 「겹쳐 보기」 — 지도 왼쪽 위 알약 단추 셋(파고 · 파향 / 풍향 · 풍속 / 유향 · 유속 |

### `client/js/push/`

| 파일 | 역할 |
|------|------|
| `alert_push.js` | 해양특보 알림 관리 모달 (발표/발효/해제/격상/직접발송/이력) |
| `push_open.js` | 푸시 알림을 눌렀을 때 **그 알림에 맞는 화면을 지금 화면 위에서 바로 연다**(페이지를 다시 불러오지 않는다). |
| `push_tap_report.js` | 푸시 알림을 **눌러서 들어왔다**는 것을 서버에 알린다(통계용 — 화면은 아무것도 바뀌지 않는다). |
| `web_push.js` | 관리자 센터 「직접 발송」 탭의 「일반 사용자 웹 구독 받기」 스위치를 그린다 — 서버 값을 그대로 보이고, 누르면 확인 뒤  |
| `web_push_general.js` | 아이폰·아이패드에서 「홈 화면에 추가」한 아이콘으로 연 화면(홈 화면 앱)의 **일반 사용자용** 웹 푸시 구독. |

### `client/js/settings/`

| 파일 | 역할 |
|------|------|
| `settings.js` | 탭 시스템, 스타일 주입, 사용자 설정, 알림 설정, 위치 기반 검색 |
| `zone_guide.js` | 관심 해역 설정 유도 팝업 (1회성 넛지) |

### `client/js/shared/ui/`

| 파일 | 역할 |
|------|------|
| `ios_ui.js` | 아이폰에는 '뒤로가기' 단추가 없다. 그래서 아이폰·아이패드(사파리 탭·홈 화면 앱)일 때만 |
| `locate_toast.js` | 「내 위치」(GPS) 버튼을 눌렀을 때 화면 하단에 진행 토스트를 띄우고 현재 위치를 가져온다. |
| `map_font.js` | 설정의 「글자 크기」(작게·보통·크게)를 **지도 위에 직접 그리는 글자**에도 적용하기 위한 배율 하나를 들고 있다. |
| `pull_refresh.js` | 「당겨서 새로고침」 — 화면 맨 위에서 손가락으로 아래로 당겼다 놓으면 파란 동그라미가 돌며 목록을 다시 받는다(당기는 만큼  |
| `screen_transitions.js` | 화면이 바뀌고(탭) 창이 열리고 닫히고(팝업) 목록이 펼쳐질 때의 움직임을 한곳에서 붙인다. |
| `sheet_pull_close.js` | 화면 아래에서 올라오는 시트(바텀시트)의 내용이 맨 위까지 올라가 있을 때, |
| `text_fit.js` | 긴 안내 글을 읽기 좋게 줄을 맞춘다(여러 화면이 함께 쓰는 도구). |
| `ui_modal.js` | 공통 UI 모달 (기상청 iframe, SEAGNAL 시스템 모달) |
| `wheel_date_picker.js` | 앱의 모든 날짜칸(<input type="date">)·날짜시각칸(<input type="datetime-local">)을 누 |

### `client/js/shared/utils/`

| 파일 | 역할 |
|------|------|
| `accident_codes.js` | "사고정보" 기능(선박사고·인명사고)의 _CD 코드값 → 한글 라벨 매핑 상수. |
| `app_events.js` | 통계용으로 세 가지를 서버에 알린다(화면은 아무것도 바뀌지 않는다). |
| `mappings.js` | 연안바다/평수구역 매핑, 부이 위치 매핑, 부이 타입 정의 |
| `usage_keys.js` | 사용량 통계의 "기능 키 → 한글 이름표" 한 장. 앱이 세는 모든 기능 키는 여기에 |
| `utils.js` | 전역 상태(appState), 유틸리티 함수, 날짜/시간 포맷팅 |

### `client/js/splash/`

| 파일 | 역할 |
|------|------|
| `splash_water.js` | 앱을 열 때 보이는 시작 화면을 그린다. 가운데 파도·박동 로고가 그려지고, 자료를 다 불러오면 |

### `client/js/typhoon/`

| 파일 | 역할 |
|------|------|
| `location_alert_typhoon_runtime.js` | 위치기반 태풍 반경 알림 단말 런타임 (서버 wake 신호 → 반경 판정 → 알림) |
| `ocean_typhoon.js` | 해양종합 지도(OpenLayers)에 "태풍" 오버레이 + 재생 애니메이션을 표출. |

### `client/js/warn-widget/`

| 파일 | 역할 |
|------|------|
| `warn_widget_boot.js` | 홈 화면 특보 위젯의 지도 화면을 여는 준비. 주소에 적힌 값(그림 크기·고정한 위치)을 읽고, |
| `warn_widget_map.js` | 홈 화면 특보 위젯이 쓰는 지도 하나를 만든다. 앱의 「기본맵」 위에, 앱의 특보 색칠 부품이 |
| `warn_widget_run.js` | 특보를 받아 지도에 칠하고, 「지도 창」이면 확인 단추를 잇고 「그림 뽑기」면 다 그려진 지도를 |
| `warn_widget_sync.js` | 앱에서 고른 관심해역과 「글자 크기」를 안드로이드 홈 화면의 특보 위젯에 넘긴다 — 첫 지도가 그 바다에 맞춰지고 글자가 앱과 |
| `warn_widget_zone.js` | 홈 화면 특보 위젯에서 고른 바다의 「기상예보」(기상청 단기·중기예보) 또는 「윈디」 팝업을 띄운다. |


## 5. 서버 구조 (요약)

- `local_server/routes/` (50) — Express API 라우트
- `local_server/services/` (161) — 서버 서비스(캐시·푸시·수집 등)
- `local_server/scheduler.js` — 크롤러·수집 스케줄러
- `local_server/data/` — 런타임 데이터 (Fly 볼륨 /app/local_server/data — 경로 변경 금지)
- 예외: `services/typhoon_radius.js`·`typhoon_message.js` 는 서버·클라 공용 —
  server.js 가 이 2개 URL 만 명시적으로 서빙.

## 6. 규칙 문서

- 코드 추가·수정 규칙: `DEVELOPMENT_GUIDE.md` (루트)
- 리팩토링 계획 전문: `00_docs/REFACTORING_PROPOSAL_STRUCTURE.md`
- 데드코드 판정: `docs/project/refactoring/DEADCODE_REPORT.md`
- 검증 도구: `scripts/refactor/` (verify_all.sh 로 일괄 실행)

## 7. 갱신 규칙

파일을 추가·삭제·이동하면 이 도면을 재생성하고(§위 명령), 같은 커밋에 포함합니다.
파일 역할이 바뀌면 헤더 `역할:` 을 고치면 인덱스도 자동 반영됩니다.
