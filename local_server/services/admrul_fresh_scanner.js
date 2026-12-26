/**
 * ============================================================================
 * 파일명: services/admrul_fresh_scanner.js
 * 역할  : AI 챗봇(해양법령 챗봇) **원문 신선도 점검** — 관리자 UI "원문신선도" 방이 보는
 *         큐를 채운다.
 *         (초보자용: 우리가 예전에 받아 둔 법령·고시 원문이 그새 개정돼 낡은 것이
 *          아닌지 주마다 국가법령정보센터에 물어보고, 낡은 것이 있으면 관리자가 볼 수
 *          있게 목록만 남겨 두는 역할. 위키를 자동으로 고치지는 않는다.)
 *         대상은 세 가지다 — **행정규칙(고시·훈령) 653건**과
 *         **법률·시행령·시행규칙 222건**(2026-08-24 사용자 지적으로 추가),
 *         **자치법규(조례·규칙) 416건**(2026-10-06 3-78 — 그때까지 조례를 묻는 정기 점검이 하나도 없었다).
 * ----------------------------------------------------------------------------
 * [왜 있나 — 2026-08-23 실제 사고]
 *  「위험물 선박운송 기준」이 2016년판으로 수집돼 있어, 위키가 **이미 삭제된 조문을
 *  현행처럼** 설명하고 있던 것이 드러났다. 구버전 원문은 내용이 멀쩡해 보여 사람 눈으로는
 *  못 잡는다. 그래서 원문 머리글의 `ID:`(수집 당시 일련번호)와 law.go.kr 이 지금 내려주는
 *  현행 일련번호를 **기계로 대조**한다. 숫자 비교라 AI 판단이 전혀 필요 없다.
 *  설계·이력은 `knowledge/legal/MASTER_PLAN.md` H-49, 교훈은 `_LESSONS.md` L-175~L-178.
 *
 * [왜 서버로 옮겼나 — 2026-08-24]
 *  종전에는 Claude 세션을 주 1회 깨우는 방식(Routine)이었는데, 그 세션에 저장소가 붙지
 *  않으면 점검 자체가 시작도 못 했다(2026-08-24 실제로 그렇게 실패). 점검은 순수 계산이라
 *  사람도 AI도 필요 없으므로 서버 정기작업으로 옮겼다 — 바로 옆에서 이미 같은 방식으로
 *  돌고 있는 `legal_amendment_scanner.js`(매일 새벽 개정감지)와 같은 구조다.
 *
 * [구조 — 개정감지와 일부러 똑같이 맞췄다]
 *  ① 파이썬 점검 스크립트를 `spawn()`(비동기)으로 1회 실행한다. `execFileSync`류를 쓰면
 *     Node 이벤트루프가 실행시간(실측 20~30분) 동안 멈춰 챗봇 답변을 포함한 모든 요청이
 *     막힌다.
 *  ② 결과 JSON 에서 `구버전` 행만 뽑아 큐(JSONL)로 옮겨 담는다.
 *  ③ **새로 발견된 것이 있을 때만** 관리자 푸시를 보낸다(같은 건은 다시 안 보낸다 —
 *     매주 같은 알림이 오면 사람이 알림을 무시하게 되고, 그러면 진짜 발견을 놓친다).
 *  ④ 위키·raw 는 **절대 자동 수정하지 않는다.** 목록만 남기고 사람이 정한다(환각0 승인게이트).
 *  ⑤ **닫아 둔 카드라도 이번 점검에서 또 낡게 나오면 다시 대기로 돌린다**(2026-09-20 사용자 지시,
 *     `reopenStillStale()`). 종전에는 큐에 이미 있는 id 를 통째로 걸러내서, 관리자가 "해당없음"이나
 *     "처리완료"를 누르면 그 판에 대해서는 영영 다시 뜨지 않았다 — 원문이 낡은 채로 남아도 화면은 0 이었다.
 *     점검이 다시 "구버전"이라고 말하면 그 판정이 이긴다(정말 다시 받았다면 구버전으로 나오지 않는다).
 *  ⑥ 거꾸로 **대기 중인 카드라도 이번 점검에서 우리 사본이 현행으로 확인되면 자동으로 닫는다**
 *     (2026-11-03 사장님 결정 · 3-97, `closeNowFresh()`). 원문을 다시 받아도 사람이 누를 때까지
 *     카드가 남아 있어, 화면 숫자가 「아직 낡은 것」이 아니라 「아무도 안 닫은 카드」가 됐었다.
 *  ⑦ **고친 원문이 배포되면 서버가 스스로 한 번 다시 점검한다**(2026-11-20 사장님 요청, `rescanIfFixesDeployed()`).
 *     서버가 켜질 때(배포 직후) 대기 카드의 raw 파일에 카드가 기다리는 새 판 번호가 들어 있으면 전수 점검을 돌려
 *     ⑥으로 카드를 닫고, 닫힌 수·남은 수를 관리자 푸시로 알린다. 종전에는 3일 뒤 차례나 「지금 점검」을 기다렸다.
 *
 * [저장 위치 — 재배포해도 안 지워지는 곳에 쓴다]
 *  결과·큐를 `local_server/data/` 밑에 둔다. 이 디렉토리만 fly.io 볼륨으로 마운트돼 있어
 *  (`fly.toml [[mounts]] destination = '/app/local_server/data'`) 재배포해도 남는다.
 *  이미지 안(`knowledge/legal/_dashboard/`)에 쓰면 배포할 때마다 관리자가 처리하던 목록이
 *  통째로 사라진다.
 *
 * [연계]
 *  - server.js → app.listen 뒤 `rescanIfFixesDeployed()`(배포 직후 고친 원문이 보이면 점검 1회 · 2026-11-20)
 *  - server.js → runNariyaNightly 새벽 03:00 KST, **3일에 한 번**(개정감지 → 원문결손 → 원문신선도 하루 하나씩) `runFreshnessScan()`
 *    (2026-11-16 사용자 확정 — 종전 매주 일요일 03:00. 셋 다 law.go.kr 을 두드려 한 밤에 하나만 돌린다.
 *     실측 2026-11-15 수동 점검: 1,504건 대조에 약 12분)
 *  - routes/legal.js → GET /api/legal/freshness · POST /api/legal/freshness/:id/decide
 *    · POST /api/legal/freshness/scan-now · GET /api/legal/freshness/scan-progress(게이지, 2026-11-03)
 *  - client/js/ai-chat/ai_chat.js → 관리자 검토센터 "원문신선도" 방
 *  - services/admin_push.js → sendAdminPush()
 *  - services/nariya_autorun.js → requestRun('fresh') — 새로 발견·다시 뜬 카드가 있으면 10분 뒤 클라우드 세션 깨우기(2026-11-15)
 *  - knowledge/legal/_dashboard/loop/admrul_fresh.py → 행정규칙 점검(표준 라이브러리만 씀)
 *  - knowledge/legal/_dashboard/loop/law_fresh.py    → 법률·시행령·시행규칙 점검
 *  - knowledge/legal/_dashboard/loop/admrul_fresh_pass2.py → 행정규칙 2차 대조(이름불일치 해소)
 *  - knowledge/legal/_dashboard/loop/ordin_fresh.py   → 자치법규(조례) 점검(3-78) · 다시 받기는 ordin_recollect.py --from-report
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const adminQueues = require('./legal_admin_queues');

const LEGAL = path.join(__dirname, '..', 'knowledge', 'legal');
const SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'admrul_fresh.py');
// 법률·시행령·시행규칙용 형제 점검(2026-08-24 신설). 행정규칙과 묻는 것은 같고 대상만 다르다.
const LAW_SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'law_fresh.py');
// 1차에서 '이름불일치'로 남은 것을 **보유 일련번호로 본문을 열어 공식명을 받아** 다시 판정한다.
// 실측(2026-08-24): 1차가 못 푼 60건 중 **53건**이 이 2차로 판정됐고, 그중 2건은 다시 보니
// 오탐이었다(보유 ID 가 딴 문서를 가리킴 · 일부러 남긴 구판 보존본) — 실제로 확인된 것은 51건,
// 남은 이름불일치 7건. 오탐 둘은 각각 원인을 막았다(admrul_fresh.py 감시제외·보존본 판별,
// admrul_fresh_pass2.py 의 shares_chunk 안전장치).
// 이걸 안 돌리면 그 60건은 매주 점검이 돌아도 영원히 확인되지 않는다.
const PASS2_SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'admrul_fresh_pass2.py');
// ★자치법규(조례)용 형제 점검(2026-10-06 3-78 신설). 개정감지(`detect_law_changes.py`)는 eflaw·admrul 만 묻고
//   이 점검도 행정규칙·법령만 봐서 **조례는 어디서도 안 봤다** — 실측 416건 중 12건이 옛 판, 2건은 이름이 바뀌었다.
const ORDIN_SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'ordin_fresh.py');
const DATA = path.join(__dirname, '..', 'data');
const REPORT_FILE = path.join(DATA, 'admrul_fresh_report.json');
const LAW_REPORT_FILE = path.join(DATA, 'law_fresh_report.json');
const ORDIN_REPORT_FILE = path.join(DATA, 'ordin_fresh_report.json');
/** 관리자 화면이 읽는 큐. 개정검토(`_amendments/queue.jsonl`)와 같은 형식(JSONL). */
const QUEUE_FILE = path.join(DATA, 'admrul_fresh_queue.jsonl');
/** 마지막 점검이 언제·어떻게 끝났는지. 화면 위에 그대로 보여 준다. */
const STATUS_FILE = path.join(DATA, 'admrul_fresh_status.json');

