# _RULES.md — 짧은 규칙집 (규칙마다 **그것을 지키는 검사 이름**을 옆에)

> **이 문서를 먼저 읽는다.** 등록부 `2-4`. 만든 날 2026-09-25.
>
> 왜 짧은가 — 규칙이 적힌 문서 다섯이 합쳐 **2.7MB** 다
> (`HANDOFF.md` 2.1MB · `MASTER_PLAN.md` 347KB · `_SCHEMA.md` 145KB · `_CHATBOT.md` 95KB · `README.md` 9.5KB).
> 세션이 그것을 다 읽지 못하니 **규칙이 있어도 안 읽히고, 안 읽히는 규칙은 죽는다.**
> 이 저장소 조사가 찾아낸 뿌리 사슬의 첫 세 마디가 정확히 그것이다:
>
> | 마디 | 무슨 일이 나나 |
> |---|---|
> | ① | 규칙은 있었다 — **코드가 그 규칙을 안 읽는다** |
> | ② | 코드가 안 읽는 규칙은 **죽는다**(글만 남고 실제는 딴 길로 간다) |
> | ③ | **검사가 안 재는 자리도 죽는다** — 아무도 어긋난 것을 모른다 |
>
> 그래서 이 문서의 규칙은 **한 줄마다 검사 이름을 달고 있다.** 검사가 없는 줄은
> **「⚠검사 없다」고 적어 둔다** — 그것이 ③을 눈에 보이게 하는 유일한 방법이다.
>
> **다섯 문서는 버리지 않는다.** 그것들은 **상세와 이력**이고, 이 문서는 **지금 지켜야 할 것**이다.
> 어긋나면 **이 문서가 아니라 검사가 옳다** — 검사는 실제로 돌고, 글은 낡는다.

---

## §0. 검사를 한 번에 돌리는 법

```bash
node local_server/server.js &            # 게이트가 서버를 요구한다(없으면 스모크·V4가 전부 실패)
bash scripts/refactor/verify_all.sh      # 게이트 + 스위트 전부
```

끝에 **실패 항목을 한 번 더 모아 찍는다.** 그 블록을 읽는다 — `head`·`tail` 로 자르면
가운데 실패를 놓친다. **「돌렸다」와 「읽었다」는 다르다**(CLAUDE.md 추측금지 7).

---

## §1. 말하기 전에 — 추측 금지

> 사장님 확정 2026-08-23: *"추측하지 말고 정확히 확인해서 코드와 로직 그리고 데이터에 근거해서"*

| 규칙 | 어겼을 때 실제로 난 일 | 검사 |
|---|---|---|
| **숫자를 말하려면 방금 세었어야 한다.** 못 셌으면 「세어 보지 않았다」고 말한다 | 등록부 진행판을 손으로 적었더니 **222행**이라 했는데 실제 235행이었다 — 세는 자가 10칸을 안 보고 있었다 | `V5-44` 진행판=실측 · `test_counting_dict` |
| **「없다·안 된다·못 한다」는 확인 기록이 있어야 한다** | L-140·L-141·L-166·L-390 이 전부 이 유형. `P-13` 은 *"Pillow 이 안 깔려 있다"* 로 여러 날 묶여 있었고, `import PIL` 한 줄로 **깔려 있음**이 드러났다 | ⚠검사 없다 — **사람이 지킬 규칙**(L-390) |
| **원인은 재현하거나 코드를 끝까지 읽고 말한다** | 인용 15건을 *"원문에 없는 말"* 이라 적었는데 둘은 **글자 그대로** 있었다(한자 괄호 탓). 그다음 내가 만든 정정도 반만 맞았다 — 진짜 원인은 `best_window()` 의 고르는 법이었다 | `V5-43` 인용 없는 EXACT 주장 |
| **과거 판정을 물려받아 쓰지 않는다** | 「이미 끝났는데 마커만 안 바뀐 칸」이 하루에 **다섯** 나왔다(`2-19`·`3-30`·`P-11`·`4-2`·`P-9b`) | `V5-44` · `V5-24` 「사람이 봐야 한다」 표시 |
| **남이 한 말을 옮길 때도 이 규칙이 걸린다** — 특히 「없다·미구현」류 | 2026-08-27 하루에 네 번. 전달은 **두 겹으로 낡는다** | ⚠검사 없다 — 사람이 지킬 규칙 |
| **틀린 것을 알면 즉시 정정한다.** 옛 서술은 **지우지 않고** 정정을 붙인다 | 이 저장소의 기록 규약 자체다 — 지우면 왜 틀렸는지가 사라진다 | ⚠검사 없다(규약) |

---

## §2. 재는 법 — 숫자를 만들 때

| 규칙 | 왜 | 검사 |
|---|---|---|
| **뜻과 범위를 먼저 못박는다.** 「근거 조문 행」 같은 말은 뜻이 여럿이다 | 같은 이름의 수가 넷 다르게 나왔다. 원인 둘 — ①범위가 달랐다(+3,685) ②표 **머리행**을 데이터 행으로 셌다(+1,248, 버그) | `test_counting_dict` · `_dashboard/loop/_counting.js`(정의의 유일한 자리) |
| **★검사는 챗봇·제품이 쓰는 그 함수를 부른다.** 세는 법을 검사 안에 다시 짜지 않는다 (**L-136**) | 다시 짜면 **두 자가 갈린다** — 제품은 틀린 채 검사만 통과한다 | 게이트 대부분이 이 꼴이다. 어긴 자는 새로 만들 때 잡는다 |
| **규칙은 한 곳에만 둔다** (**L-386**) | 낱말 목록을 두 곳에 적었더니 **917 ↔ 987** 로 갈렸다. `_dashboard/bnum_words.json` 한 곳으로 모았다 | `test_counting_dict` · `test_meta_schema` |
| **빨간불에 기준선을 다시 굽지 않는다** (**G-49**) | 기준선을 고쳐 통과시키면 그 자리는 영영 안 보인다. 나빠진 것이 정당하면 **왜 정당한지 커밋에 적고** 갱신한다 | 게이트가 `--base …/pinned|baseline` 으로 잰다 |
| **0 을 요구할 수 있는 자리와 아닌 자리를 가른다** | 모든 링크가 대칭일 필요는 없다 → `V5-10` 은 **늘지 않는 것만** 본다. 별표 복원은 원본이 있어야 한다 → `V5-20` 도 같다 | 각 게이트 머리 주석에 적혀 있다 |
| **판정이 안 바뀌어도 한 층 아래를 잰다** (**L-389**) | 「변경 이력」이 점수에 섞여 있었다 — **판정은 그대로였지만** 검색어 46.6%의 무게가 왜곡돼 있었다 | `test_score_body` |
| **A/B 는 A 를 먼저 재야 A/B다** (**L-391**) | 옮긴 뒤에만 재면 「원래 그랬다」와 「내가 바꿨다」를 가릴 수 없다 | `scripts/refactor/ab_card_html.js` |
| **「기계가 고르지 않는다」** (**G-34**) — 사람 판단이 필요한 칸은 기계가 닫지 않는다 | 기계가 닫은 칸은 근거 없이 「끝」이 된다 | `worklist_progress.py --gate`(V5-44)가 **후보만** 내놓는다 |

---

## §3. 코드를 고칠 때

### ⓐ 카파시 4 (상세 `.claude/skills/karpathy-guidelines/SKILL.md`)

1. **코딩 전에 생각** — 추측 말고, 모르면 묻는다. 해석이 여럿이면 **다 제시한다**.
2. **단순함 우선** — 시킨 것만, 최소 코드로. 요청 안 한 유연성·추상화 금지.
3. **외과수술식 변경** — 고쳐야 할 것만. 멀쩡한 옆 코드·주석·포맷을 「개선」하지 않는다.
4. **목표 기반** — **검증 가능한 성공 기준**을 먼저 정하고 통과할 때까지 반복한다.

⚠**검사 없다** — 사람(또는 검토자)이 지킬 규칙이다.

### ⓑ 새 코드의 자리 (배치 결정 트리)

| 물음 | 자리 |
|---|---|
| 없으면 앱이 안 뜨나 | `client/js/core/` |
| 둘 이상 기능이 함께 쓰나 | `client/js/shared/<utils\|ui\|geo\|tide>/` |
| 4개 탭 중 하나의 화면 기능 | `client/js/<forecast\|ocean-map\|marine-life\|notice>/<기능>/` |
| 탭 밖 독립 기능(푸시·위치·태풍·AI·설정·관리자) | `client/js/<기능>/` |
| 서버 코드 | `local_server/routes\|services\|advisory/` |

검사: `V2` 경로 무결성(`check_paths.js`) · `V3` 로드 순서(`check_order.js`) ·
`V2-b` 절대경로(`check_abs_paths.js`).

### ⓒ 반드시 지킬 것

| 규칙 | 검사 |
|---|---|
| **파일 헤더** — 역할(초보자용 1~3줄) + `[연계]` + `[로드 순서]` | ⚠검사 없다 (`check_comment_only.js` 는 있으나 게이트에 안 걸려 있다) |
| **함수 주석** — 무엇을 한다 + 예시 + `@param/@returns` + `[연계]` | ⚠검사 없다 |
| **문서는 코드와 같은 커밋**에서 갱신 | ⚠검사 없다(규약) |
| **설계도면 재생성** — 파일 추가·이동·삭제 시 `node scripts/refactor/gen_architecture.js > ARCHITECTURE.md` | `V3-b` 설계도면 최신성(`gen_architecture.js --check`) — 2026-12-06 신설. 그 전에는 검사가 없었다 |
| **로드 순서** — `index2.html` script 순서 = 실행 순서(번들러 없다) | `V3` 로드 순서 |
| **커밋 전 게이트 통과** | `verify_all.sh`(CI 가 자동으로 돈다 — `.github/workflows/verify-all-gate.yml`) |
| **화면을 뜯기 전에 시험을 깐다** — 특히 **관리자·운영자 화면**(아무도 비명을 안 지른다) | `test_admin_cards`(카드 7종) · `test_chat_render`(답변 렌더) |

### ⓓ 단계가 끝날 때마다 네 가지 (사장님 확정 2026-08-20)

