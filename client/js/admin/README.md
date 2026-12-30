# admin  `local_server/js/admin/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `admin.js` | 통합 관리자 시스템 (인증, 대시보드, 특보 관리) | `getStoredAdminToken`, `saveAdminToken`, `clearAdminToken`, `setAdminAuthState`, `_getDeviceToken`, `renderUnifiedAiTab`, `renderAiForecastSubtab` |
| `admin_data_status.js` | 관리자 → 점검 → 데이터 수집현황 화면(수집 목록·현재 원천 상태·오류·복구 이력) | `renderDataCollectionTab`, `renderDataCollectionList` |
| `admin_station_briefing.js` | 관리자 → AI → 「AI 브리핑」 하위 탭(2026-11-16 시안 A2 로 정리 — 설계서 §11.10.50). 위에서부터 머리(「연안 안전 브리핑」 한 줄 · 상태 알약 · [↻] · [지금 다시 만들기](409)) → 상태 카드(숫자 3칸 다음 판·마지막 실행·처리 안 된 오류 · 칩 한 줄 AI·재사용·규칙 분석·오류·「쓴 AI」(`stats.byProvider`) · 관광지 자료 이상 없음/문제 있을 때만 펼침(§11.10.21) · 있을 때만 건너뜀(`lastRun.skipped`)·공개 예정·특보 변경 대기·실행 실패 줄 · 실행 중 진행 게이지 — 전체 막대·단계 4칸·묶음 칩·관할 칩, 2.5초마다 `status?only=progress`) → 오류 카드(세그먼트 탭 「처리 안 된 오류」 = §11.10.48 누적 유형 목록·[md로 저장]·[복사]·[남은 N개 완료 처리] / 「실행별」 = 최근 3일 실행 드롭다운·관할별 한글 풀이·[복사]·[md로 저장] §11.10.7·§11.10.31 — 0건이면 버튼 숨김) → 정시 판 기록 표(판·소요·AI·재사용·규칙·오류, 마감 걸린 판만 「마감 N곳」, 줄 누르면 실행별) → 설정(접힘 — AI 분석 스위치 `method` 'ai'/'template' · 노출 범위·묶음 단위 세그먼트 · 바뀐 곳만 스위치, AI 모델·순서는 「AI 모델 설정」 ④ 로 옮김) → 관할 하나 미리보기(접힘). 카드는 `.admin-card`, 세그먼트는 특보 관리 `.admin-sub-tabs` 꼴(`/api/admin/station-briefing/*`) | `renderStationBriefingAdmin`, `drawConfig`, `drawStatus`, `providersText`, `drawSpotFail`, `drawEditionTimes`, `mmss`, `drawProgress`, `startPoll`, `drawErrorCard`, `drawRunErrors`, `drawOpenErrors`, `runGroups`, `errorsByStation`, `codeText`, `reasonTexts`, `errorsMarkdown`, `rejectedMarkdown`, `cumulativeMarkdown`, `familyText`, `saveMarkdown`, `copyText`, `doneMark`, `drawPreview`, `nextEdition`, `collapsible`, `card` |
| `admin_news_hub.js` | 관리자 → 게시판 관리 → 「어황정보」·「오늘의 뉴스」 칸(2026-11-21 시안 8-2·8-3 — 위 3칸 [공지사항·어황정보·오늘의 뉴스]은 `admin_collect.js switchNhubAdminTab`, [게시판 관리·게시글 관리] 두 단추는 공지사항 칸에만 — 사용자 「게시판 괸리 게시글관리 선택버튼은 공지사항눌럿을때만 표출」). 어황정보: 마지막 확인·결과·보관 건수·[지금 확인] · 글마다 [원문]·[숨기기/다시 보이기]·[다시 변환]·[삭제](파일째, 다시 받지 않음). 오늘의 뉴스: 날짜 · 마지막 갱신·결과·이번 회차 받음→판정→실음·판정한 AI·받지 못한 검색어·[지금 뉴스 수집](사용자 「수집버튼은 요기에 반영」 — 수집 중이면 「수집 중…」으로 막고 15초마다 저절로 다시 그림) · 수집 검색어 칩 추가·삭제 · 실린 기사 [원문]·[숨기기/다시 보이기] · AI 가 뺀 기사 [원문]·[싣기](분류 고름 — 사용자 「뺀기사는 원문 링크 볼수있는 버튼 [원문] 반영」). 서버 `routes/news.js`·`routes/fishcond.js` 의 `/api/admin/*`(관리자 토큰). 시험 `test_news_admin.js` | `renderAdminFishcond`, `renderAdminNews`, `statBox`, `post` |
| `admin_bulletin_ai.js` | 관리자 → AI → 「AI 모델 설정」 하위 탭(2026-11-16 이름 바꿈, 종전 「AI 특보 분석」) — 맨 위 「AI 챗봇 모델」(AI 챗봇 답변 AI 순서·일반 사용자 적용·ChatGPT 실행 위치 — `ai_chat.js` `renderModelSettingsInto` 가 그림, 종전 자리 AI 챗봇 → 🤖 AI 모델) · 그 아래 「AI 특보 분석」 — ① 특보 통보문 읽기 · ② 참고사항 해석 · ③ 해상 기상 전망 색칠(2026-11-16, 종전 Gemini 고정 — 운영에서 바로 쓰임, 기본 Gemini 만)마다 AI 우선순위(▲▼·삭제·다시 추가, Gemini 는 뺄 수 없음) · 칸별 모델·노력 · ChatGPT 칸은 모델과 실행 위치(Fly 서버/VM, 연결 상태 표시). 바꾸면 바로 저장(`GET·POST /api/admin/bulletin-ai/config` → `services/bulletin_ai.js`). ⚠① 은 운영에서 아직 꺼져 있다(순서만 저장) · **④ 연안 안전 브리핑**(§11.10.51, 2026-11-16) — AI 브리핑이 실제로 쓰는 순서(처음 클로드 키2→키1→업스테이지→ChatGPT(VM)→Gemini). ④ 에만 칸별 시도 횟수 「최대 1~3번」(`data-bai-attempts`)·Gemini 모델 고르기·맨 아래 고정 줄 「규칙 분석」(`data-bai-rule`). 카드마다 `data-bai-feature`. 시험 `test_bulletin_ai_ui.js` **⑤ 격상 가능성 읽기**(2026-11-19 — 규칙이 못 읽은 「풍랑경보·태풍특보로 변경될 가능성」 문장만) · **Gemma**(2026-11-19 사용자 「젬마가 색칠하는 기능을 넣자 격상읽기는 하지말고 … 문제가 있다면 그때 내가 선택한 api가 호출하여 색칠하도록」): ③ 색칠 칸 맨 위 「먼저 Gemma」 줄(쓰지 않음·`gemma-4-26b-a4b-it`·`gemma-4-31b-it`, 같은 Gemini 키) — Gemma 가 색칠하지 못하면 아래 순서대로 이어서 부른다. 「시험 호출」 버튼(`POST /api/admin/bulletin-ai/try-model`)과 마지막 Gemma 결과(못 해서 다음 AI 가 대신했으면 붉게)를 그 줄에 보인다 · **⑥ 해상 기상 요약**(2026-11-19 사용자 「2.순서 - 전용칸 6」 — 지방청 단기 전망 카드의 「해상 기상 요약」 상자를 만드는 AI 순서. 「먼저 Gemma」가 처음부터 켜져 있고(26b — 「쓰지 않음」으로 저장하면 그대로 꺼진다) 순서 기본은 Gemini 만. 「시험 요약」 줄(`seaTrialRow` — 지방청을 골라 `POST /api/admin/bulletin-ai/try-sea-summary`): 지금 설정대로 그 지방청 글을 요약해 보고 누가 답했는지·걸린 시간·요약·원문 대조에 걸린 까닭·**답은 냈는데 못 쓴 AI 의 답 전체**(앞 4,000자 — 서버 `tried[].raw`, 2026-11-19 오후: 오류 문구가 앞 120자뿐이라 Gemma 가 왜 실패했는지 알 수 없었다)·AI 에게 준 바다 글을 보인다(저장하지 않음 — 작업 환경에 AI 키가 없어 운영 키로 여기서 확인한다)) · **⑦ 오늘의 뉴스 판정**(2026-11-21 사용자 「Ai를 통합관리자센터에 있는거처럼 선택할수있도록 해줘. Ai모델선택하는것」 — 「뉴스·공지·어황」 탭 오늘의 뉴스가 매시 기사를 판정·분류·요약할 AI 순서. ⑥ 처럼 「먼저 Gemma」(26b)가 처음부터 켜져 있고 순서 기본은 Gemini 만. 판정 코드 `services/news_judge.js` — 설계 `client/js/notice/news_hub.design.md`. ⑦ 의 「시험 호출」은 날씨 문장이 아니라 견본 기사 2건(대게 단속·반찬 나눔 행사)으로 실제 뉴스 판정을 해 「1번 4점·처벌·의무 / 2번 1점」처럼 보인다 — 2026-11-21 사용자 「왜 시험호출햇는데 기상전망을 읽은거지?」)  · **🧪 AI 비교 시험**(2026-11-23 사용자 「클로드는 하이쿠 - low, midium, 소넷 - low, midium … 업스테이지도 mini low, midium, high, pro low, midium, high로 테스트해서 … 어떤 모델이 적절한지 판단해보자」 — 맨 아래 카드 `drawCompare`: ② 참고사항 해석 · ⑥ 해상 기상 요약을 그 10가지 설정으로 같은 글(업스테이지가 실수한 글 전체 + 유형별 표본, `local_server/analysis/bulletin_survey/ai_compare_cases.json`)에 한 번씩 돌려 운영과 같은 검사로 채점. 「② 시작·⑥ 시작·둘 다 시작」(부르는 횟수를 먼저 묻는다) · 도는 동안 10초마다 설정별 표(맞음·통과 / 실패 / 실수했던 글 중 맞힌 수 / 평균 시간) · 「결과 내려받기(답 전문)」. 설정·화면에는 반영하지 않는다. 서버 `services/ai_compare_trial.js` · `GET /api/admin/bulletin-ai/compare` · `POST …/start·stop` · `GET …/report.md` · 시험 `test_ai_compare_trial.js`) | `renderBulletinAiAdmin`, `drawFeature`, `draw`, `save`, `gemmaRow`, `seaTrialRow`, `drawCompare` |
| `admin_tide_year.js` | 관리자 → 「조석」 탭(2026-11-29 사용자 시안) — 고를 수 있는 해는 올해(2027 이상)부터 적어도 2035년까지·지나간 해는 없음(2026-12-05) · 다음 해 조석 1년치 수집 게이지(단계 6줄: ① 표준항 · ①-b 앞뒤 하루 · ⑤-b 올해 남은 날 · ② 임의항 12일 · ②-c 기준항 곡선(C) · ⑤ 실측 교체 — 진행은 서버가 볼륨 파일로 세어 앱을 껐다 켜도 이어서) · 기다리는 까닭·마지막 실행의 멈춘 까닭·서버 틱 시각 · [수집 시작/이어서]·[멈추기]·[검토 세션 열기](환경 변수 없으면 [검토 지시문 복사]) · 하위 탭 6개(요약·시각 차이·높이 차이·물때 개수·자료 없음·좌표·조치 기록 — 검토 세션 보고 summary 로, 실측 교체 뒤면 전/후) · N 뱃지(세션 연결 미설정·검토 실패·사용자 결정 필요·진전 없음). 수집 중 3초·아니면 30초 폴링, 탭을 떠나면 멈춤. 서버 `routes/tide_year.js`·`services/tide_year_job.js`(설계 `tide_year_job.design.md`) · 시험 `test_tide_year_job.js` | `renderTideYearTab`, `refreshTideYearBadge`, `draw`, `subBody`, `act` |
| `admin_claude_relay.js` | 관리자 → 「클로드」 탭(2026-12-15 사용자 요청 — 클로드 앱에 들어가지 않고 세션과 주고받기) — ① 대화방(글을 쓰면 서버가 새 세션을 깨우고, 세션의 진행·답·변경 제안 링크가 말풍선으로 돌아온다 · 전달 실패면 [다시 보내기]) ② 「정하실 것」(세션이 물어 온 것에 보기 버튼이나 글로 답 — 세션이 처리하기 전에는 바꿀 수 있고, 세션이 그 답으로 처리하지 못하면 붉게 알린다) ③ 예약 작업 목록(목록을 읽을 수 있는 예약 작업이 주기마다 서버에 올린 것 — 「몇 시 기준」·주기를 보이고, 주기의 두 배가 지나면 「목록이 오래됐습니다」. 2026-12-15 저녁 고침: 앱이 깨우는 세션은 목록을 못 읽어 [현황 새로 고침] 버튼을 없앰) · 예약 작업을 누르면 하는 일과 실행 기록(시각별 줄 — 한 줄을 누르면 그 실행의 답 글이 화면 가득 찬 창에 제목·표·굵은 글씨로 그려진다 — 뒤로가기로 닫힌다, 최근 8번)이 그 자리에서 펼쳐진다(2026-12-15 밤 — 서버 `GET /api/admin/claude-relay/tasks/:id`. 답 글은 목록을 올리는 예약 작업이 옮겨 적은 사본이고, 아직 못 받은 것은 「못 받음」으로 보인다) · 다른 방(자동반영·AI 브리핑·조석) 바로 가기와 볼 일 건수 ④ 작업 보고함 ⑤ 연결 줄(어느 창구로 깨우는지 · 같이 쓰기 켜기 = 연결 시험 세션이 응답해야 켜짐 · 끄기 · 마지막 깨우기 실패 · 마지막 연결 시험 실패) ⑥ 대화 보관(방 맨 위의 「보관」 단추 — 글 칸 옆에 「대화방 닫기」로 있을 때 잘못 눌려 옮김. 보관한 방에 글을 보내면 다시 열린다). 버튼 결과를 알리는 줄은 맨 위에 붙어 있다 · 쓰다 만 글은 대화방마다 따로 · 늦게 온 옛 응답은 버린다 · 상태를 못 받으면 앞서 그린 글 위에 「못 본 것」 경고(인증 만료면 다시 로그인 안내). 글 쓰는 칸은 한 번만 만들어 다시 그려도 쓰던 글이 남는다 · 세션이 도는 중 5초·아니면 30초 폴링, 탭을 떠나면 멈춤 · N 뱃지(답 안 한 결정·전달 안 된 글) · 푸시(화면 열쇠 `claude`)를 누르면 이 탭이 열린다. 서버 `routes/claude_relay.js`·`services/claude_relay.js`(설계 `claude_relay.design.md`) · 시험 `test_claude_relay_ui.js`(실제 브라우저)·`test_claude_relay.js` | `renderClaudeRelayTab`, `refreshClaudeRelayBadge`, `draw`, `say`, `go`, `listHtml`, `roomHtml`, `act`, `setBadge` |
| `admin_api_keys.js`·`admin_api_keys.css` | 관리자 → 「API 설정」 탭(2026-12-25 사용자 요청, 시안 2 「이대로 만들기」) — 세 칸. ① 만료일: 30일 안에 끝나는 키(지난 것 포함)를 맨 위 카드로, 나머지는 발급한 곳별 묶음. 저장하면 30일 넘게 남은 키는 만료 푸시가 멈춘다(저장·푸시는 `services/api_key_expiry.js`) ② 호출 횟수: 오늘 합계·실패, 확인할 것(실패 10%·한도 80% 이상), 하루 한도를 아는 것·모르는 것, 0회·셀 수 없는 것, 맨 아래 자료 수집 6가지(보기만, [지금 받기]는 사용자가 불필요하다고 함) — 세는 곳은 `services/api_call_count.js` ③ 키 관리: 기상청 키 바꾸기, 물때 키 추가·삭제(그 줄을 눌러야 삭제가 나온다). API 를 누르면 최근 7일 횟수와 만료일이 한 창에 나온다. 검사 `test_admin_api_tab.js`·`test_api_call_count.js` |
| `admin_collect.js` | 특보 수집 테스트, 결과 팝업, 방문자 통계 차트 · 「저장소」 탭(서버 디스크·Cloudinary·GCS — 아래 「저장소」 절) | `isAdminTestMode`, `getAdminToken`, `getTestModeParams`, `renderATMStatus`, `renderATMCollect`, `renderATMForecast` |
| `admin_bulletin_watch.js` | 관리자 → 특보 관리 → 「통보문 관찰」 탭 — 방재기상플랫폼 통보문 관찰기록 내려받기, 참고사항 AI 실시간 해석 기록 내려받기(2026-11-16 — `services/bulletin_ai_live.js`), ~~참고사항 AI 시험 시작·멈춤·결과 내려받기~~(2026-12-07 화면에서 삭제 — 아래 「관리자 센터 정리」), **「특보 기준」 스위치**(2026-11-30 — 앱 특보현황·푸시를 MMIS / 통보문 중 어느 자료로 낼지. 지금 기준·**지금 MMIS와 통보문이 다른 곳(「MMIS와 상이 N개소」 — 메인 화면 [MMIS][통보문] 버튼을 없애며 이 칸으로 옮김)**·잠김·최근 보낸 푸시 표시, 바꾸기 전 확인 창. 서버 `services/warning_source.js`·`bulletin_live.js`, 설계 `local_server/services/bulletin_live.design.md`) | `renderBulletinWatchAdminTab`, `sourceText`, `diffText`, `refreshSource`, `sourceAction` |
| `admin_bulletin_decide.js` | 관리자 → 특보 관리 → 「통보문 관찰」 탭 맨 위 「⚠ 관리자 확인 필요」 상자(2026-12-01 — 참고사항 AI 가 확인 필요로 넘긴 통보문 목록: 머리에 마지막 해석·수신 시각과 경고 셋, 결정 대기 → 결정함 → 접힌 나머지)와 건 화면(겹쳐 뜨는 창: **맨 위 「통보문과 지금 앱 견주기」**(통보문이 말하는 것 / 지금 앱에 보이는 것 / 같습니다·다릅니다 — 2026-12-08) · 문제의 문장 · 통보문 원문 · 구역별 생애주기 표 · 해역·조치·일시 고르기 → 미리보기 → 반영 / **조치 필요 없음**(손대지 않고 목록에서 내림 — 종전 밑줄 글씨 「반영 안 함」을 같은 크기의 버튼으로, 앱이 이미 통보문대로면 초록으로 맨 위) / 되돌리기). 반영은 저장만 하며 앱 화면·알림은 다음 분에 나간다. 서버 `services/bulletin_admin_decide.js`(`/api/admin/bulletin-decide/*`), 설계 `local_server/services/bulletin_admin_decide.design.md`, 검사 `test_bulletin_decide_ui.js` | `mount`, `listHtml`, `commonActions`, `kstMs`, `buildBody`, `openItem`, `renderForm`, `pvHtml`, `cmpHtml`, `footHtml` |
| `admin_light_entry.js` | 관리자 센터 「가벼운 입구」(`/admin.html`, 2026-12-15 사용자 요청 — 관리자 센터만 바로 뜨는 화면)의 시작 파일. 평소 앱 화면 없이 통합 관리자 센터를 열고(로그인 안 됐으면 비밀번호 창 → 로그인 뒤 연다), 주소의 화면 열쇠(`?admin=<열쇠>` — `push_open.js adminPlan` 과 같은 표)로 그 화면까지 간다. 닫으면 [관리자 센터 열기] 바탕 화면. `&bare=1` 이면 겉 머리글·큰 탭 줄·테두리 없이 안쪽만 화면 가득(관리자 앱 안에 띄울 때 — 2026-12-16 C안). 받아 둘 자료는 특보 하나(`fetchAllData` 를 특보만 받는 것으로 바꿈). **이 파일은 index2.html 에 싣지 않는다** — 화면은 서버가 index2.html 에서 골라 만든다(`local_server/services/admin_light_page.js` · `routes/admin_light.js`). ★`js/admin/` 밖의 파일을 관리자 화면이 새로 쓰게 되면 그 서비스의 `OUTSIDE` 표에 더한다 — 상세 `admin_light_entry.guide.md` · 시험 `test_admin_light_entry.js`(실제 브라우저) | `markBare`, `problems`, `drawBase`, `openCenter`, `start` |
| `admin_location_status.js` | (역할 헤더 없음 — STEP 6 에서 작성 필요) | `readPrefFirst`, `readPos`, `fmtAgo`, `fmtAbs`, `esc`, `seaLandOf` |
| `admin_report.js` | 관리자 → 제보·신고 탭 틀(하위 탭 「관리자와 대화」·「댓글 신고」) + 댓글 신고 + 차단 관리 + 차단 창(`_blockReportUser` — 대화방·댓글 신고가 함께 씀). 2026-12-08 옛 「기능 제보」 목록·상세·답변·삭제를 지우고 그 자리를 `admin_chat.js` 에 넘겼다 | `escapeHTML`, `_reportDisplayName`, `renderUnifiedReportContent`, `_refreshAdminChatBadge`, `_loadCommentReportList`, `_blockReportUser`, `renderUnifiedBlockContent` |
| `admin_chat.js` | 관리자 → 제보·신고 → 「관리자와 대화」(2026-12-08) — 사용자별 대화방 목록(전체·안 읽음·답장 필요·종료됨 · 검색 · 5초마다 새로 받기)과 대화방(안 읽은 줄 · 내 답장 읽음/안 읽음 · 사진 3장씩 100KB 축소 · 「푸시도 보내기」 기본 켬 · [차단] · [종료]). 서버 `local_server/routes/admin_chat.js` | `renderAdminChatList` |
| `admin_subscriber_view.js` | 구독 현황 화면의 계산만(구독자 수를 합계·ANDROID·iOS 로 나눠 읽기·증감) — 화면은 `admin.js renderSubscriberTab` | `AdminSubView.val`, `diff`, `rows`, `withDiff`, `now` |
| `admin_stats_insight.js` | 「종합 통계」의 틀(주제 탭 6개: 요약·이용자·이용 패턴·특보 반응·기능·직군)과 새 화면(요약 · 「사용 상태」 접었다 펴기 · 이용 패턴 · 특보 반응 · 직군별 이용 · 기능 탭의 덧붙임). 전부터 있던 화면(구독 현황·방문자·사용량·직군 분포)은 그대로 불러다 넣는다 — 아래 「종합 통계 새 짜임」 절 | `AdminStatsInsight.render`, `switchTab`, `mountUseStatus`, `highlights`, `alertCat`, `featName` |
| `admin_survey.js` | 통합 관리자 센터 - 설문조사 탭 UI (생성/현황/결과분석/이력관리) | `renderUnifiedSurveyContent`, `escSvAttr`, `renderSurveyCreateTab`, `renderQuestionsList`, `renderSurveyStatusTab`, `_reloadSurveyStatusKeepPage` |
| `admin_trigger.js` | 관리자 트리거(15회 클릭), 공지/점검/오류 팝업 | `initAdminTrigger`, `checkNoticeStatus`, `showAdminNoticeModal`, `loadPromoListForNoticeLegacy`, `requestNoticeUpdate`, `showNoticePopup` |
| `cctv7.js` | (역할 헤더 없음 — STEP 6 에서 작성 필요) | `toggleCctvEditMode`, `handleCctvEditClick`, `_selectEditFeature`, `_moveSelectedFeature`, `_clearEditSelection`, `_updateEditPanel` |
| `pagination_helper.js` | 관리자 리스트 화면용 공용 페이지네이션 UI helper | `buildPageList`, `renderStandardPagination`, `resolveScrollTarget`, `normalize` |