// 행정규칙 653건 x 약 2.7초(실측 8건 22초) ≈ 30분, 법령 222건 x 약 1.9초(실측 15건 29초) ≈ 7분.
// 한 스크립트당 상한이다. 넉넉히 잡되 무한정 붙들지는 않는다.
const SCAN_TIMEOUT_MS = 60 * 60 * 1000;

let _scanning = false; // 중복 실행 락(cron·수동스캔 동시 발동 시 결과 파일 경합 방지)
let _running = null;   // 지금 도는 점검의 약속(waitIdle 이 기다린다 · 2026-11-20)

// ★「지금 점검」 진행 상황(2026-11-03 사장님 요청 — 「점검이 되었는지 안 되었는지, 지금 진행되고 있는지 모르겠다」).
//   메모리에만 둔다(서버가 다시 시작되면 사라진다 — 결과는 STATUS_FILE 에 따로 남는다).
//   점검 스크립트가 stdout 으로 찍는 `[i/n] …`·`… i/n` 줄을 parseProgressLine 이 읽어 여기 옮겨 적고,
//   getScanProgress 가 화면 게이지에 준다. 개정검토 `legal_amendment_scanner.js` 의 `_progress` 와 같은 꼴이다.
const STEP_NAMES = ['행정규칙', '행정규칙 2차', '법령', '조례'];
let _progress = newProgress(null);

/**
 * 진행 상황 한 벌을 새로 만든다.
 * 예: newProgress({행정규칙:653, 법령:222, 조례:416}) → 단계 4개, 각 단계 total 에 지난 점검 건수
 * @param {?Object<string,number>} est 단계별 예상 건수(지난 점검 보고서의 checked). 모르면 0 —
 *   단계가 시작되면 스크립트가 찍는 실제 총수로 바뀐다.
 * @returns {object}
 * [연계] runFreshnessScan() 이 점검을 시작할 때 부른다.
 */
function newProgress(est) {
  return {
    steps: STEP_NAMES.map((name) => ({ name, state: '대기', done: 0, total: (est && est[name]) || 0 })),
    cur: -1, label: '', startedAt: 0, finishedAt: 0, result: null, maxPct: 0,
  };
}

/**
 * 점검 스크립트 출력 한 줄에서 진행 정보를 뽑는다(순수 함수 — 테스트가 직접 부른다).
 * 예: '[12/653] 현행 위험물 선박운송 기준' → {done:12, total:653, label:'현행 위험물 선박운송 기준'}
 *     '   … 50/416'                        → {done:50, total:416}
 *     '   대상: 222개 계열' · '2차 대조 대상 61건 (…)' · '… · 대상 416건' → {done:0, total:N}
 *     '■ 두 번째 마디 — 조회실패 3건을 다시 두들긴다' → {label:'조회 실패분 다시 묻는 중'}
 * @param {string} line
 * @returns {?{done?:number,total?:number,label?:string}} 진행 줄이 아니면 null
 * [연계] ← runScript() 의 stdout · 줄 모양은 admrul_fresh.py·admrul_fresh_pass2.py·law_fresh.py(`[i/n]`),
 *        ordin_fresh.py(`… i/n`)가 찍는다. 그 print 를 바꾸면 여기와 test_fresh_progress.js 를 함께 본다.
 */
function parseProgressLine(line) {
  const t = String(line || '').trim();
  let m = t.match(/^\[(\d+)\/(\d+)\]\s*(.*)$/);
  if (m) return { done: +m[1], total: +m[2], label: m[3].slice(0, 80) };
  m = t.match(/^…\s*(\d+)\/(\d+)$/);
  if (m) return { done: +m[1], total: +m[2] };
  if (t.startsWith('■ 두 번째 마디')) return { label: '조회 실패분 다시 묻는 중' };
  m = t.match(/대상:?\s*(\d+)\s*(?:개 계열|건)/);
  if (m) return { done: 0, total: +m[1] };
  return null;
}

/** 지금 단계에 진행 줄 하나를 반영한다. [연계] ← runScript() 의 stdout 줄마다 */
function applyProgressLine(line) {
  const d = parseProgressLine(line);
  const st = _progress.steps[_progress.cur];
  if (!d || !st) return;
  if (d.total !== undefined) { st.total = d.total; st.done = d.done; }
  if (d.label !== undefined) _progress.label = d.label;
}

/**
 * 단계 상태를 바꾼다. 'run' 이면 그 단계를 지금 단계로 삼는다.
 * @param {string} name STEP_NAMES 중 하나  @param {'run'|'ok'|'fail'|'skip'} what
 */
function markStep(name, what) {
  const i = STEP_NAMES.indexOf(name);
  const st = _progress.steps[i];
  if (!st) return;
  if (what === 'run') { _progress.cur = i; _progress.label = ''; st.state = '진행'; return; }
  st.state = what === 'ok' ? '끝' : what === 'fail' ? '실패' : '건너뜀';
  if (what === 'ok' && st.total) st.done = st.total;
}

/**
 * 지난 점검 보고서에서 단계별 건수를 읽는다(막대가 처음부터 전체 길이를 알게).
 * 보고서가 없거나 깨졌으면 0 — 단계가 시작되면 실제 총수로 바뀐다.
 * @returns {Object<string,number>}
 */
function lastCounts() {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).checked || 0; } catch (_) { return 0; } };
  return { 행정규칙: read(REPORT_FILE), 법령: read(LAW_REPORT_FILE), 조례: read(ORDIN_REPORT_FILE) };
}

/**
 * 「지금 점검」 진행 상황 — 관리자 화면이 2초마다 물어 게이지를 그린다.
 * ★막대(percent)는 **확인한 건수의 비율**이지 남은 시간이 아니다(건마다 응답 시간이 다르다).
 *   네 단계 건수를 이어 붙여 하나의 막대로 만든다 — 아직 시작 안 한 단계는 지난 점검 건수로 셈한다.
 * @returns {{running:boolean, steps:Array<{name,state,done,total}>, step:string, label:string,
 *            done:number, total:number, percent:number, startedAt:number, finishedAt:number, result:?object}}
 * [연계] ← routes/legal.js GET /api/legal/freshness/scan-progress
 */
function getScanProgress() {
  const p = _progress;
  let done = 0, total = 0;
  for (const s of p.steps) { total += s.total; done += s.state === '진행' ? s.done : (s.state === '대기' ? 0 : s.total); }
  // ★막대는 뒤로 가지 않는다 — 다음 단계가 시작돼 실제 총수가 예상(지난 점검 건수)보다 크면 비율이 잠깐 줄어드는데,
  //   막대가 줄면 「뭔가 잘못됐나」로 읽힌다(가짜 스크립트로 돌려 실측: 83% → 75%). 숫자(done/total)는 그대로 준다.
  const raw = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  if (_scanning) p.maxPct = Math.max(p.maxPct, raw);
  return {
    running: _scanning, steps: p.steps.map((s) => Object.assign({}, s)),
    step: p.cur >= 0 ? STEP_NAMES[p.cur] : '', label: p.label, done, total,
    percent: _scanning ? p.maxPct : raw,
    startedAt: p.startedAt, finishedAt: p.finishedAt, result: p.result,
  };
}

/**
 * 점검 스크립트를 자식 프로세스로 1회 실행한다. 비동기(spawn) — 실행 중에도 다른 API 요청은
 * 정상 처리된다.
 * 예: await runScript(SCRIPT, ['--out', REPORT_FILE]) → {ok:true, code:0}
 * @param {string} script 실행할 파이썬 파일 경로
 * @param {string[]} args 넘길 인자
 * @returns {Promise<{ok:boolean, code:number|null, error?:string}>}
 * [연계] → _dashboard/loop/admrul_fresh.py · law_fresh.py
 */