1. **기계 확인** — 그 단계가 건드린 검사를 돌린다. **숫자가 나빠졌으면 넘어가지 않는다.**
2. **판정 근거 확인** — 그 단계가 낸 「없다·못 한다」를 표본으로 뽑아 **확인 기록이 있는지** 본다. 없으면 무효다.
3. **도구 자체 의심** — 새 검사를 만들었으면 *"이 검사가 통과했다고 정말 괜찮은가? 무엇을 안 보고 있나?"*
4. **결과 기록** — 「확인함」이 아니라 **무엇을 어떻게 확인했는지** 커밋 메시지에 적는다.

---

## §4. git — 디렉토리째 금지 (사장님 확정 2026-08-23 · **L-171**·L-179)

| 규칙 | 실제로 난 사고 | 검사 |
|---|---|---|
| `git add -A` · `git add .` **금지** | 남의 미완성 작업을 커밋에 쓸어담았다(2회) | ⚠검사 없다 — 습관으로 지킨다 |
| `git checkout -- <디렉토리>` **금지** | 남이 방금 끝낸 판독 23장을 지웠다(「500m→50m」 같은 안전 직결 수정이 날아갔다). 2026-09-25 에 또 났다 — 되돌리기 한 번이 **남의 수정 둘**을 지웠다(**L-388**) | ⚠검사 없다 |
| **파일을 고치는 스크립트는 자기가 고친 경로를 남긴다** — `_dashboard/loop/_touched.py` 의 `Touched` | 되돌릴 목록이 없으면 디렉토리째 되돌리게 된다 | `V5-33` 원문 수정의 되돌리기 기록 |
| **되돌릴 때는 그 목록만** — `python3 _dashboard/loop/_touched.py --revert <기록파일>` | 같은 이유 | `V5-33` |
| **커밋은 경로를 개별 지정한다.** 좁혀야 하면 `git add -- <경로> ':(exclude)<남의 경로>'` | 같은 이유 | ⚠검사 없다 |

---

## §5. 원문(raw)·위키

### ⓐ 데이터 품질 4축 — 이 순서로 본다 (사장님 확정 2026-08-20)

| 축 | 무엇 | 검사 |
|---|---|---|
| ① **수집** | 자료가 실제로 있나 — **「구조적으로 못 얻는 것」과 「얻을 수 있는데 안 한 것」을 반드시 가른다** | `V5-9`(`collect_eval.js`) |
| ② **형태** | 챗봇이 읽을 수 있는 꼴인가 | `V5-3`(`citation_table_scan.js`) |
| ③ **도달** | 챗봇이 실제로 그 자료에 닿는가 | `V5-5`·`V5-7`·`V5-8`·`V5-8c` |
| ④ **연결** | 자료끼리 이어져 있는가 | `V5-2`(깨진 링크) · `V5-10`(한쪽만 걸린 링크) |

> ⚠**정정 (2026-09-25)** — `CLAUDE.md` 는 *"①없음(신설 예정) … 비대칭 링크갭은 미게이트"* 라고
> 적고 있다. **낡았다.** ①은 `V5-9`, 비대칭 링크는 `V5-10` 이 지금 본다(`verify_all.sh` 515·523행).
> 옛 문장은 지우지 않고 이 정정을 붙인다.

### ⓑ 원문을 고칠 때

- **원문(raw)을 고치는 일은 되돌릴 수 있어야 한다** — `Touched` 기록 없이 고치지 않는다 (`V5-33`).
- **발췌본은 발췌라고 적는다** — 마무리 정직문구 3종(A·B·C) (`V5-38` · `V5-36` 발췌 범위가 사실인가).
- **「다음 각 호」라 해 놓고 그 글이 없으면** 결손이다 (`V5-16`).
- **아직 오지 않은 시행일의 조문을 현행으로 쓰지 않는다** (`V5-14`).
- **같은 고시 사본끼리 판이 맞아야 한다** (`V5-15`).

### ⓒ 위키에 올릴 때(승급)

- 승급 요건은 `_SCHEMA §5-D` 다. 기계 판정은 `V5-13` 이 **이번에 올린 쪽만** 본다.
- **사람이 봐야 하는 것은 `⚠REVIEW` 마커로 남기고 대기열에 등록한다**
  (`V5-24` · `test_review_marker_registered` · `test_unverified_review`).
- **위키 표준 절**은 `06_STANDARD_SECTIONS.md` 가 아니라 `_dashboard/section_rules.json` 이 정한다
  (글만 있고 검사가 없던 자리였다 — 뿌리 사슬 ③). 검사 `V5-35` · `test_section_ready`.
- **점수에 과거 서술을 섞지 않는다** — 「변경 이력」 절은 검색 점수에서 뺀다. 단 **본문은 그대로 둔다**
  (인용·모델 컨텍스트·되묻기는 본문 전체를 봐야 한다). 검사 `test_score_body`.

### ⓓ 그림은 읽지 않고 원본을 보여 준다 (사장님 확정 2026-10-03 · **Q-19**)

> 사장님 원문(요지): *"텍스트로 뽑을 수 있는 부분은 위키로 만들어서 답변에 활용할 수 있지만, 텍스트로 뽑을 수 없는
> 그림 형태로 되어 있는 것은 굳이 OCR 할 필요 없이 그냥 바로 그 답변으로서 그 그림을 보여주는 방식"* —
> AI 가 읽어도 오독할 수 있고, 사람이 그 많은 그림을 다 볼 수도 없고, 오래돼 흐려진 그림은 누가 봐도 같다.

- **새 그림을 OCR·AI 판독으로 글로 옮기지 않는다.** 본문 그림·별표 속 그림·스캔 쪽 모두.
- **이미 있는 판독문은 검색용으로만 쓴다** — 챗봇이 「어느 그림을 띄울지」 찾는 데는 쓰되, **답변에 그 숫자를 인용하지 않는다**
  (사장님 선택 「검색용으로만 남김」). ⇒ 그림 값 686개를 사람이 맞춰 보는 일(`3-28`)은 **필요 없어졌다.**
  ★**사람이 옮겨 적은 판독값도 같다**(2026-10-06 사장님 「모두 검색용」) — raw 판독 494묶음 중 약 59묶음은 사장님이 원본을 보고 옮겨 적었거나 확인했지만,
  위키에 옮겨진 값은 누가 읽었는지 가를 수 없어 **한 규칙으로 간다.** 답에는 숫자를 쓰지 않고 「원문 그림으로 정해져 있다 — 별표·조문 창에서 확인」으로 안내한다.
  ★**막는 곳은 `services/picture_text.js` 한 곳이다**(3-75 · 2026-10-06) — 모델에 넘기는 근거(답변·되묻기·용어설명 · raw 대체 경로 · 해역 트리)와
  조문 창 화면에서 판독문을 「〔원문 그림 …〕」 표시로 바꾼다. 그것이 기대는 자료: raw 판독 블록의 **끝 표시**(`loop/ocr_block_end.py`)와
  위키에서 숫자로 가린 줄 목록(`_dashboard/picture_wiki_lines.json` · `loop/picture_wiki_lines.py`). **새 판독 블록·위키 수정 뒤에는 두 도구를 다시 돌린다**(V5-56).
- **글자로 뽑히는 것은 그대로 글자로 쓴다** — 첨부 원본에서 글자가 그대로 나오는데 우리 글에 없는 것은 「얻을 수 있는데 안 한 것」이다(§5ⓐ①).
- **그림이 어디에 있는지는 기계가 정한다** — `_dashboard/picture_census.json`(`loop/picture_census.py`).
  원본 파일 구조(PDF 그림 배치·HWP 그림 컨트롤)만 보고 **그림 속 내용은 읽지 않는다.**
- **그림은 조문 창·별표 창에서 보여 준다 — 답 말풍선에는 그림을 넣지 않는다** (사장님 확정 2026-10-06 · `3-76` 닫음).
  본문 그림은 조문 창의 제자리, 별표 그림은 별표 창(법령정보센터 원본 쪽 그림)에 이미 뜬다.
  답 글에는 「이 기준은 원문 그림으로 정해져 있다 — 별표 N 을 열어 보라」고 말하고, **그림 속 숫자를 지어내거나 옮겨 적지 않는다**(`3-75`).

---

## §6. 등록부(`00_WORKLIST.md`)·기록

| 규칙 | 왜 | 검사 |
|---|---|---|
| **칸 머리의 마커가 그 항목의 상태다.** 끝냈으면 **머리를 먼저** 바꾸고 옛 마커는 취소선으로 남긴다 | 칸 안에는 「완료」가 적혀 있는데 머리가 ⬜ 인 칸이 계속 나왔다 | `V5-44` |
| **진행판 숫자는 손으로 고치지 않는다** — `python3 _dashboard/loop/worklist_progress.py --update` 가 다시 쓴다 | 손으로 적으면 반드시 틀린다 | `V5-44` |
| **새 교훈은 `_LESSONS.md` 맨 아래에 append 한다.** 번호를 겹치지 않는다 | 번호가 겹치면 인용이 가리키는 곳이 둘이 된다 | `V5-19` 교훈 번호 겹침 |
| **색인·목록을 만드는 자가 있으면 같은 커밋에서 다시 돌린다** (**L-209**) | 색인이 본문보다 낡으면 계기판이 거짓을 찍는다 | `V5-0` 계기판 최신성 |
| **이 규칙집의 검사 목록은 손으로 적지 않는다** — `python3 scripts/refactor/gen_rulebook.py` 가 찍는다 | 손으로 적은 목록이 낡는 것이 이 문서가 막으려는 병 그 자체다 | `V5-47` 규칙집 검사 목록 최신성 |

---

## §7. 사람만 할 수 있는 일 — 기계가 대신 고르지 않는다 (**G-34**)

- **판정이 갈리는 칸**(원문 대조가 필요한 인용, 이름이 바뀐 것인지 폐지인지) — 기계는 **후보만** 낸다.
- **사장님 결심이 필요한 칸**은 등록부에 🔴 로 두고 **선택지 ⓐⓑⓒ 와 추천**을 적는다. 기계가 고르지 않는다.
- **검토 화면을 눌러 확정하는 일** — `review_html/*.html`(인용 원문대조 · 고시 적용범위 · 별표 항목수).

---

## §8. 검사 목록 (기계가 찍는다)

<!-- 검사목록:시작 — `python3 scripts/refactor/gen_rulebook.py` 가 다시 쓴다. 손으로 고치지 않는다 -->

### ⓐ 게이트 63 개 — `bash scripts/refactor/verify_all.sh` 가 한 번에 돈다