## 점검 탭 — 선택 차단 트리 (2026-09-10 갱신)

`admin.js` 의 `featureTree` 가 관리자가 고를 수 있는 "잠글 기능" 목록이고, 실제로 잠그는 코드는
`client/index2.html` 의 `applyFeatureBlocks()`(버튼·탭·아코디언 매핑)와 `survey_user.js`(설문 팝업)다.
**트리에 id 를 더하면 같은 커밋에서 그 매핑에도 더한다** — 빠지면 `local_server/scripts/test_maintenance_tree.js`
(verify_all)가 실패한다. 화면 접근만 막는 것이 목적이라 서버 API 는 막지 않는다(사용자 확정 2026-09-10).
점검 중 "푸시 알림 차단"은 특보 푸시·태풍 푸시·**위치기반 특보 알림**(`services/location_alert_dispatch.js`) 모두에 적용된다.

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## AI 사고예측 → 오류현황

> ⚠**위치 바뀜 (2026-10-15)** — 이 화면은 이제 **점검 → 데이터 수집현황**의 「현재 원천 상태」·「오류·복구 이력」 하위 탭이다(아래 절). AI 탭에서는 빠졌다. 사용자 원문: 「빠져서 점검 탭 아래로 가는게 맞음」. 아래 설명의 내용(필터·색·상세)은 그대로 맞다.

기존 통합 관리자 인증으로 로그인한 뒤 **AI → AI 사고예측 → 오류현황**에서 현재 원천 상태와 오류·복구 이력을 확인한다. `renderAiForecastSubtab`은 `GET /api/admin/risk-forecast/errors`를 호출한다. 기존 `adminAwareFetch`가 토큰을 붙이고 401을 처리한다. 원천·상태 필터, 30건 페이지, 수동 새로고침을 제공하며 KST 시각과 최종 상태 확인 시각을 표시한다. 탭을 떠난 뒤 늦게 도착한 응답은 무시한다. 비밀번호를 새로 만들거나 코드에 넣지 않는다.

**필터는 두 구역에 함께 걸린다(2026-10-15 수정).** 전에는 서버 `risk_error_history.list()`가 원천·상태 조건을 이력(`data`)에만 걸고 현재 상태(`current`)는 그대로 돌려줘, 원천을 골라도 위쪽 「현재 원천 상태」가 바뀌지 않았다(사용자 지적 「필터가 제대로 작동하지 않는다」). 지금은 원천·상태가 현재 상태와 이력 둘 다를 거르고, 기간(`from/to`)만 이력 전용이다. 상태 선택지에 「비운영 기간」(`offseason`)도 넣었다.

**모양**: 같은 AI 탭의 AI 비서·서버 로그와 같은 어두운 상자·버튼·선택칸 꼴을 그대로 쓴다(새 CSS 없음, 인라인 스타일). 원천마다 카드 한 장, 왼쪽 띠와 상태 배지 색은 정상 초록 `#34d399`·자료 오래됨 노랑 `#fbbf24`·일부 실패 주황 `#fb923c`·수집 실패 빨강 `#f87171`·자료 없음 회색 `#94a3b8`·비운영 기간 청록 `#22d3ee`. 카드 안은 「마지막 정상 수집·최신화 확인·분류·상세」(이력은 「기록 시각·최초 감지·분류·상세」)를 이름 칸/값 칸 두 줄로 맞춘다. 분류가 상태와 같은 말(`stale`·`missing`)이면 겹치므로 생략한다. 조건에 맞는 것이 없으면 각 구역에 빈 안내가 나온다. 검사: `test_risk_errors_filter_ui`(실제 라우터 + Chromium, 380px).

