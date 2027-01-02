# 감시자에게 보내는 서버 요약 — 더한 칸 (watchdog_link.design.md)

> 작성 2026-12-16 · 관리자 앱에서 고른 기능(사용자 원문 「만들어 권고대로」, 2026-12-16 08:18 KST)의 서버 쪽.
> 코드: `services/watchdog_link.js` `summary()` → `addExtra()`. 검사: `scripts/test_watchdog_link.js` · `scripts/test_watchdog_server_values.js`.

## 지키는 것

- **있던 칸은 그대로 둔다** (`at · since · req · slow · visits · pushes · relay` — 이름·뜻·순서 모두). 새 칸은 그 뒤에 붙는다.
- **0 과 「모름」을 섞지 않는다.** 세지 못한 칸은 `null`. 0 은 「세어 봤더니 0」일 때만.
- **한 칸이 터져도 다른 칸은 나온다.** 칸마다 `try` — 실패한 칸만 `null` 이고 서버 로그에 `[WatchdogLink] 요약 칸 … 을(를) 못 만듦` 이 찍힌다.
- **판단에 쓰지 않는다.** 감시자가 경고·전용 CPU 전환을 정하는 것은 바깥에서 잰 응답 시간뿐이다(서버가 멈추면 이 요약도 같이 끊긴다). 이 칸들은 화면·브리핑용이다.
- **가볍게.** 감시자가 10분마다 한 번 부른다. 무거운 셈(법령 검토 목록 풀기 · 기기 기록 훑기)은 30분에 한 번만 다시 센다.
- 시각은 모두 **ms(UTC 기준 epoch)**. 시간 칸의 이름은 **한국 시각** `'YYYY-MM-DDTHH'`.

## 요약에 더한 칸

| 칸 | 기능 번호 | 꼴(예) | 「모름」 |
|---|---|---|---|
| `err` | 4-1 | 서버가 뜬 뒤 500번대 응답 수. `3` | `null` |
| `cut` | 4-1 | 서버가 뜬 뒤 다 받기 전에 끊긴(기다리다 그만둔) 요청 수. `12` | `null` |
| `warn` | 가-1 | `{ source:'bulletin', bulletinOkAt:1765859400000 }` — 특보 자료(통보문 목록)를 마지막으로 잘 받은 때. `source` 는 늘 `'bulletin'`(2027-01-02 MMIS 해상 특보 수집을 없애며 `mmisOkAt` 칸과 `'mmis'` 값을 없앴다) | 시각이 `null` = 서버가 막 떠서 아직 성공 보고가 없다(0 아님) |
| `roll` | 가-2 | 아래 「출석부」 | 칸 통째 `null` |
| `pushes[].secs` | 가-2 | 그 발송이 걸린 초. `14` | `null` = 발송 번호가 없는 줄(2026-12-14 전 · 관리자 시험) |
| `pushes[].opened` | 4-10 | 알림을 누른 휴대폰 수(기기 id 가 있는 것). `37` | `null` = 발송 장부에 그 번호가 없다(0 아님) |
| `pushes[].openedAnon` | 4-10 | 기기 id 없이 누른 수. `2` | `null` |
| `todo` | 마-1 · 4-23 | `{ chat:{n,oldest}, claude:{n,oldest}, bulletin:{n,oldest}, reports:{n,oldest}, legal:5 }` — 문의 답장 대기 · 클로드가 묻는 결정 · 통보문 확인 · 댓글 신고 · 법령 검토 숫자 | 못 센 것만 `null`(예: 신고 파일이 깨졌으면 `reports:null`, 파일이 없으면 0건). `oldest` 는 0건이면 `null` |
| `apps` | 4-11 | `{ latest:'2.4.1', total:812, old:40, unknown:15, at }` — 최근 7일 안에 들어온 안드로이드·iOS 휴대폰(관리자 폰 빼고). `old` 는 최신보다 낮은 버전, 버전을 모르는 폰은 `unknown` 에만 | 최신 버전을 모르면 칸 통째 `null` |
| `disk` | 4-2 | `{ pct:63, at }` — 저장 공간 사용 %. 「며칠 뒤 80%」 어림은 하지 않는다 | `null` |
| `gaps` | 4-2 | `[{ id:'warnings', name:'기상특보', since:1765850000000, reason:'…', notified:true }]` — 지금 연속 실패 중인 자료만. 빈 배열 = 끊긴 자료 없음 | `null` |
| `hours` | 4-1 · 4-6 · 4-7 | 아래 「시간마다」 | `null` |
| `boot` | 4-9 | `{ at, last:'clean', lastStop, signal:'SIGINT', prevBoot, recent:[…≤20] }` — 지난번에 정상 종료(`clean`)였나 갑자기 꺼짐(`sudden`)이었나 | `last:null` = 처음 켜짐이라 비교할 기록이 없다 |
| `screenErrors` | 4-5 | 아래 「화면 오류」 | `null` |
| `minutes` | 그래프 1분 (2026-12-20) | 아래 「1분마다」 | `null` |

