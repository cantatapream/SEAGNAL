# board  `local_server/js/notice/board/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `image_compress.js` | 관리자 게시글 에디터(Quill) 의 이미지 자동 압축 유틸리티 | `_redraw`, `_tryEncode`, `compressImageToJpeg`, `blobToDataURL` |
| `markdown_import.js` | 관리자 글쓰기 [마크다운 파일 불러오기] — .md 글·사진(파일 안 data URI)을 본문 HTML 로 바꿔 편집기에 채운다(저장은 관리자가 확인 뒤 [저장]). 규칙: 저장소 `NOTICE.md`. 목록 단계(ql-indent-1·2)·`==중요==` 노랑·`!!주의!!` 주황. 불러온 글은 `format:'md'` 로 저장되고 보기·편집기에 `.promo-md`(style.css — 단계별 글자 크기·간격)가 걸린다. 본문 첫 칸이 `##` 이면 그 소제목+바로 아래 목록을 「📋 한눈에 보기」 요약 상자로 그린다(같은 CSS, 2026-12-05) | `toHtml` |
| `promo.js` | ※ 마크다운 글 보기 칸의 줄 맞춤은 공용 `shared/ui/text_fit.js`(`textFit`)를 부른다(2026-11-18 — 처음엔 이 폴더 md_fit.js 였으나 해상 기상 전망·안내 팝업도 쓰게 되어 옮김). |  |
| `promo.js` | 홍보 게시판 (렌더링, 검색, 파일첨부, 관리자 편집). 상세 팝업(2026-11-19 사용자 확정 시안 — artifact 6qqYwX14Hotmb3zz7JAi3i)은 머리(제목·날짜, 고정) · 몸통(`#promo-detail-scroll` — 본문·반응 줄·댓글 목록, 이 칸만 스크롤, 좌우 여백 최소) · 발(`#comment-input-area` — 댓글 입력, 고정) 세 칸이고, ❤️👍😮 반응 버튼은 제목 아래에서 본문 끝 「댓글 N개」 자리로 옮겼다(그 줄 오른쪽 끝 「작성 가이드라인」). 시험 `test_promo_detail_ui` | `renderAttachmentList`, `getFileIcon`, `formatFileSize`, `handleFileUpload`, `loadPromoPosts`, `renderPromoTabs` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 목록은 가볍게 — 본문은 글을 열 때 (2026-11-28)

- 사용자: 「공지사항이 누적될수록 리스트로딩이 느려지는것 같은데」. 조사(운영 서버 목록을 받아 잼): 목록 API 가 **본문째** 보내 60개 글이 9.5MB(압축 6.4MB)였고 그중 98% 가 본문 속 base64 사진이었다. 게다가 켤 때 2번 · 공지 탭 한 번에 2번 · 글 열 때 1번 더 받았다.
- 고침(사용자 「1+2 추천대로 진행해줘. 검색은 제목만」):
  - 서버 `GET /api/promo?lite=1` 은 `id·title·category·isPinned·createdAt·views` 만 보낸다(`local_server/routes/content.js`). 같은 60개면 약 12KB. lite 없이 부르면 종전대로 본문째(관리자 화면들이 쓴다) · `?page=` 도 종전대로.
  - `loadPromoPosts`·`notice/hub/notice_hub.js refreshBadges`·`admin/admin_collect.js initPromoBadges` 가 lite 로 부른다. 본문은 `openPromoDetail` 이 `GET /api/promo/:id` 로 받는다.
  - 중복 정리: 공지 탭을 누를 때 받는 일은 `switchMainTab`(forecast/alerts/marine.js) 한 곳만 — 이 파일의 탭 버튼 리스너는 지웠다. 앱이 켜질 때 공지 새 글은 `initPromoBadges` 한 번만 — `refreshBadges` 는 첫 회에 공지를 건너뛰고 30분마다만 받는다. 글을 열 때는 목록을 다시 받지 않고 그 줄 조회수만 받은 값으로 고친다.
  - 검색은 **제목만**(목록에 본문이 없다).
