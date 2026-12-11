/**
 * test_admrul_fresh_plain_no.js — 원문신선도 카드의 「발령번호」가 검색 응답의 강조 조각 덩어리로 찍히지 않게 고정한다.
 *
 * [왜 있나] 2026-12-11 사용자 화면 — 「포항항 1종 항만배후단지관리규정」 카드에
 * 「발령번호 {'content': ['2026-', '69'], 'strong': {'content': '1', 'class': 'tbl_tx_type'}}」가 찍혔다.
 * 목록 검색(lawSearch admrul)이 검색어와 겹친 글자(「1」)를 `<strong>` 으로 감싸 보내 JSON 에서 조각으로 쪼개졌고,
 * admrul_fresh.py·admrul_fresh_pass2.py 가 그것을 `str()` 해 담았다. 실제 번호는 제2026-169호.
 *
 * [무엇을 고정하나 — 망 없이 돈다]
 *  N1 plain_text: 글자는 그대로 · None → '' · 조각 사이 강조 → 이어 붙임 · 여러 강조 · 순서를 모르는 꼴(강조가 끝에 올 수 있음) → ''
 *  N2 api_current 가 가짜 검색 응답(운영에서 받은 꼴 그대로)에서 no '2026-169' 를 돌려준다
 *  N3 두 스크립트에 `str(x.get('발령번호')` 꼴이 남아 있지 않다
 *
 * [연계] ← scripts/refactor/verify_all.sh SUITES
 *        → knowledge/legal/_dashboard/loop/admrul_fresh.py(plain_text·api_current) · admrul_fresh_pass2.py · client/js/ai-chat/ai_chat.js(카드 「발령번호」)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const LOOP = path.join(__dirname, '..', 'knowledge', 'legal', '_dashboard', 'loop');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log(`  ✅ ${name}`); } else { fail++; console.log(`  ❌ ${name}`); if (extra !== undefined) console.log('     ', String(extra).slice(0, 600)); }
}

const PY = String.raw`
import sys, json, io
sys.path.insert(0, sys.argv[1])
import admrul_fresh as a
out = {}
out['n1'] = [a.plain_text('2026-169'), a.plain_text(None), a.plain_text({'content': ['2026-', '69'], 'strong': {'content': '1', 'class': 'tbl_tx_type'}}),
             a.plain_text({'content': ['a', 'b', 'c'], 'strong': [{'content': '1'}, {'content': '2'}]}), a.plain_text({'content': '69', 'strong': {'content': '1'}}),
             a.plain_text({'content': ['2026-', '69']})]
body = json.dumps({'AdmRulSearch': {'admrul': {'행정규칙명': '포항항 1종 항만배후단지관리규정', '행정규칙일련번호': '2100000289368', '발령일자': '20261207',
        '현행연혁구분': '현행', '발령번호': {'content': ['2026-', '69'], 'strong': {'content': '1', 'class': 'tbl_tx_type'}}}}}, ensure_ascii=False).encode('utf-8')
class R(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *e): return False
a.urllib.request.urlopen = lambda *k, **kw: R(body)
cur = a.api_current('포항항 1종 항만배후단지관리규정')[0]
out['n2'] = cur and cur.get('no')
print(json.dumps(out, ensure_ascii=False))
`;
const r = spawnSync('python3', ['-c', PY, LOOP], { encoding: 'utf8' });
let o = null; try { o = JSON.parse(r.stdout.trim().split('\n').pop()); } catch (_) { /* 아래에서 실패로 */ }
ok('파이썬 실행', !!o, r.stderr || r.stdout);
if (o) {
  ok('N1 plain_text 다섯 꼴', JSON.stringify(o.n1) === JSON.stringify(['2026-169', '', '2026-169', 'a1b2c', '', '']), JSON.stringify(o.n1));
  ok('N2 api_current 발령번호 = 2026-169', o.n2 === '2026-169', o.n2);
}
for (const f of ['admrul_fresh.py', 'admrul_fresh_pass2.py']) {
  const src = fs.readFileSync(path.join(LOOP, f), 'utf8');
  ok(`N3 ${f} — 발령번호를 str() 로 담지 않음`, !/str\(\w+\.get\('발령번호'\)/.test(src) && /plain_text\(\w+\.get\('발령번호'\)\)/.test(src));
}
console.log(`\n결과: ${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