| 검사 이름 | 무엇을 못박나 | 자 |
|---|---|---|
| `V3-b` | 설계도면 최신성(다시 만들면 저장된 것과 같은가) | `scripts/refactor/gen_architecture.js` |
| `V5-0` | 계기판 최신성(색인이 위키보다 낡지 않았나) | `local_server/knowledge/legal/_dashboard/loop/index_fresh.py` |
| `V5-3` | 근거 조문 표 무결성 | `local_server/knowledge/legal/_dashboard/loop/citation_table_scan.js` |
| `V5-4` | 정답 페이지 도달 | `local_server/knowledge/legal/_dashboard/loop/page_eval.js` · `local_server/knowledge/legal/_dashboard/loop/context_eval.js` · `local_server/knowledge/legal/_dashboard/loop/reach_eval.js` |
| `V5-5` | 근거 조문 행 도달성 | `local_server/knowledge/legal/_dashboard/loop/reach_eval.js` |
| `V5-6` | 근거 조문 인용 존재성 | `local_server/knowledge/legal/_dashboard/loop/cite_exists.js` |
| `V5-7` | 골든 문항 근거 도달성 | `local_server/knowledge/legal/_dashboard/loop/golden_eval.js` |
| `V5-8` | 조문 링크 도달성(눌러서 원문이 열리나) | `local_server/knowledge/legal/_dashboard/loop/link_ready.js` |
| `V5-8c` | 고시 지도 최신성(다른 부처 고시를 찾을 수 있나) | `local_server/knowledge/legal/_dashboard/loop/sync_notice_index.py` |
| `V5-23` | 본문 그림 도달성 | `local_server/knowledge/legal/_dashboard/loop/body_image_ready.js` |
| `V5-22` | 근거 조문 표의 법령 칸 특정 | `local_server/knowledge/legal/_dashboard/loop/law_cell_named.js` |
| `V5-18` | 꼬리표 판번호 제자리 | `local_server/knowledge/legal/_dashboard/loop/meta_schema_gate.js` |
| `V5-19` | 교훈 번호 겹침 | `local_server/knowledge/legal/_dashboard/loop/lesson_no_gate.js` |
| `V5-24` | 「사람이 봐야 한다」 표시 | `local_server/knowledge/legal/_dashboard/loop/admrul_review_gate.js` |
| `V5-25` | 74법 목록 밖 기준법급 부령 | `local_server/knowledge/legal/_dashboard/loop/tier1_outside_gate.js` |
| `V5-26` | §8-B 줄번호 인용 | `local_server/knowledge/legal/_dashboard/loop/line_cite_gate.js` |
| `V5-27` | §5-D ⓕ 각 호 개수 | `local_server/knowledge/legal/_dashboard/loop/ho_count_gate.js` |
| `V5-28` | 목차 링크 도달성 | `local_server/knowledge/legal/_dashboard/loop/index_links_gate.js` |
| `V5-29` | 감사 교차오염 | `local_server/knowledge/legal/_dashboard/loop/audit_crosstalk_gate.js` |
| `V5-30` | 검수 대기 수 일치 | `local_server/knowledge/legal/_dashboard/loop/review_count_agree_gate.js` |
| `V5-31` | 조문 머리줄 없는 원문 | `local_server/knowledge/legal/_dashboard/loop/article_head_missing_gate.js` |
| `V5-32` | 계층 별표 도달성 | `local_server/knowledge/legal/_dashboard/loop/byl_tier_ready.js` |
| `V5-33` | 원문 수정의 되돌리기 기록 | `local_server/knowledge/legal/_dashboard/loop/raw_touch_guard.js` |
| `V5-34` | 기준법·타법 이중 폴더 | `local_server/knowledge/legal/_dashboard/loop/dup_law_folder_gate.js` |
| `V5-35` | 위키 표준 절 | `local_server/knowledge/legal/_dashboard/loop/section_ready.js` |
| `V5-36` | 발췌 범위가 사실인가 | `local_server/knowledge/legal/_dashboard/loop/article_range_gate.js` |
| `V5-37` | 머리말이 본문을 잘라먹지 않나 | `local_server/knowledge/legal/_dashboard/loop/head_prose_gate.js` |
| `V5-38` | 마무리 정직문구 | `local_server/knowledge/legal/_dashboard/loop/honest_phrase_gate.js` |
| `V5-39` | 별표 파일의 속 | `local_server/knowledge/legal/_dashboard/loop/byl_body_census.js` |
| `V5-40` | 별표 항목수 대조 | `local_server/knowledge/legal/_dashboard/loop/annex_rowcount_gate.js` |
| `V5-41` | 「실측」 칸 | `local_server/knowledge/legal/_dashboard/loop/meta_measured_gate.js` |
| `V5-42` | 별표 줄의 임자 | `local_server/knowledge/legal/_dashboard/loop/annex_row_coverage.js` |
| `V5-52` | EXACT 숫자 중 어디에도 없는 것 | `local_server/knowledge/legal/_dashboard/loop/exact_claim_numbers.py` |
| `V5-53` | 옛 판에 「현행 아님」 경고 | `local_server/knowledge/legal/_dashboard/loop/gupan_notice.py` |
| `V5-54` | raw 원문의 깨진 글자 | `local_server/knowledge/legal/_dashboard/loop/broken_char_gate.js` |
| `V5-56` | 그림 판독문이 모델 근거로 새지 않나 | `local_server/knowledge/legal/_dashboard/loop/ocr_block_end.py` · `local_server/knowledge/legal/_dashboard/loop/picture_wiki_lines.py` |
| `V5-55` | 「원문 그대로」 선언과 실제 글 | `local_server/knowledge/legal/_dashboard/loop/verbatim_coverage.js` |
| `V5-43` | 인용 없는 EXACT 주장 | `local_server/knowledge/legal/_dashboard/loop/exact_claim_recheck.py` |
| `V5-46` | 본문이 가리키는데 없는 별표 | `local_server/knowledge/legal/_dashboard/loop/byl_ref_gap.py` · `loop_tool_census.js` |
| `V5-45` | 안 짚히는 자 | `local_server/knowledge/legal/_dashboard/loop/loop_tool_census.js` |
| `V5-44` | 진행판 = 실측 | `local_server/knowledge/legal/_dashboard/loop/worklist_progress.py` |
| `V5-50` | 3-6 으로 채운 51자리 = 원문 | `local_server/knowledge/legal/_dashboard/loop/section_fill_3_6.py` |
| `V5-51` | 3-22 증명이 「아니오」를 말할 수 있나 | `local_server/knowledge/legal/_dashboard/loop/coastal_ordin_collect.py` |
| `V5-49` | [미확인] 없이 나가는 REVIEW 줄 | `local_server/knowledge/legal/_dashboard/loop/unverified_leak_gate.js` |
| `V5-48` | 모델이 받는 근거자료 크기 | `local_server/knowledge/legal/_dashboard/loop/context_size.js` · `scripts/refactor/gen_rulebook.py` |
| `V5-47` | 규칙집 검사 목록 최신성 | `scripts/refactor/gen_rulebook.py` |
| `V5-20` | 표가 열 단위로 펼쳐진 자리 | `local_server/knowledge/legal/_dashboard/loop/col_split_scan.js` |
| `V5-21b` | 법률계열 별표 도달성(줄) | `local_server/knowledge/legal/_dashboard/loop/byl_line_ready.js` |
| `V5-21a` | 계층 무접두 별표 파일 도달성 | `local_server/knowledge/legal/_dashboard/loop/byl_bare_ready.js` |
| `V5-11` | 별표 도달성(고시 별표를 눌러 열 수 있나) | `local_server/knowledge/legal/_dashboard/loop/annex_ready.js` |
| `V5-8b` | 원문 덮어쓰기 신호 — 같은 폴더에 같은 ID 가 둘 | `local_server/knowledge/legal/_dashboard/loop/dup_id_check.py` |
| `V5-8c` | 도달(품질 4축 ③) — 본문에 있는데 표에 없어 챗봇이 못 꺼내는 조문 | `local_server/knowledge/legal/_dashboard/loop/body_cite_gap.py` |
| `V5-9` | 수집(품질 4축 ①) — 가져야 할 원문이 손에 있나 | `local_server/knowledge/legal/_dashboard/loop/collect_eval.js` |
| `V5-10` | 연결(품질 4축 ④) — 한쪽만 걸린 링크 | `local_server/knowledge/legal/_dashboard/loop/link_sym.js` |
| `V5-2` | 위키 링크 무결성 | `_dashboard/loop/xref_check.py` · `local_server/knowledge/legal/_dashboard/loop/lint_stage_markers.py` |
| `V5-13` | 승급 요건(§5-D) — 이번에 canonical 로 올린 쪽만 본다 | `local_server/knowledge/legal/_dashboard/loop/promote_guard.js` |
| `V5-57` | 고친 canonical 을 다른 눈이 읽었나 | `local_server/knowledge/legal/_dashboard/loop/reread_guard.js` |
| `V5-14` | 아직 오지 않은 시행일 | `local_server/knowledge/legal/_dashboard/loop/future_date_guard.py` |
| `V5-15` | 같은 고시 사본끼리 판이 맞나 | `local_server/knowledge/legal/_dashboard/loop/admrul_copy_sync.py` |
| `V5-16` | 「다음 각 목/각 호」라 해 놓고 그 글이 없는 자리 | `local_server/knowledge/legal/_dashboard/loop/mok_promise_guard.py` |
| `V5-17` | 파일에는 있는데 챗봇이 못 읽는 조문 | `local_server/knowledge/legal/_dashboard/loop/unreachable_article_guard.py` |
| — | 서버 스모크 (대표 엔드포인트) | (`verify_all.sh` 안에서 바로) |
| `V6` | API 자식 오염 가드 | (`verify_all.sh` 안에서 바로) |

### ⓑ 테스트 스위트 283 개 — 같은 게이트가 이어서 돈다