**「일부 실패」(`partial`, 2026-10-15)** — 자료는 저장되어 쓰이고 있지만 일부가 빠졌다는 뜻이다. 지금은 **행사** 수집에서 Gemini 보충검색이 일부 시도(시·도)에서 실패했을 때만 쓴다(분류 「Gemini 일부 실패」, 상세에 「시도 실패 경상남도(Gemini 호출 실패)」처럼 시도와 사유). 실패한 시도는 다음 03:20(또는 재기동)에 그 시도만 다시 묻고, 모두 성공하면 이력에 「복구」가 남는다. 사용자 원문: *"우리 앱에 저장실패했다는 내용을 알려야하겠지? 우리 기능 중 오류를 기록하는 기능이 있잖아? 서버 기록 말고. 통합관리자 센터에서."* 상태 선택지에도 「일부 실패」가 있다. 검사: `test_risk_errors`·`test_risk_errors_filter_ui`·`test_risk_collectors` 9·`test_risk_history_sources`.

**「일부 실패」 갱신(2026-10-15 D7·3차 검토)** — 위 「Gemini 보충검색이 일부 시도에서 실패했을 때만」·「분류 Gemini 일부 실패」는 낡았다. 지금은 행사 수집의 실패한 부분(Gemini·카카오로 실패한 시도, 공식 목록 받기·공식 행사 위치 연결)이 있으면 「일부 실패」이고, 분류는 원인별 고정 이름이다: `행사 일부 실패 — Gemini` / `— 카카오` / `— 공식 목록`, 여러 원인이면 `— Gemini·카카오` 처럼 묶음(원인을 모르는 옛 상태 파일은 `행사 일부 실패`, 이 변경 전 이력의 `Gemini 일부 실패` 도 그대로 읽힌다). 원인이 바뀌면 이력에 「문제 변경」이 남는다. 상세 예: `공식 목록 다시 받기 실패(HTTP 500) · 저장된 행사 유지(공식 목록 마지막 성공 10-01 03:20 KST) · 시도 실패 10곳(카카오 키 없음(설정))` — 실패 시도는 사유별로 묶고(3곳까지 이름) 200자를 넘지 않게 줄인다. **지난 달 닫기**: 1분 감시가 더 보지 않는 지난 달 행사의 문제 상태(일부 실패·실패 등)는 이력에 **「수집 종료」**(상태 배지 「비운영 기간」, 상세 「지난 달 — 더 수집하지 않음(마지막 상태: …)」)를 남기고 현재 상태에서 빠진다 — 종전엔 약 3개월 동안 현재 상태에 남았다(`phaseName`: recovered 사건인데 상태가 offseason 이면 「수집 종료」). 검사: `test_risk_errors`(지난 달 닫기·원인별 분류)·`test_risk_errors_filter_ui`(수집 종료 표시)·`test_risk_collectors` 19~23.

원천 상태에 「**상세**」 줄이 붙으면 수집기가 남긴 실패·제외 사유다(2026-10-15, 현재 실시간 선박 교통만). 예: 「API HTTP 503 · 웹 invalid response(접속 페이지에 보안 토큰 없음)」, 「API 2줄: 밀집도 범위 밖(척수는 유지) 1, 격자번호 형식 1」. 고정 문구와 숫자뿐이라 키·주소는 나오지 않는다.

원천 목록에는 2026-10-15부터 **해구별 시정 예측**(`visibility`)이 포함된다. imgList 확인이 3회 연속 실패하면 「수집 실패」, 마지막 래스터 수집이 36시간을 넘으면 「자료 오래됨」으로 보이며, 「마지막 정상 수집」에 마지막 수집 시각이 나온다. 경계와 근거는 `00_docs/operations/risk-forecast-error-history.md`.

## 저장소 탭 (2026-11-15 — 종전 「외부 저장소」)

운영 서버 디스크가 꽉 차(ENOSPC — `df` 974M 중 947M) 23:00 판 브리핑을 저장하지 못한 뒤 사용자 결정(원문): 「통합 관리자 센터에 "외부 저장소"라는 곳이 있는데, 그 탭 이름을 저장소로 바꾸고 그 안에서 종류별로 내용을 나눠서 표출할 수 있도록 하자. 또한 80%가 넘으면 푸시 알림을 보내는 방안은 좋은 것 같아. 그리고 80%가 넘으면 그 저장소라는 곳에 n 뱃지가 붙도록 해줘.」

| 칸 | 무엇 | 그리는 함수 / 서버 |
|---|---|---|
| 서버 디스크(Fly 볼륨 `local_server/data`) | 사용량 게이지(df 와 같은 식 — 사용 ÷ (사용 + 남은 양)) · 남은 공간 · 디스크 크기 · 마지막 자동 점검(없음·실패도 그대로) · 80% 넘음 알림 기록 · **종류별 크기**(data/ 바로 아래 이름으로 나눔 — 펼치면 폴더·파일 이름·크기·파일 수) | `admin_collect.js _renderDiskCard` → `GET /api/admin/disk-usage`(`services/disk_usage.js snapshot`) |
| 클라우드 저장소 | 종전 그대로 Cloudinary · Google Cloud Storage 카드 | `_renderCloudinaryCard`·`_renderGcsCard` → `GET /api/admin/storage-usage` |

- **80% 알림**: 운영 서버(`FLY_ALLOC_ID`)가 10분마다 디스크를 재어(`disk_usage.start` — 첫 점검은 켜진 뒤 1분) 80% 이상이면 관리자 푸시 1통. 사용률은 df 와 같은 식·같은 올림(정수 %). 75% 아래로 내려갔다가 다시 넘을 때만 또 보낸다(79~81% 를 오가며 반복되지 않게). **실제로 1대 이상에 전달됐을 때만** 「보냄」으로 적고(`data/disk_usage_alert.json` — 서버가 다시 켜져도 같은 상태로는 다시 안 보냄), 전달 0건·실패면 화면에 「보내지 못함」을 띄우고 다음 점검 때 다시 보낸다. 스테이징(앱 이름이 `seagnal-server` 가 아님)은 제목 앞에 `[앱 이름]`.
- **독립 검토(2026-11-15)** 반영: 보내기 전에 「보냄」을 적던 것(한 통도 안 갔는데 화면은 「보냄」) · 반올림(79.x% 에서 df 는 80%) · 못 잴 때 뱃지 꺼짐 · 게이지 분모와 「크기」 칸이 달랐던 것 · 상태 파일 바로 덮어쓰기 · 분류 이름 누락.
- **N 뱃지**: 관리자 센터를 열 때 `refreshStorageBadge` 가 `GET /api/admin/disk-usage?only=summary`(폴더를 훑지 않는 가벼운 응답)로 80% 이상이면 「저장소」 탭에 공지사항과 같은 `.new-badge` 「N」. 디스크를 재지 못했을 때도 켠다(「80% 미만」과 「못 잼」이 같아 보이지 않게 — 탭 안에 사유). 탭을 열어 다시 재면 그 값으로 다시 맞춘다.
- **종류 나누기는 이름 기준**(`disk_usage.CATEGORIES`)이라 틀릴 수 있다 — 그래서 종류 아래에 실제 이름을 함께 보인다. 모르는 이름은 「기타」.
- 검사: `test_disk_usage`(사용률 식 · 알림 규칙 표 행마다 · 재기 실패 · 다시 켜진 서버 · 종류별 크기 · 화면 카드 · N 뱃지 · 탭 이름).

### 백업의 게시물 사본은 글과 사진을 나눠 올린다 — 아무것도 지우지 않는다 (2026-12-06)
매일 00:05 KST 백업(`local_server/cloud_backup.js performBackup` — 게시물·팝업 공지·조회수·방문자·사용량·조석 설정·설문·구독자 등을 구글 저장소 버킷 `seagnal-server-backup` 의 날짜 폴더 `backup_YYYYMMDD/` 로)은 **쌓이기만 한다**(무료 한도 5GB). 그 가운데 게시물 파일(`promo.json`)만 크다.

**사용자 결정의 흐름(원문)**: 「30일치로 하자」 → 「게시물에 대해서만 30일 백업해줘 나머지는 그대로 유지하고」 → (메인 반영 도중 멈추고) 「혹시 지우지 않고 고밀도로 압축해서 보관하는 방법은 있니? 그러면 얼마나 차이가 나겠니?」 → 「2로」(= 30일 삭제는 빼고, 사진은 한 번만 · 글은 매일). **오래된 사본을 지우는 코드는 메인에 나간 적이 없고 지금 코드에도 없다.**

**까닭(실측 2026-12-06, 운영 `GET /api/promo` 9,493,743바이트 · 글 60편)**: 98.0% 가 글 속 사진 99장(`data:image…;base64,…`)이다. 사진은 한 번 올리면 안 바뀌는데 종전에는 같은 사진을 날마다 통째로 다시 올렸다. 통째 압축은 6.26~6.49MB 로 약 32~34% 만 준다(사진은 이미 압축된 것). 사진을 빼면 글 부분은 187,114바이트다.

| 무엇 | 어디에 | 언제 |
|---|---|---|
| 사진 한 장(글 속 `data:image…` 글자열 그대로, gzip) | `promo_images/<그 글자열의 sha256>.txt.gz` | 버킷에 아직 없을 때 한 번만 |
| 글(사진 자리에 표식 `promoimg:sha256-<64자>`, gzip) | `backup_YYYYMMDD/promo_slim.json.gz` | 날마다 |
| 통째 사본 `backup_YYYYMMDD/promo.json` | (종전 방식) | 나눠 올리기에 **실패한 날만** — 그리고 이 변경 전의 날짜들 |

같은 운영 자료를 진짜 구글 SDK(가짜 서버)로 올려 본 결과: 사진 99장 6,364,397바이트(한 번) + 글 59,648바이트(매일). 이튿날 같은 내용이면 요청은 목록 1번 + 글 1번뿐.

| 경우 | 동작 |
|---|---|
| 보통 날 | ①나눈 것을 다시 합쳐 **원본 파일과 바이트까지 같은지** 확인 ②버킷에 없는 사진만 올림 ③글을 올림(사진이 먼저 — 글이 올라가 있으면 그 글의 사진은 다 있다) |
| 다시 합친 것이 원본과 다름(파일에 UTF-8 이 아닌 바이트 · 원래 글 속에 표식 꼴이 들어 있음) | 나눠 올리지 않고 종전처럼 통째로 올림 + 관리자 푸시 「백업 확인 필요」 |
| 사진·글 올리기나 사진 목록 조회가 잠깐 실패(한 번) | 한 번 더 해 보고 되면 그대로 나눠 올림(통째 사본·푸시 없음) — 구글 SDK 는 올리기를 한 번 하고 나면 그 연결의 자동 재시도를 꺼 둔 채 되돌리지 않는다(7.19 `file.js save` · 독립 검토가 재현, 다시 돌려 확인) |
| 두 번 다 실패 | 글은 올리지 않고 통째로 올림 + 푸시(사진이 빠진 글이 올라가지 않는다) |
| 다른 파일 올리기가 실패 · 올린 파일이 하나도 없음 | 푸시 「백업 확인 필요」(고쳐질 때까지 참인 상태라 날마다) |
| 게시물 파일이 없음 | 건너뜀(푸시 없음) |
| 글을 지우거나 고침 | 옛 날짜의 글은 옛 사진을 그대로 가리킨다 — 사진은 지우지 않으므로 옛 날짜도 그대로 되살아난다 |