function runScript(script, args) {
  return new Promise((resolve) => {
    fs.mkdirSync(DATA, { recursive: true });
    const child = spawn('python3', [script, ...args], {
      cwd: path.dirname(script),
      // stdout 은 진행 줄(`[i/n] …`)을 게이지로 옮기려고 받는다 — **반드시 읽어 비워야 한다**(안 읽으면 파이프가 차 자식이 멈춘다).
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let outBuf = '';
    child.stdout.on('data', (c) => {
      outBuf += c;
      const lines = outBuf.split('\n');
      outBuf = lines.pop();
      for (const ln of lines) applyProgressLine(ln);
    });
    let killedByTimeout = false;
    const timer = setTimeout(() => { killedByTimeout = true; child.kill('SIGKILL'); }, SCAN_TIMEOUT_MS);
    let stderr = '';
    child.stderr.on('data', (c) => { stderr += c; });
    // python3 자체가 없으면 여기로 온다(ENOENT). 조용히 넘기지 말고 상태 파일에 남긴다.
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, code: null, error: e.message }); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (killedByTimeout) return resolve({ ok: false, code, error: `timeout(${SCAN_TIMEOUT_MS}ms)` });
      resolve({ ok: code === 0, code, error: code === 0 ? null : stderr.slice(-2000) });
    });
  });
}

/**
 * 큐 항목의 id. **제목 + 현행 일련번호**로 만든다.
 * 예: freshid('위험물 선박운송 기준', '2100000091234') → 'adf_3f9c1a2b'
 * @param {string} title 행정규칙명
 * @param {string} serial law.go.kr 현행 일련번호
 * @returns {string}
 * [연계] 같은 고시가 또 개정되면 일련번호가 달라지므로 **새 항목**이 된다(그게 맞다).
 *        반대로 같은 개정이 매주 다시 잡히면 같은 id 라 중복 적재되지 않는다.
 */
function freshId(title, serial) {
  const h = crypto.createHash('sha1').update(`${title}|${serial}`, 'utf8').digest('hex');
  return 'adf_' + h.slice(0, 8);
}

/**
 * 관리자가 **무엇을 해야 하는지**를 카드에 그대로 적어 준다.
 * 예: actionsFor(row) → ['① 원문을 다시 받는다 — …', '② …']
 * @param {object} row admrul_fresh.py 결과의 구버전 행 1개
 * @returns {string[]} 순서대로 할 일
 * [연계] 이 문구가 없으면 관리자는 "낡았다"는 사실만 알고 무엇을 고칠지 모른다.
 */
function actionsFor(row) {
  const n = (row.wiki_pages || []).length;
  const cur = row.current || {};
  // ★이름이 바뀐 것으로 보이는 행(2026-08-27 신설) — 할 일이 구버전과 다르다.
  //   구버전은 "같은 고시의 새 판을 받으면" 되지만, 이쪽은 **정말 같은 고시인지부터** 확인해야 한다.
  //   실측 반례가 있다: 「…별도배출허용기준 지정(보령관창 산단)」의 후보 셋은 전부 다른 산업단지 고시였다.
  const cands = row.rename_candidates || [];
  // ★자치법규(조례 · 3-78). 다시 받는 도구가 다르다 — `ordin_recollect.py --from-report` 가 이 점검의 보고서를 읽는다.
  if (String(row.tier || '').startsWith('조례')) {
    // 보고서는 서버 점검이 볼륨(`local_server/data/`)에 쓴다 — knowledge/legal 에서 돌리면 `../../data/` 다.
    const rep = '`python3 _dashboard/loop/ordin_recollect.py --from-report ../../data/ordin_fresh_report.json --only ' + (row.slug || '') + '`';
    // ★새 이름 조례를 **이미 따로 갖고 있는** 경우(2026-10-06 실측 — 전라남도 → 전남광주통합특별시).
    //   다시 받으면 같은 조례가 두 벌이 된다. 옛 사본은 통합 조례 부칙으로 폐지된 것일 공산이 크다.
    const held = row.superseded_by || (cands.find((c) => c.held_as) || {}).held_as;
    if (held) {
      return [
        `① **새 이름 조례는 이미 우리에게 있다** — \`${held}\`. 이 옛 사본은 다시 받지 않는다(받으면 같은 조례가 두 벌이 된다).`,
        `② 새 조례 부칙에 「…조례는 폐지한다」가 있는지 본다 — 있으면 이 옛 사본은 **폐지된 조례**다. 옛 사본을 지울지·폐지 표기를 달지는 사람이 정한다.`,
        `③ ${n ? `옛 이름을 인용하는 위키 ${n}곳을 새 이름 조례로 바꾼다.` : '옛 이름을 인용하는 위키 페이지는 못 찾았다(조례 이름·폴더 이름으로 찾았다).'}`,
      ];
    }
    if (cands.length) {
      const list = cands.map((c) => `「${c.name}」(${c.org || ''} · 일련 ${c.serial} · 시행 ${c.issued}${c.future ? ' — ⏳시행 전' : ''})`).join(' / ');
      return [
        `① **정말 같은 조례인지 먼저 확인한다.** 우리 이름으로는 현행 목록에 없고, 같은 지자체에 이름이 비슷한 현행이 있다: ${list}. ★지자체 통합·개칭으로 이름만 바뀐 것인지, 다른 조례인지 본문으로 대조한다.`,
        `② 같은 조례가 맞고 후보가 하나뿐이면 ${rep.replace(/`$/, ' --renamed`')} 로 먼저 마른 실행해 본 뒤 \`--apply\` 를 붙인다. 경로는 옛 이름 그대로 두고 새 이름을 \`law_raw_paths.json\` 에 더한다.`,
        `③ 다른 조례라면 우리 사본은 **폐지된 것**일 수 있다 — 이 원문을 인용하는 위키에서 "지금은 폐지됐다"는 표기로 고친다.`,
        `④ ${n ? `이 원문을 인용하는 위키 ${n}곳을 고친다.` : '이 원문을 인용하는 위키 페이지는 못 찾았다(조례 이름·폴더 이름으로 찾았다).'}`,
      ];
    }
    return [
      `① 원문을 다시 받는다 — ${rep} 로 먼저 마른 실행(받을 판·조 수 변화·별표 길을 보여 준다) 뒤 \`--apply\`. ★증명(조 수·운영 파서로 열림·부칙)을 못 넘거나 사람 손일이 있는 파일은 **쓰지 않는다**.`,
      `② ${n ? `이 원문을 인용하는 위키 ${n}곳에서 달라진 조문을 짚은 부분만 고친다.` : '이 원문을 인용하는 위키 페이지는 못 찾았다(조례 이름·폴더 이름으로 찾았다) — 위키는 고칠 것이 없을 수 있다.'}`,
    ];
  }
  if (cands.length) {
    const list = cands.map((c) => `「${c.name}」(일련 ${c.serial} · 발령 ${c.issued})`).join(' / ');
    return [
      `① **정말 같은 고시인지 먼저 확인한다.** 우리가 가진 이름으로는 현행 목록에 없고, 이름이 비슷한 현행이 있다: ${list}. ★이름이 비슷해도 다른 문서일 수 있다 — 소관 기관과 적용 대상(구역·단지·기관)이 같은지 본문으로 대조한다.`,
      `② 같은 고시가 맞으면 원문을 새 이름·새 일련번호로 다시 받는다(\`python3 _dashboard/loop/admrul_recollect_stale.py --dry\` 로 먼저 확인). 우리 raw 파일 이름도 새 이름으로 바꿔야 다음 점검에서 또 안 걸린다.`,
      `③ 다른 문서라면 우리 사본은 **폐지된 것**일 수 있다 — 그때는 새 판을 받는 게 아니라, 이 원문을 인용하는 위키에서 "지금은 폐지됐다"는 표기로 고쳐야 한다.`,
      `④ ${n ? `이 원문을 인용하는 위키 ${n}곳을 고친다.` : '이 원문을 인용하는 위키 페이지를 아직 못 찾았다 — 조문 번호·소관 기관으로 다시 찾아본다.'}`,
    ];
  }
  const wikiStep = n
    ? `이 원문을 인용하는 위키 ${n}곳을 고친다 — 아래 목록의 페이지에서 달라진 조문을 짚은 부분만 수정한다.`
    : `이 원문을 인용하는 위키 페이지를 아직 못 찾았다 — 조문 번호·소관 기관으로 다시 찾아본다.`;
  if (row.tier && row.tier !== '행정규칙') {
    // ★법률 계열은 재수집 도구가 `_meta.json` 의 MST(그 판 고유번호)를 그대로 다시 부른다.
    //   MST 를 안 바꾸고 재수집하면 **똑같은 옛날 판이 다시 내려온다.** 번호 갱신이 1번이다.
    return [
      `① \`raw/**/${row.slug || ''}/_meta.json\` 의 \`families.${row.tier}.MST\` 를 현행 번호 **${cur.serial || '?'}** 로 바꾼다. ★이걸 먼저 안 하면 다음 단계가 옛날 판을 그대로 다시 받아 온다(재수집 도구가 이 파일의 MST 를 쓴다).`,
      `② \`python3 _dashboard/loop/recollect_jomun.py\` 로 조문을 다시 받는다.`,
      `③ ${wikiStep}`,
    ];
  }
  return [
    `① 원문을 다시 받는다 — \`python3 _dashboard/loop/admrul_recollect_stale.py --dry\` 로 먼저 확인한 뒤 \`--dry\` 없이 실행. ★"보류"로 나온 것은 강제로 덮어쓰지 말 것(첨부파일·이미지 판독 전사가 들어 있는 파일이다).`,
    `② 달라진 조문을 뽑는다 — \`python3 _dashboard/loop/admrul_diff_wiki.py\` (신설·삭제·변경 조문 목록).`,
    `③ ${wikiStep}`,
  ];
}

