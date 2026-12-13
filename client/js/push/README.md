# push  `client/js/push/`

> 푸시 알림 관련 화면 — 관리자 센터의 특보 알림 관리, 그리고 웹 푸시 관리자 시험.
> 파일별 상세는 `<파일명>.guide.md` 참고.

## 파일 구성

| 파일 | 역할 | 주요 함수 | 상세 |
|------|------|-----------|------|
| `alert_push.js` | 해양특보 알림 관리 모달 (발표/발효/해제/격상/직접발송/이력) | `generateMockAlertHistory`, `_invalidateHistoryCache`, `showAlertManagementModal`, `switchAlertAdminTab`, `renderAlertAdminContent`, `sendManualPushFromGroup` | 파일 머리말 |
| `web_push.js` | 웹 푸시 관리자 시험 — 앱이 아닌 브라우저로 들어온 **관리자에게만** 설정 창에 구독 카드를 보이고, 「직접 발송」 탭에 「일반 사용자 웹 구독 받기」 스위치를 그린다(시험 기기 목록은 2026-12-14 뺌). 카드에 진단(권한 세 가지 읽기·바로 알림 띄워 보기·사라진 구독)이 있다. **안드로이드 브라우저에서는 구독을 내지 않고 앱 안내만 보인다**(2026-12-11) | `initSettingsCard`, `renderAdminPanel`, `detectPath`, `describeLastSend`, `describeDiag` | [`web_push.guide.md`](web_push.guide.md) |
| `web_push_general.js` | 일반 사용자용 웹 푸시 구독 — **아이폰·아이패드 홈 화면 앱**에서만. 설정 창 「푸시 알림 받기」를 켜면 권한 → 브라우저 구독 → 서버 명단(`/api/subscribe`, `platform:'ios-pwa'` · 서버는 주소가 애플 푸시 서버 `*.push.apple.com` 일 때만 받는다). 사파리 탭에는 「홈 화면에 추가」 안내 카드. 서버 「웹 구독 받기」 스위치가 꺼져 있으면 관리자 기기에만 보인다. 설계·결정은 `web_push_stage2.design.md` §15 |
| `push_open.js` | **푸시 알림을 누르면 그 화면을 다시 불러오기 없이 연다**(2026-12-13). 알림 주소 → 특보 팝업·격상 카드·관리자와 대화·AI 챗봇 답변·태풍 화면·특보 탭(관리자 직접 발송·위치 기반 특보)·관리자 센터(관리자용 알림, 관리자 모드만). 모르는 주소는 종전처럼 이동. 부르는 곳: 아이폰 `sw.js` notificationclick(메시지) · 안드로이드 `capacitor-plugins.js` · 앱 본체 `MainActivity`(1.3.1부터). 앱이 꺼져 있다 열린 `?tab=admin`·`?tab=weather-alert-section` 도 여기서 읽는다. 관리자 알림은 `&admin=<화면 열쇠>`(서버 `admin_push.js` adminScreenFor)를 보고 관리자 센터 안의 그 화면·AI 챗봇 방까지 단추를 대신 눌러 연다(2026-12-14, 설계 §9). 설계 `push_open.design.md` · 시험 `test_push_open.js`·`test_admin_push_screen.js` |

## 로드 순서

index2.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
`js/admin/admin.js` → `js/push/web_push.js` → `js/push/web_push_general.js` → `js/push/push_open.js` → `js/push/alert_push.js`

## 발송 이력의 분류 칸

「발송 이력」 탭(`renderHistoryTab`)은 서버가 적어 둔 분류 값(`tab`)으로 이력을 가른다.
칸: 전체 · 발표 · 발효 · 시각변경 · 해제 · 격상/격하 · **격상 가능성** · 직접 발송 · 태풍 발생/소멸 · 위치기반.

