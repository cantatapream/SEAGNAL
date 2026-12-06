# push  `client/js/push/`

> 푸시 알림 관련 화면 — 관리자 센터의 특보 알림 관리, 그리고 웹 푸시 관리자 시험.
> 파일별 상세는 `<파일명>.guide.md` 참고.

## 파일 구성

| 파일 | 역할 | 주요 함수 | 상세 |
|------|------|-----------|------|
| `alert_push.js` | 해양특보 알림 관리 모달 (발표/발효/해제/격상/직접발송/이력) | `generateMockAlertHistory`, `_invalidateHistoryCache`, `showAlertManagementModal`, `switchAlertAdminTab`, `renderAlertAdminContent`, `sendManualPushFromGroup` | 파일 머리말 |
| `web_push.js` | 웹 푸시 관리자 시험 — 앱이 아닌 브라우저로 들어온 **관리자에게만** 설정 창에 구독 카드를 보이고, 「직접 발송」 탭에 시험 기기 목록(보냄·받음)를 그린다 | `initSettingsCard`, `renderAdminPanel`, `detectPath`, `describeLastSend` | [`web_push.guide.md`](web_push.guide.md) |

## 로드 순서

index2.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
`js/admin/admin.js` → `js/push/web_push.js` → `js/push/alert_push.js`
