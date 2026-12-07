# assistant  `client/js/assistant/`

> **AI 비서 기능은 2026-12-07 삭제됐다**(사용자: 「AI 비서 안씀 없애도됌. 다만 다른 곳에 영향을 미치는 코드가 있는지 여부 확인 필요.」).
> 이 폴더에는 **알림 바로가기 주소를 처리하는 파일 하나만** 남았다. 폴더 이름은 옛 이름 그대로다.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `assistant_deeplink.js` | 알림을 눌러 들어온 주소 `/?assistant=ocean&layer=…` 를 읽어 해양종합정보 화면의 해당 레이어(태풍 등)를 켠다 | `cleanUrl`, `waitFor`, `activateOverlay`, `activateToggle`, `run`, `appReady` |

## 왜 이 파일은 남겼나 (지우면 안 된다)

이름과 달리 AI 비서 전용이 아니다. **태풍 푸시·위치 기반 태풍 알림을 누르면** 이 주소로 앱이 열리고, 이 파일이 태풍 화면까지 데려다준다.
- 주소를 만드는 곳: 서버 `services/typhoon_message.js`(`TYPHOON_DEEPLINK_URL`) · `routes/push.js`(`/api/push-typhoon`) · 안드로이드 `locationalert/TyphoonRadiusDecider.java`.
- 주소의 `assistant` 라는 이름은 **이미 깔린 앱이 만들어 보내므로 바꾸지 않는다.**
- `?assistant=tab|tide` 처리 부분은 AI 비서 페이지만 만들던 주소라 지금은 쓰이지 않는다(해가 없어 그대로 뒀다).

## 2026-12-07 에 지운 것

- 화면: `client/assistant.html` · `assistant_overlay_preview.html` · `js/assistant/assistant.js` · `js/assistant/memory/`(어디서도 불러오지 않던 파일).
- 서버: `routes/assistant.js`(`/api/assistant/ask·onboard·tts·style-digest·health`) · `services/assistant_log.js` · `services/user_memory.js` · `services/topic_embedding.js` · `/api/admin/assistant-log`.
- 관리자 센터: AI 탭의 「AI 비서」 하위 탭 → 「AI 사용량」(Gemini 호출량·위치 권한 상자만 남김. 테스트 호출·대화 내역 삭제).
- **남긴 것**: 안드로이드 `voice/SeagnalAssistantPlugin.java`·`memory/`(앱을 다시 빌드해야 지울 수 있다 — 불러 쓰는 곳은 없다),
  `local_server/knowledge/` 의 AI 비서용 자료(`jikgun/`·`graph/`·`data_catalog`·`phases/` 시험 도구 — 서버가 더는 읽지 않는다).
  `knowledge/build_data_catalog.js` · `knowledge/graph/build_graph.js` 와 `knowledge/phases/*_runner.py` 는 지운 파일·주소를 전제로 하므로 **이제 돌지 않는다.**

## 로드 순서

index2.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).