| 검사 이름 | 무엇을 못박나 |
|---|---|
| `test_tutorial` | 첫 실행 튜토리얼(client/js/onboarding/tutorial_*.js)의 뼈대를 고정한다. |
| `test_child_relevance` | 자식 정합 필터(§7.7.26) 검증 |
| `test_child_unknown_gate` | 자식 정보 '미상' 게이트 검증 |
| `test_child_confirm` | 자식 확정 관찰창 회귀 테스트 |
| `test_ef_exact_refine` | 발효시각 "범위형 → 정확시각" 정밀화 알림 |
| `test_unverified_leak` | **V5-49 의 탐지기가 진짜 잡는지** 고정 문장으로 확인한다. |
| `test_split_law_ask` | **쪼개진 법을 옛 이름으로 물었을 때 되묻는가** (2026-09-26 신설, 4-6) |
| `test_section_name_kinds` | 표준 절 이름의 세 갈래 — 「없다」 / 「꼬리표」 / ★「이름다름(뜻은 같다)」 |
| `test_ref_tier_route` | 3-64 — 가리킴 앞의 **계층어**를 읽어 그 계층의 별표로 보낸다 (그리고 **안 보낼 것은 안 보낸다**) |
| `test_cancel_verdict_room` | 판정 보류실 e2e 시뮬레이션 |
| `test_push_pagination` | 2026-07-13 실사고: 전국 구독자에게 여러 해역 동시 "발표"(publish) 푸시가 |
| `test_push_history_fail` | 푸시는 나갔는데 발송 기록 저장만 실패했을 때 「다시 보내지 않는가」 |
| `test_bulletin_cancel_scanner` | bulletin_cancel_scanner 단위 테스트 |
| `test_parent_release_debounce` | 부모 해제 디바운스 검증 |
| `test_zone_split` | 구역 분할(제주도남쪽바깥먼바다 → 남서쪽·남동쪽바깥먼바다) 검사. |
| `test_regional_marine_parse` | 지방기상청 단기예보 PDF 해상 표 읽기 — 칸 수를 표 머리에 맞추는지 검사. |
| `test_week_sea_parse` | 주간예보 PDF 「4.해상날씨」 → 중기 해상예보 꼴 — 제주도해상 줄을 제 날짜 열쇠로 읽는지 검사. |
| `test_zone_tree_wiring` | 해역·항해구역 트리(zone_tree.json) 실서빙 배선 회귀 테스트 |
| `test_ask_context` | 이해확인 · 상황질문(범위좁히기) · 온디바이스 프로필 확인 회귀 테스트 |
| `test_naver_term_step` | 모르는 구어 해소(네이버 뜻 확인) 회귀 테스트 |
| `test_article_images` | 조문 본문 안 원문 이미지 — 마커 정리·참조 상한 회귀 테스트 |
| `test_chat_render` | 답변 본문 조문 링크 · 별표 표 줄 잇기 회귀 테스트 |
| `test_glossary_parse` | 구어 표(`wiki/_glossary.md`) 파싱이 링크문법 때문에 줄을 잃지 않는가. |
| `test_citation_chain` | 근거 목록(citationChain)이 고시·지침·조례를 잃지 않는가. |
| `test_clarify_options` | 되묻기가 "어떤 법이냐"고 물으면서 정작 1순위 법을 빼놓지 않는가. |
| `test_unverified_review` | 미검증(⚠REVIEW) 내용을 **지우지 않고 표시해 보내는지** 고정한다. |
| `test_accident_sheet` | 사고 분석 바텀시트·격자가 조용히 깨지지 않게 고정한다. |
| `test_pending_law` | 예고본 사전수집·시행일 자동 전환(H-29 트랙 C)을 고정한다. |
| `test_hazard_rocks_tide` | 간출암 조석 곡선 팝업이 조용히 깨지지 않게 고정한다. |
| `test_tide_edges` | 간출암 조석 상자(해양안전 위험지형 팝업·연안 브리핑 바위 상자)의 네 가지 결함이 다시 생기지 않게 고정한다. |
| `test_hazard_rock_tide_labels` | 간출암 조석 상자 곡선 위 「현 시각」 라벨이 「잠김」·「노출」 라벨과 겹치지 않게 고정한다. |
| `test_tide_field_memory` | routes/tide_field.js; 임시 메모리 파일·앵커만 사용, 실제 수집/키/운영 파일 없음. |
| `test_guide_tabs` | 「안내」 팝업이 화면·데이터와 어긋나지 않게 고정한다. |
| `test_tab_structure` | 하단 메뉴·하위탭 구성이 조용히 되돌아가지 않게 고정한다. |
| `test_usage_keys` | 사용량 통계 회귀 검사 — ①앱이 세는 모든 기능 키에 한글 이름표가 있는가 |
| `test_maintenance_tree` | 점검 탭(선택 차단) 회귀 검사 — ①관리자 트리(admin.js featureTree)의 모든 id 가 |
| `test_overlay_solo` | 해양안전 오버레이가 "한 번에 하나만" 켜지는지 실제로 눌러 본다. |
| `test_ocean_overlay_labels` | 해양종합정보 색칠 지도 위 수치 라벨(ocean_overlay_labels.js)을 고정한다. |
| `test_wiki_brief_bulk` | 「위키 반영 지시문」을 만드는 `services/legal_wiki_brief.js` 가 **큐에 있는 것만** 옮겨 |
| `test_amend_applied` | 개정검토 「위키 반영 완료」 장부가 제대로 읽히고 쓰이는지, 그리고 「📋 승인분 전체 지시문」이 |
| `test_review_marker_registered` | 위키 본문에 `⚠REVIEW-<식별자>` 마커를 달아 놓고 **승인 대기열 |
| `test_stale_reopen` | 관리자가 닫아 둔 「원문신선도」 카드라도 **원문이 아직 낡아 있으면 다시 대기로 |
| `test_fresh_rescan_on_deploy` | 고친 원문이 배포되면 서버가 **원문신선도 점검을 스스로 한 번** 돌리는지 확인한다. |
| `test_mok_rescan_on_deploy` | 고친 원문이 배포되면 서버가 **원문결손 점검을 스스로 한 번** 돌리는지 확인한다. |
| `test_review_card_view` | 관리자 「⚠수치검증」 카드를 사람이 **보고 판단할 수 있게** 만든 것들이 살아 있는지 확인한다. |
| `test_mok_audit_scanner` | 「원문결손」 스캐너(조문 목 누락 · 고시 별표 누락)의 배선이 **살아 있는지** 확인한다. |
| `test_add_other_law_refresh` | `add_other_law_article.js --refresh` 가 **raw 원문을 안전하게 갈아 끼우는지** |
| `test_pressure_card` | 바텀시트 "기압" 카드가 조용히 깨지지 않게 고정한다. |
| `test_typhoon_source` | 태풍 탭 "자료 출처" 전환이 조용히 깨지지 않게 고정한다. |
| `test_typhoon_jma` | 태풍 탭의 "일본(JMA)" 출처가 조용히 깨지지 않게 고정한다. |
| `test_typhoon_ecmwf` | 태풍 탭의 "유럽(ECMWF)" 출처가 조용히 깨지지 않게 고정한다. |
| `test_khoa_https` | 개방海(국립해양조사원, khoa.go.kr)를 http:// 로 부르는 코드가 없게 고정한다. |
| `test_khoa_stream_cache_memory` | 유향·유속·수온 캐시의 과거 슬롯 제거와 73슬롯 상한을 검증한다. |
| `test_vsby_imglist_check` | 해구별 시정(RDPS 래스터) imgList 확인 실패가 상태로 드러나는지 고정한다. |
| `test_vsby_stale` | 시정 표시가 「최신 자료가 아니면 정보 없음」으로 나오는지 확인한다(사용자 확정 2026-10-15). |
| `test_byl_decl` | 별표 파일 **선언줄** 판독(`bylDeclLine`·`parseBylDecl`·`hasBylBody`). |
| `test_treaty_caselaw_meta` | §5-6 국제협약 · §5-7 판례변동 메타를 **읽는지** 고정한다. |
| `test_context_budget` | 모델에게 넘기는 [근거자료]의 **합계 상한**(P-19)을 고정한다. |
| `test_table_rows_slice` | 큰 표를 가진 별표 쪽이 근거자료에 **질문과 맞는 행으로** 실리는지 고정한다. |
| `test_counting_dict` | ★**세는 법 사전**(2-6)이 정한 뜻과 범위를 고정한다. |
| `test_silent_catch` | 2-6b ★「조용히 삼키는 catch」의 뜻을 고정하고 **늘지 못하게** 막는다. |
| `test_gate_5xx_class` | G-47 ★V4 게이트가 5xx 를 「환경」으로 봐주는 **잠금**을 고정한다. |
| `test_meta_schema` | 2-2 ★꼬리표(`_meta.json`) 의 **뜻과 제자리**를 고정한다. |
| `test_admrul_review` | V5-24 의 자를 고정한다 — 「사람이 봐야 한다」 표시 세는 법 (2026-09-23, G-24 · 2-19) |
| `test_ho_count` | §5-D ⓕ 「각 호 N개」 세는 법을 못박는다 (2026-09-23, G-7) |
| `test_section_ready` | V5-35(위키 표준 절)의 「세는 법」을 못박는다. (3-4) |
| `test_treaty_article` | **조약 조문머리(꼴④)** 를 못박는다. (3-51) |
| `test_byl_body_kind` | 별표 파일의 **속이 무엇인가**를 세 갈래로 가르는 자를 못박는다. (3-49) |
| `test_box_rows` | `countBoxRows()` — 표의 「행」을 세는 자 (Q-18 결심 ①, 2026-09-24). |
| `test_score_body` | ★「변경 이력」이 **검색 점수에서 빠졌는지**를 고정한다. (결심 4-5ⓐ) |
| `test_admin_cards` | ★관리자 검토 카드 **7종의 HTML 을 못박는다**. (4-1 · 4-3) |
| `test_review_sources` | ★⚠수치검증 카드의 「원문 보기」를 못박는다. (2026-11-02 사용자 요청) |
| `test_review_replay` | 관리자 검토 센터에서 누른 「승인」이 **배포 뒤에도 남는지** 확인한다. |
| `test_ocean_menu_ui` | 해양종합정보 새 메뉴 화면(통합 메뉴 — 2026-11-23 부터 앱이 뜨면 바로 이 화면)을 실제 브라우저로 눌러 본다. |
| `test_tide_points_layer` | 해양종합정보 [전체 메뉴] 「조석」 스위치(바다타임 지점 구역·핀 · 지점 조석 · 월별 물때)를 실제 브라우저로 눌러 본다. |
| `test_ocean_marker_glide` | 해양종합정보 지도의 기상부이·CCTV 표시가 확대·축소 때 「가까운 표시 자리에서 나와 제자리로 / 가까운 표시 자리로 모여」 |
| `test_tidebed_utf8_chunks` | TideBED 응답을 조각으로 받을 때 한글(기준항 이름)이 깨지지 않는지 본다. |
| `test_tidal_current_day` | 조석 칸 「조류」 줄 계산(정조·가장 센 때)과 그 창구(GET /api/ocean/khoa-stream-day)를 시험한다. |
| `test_sw_cache_keep` | 배포 뒤 「바뀐 파일만 다시 받기」를 실제 브라우저의 서비스워커로 시험한다. |
| `test_sw_no_recheck` | 「확인된 파일은 서버에 다시 묻지 않는다」(client/sw.js, 2026-12-14)를 실제 브라우저의 서비스워커로 시험한다. |
| `test_sw_push_tag` | 웹 알림 이름표(tag) 검사 — client/sw.js 의 push 수신이 알림마다 어떤 이름표를 붙이는가. |
| `test_web_push_test` | 「웹 푸시 관리자 시험」을 뺀 뒤 남은 것 검증 |
| `test_mulddae_lunar` | 물때(1물~14물·조금·무시)와 음력 날짜 계산을 검사한다. |
| `test_promo_lite` | 공지 목록이 본문(사진 base64) 없이 가볍게 오고, 같은 목록을 두 번씩 받지 않는지 본다(2026-11-28). |
| `test_survey_launch` | 설문 팝업은 이 기기에서 앱을 3번째 이상 켰을 때만 뜬다(2026-12-05)를 실제 Chromium 으로 index2.html 을 띄워 본다. |
| `test_cctv_status` | CCTV 작동현황 점검(services/cctv_status.js)과 「안 나오는 CCTV = 금지 표시 마커」(ocean_cctv.js)를 고정한다(2026-12-06). |
| `test_cctv_relay` | http CCTV 영상 중계(routes/cctv_relay.js)와 앱 쪽 되돌림(cctv4.js _showRelayNotice)을 본다(2026-12-09). |
| `test_cctv_favcluster` | CCTV 「묶음 말풍선 + ★ 상시 표시 + 즐겨찾기만 보기」를 실제 브라우저로 확인한다. |
| `test_map_font` | 설정 「글자 크기」(작게·보통·크게)가 해양종합정보 **지도 위 글자**에도 먹는지 실제 브라우저로 확인한다. |
| `test_admin_tidy` | 통합 관리자 센터 정리(2026-12-07) 검사 — ①지운 화면 셋(장부·특보 수정·통보문 관찰의 AI 시험)이 다시 생기지 않았나 |
| `test_report_admin_guard` | 제보·댓글 신고·차단 주소 가운데 **관리자만 쓰는 것**은 관리자 열쇠(X-Admin-Token) 없이는 안 되고, |
| `test_admin_chat` | 「관리자와 대화」(routes/admin_chat.js) 서버가 정한 대로 도는지 본다 (2026-12-08 신설). |
| `test_comment_admin_guard` | 댓글 주소(/api/comments…)에서 「관리자」는 관리자 열쇠(X-Admin-Token)가 맞을 때만인지 본다 (2026-12-08 — |
| `test_survey_admin_guard` | 설문 관리자 주소 7개(만들기·고치기·지우기·마감·복제·응답 보기·CSV)가 관리자 열쇠(X-Admin-Token) 없이는 안 되는지 본다 |
| `test_warn_zone_retry` | 특보구역 자료(/api/warn-zones · /api/warn-zones-sub) 받기가 실패해도, 스위치를 다시 누르지 않아도 |
| `test_cctv_status_admin` | 관리자 → 점검 → 데이터 수집현황 → 「CCTV 작동현황」 하위 탭이 서버 점검 결과를 바르게 그리는지 본다(2026-12-07). |
| `test_promo_images` | 공지 게시글 사진 따로 받기 검사 — 글은 사진을 「주소 + 가로·세로」로 바꿔 글자만 먼저 · 사진은 따로 · 고치기용 원본. |
| `test_pc_layout_ui` | PC 화면(왼쪽 막대 + 탭 11개, client/js/pc-layout/)을 실제 브라우저로 켜고 탭을 모두 눌러 본다. |
| `test_tide_field_floor` | 갯벌 수위 예측(client/js/ocean-map/layers/tide_field.js)의 「전국에서 고르고 → 확대 → 잠금」을 실제 브라우저로 눌러 본다. |
| `test_buoy_history` | 부이 관측 창고(services/buoy_history.js)가 값을 쌓고 · 72시간 지난 것을 버리고 · 파일에 남기고 · 다시 읽는지 확인한다. |
| `test_buoy_card_undefined` | 기상청 부이 자료가 막혔을 때 부이 카드에 「undefined」가 찍히지 않고, 직전 정상 자료가 지워지지 않는지 확인한다(2026-12-27 우도). |
| `test_warning_check_first` | 「서버가 켜지면 특보 확인부터 · 통보문을 다 받은 때만 계산·푸시 · 늦어지면 잠그지 않고 안내 띠」(2026-12-27)를 지킨다. |
| `test_codex_bridge` | Codex 개발자 모드(services/codex_bridge.js)의 삼중 잠금·중계를 고정한다. |
| `test_bulletin_ai` | 「AI 모델 설정」(종전 「AI 특보 분석」) 기능별 AI 순서(services/bulletin_ai.js — ① 특보 읽기·② 참고사항 해석·④ 연안 안전 브리핑)와 그 API·일감별 실행 위치를… |
| `test_bulletin_ai_ui` | 관리자 「AI 모델 설정」 탭(client/js/admin/admin_bulletin_ai.js)의 기능별 AI 순서 목록을 실제 Chromium 으로 그려 본다 — |
| `test_llm_chain` | AI 챗봇 답변 AI 사슬(services/llm_chain.js)의 순서·자동 전환·크레딧 소진 처리를 고정한다. |
| `test_legal_ask_stats` | AI 챗봇 질문 수 날짜별 집계(services/legal_ask_stats.js)와 /api/legal/ask 연결을 고정한다. |
| `test_nariya_exposure_schedule` | AI 챗봇 「자동 노출 시간」(08:00 노출 · 19:00 비노출, KST)을 고정한다. |
| `test_fav_tide_prefetch` | 즐겨찾기 조석 미리받기(OS.prefetchFavoriteTides)를 고정한다. |
| `test_fav_weather` | 즐겨찾기(★) 위 파고·바람 말풍선을 서버 창구와 실제 브라우저로 확인한다. |
| `test_buoy_value_label` | 해양종합정보 지도의 부이 아래 값(파고·풍속)과 「못 받는 부이」 표시(빨간 이름 + X)를 실제 브라우저로 확인한다. |
| `test_picture_text` | ★그림 판독문이 **모델 근거에서 빠지는지**를 고정한다. (3-75 · Q-19) |
| `test_ordin_fresh` | ★조례(자치법규)도 주간 원문 신선도 점검에 들어가 있는지를 고정한다. (3-78) |
| `test_scan_fail_honest` | ★점검이 **하나도 확인하지 못했을 때** 「이상 없음」 으로 보이지 않는지를 고정한다. (3-80) |
| `test_fresh_progress` | 관리자 「원문신선도」 방의 **「지금 점검」 진행 게이지**가 살아 있는지 확인한다. |
| `test_admrul_fresh_plain_no` | 원문신선도 카드의 「발령번호」가 검색 응답의 강조 조각 덩어리로 찍히지 않게 고정한다. |
| `test_collect_approved` | ★관리자가 승인한 개정은 **법령이든 행정규칙이든** 한 명령으로 받는다. (3-82) |
| `test_mok_brief` | ★원문결손 방의 「📋 대기 전체 지시문」 (3-83) |
| `test_mok_excerpt` | ★원문결손 점검이 **스스로 발췌라고 밝힌 파일**을 결함으로 세지 않는다. (3-85) |
| `test_scan_catchup` | ★개정 스캔이 며칠 실패한 뒤에는 그 사이를 따라잡는다. (3-84) |
| `test_mok_bulk` | ★원문결손 방: 해소된 카드 자동 닫기 · 「✓ 전체 처리」 · 지시문 .md 받기 · 버튼 잘림 (3-88) |
| `test_reread_guard` | ★고친 canonical 은 다른 에이전트가 읽어야 한다 (1단계 1-2·1-3 · 사장님 결정 D2·D3, 2026-10-08) |
| `test_gale_store` | 강풍(W) 별도 저장 검증 |
| `test_risk_points` | 점수표를 원고와 대조하고 반올림한 지수의 새 단계 경계를 고정한다(연안 달·위험구역은 U81 정정 절 §13과 대조). |
| `test_risk_time` | 기존 크롤러 정규화 글자·월말·해제예고·한국 날짜 시간축을 검증한다. |
| `test_risk_score_sea` | 선택시각 예보·특보 최대후보·혼잡 결측·강풍 제외를 검증한다. |
| `test_risk_score_coast` | 연안 합산·사망배수 분리·주말·정책값·결측 생략과 U81(사람 30일 평균 대비·위험구역 후보 A)을 검증한다. |
| `test_risk_static` | 배송 정적 표가 원본 관광지·위험구역·이안류·기하 계약을 보존하는지 검사한다. |
| `test_coast_accidents` | 관광지별 주변 연안 인명사고 정적 표(coast_accidents.json)가 유형·기간·중복·영역 계약을 지키는지 |
| `test_risk_geo` | 홀·다중면·경계 포함·방위·거리·겹침 동률 기초를 검증한다. |
| `test_risk_format` | U77·U78의 위험예측 서식·색·좌표와 HTML/URL 처리를 제품 함수로 검사한다. |
| `test_risk_preview` | 위험예측 미리보기와 실제 앱의 원본 스위치 CSS·스크립트 순서·오버레이 연결을 검사한다. |
| `test_risk_lifecycle` | 실제 위험예측 조율기의 공식 선박 예보의 독립 요청·2일(오늘·내일) 시간축·실패 복구·뒤로가기 스택·OFF 경쟁과 API TTL을 검사한다. |
| `test_risk_map_layer` | 실제 관광지·육지·섬 원천 전체를 제품 OpenLayers 지도 층에 넣어 빈 형상 회귀와 상세 시트의 실제 연안 합계 설명을 검사한다. |
| `test_khoa_wms_cache` | 지도 타일 임시 저장(/api/ocean/khoa-wms)이 약속대로 움직이는지 고정한다. |
| `test_mem_cache` | 메모리 창고(services/mem_cache.js)의 약속을 고정한다. |
| `test_packed_body` | 「한 번 눌러(압축해) 두고 보내기」(services/packed_body.js)와 그것을 쓰는 세 주소의 약속을 고정한다. |
| `test_ocean_point_cache` | 지도에서 한 점을 눌렀을 때 쓰는 자료(바람·파고 예보 · 바람 현재값)를 |
| `test_proxy_cache` | 기상청 것을 대신 받아 주는 두 주소가 「한 번 받은 것을 잠깐 들고 있어도」 예전보다 늦지 않은지 고정한다. |
| `test_risk_collectors` | risk_collector_io 및 세 수집기 · 운영키/외부 HTTP/푸시 호출 없음 |
| `test_risk_store` | risk_store + 계산기 · 임시 fixture 파일만 읽고 기존 수집 파일/푸시를 수정하지 않는다. |
| `test_tour_concentration_daily` | 관광지 집중률 「그날 값」 매일 쌓기(appendDaily)가 해마다 파일에 쌓이고 5년보다 오래된 날을 지우는지 검증한다. |
| `test_risk_missing_notice` | 실제 risk_store 가 임시 자료로 만든 상세 응답을 실제 RiskSheet(Chromium)에 그대로 넣고, 같은 원천 상태를 관리자 오류이력에도 넣는다. |
| `test_risk_store_file_cache` | 위험예측 파일 캐시 회귀: 작은 상태/쿼터 갱신은 큰 자료를 재파싱하지 않되 |
| `test_risk_errors` | risk_error_history / risk_errors / 기존 admin_auth. 외부 수집·실사용 인증키 없음. |
| `test_risk_errors_ui` | 제품 admin.js / risk_sheet.js. 운영 API·인증정보 없이 Chromium 사용. |
| `test_risk_errors_filter_ui` | 관리자 오류현황의 원천·상태 필터가 현재 상태·이력 둘 다에 걸리는지와 상태 배지 색을 실제 라우터+Chromium 으로 검사한다. |
| `test_data_collection_status` | 관리자 「데이터 수집현황 → 수집 목록」의 목록표(manifest)·계산·API 를 검사한다. |
| `test_collect_fail_alert` | 이안류·기상청 MMIS 수집 실패 관리자 푸시(services/collect_fail_alert)를 고정한다. |
| `test_data_collection_ui` | 관리자 → 점검 → 「데이터 수집현황」 화면을 실제 라우터 + Chromium 으로 검사한다. |
| `test_zone_forecast_guard` | 해구별 기상예보 수집이 새 판을 못 받았을 때 「새 판 없음, 기존 판 유지」를 기록하고 |
| `test_risk_history_sources` | 오류 감시의 본문 제거·손상 판별·공개 저장소와 같은 신선도·갱신/삭제를 검사한다. |
| `test_risk_routes` | routes/risk_forecast.js · 임시 보고서/가짜 저장소만 사용, 수집/키/푸시 없음 |
| `test_risk_accident` | 공식 선박사고 순차수집·원자게시·3시간원본·클릭공간매칭을 임시자료로 검증한다. |
| `test_marine_fusion` | 해상 통합의 누락·중복·시각·사고유형·관할 집계와 최신 수집의 정상본 보존을 검증한다. |
| `test_harbor_cells` | 「항구 칸」(항·포구·방파제 안 — 정박·계류 배가 늘 세어지는 해상 교통 칸)을 혼잡 판정에서 빼는 일을 검사한다. |
| `test_marine_ui` | 실제 Chromium에서 해상 지도 [혼잡도][위험 예측]·현재 척수(선종·톤수 표시 없음)·사고 이력·시각 버튼·시각 독립·실패 복구·모바일 렌더링·HTML 보호를 검사한다. |
| `test_risk_basemap` | 위험예측을 켜면 배경이 위성지도로 바뀌고, 끄거나 없애면 켜기 전 배경으로 돌아오는지(과제12)와 |
| `test_risk_main_time` | 메인 시각(하단 5버튼·시각 토스트)과 연안 색 범례(2026-10-16)를 실제 Chromium에서 검사한다. |
| `test_risk_sheet_ui` | 휴대폰 크기 Chromium에서 위험예측 바텀시트의 하단 탭 가림 방지·고정 머리/스크롤 본문·즉시 스켈레톤과 늦은 응답 보호·고정 일시 표시·위험구역 아코디언과 보이는 지도 중앙 이동을 검사한다. |
| `test_risk_sea_sheet_ui` | 해상 위험 예측·분석 화면(2026-10-15 확정 시안 8차 + 추가 확정 5가지, 지도 조작부 시안)을 실제 Chromium 에서 검사한다. |
| `test_risk_station_label` | 위험예측 시트(해상·연안 부제, 위험구역 목록)의 관할 문구가 「제주해양경찰서 한림파출소 관할」 꼴인지 검사한다. |
| `test_realtime_tolerant` | 실시간 선박 교통 수집이 「이상한 줄 하나」 때문에 전체를 버리지 않고 그 줄만 빼는지, |
| `test_traffic_history` | 교통량 2주 그래프용 서버 쪽(30분 척수 이력·특보 발효 구간·칸→특보구역·조회 API)을 검사한다. |
| `test_sea_traffic_profile` | 관할 브리핑 해역별 「최근 14일 선박 동향」 계산(services/sea_traffic_profile.js)을 검사한다. |
| `test_no_mtis_web` | 서버 코드가 MTIS 웹 화면(mtis.komsa.or.kr)에 자동 접속하지 않는지 지킨다. |
| `test_root_deps` | 운영 서버가 실제로 쓰는 외부 패키지가 **저장소 루트 package.json** 에 모두 들어 있는지 검사한다. |
| `test_slow_request_log` | 느린 요청 기록(services/slow_request_log.js)이 3초 넘는 요청만, 쿼리 없이, 붙잡는 요청은 빼고 남기는지 실제 HTTP 로 확인한다. |
| `test_risk_map_wait` | 위험예측 지도의 「기다림 표시」(지도 가운데 스피너·이전 색 흐림·실패 안내 2초)가 켜지고 꺼지는 때를 고정한다(2026-10-16 T4). |
| `test_life_safety_tab_keep` | 하단 「해양안전생활」 탭이 다른 메인탭에 다녀와도 마지막 화면을 유지하고 새로고침이면 처음 상태인지 실제 화면으로 검사한다. |
| `test_safety_late_overlay` | 앱을 켜고 처음 여는 지도가 「해양안전생활」이어도, 해양종합정보에서 지난번에 켜 둔 오버레이 |
| `test_risk_select_motion` | 위험예측 지도에서 해상 GR4 칸·연안 관광지를 누르면 ①선택 테두리가 해구기상 해구 칸 선택과 같은 모양(시안 #4fc3f7·2.5px)으로 바로 보이고 |
| `test_risk_coast_day` | 위험예측 연안 「하루 하나」(T24)의 화면을 실제 index2.html 전체(Chromium)로 검사한다 — |
| `test_station_briefing` | 「활동지점 안전 브리핑」(파출소 관할) 서버 1단계 시험 — 고정 입력(가짜 자료)으로 규칙·AI 순서·검증·저장·일정·노출을 결정론적으로 확인한다. |
| `test_station_briefing_ui` | 「활동지점 안전 브리핑」 2단계(화면)를 실제 Chromium 으로 index2.html 전체를 띄워 눌러 본다 — |
| `test_risk_goto_frame` | 「연안 안전 브리핑」 카드의 [위험예측에서 보기 ›](RiskForecast.openAt)로 위험예측을 열었을 때, 고른 해상 칸·연안 관광지가 |
| `test_usage_briefing_risk_ui` | 사용량 통계 「연안 안전 브리핑」·「위험예측」 두 묶음이 실제 클릭 한 번에 정확히 1건씩(키·건수) 서버로 가는지 실제 Chromium 으로 index2.html 전체를 띄워 눌러 본다. |
| `test_disk_usage` | 서버 디스크(Fly 볼륨) 사용량 점검(services/disk_usage.js)과 관리자 「저장소」 탭 그리기(admin_collect.js _renderDiskCard·_setStorageBad… |
| `test_backup_promo_split` | 매일 백업에서 게시물 파일(promo.json)만 「글은 날마다 · 사진은 한 번만」 나눠 올리고, 아무것도 지우지 않는 것(cloud_backup.js backupPromoSplit)을 고정한다. |
| `test_nariya_autorun` | AI 챗봇 자동 반영(services/nariya_autorun.js)을 고정한다 — 설계안(services/nariya_autorun.design.md) §5 |
| `test_nariya_pr_merge` | 자동 반영 PR 의 조건부 자동 머지(services/nariya_pr_merge.js)를 고정한다 — 설계안(services/nariya_autorun.design.md) §9 |
| `test_location_dispatch_reliability` | 위치기반 깨우기(특보·태풍) 발송 신뢰성 + 스냅샷 축약 회귀검사 |
| `test_location_alert_forecast` | location_alert_forecast.worstForZone 검증 |
| `test_forecast_gear_ui` | 해양예보 탭 아코디언 ⚙ 두 개를 실제 Chromium 으로 index2.html 전체를 띄워 눌러 본다(2026-10-17 사용자 확정). |
| `test_screen_transitions_ui` | 화면 전환(client/js/shared/ui/screen_transitions.js · client/css/screen_transitions.css)을 실제 Chromium 으로 index2.ht… |
| `test_spinner_look` | 앱의 로딩 표시가 한 모양(css/spinner.css 「바다 물결 고리」)으로 남아 있는지 본다. |
| `test_smallzone_forecast` | 소해구 예보 수집 서비스(services/smallzone_forecast.js)와 그 API(routes/weather.js GET /api/marine-small-zone-forecasts/:l… |
| `test_marine_smallzone_ui` | 실제 Chromium 에서 해구 기상전망 창(client/js/forecast/alerts/marine.js)의 소해구 표시를 검사한다(§11.10.18). |
| `test_beach_weather` | 기상청 해수욕장 날씨(수집기 services/beach_weather_collector.js · 판단·문구 services/beach_weather.js · |
| `test_notice_markdown` | 공지 게시판 「마크다운 파일 불러오기」(2026-10-20 사용자 결정 — 파일을 올리면 편집기에 채우고, 눈으로 보고 고친 뒤 저장 · 사진은 파일 안에)를 고정한다. |
| `test_text_fit` | 긴 안내 글의 줄 정렬(저장소 NOTICE.md 「줄 정렬」)을 고정한다. |
| `test_bulletin_watch` | 통보문 관찰기(services/bulletin_watch) · 내려받기(routes/bulletin_watch) 검사. |
| `test_bulletin_ai_trial` | 참고사항 AI 시험(services/bulletin_ai_trial) · 관리자 창구(routes/bulletin_watch) · 「통보문 관찰」 탭(client/js/admin/admin_bull… |
| `test_bulletin_zone_trial` | 「구역 판독」 AI 시험(services/bulletin_zone_trial) 검사. |
| `test_bulletin_admin_decide` | 관리자 확인·결정(services/bulletin_admin_decide + bulletin_status 의 결정 끼워 넣기) 검사. |
| `test_bulletin_decide_ui` | 통보문 「관리자 확인 필요」 화면(client/js/admin/admin_bulletin_decide.js) 검사. |
| `test_bulletin_status` | 통보문 기준 특보현황(services/bulletin_status) 검사. |
| `test_bulletin_docs` | 통보문 원문 보관(services/bulletin_docs) 검사 — 발자취에 든 통보문의 PDF 를 받아 쪽 그림으로 바꿔 두고, |
| `test_fishcond_collector` | 어황정보 수집기(services/fishcond_collector) 검사 — 게시판 목록 읽기, 최근 1주치만 더하기, PDF 받기·쪽 그림 만들기, |
| `test_news_collector` | 오늘의 뉴스(services/news_collector · services/news_judge) 검사 — 모으기·겹침 지우기·확실한 것만 거르기·AI 판정·같은 사건 묶기· |
| `test_bulletin_escalation` | 격상 가능성(services/bulletin_escalation) 검사 — 통보문 참고사항·날씨해설에서 「풍랑경보로 변경될 가능성」「태풍특보로 변경될 가능성」의 |
| `test_bulletin_escalation_push` | 격상 가능성 푸시(services/bulletin_escalation_push · push_helpers.generateMessage 'escalation') 검사. |
| `test_escalation_push_click_ui` | 「격상 가능성」 푸시를 눌러 들어왔을 때를 실제 화면(Chromium)으로 본다 — 받은 해역 중 화면에서 가장 위 카드 하나만 펼쳐지고, |
| `test_push_history_tabs_ui` | 관리자 「발송 이력」의 분류 칸을 실제 화면(Chromium)으로 본다 — 「격상 가능성」 칸이 있고, 누르면 격상 가능성 안내 푸시 |
| `test_regional_sea_summary` | 지방청 단기 전망 「해상 기상 요약」 검사 — 바다 항목 뽑기(규칙) · AI 답의 원문 대조(check) · 요약 흐름(없음/요약됨/원문 그대로) · |
| `test_ai_compare_trial` | 「AI 비교 시험」(services/ai_compare_trial) · 관리자 창구(routes/bulletin_watch) · 화면 카드(client/js/admin/admin_bulletin_a… |
| `test_bulletin_push` | 통보문 기준 푸시 묶기(services/bulletin_push) 검사 — 통보문 상태의 바뀜이 실제 앱 푸시와 같은 꼴(부모 해역 + 괄호 설명)로 묶이는가. |
| `test_bulletin_push_child` | 통보문 기준 푸시 — 딸린 구역(평수구역·연안바다)만 바뀔 때의 발송과 해역 줄 괄호 검사(2026-12-09). |
| `test_prelim_lapsed` | 「예고시간 지남」 검사 — 예비특보가 발표도 취소도 없이 예고한 시간을 넘긴 때와, 실제로 취소된 때를 가르는가. |
| `test_bulletin_live` | 통보문 기준 실행기(services/bulletin_live) · 기준 스위치(services/warning_source) · 그림자 MMIS(marine_warning_crawler) · 늦어짐 … |
| `test_crawler_shadow` | MMIS 크롤러의 「그림자」 모드를 실제로 돌려 본다 — 통보문 기준일 때 MMIS 쪽이 사용자 푸시·위치기반 신호를 내지 않고, |
| `test_bulletin_no_mmis` | 통보문 기준 특보(수집·계산·화면 파일·푸시)가 MMIS 수집기 쪽 파일을 부르지 않는지 지킨다. |
| `test_gale_risk_feed` | 통보문 강풍 → 위험예측 파일(services/gale_risk_feed.js) 검증 |
| `test_bulletin_journal` | 통보문 특보 기록(services/bulletin_journal — 통보문 상태 바뀜 · 실제로 나간 푸시)과 그것을 읽는 창구·스케줄 연결 검사. |
| `test_regional_sea_ui` | 「지방기상청 단기 전망」 칸(2026-11-19 종전 「종합 예보」 칸 + 지방청 카드를 한 단계로)의 모양을 실제 Chromium 으로 index2.html 전체를 띄워 본다(2026-11-19 … |
| `test_zone_trend_ui` | 특보 카드 뱃지의 오르내림 화살표를 실제 화면(Chromium)으로 본다. |
| `test_bulletin_compare` | MMIS ↔ 통보문 비교 기록(services/bulletin_compare) 검사 · 메인 출처 전환 버튼을 없앤 것(2026-11-30) 확인. |
| `test_bulletin_ai_live` | 참고사항 AI 실시간 해석(services/bulletin_ai_live) + 통보문 기준 특보현황 덧씌움(bulletin_status.applyAi) 검사. |
| `test_push_upcoming_type` | 앱 푸시(push_sender) — 발효 중 특보 위에 「다가오는 특보」가 처음 생길 때 제목 검사. |
| `test_subscriber_audit` | 2026-11-18: 관리자 센터 「푸시 알림 구독자」가 명단 줄 수(등록표 개수)여서 |
| `test_push_master_keep` | 2026-11-18: 폰 알림 권한이 허용돼 있으면 앱을 켤 때마다 "푸시 알림 받기"(master)를 |
| `test_wheel_date_picker` | 날짜칸을 누르면 휠 선택기가 뜨고, 고른 값이 칸에 제대로 들어가는지 |
| `test_promo_youtube_shorts` | 2026-11-19: 게시글 편집기 「동영상」(필름 모양) 버튼에 쇼츠 주소를 넣으면 Quill 1.3.6 이 |
| `test_promo_detail_ui` | 공지사항 게시글 상세 팝업의 새 모양(2026-11-19 사용자 확정 시안)을 실제 Chromium 으로 index2.html 전체를 띄워 본다. |
| `test_promo_detail_keyboard` | 2026-11-19 사용자 지적: 게시글 상세에서 댓글 입력창을 누르면 머리(제목)가 위로 밀려 올라가고 본문이 |
| `test_promo_admin_guard` | routes/content.js 의 쓰기 주소(게시글 · 팝업 공지 · 게시판 종류 · 파일 올리기)는 관리자만 할 수 있는지 본다 |
| `test_news_hub_ui` | 「뉴스·공지·어황」 탭(2026-11-21)을 실제 Chromium 으로 index2.html 전체를 띄워 본다 — |
| `test_news_admin` | 「뉴스·공지·어황」 관리자(2026-11-21 시안 8-1 A·8-2·8-3) 검사 — |
| `test_news_hub_ui` | 「뉴스·공지·어황」 탭(2026-11-21)을 실제 Chromium 으로 index2.html 전체를 띄워 본다 — |
| `test_news_admin` | 「뉴스·공지·어황」 관리자(2026-11-21 시안 8-1 A·8-2·8-3) 검사 — |
| `test_back_trap_after_splash` | 웹(앱이 아닌 브라우저·홈 화면 앱)에서 뒤로가기를 가로채는 '함정 기록'을 첫 화면(#splash-screen)이 사라진 뒤에 쌓는지 |
| `test_back_popup_edge_swipe` | 해양종합정보 지도의 해역 특보 팝업을 연 채 휴대폰 뒤로가기를 했을 때, 팝업만 닫히고 |
| `test_subscribe_intake` | 구독 받기·웹 구독 해지·웹 발송 시간 제한 — 웹 푸시 일반 공개(2단계) 전에 **지금 이미 열려 있던** 문제 넷을 고정한다. |
| `test_subscriber_platform` | 구독자를 ANDROID(설치 앱) / iOS(아이폰·아이패드 홈 화면 앱)로 **나눠 세는 것**을 고정한다 — |
| `test_web_subscribe_gate` | 「웹 구독 받기」 서버 스위치(기본 꺼짐)와 POST /api/subscribe 의 웹 구독 문지기를 고정한다. |
| `test_web_push_general` | 아이폰·아이패드 홈 화면 앱의 일반 웹 푸시 구독(client/js/push/web_push_general.js)을 가짜 브라우저로 본다. |
| `test_ios_ui` | 아이폰·아이패드 전용 화면 보정(client/js/shared/ui/ios_ui.js · client/css/ios_ui.css) 시험 |
| `test_sheet_pull_close` | 바텀시트 본문을 아래로 당겨 닫기(client/js/shared/ui/sheet_pull_close.js) 시험 |
| `test_push_open` | 푸시 알림을 눌렀을 때 「다시 불러오기 없이 그 화면을 바로 연다」(client/js/push/push_open.js)와 |
| `test_admin_push_screen` | 관리자 알림을 눌렀을 때 「그 알림이 말하는 관리자 센터 화면」이 열리도록 서버가 주소에 싣는 화면 열쇠(&admin=…)를 시험한다. |
| `test_api_key_expiry` | API 키 만료 한 달 전부터 매일 10시에 가는 관리자 푸시(services/api_key_expiry.js)를 고정한다. |
| `test_api_call_count` | 바깥 API 호출 횟수 세기(services/api_call_count.js)를 고정한다. |
| `test_web_push_personal` | 한 사람에게만 가는 알림(관리자와 대화 답변 · AI 답변 완료)이 아이폰·아이패드 홈 화면 앱 구독 줄에도 가는지 본다. |
| `test_gale_status` | 강풍특보 상태 계산 검증 |
| `test_gale_map_ui` | 해양종합정보 지도의 강풍특보 색칠(ocean_warn_gale.js)을 실제 Chromium 으로 본다 — |
| `test_warn_land_hole_ui` | 「특보 현황」 지도에서 **색이 칠해진 육지 구역 자리에는 바다 색을 칠하지 않는가**를 실제 Chromium 으로 본다. |
| `test_location_alert_exposure` | 위치기반 「노출 범위」(일반 공개/관리자만/모두 비노출) 검증 |
| `test_inapp_update_flow` | 앱 안 업데이트(유연형) 화면 흐름 검증 |
| `test_push_device_test` | 「직접 발송」의 "이 휴대폰에만 보내기(시험)" 검증 |
| `test_push_platform_only` | 관리자 「직접 발송」의 「안드로이드 구독자에게만」·「iOS 구독자에게만」 |
| `test_push_self_test` | 사용자용 「테스트 알림 받아 보기」(POST /api/push/self-test)를 검사한다. |
| `test_no_nariya_name` | 옛 챗봇 이름이 화면·푸시·AI 지시문·AI 가 인용하는 위키에 다시 들어오지 않게 고정한다. |
| `test_app_version_store` | 앱 최신 버전 정보가 「관리자 [적용]만으로」 바뀌고, 배포 뒤에도 남는지 검증 |
| `test_push_route_auth` | 푸시 발송·발송 기록 삭제 주소가 「관리자 또는 서버 자신」만 받는지 검증 |
| `test_push_auto_path_check` | [임시] 「자동 푸시 경로 점검」이 실제 사용자에게 절대 가지 않는지 검증 |
| `test_stats_admin_guard` | 통계 조회 주소가 관리자 열쇠(X-Admin-Token) 없이는 안 열리는지 본다 (2026-12-14 — 종전에는 누구나 읽을 수 있었다). |
| `test_stats_day_card_ui` | 관리자 「방문자 통계」 일별 보기의 「일자별 상세」 카드·날짜 휠 피커를 휴대폰 크기 브라우저로 눌러 본다. |
| `test_admin_api_tab` | 관리자 센터 「API 설정」 탭(만료일·호출 횟수·키 관리)과 만료일·호출 횟수 서버 경로를 본다 (2026-12-25). |
| `test_device_activity` | 2026-12-14 통계 바탕 고치기 — 「어느 폰이 언제 왔나」 기록과 기능 사용 창구의 검사가 약속대로 도는지 본다. |
| `test_push_open_log` | 2026-12-14 통계 고도화 2단계 — 「푸시를 몇 대에 보냈고 몇 대가 눌러 들어왔나」 기록이 약속대로 도는지 본다. |
| `test_stats_insight` | 2026-12-14 통계 고도화 3단계 — 종합 통계 새 화면에 들어가는 숫자와 화면이 약속대로 나오는지 본다. |
| `test_app_events` | 2026-12-14 통계 고도화 4단계 — 「튜토리얼 대목 · 관심해역(모든 폰) · 머문 시간」을 받아 적는 길이 약속대로 도는지 본다. |
| `test_ocean_click_pin` | 해양종합정보 지도를 눌렀을 때 꽂히는 빨간 핀이 '화면 요소'가 아니라 지도 그림(canvas) 안에 그려지는지, |
| `test_sync_time_log` | 시각 동기화(scheduler.js syncTime)가 「성공했는데 실패라고 적는」 일이 없는지 확인한다. |
| `test_tidebed_time_fix` | TideBED 지점 시각(slctdDt) 날짜 바로잡기(services/tidebed_time_fix.js)와 표준항 원자료 섞임 거르기 |
| `test_tide_ref_curves` | C 방식(services/tide_ref_curves.js — 기준항 1년치 곡선 × 재료로 앵커 곡선 만들기)을 고정한다. |
| `test_synth_ref_curve` | 끼운 기준항 곡선(scripts/build_synth_ref_curve.js — TideBED 가 주지 않는 해의 대용 곡선)과 |
| `test_tide_year_job` | 관리자 「조석」 탭 서버 장치(services/tide_year_job.js)를 고정한다 — 설계안 tide_year_job.design.md §5·§9 표의 행마다. |
| `test_admin_menu_errlist` | 관리자 센터 4차 정리(2026-12-07)가 그대로 있는지 본다. |
| `test_watchdog_logic` | 서버 바깥 감시자(watchdog/)의 판단을 시간만 넣어 가며 확인한다 — 언제 경고하고, 답이 없을 때 언제 자동으로 올리고, |
| `test_watchdog_core` | 서버 바깥 감시자의 몸통(watchdog/src/core.mjs)을 가짜 저장소·가짜 통신으로 끝에서 끝까지 돌려 본다 — |
| `test_watchdog_home_ui` | 관리자 앱(감시자 화면) 홈 맨 위 카드를 실제 화면(Chromium)으로 띄워 본다 — 상태마다 무엇이 보이는지, 그리고 |
| `test_watchdog_hand_ui` | 관리자 앱(감시자 화면)의 「고른 기능 2단계」를 실제 화면(Chromium)으로 띄워 본다 — 서버 다시 시작 묻는 창(보내는 중 아님·보내는 중·모름 · |
| `test_watchdog_manage_ui` | 관리자 앱(감시자 화면)의 관리 탭 · 앱 안에 띄운 관리자 센터 · 홈 「처리할 것」 줄 · 아래 탭 표시를 실제 화면(Chromium)으로 띄워 본다. |
| `test_watchdog_native_ui` | 관리자 앱(감시자 화면) 관리 탭의 「앱 화면」(watchdog/public/manage_screens.js — 특보 직접 보내기 · 보낸 알림 기록)을 실제 화면(Chromium)으로 띄워 본다. |
| `test_watchdog_watch_ui` | 관리자 앱(감시자 화면)의 3단계 화면을 실제 화면(Chromium)으로 띄워 본다 — 홈 「살펴볼 것」 카드(자리 · 접기/펴기 · 겹침 정리 · 둘째 알약), |
| `test_watchdog_link` | 서버 바깥 감시자가 「요즘 얼마나 붐볐나」를 물어 오는 길(services/watchdog_link.js · routes/watchdog_link.js)을 확인한다 — |
| `test_watchdog_server_values` | 관리자 앱(서버 바깥 감시자)에 내주려고 서버가 새로 세는 값들(2026-12-16 「만들어 권고대로」)을 확인한다 — |
| `test_watchdog_push` | 서버의 관리자 알림(1:1 문의 도착 · 예약 세션 보고 등)이 「관리자 앱」(서버 바깥 감시자의 웹 푸시)으로도 넘어가는 길을 끝에서 끝까지 확인한다. |
| `test_watchdog_twa` | 관리자 앱 설치 파일(APK)을 이루는 파일들이 **서로 맞는지** 확인한다 — 안드로이드 프로젝트(watchdog/twa/) · |
| `test_admin_light_entry` | 관리자 센터 「가벼운 입구」(/admin.html)가 평소 앱(/?tab=admin)으로 연 관리자 센터와 같은지 본다. |
| `test_claude_relay` | 관리자 「클로드」 방 중계소(services/claude_relay.js)를 고정한다 — 설계안(services/claude_relay.design.md) §3.3 |
| `test_claude_relay_ui` | 관리자 센터 「클로드」 탭을 실제 화면(Chromium)으로 눌러 본다 — 글 쓰기 → 세션 깨움 → 세션의 진행·답·「정하실 것」이 화면에 나타남 → |

> 위 두 표는 **기계가 찍은 것**이다 — `verify_all.sh` 의 절 머리줄과 `SUITES` 배열,
> 그리고 각 스위트 파일 머리 주석에서 그대로 뽑았다. 손으로 고치면 다음 실행에 사라진다.
> 낡았는지는 `python3 scripts/refactor/gen_rulebook.py --check` 가 잰다(게이트 **V5-47**).

<!-- 검사목록:끝 -->

---

## §9. ⚠규칙인데 검사가 없는 자리 (뿌리 사슬 ③을 눈에 보이게 둔다)

아래는 **글로만 있는 규칙**이다. 없다고 적어 두는 것이 지금 할 수 있는 정직한 일이다.

| 규칙 | 왜 아직 검사가 없나 |
|---|---|
| 카파시 4 (단순함·외과수술식 변경) | 사람의 판단이다. 검토자가 본다 |
| 파일 헤더·함수 주석 표준 | `check_comment_only.js` 가 있는데 **게이트에 안 걸려 있다** — 걸 수 있는 일감이다 |
| ~~`ARCHITECTURE.md` 재생성~~ | ✅2026-12-06 검사가 생겼다 — `V3-b`(`gen_architecture.js --check`). 종전 메모: *도면 최신성을 재는 자가 없다 — `gen_architecture.js` 출력과 견주면 된다* |
| 「없다·못 한다」에 확인 기록 | 대화·커밋 메시지 속 진술은 기계가 못 잡는다 |
| `git add -A` 금지 | 훅으로 막을 수는 있으나 아직 없다 |
| 병렬 경합 규칙 | 어떤 파일을 동시에 쓰는지 사후에만 안다 |
| 시간 표기 KST · 응답 언어·난이도 | 기계가 잴 대상이 아니다 |

---

## §10. 이 문서와 다섯 문서의 관계

| 문서 | 크기 | 지금 어떤 구실인가 |
|---|---|---|
| **이 `_RULES.md`** | 30KB 안 | **지금 지켜야 할 것** — 먼저 읽는다 |
| `HANDOFF.md` | 2.1MB | **작업 이력·현재 상태 스냅샷** — 「무엇을 하던 중이었나」 |
| `MASTER_PLAN.md` | 347KB | **단계별 계획(H-번호)** — 「왜 그렇게 하기로 했나」 |
| `_SCHEMA.md` | 145KB | **위키 구축 상세 규약(§번호)** — 「정확히 어떤 꼴인가」 |
| `_CHATBOT.md` | 95KB | **챗봇 답변·검색 상세 규약(§번호)** |
| `README.md` | 9.5KB | 총괄 안내 |
| `_LESSONS.md` | 1MB | **시행착오 로그(L-번호, 추가만)** — 「전에 어떻게 틀렸나」 |

**어느 쪽이 옳은가** — ①**검사** ②이 문서 ③다섯 문서. 검사는 실제로 돌고, 글은 낡는다.
다섯 문서에서 낡은 것을 찾으면 **지우지 말고 정정을 붙이고**, 여기에도 반영한다(등록부 `2-5`).
