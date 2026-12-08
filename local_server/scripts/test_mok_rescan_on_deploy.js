/**
 * ============================================================================
 * 파일명: scripts/test_mok_rescan_on_deploy.js
 * 역할: 고친 원문이 배포되면 서버가 **원문결손 점검을 스스로 한 번** 돌리는지 확인한다.
 *       (초보자용: "자동 반영으로 빠진 목(가·나·다)을 채운 원문이 서버에 올라오면, 사람이 「지금 점검」을
 *        누르지 않아도 원문결손 카드가 닫히는가"를 검사한다. 실제 law.go.kr 은 부르지 않고 가짜 점검으로 바꿔 끼운다.)
 * ============================================================================
 *
 * [왜 있나 — 2026-12-08 사장님 「진행」]
 * 자동 반영이 고친 수협법 시행령 카드가 PR 머지·배포 뒤에도 「다음 정기 점검에서 저절로 닫힙니다」로
 * 3일 차례를 기다렸다. 원문신선도는 2026-11-20 부터 배포 뒤 스스로 다시 본다(test_fresh_rescan_on_deploy.js).
 *
 * [무엇을 검사하나]
 *  ① raw 파일의 목 줄 수가 카드의 원본 목 수 이상이면 고른다 · 모자라면(아직 안 고침) 안 고른다
 *  ② 목 줄 세는 규칙이 mok_audit.py 의 MOK_LINE 과 같다(4칸 이상 들여쓰기 + 한글 한 자 + 점) — 들여쓰기 없는 「가.」는 안 센다
 *  ③ 고시 별표 카드·닫힌 카드·파일 없는 카드·원본 수가 없는 카드는 안 고른다 · 같은 id 여러 줄은 한 번만
 *  ④ 운영이 아니면 아무것도 안 한다(점검·푸시·보류 없음)
 *  ⑤ 고른 카드가 있으면 점검을 1회 돌리고, 닫힌 수·남은 수를 푸시한다 · 점검 동안 세션 깨우기를 붙들었다 푼다
 *  ⑥ 성공한 뒤에도·실패한 뒤에도 같은 카드로는 다시 안 돈다 · 실패해도 보류는 푼다
 *  ⑥-2 다른 점검이 먼저 잡아 「이미 진행 중」으로 돌아오면 기록하지 않는다(다음에 다시 돈다 · 독립 검토 하-1)
 *  ⑦ 고른 카드가 없으면 점검도 푸시도 없다
 *  ⑧ 기본 점검은 runMokAuditScan({quietResolved:true}) 로 부른다(「해소 N건 자동 정리」 푸시와 두 통 가지 않게)
 *  ⑨ server.js 배선 — 원문신선도 배포 뒤 점검 **다음에** 잇달아 부른다 · 새벽 점검은 세션 보류 전에 묶음 전체와 원문결손 waitIdle 을 기다린다
 *  ⑩ waitIdle() 은 도는 점검이 없으면 곧바로 끝난다
 *
 * [연계]
 * - services/mok_audit_scanner.js → fixedOnDisk() · rescanIfFixesDeployed() · waitIdle()
 * - knowledge/legal/_dashboard/loop/mok_audit.py → MOK_LINE(같은 규칙인지 ②에서 대조)
 * - server.js → app.listen 뒤 deployRescan 묶음 · runNariyaNightly
 * - scripts/refactor/verify_all.sh → SUITES 에 등록돼 있다
 * [로드 순서] 번들 없음(서버 스크립트). `node local_server/scripts/test_mok_rescan_on_deploy.js`
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const mok = require('../services/mok_audit_scanner.js');
const queues = require('../services/legal_admin_queues.js');

let pass = 0, fail = 0;
/** 한 가지를 확인하고 결과를 찍는다. @param {string} name @param {boolean} ok @param {string} [why] */
function check(name, ok, why) {
  if (ok) { pass++; console.log(`  ✅ ${name}`); }
  else { fail++; console.log(`  ❌ ${name}${why ? ' — ' + why : ''}`); }
}

/** 임시 지식 폴더에 파일을 쓴다. @param {string} root @param {string} rel @param {string} text */
function put(root, rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, 'utf8');
}

/** 시험용 큐 파일. @param {string} dir @param {object[]} rows @returns {string} */
function queue(dir, rows) {
  const f = path.join(dir, 'q.jsonl');
  fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  return f;
}

/** 목 줄 n개짜리 조문 본문. @param {number} n @returns {string} */
const moks = (n) => '제1조(목적) 본문\n  1. 호\n' + Array.from({ length: n }, (_, i) => `      ${'가나다라마바사아자차'[i]}. 목 ${i + 1}`).join('\n') + '\n';