/**
 * 결과 JSON 의 `구버전` 행을 큐 항목으로 바꾼다.
 * @param {object} row admrul_fresh.py 결과 행
 * @returns {object} 큐 1줄
 */
function toQueueEntry(row) {
  const cur = row.current || {};
  return {
    // 이름바뀜의심 행은 `current` 가 비어 있다 — 후보 일련번호로 고유번호를 만든다.
    id: freshId(row.title, cur.serial || ((row.rename_candidates || [])[0] || {}).serial || ''),
    ts: new Date().toISOString(),
    title: row.title,
    tier: row.tier || '행정규칙',
    slug: row.slug || '',
    kind: (row.verdict === '이름바뀜의심' ? '이름 바뀜 의심(' : '원문 구버전(')
      + (row.tier || '행정규칙') + ')',
    verdict: row.verdict || '구버전',
    rename_candidates: row.rename_candidates || [],
    pending: row.pending || [],
    held_ids: row.held_ids || [],
    current: { serial: cur.serial || '', issued: cur.issued || '', no: cur.no || '', state: cur.state || '' },
    files: row.files || [],
    file_eff: row.file_eff || '',
    wiki_pages: row.wiki_pages || [],
    superseded_by: row.superseded_by || '',
    actions: actionsFor(row),
    status: 'pending',
  };
}

/**
 * 한 점검의 보고서가 **실제로 무엇이든 확인했는지** 가른다. (3-80)
 * 예: partFailure({checked:653, unknown:653, fail_reasons:[{why:'URLError: …', n:1959}]})
 *     → '653건을 하나도 확인하지 못했다(응답없음 653) — 까닭: URLError: … ×1959'
 *     partFailure({checked:653, unknown:12}) → null
 * @param {object} rep 점검 스크립트 보고서
 * @returns {string|null} 실패로 볼 까닭(실패가 아니면 null)
 * [왜 — 2026-10-06 사장님 화면] 운영 서버가 「848건 대조 · 낡은 원문 0건 · 응답없음 848건」 인데도
 *   ok:true 로 적어, 화면이 「✅ 낡은 원문이 없습니다」 라고 말했다. **하나도 확인 못 한 점검은 실패다.**
 *   보고서 파일이 생겼다는 것과 점검이 됐다는 것은 다른 말이다.
 */
function partFailure(rep) {
  const checked = Number(rep && rep.checked) || 0;
  const unknown = Number(rep && rep.unknown) || 0;
  if (!checked || unknown < checked) return null;
  const why = (rep.fail_reasons || []).slice(0, 3).map((x) => `${x.why} ×${x.n}`).join(' / ');
  return `${checked}건을 하나도 확인하지 못했다(응답없음 ${unknown})` + (why ? ` — 까닭: ${why}` : ' — 까닭은 기록되지 않았다');
}

/** 큐에 이미 들어 있는 id 집합(중복 적재 방지). */
function existingIds() {
  const ids = new Set();
  for (const e of adminQueues.readJsonl(QUEUE_FILE)) if (e && e.id) ids.add(e.id);
  return ids;
}

/**
 * 관리자가 이미 닫아 둔(처리완료·해당없음) 카드 중 **이번 점검에서도 낡게 나온 것**을 다시 대기로 되돌린다.
 * 예: reopenStillStale([{id:'adf_1a2b3c4d', …}]) → ['adf_1a2b3c4d'](되돌린 id 목록)
 * @param {object[]} entries 이번 점검이 구버전으로 판정한 행 중 **이미 큐에 있는 것들**
 * @param {string} [file] 큐 파일 경로(기본은 볼륨의 원문신선도 큐 — 테스트가 임시 파일을 준다)
 * @returns {string[]} 다시 대기로 돌린 카드 id 목록
 * [왜 있나 — 2026-09-20 사용자 지시]
 *   종전에는 큐에 이미 있는 id 를 통째로 걸러냈다. 그래서 관리자가 "해당없음"이나 "처리완료"를
 *   누르면 **그 판에 대해서는 영영 다시 뜨지 않았고**, 원문은 낡은 채로 남아도 화면은 0 이었다.
 *   실측(2026-09-20): 어선원 및 어선 재해보상보험법 시행령·시행규칙 등 6개 계층이 낡아 있는데
 *   관리자 화면에는 대기 0 으로 보였다. 점검이 다시 낡다고 말하면 그 판정이 이긴다 —
 *   "처리완료"는 실제로 다시 받았다면 이번 점검에서 구버전으로 나오지 않는다.
 * [연계] ← runFreshnessScan · → adminQueues.updateJsonlById(QUEUE_FILE)
 */
function reopenStillStale(entries, file = QUEUE_FILE) {
  if (!entries.length) return [];
  const byId = new Map(adminQueues.readJsonl(file).map((e) => [e.id, e]));
  const back = [];
  for (const e of entries) {
    const cur = byId.get(e.id);
    if (!cur || (cur.status || 'pending') === 'pending') continue;
    const was = cur.status === 'done' ? '처리완료' : '해당없음';
    const n = (cur.reopen_count || 0) + 1;
    adminQueues.updateJsonlById(file, e.id, {
      status: 'pending',
      reopened_at: new Date().toISOString(),
      reopen_count: n,
      reopen_reason: `${was}으로 닫았는데 이번 점검에서도 구버전으로 나왔습니다(${n}번째 재등장).`,
    });
    back.push(e.id);
  }
  if (back.length) console.log(`[AdmrulFresh] 닫혀 있었지만 아직 낡은 카드 ${back.length}건을 다시 대기로 돌렸습니다.`);
  return back;
}

/**
 * 카드의 옛 번호를 이어받은 「현행 확인」 파일을 찾는다 — 머리글의 `현행화: … (구ID <옛 번호> → 현행 <지금 번호>)` 줄로만 짝짓는다.
 * 예: movedTo({held_ids:['2100000229446']}, okFiles, LEGAL) → {held, serial, title}(없거나 둘 이상이면 null)
 * @param {object} card 카드 @param {Map} okFiles raw 경로 → 현행 확인 행 @param {string} root 지식 폴더
 * @returns {object|null}
 * [연계] ← closeNowFresh ⑦ · 줄을 적는 곳: _dashboard/loop/admrul_recollect_stale.py refresh_file
 */
