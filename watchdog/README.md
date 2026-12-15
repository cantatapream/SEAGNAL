# watchdog — 서버 바깥 감시자

우리 앱 서버(Fly `seagnal-server`)를 **서버 바깥(Cloudflare 무료)** 에서 1분마다 재는 작은 프로그램이다.
느려지면 관리자 휴대폰에 알리고, 허가를 받거나 5분 동안 답이 없으면 전용 CPU 로 올리고, 안정되면 원래 등급으로 되돌린다.
서버 안에 두지 않는 까닭: 서버가 멈추면 서버 안의 감시도 같이 멈춘다(2026-12-14 장애).

**설계 전체(까닭·기준·흐름·위험·사용자 결정 원문)는 [`DESIGN.md`](DESIGN.md) 에 있다.** 이 문서는 폴더 안내만 한다.

## 파일

| 파일 | 하는 일 |
| --- | --- |
| `src/logic.mjs` | 판단만 하는 순수 함수(언제 경고·올림·내림, 요금 계산, 기록 문장). 바깥과 통신하지 않는다 |
| `src/report.mjs` | 쌓인 기록을 사람이 읽는 정리로 바꾸는 순수 함수(하루·한 주·일 정리, 정기 브리핑을 언제 보낼지, 브리핑 설정 바꾸기). 경고·전환 판단에는 관여하지 않는다 |
| `src/traffic.mjs` | 서버가 알려 주는 것(접속 수·요청 수·보낸 알림)을 시간대별로 쌓고 문장으로 바꾸는 순수 함수. 10분마다 받아 온다. 경고·전환 판단에는 쓰지 않는다 |
| `src/probe.mjs` | 서버 응답 시간과 서버가 켜진 시각 재기 + 설정값 읽기 |
| `src/push.mjs` | 휴대폰에 알림 신호 보내기(웹 푸시) |
| `src/fly.mjs` | Fly 에 등급 읽기·바꾸기 요청 |
| `src/core.mjs` | 몸통 — 위 넷을 엮고, 저장하고, 앱 화면의 요청(`/api/*`)에 답한다 |
| `src/worker.mjs` | Cloudflare 껍데기(1분 예약 실행 · 저장소 연결) |
| `public/` | 감시 화면(`index.html` — 아래 탭 홈·분석·브리핑·기록·관리와 설정, 주소 끝 `#이름` 으로 화면을 바꾼다) · 알림 받는 일꾼(`sw.js`) · 홈 화면 설치 정보 |
| `wrangler.toml` | Cloudflare 설정과 기준 숫자(비밀 값은 여기 적지 않는다) |

## 검사

```
node local_server/scripts/test_watchdog_logic.js   # 판단 · 재기 · 알림 서명 · Fly 요청 꼴 · 분석 기록 · 정리 문장 · 정기 브리핑
node local_server/scripts/test_watchdog_core.js    # 몸통(비밀번호 · 경고에서 복귀까지 · 대기 중 끼어드는 일 · 브리핑 설정 · 일 정리 알림 · 상태 크기)
```

둘 다 `scripts/refactor/verify_all.sh` 의 `SUITES` 에 등록돼 있다. 가짜 저장소·가짜 통신·가짜 시계로 돌므로
**실제 Cloudflare·Fly·휴대폰 알림은 검사하지 않는다** — 그것은 올린 뒤 화면의 [Fly 연결 시험]·[알림 켜기]로 확인한다.
화면(`public/index.html`)도 이 두 검사의 대상이 아니다 — 고친 뒤에는 실제 브라우저로 띄워 본다(2026-12-15 다섯 탭을 만들 때 그렇게 확인했다. `DESIGN.md` 「1단계에서 확인한 것과 못 한 것」).

## 올리기

`.github/workflows/watchdog-deploy.yml` 이 한다(main 에 `watchdog/` 변경이 들어오면 자동, 또는 손으로 실행).
금고 값 `CLOUDFLARE_API_TOKEN` · `CLOUDFLARE_ACCOUNT_ID` · `WATCHDOG_FLY_TOKEN`(감시자 전용 Fly 열쇠) · `WATCHDOG_PASSWORD`(16자 이상) 가 있어야 하고,
Cloudflare 값이 없으면 건너뛴다. 사용자가 할 준비는 `DESIGN.md` 의 「직접 하실 일」.

## 기준 숫자를 바꾸려면

`wrangler.toml` 의 `[vars]` 에 한 줄을 더하거나 고친다(이름과 기본값은 `src/logic.mjs` 의 `DEFAULTS`).
바꾼 뒤 위 두 검사를 돌린다.