### 출석부 `roll`

```
{
  sending: [{ sid, at, label, stale }],   // 지금 보내는 중(보통 비었다). stale = 30분 넘게 안 끝남(보내다 예외로 멈춘 것일 수 있다)
  pending: { n: 0, oldest: null },        // 다시 보내려고 기다리는 알림(pending_pushes.json). 파일 없음 = 0건 · 파일이 깨졌으면 pending:null
  dropped: { n: 1, last: 1765… },         // 24시간 넘게 기다려 버린 알림(최근 24시간)
  maint:   { on: false, since: null, blockedN: 0, lastBlocked: null },   // 점검 모드로 막힘. 설정 파일이 깨졌으면 on:null.
                                                                        // blockedN 은 새 특보 변경·통보문 묶음만 센다 — 대기 줄 다시 보내기가 막힌 것은 시각(lastBlocked)만(같은 건이 차례마다 다시 막혀 부풀므로)
  interrupted: [{ at, label, sid, foundAt, allOut: null, stale }]   // 보내는 도중 서버가 꺼진 발송(최근 24시간). 다 나갔는지는 모름 → allOut 은 늘 null.
                                                                   // stale = 꺼지기 30분도 더 전에 시작된 표식 — 꺼짐으로 끊긴 것인지, 그 전에 예외로 멈춘 것인지 모른다
}
```

- 「보내는 중」 표식은 `data/push_inflight.json` 에 보내는 동안만 있다. 서버가 다시 켜질 때 남아 있으면 `interrupted` 로 옮긴다.
- 출석부 코드는 발송 코드(`push_sender.js` · `push_open_log.js`)에서 **한 줄짜리 `try` 로만** 불린다 — 출석부가 터져도 발송은 그대로 간다.

### 시간마다 `hours`

`{ '2026-12-16T09': { req, slow, err, cut, top:[{ f:'GET /api/tide/:n', n:3, max:5210 }], lagP99, lagMax, rssMb, heapMb, cpuBusy, cpuSteal } }`

- `req · slow · err · cut · top` 은 그 시간의 요청 수 · 3초 넘은 수 · 500번대 · 끊긴 요청 · 3초 넘은 기능 상위 3(라우트 모양으로 묶음). 감시자 확인 요청은 세지 않는다.
- `lagP99 · lagMax`(ms) 는 일이 밀린 정도(이벤트 루프 지연), `rssMb · heapMb` 는 기억 공간. 1분마다 재서 그 시간의 **최댓값**.
- `cpuBusy · cpuSteal`(%) 는 `/proc/stat` 로 잰 CPU 바쁨과 빼앗긴 시간. 못 읽으면 **칸이 없다**(0 이 아니다).
- 서버 기억 속에만 26시간 둔다 — **다시 켜지면 비어서 시작**한다. 오래 남기려면 감시자가 받아 쌓아야 한다(요청 수 `req · slow` 는 감시자 `watchdog/src/traffic.mjs absorb` 가 이미 시간대별로 8일치 쌓는다).