- 시험: `local_server/scripts/test_promo_lite.js`(verify_all 등록 — 옛 코드로 돌리면 3건 실패함을 확인).
- **쓰기는 관리자만(2026-12-06)**: 서버 `routes/content.js` 의 쓰기 주소 10곳 — 게시글 `POST /api/promo`·`DELETE /api/promo/:id`, 팝업 공지 `POST /api/notice`·`/api/notices`·`DELETE /api/notice/:id`, 게시판 종류 `POST /api/boards`·`/api/boards/reorder`·`DELETE /api/boards/:id`, 파일 올리기 `POST /api/upload`·`/api/upload-file` — 가 `X-Admin-Token` 을 확인한다(`requireContentAdmin`. 종전에는 확인이 없어 주소만 알면 누구나 쓰고 고치고 지우고 올릴 수 있었다). 읽기(GET)는 그대로 누구나. 화면은 `admin/admin.js` 의 fetch 래퍼가 그 주소들의 POST·DELETE 에만 열쇠를 붙인다(읽기에는 안 붙임 · 공지 옛 주소 `CONFIG.NOTICE_API_URL='api/notice'` 처럼 앞 빗금이 없어도 붙는다). 게시글 저장이 401 이면 「관리자 확인이 되지 않았다 · 앱을 닫았다 다시 열기」를 알리고 편집기를 닫지 않는다. ⚠파일 올리기는 확인을 multer **앞에** 둔다(뒤에 두면 거절 전에 파일이 저장된다). ⚠**배포 전부터 켜져 있던 앱**은 메모리의 옛 `admin.js` 가 열쇠를 안 붙여 쓰기가 401 이 된다(새로 켠 앱은 괜찮다 — `index2.html` 은 서비스워커가 건드리지 않아(`client/sw.js` `BLACKLIST_EXACT`) 늘 새 `?v=` 번호의 새 파일을 싣는다. 처음에 「배포 뒤 첫 실행에 옛 화면」이라 적었던 것은 틀려서 바로잡음) — 그래서 열쇠가 아예 없는 요청에는 서버가 「앱을 완전히 닫았다 다시 연 뒤 …」 글귀로 답한다(서버 글귀를 그대로 띄우는 화면에서만 보인다 — 공지 저장·삭제 등은 「저장 실패」로만 뜬다). 다시 열면 풀린다. 시험 `local_server/scripts/test_promo_admin_guard.js`(9건, verify_all 등록 — 확인을 빼거나·multer 뒤로 옮기거나·래퍼를 게시글만 보게 바꾸면 실패함을 확인).
- 조회수는 따로(2026-11-28 같은 날, 사용자 「조회수만 작은 파일에 따로 … 반영해줘」): 종전에는 글을 열 때마다 서버가 promo.json 전체(9.5MB)를 읽고 조회수 1 을 올려 전체를 다시 썼다(동기식 — 그동안 다른 요청을 못 받음, 약 87ms·조사 에이전트 측정).
  이제 조회수는 `local_server/data/promo_views.json`(`{count:{id:n}, adminDay:{id:'YYYY-MM-DD'}}`, 수 KB)에만 쓰고, 글은 메모리 캐시에서 꺼낸다. 목록(`/api/promo`, lite·page 모두)은 이 파일의 값을 입혀 보낸다.
  이 파일에 없는 글은 promo.json 의 옛 `views`·`adminViewDate` 를 이어받는다(따로 옮기는 작업 없음). 매일 클라우드 백업 목록(`cloud_backup.js`)에 넣었다. 시험 `test_promo_lite` ④.
- 남은 것: 사진을 base64 대신 파일로 올리는 안(본문 자체를 가볍게)은 별도 결정.

## 게시글에 유튜브 넣기 (2026-11-19)

- 편집기 툴바의 **「동영상」(필름 모양) 버튼**에 유튜브 주소를 넣으면 본문에 재생 화면(iframe)이 들어가고, 게시글 화면에서 그 자리에서 재생된다.
  저장·표시 과정에서 지우는 곳은 없다(`openPromoDetail` 이 본문 HTML 을 그대로 넣는다). 게시글을 닫으면 `closePromoDetail` 이 영상을 멈춘다.