function movedTo(card, okFiles, root) {
  const held = (card.held_ids || []).map(String);
  if (!held.length) return null;
  const hits = [];
  for (const [f, row] of okFiles) {
    if (!row.serial || !/행정규칙\//.test(f)) continue;
    let head = '';
    try { head = fs.readFileSync(path.join(root, f), 'utf8').slice(0, 4000).split('\n\n')[0]; } catch (_) { continue; }
    const olds = [...head.matchAll(/구ID ([\d,]+) → 현행 (\d+)/g)].filter((m) => m[2] === row.serial).flatMap((m) => m[1].split(','));
    if (held.every((h) => olds.includes(h))) hits.push(row);
  }
  return new Set(hits.map((h) => h.serial)).size === 1 ? hits[0] : null;
}

/**
 * 대기 중인 카드 가운데 **이번 점검에서 우리 사본이 현행으로 확인된 것**을 자동으로 닫는다(처리완료).
 * 예: closeNowFresh([{title:'수산업법 시행령', tier:'시행령', slug:'수산업법', verdict:'현행',
 *                     held_ids:['291000'], current:{serial:'291000'}}]) → ['adf_…'](닫은 id 목록)
 * @param {object[]} rows 이번 점검 보고서 행 전부(**점검이 성공한 쪽의 행만** 넘긴다 — 실패한 쪽은 확인 못 한 것이다)
 * @param {string} [file] 큐 파일 경로(기본은 볼륨의 원문신선도 큐 — 테스트가 임시 파일을 준다)
 * @returns {string[]} 닫은 카드 id 목록
 * [왜 있나 — 2026-11-03 사장님 결정(3-97)]
 *   원문을 다시 받아도 카드는 사람이 「처리완료」를 눌러야만 닫혀서, 화면의 56은 「아직 낡은 것」이 아니라
 *   「아무도 안 닫은 카드」였다. 「낡았다」는 사건이 아니라 **상태**다 — 기계가 다시 재서 「이제 현행」이라고
 *   말하면 그 판정으로 닫는다(CLAUDE.md 결정로그 2026-09-20 ①의 반대 방향: 사람 클릭으로 끄지 못하게 했듯,
 *   사람 클릭을 기다리지도 않는다). 닫은 뒤 또 낡게 나오면 `reopenStillStale()` 가 다시 띄운다.
 * [언제 닫지 않나 — 「확인 못 한 것」을 「현행」으로 읽지 않는다]
 *   ① 이번 보고서에 그 카드의 행이 없다(이름이 바뀌어 다른 제목으로 받았거나, 그 점검이 실패했다)
 *   ② 행 판정이 「현행」이 아니다(구버전·이름불일치·응답없음·조회실패 등)
 *   ③ `same_name_note` 가 붙었다 — 「우리 번호는 살아 있지만 이름만 같은 다른 문서가 잡혔다, 사람이 확인」
 *   ⑤ 조례인데 현행 판(current)이 없거나 시행예정 판(pending)이 걸렸다 — 지금 시행 중인 판과 견주지 못한 것이다
 *   ④ (조례 밖) 우리가 가진 번호 **전부**가 현행 번호와 같지 않다 — 같은 제목 사본이 여러 폴더에 있고
 *      그중 하나만 새 판이면 행 판정은 「현행」이 되지만 나머지 사본은 아직 낡았다.
 *      조례는 번호가 아니라 시행일로 판정하므로(ordin_fresh.py) 판정을 그대로 믿는다.
 *   ⑥ (2026-11-09 덧붙임) ①의 「이름이 바뀌어 다른 제목으로 받은」 경우는 **카드의 raw 파일 경로**로 다시 짝짓는다 —
 *      카드 파일 전부가 「현행 확인」 행에 들어 있고 확인 못 한 행에는 하나도 안 걸렸을 때만 닫는다.
 *      파일이 없어졌으면(다른 이름 파일로 대체·삭제) 여전히 닫지 않는다 — 사람이 처리완료로 닫는다.
 *      카드 제목의 행이 이번에 「현행」이 아니면 경로로도 닫지 않고(A-1), 지금 현행 번호가 카드의 이름바뀜 후보에 없고
 *      제목도 띄어쓰기·괄호 차이가 아니면 「같은 경로에 다른 문서」일 수 있어 닫지 않는다(A-2, 2026-11-09 독립 검토).
 *   ⑦ (2026-12-26 덧붙임) 원문을 **새 이름 파일로 옮긴** 경우만 예외다 — 옛 파일이 다 없고, 이번에 현행으로 확인된 파일의
 *      머리글에 재수집 도구가 적은 「구ID <카드의 옛 번호> → 현행 <지금 번호>」 줄이 있으면 닫는다(창원해경 안전운항 지침 → 수수료·자격기준 고시).
 *      옛 이름 파일을 「폐지·대체된 구 판본」 보존본으로 돌린 카드는 감시에서 빠져 행도 경로도 없다 — 사람이 처리완료로 닫는다(B-1).
 * [연계] ← runFreshnessScan · → adminQueues.updateJsonlById(QUEUE_FILE) · 시험 test_stale_reopen.js ⑧·⑨
 */
function closeNowFresh(rows, file = QUEUE_FILE, root = LEGAL) {
  const key = (title, tier, slug) => `${tier || '행정규칙'}|${slug || ''}|${title}`;
  const ok = new Map();
  const okFiles = new Map();   // raw 경로 → 그 파일이 든 「현행 확인」 행 (2026-11-09 — 제목이 바뀐 카드를 경로로 짝짓기)
  const badFiles = new Set();  // 확인 못 한 행(구버전·응답없음 등)에 걸린 raw 경로
  for (const r of rows || []) {
    if (!r || r.verdict !== '현행' || r.same_name_note) continue;
    const held = r.held_ids || [];
    const serial = String((r.current || {}).serial || '');
    if (!String(r.tier || '').startsWith('조례')) {
      if (!serial || !held.length || !held.every((h) => String(h) === serial)) continue;
    } else if (!r.current || !(r.current.issued || serial) || (r.pending || []).length) {
      // ⑤ 조례라도 「현행 목록의 판이 시행예정뿐이라 지금 판과는 견주지 못했다」 행(ordin_fresh.py — current 없음·pending 있음)은
      //   판정이 「현행」이어도 **확인 못 한 것**이다(2026-11-03 독립 검토 A-1).
      continue;
    }
    ok.set(key(r.title, r.tier, r.slug), { held, serial });
    for (const f of r.files || []) okFiles.set(String(f), { held, serial, title: r.title });
  }
  // ⑥ 이 점검에서 「현행」으로 확인되지 못한 행에 걸린 파일 — 파일 경로로 짝지을 때 하나라도 걸리면 닫지 않는다
  const seenKeys = new Set();  // 이번 보고서에 행이 있는 열쇠 전부(현행 확인 여부와 무관)
  for (const r of rows || []) {
    if (!r) continue;
    const k = key(r.title, r.tier, r.slug);
    seenKeys.add(k);
    if (!ok.has(k)) for (const f of r.files || []) badFiles.add(String(f));
  }
  // 제목에서 띄어쓰기·괄호·가운뎃점 등을 걷어 낸 꼴 — 「괄호만 빠진」 이름 바뀜을 같은 문서로 본다(검토 A-2)
  const norm = (t) => String(t || '').replace(/[\s()（）「」『』\[\]·ㆍ・,.\-–—]/g, '');
  if (!ok.size) return [];
  const closed = [];
  const seen = new Set();   // 같은 id 줄이 둘이면 updateJsonlById 가 한 번에 다 고친다 — 수를 두 번 세지 않는다(검토 C-1)
  for (const e of adminQueues.readJsonl(file)) {
    if (!e || !e.id || seen.has(e.id) || (e.status || 'pending') !== 'pending') continue;
    seen.add(e.id);
    let hit = ok.get(key(e.title, e.tier, e.slug));
    let byPath = null;
    if (!hit) {
      // ⑥ 제목으로 짝이 없으면 **카드가 가리키는 raw 파일 경로**로 짝짓는다(2026-11-09 사장님 「추천대로」).
      //   이름바뀜의심 카드는 옛 이름으로 적혀 있어, 원문을 새 이름 현행판으로 다시 받아도 제목 열쇠로는 영영 안 닫혔다
      //   (운영 29장 실측: 「외국인 자동출입국심사…」 카드 ↔ 지금 「외국인의 자동출입국심사…」).
      //   카드의 파일 **전부**가 이번 점검의 「현행 확인」 행에 들어 있고, 확인 못 한 행에는 하나도 안 걸렸을 때만 닫는다.
      //   파일이 없어졌거나(대체·삭제) 경로가 비면 닫지 않는다 — 수집 누락을 기계가 「고쳐졌다」로 덮지 않게.
      // 검토 A-1: 카드 제목의 행이 이번 보고서에 있는데 「현행 확인」이 아니면(구버전·응답없음 등) 경로로도 닫지 않는다
      //   — 카드 files 는 만들 때 값이라, 같은 제목의 낡은 사본이 다른 경로에 생기면 경로만 보고 닫을 수 있었다.
      if (seenKeys.has(key(e.title, e.tier, e.slug))) continue;
      const fs_ = (e.files || []).map(String);
      if (!fs_.length || fs_.some((f) => badFiles.has(f))) continue;
      // ⑦ 원문을 **새 이름 파일로 옮긴** 카드 — 옛 파일이 다 없어졌고, 현행 확인된 파일 머리글에 「구ID <카드의 옛 번호> → 현행 <지금 번호>」가 있으면 그 문서다
      const moved = fs_.every((f) => !expandRel(f, root).length) ? movedTo(e, okFiles, root) : null;
      if (!moved && fs_.some((f) => !okFiles.has(f))) continue;
      const first = moved || okFiles.get(fs_[0]);
      // 검토 A-2: 같은 경로에 **다른 문서**가 들어앉았을 수 있다 — 지금 현행 번호가 카드의 이름바뀜 후보 안에 있거나,
      //   제목이 띄어쓰기·괄호만 다를 때만 같은 문서로 본다. 아니면 사람이 확인한다(처리완료).
      const cands = (e.rename_candidates || []).map((c) => String((c || {}).serial || '')).filter(Boolean);
      if (!moved && !cands.includes(String(first.serial)) && norm(first.title) !== norm(e.title)) continue;
      hit = { held: first.held, serial: first.serial };
      byPath = first.title;
    }
    const now = new Date().toISOString();
    adminQueues.updateJsonlById(file, e.id, {
      status: 'done',
      decidedBy: '점검(자동 확인)',
      decidedAt: now,
      auto_closed: true,
      auto_close_reason: `이번 점검에서 우리 사본이 현행으로 확인돼 자동으로 닫았습니다`
        + (hit.serial ? `(보유 ${hit.held.join(',')} = 현행 ${hit.serial})` : '')
        + (byPath ? ` — 카드 제목과 지금 제목(「${byPath}」)이 달라 원문 파일 경로로 짝지었습니다` : '') + '.',
    });
    closed.push(e.id);
  }
  if (closed.length) console.log(`[AdmrulFresh] 이제 현행으로 확인된 카드 ${closed.length}건을 자동으로 닫았습니다.`);
  return closed;
}

/**
 * 카드에 적힌 raw 경로(법령은 `raw/*\/수산업법/법률.txt` 처럼 `*` 칸이 있다)를 실제 파일 경로로 펼친다.
 * 예: expandRel('raw/*\/수산업법/법률.txt', LEGAL) → ['/…/raw/05_수산어업/수산업법/법률.txt']
 * @param {string} rel 지식 폴더(knowledge/legal) 기준 경로. `*` 는 한 칸 전체만 뜻한다.
 * @param {string} root 지식 폴더 경로
 * @returns {string[]} 있는 파일 경로들(없으면 빈 배열)
 * [연계] ← fixedOnDisk
 */
function expandRel(rel, root) {
  let cur = [root];
  for (const seg of String(rel).split(/[\\/]/).filter(Boolean)) {
    const next = [];
    for (const dir of cur) {
      if (seg !== '*') { next.push(path.join(dir, seg)); continue; }
      try { for (const d of fs.readdirSync(dir)) next.push(path.join(dir, d)); } catch (_) { /* 폴더가 없으면 그 갈래는 끝 */ }
    }
    cur = next;
  }
  return cur.filter((p) => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
}

/**
 * 대기 중인 카드 가운데 **고친 원문이 이미 이 서버에 올라와 있는 것**을 고른다.
 * 예: 카드가 새 판 2100000288232 를 기다리는데 그 카드의 raw 파일(또는 같은 폴더 `_admrul.json`·`_meta.json`)에
 *     '2100000288232' 가 적혀 있으면 → 그 카드 id 를 돌려준다
 * @param {string} [file] 큐 파일(기본은 볼륨의 원문신선도 큐 — 시험이 임시 파일을 준다)
 * @param {string} [root] 지식 폴더(기본 knowledge/legal — 시험이 임시 폴더를 준다)
 * @returns {string[]} 고친 원문이 올라온 대기 카드 id
 * [왜 있나 — 2026-11-20 사장님 요청 「지금점검도 자동으로 하는 로직을 만들면 좋겠는데?」]
 *   자동 반영 PR 이 머지·배포돼도 카드는 다음 원문신선도 차례(3일 뒤)나 사람이 「지금 점검」을 눌러야 닫혔다.
 *   배포는 곧 서버 재시작이고 raw 는 배포로만 바뀌므로, **켜질 때 파일을 보면** 고친 것이 올라왔는지 알 수 있다.
 * [판정 — 숫자 문자열이 들어 있나만 본다]
 *   기다리는 번호 = 카드의 현행 번호(current.serial) 또는 이름바뀜 후보 번호. 번호가 없는 카드·파일이 없는 카드는 고르지 않는다.
 *   카드의 파일 **전부**에서(파일 본문·같은 폴더 `_admrul.json`·`_meta.json` 중 하나에) 그 번호가 보여야 고른다.
 *   기다리는 번호가 카드의 보유 번호(held_ids)에 이미 있으면 고르지 않는다 — 법령 「번호는 같고 시행일만 뒤진」 카드는
 *   처음부터 그 번호가 `_meta.json` 에 있다(독립 검토 M4). 이런 카드는 정기 점검이 닫는다.
 *   잘못 골라도 점검이 한 번 더 돌 뿐이고 카드를 닫는 것은 여전히 점검의 판정(closeNowFresh)이다 — 여기서 카드를 닫지 않는다.
 *   못 골라도(번호를 다른 꼴로 적은 파일) 다음 정기 점검이 닫는다.
 * [연계] ← rescanIfFixesDeployed · 시험 test_fresh_rescan_on_deploy.js
 */
function fixedOnDisk(file = QUEUE_FILE, root = LEGAL) {
  const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (_) { return ''; } };
  const out = [];
  const seen = new Set();
  for (const e of adminQueues.readJsonl(file)) {
    if (!e || !e.id || seen.has(e.id) || (e.status || 'pending') !== 'pending') continue;
    seen.add(e.id);
    const want = [String((e.current || {}).serial || '')]
      .concat((e.rename_candidates || []).map((c) => String((c || {}).serial || '')))
      .filter(Boolean);
    const rels = e.files || [];
    // 카드를 만들 때 이미 갖고 있던 번호는 「고쳤다」는 증거가 아니다 — 법령은 번호가 같고 시행일만 뒤져도
    //   구버전으로 판정한다(law_fresh.py judge · same_mst_diff_eff). 그런 카드는 고르지 않는다(2026-11-20 독립 검토 M4).
    const held = new Set((e.held_ids || []).map(String));
    if (!want.length || !rels.length || want.some((w) => held.has(w))) continue;
    const ok = rels.every((rel) => {
      const paths = expandRel(rel, root);
      return paths.length > 0 && paths.every((p) => {
        const dir = path.dirname(p);
        const text = read(p) + '\n' + read(path.join(dir, '_admrul.json')) + '\n' + read(path.join(dir, '_meta.json'));
        return want.some((w) => text.includes(w));
      });
    });
    if (ok) out.push(e.id);
  }
  return out;
}

/** 배포 뒤 다시 점검을 이미 돌린 카드 id 기록(카드마다 한 번만 — 볼륨에 둬 재배포해도 남는다). */
const RESCAN_FILE = path.join(DATA, 'admrul_fresh_rescan.json');

/**
 * 서버가 켜질 때(= 배포 직후) 부른다 — 고친 원문이 올라온 대기 카드가 있으면 **원문신선도 점검을 스스로 한 번 돌리고**
 * 결과(닫힌 수·남은 수)를 관리자 푸시로 알린다. 사람이 「지금 점검」을 누르는 것과 같은 점검이다.
 * 예: await rescanIfFixesDeployed() → {started:false, why:'고친 원문 없음'} 또는 {started:true, ok:true, ids:[…], closed:1, left:0}
 * @param {object} [o] 시험용으로 바꿔 끼우는 것들(평소엔 비워 둔다)
 * @param {string} [o.queueFile] @param {string} [o.root] @param {string} [o.stateFile]
 * @param {boolean} [o.prod] 운영 서버인가(기본: FLY_APP_NAME === 'seagnal-server')
 * @param {Function} [o.scan] 점검 함수(기본 runFreshnessScan) @param {Function} [o.push] 푸시 함수(기본 admin_push.sendAdminPush)
 * @param {{setHold:Function}} [o.autorun] 세션 깨우기 보류(기본 nariya_autorun)
 * @returns {Promise<object>}
 * [언제 기록하나] 점검이 **돌아오면**(성공이든 실패든) 그 카드 id 를 적는다. 점검 도중 또 배포돼 서버가 꺼지면
 *   적지 않아, 다음에 켜질 때 다시 돈다. 실패했거나 카드가 안 닫혔으면 같은 카드로는 다시 돌리지 않는다 —
 *   배포가 잦거나 law.go.kr 이 막힌 날 전수 점검·실패 푸시가 되풀이되지 않게(독립 검토 M3). 그 카드는 정기 점검이 다시 본다.
 *   ⚠배포가 30분 안에 잇달면 점검이 매번 잘려 처음부터 다시 돈다(검토 M2) — 그동안 카드는 그대로이고 결국 정기 점검이 닫는다.
 * [세션 깨우기 보류] 점검 동안 nariya_autorun.setHold(true) — 새벽 점검처럼 세션의 law.go.kr 수집과 겹치지 않게(검토 L2).
 *   새벽 점검은 waitIdle() 로 이 점검이 끝나기를 먼저 기다린 뒤 자기 보류를 건다(setHold 는 켬/끔 하나다).
 * [운영에서만] 스테이징·개발 서버는 law.go.kr 을 두드리지도, 푸시를 보내지도 않는다(nariya_autorun 과 같은 기준).
 * [연계] ← server.js app.listen 뒤 setImmediate · → fixedOnDisk · runFreshnessScan · admin_push.sendAdminPush
 */
async function rescanIfFixesDeployed(o = {}) {
  const queueFile = o.queueFile || QUEUE_FILE;
  const stateFile = o.stateFile || RESCAN_FILE;
  const prod = o.prod !== undefined ? o.prod : process.env.FLY_APP_NAME === 'seagnal-server';
  if (!prod) return { started: false, why: '운영 아님' };
  let done = {};
  try { done = JSON.parse(fs.readFileSync(stateFile, 'utf8')).ids || {}; } catch (_) { done = {}; }
  const ids = fixedOnDisk(queueFile, o.root || LEGAL).filter((id) => !done[id]);
  if (!ids.length) return { started: false, why: '고친 원문 없음' };
  console.log(`[AdmrulFresh] 고친 원문이 올라온 카드 ${ids.length}건 — 원문신선도 점검을 스스로 한 번 돌립니다.`);
  // 점검 동안 자동 반영 세션 깨우기를 붙든다 — 새벽 점검과 같은 까닭(세션의 law.go.kr 수집과 겹치지 않게 · 검토 L2)
  const ar = o.autorun || require('./nariya_autorun');
  try { ar.setHold(true); } catch (e) { console.error('[AdmrulFresh] 세션 깨우기 보류 실패(점검은 계속):', e && e.message); }
  let st;
  try { st = await (o.scan || runFreshnessScan)(); }
  finally { try { ar.setHold(false); } catch (e) { console.error('[AdmrulFresh] 세션 깨우기 보류 풀기 실패(6시간 뒤 저절로 풀림):', e && e.message); } }
  // 점검이 **돌아오기만 하면**(실패여도) 기록한다 — law.go.kr 이 막힌 날 배포할 때마다 전수 점검과 실패 푸시가
  //   되풀이되지 않게(검토 M3). 실패는 점검기가 이미 따로 푸시하고, 그 카드는 정기 점검이 다시 본다.
  //   기록되지 않는 것은 점검 도중 서버가 꺼진 경우뿐이다(다음 시작 때 다시 돈다).
  const at = new Date().toISOString();
  for (const id of ids) done[id] = at;
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ ids: done }, null, 1));
  } catch (e) { console.error('[AdmrulFresh] 배포 뒤 점검 기록 실패:', e && e.message); }
  if (!st || !st.ok) return { started: true, ok: false, ids, error: (st && st.error) || '점검 결과 없음' };
  const q = adminQueues.readJsonl(queueFile);
  const isPending = (id) => q.some((e) => e && e.id === id && (e.status || 'pending') === 'pending');
  const left = ids.filter(isPending).length;
  const closed = ids.length - left;
  const allPending = adminQueues.countPending(queueFile);
  const body = `고친 원문 ${ids.length}건이 서버에 올라와 다시 대조했습니다 — 닫힘 ${closed}건`
    + (left ? ` · 아직 대기 ${left}건(다음 원문신선도 점검에서 다시 봅니다)` : '')
    + ` · 지금 원문신선도 대기 ${allPending}건.`
    + (st.partialError ? ` ⚠일부 점검은 확인하지 못했습니다: ${String(st.partialError).slice(0, 120)}` : '');
  try {
    await (o.push || require('./admin_push').sendAdminPush)('AI 챗봇 원문신선도 — 배포 뒤 다시 점검 끝', body,
      { type: 'admrul_fresh_rescan', closed: String(closed), left: String(left) });
  } catch (e) { console.error('[AdmrulFresh] 관리자 푸시 실패:', e && e.message); }
  return { started: true, ok: true, ids, closed, left };
}

