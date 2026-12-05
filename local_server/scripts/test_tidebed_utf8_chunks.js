/**
 * 파일명: local_server/scripts/test_tidebed_utf8_chunks.js
 * 역할  : TideBED 응답을 조각으로 받을 때 한글(기준항 이름)이 깨지지 않는지 본다.
 *         (초보자용: 「목포」가 「목��」로 깨지면 앵커 재료 배우기가 거부돼 새벽 TideBED 호출을 못 줄인다 — 2026-12-05 운영 재료 0곳의 원인)
 * [연계] → local_server/services/tide_collector.js fetchTideBedPage(response.setEncoding('utf8'))
 *        ← scripts/refactor/verify_all.sh SUITES
 * [실행] node local_server/scripts/test_tidebed_utf8_chunks.js
 */
'use strict';
const fs = require('fs'), path = require('path'), { PassThrough } = require('stream');
let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) { pass++; console.log('✅', name); } else { fail++; console.error('❌', name, info || ''); } };
const src = fs.readFileSync(path.join(__dirname, '../services/tide_collector.js'), 'utf8');
const m = /response\.setEncoding\('utf8'\);[\s\S]{0,200}response\.on\('data', chunk => data \+= chunk\)/.test(src);
check('fetchTideBedPage 가 조각을 잇기 전에 setEncoding(utf8) 을 건다', m);
// 같은 방식이 실제로 경계를 지키는지 — 「목포」를 바이트 중간에서 자른 두 조각
const body = Buffer.from(JSON.stringify({ obsvtrNm: '목포' }), 'utf8');
const cut = body.indexOf(Buffer.from('포', 'utf8')) + 1;
const read = (enc) => new Promise((res) => {
    const s = new PassThrough(); let data = '';
    if (enc) s.setEncoding('utf8');
    s.on('data', c => data += c); s.on('end', () => res(data));
    s.write(body.slice(0, cut)); s.end(body.slice(cut));
});
(async () => {
    check('setEncoding 없이 잇는 옛 방식은 깨진다(재현)', JSON.parse(await read(false)).obsvtrNm !== '목포');
    check('setEncoding 을 건 방식은 「목포」 그대로', JSON.parse(await read(true)).obsvtrNm === '목포');
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