- **되살리기**: `restorePromo(버킷, 'backup_YYYYMMDD')` 가 글을 받고, 표식마다 사진을 받아 이름(sha256)과 내용이 맞는지 확인한 뒤 합친다 → 그날 `promo.json` 과 바이트까지 같다. 통째 사본만 있는 날짜(옛 방식·실패한 날)는 그것을 그대로 준다. 손으로는 **운영 서버 안에서**(백업 인증키가 거기에만 있다) `node local_server/scripts/restore_promo_backup.js backup_YYYYMMDD <받을 파일>` — 새 파일로만 쓰고 이미 있는 파일은 덮어쓰지 않는다. 서버의 `data/promo.json` 은 건드리지 않는다(넣을지는 사람이 정한다). ⚠구글 저장소 화면에서 파일 하나만 내려받아서는 되살릴 수 없다(글과 사진이 따로다).
- **화면**: 저장소 → Google Cloud Storage 카드 맨 아래 「게시물 사본 — 글은 매일 · 사진 N장은 한 번만 저장 · 마지막 저장 … · 지우지 않고 전부 보관」(`_renderGcsPromoLine`). 서버(`cloud_backup.js promoBackupStatus` → `routes/admin.js storage-usage` 의 `promoSlimLatest`·`promoWholeLatest`·`promoImages`)가 「백업이 돌았다」는 기록이 아니라 **버킷에 지금 있는 파일 이름을 직접 센다.** 주황 경고 넷: 아직 한 번도 나눠 올린 적 없음(배포 뒤 첫 00:05 전까지는 이것이 보인다) · 통째 사본이 더 최근(나누기에 실패한 날) · 최근 백업에 게시물 사본이 없음 · 마지막 저장이 이틀 넘게 전(`promoSlimAgeDays` ≥ 2 — 백업이 아예 멈춘 것이 「정상」으로 보이지 않게). 푸시 「백업 확인 필요」는 관리자 기기가 등록돼 있을 때만 닿으므로(`sendAdminPush` 는 보낼 곳이 없어도 던지지 않는다) 이 줄이 두 번째 길이다.
- **용량**: 게시물 몫은 하루 약 0.06MB + 새 사진으로 준다. 방문자·설문·구독자 등 **다른 파일은 종전처럼 날마다 통째로 쌓인다**(그 몫이 하루 얼마인지는 재지 못했다). 이 변경 전에 쌓인 통째 사본도 그대로 남는다(지우지 않는다).
- **알고 둔 것**: ⓐ이미 버킷에 있는 사진은 **이름만 보고 믿는다**(내용은 다시 안 본다). 올리는 순간의 손상은 SDK 의 crc32c 확인이 잡고, 그 뒤 누가 바꾼 것은 되살릴 때 sha256 대조에서 던진다. 사진 하나가 사라지거나 바뀌면 그 사진을 쓰는 **모든 날짜**가 되살릴 수 없게 된다(날마다 통째로 두던 종전에는 없던 성질). ⓑ같은 날짜에 글(slim)과 통째 사본이 함께 있으면(하루에 두 번 돌고 한 번이 실패한 경우) `restorePromo` 는 글 쪽을 고르고 화면은 정상으로 보인다 — 어느 쪽이 나중인지는 가리지 않는다(백업은 하루 한 번이다). ⓒ게시물 글 속에 `promoimg:sha256-<64자>` 꼴 문장을 쓰면 그 글이 있는 동안 날마다 통째 사본 + 푸시가 된다(안전한 쪽으로 실패). ⓓ원본 파일이 올바른 JSON 인지는 보지 않는다 — 읽은 그대로 올린다(종전과 같다).
- **확인 못 한 것(운영에서만 알 수 있다)**: ⓪버킷에 **수명주기 규칙(오래된 객체 자동 삭제)·객체 버전 관리**가 걸려 있는지 — 오래된 것을 지우는 규칙이 있으면 한 번만 올린 사진이 먼저 사라져 옛 날짜를 되살릴 수 없게 된다(오늘 글의 사진은 다음 날 다시 올라가 스스로 고쳐진다). 저장소 카드의 사진 수가 줄어드는지로 알 수 있다. ①버킷에 지금 며칠 치가 쌓여 있는지 ②서버 디스크의 실제 `promo.json` 크기(위 숫자는 앱이 내려주는 `GET /api/promo` 응답으로 쟀다) ③진짜 구글 서버에서의 올리기 — 진짜 SDK 클래스를 가짜 서버에 물려 본 것이다. 첫 실행(사진 99장을 차례로 올린다 — 걸리는 시간은 재지 못했다) 결과는 저장소 카드 줄로 확인한다.
- **독립 검토 2각도(2026-12-06, sonnet)**: 되살릴 수 없게 되는 결함은 둘 다 재현하지 못했다(운영 자료 실물로 나누기→합치기 바이트 동일, 진짜 SDK 로 2,500개 목록 쪽 나눔·`exists`/`download` 꼴·올린 내용이 gzip 버퍼 그대로이고 내려받을 때 자동으로 풀리지 않음 확인). 반영한 것: SDK 자동 재시도가 꺼지는 것 → 한 번 더 시도 · 백업이 멈춘 것이 화면에서 정상으로 보이던 것 → 며칠째 경고 · `storage-usage` 응답 설명에 새 칸 · 위 「알고 둔 것」.
- 검사: `test_backup_promo_split` 22건(나누기·합치기 · 올리는 순서 · 되살리면 바이트까지 같음 · 잠깐의 오류는 한 번 더 · 어긋날 때 통째로+푸시 · 화면 줄 · 지우는 호출이 소스에 없음 — 일부러 망가뜨린 16가지가 모두 실패로 잡힘).

## 점검 → 데이터 수집현황 (2026-10-15)

관리자 센터 **점검** 탭의 네 번째 하위 탭. 그 안에 하위 탭이 셋 있다(마지막으로 연 탭을 기억 — `localStorage seagnal_datastatus_subtab`).

| 하위 탭 | 무엇 | 그리는 함수 / 서버 |
|---|---|---|
| 수집 목록 | 앱이 모으는 데이터마다 카드 한 장, 출처별 묶음 | `admin_data_status.js renderDataCollectionList` → `GET /api/admin/data-collection`(`routes/data_collection.js` → `services/data_collection_status.js`) |
| 현재 원천 상태 | 종전 「AI 사고예측 → 오류현황」의 위쪽 구역 | `admin.js renderAiForecastSubtab(host, {view:'current'})` |
| 오류·복구 이력 | 종전 화면의 아래쪽 구역(「일부 실패」 포함) | `renderAiForecastSubtab(host, {view:'history'})` |
| CCTV 작동현황 (2026-12-07) | 서버가 30분마다 확인한 기관별 나옴·안 나옴·모름과 안 나오는 카메라 목록. 점검 기록 없음·70분 넘게 점검 없음·읽기 실패를 정상과 구분해 알린다 | `admin_data_status.js renderCctvStatus` → `GET /api/cctv-status`(`routes/cctv_seafog.js` ← `services/cctv_status.js snapshot`) · 검사 `test_cctv_status_admin` |

②·③은 종전 화면을 그대로 쓰고(합치지 않음) `view` 로 한 구역만 그린다. `view` 를 안 주면 두 구역을 함께 그린다(검사 `test_risk_errors_ui`·`test_risk_errors_filter_ui` 가 그 꼴을 본다).

**사용자 확정(2026-10-15, 원문)**: 「1-목록범위 : 앱 수집 데이터 전체 2-공식 갱신 시기 - 추천대로 3-빠져서 점검 탭 아래로 가는게 맞음 4- 맞아.」
→ ①앱이 모으는 데이터 전체(1단계 위험예측 자료 11종, 2단계 그 밖) ②공식 갱신 시기는 근거가 있는 것만, 없으면 「확인 필요」, 직접 잰 값은 「실측」 ③점검 탭 아래 ④이름 끝에 출처 「○○ (기상청 MMIS)」.

**목록표(manifest)** — `local_server/config/data_collection_manifest.json`. 새 데이터는 `items` 에 한 줄만 더하면 화면에 나온다. 칸의 뜻은 파일 맨 위 `_about`. 근거(`evidence`)는 `{file, quote}` 로 적고, 서버가 그 인용을 찾아 줄 번호를 매번 센다(줄이 밀려도 낡지 않음). 출처 표기 없는 코드 주석은 근거로 치지 않고 `reference`(「참고」)에만 둔다.

**카드 칸**: 공식 갱신 · 우리 수집 시각(코드 일정) · 마지막 수집 · 자료 기준 시각(판·예보 날짜·API 등록시각 — 파일에 있을 때만) · 다음 기대 시각 · 상태 근거 · 상세 · 근거 보기(받는 곳·근거 파일:줄·상태를 읽은 곳). 읽을 곳이 없으면 「기록 없음」.

**상태 판정**(`data_collection_status.itemStatus`):
- 위험예측 원천(1단계)은 오류현황의 현재 상태를 그대로 쓴다(같은 화면 묶음에서 같은 뜻).
- 그 위에, **다음 기대 시각 + 여유(`graceMinutes`)가 지났는데 새 자료가 없으면 노랑(자료 오래됨)**. 다음 기대 시각은 ⓐ판 주기가 근거로 확인된 것(`basisCycleHours`, 지금은 해구 예보 12시간)은 「판 시각+주기」 뒤 첫 수집 회차 ⓑ하루 한 번 자료(`oncePerDay`)는 다음 날 첫 회차 ⓒ마지막 확인 기준(`nextFrom:'checked'` — 판이 바뀔 때만 다시 받는 시정·강풍·공식 사고예보) ⓓ그 밖은 마지막 수집 다음 회차. 다음 시각을 정할 수 없으면(`nextFrom:'none'` — 너울·행사) 이유만 보이고 판정하지 않는다.
- 여유가 없으면 수집 한 번 도는 몇 분 동안에도 노랑이 켜진다.
- 2단계는 `scheduler.getStatus()` 가 「실패」이고 새 자료도 없으면 빨강(수집 실패). 1회 실패만으로는 빨강이 아니다(상세에 「마지막 시도 실패」). `scheduler.js` 는 require 하면 수집이 시작되므로 이미 불러온 경우(`require.cache`)만 읽는다. 바다낚시·바다갈라짐·갯벌·스쿠버·해수욕은 `getStatus()` 가 한 카드로 합쳐 내보내 개별 실패를 못 읽는다 — 시각 판정(노랑)만 한다.
- **이안류·기상청 MMIS 수집 실패 기록(2026-10-15)** — 이안류·특보·강풍·너울·MMIS 관측 4종(기상부이·파고부이·등표·시정계)은 수집기가 매 시도의 성공·실패를 `services/collect_fail_alert.js` 에 알리고, 그 기록(`data/collect_fail_alert.json`, 재기동에도 남음)이 상세에 「마지막 수집 실패: HTTP 503 (연속 2회, 10-15 11:13 KST부터)」로 보이고, 연속 실패 중이면 파일 시각과 무관하게 빨강(「수집 실패 중(연속 N회)」 — 이안류는 실패해도 새 시각으로 파일을 쓰기 때문). 관리자 푸시가 전달되지 않았으면 「관리자 푸시 미전달: … (시각)」 한 줄(시정 예측 포함). 시정 예측의 실패 줄은 `vsby_check_state.json` 이 이미 보이므로 겹쳐 적지 않는다. 같은 기록으로 **관리자 푸시**가 실패 시작 때 1번·복구 때 1번 나간다(시정 예측만 연속 3번 실패해야. 특보는 실패가 5분 이상 이어져야 — 2026-10-17 사용자 확정, 그 전에 풀리면 실패·복구 모두 안 보냄. 너울은 12시간 넘게 복구 안 될 때만, 문장에 발생 시각 「발생 11/22 14:11 · 12시간 넘게 복구 안 됨」 — 2026-11-22 사용자 확정. 화면 빨강은 첫 실패부터 그대로). 사용자 원문: 「이안류, mmis는 데이터를 호출했을 때 받아올 수 없다면 그 때 알려줘 보통 천기가 그런 경우가 많아.」 설계·「실패」 정의 표: `00_docs/operations/collect-fail-alert.md`. 검사: `test_collect_fail_alert`·`test_data_collection_status`.

**해구 예보 예**: 00UTC 판(09시 KST)을 가진 채 12UTC 판이 없으면 22:00 KST 부터 노랑(2026-10-16부터 수집은 30분마다 — 다음 기대 21:00 회차 + 여유 60분이라 노랑 시각은 종전과 같다. 기상청 API허브 답변 「생성하는데 6시간 이상이 소요될 수 있습니다」, 사용자 「그냥 아무런 변화 없이 30분에 한번 점검하도록」). 수집기는 「새 판 없음, 기존 판 유지」를 `data/zone_forecasts_status.json` 에 남기고(`services/zone_forecast_guard.js`), 찾은 판이 가진 판보다 오래되면 덮어쓰지 않는다.

검사: `test_data_collection_status`(목록표 규칙·근거 인용 실재·시각 읽기·다음 회차·판정·실제 관리자 인증 401/200·503) · `test_data_collection_ui`(실제 라우터+Chromium 380px — 하위 탭 셋·출처 묶음·배지 색·확인 필요·기록 없음·늦은 응답 무시·AI 탭에서 빠졌는지) · `test_zone_forecast_guard`.

## 종합 통계 → 구독 현황 — 실제 수신자 기준 (2026-11-18)

`admin.js` `renderSubscriberTab()`. 종전의 큰 숫자는 구독자 명단(`data/subscriptions.json`)의 **줄 수(등록표 개수)** 였다 —
알림을 꺼 둔 사람·앱을 지운 기기·바뀌기 전 옛 등록표가 그대로 세어졌다.

| 화면 | 뜻 | 어디서 오나 |
|---|---|---|
| 큰 숫자 「실제 수신자」 | 앱에서 알림 켬(`options.master !== false`) + 폰 권한이 꺼졌다는 보고 없음(`osPermission`) + 같은 기기(`deviceId`)는 1명 | `GET /api/push-subscriber-stats` `activeSubscribers` |
| 등록 기기 · 알림 끔 · 폰 권한 꺼짐 · 최근 30일 접속 | 명단 줄 수 · 앱에서 끈 줄 수 · 앱에서는 켰지만 폰 권한이 꺼졌다고 알려 온 줄 수 · 실제 수신자 중 30일 안에 앱을 연 사람(`updatedAt`) | 같은 응답 `totalSubscribers`·`masterOffCount`·`osBlockedCount`·`recent30Count` |
| 증감·그래프·표 | 일별 기록의 `active`(없는 옛 날짜는 `total`) | `GET /api/subscriber-history` |
| 구독 유지율 | 신규(`subscribe`) 대 이탈(`unsubscribe`+`expired`). `replaced`(같은 기기 등록표 교체)·`backlog`(첫 정리 때 나온 묵은 것)는 세지 않는다. 세 번째 칸은 기준이 바뀐 날 이후만 | `GET /api/subscriber-events` |
| 죽은 등록표 점검 카드 | 마지막 점검이 언제·어떻게 끝났나 + [검사만]·[검사 후 정리] | `GET/POST /api/admin/subscriber-audit` |

- 서버 본체는 `local_server/services/subscriber_audit.js` — 세기(`countSubscribers`)·사건 구분(`subscribeEventType`)·지우기(`removeDead`)·점검(`runAudit`).
  발송 뒤 정리(`routes/push.js` 2곳)와 매일 KST 23:40 자동 점검(`server.js`)이 **같은 `removeDead`** 를 쓴다.