- 받는 주소: `youtube.com/watch?v=…`·`m.youtube.com/watch?v=…`·`youtu.be/…`(Quill 1.3.6 이 embed 로 바꿈) · **`youtube.com/shorts/…`(이 파일의 `promoYoutubeEmbedUrl` 이 embed 로 바꿈 — 쇼츠 주소는 유튜브가 다른 사이트 안에서 띄우기를 막아 그대로 넣으면 빈 칸이 된다)**.
  변환은 `registerPromoVideoFormat` 이 Quill 의 video 형식 `sanitize` 를 감싸 한다(편집기를 처음 만들 때 한 번).
- 사슬 모양 **「링크」 버튼**: 글자를 선택하고 누르면 그 글자에 링크를 건다(Quill 원본). **선택 없이 누르면 주소 입력 팝업이 뜨고, 넣은 주소가 그대로 링크 글자로 들어간다**(`enablePromoLinkWithoutSelection`, 2026-11-19 — 종전에는 아무 반응이 없었다). 주소에 `https://` 가 없으면 붙인다(`promoNormalizeLinkUrl`). `javascript:` 같은 주소는 Quill 이 `about:blank` 로 바꾼다.
  링크로 넣은 유튜브 주소는 재생 화면이 아니라 유튜브로 넘어가는 글자가 된다 — 글 안에서 재생하려면 「동영상」 버튼.
- 재생 화면 크기: 게시글 화면에서 **본문 좌우 너비를 꽉 채우고 16:9 비율**(`style.css .promo-content-view iframe.ql-video`, 2026-11-19 사용자 요청 — 종전에는 크기를 정하지 않아 300×150 으로 작았다). 편집기 안 크기는 그대로다. 앱(Capacitor 7 `BridgeWebChromeClient.onShowCustomView`)의 전체화면은 앱 화면 크기만큼 채우는 방식이다.
- 영상 주인이 「다른 사이트에 넣기」를 막아 둔 영상은 어떤 방법으로도 재생되지 않는다.
- 시험: `local_server/scripts/test_promo_youtube_shorts.js` (쇼츠 변환 + 링크 버튼).

## 게시글 상세 창 — 키보드가 떠도 제자리 (2026-11-19)

- 사용자 지적: 댓글 입력창을 누르면 머리(제목)가 위로 밀려 올라가고 본문이 휴대폰 상태표시줄 밑까지 넘어갔다.
- 원인: 키보드가 뜨면 이 앱의 웹 화면은 「보이는 화면」(`visualViewport`)만 줄고 전체 화면 크기는 그대로다. 전체 화면 기준으로 가운데 놓인 창이 키보드 뒤로 들어가고, 브라우저가 입력창을 보이려고 화면을 위로 밀었다.
- 고침: 창이 열려 있는 동안 `promo.js fitPromoDetailToViewport` 가 바깥 칸(`#promo-detail-modal`)의 위치·높이를 보이는 화면에 맞춘다(나리야 채팅 `ai_chat.js fitChat` 과 같은 방식). `style.css` 는 폰에서 창 높이를 `vh`(키보드가 떠도 그대로) 대신 바깥 칸 기준(`max-height:100%`)으로 잡고, 위 여백을 상태표시줄 높이(`safe-area-inset-top`) 이상·기본 40px 로, 키보드가 떠 있으면(`promo-kb-open`) 아래 여백을 6px 로 둔다.
  → 키보드가 뜨면 제목·댓글 입력은 그대로 보이고 가운데 본문 칸만 줄어든다. 키보드가 없을 때 모양은 종전과 같다(위아래 40px).
- 켜고 끄기: `openPromoDetail` → `bindPromoDetailKeyboardFit`, `closePromoDetail` → `unbindPromoDetailKeyboardFit`(뒤로가기 버튼으로 닫아도 `closePromoDetail` 을 거친다).
- 시험: `local_server/scripts/test_promo_detail_keyboard.js`. 실기기에서 키보드를 띄워 본 것은 아니다 — 브라우저에서 보이는 화면 크기를 바꿔 재 봤다.

## 글쓰기·수정 창 — 폰에서 머리가 상태표시줄 밑으로 들어가지 않게 (2026-11-19)

