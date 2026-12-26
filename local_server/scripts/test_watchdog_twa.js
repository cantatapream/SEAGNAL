/**
 * 역할: 관리자 앱 설치 파일(APK)을 이루는 파일들이 **서로 맞는지** 확인한다 — 안드로이드 프로젝트(watchdog/twa/) ·
 *       감시자가 내주는 지문 글(watchdog/public/.well-known/assetlinks.json) · 만들어 올리는 작업(.github/workflows/watchdog-apk.yml).
 *       이 셋이 어긋나면 빌드는 되는데 **앱 위에 주소창이 붙거나**(지문·꾸러미 이름 불일치), 엉뚱한 주소가 열린다.
 *       실제 빌드는 하지 않는다(안드로이드 도구가 필요하다 — 그것은 워크플로가 만든 파일에서 다시 본다).
 *       네트워크·시각을 쓰지 않는다. 서명 열쇠를 여는 데 openssl 을 쓴다 — 없으면 통과가 아니라 실패로 알린다.
 * [연계] watchdog/twa/build.gradle · src/main/AndroidManifest.xml · src/main/res/** · debug.keystore
 *        · watchdog/public/.well-known/assetlinks.json · watchdog/public/icon-512.png · watchdog/README.md
 *        · fly.toml(WATCHDOG_URL — 서버가 아는 감시자 주소) · watchdog/wrangler.toml(name)
 *        · .github/workflows/watchdog-apk.yml(빌드 전에 이 검사를 먼저 돌린다) · scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 시험 스크립트 — node local_server/scripts/test_watchdog_twa.js
 */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), TWA = path.join(ROOT, 'watchdog', 'twa'), RES = path.join(TWA, 'src', 'main', 'res');
