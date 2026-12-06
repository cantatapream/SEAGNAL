# push  `local_server/js/push/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `alert_push.js` | 해양특보 알림 관리 모달 (발표/발효/해제/격상/직접발송/이력) | `generateMockAlertHistory`, `_invalidateHistoryCache`, `showAlertManagementModal`, `switchAlertAdminTab`, `renderAlertAdminContent`, `sendManualPushFromGroup` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 발송 이력의 분류 칸

「발송 이력」 탭(`renderHistoryTab`)은 서버가 적어 둔 분류 값(`tab`)으로 이력을 가른다.
칸: 전체 · 발표 · 발효 · 시각변경 · 해제 · 격상/격하 · **격상 가능성** · 직접 발송 · 태풍 발생/소멸 · 위치기반.

- 「격상 가능성」(2026-12-06 추가) — 「경보로 바뀔 가능성」 안내 푸시. 새 안내(`escalation`)와 시점 변경(`escalation_change`)을 한 칸에 모은다.
- 「시각변경」 — `time_ef_change` · `time_yn_change` 등 다섯 가지를 한 칸에 모은다.
- 전용 칸이 없는 분류(일부 해제 · 추가 발효 · 예비특보 등)는 「전체」에서만 보인다.
- 검사: `local_server/scripts/test_push_history_tabs_ui.js`
