# engagement  `local_server/js/engagement/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `report_user.js` | 사용자 제보 기능 (제보 작성, 답변 팝업, 차단 상태 확인) | `escapeHTML`, `getDeviceId`, `initReport`, `updateReportBadge`, `showAppBlockedScreen`, `renderAttachPreviews` |
| `survey_user.js` | 사용자 설문조사 팝업 (앱 접속 시 자동 표시, 완료 시 재표시 방지). **이 기기에서 앱을 3번째 이상 켰을 때만 띄운다**(2026-12-05 — 실행 횟수 localStorage `seagnal_launch_count`, 같은 실행은 sessionStorage 로 한 번만 셈. 이전 실행은 기록이 없어 업데이트 뒤부터 센다. 시험 `test_survey_launch`) | `getDeviceId`, `isSurveyDone`, `markSurveyDone`, `countLaunch`, `triggerNoticeAfterSurvey`, `initSurveyCheck`, `showSurveyInvitePopup` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