const card = (id, file, api, extra) => Object.assign({ id, title: id, kind: '조문 목 누락', status: 'pending', api_count: api, raw_count: 0, files: [file] }, extra || {});

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mokrescan-'));
  const root = path.join(dir, 'legal');
  put(root, 'raw/05_a/수협법/시행령.txt', moks(3));
  put(root, 'raw/05_a/도선법/시행령.txt', moks(1));
  put(root, 'raw/05_a/평문법/법률.txt', '제1조 본문\n가. 들여쓰기 없음\n나. 들여쓰기 없음\n');
  put(root, 'raw/05_a/고시법/행정규칙/고시.txt', moks(5));

  const q = queue(dir, [
    card('m_fixed', 'raw/05_a/수협법/시행령.txt', 3),
    card('m_more', 'raw/05_a/수협법/시행령.txt', 2),           // 원본보다 많아도(다른 판) 고른다 — 점검이 판단한다
    card('m_short', 'raw/05_a/도선법/시행령.txt', 2),
    card('m_flat', 'raw/05_a/평문법/법률.txt', 2),
    card('a_annex', 'raw/05_a/고시법/행정규칙/고시.txt', 1, { kind: '고시 별표 수가 모자람' }),
    card('m_done', 'raw/05_a/수협법/시행령.txt', 3, { status: 'done' }),
    card('m_gone', 'raw/05_a/없는법/시행령.txt', 1),
    card('m_noapi', 'raw/05_a/수협법/시행령.txt', ''),
    card('m_fixed', 'raw/05_a/수협법/시행령.txt', 3),          // 같은 id 두 줄
  ]);
  const got = mok.fixedOnDisk(q, root);
  const has = (id) => got.includes(id);
  check('① 목 줄 수가 원본 목 수에 이르면 고른다', has('m_fixed'));
  check('① 원본 수를 넘어도 고른다', has('m_more'));
  check('① 아직 모자라면 안 고른다', !has('m_short'));
  check('② 들여쓰기 없는 「가.」 줄은 목으로 세지 않는다(mok_audit.py 와 같은 규칙)', !has('m_flat'));
  check('③ 고시 별표 카드는 안 고른다', !has('a_annex'));
  check('③ 닫힌 카드·파일 없는 카드·원본 수 없는 카드는 안 고른다', !has('m_done') && !has('m_gone') && !has('m_noapi'), JSON.stringify(got));
  check('③ 같은 id 여러 줄은 한 번만', got.filter((x) => x === 'm_fixed').length === 1, JSON.stringify(got));

  const py = fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'legal', '_dashboard', 'loop', 'mok_audit.py'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'services', 'mok_audit_scanner.js'), 'utf8');
  const pyRe = (py.match(/MOK_LINE = re\.compile\(r'([^']+)'\)/) || [])[1];
  const jsRe = (js.match(/const MOK_LINE = \/(.+)\/;/) || [])[1];
  check('② 목 줄 규칙이 mok_audit.py 의 MOK_LINE 과 글자까지 같다', !!pyRe && pyRe === jsRe, `py=${pyRe} js=${jsRe}`);

  // ④~⑦ rescanIfFixesDeployed — 가짜 점검·가짜 푸시로 바꿔 끼운다
  const stateFile = path.join(dir, 'rescan.json');
  let scans = 0; const pushes = []; const holds = [];
  const push = async (t, b, d) => { pushes.push({ t, b, d }); };
  const autorun = { setHold: (on) => { holds.push(on); } };
  const closeFixed = async () => { scans++; queues.updateJsonlById(q, 'm_fixed', { status: 'done', auto_resolved: true }); return { ok: true, resolved: 1 }; };

  let r = await mok.rescanIfFixesDeployed({ queueFile: q, root, stateFile, prod: false, scan: closeFixed, push, autorun });
  check('④ 운영이 아니면 점검도 푸시도 보류도 없다', !r.started && scans === 0 && pushes.length === 0 && holds.length === 0, JSON.stringify(r));

  r = await mok.rescanIfFixesDeployed({ queueFile: q, root, stateFile, prod: true, scan: closeFixed, push, autorun });
  check('⑤ 고른 카드가 있으면 점검을 1회 돌린다', r.started && r.ok && scans === 1, JSON.stringify(r));
  check('⑤ 닫힌 수·남은 수를 센다(m_fixed 닫힘 · m_more 남음)', r.closed === 1 && r.left === 1, JSON.stringify(r));
  check('⑤ 결과를 관리자 푸시로 알린다', pushes.length === 1 && /원문결손/.test(pushes[0].t) && /닫힘 1건/.test(pushes[0].b)
    && /아직 대기 1건/.test(pushes[0].b) && pushes[0].d.type === 'mok_audit_rescan' && !/나리야/.test(pushes[0].t + pushes[0].b), JSON.stringify(pushes));
  check('⑤ 점검 동안 세션 깨우기를 붙들었다가 푼다', JSON.stringify(holds) === '[true,false]', JSON.stringify(holds));

  r = await mok.rescanIfFixesDeployed({ queueFile: q, root, stateFile, prod: true, scan: closeFixed, push, autorun });
  check('⑥ 성공한 뒤에는 같은 카드로 다시 돌리지 않는다', !r.started && scans === 1 && pushes.length === 1, JSON.stringify(r));

  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'mokrescan3-'));
  const q3 = queue(d3, [card('y', 'raw/05_a/수협법/시행령.txt', 3)]);
  const s3 = path.join(d3, 's.json');
  const failScan = async () => { scans++; return { ok: false, error: '응답없음' }; };
  r = await mok.rescanIfFixesDeployed({ queueFile: q3, root, stateFile: s3, prod: true, scan: failScan, push, autorun });
  const r2 = await mok.rescanIfFixesDeployed({ queueFile: q3, root, stateFile: s3, prod: true, scan: failScan, push, autorun });
  check('⑥ 점검이 실패해도 기록해 같은 카드로 되풀이하지 않는다(실패 푸시는 점검기 몫)', r.started && r.ok === false && !r2.started && scans === 2 && pushes.length === 1,
    JSON.stringify([r, r2]));
  check('⑥ 실패해도 세션 깨우기 보류는 푼다', holds[holds.length - 1] === false, JSON.stringify(holds));

  // 다른 점검이 먼저 잡아 「이미 진행 중」으로 곧바로 돌아오면 기록하지 않는다 — 다음 켜질 때 다시 돈다(독립 검토 하-1)
  const d5 = fs.mkdtempSync(path.join(os.tmpdir(), 'mokrescan5-'));
  const q5 = queue(d5, [card('w', 'raw/05_a/수협법/시행령.txt', 3)]);
  const s5 = path.join(d5, 's.json');
  const busyScan = async () => { scans++; return { ok: false, busy: true, error: '점검이 이미 진행 중입니다.' }; };
  const p5 = pushes.length;
  r = await mok.rescanIfFixesDeployed({ queueFile: q5, root, stateFile: s5, prod: true, scan: busyScan, push, autorun });
  const r5 = await mok.rescanIfFixesDeployed({ queueFile: q5, root, stateFile: s5, prod: true, scan: closeFixed, push, autorun });
  check('⑥-2 「이미 진행 중」으로 돌아오면 기록하지 않아 다음에 다시 돈다', r.ok === false && r5.started === true && r5.ok === true,
    JSON.stringify([r, r5]));
  check('⑥-2 「이미 진행 중」이면 푸시하지 않는다', pushes.length === p5 + 1, `pushes ${p5}→${pushes.length}`);
  check('⑥-2 runMokAuditScan 의 「이미 진행 중」 반환에 busy:true 가 붙는다', (js.match(/ok: false, busy: true, checked: 0/g) || []).length === 2);

  const q2 = queue(fs.mkdtempSync(path.join(os.tmpdir(), 'mokrescan2-')), [card('x', 'raw/05_a/도선법/시행령.txt', 2)]);
  const before = pushes.length;
  r = await mok.rescanIfFixesDeployed({ queueFile: q2, root, stateFile: path.join(dir, 's2.json'), prod: true, scan: closeFixed, push, autorun });
  check('⑦ 고른 카드가 없으면 점검도 푸시도 없다', !r.started && pushes.length === before, JSON.stringify(r));

  check('⑧ 기본 점검은 runMokAuditScan({ quietResolved: true }) 로 부른다', /runMokAuditScan\(\{ quietResolved: true \}\)/.test(js));
  check('⑧ quietResolved 면 「해소 N건 자동 정리」 푸시를 보내지 않는다', /!fresh\.length && !reopened\.length && !o\.quietResolved/.test(js));

  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const iFresh = server.indexOf("admrul_fresh_scanner').rescanIfFixesDeployed()");
  const iMok = server.indexOf("mok_audit_scanner').rescanIfFixesDeployed()");
  check('⑨ server.js 가 켜질 때 원문신선도 다음에 원문결손 배포 뒤 점검을 잇달아 부른다', iFresh > 0 && iMok > iFresh
    && /deployRescan = require\('\.\/services\/admrul_fresh_scanner'\)\.rescanIfFixesDeployed\(\)[\s\S]{0,300}\.then\(\(\) => require\('\.\/services\/mok_audit_scanner'\)\.rescanIfFixesDeployed\(\)\)/.test(server),
    `fresh@${iFresh} mok@${iMok}`);
  const night = server.slice(server.indexOf('async function runNariyaNightly'));
  const iDep = night.indexOf('await deployRescan'), iMokWait = night.indexOf("mok_audit_scanner').waitIdle()"), iHold = night.indexOf('ar.setHold(true)');
  check('⑨ 새벽 점검은 세션 보류 전에 배포 뒤 점검 묶음과 원문결손 waitIdle 을 기다린다', iDep > 0 && iMokWait > 0 && iHold > iDep && iHold > iMokWait,
    `deployRescan@${iDep} mokWait@${iMokWait} setHold@${iHold}`);

  const t0 = Date.now();
  await mok.waitIdle();
  check('⑩ 도는 점검이 없으면 waitIdle() 은 곧바로 끝난다', Date.now() - t0 < 1000);

  console.log(`\n${fail ? '❌' : '✅'} test_mok_rescan_on_deploy — ${pass} PASS / ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('❌ test_mok_rescan_on_deploy 오류:', e); process.exit(1); });