/** 저장소 맨 위에서 본 경로의 글을 읽는다. 예: read('fly.toml') [연계] ← 아래 검사 전부 */
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
/** 정규식의 첫 묶음을 돌려준다(없으면 ''). 예: pick("a 'b'", /'(.*)'/) → 'b' [연계] ← 아래 검사 전부 */
const pick = (text, re) => (text.match(re) || [])[1] || '';
/** 주석 줄(#)을 뺀 워크플로 글. 설명 글에 적힌 낱말을 설정으로 잘못 세지 않으려고. [연계] ← 워크플로 검사 */
const uncomment = (yml) => yml.split('\n').filter((l) => !l.trim().startsWith('#')).map((l) => l.replace(/\s+#\s.*$/, '')).join('\n');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('✅ ' + name); } catch (e) { fail++; console.log('❌ ' + name + ' — ' + (e.stack || e.message).split('\n').slice(0, 3).join(' | ')); } }

const gradle = read('watchdog', 'twa', 'build.gradle'), manifest = read('watchdog', 'twa', 'src', 'main', 'AndroidManifest.xml');
const strings = read('watchdog', 'twa', 'src', 'main', 'res', 'values', 'strings.xml');
const links = JSON.parse(read('watchdog', 'public', '.well-known', 'assetlinks.json'));
const workflow = uncomment(read('.github', 'workflows', 'watchdog-apk.yml'));
const str = (name) => pick(strings, new RegExp(`<string name="${name}">([\\s\\S]*?)</string>`)).trim();

test('감시자가 내주는 글(assetlinks.json)은 앱 하나만, 「주소 열기」 한 가지만 믿는다', () => {
    assert.equal(links.length, 1);
    assert.deepEqual(links[0].relation, ['delegate_permission/common.handle_all_urls']);   // 로그인 정보 넘기기(get_login_creds) 같은 것은 넣지 않는다 — 서명 열쇠가 공개돼 있다
    assert.equal(links[0].target.namespace, 'android_app');
    assert.equal(links[0].target.sha256_cert_fingerprints.length, 1);
    assert.match(links[0].target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
});

test('꾸러미 이름이 세 곳에서 같다 — build.gradle 의 applicationId · namespace · assetlinks.json', () => {
    const id = pick(gradle, /applicationId '([^']+)'/);
    assert.ok(id, 'build.gradle 에서 applicationId 를 못 읽었다');
    assert.equal(pick(gradle, /namespace '([^']+)'/), id);
    assert.equal(links[0].target.package_name, id);
    assert.notEqual(id, 'com.seagnal.app', '사용자 앱과 같은 이름이면 서로 덮어쓴다');
});

test('저장소의 서명 열쇠가 build.gradle 에 적힌 비밀번호·별칭으로 열리고, 그 지문이 assetlinks.json 과 같다', () => {
    const file = pick(gradle, /storeFile file\('([^']+)'\)/), pw = pick(gradle, /storePassword '([^']+)'/), alias = pick(gradle, /keyAlias '([^']+)'/);
    assert.ok(file && pw && alias, 'build.gradle 에서 서명 설정을 못 읽었다');
    assert.equal(pick(gradle, /keyPassword '([^']+)'/), pw);   // PKCS12 는 열쇠 비밀번호가 보관함 비밀번호와 같다
    let out;
    try { out = execFileSync('openssl', ['pkcs12', '-in', path.join(TWA, file), '-nokeys', '-passin', 'pass:' + pw], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { assert.fail('서명 열쇠를 열지 못했다(openssl 이 없거나 비밀번호가 다르다) — 지문을 확인하지 못했으므로 통과가 아니다: ' + String(e.message).split('\n')[0]); }
    const certs = out.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
    assert.equal(certs.length, 1, '열쇠 파일 안의 인증서가 1개가 아니다');
    assert.ok(out.includes('friendlyName: ' + alias), '열쇠 파일 안에 그 별칭이 없다');
    assert.equal(new crypto.X509Certificate(certs[0]).fingerprint256, links[0].target.sha256_cert_fingerprints[0]);
});

test('앱이 여는 주소가 한 곳을 가리킨다 — 여는 주소 · 받는 주소(host) · 앱→사이트 선언 · 서버가 아는 감시자 주소(fly.toml)', () => {
    const launch = new URL(str('launch_url')), site = JSON.parse(str('asset_statements').replace(/\\"/g, '"'));
    assert.equal(launch.protocol, 'https:'); assert.equal(launch.pathname, '/');
    assert.equal(str('host_name'), launch.host);
    assert.equal(site.length, 1);
    assert.deepEqual(site[0].relation, links[0].relation);
    assert.equal(site[0].target.namespace, 'web'); assert.equal(site[0].target.site, launch.origin);
    const known = pick(read('fly.toml'), /WATCHDOG_URL\s*=\s*'([^']+)'/);
    assert.ok(known, 'fly.toml 에서 WATCHDOG_URL 을 못 읽었다');
    assert.equal(new URL(known).origin, launch.origin);
    assert.equal(launch.host.split('.')[0], pick(read('watchdog', 'wrangler.toml'), /^name = "([^"]+)"/m));
});

// ManageDataLauncherActivity 는 쓰지 않아도 선언이 꼭 있어야 한다 — 라이브러리 2.8.0 이 켤 때마다 이 부품의 설정을 바꾸는데, 선언이 없으면 예외로 앱이 죽는다(2026-12-15 실제로 죽었다)
test('매니페스트가 라이브러리 부품 다섯을 쓰고(첫 화면은 크롬으로 띄우게 물려받은 우리 파일 · ★ManageDataLauncherActivity 가 빠지면 켜자마자 죽는다), 여는 주소·받는 주소를 strings.xml 에서 읽는다', () => {
    for (const part of ['FocusActivity', 'NotificationPermissionRequestActivity', 'DelegationService', 'ManageDataLauncherActivity']) assert.ok(manifest.includes(`android:name="com.google.androidbrowserhelper.trusted.${part}"`), part + ' 가 없다');
    // 첫 화면은 라이브러리의 LauncherActivity 를 물려받은 우리 파일이다 — 띄울 브라우저를 크롬으로 정한다(삼성 인터넷이 띄우면 알림이 안 떴다, 2026-12-15 사용자 휴대폰 기록)
    const launcher = read('watchdog', 'twa', 'src', 'main', 'java', 'com', 'seagnal', 'admin', 'ChromeLauncherActivity.java');
    assert.ok(manifest.includes('android:name=".ChromeLauncherActivity"'), '첫 화면 선언이 없다');
    assert.match(launcher, /^package com\.seagnal\.admin;/m); assert.match(launcher, /class ChromeLauncherActivity extends LauncherActivity/);
    assert.match(launcher, /new TwaLauncher\(this, CHROME\) : super\.createTwaLauncher\(\)/, '크롬이 없을 때 라이브러리가 고르는 브라우저로 돌아가야 한다');
    // 안드로이드 11 이상: <queries> 에 크롬이 없으면 깔려 있어도 「없다」로 보여 늘 기본 브라우저로 뜬다(고친 것이 조용히 안 먹는다)
    const chrome = pick(launcher, /CHROME = "([^"]+)"/); assert.equal(chrome, 'com.android.chrome');
    assert.match(manifest, new RegExp(`<queries>\\s*<package android:name="${chrome.replace(/\./g, '\\.')}" />\\s*</queries>`));
    assert.ok(manifest.includes('android.permission.POST_NOTIFICATIONS'));
    assert.match(manifest, /trusted\.DEFAULT_URL"\s+android:value="@string\/launch_url"/);
    assert.match(manifest, /android:host="@string\/host_name"/);
    assert.match(manifest, /trusted\.TRUSTED_WEB_ACTIVITY_SERVICE"/);
    assert.ok(!/<manifest[^>]*\spackage=/.test(manifest), '꾸러미 이름은 build.gradle 의 namespace 한 곳에만 적는다');
    assert.match(gradle, /androidbrowserhelper:androidbrowserhelper:\d+\.\d+\.\d+'/);   // 판을 못 박는다(「그날의 최신판」 금지)
});

test('매니페스트와 리소스가 가리키는 이름(@string · @color · @mipmap · @drawable)이 전부 실제로 있다', () => {
    const have = new Set(), xmls = [manifest];
    for (const dir of fs.readdirSync(RES)) for (const f of fs.readdirSync(path.join(RES, dir))) {
        const kind = dir.split('-')[0], text = f.endsWith('.xml') ? fs.readFileSync(path.join(RES, dir, f), 'utf8') : '';
        if (text) xmls.push(text);
        if (kind === 'values') for (const m of text.matchAll(/<(string|color)\s+name="([^"]+)"/g)) have.add(`${m[1]}/${m[2]}`);
        else have.add(`${kind}/${f.replace(/\.[^.]+$/, '')}`);
    }
    const used = new Set(xmls.flatMap((x) => [...x.replace(/<!--[\s\S]*?-->/g, '').matchAll(/"@(string|color|mipmap|drawable)\/([A-Za-z0-9_]+)"/g)].map((m) => `${m[1]}/${m[2]}`)));
    assert.ok(used.size >= 8, '가리키는 이름을 거의 못 읽었다(검사가 아무것도 안 본 것이다): ' + used.size);
    assert.deepEqual([...used].filter((u) => !have.has(u)), []);
});

test('앱 아이콘이 감시 화면의 아이콘과 같은 파일이고, 알림용 작은 그림은 PNG 이며 웹 알림의 상태표시줄 그림과 같다', () => {
    assert.ok(fs.readFileSync(path.join(RES, 'mipmap-xxxhdpi', 'ic_maskable.png')).equals(fs.readFileSync(path.join(ROOT, 'watchdog', 'public', 'icon-512.png'))), 'watchdog/public/icon-512.png 을 바꿨으면 ic_maskable.png 에도 복사한다');
    const small = pick(manifest, /trusted\.SMALL_ICON"\s+android:resource="@drawable\/([A-Za-z0-9_]+)"/);
    assert.ok(small, '알림용 작은 그림 지정이 없다');
    const png = fs.readdirSync(RES).filter((d) => d.startsWith('drawable')).flatMap((d) => fs.readdirSync(path.join(RES, d)).map((f) => path.join(RES, d, f))).filter((f) => path.basename(f) === small + '.png');
    assert.equal(png.length, 1, '브라우저가 비트맵으로 읽어 가므로 벡터(xml)가 아니라 PNG 여야 한다');
    assert.equal(fs.readFileSync(png[0]).subarray(1, 4).toString('latin1'), 'PNG');
    // 웹 알림이 실어 보내는 상태표시줄 그림(sw.js 의 badge)도 같은 그림이어야 한다 — 바탕이 꽉 찬 앱 아이콘을 주면 상태표시줄에 하얀 네모로 뜬다(2026-12-15 23:54 사용자 화면)
    const sw = read('watchdog', 'public', 'sw.js'), badge = pick(sw, /const BADGE = '\/([^']+)'/);
    assert.ok(badge && !/badge: '\/icon-/.test(sw) && (sw.match(/badge: BADGE/g) || []).length === 2, '알림 두 곳 모두 BADGE 를 써야 한다');
    assert.ok(fs.readFileSync(path.join(ROOT, 'watchdog', 'public', badge)).equals(fs.readFileSync(png[0])), 'ic_notification.png 을 바꿨으면 watchdog/public 의 badge 그림에도 복사한다');
});

test('★앱 아이콘에 단색 그림이 있다 — 없으면 알림이 2개 이상 묶일 때 상태표시줄에 「네모가 겹친」 기본 그림이 뜬다', () => {
    // 안드로이드 GroupHelper: 묶음 그림 = 알림 그림이 모두 같으면 그것, 아니면 앱 아이콘의 단색 그림, 그것도 없으면 기본 그림.
    // 크롬이 넘기는 알림 그림은 비트맵이라 「같다」로 치지 않는다(Icon.sameAs 는 비트맵을 같은 물건인지로만 본다) → 늘 단색 그림 길.
    const icon = fs.readFileSync(path.join(RES, 'mipmap-anydpi-v26', 'ic_launcher.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const mono = pick(icon, /<monochrome\s+android:drawable="@drawable\/([A-Za-z0-9_]+)"/);
    assert.ok(mono, 'ic_launcher.xml 에 <monochrome> 이 없다');
    const xml = fs.readFileSync(path.join(RES, 'drawable', mono + '.xml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    assert.match(xml, /<vector[\s\S]*android:viewportWidth="108"[\s\S]*android:viewportHeight="108"/);
    assert.ok(!/fillColor/.test(xml), '면을 칠하면 하얀 덩어리가 된다 — 선만 그린다');
    // 선의 모든 점이 가운데 54 칸(27~81) 안에 있어야 묶음 그림에서 잘리지 않는다
    const nums = pick(xml, /android:pathData="([^"]+)"/).match(/-?\d+(\.\d+)?/g).map(Number);
    assert.ok(nums.length >= 6 && nums.every((n) => n >= 29 && n <= 79), '선이 가운데 밖으로 나갔다: ' + nums);
});

test('만드는 작업이 이 프로젝트를 빌드하고, 금고 값 없이 돌고, 안내서의 받는 주소와 같은 곳에 올린다', () => {
    assert.match(workflow, /sh android\/gradlew -p watchdog\/twa assembleDebug/);
    for (const p of ["'watchdog/twa/**'", "'watchdog/public/.well-known/assetlinks.json'", "'.github/workflows/watchdog-apk.yml'"]) assert.ok(workflow.includes('- ' + p), 'paths 에 ' + p + ' 가 없다');
    assert.ok(!/secrets\./.test(workflow), '이 작업은 작업 가지에서도 돈다 — 운영 열쇠를 들려 주지 않는다');
    assert.match(workflow, /node local_server\/scripts\/test_watchdog_twa\.js/);
    const tag = pick(workflow, /RELEASE_TAG:\s*(\S+)/), name = pick(workflow, /APK_NAME:\s*(\S+)/);
    assert.ok(tag && name, '워크플로에서 릴리스 이름을 못 읽었다');
    assert.ok(read('watchdog', 'README.md').includes(`https://github.com/cantatapream/SEAGNAL/releases/download/${tag}/${name}`), 'README 의 받는 주소가 워크플로와 다르다');
});

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
