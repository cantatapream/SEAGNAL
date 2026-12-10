/**
 * ============================================================================
 * 파일명: services/mok_audit_scanner.js
 * 역할  : AI 챗봇(해양법령 챗봇) **원문 결손 점검** — "가진 파일에 내용이 다 들어 있나"를
 *         주마다 국가법령정보센터와 대조하고, 빠진 것이 있으면 관리자 큐에 목록만 남긴다.
 *         (초보자용: 옆방의 "원문신선도"가 *"우리 사본이 낡았나"* 를 본다면, 이쪽은
 *          *"판은 맞는데 안이 비었나"* 를 본다. 둘 다 위키를 자동으로 고치지는 않는다.)
 *         두 가지를 본다 —
 *           ① **조문 목(가·나·다) 누락** — `mok_audit.py` (법령 계열)
 *           ② **고시 별표·별지 누락** — `admrul_annex_survey.py` (행정규칙)
 * ----------------------------------------------------------------------------
 * [왜 있나 — 2026-09-20 C-2 결정의 이행]
 *  `verify_all.sh` 의 ①수집 게이트(`collect_eval.js`)가 보는 것은 **"가져야 할 파일이
 *  손에 있나"** 까지다. **"그 파일에 조문이 다 있나"** 는 아무도 안 봤다.
 *  실측(2026-09-20): 그걸 보는 도구 둘(`mok_audit.py`·`admrul_annex_survey.py`)은
 *  **저장소 어디에서도 불리지 않고 있었다.** 한 번 돌리고 끝낸 검사였다.
 *  판번호 쪽(`admrul_fresh.py`·`law_fresh.py`)은 이미 주간 cron 이 있는데 이쪽만 없었다.
 *
 * [왜 상시 게이트(`verify_all.sh`)가 아니라 주간 cron 인가]
 *  두 검사 모두 law.go.kr 을 수백 번 두드린다. 커밋마다 돌릴 수 없고, 네트워크가 없는
 *  자리에서 돌리면 **항상 빨갛다. 빨간 게이트는 곧 무시되는 게이트다.**
 *  그리고 **무엇도 멈추지 않는다** — 남의 서버 사정으로 우리 배포가 멈추면 안 된다.
 *
 * [왜 3일에 한 번(새벽 03:00 하루 하나씩)인가 — 2026-11-16 바뀜(종전 매주 수요일 03:00)]
 *  같은 law.go.kr 을 두드리는 작업이 둘 더 있다 — 개정감지·원문신선도. 2026-09-20 에 둘을 겹쳐 돌렸다가
 *  서로 느려져 전수 점검이 45/200 에서 멈춘 것을 실측했다. 종전에는 요일을 나눠 피했고, 사용자가 셋 다 매일로
 *  정하려다(「원문신선도 원문결손 개정감지 모두 매일하면 안되는 이유가있니?」) 다시 「하루 개정 하루는 결손 하루는 낡음
 *  이런식으로 새벽 3시마다」로 정했다 — server.js runNariyaNightly 가 **한 밤에 하나만** 돌린다(겹칠 수가 없다).
 *
 * [★이 점검은 판을 못 박은 뒤에야 믿을 수 있다 — 2026-09-21]
 *  `mok_audit.py` 는 원래 `lawService.do?target=law&MST=` 로 원본을 받았는데, 그 호출은
 *  **한 MST 가 시행일 판을 여럿 가질 때 어느 판이 올지 고르지 못한다.**
 *  실측: 「도선법 시행령」 MST 243569 는 판이 넷(20250101 현행/20240101/20230101/20220705)이고
 *  그 호출은 **2년 전 20230101 판**을 줬다. 그 판과 견줘 "목 2개 누락"이 나왔고,
 *  현행으로 받으니 우리 raw 와 **완전히 일치**했다. 이 결함으로 **573계열 전수 점검 하나가
 *  통째로 무효**가 됐다(L-297).
 *  → 지금은 `law_api_guard.fetch_law_body` 가 현행 시행일자를 조회해 `efYd` 로 판을 못 박고,
 *    못 정하면 **아무것도 주지 않는다.** 그 위에서만 이 스캐너를 믿는다.
 *
 * [구조 — 원문신선도 스캐너와 일부러 똑같이 맞췄다]
 *  ① 파이썬을 `spawn()`(비동기)으로 1회씩 실행 — `execFileSync` 류를 쓰면 Node 이벤트루프가
 *     실행시간(실측 20~40분) 동안 멈춰 챗봇 답변까지 막힌다.
 *  ② 결과 JSON 에서 **누락 행만** 뽑아 큐(JSONL)로 옮긴다.
 *  ③ **새로 발견된 것이 있을 때만** 관리자 푸시(같은 알림이 반복되면 사람이 알림을 무시한다).
 *  ④ 서버는 raw·위키를 직접 고치지 않는다 — 목록만 남긴다. 2026-11-16 부터 새로·다시 뜬 카드는 자동 반영 세션이 받아
 *     **먼저 정말 빠진 것인지 확인한 뒤** 다시 받아 PR 로 올린다(사용자 「자동슈정」 · services/nariya_autorun.js).
 *  ⑤ 닫아 둔 카드라도 이번 점검에서 또 누락으로 나오면 **다시 대기로 돌린다**.
 *
 * [저장 위치] `local_server/data/` — fly.io 볼륨이라 재배포해도 안 지워진다.
 *   이미지 안(`knowledge/legal/_dashboard/`)에 쓰면 배포마다 처리 목록이 사라진다.
 *
 * [연계]
 *  - server.js → runNariyaNightly(새벽 03:00 KST · 3일에 한 번 결손 차례) `runMokAuditScan()`(2026-11-16 · 종전 매주 수요일 03:00)
 *  - server.js → 켜질 때(= 배포 직후) `rescanIfFixesDeployed()` — 고친 원문이 올라온 카드가 있으면 스스로 한 번 다시 점검(2026-12-08 · 설계 nariya_autorun.design.md §8.12)
 *  - services/legal_admin_queues.js → 큐 읽기·쓰기(원문신선도와 같은 JSONL 형식)
 *  - services/admin_push.js → sendAdminPush()
 *  - knowledge/legal/_dashboard/loop/mok_audit.py          → 조문 목 누락 대조
 *  - knowledge/legal/_dashboard/loop/admrul_annex_survey.py → 고시 별표 누락 조사
 *  - knowledge/legal/_dashboard/loop/law_api_guard.py       → 판 고정(위 ★ 참조)
 *  - 형제: services/admrul_fresh_scanner.js (판번호 쪽, 일요일 03:00)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const adminQueues = require('./legal_admin_queues');

const LEGAL = path.join(__dirname, '..', 'knowledge', 'legal');
const MOK_SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'mok_audit.py');
const ANNEX_SCRIPT = path.join(LEGAL, '_dashboard', 'loop', 'admrul_annex_survey.py');
const DATA = path.join(__dirname, '..', 'data');
const MOK_REPORT_FILE = path.join(DATA, 'mok_audit.json');
const ANNEX_REPORT_FILE = path.join(DATA, 'admrul_annex_survey.json');
/** 관리자 화면이 읽는 큐. 원문신선도(`admrul_fresh_queue.jsonl`)와 같은 형식(JSONL). */
const QUEUE_FILE = path.join(DATA, 'mok_audit_queue.jsonl');
/** 마지막 점검이 언제·어떻게 끝났는지. 화면 위에 그대로 보여 준다. */
const STATUS_FILE = path.join(DATA, 'mok_audit_status.json');