- 점검은 FCM 에 「검사만」(dry-run) 요청이라 **실제 알림이 가지 않는다.** 「영구히 죽음」 코드 둘만 지우고, 그 밖의 오류는 「확인 못 함」으로 세기만 한다.
- **한 건도 「살아 있다」고 확인되지 않으면 아무것도 지우지 않고 실패로 남긴다** — firebase-admin 이 FCM 의 일반 404 도 「등록표 죽음」과 같은 코드로 돌려줘, 이 확인이 없으면 FCM·인증 오류 한 번에 명단 전체가 지워질 수 있다. 자동 점검이 실패하면 관리자 푸시가 간다.
- 사건(신규·해지·이탈)은 줄 단위가 아니라 **「실제 수신자 수」가 바뀐 만큼**으로 정한다 — 사건 합계와 숫자가 어긋나지 않게.
- 카드의 「마지막 정리」가 26시간 넘게 옛것이면 빨갛게 뜬다(밤 자동 점검이 실패했거나 안 돈 것).
- **독립 검토(2026-11-18)** 반영: 전체 삭제 안전장치 · 전부 「확인 못 함」을 성공으로 적던 것 · 같은 기기 줄이 여럿일 때 사건이 수와 어긋나던 것 · 검사만 누르면 자동 점검 실패가 가려지던 것 · 기준이 다른 날끼리 빼던 전월·전년 대비 · 오류 글 이스케이프.
- 기준이 바뀐 날(일별 기록에 `active` 가 처음 생긴 날) 앞뒤로 숫자가 한 번 내려간다 — 화면에 그 날짜를 적어 둔다.
- **폰 권한 꺼짐 보고**: 앱이 서버에 구독 정보를 보낼 때마다 폰의 알림 권한 상태(`osPermission`)를 함께 보낸다(`client/capacitor-plugins.js subscribeUser`). 권한이 꺼진 채 앱을 켜면 등록 이벤트가 없으므로, 토큰을 가진 기기는 그 자리에서 한 번 보낸다. **세는 데만 쓰고 발송에서는 빼지 않는다** — 권한을 다시 켜고 앱을 아직 안 연 사람에게도 푸시가 가야 한다.
- 알 수 없는 것: 폰 권한을 끄고 **앱을 한 번도 안 연** 경우(앱이 알려 줄 기회가 없다), 옛 화면 코드가 남아 있는 기기(값을 안 보낸다 — 받는 것으로 센다), 앱을 지운 직후(FCM 도 며칠 뒤에 안다).
- 시험: `local_server/scripts/test_subscriber_audit.js` (`verify_all.sh` SUITES 등록).

## 공지·게시판·파일 올리기 쓰기는 관리자 열쇠가 필요하다 (2026-12-06)
`admin.js` 의 fetch 래퍼(`adminAwareFetch`)가 `/api/admin/*`·푸시 주소에 더해, `routes/content.js` 의 쓰기 주소(게시글 `/api/promo` · 팝업 공지 `/api/notice(s)` · 게시판 종류 `/api/boards` · 파일 올리기 `/api/upload(-file)`)의 **POST·DELETE** 에도 `X-Admin-Token` 을 붙인다. 읽기(GET)에는 붙이지 않는다.
- 이 파일들의 호출처: `admin_collect.js`(공지 저장·삭제, 게시판 추가·순서·삭제, 게시글 삭제) · `admin_trigger.js`(공지 등록·내림) · `notice/board/promo.js`(게시글 저장·삭제, 첨부 올리기).
- 공지 저장(`saveNoticeUnified`)·게시판 순서 바꾸기는 종전에 실패해도 아무 표시가 없었다 → 거절되면 알림을 띄운다.
- 상세·주의(배포 전부터 켜 둔 앱)와 시험은 `client/js/notice/board/README.md` 의 「쓰기는 관리자만」 줄.

## 제보 → 「관리자와 대화」(1:1 대화) (2026-12-08 — 사용자 확정 시안대로)

- **무엇이 바뀌었나**: 사용자가 봉투 단추로 보내던 「제보」와 관리자 「답변 팝업」이 없어지고, 사용자(기기)마다 대화방 하나가 생겼다.
  사용자 화면 `engagement/report_user.js` · 관리자 화면 `admin_chat.js`(제보·신고 탭의 첫 하위 탭) · 서버 `local_server/routes/admin_chat.js`.
- **사용자 확정 사항**: 이름 「관리자와 대화」 · 사용자별 방 하나 · 새 메시지는 방(관리자는 목록·방)을 보는 동안만 5초마다 확인(앱을 닫거나 뒤로 보내면 멈춘다) ·
  사람마다 파일 하나로 저장 · 사진 한 번에 3장(각 100KB 이하로 자동 축소, 총 개수 제한 없음) · 관리자 답장 「푸시도 보내기」 기본 켬, 사용자가 보내면 매번 관리자에게 푸시 ·
  [종료]는 관리자 정리용(누가 새로 쓰면 다시 열린다) · 목록 필터 전체/안 읽음/답장 필요/종료됨 · 새 답 알림 = 푸시 + 봉투 단추 빨간 숫자 + 방 안 「새 메시지」 줄 · 옛 답변 팝업 삭제 ·
  지난 제보는 대화 기록으로 옮김(원본 `reports.json` 은 지우지 않고 둔다).
- **옛 제보 옮기기**: 서버가 처음 뜰 때 한 번(`migrateReportsOnce` — 표식 파일 `data/admin_chat/_migrated_reports.json`). 제보 하나 = 사용자 메시지(제목+내용·주제·첨부 사진 복사) + 관리자 답변 + 사용자 추가 글 + 추가 답변, 시각 순.
- **관리자 열쇠**: `/api/admin-chat/rooms…`·`pending-count` 는 관리자 열쇠가 필요하다 — `admin.js` fetch 래퍼가 `admin-chat` 경로에 붙인다. 사진은 `<img>` 로 불러 머리글을 못 붙이므로 맞히기 어려운 이름(24자리)으로 연다.
- **없어진 것**: 옛 `/api/reports…` 주소 전부 · 제보 삭제/일괄 삭제(대화방 지우기 기능은 없다) · 제보 목록 화면(`loadReportList` 등).
- **같이 고친 원래 결함(독립 확인)**: 차단 창·차단 목록이 기기 ID(사용자가 보내는 아무 글)를 `onclick` 안에 그대로 끼워, 따옴표가 든 기기 ID 로 관리자 화면에서 글이 코드로 실행될 수 있었다 → 끼우지 않고 담아 둔 값을 읽는다(`_blockTargetId`·`data-dev`).
- **독립 검토(다른 에이전트, 재현)에서 나와 고친 것**:
  ① 공개 댓글 목록(`GET /api/comments`)이 작성자 기기 번호를 그대로 돌려줘, 그 번호로 남의 대화방을 읽고·대신 쓰고·읽음 처리할 수 있었다(대화 주소는 기기 번호만 자격으로 본다)
     → 목록에서 기기 번호를 빼고 「내 댓글인가」(`isMine`)만 준다(`routes/comment.js` · `notice/comments/promo_comment2.js`).
  ② 옛 제보 옮기기가 중간에 실패한 뒤 다시 돌면 읽음 번호가 메시지 수보다 커져 다음 관리자 답장이 안 읽음으로 안 잡혔다 → 지난번 몫 번호를 빼고 다시 매긴다.
  ③ 「앱 차단」 기기도 서버로 직접 보내면 글이 들어가고 관리자 푸시가 갔다(옛 제보 접수는 막았다) → 앱 차단도 대화를 막는다(`routes/report.js getActiveReportBlock`).
  ④ 사용자가 답장 푸시를 누르면 앱이 떠 있어도 시작 화면부터 다시 떴다 → 대화방만 연다(`capacitor-plugins.js`).
  ⑤ 대화방을 닫았다 바로 열 때 늦게 온 옛 응답이 끼어드는 것 · 도배 막기 기록이 계속 쌓이는 것.
- **알고 남긴 것(사용자 판단 필요)**: 기기 번호가 곧 열쇠인 구조 자체(기기마다 비밀 열쇠를 따로 두는 것이 근본 해결) · 기기 번호를 바꿔 가며 보내면 관리자 푸시를 여러 번 받을 수 있음(사용자 확정이 「매번 푸시」) ·
  옛 `reports.json`·`uploads/reports` 는 1년 보관 정리 대상에서 빠짐(원본 보존 결정) · 댓글 목록 `?admin=true` 가 열쇠 없이 지운 댓글 원문을 돌려줌(원래 있던 것).
- **시험**: `local_server/scripts/test_admin_chat.js`(서버·옮기기·사진·차단·종료·지우기·화면 연결) · `test_report_admin_guard.js`(옛 주소 404·열쇠·기기 ID 끼우기 없음) · `test_admin_tidy.js`.

### 2차 (2026-12-08 오후) — 기기 비밀 열쇠 · 사진 30일 보관(사용자 결정)

- **기기 비밀 열쇠** (사용자 「해야하지 않을까?」): 사용자 화면이 처음 한 번 무작위 열쇠를 만들어 그 기기 브라우저에만 둔다(`localStorage seagnal_chat_secret`)
  → 대화 주소 셋(room·unread·messages)에 늘 `X-Chat-Secret` 머리글로 보낸다. 서버는 그 **해시만** 방 파일(`secretHash`)에 둔다.
  방에 열쇠가 아직 없으면(새 방 · 옛 제보에서 옮긴 방 · 이 기능 전에 만든 방) **처음 연 기기의 열쇠가 그 방 열쇠**가 된다 — 앱을 켤 때 숫자를 세며 붙는다.
  열쇠가 없으면 400, 다른 열쇠면 403(읽기·숫자·보내기·읽음 처리 모두). 관리자 화면에는 해시도 나가지 않는다.
  ⚠그 기기의 브라우저 저장소에서 열쇠만 지워지면 자기 방을 못 연다(화면은 「이 기기에서는 대화방을 열 수 없어요」). 기기 번호도 같은 저장소라 함께 지워지는 것이 보통이다 — 그러면 새 방이 생긴다.
  ⚠옮겨 온 방은 주인이 열기 전에 기기 번호를 아는 남이 먼저 열면 그 사람이 주인이 된다(기기 번호가 새던 길 — 댓글 목록 · 설문 응답 목록 — 은 막았다).
  **풀어 주는 길**: 관리자 대화방 머리의 열쇠 단추 [기기 열쇠 초기화](`POST /api/admin-chat/rooms/:key/reset-secret`) — 열쇠만 지우고 대화는 그대로, 다음에 여는 기기가 새 주인.
  사용자 화면은 막히면 확인(5초)을 멈추고 앱으로 돌아와도 다시 켜지 않는다. 사용자 쪽 차단 정보에는 해제일만 준다(사유는 관리자만 — 방 없는 기기 번호로 물으면 사유가 새던 것을 막음).
- **보관** (사용자 원문 「1년 지우는 규칙을 적용하지 말자. 단 우리 대화 내용을 서버에 저장하는데 서버에 용량 고려하여 텍스트만 계속 유지 저장하고 텍스트 이외의 사진파일은 30일간 보관 후 사진파일은 서버에서 날리자」):
  대화 글은 지우지 않는다(옛 「1년 보관」은 대화에 쓰지 않는다). 사진 파일만 메시지 시각에서 30일이 지나면 매일 00:01 정리(`cleanupOldChatPhotos`)가 지우고,
  메시지에는 지운 장수(`imagesExpired`)를 남겨 두 화면이 「사진 N장 · 보관 기간(30일)이 지나 지워졌어요」를 보인다. 시각을 못 읽는 메시지의 사진은 지우지 않는다.
  옛 제보에서 옮긴 사진은 옛 시각을 그대로 써서 첫 정리 때 대부분 지워진다. 옛 `reports.json` 은 그대로 둔다(1년 정리 대상 아님).

### 3차 (2026-12-08 오후) — 관리자 푸시 도배 막기 · 대화방 삭제(사용자 결정)

- **관리자 푸시 도배 막기** (사용자 「추천대로」 — 제안 ⓑ): 관리자가 그 방을 마지막으로 읽은 뒤로 **알림이 한 번 실제로 갔으면** 그다음 메시지는 알리지 않는다
  (`routes/admin_chat.js` — 방 파일 `adminNotifiedSeq` > `adminReadSeq` 면 건너뜀). 한 사람이 몰아 보내도 한 번만 울린다.
  관리자가 그 방을 열어 읽거나(`markRead=1`) 답하면(`adminReadSeq` 가 오른다) 다음 메시지부터 다시 알린다. 목록·편지 단추 숫자는 그대로 다 센다.
  알림이 못 갔으면(관리자 기기 0대·FCM 오류) 표시를 남기지 않아 다음 메시지가 다시 시도한다. 옛 제보에서 옮겨 와 안 읽은 제보가 남은 방도 첫 새 메시지는 알린다.
  (처음 안은 「안 읽은 메시지가 이것 하나뿐일 때만」이었는데, 독립 검토가 ①첫 알림 하나를 잃으면 방이 조용해지고 ②옮겨 온 방은 영영 안 울리는 것을 찾아 바꿨다.)
- **대화방 삭제** (사용자 「삭제 넣자」 — 옛 제보 [삭제]를 대신): 관리자 대화방 머리의 휴지통 단추 → 확인 → `DELETE /api/admin-chat/rooms/:key`.
  글·사진(메시지에 적힌 것 + 그 방 열쇠로 시작하는 남은 파일)·기기 열쇠까지 파일째 지운다. **되돌릴 수 없다.** 차단 목록은 그대로 남는다.
  방마다 고유 번호(`roomId` — 지우고 새로 생기면 바뀐다)를 두고, 사용자 앱은 다음 확인(5초) 때 그 번호가 바뀐 것을 보고 화면을 비운 뒤 처음부터 다시 받는다
  (`report_user.js sameRoom`·`clearRoomView` — 번호가 줄었는지로 보면 새 방이 옛 번호를 따라잡거나 늦게 온 옛 응답을 오판했다, 독립 검토). 그 사람이 다시 쓰면 1번부터 새 방이 생긴다.
  ⚠옛 제보에서 옮겨 온 방을 지워도 옛 `reports.json`·`uploads/reports` 원본은 남는다(원본은 그대로 두기로 했다 — 위 항목). 지운 뒤 기기 번호를 아는 남이 먼저 쓰면 그 사람이 새 주인이 된다(그때는 [기기 열쇠 초기화]).
  여러 방 한꺼번에 지우기는 넣지 않았다.
