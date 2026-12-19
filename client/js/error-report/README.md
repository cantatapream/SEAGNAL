# error-report — 화면 오류 세기

사용자 휴대폰 화면에서 자바스크립트 오류가 나면 서버에 한 줄로 알린다. 관리자 앱(서버 바깥 감시자) 분석 화면의
「화면 오류 N건 · 휴대폰 N대 · 대부분 1.x.x」가 이 기록으로 만들어진다. **세기만 한다 — 화면은 아무것도 바뀌지 않고, 판단(경고)에는 쓰지 않는다.**

사용자 「만들어 권고대로」(2026-12-16, 관리자 앱 4-5). 지시: 아주 작게, 같은 오류는 묶어서, 크기·횟수 제한, 앱의 다른 기능은 건드리지 않는다.

## 파일 구성

| 파일 | 하는 일 |
|---|---|
| `screen_error_report.js` | `error`·`unhandledrejection` 을 듣고 `POST /api/screen-error` 로 보낸다. 한 번 연 화면에서 5건까지, 같은 오류는 한 번만. 120자 글 + 파일 이름(주소 없이) + 줄 + 기기 번호 + 폰 종류 |

### 줄 번호 없는 오류에는 「어디서 열었나 · 보던 탭」을 붙인다 (2026-12-18, 12-19 고침)

> **12-19 정정**: 처음(12-18)엔 「파일 이름이 빈 오류」에만 붙였는데, 크롬은 `ResizeObserver loop …` 에 파일 이름 대신
> **화면 주소**(`https://…/`)를 준다(실측). 그래서 이 오류에는 꼬리가 안 붙었다. 이제 **줄 번호가 0 인 오류**로 가르고,
> 보던 탭 이름(`특보정보>특보 및 전망`)도 붙인다. 예: `ResizeObserver loop … [안드로이드 앱 · 특보정보>특보 및 전망]`.
> 같은 날 세 번째 출처 `forecast/alerts/render.js`(특보 해역 머리줄 — 폭 360·글꼴이 늦게 온 화면)도 같은 방식으로 고쳤다.

`Script error.` 와 `ResizeObserver loop completed with undelivered notifications.` 는 파일 이름·줄이 없이 온다.
그대로 세면 원인을 좁힐 단서가 없어서, 이 둘처럼 **파일 이름이 빈 `error`** 에는 글 끝에 `[안드로이드 앱]` · `[아이폰 홈 화면]` ·
`[안드로이드 카카오톡 안]` · `[PC 브라우저·번역]` 같은 꼬리를 붙인다(관리자 앱에서 열린 곳별로 따로 묶여 보인다).

- `Script error.` 는 **다른 주소에서 받은 스크립트**의 오류를 브라우저가 가린 것이다. 우리 index2.html 의 스크립트는 전부
  같은 주소(`/js/…`·`/assets/vendor/…`)라서 우리 코드의 오류라면 내용이 보여야 한다 — 그래서 앱 안 브라우저(카카오톡·네이버 등)·
  번역 기능처럼 **남이 넣은 코드**를 먼저 의심하고, 어디서 나는지 모아 본다. 한쪽으로 몰리면 그때 대책을 정한다.
- `ResizeObserver loop …` 는 크기 알림(ResizeObserver) 안에서 바로 칸 크기를 바꾸면 난다. 2026-12-18 실제 앱에서 재현해
  `shared/ui/text_fit.js`(전망 글 줄 맞춤)·`forecast/station-briefing/station_briefing_render.js`(브리핑 안내 한 줄)를 고쳤다
  (맞추기를 다음 그림 차례 `requestAnimationFrame` 로 미룸). **새로 ResizeObserver 를 쓸 때도 알림 안에서 그 칸 크기를 바꾸지 말 것.**

## 데이터 흐름

화면 오류 → `screen_error_report.js` → `POST /api/screen-error`(`local_server/routes/screen_error.js`, 1KB 넘으면 거절)
→ `services/client_error_log.js`(시간마다 묶어 셈 · 한 곳 한 시간 30건 · 전체 600건까지 · 앱 버전은 서버의 기기 기록에서 찾는다)
→ `services/watchdog_link.js` 요약의 `screenErrors` 칸 → 감시자가 10분마다 받아 간다.

## 수정 시 주의

- **index2.html 의 기능 스크립트 맨 앞**에 둔다. 뒤로 옮기면 앞 파일들의 오류를 못 듣는다.
- 이 파일은 다른 파일에 기대지 않는다(기기 번호 함수는 오류가 났을 때 `window` 에서 찾는다).
- 이 파일 안의 모든 일은 try 안에 있다. 알리다 또 오류가 나서 화면을 막으면 안 된다.
- 검사: `local_server/scripts/test_watchdog_server_values.js`(「화면 오류」 줄들, `verify_all.sh` SUITES 등록)