- 「격상 가능성」(2026-12-06 추가) — 「경보로 바뀔 가능성」 안내 푸시. 새 안내(`escalation`)와 시점 변경(`escalation_change`)을 한 칸에 모은다.
- 「시각변경」 — `time_ef_change` · `time_yn_change` 등 다섯 가지를 한 칸에 모은다.
- 전용 칸이 없는 분류(일부 해제 · 추가 발효 · 예비특보 등)는 「전체」에서만 보인다.
- 이력의 제목·본문은 **「딸린 구역 알림」을 켠 사용자(기본값)가 받은 글**이다(2026-12-08). 종전에는 끈 사용자 기준이라 딸린 구역 전용 알림(`child_prelim_cancel` · `child_time_*`)과 딸린 구역만 연장된 알림은 제목·본문이 빈 채 적혔고, 일부 해제 · 추가 발효 · 추가 발표는 「(…만 해제)」 괄호가 빠졌다. 휴대폰에 간 글은 그때도 정상이었다. 검사: `local_server/scripts/test_push_history_fail.js` [F]
- 이력의 **「○○명」(`count`) = 받은 기기 수**다(2026-12-10). 긴 글은 (1/2)(2/2) 로 나눠 보내는데, 종전에는 나눠 보낸 조각 수를 적어 한 기기가 둘·셋으로 세어졌다(2026-12-10 16:05 「해제 예정시각 연장」 1284 — 두 조각). 지난 이력은 고쳐 쓰지 않았다 — **2026-12-10 이전 줄의 숫자는 조각 수**다.
  발송 창구 응답의 `successCount` 는 종전 뜻(보낸 조각 수) 그대로이고 `sentUsers` 가 받은 기기 수다. 검사: `local_server/scripts/test_push_history_fail.js` [G]
- 검사: `local_server/scripts/test_push_history_tabs_ui.js`
- 통보문 기준 푸시의 **해역 줄 괄호**(2026-12-09): 「ㅇ부모해역(괄호)」 — 「…포함」(부모와 함께 바뀜) · 「…만」(부모는 그대로, 그 구역만 바뀜) · 「…제외」(부모는 바뀌는데 그 구역은 이번에 안 바뀜) · 「…미발효」(부모는 특보, 그 구역은 없음).
  딸린 구역(평수구역·연안바다)만 격상·격하될 때도 부모용 제목 그대로 발표·발효 두 통이 나간다(종전: 안 나감). 이 「…만」 줄은 「딸린 구역 알림」을 끈 사람에게는 안 간다.
  괄호 글은 `local_server/services/bulletin_push.js` 가 줄마다 짓는다(MMIS 기준 글은 종전 그대로). 규칙 표·바뀐 것: `local_server/services/bulletin_live.design.md` §5.1 · 검사: `local_server/scripts/test_bulletin_push_child.js`

## 직접 발송 — 기기 종류로 보내기 (2026-12-14)

사용자 원문: 「직접발송에서 구독자 전원에게 발송 외 IOS에게만 그리고 안드로이드에게만 발송하는 기능이 각각 있어야 할 것 같아.」

- 직접 발송 탭의 붉은 상자에 칸이 셋이다: **구독자 전원 · 안드로이드 구독자에게만 · iOS 구독자에게만.** 한 번에 하나만 켜지고, 켜면 해역 선택은 잠긴다(그 묶음의 구독자 **모두**에게 간다 — 해역과 겹쳐 고르는 기능은 만들지 않았다).
- 묶음 가름은 관리자 「구독 현황」의 ANDROID·iOS 카드와 **같은 함수**다(`services/subscriber_audit.js platformOf`): 설치 앱(`type:'fcm'`) = 안드로이드 · 홈 화면에 추가한 아이폰·아이패드(`platform:'ios-pwa'`) = iOS. 화면에 적히는 받는 수도 그 카드의 등록 기기 수다.
- 화면 → 서버: `/api/push-custom` 본문에 `platform: 'android' | 'ios'` 를 싣는다. **전원·해역 발송 본문은 종전과 한 글자도 다르지 않다**(`platform` 열쇠가 없다).
- 서버는 모르는 `platform` 값을 **거절한다(400)** — 조용히 무시하면 「iOS에게만」이라고 누른 글이 전원에게 나간다. 자동 특보(`isManualGroupSend`)에 `platform` 이 실려 와도 거절한다.
- 확인 창에 적은 대상(「iOS 구독자 전원」 등)과 [지금 발송]을 누를 때의 칸이 다르면 **보내지 않고 다시 확인**하게 한다(확인 창이 떠 있는 동안 칸이 바뀌는 경우).
- 발송 이력의 대상 칸에는 「안드로이드 구독자 전원」·「iOS 구독자 전원」이라고 남는다.
- 시험: `local_server/scripts/test_push_platform_only.js` 49/0 (서버 가름·거절 / 화면 확인→발송 / 칸 바뀜 9가지 / 종전 본문 그대로). 일부러 망가뜨린 5가지에서 시험이 실패하는 것을 확인했다.