- **옛 제보 원본 사진**(`uploads/reports`)은 그대로 둔다(사용자 「그대로 둬」).
- **시험**: `test_admin_chat.js` ⑫(몰아 보내기 한 번 · 그냥 열기는 안 켬 · 읽음/답장 뒤 다시 · 못 감/오류면 다음에 다시 · 옮겨 온 방) ⑬(관리자만 · 사진·남은 사진·열쇠 · 다른 방·차단 그대로 · 1번부터 · 새 roomId · 화면 `sameRoom` 을 떼어 실제로 돌림).

### 보낸 곳 구분 — 앱 · 모바일 웹 · PC 웹 (2026-12-10)

- 사용자 원문: 「pc에서 1:1 문의준것과 휴대폰 웹 브라우져에서 문의준것 그리고 앱을 통해 문의준것에 대한 구분이 되었으면 좋겠는데 관리자 페이지에서 말이야.」
- **어떻게 가르나**: 사용자 화면(`engagement/report_user.js` `chatSource`)이 보낼 때마다 정해 함께 보낸다(`source`).
  앱 = 우리 안드로이드 앱 안(Capacitor `isNativePlatform` — 브라우저 정보만으로는 우리 앱 화면과 카카오톡 같은 다른 앱 안 브라우저를 못 가른다) ·
  모바일 웹 = 브라우저 정보에 Android·iPhone·iPad·Mobile, 또는 손가락 화면인 Mac 꼴(아이패드) · 그 밖은 PC 웹.
  **[2026-12-12] iOS 를 따로 뗐다**(사용자 「아이폰으로 보낸건데 모바일웹이 아닌 Ios로 표시되게」) — 아이폰·아이패드(사파리 탭·홈 화면 아이콘)는 `ios` → 「iOS」 이름표,
  모바일 웹은 그 밖의 휴대폰 브라우저(Android·Mobile). 그 전에 온 아이폰 글은 「모바일 웹」으로 남는다(저장된 값은 안 바꾼다).
- **서버**(`routes/admin_chat.js` `SOURCES`): 사용자 메시지마다 `source` 를 남기고(모르는 값은 버림), 목록 요약 `source` = 마지막으로 알려진 보낸 곳.
- **관리자 화면**(`_sourceTag`): 목록 줄 꼬리표 · 대화방 정보 줄 · 사용자 말풍선 시각 위 작은 글씨. 모르면(이 기능 전 글 · 옛 제보에서 옮긴 글) 붙이지 않는다.
- ⚠사용자 쪽이 정해 보내는 값이라 꾸밀 수 있다 — 알아보기용 이름표일 뿐 어떤 판단에도 쓰지 않는다. 배포 전에 켜 둔 앱은 다시 열 때까지 값을 안 보낸다(이름표 없음).
- 참고: 기기 번호는 브라우저(앱)마다 따로라, 같은 사람이라도 PC·휴대폰 브라우저·앱에서 보내면 대화방이 따로 생긴다(종전과 같음).
- **시험**: `test_admin_chat.js` ⑮(저장·버림·요약 · `chatSource`·`_sourceTag` 를 떼어 실제로 돌림).

### 화면 고침 (2026-12-08 저녁 — 사용자 화면 사진 2장)

- **관리자 대화방 머리줄**: 단추(열쇠·삭제·차단·종료)가 한 줄에 다 들어가려다 좁은 휴대폰에서 좌우로 튀어나가고, 이름 칸이 0에 가깝게 줄어 상대 이름이 안 보였다
  (390px 화면에서 옛 코드를 돌려 이름 칸 18px 확인). → 머리줄을 줄바꿈 가능하게(`flex-wrap`) 하고 이름 칸은 최소 140px(`.ac-head-name`),
  단추는 묶음(`.ac-head-acts`)으로 넣어 좁으면 둘째 줄 오른쪽으로 내려간다. 고친 뒤 390px 에서 이름 칸 250px · 모든 단추가 칸 안.
- **사용자 대화창**은 `engagement/README.md` 참고(키보드가 뜨면 보이는 화면 안에 맞춘다).

### 댓글 관리자 확인 (2026-12-08)

- **무엇이 바뀌었나**: 댓글 서버(`local_server/routes/comment.js`)가 「관리자」를 **관리자 열쇠(X-Admin-Token)가 맞을 때만** 인정한다(`isAdminRequest`).
  종전에는 요청이 스스로 적어 보낸 표시(`?admin=true` · 본문 `isAdmin` · `authorType:'admin'`)를 그대로 믿어, 주소만 알면 누구나
  지운 댓글 원문을 읽고 · 남의 댓글을 고치고 · 지우고 · 영구 삭제하고 · 「관리자」 배지로 글을 쓸 수 있었다. 위 「알고 남긴 것」의 `?admin=true` 항목이 이것으로 고쳐졌다.
- **열쇠가 없거나 틀리면** 거절하지 않고 일반 사용자로 처리한다 — 목록은 그대로 뜨되 원문은 없고, 고치기·지우기는 본인 댓글만(기기 번호 확인), 영구 삭제는 403, 관리자 배지는 `user` 로 저장.
  지우기의 `deletedBy`(「관리자가 삭제」/「사용자가 삭제」)도 이제 서버가 정한다(사용자가 `admin` 으로 적어 보내던 틈).
- **화면 짝**: `admin.js` fetch 래퍼의 `isCommentApi` — 같은 출처의 `/api/comments`·`/api/comments/…` 경로에 열쇠를 붙인다(`/api/comments-x`·남의 서버에는 안 붙음).
  열쇠는 관리자 기기에만 있어 사용자 요청에는 붙지 않는다. 배포 전부터 켜 둔 옛 화면은 열쇠를 안 붙여 관리자 작업이 거절된다 → 앱을 닫았다 다시 열면 된다(스크립트 번호 `AdminChat_20261208`, 거절 글에도 이 안내가 붙는다).
- **시험**: `local_server/scripts/test_comment_admin_guard.js`(열쇠 없음·가짜 열쇠·맞는 열쇠 · 본인 댓글 · 화면 래퍼).

### 설문 관리자 주소 잠그기 (2026-12-08)

- **무엇이 바뀌었나**: 설문 서버(`local_server/routes/survey.js`)의 관리자 주소 7개 — 만들기(`POST /api/surveys`) · 고치기(`PUT /:id`) · 지우기(`DELETE /:id`) ·
  마감(`POST /:id/close`) · 복제(`POST /:id/duplicate`) · 응답 보기(`GET /:id/responses`) · CSV(`GET /:id/csv`) — 가 백업/복구 주소처럼 **관리자 열쇠(X-Admin-Token)가 맞아야** 된다(`adminAuth.requireAdminToken`, 없거나 틀리면 401).
  종전에는 열쇠 없이 열려 있어, 누구나 보는 목록에서 설문 번호를 얻으면 **응답 보기로 응답자마다의 기기 번호(deviceId)를 모을 수 있었고**, 설문을 만들고·고치고·지우고·마감할 수도 있었다. 기기 번호는 이제 그 사람의 「관리자와 대화」 방을 여는 데 쓰이므로 새면 안 된다.
- **그대로 열린 길(사용자용)**: `GET /api/surveys`(목록 — 설문 내용·응답 수만, 기기 번호 없음) · `GET /api/surveys/active` · `POST /api/surveys/:id/respond`.
- **화면 짝**: `admin.js` fetch 래퍼의 `isSurveyApi` — 같은 출처의 `/api/surveys`·`/api/surveys/…` 경로에 열쇠를 붙인다(`/api/surveysx`·`?뒤`·남의 서버에는 안 붙음).
  사용자 설문 팝업 요청에도 붙지만 열쇠는 관리자 기기에만 있고, 사용자용 길은 401 을 돌려주지 않아 래퍼의 「401 이면 열쇠 지우기·로그아웃」이 사용자 설문 때문에 일어나지 않는다.
- **CSV 받기**: 링크(`<a href>`)는 머리글을 못 보내 401 이 나므로 `admin_survey.js` `downloadSurveyCsv` 가 fetch → Blob → 임시 주소 → 내려받기로 바뀌었다(거절되면 「CSV 를 받지 못했습니다 (서버 응답 401)」).
  결과/분석 차트·응답 목록 창·복제도 거절을 「응답 없음」·「복제되었습니다」로 보이지 않고 실패로 알린다. 스크립트 번호 `AdminChat_20261208`.
- **시험**: `local_server/scripts/test_survey_admin_guard.js`(관리자 주소 7개 열쇠 없음·가짜 열쇠 → 401·파일 그대로 · 맞는 열쇠 → 된다 · 사용자 길 · 화면 래퍼 · CSV 가 fetch 로 받는지).

## 관리자 센터 정리 (2026-12-07 — 여러 관점 검토 뒤 사용자 지시)
사용자 원문: 「장부, 특보수정, 통보문 관찰 ai 시험 기능은 삭제, 단, 전체적으로 다른 기능과 연계가 되어있는지를 사전에 확인하며 문제발생가능성을 확인할것.」 · 「1번 표 전체부터와 위에서 언급한 삭제 부분부터 시작.」

**지운 화면 셋 — 지우기 전에 본 연계**

| 지운 것 | 함께 지운 것 | 남긴 것과 까닭 |
|---|---|---|
| 특보 관리 → 「장부」(`weather_alerts.json` 원문 표출) | `admin.js` `renderLedgerViewTab`·`refreshLedger`, 서버 `GET /api/admin/weather-alerts-json` | 부르는 곳이 그 탭뿐이었다(client·local_server·android grep). `weather_alerts.json` 자체는 그대로다. |
| 특보 관리 → 「특보 수정」(수동 특보 추가·수정·해제 + 수동 푸시) | `admin.js` `renderManualInputTab` 부터 `sendManualPush` 까지 15개 함수, 서버 `POST /api/admin/manual-alert`·`/manual-alert-release` | 수동 푸시가 쓰던 `/api/push-custom` 은 「직접 발송」이 계속 쓴다. 특보 상태를 사람이 바꾸는 일은 「통보문 관찰 → ⚠ 관리자 확인 필요」(`admin_bulletin_decide.js`)가 맡는다. `scripts/refactor/baseline/simulate_baseline.json` 의 전역 함수 목록에서 17개 이름을 뺐다(「사라진 전역 함수」 검사). |
| 통보문 관찰 → 「참고사항 AI 시험」 칸 4개([시험 시작]·[멈춤]·[결과 내려받기]) | `admin_bulletin_watch.js` `trialText`·`refreshTrial`·`trialAction`·`trialBox`·`START_ASK`·`window.__bwTrial(Text)` | **서버는 그대로** — `services/bulletin_ai_trial.js` 를 실시간 해석(`bulletin_ai_live.js`)·관리자 결정(`bulletin_admin_decide.js`)·AI 비교(`ai_compare_trial.js`)가 함께 쓴다. 시험 창구(`/api/admin/bulletin-ai-trial*`)도 남아 있으나 화면에서 부르는 곳은 없다. |

특보 관리 위 탭은 셋이 됐다 — 실시간 특보 알림 관리 · 통보문 관찰 · 오류 로그.

**「말과 동작이 다르던」 곳**

| 어디 | 전에는 | 지금은 |
|---|---|---|
| 제보 관리 → 댓글 신고 「작성자 차단」(`admin_report.js` `_processCommentReport`) | 댓글만 지우고 신고 상태만 「차단」으로 바꿨다 — 차단 목록에는 안 들어갔다 | 작성자 기기를 `GET /api/admin/comment-author/:commentId`(관리자 인증)로 받아 **차단 창을 먼저 띄운다.** 차단이 등록된 뒤에 댓글 삭제 → 신고 처리. 창을 취소하면 아무것도 안 바뀐다. 댓글 쓰기까지 막는 것은 「앱 차단」뿐이라(댓글 쓰기는 차단 목록을 보지 않는다 — `routes/comment.js`) 이 길에서는 「앱 차단」이 기본이고 그 안내가 붙는다. |
| 제보·댓글 신고·차단 목록 | 못 받아도 「없습니다」로 그렸다 | 「불러오지 못했습니다 [다시 불러오기]」(`_loadFailHTML`) — 정말 0건일 때만 「없습니다」 |
| 점검 → 점검 모드 | 상태를 못 읽으면 「정상 운영(꺼짐)」으로 그리고 단추도 그 기준으로 눌렸다 | 화면: 단추 대신 「상태를 읽지 못했습니다 [다시 읽기]」. 단추: 지금 상태를 못 읽으면 바꾸지 않고 알린다 |
| 점검 → 「선택적 차단」에 고른 것 0개 | 빈 목록이 「전체 차단」으로 읽혀 앱 전체가 막혔다(확인 창은 「선택한 기능만」이라고 말했다) | 시작·[차단 기능 저장] 모두 막고 알린다. 「전체 차단」과 점검 해제는 종전대로 |
| 공지 팝업 저장(`admin_collect.js` `saveNoticeUnified`) | 확인 없이 바로 전체에 떴고, 연달아 누르면 공지가 둘 생겼고, 망 오류는 조용했다 | 한 번 묻고(제목 표시) · 보내는 동안 잠그고 · 망 오류를 알린다 |
| 설문 마감·발행·삭제(`admin_survey.js`) | 서버가 거절해도 「되었습니다」 | 응답을 보고 말한다 — 거절이면 「실패」 |
| 특보 수정 → 수동 푸시(확인 창 없음) | — | 탭을 지우며 함께 없어졌다 |

- 시험: `local_server/scripts/test_admin_tidy.js`(50건, `verify_all.sh` SUITES 등록).
- **독립 검토(2026-12-07, 다른 에이전트)** — 지운 이름을 부르는 곳 0건(client·local_server·scripts·android grep), 지운 블록 밖에서 쓰이던 변수 0건. 반영한 지적 셋:
  ①차단 창이 떠 있는 사이 목록이 비면 댓글은 안 지우고 신고만 처리되던 틈 → 댓글 번호를 미리 붙잡아 둔다 ②휴대폰 뒤로가기가 차단 창을 못 닫던 것 → `PopupStack` 등록
  ③재시도 대기열 제거 확인 글이 지운 「특보 수정」 탭을 가리키던 것 → 글 고침.