**4-7 「CPU 여유분」은 보내지 않는다.** Fly 공유 CPU 의 남은 여유(버스트 잔고)는 머신 안에서 읽을 수 없다 — Fly 문서가 그 값을 Grafana 의 「CPU Quota Balance and Throttling」 판에만 둔다(https://fly.io/docs/machines/cpu-performance, 2026-12-16 확인). `/proc/stat` 의 steal 이 한도에 묶였을 때 오르는 값이라 대신 보낸다.

### 1분마다 `minutes` (2026-12-20 — 홈 그래프에서 느림을 눌렀을 때)

`{ from: 1797600000000, rows: { '2026-12-19T17:34': { req:182, slow:1, err:0, cut:0, top:{ f:'POST /api/push-custom', ms:5600 }, lagMax:420 } } }`

- 사용자 원문(2026-12-19): *「그 시점에서 연속적으로 이어진 문제라면 … 푸시알림이 1차 2차 3차 4차가 나갔다던가. 그러면서 서버에 조금 부하가 찼다던가 … 시점별로 어떤 내용이 있었고 그게 … 느림을 발생했다」* → 범위 카드에서 「화면 + 서버 분 단위 (1~5번)」.
- `req · slow · err · cut` 은 그 1분의 요청 수 · 3초 넘은 수 · 500번대 · 끊긴 요청(감시자 확인 요청은 세지 않는다). `top` 은 그 1분에 3초 넘게 걸린 요청 가운데 **가장 오래 걸린 하나**(없으면 `null`). `lagMax`(ms) 는 그 1분의 일이 밀린 정도(잴 수 없는 곳이면 칸이 없다).
- 요청이 한 건도 없던 분은 **칸이 없다.** `from` 뒤라면 그 분은 「0건」, 앞이면 「모름」이다. `from` = 서버가 뜬 때와 3시간 전 가운데 늦은 쪽.
- 서버 기억 속에 **3시간만** 둔다(180칸 — 요약이 커져도 십몇 KB). 감시자가 10분마다 받아 날짜별로 쌓는다(`watchdog/src/traffic.mjs minuteRows` · 저장 칸 `sm:<날>`).
- 시간 칸(`hours`)과 같은 미들웨어(`slow_request_log.js bump`)에서 센다 — 요청마다 더하기 몇 번이 는다.

### 화면 오류 `screenErrors`

`{ '2026-12-16T09': { n:14, over:0, phones:6, topVer:'2.4.1', vers:{ '2.4.1':10, '모름':4 }, kinds:{ android:12 }, top:[{ m:'TypeError: … (app.js:12)', n:5 }] } }`

- 휴대폰이 `POST /api/screen-error` 로 보낸 화면 오류(`client/js/error-report/screen_error_report.js`). 한 화면에서 5건까지 · 같은 오류는 한 번.
- 로그인 없는 창구라 막는다: 한 곳(IP)에서 한 시간 30건 · 서버 전체 한 시간 600건 넘으면 버리고 `over` 로 센다. 본문 1KB 넘으면 413. 주소는 `<주소>` 로 지우고 파일 이름만 남긴다.

## 별도 에이전트 적대검증 (2026-12-16)

치명 0 · 중간 3 · 낮음 5. 고친 것: 시간 초과를 「못 갔다」로 봐서 다시 넘기던 것(M1) · 예외로 멈춘 발송이 「보내는 중」으로 영원히 남던 것 → stale 표시(M2 — 특보 발송 길 `routes/push.js` 는 건드리지 않았다) · 대기 줄 막힘이 차례마다 더해지던 것(M3) · AI 모델 설정 알림이 특보로 묶이던 것(L1) · 누름 수·댓글 신고의 0/모름 섞임(L3) · 표식 파일을 통째로 바꿔 쓰기(L4) · 머리말의 없는 검사 이름(L5).
남긴 것: 화면 오류 창구의 한도를 IP 를 바꿔 가며 한 사람이 채울 수 있다(L2 — 보여 주기용이라 판단에 영향 없음) · Gemini 키 429 알림(`alert.error-list`)이 특보 묶음으로 간다(그 화면 열쇠가 특보 오류 목록이라 그대로 둠).

## 관리자 알림 넘기기에 더한 것 (`watchdog_push.js` · `admin_push.js`)

- 서명된 본문에 `group`(`chat` 문의 · `claude` 클로드 · `warn` 특보 · `data` 자료와 저장 공간 · `etc` 그 밖)과 `urgent`(특보이면서 「복구」가 아닌 것)를 싣는다. 특보 수집 실패(`warnings · gale · bulletins`)는 `warn`, 너울 등 다른 수집 실패는 `data`.
- 감시자 `/api/push` 가 `{ ok:true, devices:N }` 로 답하면 `devices` 를 돌려준다. `devices:0` 이면 「한 번만 알림」 쪽(`sendAdminPushReached`)이 「못 갔다」로 본다. 지금 감시자는 `{ ok:true }` 만 답하므로 그때는 닿은 것으로 본다.
- 넘기기가 **시간 초과**(10초)면 `unknown:true` — 감시자는 받았을 수 있으므로 「한 번만 알림」 쪽은 닿은 것으로 본다(못 갔다고 보면 같은 알림이 거듭 뜬다).
- `sendAdminPushReached` 는 문의(`routes/admin_chat.js`) · 수집 실패(`collect_fail_alert.js`) · 저장 공간(`disk_usage.js`)만 쓴다. 특보 수집·발송 길은 기다리지 않는 `sendAdminPush` 그대로다(검사가 지킨다).