/** 마지막 점검 결과를 기록한다 — 화면 위에 "언제 검사했고 어떻게 끝났나"를 보여주기 위해. */
function writeStatus(obj) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(STATUS_FILE, JSON.stringify(obj, null, 1));
  } catch (e) { console.error('[AdmrulFresh] 상태 기록 실패:', e && e.message); }
}

/** 마지막 점검 상태를 읽는다. 없으면 null(= 아직 한 번도 안 돌았다). */
function readStatus() {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')); } catch (_) { return null; }
}

/**
 * 주간 점검 1회. 점검 → 구버전만 큐에 적재 → **새로 발견된 것이 있을 때만** 관리자 푸시.
 * 예: await runFreshnessScan() → {checked:653, stale:61, added:2}
 * @returns {Promise<{ok:boolean, checked:number, stale:number, added:number, error?:string}>}
 * [연계] server.js runNariyaNightly(03:00 · 3일에 한 번 · 2026-11-16 종전 매주 일요일 03:00) · routes/legal.js scan-now
 */
function runFreshnessScan() {
  if (_scanning) return Promise.resolve({ ok: false, checked: 0, stale: 0, added: 0, error: '점검이 이미 진행 중입니다.' });
  _running = scanOnce().finally(() => { _running = null; });
  return _running;
}