- **이제 화면에서 할 수 없는 일(알고 지운 것)**: 없는 특보를 손으로 새로 만들기 · 해역 장부를 손으로 비우기 · `weather_alerts.json` 원문 보기 · AI 시험 돌리기(서버 창구로만 가능).
  「관리자 확인 필요」는 AI 가 사람에게 넘긴 건에서 해제·해제예고·발효시각·예비취소·발표취소만 고른다(`bulletin_admin_decide.js`).
- **이번에 손대지 않은 것(알고 남긴 것)**: 운영 병행 모드도 상태를 못 읽으면 「미활성」으로 그린다(같은 모양) · 제보 삭제·차단 해제가 실패해도 조용하다 ·
  `/api/comment-reports`·`/api/blocks` 는 관리자 인증 없이 열려 있다(`routes/comment_report.js`·`routes/report.js` — 2026-12-07 운영에서 인증 없이 200 확인).
  → **이 셋은 같은 날 2차 작업에서 고쳤다(아래).**

### 2차 (2026-12-07) — 관리자만 쓰는 주소 잠그기 · 조용한 실패 · 운영 병행 모드

- **관리자 확인(X-Admin-Token)을 받게 된 주소 12곳** (`routes/report.js`·`routes/comment_report.js` → `services/admin_auth.js requireAdminToken`):
  제보 전체 목록(`GET /api/reports` — 기기 id 없이 부를 때만) · 읽음 처리 · 답변 · 추가 답변 · 삭제 · 일괄 삭제 /
  차단 등록 · 차단 목록 · 차단 해제 / 댓글 신고 목록 · 신고 처리 상태 바꾸기.
  종전에는 주소만 알면 누구나 남을 차단하고·차단을 풀고·제보를 지우고·모든 제보와 신고를 읽을 수 있었다.
- **그대로 열어 둔 길(사용자가 쓴다)**: 제보 접수 · 내 제보 목록(`?deviceId=`) · 제보 하나 · 첨부 내려받기 · 답변 확인/닫기 · 사용자 댓글 ·
  건수 둘(`pending-count`) · 차단 여부 확인(`/api/blocks/check/:deviceId`) · 댓글 신고 접수.
- **화면 짝**: `admin.js` fetch 래퍼의 `isReportAdminApi` — 같은 출처의 `/api/reports|comment-reports|blocks` 경로에 열쇠를 붙인다.
  배포 전부터 켜 둔 옛 화면은 열쇠를 안 붙여 401 을 받는다 → 앱을 닫았다 다시 열면 된다(스크립트 번호 `AdminGuard_20261207`).
- **조용한 실패**: 제보 삭제·일괄 삭제·차단 해제가 거절되면 「하지 못했습니다 (서버 응답 N)」를 알린다(`admin_report.js`).
- **운영 병행 모드**: 상태를 못 읽으면 「미활성」 대신 「읽지 못했습니다 [다시 읽기]」를 그리고(`renderMaintenanceWorkTab`), 모르는 채로는 켜고 끄지 않는다(`toggleWorkMode`).
- **시험**: `local_server/scripts/test_report_admin_guard.js`(SUITES 등록).
- **독립 검토(다른 에이전트)**: 사용자 코드·서버 안 호출·android 에서 잠근 주소를 부르는 곳 0건, 빈 값·배열 `deviceId` 우회 없음. 지적 반영 — 읽음 처리가 거절되면 읽음으로 그리지 않는다.
- **남은 것(후속 과제)**: `GET /api/reports/:id` 는 사용자 화면이 쓰는 길이라 열려 있는데, 번호가 `rpt_날짜_000~999` 라 맞히기 쉽다(남의 제보 내용을 볼 수 있다).
  막으려면 기기 id 소유 확인을 붙이고 `report_user.js` 호출을 함께 고쳐야 한다.
  → **같은 날 고쳤다**: `GET /api/reports/:id` 는 `?deviceId=` 가 그 제보를 쓴 기기와 같거나 관리자 열쇠가 있을 때만 돌려준다(남의 것은 없는 번호와 똑같이 404).
  `report_user.js _showMyReportDetail` 이 기기 id 를 함께 보낸다(스크립트 번호 `ReportOwn_20261207`). 배포 전부터 켜 둔 옛 화면은 「내 제보」 상세가 안 열린다 → 앱을 다시 열면 된다.
  첨부 내려받기(`/download/:filename`)는 `<img>` 로 불러 머리글을 못 붙이므로 그대로 열려 있다 — 파일 이름(올린 시각 ms + 원래 이름)을 알아야 한다.
- **주황 띠 — 삭제(같은 날, 사용자 결정)**: 시작 화면의 관리자 알림 띠(`core/app_init.js showAdminAlertBanner`)를 지웠다.
  띠가 세던 「수집 실패·검토 필요」 목록 화면(`admin.js renderErrorListTab`)은 2026-11-15 부터 **어느 메뉴에서도 열리지 않는다**(부르는 곳 0곳 — 지금의 「오류 로그」 탭은 `renderErrorLogTab`, 의심 사례 화면이다).
  ⚠이 README 의 앞선 판에 「목록은 알림 탭 → 오류 로그에 있다」고 적었던 것은 틀렸다(이름이 비슷한 두 함수를 혼동).
  열리지 않는 목록 코드(`renderErrorListTab`·`showCollectFailureAlert` 일대)는 이번에 지우지 않았다 — 남은 죽은 코드다.


## 4차 정리 (2026-12-07) — 수집 오류 다시 붙임 · 휴대폰 한 줄 메뉴 · AI 비서 삭제

> 사용자: 「추천대로, AI 비서 안씀 없애도됌. 다만 다른 곳에 영향을 미치는 코드가 있는지 여부 확인 필요.」

- **수집 오류 목록**: 특보 관리 탭의 상위 탭 「수집 오류」(`error-list`) → `renderErrorListTab`.
  검토 필요·재시도 중·수집 실패·dmdw 오류 네 묶음. 2026-11-15 뒤로 들어갈 길이 없었는데 서버는 계속 기록하고 있었다.
  「오류 로그」(`error-log`, 의심 사례 결정 — `renderErrorLogTab`)와는 **다른 화면**이다. 둘이 자동 새로고침 타이머 하나를 같이 쓴다.
  다른 상위 탭으로 옮기면 `_errorListSeq` 를 올려, 늦게 온 응답이 새 탭 화면을 덮지 않게 한다.
- **휴대폰 한 줄 메뉴**: 화면 폭 768px 이하에서 메인 메뉴 15개를 한 줄로 두고 옆으로 민다(`style.css` — `.unified-admin-main-tabs`).
  종전에는 여러 줄로 쌓여 화면의 절반 넘게 차지했다. 고른 메뉴는 `switchUnifiedAdminTab` 이 보이는 곳으로 당겨 온다. 넓은 화면은 종전대로다.
- **AI 비서 삭제**: AI 탭의 「AI 비서」 하위 탭 → 「AI 사용량」(`renderAiUsageSubtab`). Gemini 호출량·위치 권한 상자만 남기고
  테스트 호출·대화 내역은 지웠다(서버 `/api/admin/assistant-log` 도). 지운 것·남긴 것 전체는 `client/js/assistant/README.md`.
- 검사: `local_server/scripts/test_admin_menu_errlist.js`.

## 「조석 조회 차단」 목록 삭제 · 차단 관리 단추 모양 (2026-12-08)

> 사용자: 「과정에서 깨진 부분은 앱 디자인에 맞게 수정해주고, 조석 조회 차단 부분은 더이상 사용되지 않으니 관련 코드를 삭제해줘.」

- **지운 것**: 차단 관리 탭의 「조석 조회 차단」 단추·목록, 서버 차단 유형 `tide`(`routes/report.js` — 등록·조회·해제·확인 응답의 `tideBlocked`),
  조석 조회가 한도를 넘으면 차단 목록에 자동으로 적던 것(`routes/tide.js`). 옛 `blocks.json` 에 남은 `tideBlocks` 는 읽을 때 버린다.
- **조석 하루 조회 한도(15회)도 삭제** — 사용자 「조석 하루 한도 없애자.」(같은 날 뒤이은 결정). `routes/tide.js` 의 횟수 세기·429 응답,
  `server.js` 자정 정리, `server_config.js` `FILES.TIDE_USAGE`, 이용 안내의 「하루 15회까지」 문장을 지웠다.
  운영 볼륨의 `tide_usage.json` 은 더 읽지도 쓰지도 않는다(남아 있어도 해가 없다). ⚠이제 한 기기가 조석 조회를 몇 번이든 부를 수 있다 —
  같은 격자·날짜는 서버 캐시가 받지만, 새 격자마다 국립해양조사원 호출이 생긴다.
- **단추 모양**: `.report-filter-btn` 등은 제보 탭을 그릴 때만 `<style id="report-admin-styles">` 로 붙었다. 차단 관리 탭을 먼저 열면
  브라우저 기본 회색 단추로 보였다 → `_ensureReportAdminStyles()` 로 빼서 두 탭이 다 부른다.
- 검사: `local_server/scripts/test_admin_menu_errlist.js` 5번.

## 이모지 → 아이콘 정리 (2026-12-09)

사용자 지시: 「이모지가 중복되거나, 적절치 않게 반영되어있는 곳 … 전체적으로 찾아내서 적절한 이미지를 추천받아서 대체」. 사용자가 고르기 화면에서 줄마다 고른 109곳을 반영했다.

- **화면에 HTML 로 그리는 자리**는 앱에 이미 들어 있는 Font Awesome 6.4(`/assets/vendor/fontawesome`) 아이콘을 쓴다 — `<i class="fa-solid fa-이름" aria-hidden="true"></i>`. 새로 받는 파일은 없다.
- **같은 뜻은 같은 그림**: 파고 `fa-water` · 풍속/강풍 `fa-wind` · 풍향 `fa-location-arrow` · 파주기 `fa-wave-square` · 수온 `fa-temperature-low` · 기온 `fa-temperature-half` · 기압 `fa-gauge-high` · 시정/안개 `fa-smog` · 너울 `fa-house-tsunami` · 해상 `fa-sailboat` · 태풍 `fa-hurricane` · 오류/주의 `fa-triangle-exclamation` · 완료 `fa-circle-check` · 실패 `fa-circle-xmark` · 불러오는 중 `fa-spinner` · 대기 `fa-hourglass-half` · 머지 `fa-code-merge` · 비교 `fa-shuffle`.
- **이모지를 그대로 둔 곳**(사용자 결정 또는 구조상 아이콘을 넣을 수 없는 곳):
  - 해역 제목(동해·서해·남해·제주) · 날씨(맑음·비 등)와 날씨 모름(❓) · 달 모양 · 공지 반응(❤️👍😮) — 사용자 「그대로」.
  - **푸시·알림 제목과 서버가 만드는 글** — 휴대폰 알림 제목에는 아이콘을 넣을 수 없고, `admin_collect.js` 의 푸시 기록 분류 정규식과 `bulletin_compare.js` 가 그 글자를 본다. 관리자 푸시 카드의 표시(`alert_push.js` tabSymbol)는 실제 푸시 제목과 같게 발표 📢 · 발효 🚨 로 맞췄다.
  - `alert()` 안내창 글(`alert_push.js`) · 입력칸 안내문(placeholder) · 차트 말풍선 · 서버 로그 — 글자만 들어가는 자리.
  - 문장 가운데 붙여 쓴 표식(`⚠수치검증` 방 이름, `⚠REVIEW`, 「⚠운영에서는…」) — 방 이름은 코드가 열쇠로 쓴다(`ai_chat.js` ADMIN_ORDER · `textContent.indexOf('⚠수치검증')`).
  - `zone_editor.html` — 이 쪽은 아이콘 글꼴을 싣지 않는다.
  - 「설정(⚙) 버튼」 안내 한 곳(`station_briefing.js`) — 글자로만 띄우는 창.
- **글자 자리 → HTML 자리로 바꾼 곳**: 버튼 글을 `textContent` 로 넣던 자리는 아이콘이 들어가도록 `innerHTML` 로 바꿨다. 고정 글만 그렇게 했고, 서버에서 온 값이 섞이는 자리는 `esc()` 를 거친다(`ai_chat.js` 받기 실패 글 · PR 번호 · 모르는 상태 이름).
- `BUOY_TYPES` 의 `icon`(shared/utils/mappings.js)은 화면 어디에도 쓰이지 않아 손대지 않았다.
- 확인: 로컬 서버를 띄워 메인 화면·부이 창·관리자 14개 탭과 그 아래 탭을 돌며 ①아이콘 태그가 글자로 새어 나온 곳 0 ②스크립트 오류 0 ③화면에 남은 이모지가 위 「그대로 둔 곳」뿐인지 봤다. 지도 위 태풍 중심 표시는 태풍 자료가 없어 지도에서는 못 봤고, 같은 글꼴·글자가 캔버스에 그려지는 것만 따로 확인했다.
- **달 이름 통일**(2026-12-09 사용자 「추천대로」): 지도 아래 창(`ocean_bottom_sheet4.js` MOON_PHASES)의 「그믐」→「삭(신월)」, 「그믐 직전」→「그믐달」 — 조석 화면(`tide.js`)과 같은 말. 두 화면은 달 모양을 나누는 경계값이 달라(아래 창은 8등분, 조석 화면은 삭·보름 폭이 좁다) 그 밖의 중간 이름(「상현 지나」/「상현망간」 등)은 그대로다.
- 앞으로의 규칙은 `DEVELOPMENT_GUIDE.md` §3-4 에 적었다.

## 화면 이름 — 「제보」를 「대화」로 (2026-12-09)