// 573계열 x 약 2~4초 ≈ 20~40분, 별표 조사 824건 x 약 2초 ≈ 30분. 한 스크립트당 상한이다.
const SCAN_TIMEOUT_MS = 90 * 60 * 1000;

let _scanning = false; // 중복 실행 락(cron·수동스캔 동시 발동 시 결과 파일 경합 방지)
/**
 * 지금 도는 점검 — {startedAt, phase} · 안 돌면 null.
 * ★(3-90, 2026-10-08 사장님 캡처) 「지금 점검」을 누른 뒤에도 화면은 **지난 점검 결과**만 보여 줘서,
 *   3-83 이전 코드로 돈 10-07 03:00 점검의 「curl FileNotFoundError」가 **지금 실패하는 것처럼** 보였다.
 *   점검은 조문 목(20~40분)과 고시 별표(약 30분)를 잇달아 돌아 끝날 때까지 상태 파일이 안 바뀐다.
 *   그래서 도는 중임을 화면에 알린다.
 */
let _scanState = null;
/** 지금 도는 점검의 약속(없으면 null) — waitIdle() 이 기다린다. */
let _running = null;

/**
 * 점검 스크립트를 자식 프로세스로 1회 실행한다. 비동기(spawn).
 * 예: await runScript(MOK_SCRIPT, ['--out', MOK_REPORT_FILE]) → {ok:true, code:0}
 * @param {string} script 실행할 파이썬 파일 경로
 * @param {string[]} args 넘길 인자
 * @returns {Promise<{ok:boolean, code:number|null, error?:string}>}
 */