/**
 * 지금 도는 원문신선도 점검이 있으면 그것이 끝날 때까지 기다린다(없으면 곧바로 끝난다). 결과는 돌려주지 않는다.
 * 예: await waitIdle() — 배포 뒤 다시 점검이 도는 중이면 그 점검이 끝난 뒤에 돌아온다
 * @returns {Promise<void>}
 * [왜 있나 — 2026-11-20 독립 검토 M1] 배포 뒤 다시 점검(rescanIfFixesDeployed)이 도는 중에 새벽 03:00 점검이 시작하면
 *   ①원문신선도 차례는 「이미 진행 중」을 실패로 받아 「⚠확인 필요」 요약이 가고 ②개정감지·원문결손 차례는
 *   law.go.kr 점검 둘이 겹친다(2026-09-20 겹쳐 돌렸다가 45/200 에서 멈춘 실측). 새벽 점검이 먼저 이것을 기다린다.
 * [연계] ← server.js runNariyaNightly(세션 막기 setHold 를 걸기 **전에** 기다린다 — setHold 는 켬/끔 하나라 서로 풀어 버리지 않게)
 */
function waitIdle() {
  return _running ? _running.then(() => {}, () => {}) : Promise.resolve();
}

/** runFreshnessScan 의 몸통(점검 1회). 바깥에서는 runFreshnessScan 을 부른다 — waitIdle 이 기다릴 약속을 거기서 잡는다. */
async function scanOnce() {
  if (_scanning) return { ok: false, checked: 0, stale: 0, added: 0, error: '점검이 이미 진행 중입니다.' };
  _scanning = true;
  const startedAt = new Date().toISOString();
  _progress = newProgress(lastCounts());
  _progress.startedAt = Date.now();
  try {
    // 세 점검을 잇달아 돌린다. 모두 law.go.kr 을 두드리므로 동시에 돌리지 않는다.
    //   ① 행정규칙(고시·훈령) 653건  ② 법률·시행령·시행규칙 222건  ③ 자치법규(조례) 416건(3-78)
    const parts = [
      { name: '행정규칙', script: SCRIPT, out: REPORT_FILE, pass2: PASS2_SCRIPT },
      { name: '법령', script: LAW_SCRIPT, out: LAW_REPORT_FILE },
      { name: '조례', script: ORDIN_SCRIPT, out: ORDIN_REPORT_FILE },
    ];
    const errors = [];
    let allRows = [];
    let checked = 0, freshCnt = 0, unknown = 0, mismatch = 0, repealed = 0, renamed = 0;
    for (const part of parts) {
      markStep(part.name, 'run');
      let r = await runScript(part.script, ['--out', part.out]);
      markStep(part.name, r.ok ? 'ok' : 'fail');
      // 행정규칙은 2차 대조까지 돌린다. 1차가 실패했으면 2차는 의미가 없으니 건너뛴다.
      if (r.ok && part.pass2) {
        markStep('행정규칙 2차', 'run');
        const r2 = await runScript(part.pass2, ['--report', part.out]);
        markStep('행정규칙 2차', r2.ok ? 'ok' : 'fail');
        if (!r2.ok) console.error('[AdmrulFresh] 2차 대조 실패(1차 결과는 그대로 쓴다):', r2.error);
      } else if (part.pass2) {
        markStep('행정규칙 2차', 'skip');
      }
      let rep = null;
      try { rep = JSON.parse(fs.readFileSync(part.out, 'utf8')); } catch (_) { rep = null; }
      if (!rep) {
        // **"이상 없음"이 아니라 "확인 못 했음"이다.** 한쪽이 실패해도 다른 쪽은 살린다.
        errors.push(`${part.name}: ${r.error || '결과 파일을 읽지 못했습니다'}`);
        continue;
      }
      // ★하나도 확인하지 못한 점검은 **실패**다(3-80). 「이상 없음」 숫자에 섞지 않는다.
      const failWhy = partFailure(rep);
      if (failWhy) {
        errors.push(`${part.name}: ${failWhy}`);
        checked += rep.checked || 0;
        unknown += rep.unknown || 0;
        continue;
      }
      checked += rep.checked || 0;
      freshCnt += rep.fresh || 0;
      unknown += rep.unknown || 0;
      // '이름불일치' = 응답은 왔는데 우리 제목과 공식명이 달라 **확인하지 못한 것**.
      // 화면에서 '이상 없음'과 절대 섞이면 안 되므로 따로 세어 올린다.
      mismatch += rep.mismatch || 0;
      repealed += rep.maybe_repealed || 0;
      renamed += rep.renamed || 0;
      allRows = allRows.concat(rep.rows || []);
    }
    if (errors.length === parts.length) {
      const st = { ok: false, startedAt, finishedAt: new Date().toISOString(),
        error: errors.join(' / '), checked, unknown, stale: 0, added: 0 };
      writeStatus(st);
      _progress.result = st;
      console.error('[AdmrulFresh] 점검 실패:', st.error);
      // ★실패도 알린다(3-80). 종전에는 상태 파일에만 적혀, 관리자가 방을 열어 보기 전에는
      //   **몇 주가 지나도 점검이 안 되고 있다는 것을 아무도 몰랐다**(10.04 판: 848건 전부 응답없음).
      try {
        await require('./admin_push').sendAdminPush('AI 챗봇 원문 신선도 — 점검 실패',
          `이번 점검은 아무것도 확인하지 못했습니다. ${String(st.error).slice(0, 180)}`,
          { type: 'admrul_fresh_failed' });
      } catch (e) { console.error('[AdmrulFresh] 관리자 푸시 실패:', e && e.message); }
      return st;
    }

    // ★'이름바뀜의심' 도 큐에 올린다(2026-08-27). 종전에는 '구버전' 만 올렸고, 이름이 바뀐 것은
    //   화면 어디에도 안 떠서 **최대 9년 낡은 사본이 방치**돼 있었다(완도해양경찰서 공고 2017년판 등).
    const staleRows = allRows.filter((x) => x.verdict === '구버전' || x.verdict === '이름바뀜의심');
    const entries = staleRows.map(toQueueEntry);
    const known = existingIds();
    const fresh = entries.filter((e) => !known.has(e.id));
    for (const e of fresh) adminQueues.appendJsonl(QUEUE_FILE, e);
    // ★이미 큐에 있는 카드라도 **지금도 낡아 있으면 다시 대기로 돌린다**(2026-09-20 사용자 지시).
    const reopened = reopenStillStale(entries.filter((e) => known.has(e.id)));
    // ★거꾸로, 대기 중인데 **이번에 현행으로 확인된** 카드는 자동으로 닫는다(2026-11-03 사장님 결정 · 3-97).
    //   allRows 에는 성공한 점검의 행만 들어 있다 — 실패한 쪽 카드는 건드리지 않는다.
    const autoClosed = closeNowFresh(allRows);

    const st = { ok: true, startedAt, finishedAt: new Date().toISOString(),
      checked, fresh: freshCnt, stale: staleRows.length, unknown, mismatch, repealed, renamed,
      added: fresh.length, reopened: reopened.length, autoClosed: autoClosed.length,
      // 한쪽만 실패했으면 ok:true 로 두되 **무엇을 못 봤는지 반드시 남긴다.**
      partialError: errors.length ? errors.join(' / ') : null, error: null };
    writeStatus(st);
    _progress.result = st;
    if (errors.length) console.error('[AdmrulFresh] 일부 점검 실패:', st.partialError);

    // 새로 나온 것과 **닫혀 있었지만 아직 낡아 다시 띄운 것**을 함께 알린다.
    //   ★2026-09-20: 종전에는 `fresh`(새 id)만 알렸다. 그래서 reopenStillStale() 로 카드가 목록에
    //   돌아와도 **아무도 그 사실을 모르는** 구멍이 있었다 — 화면을 열어 봐야만 보였다.
    //   다시 뜬 카드는 "닫았는데 아직 안 고쳐진 것"이라 오히려 더 알려야 한다.
    if (fresh.length || reopened.length) {
      const names = fresh.slice(0, 3).map((e) => e.title);
      const head = names.join(', ');
      const more = fresh.length > 3 ? ` 외 ${fresh.length - 3}건` : '';
      const title = fresh.length
        ? `AI 챗봇 원문 신선도 — 구버전 ${fresh.length}건 발견`
        + (reopened.length ? ` (+ 다시 뜬 ${reopened.length}건)` : '')
        : `AI 챗봇 원문 신선도 — 닫은 카드 ${reopened.length}건이 아직 낡았습니다`;
      const body = fresh.length
        ? `${head}${more}.`
          + (reopened.length ? ` 닫혀 있었지만 아직 낡아 ${reopened.length}건을 다시 띄웠습니다.` : '')
          + ' 관리자 센터 → AI → 원문신선도 방에서 후속조치를 확인하세요.'
        : `처리완료ㆍ해당없음으로 닫았던 ${reopened.length}건이 이번 점검에서도 구버전으로 나왔습니다.`
          + ' 원문을 실제로 다시 받으면 다음 점검에서 사라집니다. 관리자 센터 → AI → 원문신선도 방을 확인하세요.';
      try {
        await require('./admin_push').sendAdminPush(title, body,
          { type: 'admrul_fresh', count: String(fresh.length), reopened: String(reopened.length) });
      } catch (e) { console.error('[AdmrulFresh] 관리자 푸시 실패:', e && e.message); }
      // [자동 반영 · 2026-11-15] 새로 나온 카드(구버전·이름바뀜의심)나 다시 뜬 카드가 있으면 10분 뒤 클라우드 세션을
      //   깨우도록 요청한다(services/nariya_autorun.js · 사용자 확정 「다시 뜬 카드만 있어도 깨운다」).
      //   이 블록은 fresh.length || reopened.length 일 때만 온다. 실패해도 점검 결과·푸시에는 영향이 없다(콘솔 한 줄).
      //   ids 는 일부러 넘기지 않는다(2026-11-16 적대검증 #9) — 넘기면 「결정 필요」로 쉬는 카드가 사람 손에 닫혔다 다시 떠도 안 깨워,
      //   사용자 확정 「다시 뜬 카드만 있어도 깨운다」가 조용히 좁아진다.
      try { require('./nariya_autorun').requestRun('fresh', { count: fresh.length + reopened.length }); }
      catch (e) { console.error('[AdmrulFresh] 자동 반영 요청 실패:', e && e.message); }
    }
    return st;
  } finally {
    _progress.finishedAt = Date.now();
    _scanning = false;
  }
}

/**
 * 관리자 "지금 점검" 버튼용 — 백그라운드로 시작하고 즉시 반환한다(행정규칙·법령 30~40분 + 조례 약 25분이라
 * HTTP 응답을 붙들 수 없다). 관리자는 잠시 후 새로고침해 결과를 본다.
 * @returns {{ok:boolean, started:boolean, error?:string}}
 */
function startFreshnessScan() {
  if (_scanning) return { ok: false, started: false, error: '점검이 이미 진행 중입니다. 모두 마치는 데 1시간 가까이 걸립니다.' };
  runFreshnessScan().catch((e) => console.error('AI 챗봇 원문 신선도 점검 오류:', e && e.message));
  return { ok: true, started: true };
}

module.exports = { runFreshnessScan, startFreshnessScan, readStatus, QUEUE_FILE, REPORT_FILE, reopenStillStale,
  closeNowFresh, toQueueEntry, ORDIN_SCRIPT, ORDIN_REPORT_FILE, partFailure,
  getScanProgress, parseProgressLine, fixedOnDisk, rescanIfFixesDeployed, RESCAN_FILE, waitIdle };
