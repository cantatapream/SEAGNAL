#!/usr/bin/env node
/**
 * ============================================================================
 * 파일명: scripts/build_sw_manifest.js
 * 역할: 앱 파일마다 「내용 지문(해시)」을 뽑아 목록(client/sw_manifest.json)으로 적는다.
 *       (초보자용: 배포 때 휴대폰이 "지난번과 내용이 달라진 파일"만 골라 다시 받게 하는 대조표)
 * ----------------------------------------------------------------------------
 * [사용자 확정 2026-12-05 — 원문]
 *  「갑자기 처음 앱을 시작할 때 로딩에 관한 속도가 느려졌는데」 · 「바뀐 파일만 받도록 검토해줘」 ·
 *  「다시 한번 더 검토해보고 진행해줘.」
 * [왜] 종전에는 배포마다 서비스워커가 휴대폰 캐시를 통째로 지워, 배포 뒤 실행마다 약 4MB 를 다시 받았다.
 *      이 목록이 있으면 sw.js 가 지난 배포의 목록과 견줘 **해시가 달라진 경로만** 지운다.
 * [목록 꼴] { "version": "<sw.js 의 CACHE_VERSION>", "files": { "/style.css": "<sha1 앞 16자>", … } }
 *  - 경로는 브라우저가 부르는 주소(쿼리 없음). client/ 아래 파일은 '/상대경로'.
 *  - client/assets 는 서버가 뿌리('/')에도 얹어 두므로(server.js `app.use(_assetsGzip.handler)`) '/vendor/…' 같은
 *    별칭 주소도 함께 적는다(뿌리에 같은 이름 파일이 있으면 그쪽이 먼저 응답하므로 덮지 않는다).
 *  - 서버가 따로 내주는 두 파일(/services/typhoon_radius.js · typhoon_message.js)도 적는다.
 *  - 뺀 것: tide_data/(sw.js 가 캐시하지 않는다) · 미리 눌러 둔 *.gz·*.br · 이 목록 자신.
 *  - 목록에 없는 주소는 sw.js 가 「바뀐 것」으로 보고 지운다(안전한 쪽).
 * [version] sw.js 의 CACHE_VERSION 과 같아야 sw.js 가 이 목록을 믿는다 — 그래서 bump_cache_version.js **다음에** 돌린다.
 * [연계]
 *  - 나를 부르는 곳: Dockerfile (`RUN node local_server/scripts/build_sw_manifest.js`)
 *  - 읽는 곳: client/sw.js (fetchManifest · dropChangedEntries)
 *  - 시험: local_server/scripts/test_sw_cache_keep.js
 * [로드 순서] 빌드 때 한 번 도는 스크립트(서버 실행 중에는 안 돈다). require 하면 buildManifest 만 내준다.
 * ============================================================================
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** 파일 내용의 sha1 앞 16자. 예: hashFile('client/style.css') → '3f2a9c0e11b2d4a7' */
function hashFile(file) {
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 16);
}

/** dir 아래 모든 파일의 상대경로('/' 구분). 예: walk('client') → ['index2.html', 'js/core/app.js', …] */
function walk(dir, rel, out) {
    rel = rel || ''; out = out || [];
    for (const ent of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = rel ? rel + '/' + ent.name : ent.name;
        if (ent.isDirectory()) walk(dir, r, out);
        else if (ent.isFile()) out.push(r);
    }
    return out;
}

/**
 * 해시 목록을 만든다.
 * 예: buildManifest('client', 'local_server/services', '20261205-085702')
 *     → { version: '20261205-085702', files: { '/style.css': '3f2a…', '/vendor/ol/ol.js': 'c56e…', … } }
 * [연계] → client/sw.js dropChangedEntries 가 지난 목록과 견준다
 * @param {string} clientDir - 정적 뿌리(client/) @param {string} servicesDir - /services/typhoon_*.js 가 있는 곳
 * @param {string} version - sw.js 의 CACHE_VERSION
 * @returns {{version:string, files:Object<string,string>}}
 */
function buildManifest(clientDir, servicesDir, version) {
    const files = {};
    const rels = walk(clientDir).filter(r =>
        !r.startsWith('tide_data/') && !/\.(gz|br)$/i.test(r) && r !== 'sw_manifest.json');
    for (const r of rels) files['/' + r] = hashFile(path.join(clientDir, r));
    // client/assets 는 뿌리에도 얹혀 있다 — 별칭 주소(뿌리 파일이 먼저 응답하므로 있으면 덮지 않는다)
    for (const r of rels) {
        if (!r.startsWith('assets/')) continue;
        const alias = '/' + r.slice('assets/'.length);
        if (files[alias] === undefined) files[alias] = files['/' + r];
    }
    for (const name of ['typhoon_radius.js', 'typhoon_message.js']) {
        const f = path.join(servicesDir, name);
        if (fs.existsSync(f)) files['/services/' + name] = hashFile(f);
    }
    return { version: version, files: files };
}

function main() {
    const root = path.join(__dirname, '..', '..');
    const clientDir = path.join(root, 'client');
    const sw = fs.readFileSync(path.join(clientDir, 'sw.js'), 'utf8');
    const m = /const CACHE_VERSION = '([^']+)'/.exec(sw);
    if (!m) { console.error('[build_sw_manifest] ❌ sw.js 에서 CACHE_VERSION 을 못 찾음'); process.exit(1); }
    const manifest = buildManifest(clientDir, path.join(root, 'local_server', 'services'), m[1]);
    fs.writeFileSync(path.join(clientDir, 'sw_manifest.json'), JSON.stringify(manifest));
    console.log(`[build_sw_manifest] ✅ 버전 ${m[1]} · 파일 ${Object.keys(manifest.files).length}개 → client/sw_manifest.json`);
}

if (require.main === module) main();
module.exports = { buildManifest, hashFile };
