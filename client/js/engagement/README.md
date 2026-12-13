# engagement  `local_server/js/engagement/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `report_user.js` | 「관리자와 대화」 사용자 화면(2026-12-08, 종전 제보 작성·답변 팝업을 대신함) — 머리 봉투 단추로 여는 1:1 대화방(`#report-modal`): 주제 꼬리표(오류 제보·기능 건의·기타 문의)·내 메시지 읽음/안 읽음·「새 메시지」 줄·날짜 칸·사진 한 번에 3장(각 100KB 이하로 자동 축소)·방을 보는 동안만 5초마다 새 메시지 확인·제보 차단이면 입력 잠금(기록은 보임)·관리자가 종료한 방 안내. 봉투 단추 빨간 숫자(사용자=안 읽은 관리자 메시지 `/api/admin-chat/unread`, 관리자 모드=대화 답장 필요+댓글 신고 대기). 푸시 눌러 `?popup=admin_chat` 로 들어오면 대화방을 바로 연다. 차단 여부 확인·앱 차단 화면은 그대로. 대화 주소에는 늘 이 기기 비밀 열쇠(`X-Chat-Secret`, `localStorage seagnal_chat_secret`)를 붙인다(2026-12-08 — 기기 번호만으로는 남의 방이 열렸다). 30일 지나 서버가 지운 사진은 「보관 기간(30일)이 지나 지워졌어요」로 보인다. 관리자가 대화방을 지우면 방 고유 번호(`roomId`)가 바뀐 것을 보고 화면을 비운 뒤 다시 받는다(`sameRoom`·`clearRoomView`). 보낼 때 보낸 곳(`source` — 앱·모바일 웹·PC 웹, `chatSource`, 2026-12-10)을 함께 보내 관리자 화면이 구분해 보인다. 입력칸을 눌러 키보드가 뜨면 창을 보이는 화면(visualViewport) 안에 맞춘다(`fitChatToViewport` — 2026-12-08 사용자 사진: 창이 상태표시줄까지 올라갔다. 게시글 상세·AI 챗봇 창과 같은 방식). 서버 `local_server/routes/admin_chat.js` · 시험 `test_admin_chat.js` | `getDeviceId`, `chatSource`, `getChatSecret`, `initReport`, `updateReportBadge`, `refreshAdminChatBadge`, `openReportModal`, `loadRoom`, `poll`, `sameRoom`, `clearRoomView`, `fitChatToViewport`, `sendMessage`, `addPhotos`, `showAppBlockedScreen` |
| `survey_user.js` | 사용자 설문조사 팝업 (앱 접속 시 자동 표시, 완료 시 재표시 방지). **이 기기에서 앱을 3번째 이상 켰을 때만 띄운다**(2026-12-05 — 실행 횟수 localStorage `seagnal_launch_count`, 같은 실행은 sessionStorage 로 한 번만 셈. 이전 실행은 기록이 없어 업데이트 뒤부터 센다. 시험 `test_survey_launch`) | `getDeviceId`, `isSurveyDone`, `markSurveyDone`, `countLaunch`, `triggerNoticeAfterSurvey`, `initSurveyCheck`, `showSurveyInvitePopup` **튜토리얼이 저절로 뜨는 실행에는 튜토리얼이 끝나고 3초 뒤에 설문(→ 공지 → 해역 안내)을 시작한다**(2026-12-13, `tutorialBusy` — `onboarding/tutorial.design.md` §18). |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
