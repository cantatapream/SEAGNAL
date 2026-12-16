# error-report — 화면 오류 세기

사용자 휴대폰 화면에서 자바스크립트 오류가 나면 서버에 한 줄로 알린다. 관리자 앱(서버 바깥 감시자) 분석 화면의
「화면 오류 N건 · 휴대폰 N대 · 대부분 1.x.x」가 이 기록으로 만들어진다. **세기만 한다 — 화면은 아무것도 바뀌지 않고, 판단(경고)에는 쓰지 않는다.**

사용자 「만들어 권고대로」(2026-12-16, 관리자 앱 4-5). 지시: 아주 작게, 같은 오류는 묶어서, 크기·횟수 제한, 앱의 다른 기능은 건드리지 않는다.

## 파일 구성

| 파일 | 하는 일 |
|---|---|
| `screen_error_report.js` | `error`·`unhandledrejection` 을 듣고 `POST /api/screen-error` 로 보낸다. 한 번 연 화면에서 5건까지, 같은 오류는 한 번만. 120자 글 + 파일 이름(주소 없이) + 줄 + 기기 번호 + 폰 종류 |

## 데이터 흐름

화면 오류 → `screen_error_report.js` → `POST /api/screen-error`(`local_server/routes/screen_error.js`, 1KB 넘으면 거절)
→ `services/client_error_log.js`(시간마다 묶어 셈 · 한 곳 한 시간 30건 · 전체 600건까지 · 앱 버전은 서버의 기기 기록에서 찾는다)
→ `services/watchdog_link.js` 요약의 `screenErrors` 칸 → 감시자가 10분마다 받아 간다.

## 수정 시 주의

- **index2.html 의 기능 스크립트 맨 앞**에 둔다. 뒤로 옮기면 앞 파일들의 오류를 못 듣는다.
- 이 파일은 다른 파일에 기대지 않는다(기기 번호 함수는 오류가 났을 때 `window` 에서 찾는다).
- 이 파일 안의 모든 일은 try 안에 있다. 알리다 또 오류가 나서 화면을 막으면 안 된다.
- 검사: `local_server/scripts/test_watchdog_server_values.js`(「화면 오류」 줄들, `verify_all.sh` SUITES 등록)