- 폰(600px 이하)에서 글쓰기·수정 창(`.promo-editor-modal-content`)은 화면을 꽉 채운다(`height:100%`·`margin:0`). 위 여백이 없어 머리(「글 수정」·댓글 허용·닫기)가 휴대폰 상태표시줄 밑으로 들어갔다(사용자 지적).
- `style.css` 에서 그 창의 위를 `env(safe-area-inset-top)` 만큼 띄운다 — 앱 머리말 `.main-header` 가 쓰는 것과 같은 값.
- 시험: `local_server/scripts/test_promo_detail_ui.js` ⑧(글자 확인 — 시험용 브라우저는 상태표시줄 높이가 0 이라 화면으로는 못 잰다).

## 게시글 열기 — 가운데 스피너 · 글자 먼저 · 사진은 그 크기만큼 스켈레톤 (2026-11-29)

- 사용자: 「게시글을 눌렀을 때 게시글 창이 켜질때까지 가운데 로딩스피너가 돌다가 게시글이 로딩되면 켜지도록」 · 「사진 그 크기만큼의 영역은 스켈레톤으로 표시되다 로딩되면 바로 표출 … 텍스트는 먼저 나오고」 · 목록은 「제목, 날짜 정도만 있어도 되는데」.
- 원인(운영 실측 2026-11-28): 사진 있는 글 21개 중 19개가 사진을 본문 안에 base64 로 담고 있어 글 하나가 최대 1.3MB, 목록(`GET /api/promo`)은 모든 글 본문을 실어 9.5MB·2.7초였다.
- 서버(`local_server/routes/content.js` · `services/promo_images.js`):
  - 목록 가볍게 받기는 다른 세션이 2026-11-28 main 에 먼저 넣었다(`GET /api/promo?lite=1` — 위 절). 이 작업도 처음엔 목록에서 본문을 늘 빼려 했으나 합칠 때 그 설계(기본은 본문째 — 관리자 화면용)를 따랐다.
  - `GET /api/promo/:id?lite=1` — 본문 속 사진을 `<img src="/api/promo/:id/img/:n?v=지문" width height>` 로 바꿔 글자만 보낸다(가로·세로는 그림 파일 머리에서 읽는다 — 운영 사진 99장 모두 읽힘, 「APK 업데이트 안내」 1.29MB → 4.5KB).
  - `GET /api/promo/:id/img/:n` — 그 사진 파일(하루 저장 허용 · 사진이 바뀌면 `v` 가 바뀐다).
  - `GET /api/promo/:id/full` — [수정]용 원본 본문(조회 수 안 올림). 종전 [수정]은 목록의 본문을 썼다.
- 앱(`promo.js`): `openPromoDetail` 이 받는 동안 `promoOpenSpinner`(가운데, 화면을 투명하게 덮어 다른 곳 눌림 막음) → 받으면 창. `promoImageSkeletons` 가 사진에 `.pimg-wait`(반짝이는 회색) — 자리는 서버가 적어 준 비율 그대로, 크기를 모르는 바깥 주소 사진은 16:9. 받는 사이 다른 글을 누르면 나중 글만 연다.
- 검색은 제목만(2026-11-28 다른 세션 변경과 같다).
- 시험: `local_server/scripts/test_promo_images.js`(서버) · `test_promo_detail_ui.js` ⑩⑪(스피너·스켈레톤 — 받는 속도를 시험이 붙잡아 확인).
- 별도 에이전트 적대검증(2026-11-29) 반영: ①받는 중 뒤로가기(창 닫기)면 가운데 표시를 지우고 차례를 넘겨 늦게 온 글이 저절로 열리지 않게 ②15초 안에 안 오면 그만두고 알림(표시가 화면을 덮으므로 망이 멈추면 앱 전체가 막혔다) ③alt 안 「>」에서 태그가 끊기지 않게 따옴표 값을 건너는 정규식 ④주소의 v 가 지금 사진과 다르면 저장 금지 ⑤svg 는 서버 주소로 내보내지 않음(본문에 그대로). 못 고친 것: 글 화면에서 사진을 복사해 다른 글에 붙이면 남의 글 사진 주소가 저장될 수 있다(드문 경우 — 기록만). 시험 test_promo_images · test_promo_detail_ui ⑫.