function runScript(script, args) {
  return new Promise((resolve) => {
    fs.mkdirSync(DATA, { recursive: true });
    const child = spawn('python3', [script, ...args], {
      cwd: path.dirname(script),
      stdio: ['ignore', 'ignore', 'pipe'],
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
 * 큐 항목의 id. **무엇이 · 어디서 · 얼마나** 빠졌는지로 만든다.
 * 예: mokId('도선법', '시행령', 'raw/…/시행령.txt', 2) → 'mok_9a1b2c3d'
 * @param {string} law 법령명  @param {string} kind 계층(법률/시행령/…)
 * @param {string} file raw 상대경로  @param {number|string} n 빠진 수
 * @returns {string}
 * [연계] 같은 자리에서 **빠진 수가 달라지면 새 카드**가 된다(상황이 변한 것이므로 맞다).
 *        수까지 같으면 같은 id 라 중복 적재되지 않는다.
 */
function mokId(law, kind, file, n) {
  const h = crypto.createHash('sha1').update(`${law}|${kind}|${file}|${n}`, 'utf8').digest('hex');
  return 'mok_' + h.slice(0, 8);
}

/**
 * 관리자가 **무엇을 해야 하는지**를 카드에 그대로 적는다.
 * @param {object} row mok_audit.py 의 누락 행 1개
 * @returns {string[]} 순서대로 할 일
 */
function mokActions(row) {
  return [
    `① **정말 빠진 것인지 먼저 확인한다.** 이 파일이 \`raw/15_관련타부처/\` 아래라면 `
      + `다른 부처 법을 **연결된 조문만** 받아 둔 발췌본일 수 있고, 그때는 모자란 것이 정상이다 `
      + `(도구가 선언을 못 읽었을 뿐). 파일 머리글이 스스로 "발췌"라고 밝히는지 본다.`,
    `② 전문인데 정말 빠졌으면 다시 받는다 — \`python3 _dashboard/loop/recollect_jomun.py\`. `
      + `★이 도구는 \`_meta.json\` 의 MST 를 쓰고, 판 고정은 \`law_api_guard.fetch_law_body\` 가 한다.`,
    `③ 받은 뒤 이 점검을 다시 돌려 0 이 되는지 본다 — \`python3 _dashboard/loop/mok_audit.py\`.`,
    `④ 그 조문을 짚는 위키가 있으면 새로 들어온 목(가·나·다)에 맞춰 서술을 고친다.`,
  ];
}

/** 조문 목 누락 행 → 큐 1줄. */
function toMokEntry(row) {
  const file = row.file || '';
  return {
    id: mokId(row.law || '', row.kind || '', file, row.missing || 0),
    ts: new Date().toISOString(),
    title: `${row.law || '?'} ${row.kind || ''}`.trim(),
    tier: row.kind || '',
    slug: row.law || '',
    kind: '조문 목 누락',
    verdict: '목누락',
    mst: row.mst || '',
    api_count: row.api_mok,
    raw_count: row.raw_mok,
    missing: row.missing,
    spots: row.spots || [],
    files: file ? [file] : [],
    actions: mokActions(row),
    status: 'pending',
  };
}

/**
 * 고시 별표 누락 행 → 큐 1줄. `admrul_annex_survey.py` 의 `빠짐`·`수가모자람` 을 받는다.
 * ★그 조사는 칸 이름을 **한글**로 낸다 — `{파일, 경로, API별표수, raw보유, 제목:[…]}`(3-91).
 *   처음 이 함수는 `name/file/api/raw` 만 읽어서 **모든 카드가 이름 없이** 만들어졌고, id 가 이름·파일로
 *   만들어지므로 23건이 id 하나, 18건이 id 하나로 뭉쳤다(사장님 2026-10-08 지시문 41건 「(제목 없음)」).
 *   3-83 전까지는 운영에서 이 조사가 curl 없음으로 죽어 카드가 아예 안 생겨서 드러나지 않았다.
 * 예: toAnnexEntry({파일:'선박검사기준.txt', 경로:'raw/04_선박해운/선박안전법/행정규칙/선박검사기준.txt',
 *       API별표수:5, raw보유:1, 제목:['…']}, '수가모자람').title → '선박검사기준'
 * @returns {object|null} 이름을 못 읽으면 null(이름 없는 카드는 만들지 않는다)
 */
function toAnnexEntry(row, bucket) {
  const o = typeof row === 'string' ? { 파일: row } : (row || {});
  const name = String(o.파일 || o.name || o.title || '').replace(/\.txt$/, '').trim();
  if (!name) return null;
  const file = o.경로 || o.file || o.path || '';
  const pick = (...v) => { for (const x of v) if (x !== undefined && x !== null) return x; return ''; };
  const api = pick(o.API별표수, o.api, o.api_count);
  const raw = pick(o.raw보유, o.raw, o.raw_count);
  const titles = Array.isArray(o.제목) ? o.제목.filter(Boolean) : [];
  const law = (String(file).match(/^raw\/[^/]+\/([^/]+)\//) || [])[1] || '';
  return {
    id: mokId(name, '행정규칙', file || name, `${bucket}|${api}|${raw}`),
    ts: new Date().toISOString(),
    title: name,
    tier: '행정규칙',
    slug: law,
    kind: bucket === '빠짐' ? '고시 별표 없음' : '고시 별표 수가 모자람',
    verdict: bucket,
    api_count: api,
    raw_count: raw,
    missing: (api !== '' && raw !== '' && Number(api) > Number(raw)) ? Number(api) - Number(raw) : '',
    spots: titles.map((t) => `원본 별표: ${t}`),
    files: file ? [file] : [],
    actions: [
      `① 원문에 별표가 정말 있는지 확인한다 — 이 판정은 거칠다(본문에 \`[별표\` 블록이 하나라도 `
        + `있으면 "있다"로 세므로, 5건 중 1건만 들어온 경우는 "수가모자람"으로만 잡힌다).`,
      `② 빠졌으면 받는다 — \`python3 _dashboard/loop/admrul_fill_annex.py\`.`,
      `③ 받은 뒤 \`python3 _dashboard/loop/admrul_annex_survey.py\` 로 다시 센다.`,
      `④ 그 별표를 짚는 위키가 있으면 표 내용에 맞춰 서술을 고친다.`,
    ],
    status: 'pending',
  };
}

/** 큐에 이미 들어 있는 id 집합(중복 적재 방지). */
function existingIds() {
  const ids = new Set();
  for (const e of adminQueues.readJsonl(QUEUE_FILE)) if (e && e.id) ids.add(e.id);
  return ids;
}

/**
 * 관리자가 닫아 둔(처리완료·해당없음) 카드 중 **이번 점검에서도 누락으로 나온 것**을 다시 대기로 돌린다.
 * @param {object[]} entries 이번 점검이 누락으로 판정한 행 중 **이미 큐에 있는 것들**
 * @param {string} [file] 큐 파일 경로(테스트가 임시 파일을 준다)
 * @returns {string[]} 다시 대기로 돌린 카드 id 목록
 * [왜] 원문신선도 쪽과 같은 이유다 — "처리완료"를 눌러도 실제로 다시 받았다면 이번 점검에서
 *   누락으로 나오지 않는다. **점검이 다시 빠졌다고 말하면 그 판정이 이긴다.**
 */
function reopenStillMissing(entries, file = QUEUE_FILE) {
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
      reopen_reason: `${was}으로 닫았는데 이번 점검에서도 누락으로 나왔습니다(${n}번째 재등장).`,
    });
    back.push(e.id);
  }
  if (back.length) console.log(`[MokAudit] 닫혀 있었지만 아직 빠져 있는 카드 ${back.length}건을 다시 대기로 돌렸습니다.`);
  return back;
}

/**
 * ★대기 카드 중 **이번 점검에서 더는 누락으로 나오지 않은 것**을 자동으로 닫는다 (3-88).
 * @param {object[]} entries 이번 점검이 누락으로 판정한 행 전부(목·별표)
 * @param {{mokOk:boolean, annexOk:boolean, noAnswer:string[], annexFailed:string[], excerpt:object[]}} ctx
 *   mokOk/annexOk: 그쪽 점검이 실제로 답을 받았나(실패한 쪽 카드는 건드리지 않는다)
 *   noAnswer: 원본을 못 받은 계열 라벨(`법 계층 (MST=…)`) · annexFailed: 조회 실패한 고시 이름
 *   excerpt: 발췌본으로 판정된 행(닫는 까닭에 적는다)
 * @param {string} [file] 큐 파일(테스트가 임시 파일을 준다)
 * @returns {string[]} 닫은 카드 id
 * [왜] 2026-10-08 사장님 「72장을 하나씩 누를 필요가 있겠어?」 — 점검 규칙을 고쳐(3-85) 65건이
 *   더는 누락이 아닌데도 카드는 사람이 누를 때까지 대기로 남았다. 다시 띄우는 쪽(reopenStillMissing)만
 *   있고 닫는 쪽이 없었다. **원본을 못 받아 판정 못 한 카드는 닫지 않는다** — 「모른다」 를 「해소」 로 읽지 않는다.
 */
function autoResolveCleared(entries, ctx, file = QUEUE_FILE) {
  const now = new Set(entries.map((e) => e.id));
  const nowTitle = new Set(entries.filter((e) => e.kind === '조문 목 누락').map((e) => e.title));
  const unknown = new Set((ctx.noAnswer || []).map((l) => String(l).replace(/\s*\(MST=[^)]*\)\s*$/, '').trim()));
  const annexFailed = new Set((ctx.annexFailed || []).map((x) => String(typeof x === 'string' ? x : (x.파일 || x.name || x.title || '')).replace(/\.txt$/, '').trim()));
  const excerptWhy = new Map((ctx.excerpt || []).map((r) => [String(r.file || ''), r.excerpt_why || '발췌본']));
  const closed = [];
  for (const cur of adminQueues.readJsonl(file)) {
    if (!cur || !cur.id || (cur.status || 'pending') !== 'pending' || now.has(cur.id)) continue;
    const isMok = cur.kind === '조문 목 누락';
    if (isMok ? !ctx.mokOk : !ctx.annexOk) continue;            // 그쪽 점검이 실패했으면 모른다
    if (isMok && unknown.has(String(cur.title || '').trim())) continue;   // 원본을 못 받은 계열
    if (!isMok && annexFailed.has(String(cur.title || '').trim())) continue;
    const f = (cur.files || [])[0] || '';
    if (closed.indexOf(cur.id) >= 0) continue;                  // 같은 id 여러 줄은 한 번에 닫혔다
    let why;
    if (!isMok && !String(cur.title || '').trim()) why = '이름 없이 잘못 만들어진 카드였다(3-91 — 고시 별표 조사의 칸 이름을 못 읽었다). 이번 점검이 고시 이름을 달아 새 카드로 다시 올렸다';
    else if (isMok && nowTitle.has(cur.title)) why = '같은 자리가 빠진 수가 달라져 새 카드로 다시 올라왔다';
    else if (isMok && excerptWhy.has(f)) why = `발췌본으로 판정됐다(${excerptWhy.get(f)}) — 모자란 것이 정상`;
    else why = '이번 점검에서 누락으로 나오지 않았다';
    adminQueues.updateJsonlById(file, cur.id, {
      status: 'done', decidedBy: '자동(점검)', decidedAt: new Date().toISOString(),
      auto_resolved: true, resolve_reason: why,
    });
    closed.push(cur.id);
  }
  if (closed.length) console.log(`[MokAudit] 더는 누락이 아닌 대기 카드 ${closed.length}건을 자동으로 닫았습니다.`);
  return closed;
}

/** 마지막 점검 결과를 기록한다 — 화면 위에 "언제 검사했고 어떻게 끝났나"를 보여주기 위해. */
function writeStatus(obj) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(STATUS_FILE, JSON.stringify(obj, null, 1));
  } catch (e) { console.error('[MokAudit] 상태 기록 실패:', e && e.message); }
}

/** 마지막 점검 상태를 읽는다. 없으면 null(= 아직 한 번도 안 돌았다). */
function readStatus() {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')); } catch (_) { return null; }
}

/**
 * 주간 점검 1회. 점검 → 누락만 큐에 적재 → **새로 발견된 것이 있을 때만** 관리자 푸시.
 * 예: await runMokAuditScan() → {ok:true, checked:573, missing:5, added:1}
 * @param {{quietResolved?:boolean}} [o] quietResolved: 「해소된 카드 N건 자동 정리」 푸시를 보내지 않는다
 *   (배포 뒤 다시 점검이 닫힌 수를 자기 푸시에 적으므로 같은 소식이 두 통 가지 않게 · 2026-12-08)
 * @returns {Promise<object>} 상태 객체(STATUS_FILE 에 쓰는 것과 같다)
 * [연계] server.js runNariyaNightly(03:00 · 3일에 한 번 · 2026-11-16 종전 매주 수요일) · rescanIfFixesDeployed · startMokAuditScan
 */
function runMokAuditScan(o) {
  if (_scanning) return Promise.resolve({ ok: false, busy: true, checked: 0, missing: 0, added: 0, error: '점검이 이미 진행 중입니다.' });
  _running = scanOnce(o || {}).finally(() => { _running = null; });
  return _running;
}

/**
 * 지금 도는 원문결손 점검이 있으면 그것이 끝날 때까지 기다린다(없으면 곧바로 끝난다). 결과는 돌려주지 않는다.
 * 예: await waitIdle()
 * @returns {Promise<void>}
 * [왜 있나 — 2026-12-08] 배포 뒤 다시 점검(rescanIfFixesDeployed)이 도는 중에 새벽 03:00 점검이 시작하면
 *   원문결손 차례는 「이미 진행 중」을 실패로 받고, 다른 차례는 law.go.kr 점검 둘이 겹친다 — 원문신선도 waitIdle 과 같은 까닭.
 * [연계] ← server.js runNariyaNightly(세션 보류 setHold 를 걸기 **전에** 기다린다)
 */
function waitIdle() {
  return _running ? _running.then(() => {}, () => {}) : Promise.resolve();
}

/** runMokAuditScan 의 몸통(점검 1회). 바깥에서는 runMokAuditScan 을 부른다 — waitIdle 이 기다릴 약속을 거기서 잡는다. */
async function scanOnce(o) {
  if (_scanning) return { ok: false, busy: true, checked: 0, missing: 0, added: 0, error: '점검이 이미 진행 중입니다.' };
  _scanning = true;
  const startedAt = new Date().toISOString();
  _scanState = { startedAt, phase: '조문 목' };
  try {
    const errors = [];
    let entries = [];
    let checked = 0, noAnswer = 0, excerptOk = 0, notFound = 0, missingMoks = 0;
    let annexMissing = 0, annexShort = 0, annexFail = 0;

    // ① 조문 목 누락 — 둘 다 law.go.kr 을 두드리므로 **잇달아** 돌린다(동시 금지).
    const r1 = await runScript(MOK_SCRIPT, ['--out', MOK_REPORT_FILE]);
    let rep = null;
    try { rep = JSON.parse(fs.readFileSync(MOK_REPORT_FILE, 'utf8')); } catch (_) { rep = null; }
    if (!rep) {
      // **"이상 없음"이 아니라 "확인 못 했음"이다.**
      errors.push(`조문 목: ${r1.error || '결과 파일을 읽지 못했습니다'}`);
    } else if ((rep.checked || 0) > 0 && (rep.no_answer || []).length >= (rep.checked || 0)) {
      // ★하나도 답을 못 받은 판은 **실패**다(3-80) — 「결손 없음」 숫자에 섞지 않는다.
      checked = rep.checked || 0;
      noAnswer = (rep.no_answer || []).length;
      errors.push(`조문 목: ${checked}건을 하나도 확인하지 못했다(응답없음 ${noAnswer})`);
    } else {
      checked = rep.checked || 0;
      noAnswer = (rep.no_answer || []).length;
      excerptOk = (rep.excerpt_ok || []).length;
      notFound = (rep.file_not_found || []).length;
      missingMoks = rep.missing_moks || 0;
      entries = entries.concat((rep.missing || []).map(toMokEntry));
    }

    // ② 고시 별표 누락
    _scanState = { startedAt, phase: '고시 별표' };
    const r2 = await runScript(ANNEX_SCRIPT, ['--out', ANNEX_REPORT_FILE]);
    let arep = null;
    try { arep = JSON.parse(fs.readFileSync(ANNEX_REPORT_FILE, 'utf8')); } catch (_) { arep = null; }
    const annexAnswered = arep ? ['빠짐', '이미있음', '수가모자람', 'API에별표없음'].reduce((n, k) => n + (arep[k] || []).length, 0) : 0;
    const annexFailedAll = arep ? (arep['실패'] || []).length : 0;
    if (!arep) {
      errors.push(`고시 별표: ${r2.error || '결과 파일을 읽지 못했습니다'}`);
    } else if (!annexAnswered && annexFailedAll) {
      // ★하나도 답을 못 받은 판은 실패다(3-80).
      errors.push(`고시 별표: ${annexFailedAll}건 조회가 모두 실패했다`);
    } else {
      annexMissing = (arep['빠짐'] || []).length;
      annexShort = (arep['수가모자람'] || []).length;
      annexFail = (arep['실패'] || []).length + (arep['ID없음'] || []).length;
      entries = entries
        .concat((arep['빠짐'] || []).map((r) => toAnnexEntry(r, '빠짐')))
        .concat((arep['수가모자람'] || []).map((r) => toAnnexEntry(r, '수가모자람')))
        .filter(Boolean);
    }

    if (errors.length === 2) {
      const st = { ok: false, startedAt, finishedAt: new Date().toISOString(),
        error: errors.join(' / '), checked, no_answer: noAnswer, missing: 0, added: 0 };
      writeStatus(st);
      console.error('[MokAudit] 점검 실패:', st.error);
      try {
        await require('./admin_push').sendAdminPush('AI 챗봇 원문결손 — 점검 실패',
          `이번 점검은 아무것도 확인하지 못했습니다. ${String(st.error).slice(0, 180)}`, { type: 'mok_audit_failed' });
      } catch (e) { console.error('[MokAudit] 관리자 푸시 실패:', e && e.message); }
      return st;
    }

    const known = existingIds();
    // 한 판 안에서 같은 id 가 두 번 나와도 한 장만 싣는다(3-91 — 이름 없는 41줄이 id 2개로 쌓인 그 길).
    const seen = new Set();
    const fresh = entries.filter((e) => !known.has(e.id) && !seen.has(e.id) && seen.add(e.id));
    for (const e of fresh) adminQueues.appendJsonl(QUEUE_FILE, e);
    const reopened = reopenStillMissing(entries.filter((e) => known.has(e.id)));
    const resolved = autoResolveCleared(entries, {
      mokOk: !!rep && !errors.some((m) => m.startsWith('조문 목')),
      annexOk: !!arep && !errors.some((m) => m.startsWith('고시 별표')),
      noAnswer: (rep && rep.no_answer) || [],
      annexFailed: arep ? [].concat(arep['실패'] || [], arep['ID없음'] || []) : [],
      excerpt: (rep && rep.excerpt_ok) || [],
    });

    const st = { ok: true, startedAt, finishedAt: new Date().toISOString(),
      checked, missing: entries.length, missing_moks: missingMoks,
      no_answer: noAnswer, excerpt_ok: excerptOk, file_not_found: notFound,
      annex_missing: annexMissing, annex_short: annexShort, annex_unknown: annexFail,
      added: fresh.length, reopened: reopened.length, resolved: resolved.length,
      // 한쪽만 실패했으면 ok:true 로 두되 **무엇을 못 봤는지 반드시 남긴다.**
      partialError: errors.length ? errors.join(' / ') : null, error: null };
    writeStatus(st);
    if (errors.length) console.error('[MokAudit] 일부 점검 실패:', st.partialError);

    if (resolved.length && !fresh.length && !reopened.length && !o.quietResolved) {
      try {
        await require('./admin_push').sendAdminPush(`AI 챗봇 원문 결손 — 해소된 카드 ${resolved.length}건 자동 정리`,
          `이번 점검에서 더는 누락으로 나오지 않은 대기 카드 ${resolved.length}건을 자동으로 닫았습니다.`, { type: 'mok_audit_resolved', count: String(resolved.length) });
      } catch (e) { console.error('[MokAudit] 관리자 푸시 실패:', e && e.message); }
    }
    if (fresh.length || reopened.length) {
      const names = fresh.slice(0, 3).map((e) => e.title);
      const more = fresh.length > 3 ? ` 외 ${fresh.length - 3}건` : '';
      const title = fresh.length
        ? `AI 챗봇 원문 결손 — 누락 ${fresh.length}건 발견`
          + (reopened.length ? ` (+ 다시 뜬 ${reopened.length}건)` : '')
        : `AI 챗봇 원문 결손 — 닫은 카드 ${reopened.length}건이 아직 빠져 있습니다`;
      const body = fresh.length
        ? `${names.join(', ')}${more}.`
          + (reopened.length ? ` 닫혀 있었지만 아직 빠져 ${reopened.length}건을 다시 띄웠습니다.` : '')
          + ' 관리자 센터 → AI → 원문결손 방에서 후속조치를 확인하세요.'
        : `처리완료ㆍ해당없음으로 닫았던 ${reopened.length}건이 이번 점검에서도 누락으로 나왔습니다.`
          + ' 원문을 실제로 다시 받으면 다음 점검에서 사라집니다.';
      try {
        await require('./admin_push').sendAdminPush(title, body,
          { type: 'mok_audit', count: String(fresh.length), reopened: String(reopened.length) });
      } catch (e) { console.error('[MokAudit] 관리자 푸시 실패:', e && e.message); }
      // [자동 반영 · 2026-11-16 사용자 「자동슈정」] 새 카드나 다시 뜬 카드가 있으면 자동 반영 세션을 깨우도록 요청한다
      //   (원문신선도와 같은 규칙 — 다시 뜬 카드만 있어도 깨운다, ids 는 안 넘긴다). 실패해도 점검 결과·푸시는 그대로.
      try { require('./nariya_autorun').requestRun('mok', { count: fresh.length + reopened.length }); }
      catch (e) { console.error('[MokAudit] 자동 반영 요청 실패:', e && e.message); }
    }
    return st;
  } finally {
    _scanning = false;
    _scanState = null;
  }
}

/** 지금 도는 점검 → {startedAt, phase} · 안 돌면 null. [연계] → GET /api/legal/mok-audit 의 `running` */
function scanState() {
  return _scanState ? Object.assign({}, _scanState) : null;
}

/** mok_audit.py 의 MOK_LINE 과 같은 규칙 — 앞이 4칸 이상 비고 한글 한 자 + 점(「    가.」). 두 곳이 달라지면 판정이 어긋난다. */
const MOK_LINE = /^\s{4,}[가-힣]\s*\./;

/**
 * 대기 중인 「조문 목 누락」 카드 가운데 **고친 원문이 이미 디스크에 있는 것**의 id 를 고른다(네트워크 없음).
 * 카드의 raw 파일에서 목 줄을 세어(mok_audit.py 와 같은 규칙) 카드가 적어 둔 원본 목 수(api_count) 이상이면 고른다.
 * 예: fixedOnDisk(QUEUE_FILE) → ['mok_9a1b2c3d']   (수협법 시행령 raw 를 다시 받아 목이 원본 수만큼 들어온 뒤)
 * @param {string} [queueFile] 큐 파일(기본 QUEUE_FILE)  @param {string} [root] 지식 폴더(기본 knowledge/legal — 카드 files 는 이 기준 상대경로)
 * @returns {string[]} 카드 id(중복 없음)
 * [안 보는 것] 고시 별표 카드 — 별표 수는 본문 블록·별표 폴더·이름 규칙(admrul_annex_survey.py)을 함께 봐야 해 여기서 똑같이 세기 어렵다.
 *   그 카드만 고쳐진 배포라면 이 점검이 안 돌고 정기 점검이 닫는다. 목 카드 하나라도 걸리면 전수 점검이 돌아 별표 카드도 함께 본다.
 * [연계] ← rescanIfFixesDeployed
 */
function fixedOnDisk(queueFile = QUEUE_FILE, root = LEGAL) {
  const out = [];
  for (const e of adminQueues.readJsonl(queueFile)) {
    if (!e || !e.id || (e.status || 'pending') !== 'pending' || e.kind !== '조문 목 누락' || out.includes(e.id)) continue;
    const want = Number(e.api_count);
    const f = (e.files || [])[0];
    if (!f || !Number.isFinite(want) || want <= 0) continue;
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch (_) { continue; }
    const have = text.split('\n').filter((ln) => MOK_LINE.test(ln)).length;
    if (have >= want) out.push(e.id);
  }
  return out;
}

/** 배포 뒤 다시 점검을 이미 돌린 카드 id 기록(카드마다 한 번만 — 볼륨에 둬 재배포해도 남는다). */
const RESCAN_FILE = path.join(DATA, 'mok_audit_rescan.json');

/**
 * 서버가 켜질 때(= 배포 직후) 부른다 — 고친 원문이 올라온 대기 카드가 있으면 **원문결손 점검을 스스로 한 번 돌리고**
 * 결과(닫힌 수·남은 수)를 관리자 푸시로 알린다. 사람이 「지금 점검」을 누르는 것과 같은 점검이다.
 * 원문신선도의 같은 이름 함수(admrul_fresh_scanner.rescanIfFixesDeployed)와 일부러 똑같이 맞췄다.
 * 예: await rescanIfFixesDeployed() → {started:false, why:'고친 원문 없음'} 또는 {started:true, ok:true, ids:[…], closed:1, left:0}
 * @param {object} [o] 시험용으로 바꿔 끼우는 것들(평소엔 비워 둔다)
 * @param {string} [o.queueFile] @param {string} [o.root] @param {string} [o.stateFile]
 * @param {boolean} [o.prod] 운영 서버인가(기본: FLY_APP_NAME === 'seagnal-server')
 * @param {Function} [o.scan] 점검 함수(기본 runMokAuditScan({quietResolved:true})) @param {Function} [o.push] 푸시 함수(기본 admin_push.sendAdminPush)
 * @param {{setHold:Function}} [o.autorun] 세션 깨우기 보류(기본 nariya_autorun)
 * @returns {Promise<object>}
 * [왜 있나 — 2026-12-08 사장님 「진행」] 자동 반영이 고친 수협법 시행령 카드가 PR 머지·배포 뒤에도
 *   「배포된 뒤 다음 정기 점검에서 저절로 닫힙니다」로 3일 차례를 기다렸다. 원문신선도는 2026-11-20 부터 배포 뒤 스스로 다시 본다.
 * [언제 기록하나] 점검이 **돌아오면**(성공이든 실패든) 그 카드 id 를 적는다 — law.go.kr 이 막힌 날 배포할 때마다
 *   전수 점검(20~70분)과 실패 푸시가 되풀이되지 않게. 점검 도중 서버가 꺼지면 적지 않아 다음에 켜질 때 다시 돈다.
 * [세션 깨우기 보류] 점검 동안 nariya_autorun.setHold(true) — 세션의 law.go.kr 수집과 겹치지 않게.
 *   server.js 는 원문신선도 배포 뒤 점검이 끝난 **뒤에** 이것을 부르고(겹치지 않게), 새벽 점검은 waitIdle() 로 기다린다.
 * [운영에서만] 스테이징·개발 서버는 law.go.kr 을 두드리지도, 푸시를 보내지도 않는다.
 * [연계] ← server.js app.listen 뒤(원문신선도 rescanIfFixesDeployed 다음) · → fixedOnDisk · runMokAuditScan · admin_push.sendAdminPush
 */
async function rescanIfFixesDeployed(o = {}) {
  const queueFile = o.queueFile || QUEUE_FILE;
  const stateFile = o.stateFile || RESCAN_FILE;
  const prod = o.prod !== undefined ? o.prod : process.env.FLY_APP_NAME === 'seagnal-server';
  if (!prod) return { started: false, why: '운영 아님' };
  // 「지금 점검」 이 먼저 돌고 있으면 끝나기를 기다린 뒤 고른다 — 그 점검이 이미 닫은 카드로 전수 점검을 또 돌리지 않게(독립 검토 하-1)
  await waitIdle();
  let done = {};
  try { done = JSON.parse(fs.readFileSync(stateFile, 'utf8')).ids || {}; } catch (_) { done = {}; }
  const fixed = fixedOnDisk(queueFile, o.root || LEGAL);
  const ids = fixed.filter((id) => !done[id]);
  // 고를 것이 없을 때도 한 줄 남긴다 — 「안 돈 것」과 「고칠 게 없던 것」이 로그에서 갈리게(L-291 · 검토 하-3)
  console.log(`[MokAudit] 배포 뒤 확인 — 대기 목 카드 ${adminQueues.readJsonl(queueFile).filter((e) => e && (e.status || 'pending') === 'pending' && e.kind === '조문 목 누락').length}줄 중 고친 원문이 올라온 것 ${fixed.length}건(이미 다시 점검한 것 ${fixed.length - ids.length}건)`);
  if (!ids.length) return { started: false, why: '고친 원문 없음' };
  console.log(`[MokAudit] 고친 원문이 올라온 카드 ${ids.length}건 — 원문결손 점검을 스스로 한 번 돌립니다.`);
  const ar = o.autorun || require('./nariya_autorun');
  try { ar.setHold(true); } catch (e) { console.error('[MokAudit] 세션 깨우기 보류 실패(점검은 계속):', e && e.message); }
  let st;
  try { st = await (o.scan || (() => runMokAuditScan({ quietResolved: true })))(); }
  finally { try { ar.setHold(false); } catch (e) { console.error('[MokAudit] 세션 깨우기 보류 풀기 실패(6시간 뒤 저절로 풀림):', e && e.message); } }
  // 기다린 뒤에도 다른 점검이 먼저 잡았으면(아주 짧은 틈) **기록하지 않는다** — 그 점검이 끝나지 못하면 다음 켜질 때 다시 돈다(검토 하-1)
  if (st && st.busy) return { started: true, ok: false, ids, error: st.error };
  const at = new Date().toISOString();
  for (const id of ids) done[id] = at;
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify({ ids: done }, null, 1));
  } catch (e) { console.error('[MokAudit] 배포 뒤 점검 기록 실패:', e && e.message); }
  if (!st || !st.ok) return { started: true, ok: false, ids, error: (st && st.error) || '점검 결과 없음' };
  const q = adminQueues.readJsonl(queueFile);
  const isPending = (id) => q.some((e) => e && e.id === id && (e.status || 'pending') === 'pending');
  const left = ids.filter(isPending).length;
  const closed = ids.length - left;
  const allPending = adminQueues.countPending(queueFile);
  const body = `고친 원문 ${ids.length}건이 서버에 올라와 다시 대조했습니다 — 닫힘 ${closed}건`
    + (left ? ` · 아직 대기 ${left}건(다음 원문결손 점검에서 다시 봅니다)` : '')
    + (st.resolved > closed ? ` · 그 밖에 해소돼 닫힌 카드 ${st.resolved - closed}건` : '')
    + ` · 지금 원문결손 대기 ${allPending}건.`
    + (st.partialError ? ` ⚠일부 점검은 확인하지 못했습니다: ${String(st.partialError).slice(0, 120)}` : '');
  try {
    await (o.push || require('./admin_push').sendAdminPush)('AI 챗봇 원문결손 — 배포 뒤 다시 점검 끝', body,
      { type: 'mok_audit_rescan', closed: String(closed), left: String(left) });
  } catch (e) { console.error('[MokAudit] 관리자 푸시 실패:', e && e.message); }
  return { started: true, ok: true, ids, closed, left };
}

/**
 * 관리자 "지금 점검" 버튼용 — 백그라운드로 시작하고 즉시 반환한다(실측 20~40분이라
 * HTTP 응답을 붙들 수 없다).
 * @returns {{ok:boolean, started:boolean, error?:string}}
 */
function startMokAuditScan() {
  if (_scanning) return { ok: false, started: false, error: '점검이 이미 진행 중입니다. 20~40분 걸립니다.' };
  runMokAuditScan().catch((e) => console.error('AI 챗봇 원문 결손 점검 오류:', e && e.message));
  return { ok: true, started: true };
}

module.exports = {
  runMokAuditScan, startMokAuditScan, readStatus, scanState,
  waitIdle, fixedOnDisk, rescanIfFixesDeployed,
  QUEUE_FILE, MOK_REPORT_FILE, ANNEX_REPORT_FILE,
  reopenStillMissing, autoResolveCleared, toMokEntry, toAnnexEntry,
};