옛 「제보」가 「관리자와 대화」로 바뀐 뒤(2026-12-08)에도 관리자 화면 여섯 곳에 「제보」가 남아 있었다. 사용자 확정(「추천대로」)으로 바꿨다.

| 전 | 후 | 어디 |
|---|---|---|
| 제보 관리 | 대화·신고 | 관리자 센터 메뉴 이름 (`admin.js`) |
| 제보 차단 | 대화 차단 | 차단 창 선택 항목 · 차단 관리 걸러보기 단추 · 목록 종류 표시 · 차단 창 안내문 (`admin_report.js`) |
| 오류 제보 버튼 | 관리자와 대화 버튼 | 점검 방 「기능 끄기」 목록 (`admin.js`) |

- 그대로 둔 것: 대화 주제 「오류 제보」(이미 저장된 대화 기록에 들어 있다), 영문 내부 이름(`report`·`report-btn`·`reportBlocks` — 저장된 차단 목록·기능 끄기 설정이 이 이름을 쓴다), 이 문서 위쪽과 코드 설명 글의 옛 기록.

## 구독 현황 — 합계 · ANDROID · iOS 나눠 보기 (2026-12-12)

- `admin_subscriber_view.js` — **계산만** 한다(`window.AdminSubView`: `val`·`diff`·`rows`·`withDiff`·`now`). `admin.js` 보다 먼저 로드한다.
- `admin.js renderSubscriberTab` — 그 값을 받아 총계 카드 → ANDROID·iOS 카드 → 증감 현황 표 → [합계·ANDROID·iOS] 필터 + 그래프 + [일별·주간·월별] + 표를 그린다.
- ANDROID = 설치 앱 구독(`type:'fcm'`) · iOS = 아이폰·아이패드에서 홈 화면에 추가해 구독한 줄(`platform:'ios-pwa'`). 서버 기준은 `local_server/services/subscriber_audit.js platformOf`.
- 기록이 없는 날은 0 이 아니라 빈칸으로 보인다(세지 않았던 날을 「0명」으로 읽지 않게).
- 설계·사용자 원문: `client/js/push/web_push_stage2.design.md` §12-1 · §14. 검사: `local_server/scripts/test_subscriber_platform.js`.

## 통계 조회 주소는 관리자 열쇠가 있어야 열린다 (2026-12-14)
- 종전에는 방문자·기능 사용·직군·푸시 발송 기록·구독자 통계 조회 주소를 누구나 읽을 수 있었다. 이제 관리자 열쇠(`X-Admin-Token`)가 있어야 한다.
  `/api/stats/*` · `GET /api/push-history` · `/api/push-counter` · `/api/push-subscriber-stats` · `/api/subscriber-history` · `/api/subscriber-events`.
- 화면은 고칠 것이 없다 — `admin.js` 의 fetch 래퍼(`isStatsAdminApi`)가 이 주소들에 열쇠를 붙인다. 사용자가 쓰는 `/api/visit`·`/api/usage` 에는 붙지 않는다.
- **CSV 내보내기**(`admin_collect.js exportVisitorCsv`·`exportUsageCsv`): 브라우저로 여는 주소에는 머리글을 붙일 수 없어 「한 번 쓰는 내려받기 표」를 쓴다.
  범위 고르는 창(`_usageCsvScopePopup`)이 뜰 때 `POST /api/admin/download-ticket` 으로 표(5분·1회)를 받아 두고, [확인]을 누르면 주소 끝에 `&ticket=` 을 붙여 연다. 표를 못 받으면 알림창으로 알린다.
- **관리자 폰은 기능 사용 통계에서 빠진다.** 관리자 모드를 켠 폰(`seagnal_admin_mode`)이 앱을 열면 서버가 그 기기를 관리자 폰으로 적어 두고(`device_seen.json`), `GET /api/stats/usage` 가 조회할 때 뺀다. 뺀 대수는 응답 `excludedAdminDevices`.
- 설계·까닭: `local_server/services/stats_upgrade.design.md` · 검사: `local_server/scripts/test_stats_admin_guard.js` · `test_device_activity.js`.

## 종합 통계 새 짜임 — 요약 + 주제 탭 7개 (2026-12-14 · 「위젯」 2026-12-29)
사용자 「A안」(짜임 시안 A) · 「4번안이 좋겠는데 아래 새로생긴 부분은 아코디언으로 접을수있게 해줘」(「사용 상태」 칸).

| 탭 | 무엇이 나오나 | 누가 그리나 | 조건 줄 |
|---|---|---|---|
| 요약(처음) | 최근 30일 사용자 · 알림 받는 사람 · 이용률 · 다시 오는 비율(4주) · 눈에 띄는 점 · 하루 사용자 추이 | `admin_stats_insight.js drawSummary` | 없음(늘 최근 30일·전체) |
| 이용자 | 알림 구독(전부터 있던 구독 현황) — 그 안, 총계·ANDROID·iOS 카드 아래에 **「사용 상태」**(접었다 펴기 · 처음엔 접힘 · 접힌 줄에 「최근 30일 사용자 · 휴면」) · 맨 아래 **「방문자」**(접었다 펴기 · 펼칠 때 처음 그린다) | `admin.js renderSubscriberTab` + `mountUseStatus` · `admin_collect.js renderUnifiedStatsContent` | 없음 |
| 이용 패턴 | 얼마나 자주 쓰나(매일형·자주형·가끔형·한 번형) · 처음 쓴 뒤 다시 오는 비율(1·2·4·8주) · 몇 시에 많이 쓰나 · 하루 사용자 추이 | `drawPatterns` | 기간 · 나눠 보기 |
| 특보 반응 | 푸시별 받은 폰·누른 폰·앞뒤 3시간 접속 변화(20줄씩 더 보기) · 누르기까지 걸린 시간 · 알림 종류별 누른 비율 | `drawAlerts` | 기간 |
| 기능 | 전부터 있던 사용량 통계 + 어느 탭을 많이 누르나 · 거의 안 쓰는 기능(최근 30일) | `admin_collect.js renderUsageStatsContent` + `drawFeatureExtras` | 사용량 통계의 제 조건 줄 |
| 직군 | 직군별 이용(쓴 폰·한 대당·즐겨 보는 것) · 직군별 이용률 + 전부터 있던 직군 분포 | `drawJobs` + `admin.js renderAffiliationTab` | 기간 · 나눠 보기 |
| 위젯 | 홈 화면 위젯(안드로이드)을 쓰는 기기 · 안드로이드 사용자 중 비율 · 놓음과 지움 · 일주일 뒤에도 남음 · 종류별 · 추이(누르면 그날 숫자) · 놓은 높이 · 글자 크기 | `drawWidgets`(기준은 서버 `stats_insight.js widgets` 주석) | 기간 |

- **조건 줄은 그 탭에 먹히는 것만 보인다.** 먹히지 않는 조건을 보이면 바꿔도 숫자가 그대로라 고장으로 보인다.
- **숫자는 서버가 한 번에 준다** — `GET /api/admin/stats/insight?days=7|30|90&kind=android|ios|web`(관리자 열쇠 · `routes/usage.js` → 계산 `services/stats_insight.js`). 기준(휴면 60일 · 빈도 무리 · 「새로 온 폰」 등)은 그 서비스 파일 주석에 있다. 탭 버튼을 누를 때마다 새로 받는다(오래 열어 둔 화면에 옛 숫자가 남지 않게 · 한 화면 안에서 같은 조건은 한 번만).
- **「기록 없음」과 「0」을 가른다.** 새 기록(폰별 접속·푸시 누름)은 반영한 날부터 쌓이므로 화면마다 「기록 시작 M월 D일 · N일째」를 적고, 아직 낼 수 없는 숫자는 0% 가 아니라 「아직 · M월 D일부터」로 적는다. 서버가 숫자를 못 주면 그 칸에 실패를 적는다(구독 현황 등 다른 칸은 그대로 보인다).
- **펼침 기억**: `localStorage` `seagnal_admin_use_status_open` · `seagnal_admin_visitors_open`('1'/'0').
- 종전의 두 겹 탭([이용자 현황][사용량 통계] → [구독 현황][방문자 통계][사용자 소속])과 그 함수(`renderUnifiedUsersContent` · `switchUsersSubTab` · `switchComprehensiveStatsSubTab`)·모양(`.users-sub-tab` · `.comp-stats-sub-tab`)은 없앴다. 모양은 `style.css` 의 `.csi-*`.
- 직군 분포(`renderAffiliationTab`)의 그림·표는 좁은 화면에서 위아래로 쌓이게 고쳤다(좌우 2단이면 휴대폰에서 표가 한 글자 폭으로 눌렸다).
- **4단계(2026-12-14)에 붙은 칸 셋** — 이용 패턴 탭 맨 아래 「한 번 열면 얼마나 머무나」(`drawDwell` · 기간·폰 종류를 따른다) · 이용자 탭의 접었다 펴는 칸 「처음 설정 과정」(`drawOnboard`)·「관심해역 (모든 폰)」(`drawZonesAll`) — 둘 다 처음엔 접힘, 접힌 줄에 요약 숫자, 펼침은 그 폰에 기억(`mountAcc`). 숫자는 같은 조회 응답의 `dwell`·`onboard`·`zones` 칸. 기록을 보내는 쪽은 `js/shared/utils/app_events.js`, 받는 쪽은 서버 `services/app_events.js`.
- 설계·까닭: `local_server/services/stats_upgrade.design.md` 7장(화면 틀) · 8장(4단계) · 검사: `local_server/scripts/test_stats_insight.js` · `test_app_events.js`.

## 이 기기 알림 [등록]/[해제] 자리의 안내 한 줄 (2026-12-16)

`admin.js` `_checkAdminDeviceStatus()`. 이 기기에 알림 주소(FCM 토큰)가 없으면 [등록]·[해제]를 숨기는데, 종전에는 **아무 말 없이** 숨겨 왜 안 보이는지 알 수 없었다.
이제 그 자리에 「알림은 SEA:GNAL 관리자 앱의 설정에서 켭니다」(`#admin-device-note`)가 보인다. 토큰이 있으면 숨는다.
사용자 「만들어 권고대로」(관리자 앱 기능 묶음). 검사: `local_server/scripts/test_watchdog_server_values.js`.

## 방문자 통계 일별 — 「일자별 상세」 카드 + 날짜 휠 피커 (2026-12-20)

사용자 지시: 상세 데이터 표의 「특보 이벤트」 칸이 특보가 많은 날(예: 13건) 세로로 길어져 한 줄이 표 전체를 차지하고 스크롤이 번거롭다 → 시안 3묶음 중 A안(일자 조회) 확정. 원문 *"일자별 상세 오른쪽에 달력버튼을 두면 휠피커가 뜨고 그 휠피커에는 날짜별 몇건이었는지도 표현되고. 날짜를 섲택하면 그 낢자를 기준으로 아래 뜨도록"* · 차트 쪽 *"정확해. 여기에서도 반영해봐"* · *"좋아 반영해줘. 회귀가능성도 반드시 검토해"*.

- **일별 보기에서만** 표(`#stats-table-card`) 대신 「일자별 상세」 카드(`#stats-day-card`)가 보인다 — 날짜 칩(숫자 = 그날 특보 건수) · ‹ › · 방문/기간 중 비중/특보 숫자 · 종류 칩(누르면 그 종류만) · 종류 비율 막대 · 그날 특보 목록(시각 오름차순, 5건 + 「N건 더 보기」, 해역 · 수신 수). 「특보 있는 날만」을 켜면 칩·‹ › 가 특보 없는 날을 건너뛴다.
- **「날짜 선택」** 버튼(카드 제목 오른쪽 · 차트 위 `#stats-chart-head`)을 누르면 아래에서 날짜 휠 피커가 올라온다(`window.openStatsDatePicker`). 줄마다 날짜 · 방문 수 · 「특보 N건」 + 종류 색 막대. 굴려서 「이 날짜 보기」 → 카드와 차트가 그 날로. 취소 · 바깥 누름 · 뒤로가기(PopupStack `stats-date-picker`)는 날짜를 바꾸지 않는다.
  - 앱 전체 날짜칸을 맡는 `shared/ui/wheel_date_picker.js`(년·월·일 세 줄)는 날짜마다 건수를 붙일 수 없어 따로 만들었다. 이 창에는 날짜칸(`<input type="date">`)이 없어 그 선택기와 겹치지 않는다.
- **차트(일별)**: 말풍선은 한 줄 「방문자 수: 727 · 특보 13건」(목록은 카드가 보여 준다). 점(또는 그 근처)을 누르면 카드가 그 날로 바뀌고, 고른 날짜에 파란 세로선.
- **시간별·월별은 종전 표 그대로.** 시간별 말풍선의 특보 목록도 그대로이고, 이모지를 지우던 정규식만 고쳤다 — `u` 플래그가 없어 이모지의 반쪽만 지워 「◆?」처럼 깨졌다(`stripAlertEmoji`).
- 표의 특보 칸이 서버에서 온 제목을 그대로 HTML 로 넣던 것을 글자로만 넣게 바꿨다(`statsEsc`) — 새 시험에서 `<img onerror>` 제목이 실행되는 것으로 드러났다.
- 특보 종류는 발송 기록의 `tab` 으로 나눈다(`statsAlertKind`): publish 발표 · active 발효 · release/prelim_cancel 해제·취소 · level 격상·격하 · escalation* 격상 가능성 · change-time/…_change/…_extend 시각 변경 · typhoon 태풍 · location 위치 알림 · 나머지 기타. `child_` 앞머리는 떼고 본다.
- 처음 고른 날짜는 기간의 마지막 날이다. 기간을 바꿔(적용) 고른 날짜가 밖으로 나가면 마지막 날로 옮긴다.
- 시험: `local_server/scripts/test_stats_day_card_ui.js`(SUITES 등록).
