/**
 * ============================================================================
 * 파일명: local_server/scripts/test_admin_chat.js
 * 역할  : 「관리자와 대화」(routes/admin_chat.js) 서버가 정한 대로 도는지 본다 (2026-12-08 신설).
 *         ① 옛 제보 이관(원본 보존·한 번만·읽음/종료 판정) ② 주고받기·읽음 번호 ③ 사진 100KB·3장 ④ 차단·도배·글자 수
 *         ⑤ 종료 뒤 다시 열림 ⑥ 관리자 주소 열쇠 ⑦ 사진 주소 ⑧ 사진 30일 정리(글은 보관) ⑨ 화면 연결(관리자 래퍼·푸시 주소·팝업 제거)
 *         ⑩ 댓글 목록 기기 번호 없음 ⑪ 기기 비밀 열쇠(X-Chat-Secret — 없으면 400 · 다른 열쇠 403 · 옮겨 온 방은 처음 연 기기가 주인)
 *         ⑫ 관리자 푸시 도배 막기(읽은 뒤 첫 메시지만) ⑬ 대화방 삭제(글·사진·열쇠 · 관리자만 · 사용자 화면이 비운다)
 *         ⑭ 화면 모양(사용자 창 키보드 맞춤 · 관리자 머리줄 줄바꿈) ⑮ 보낸 곳(앱·모바일 웹·PC 웹)
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 보는 파일 : local_server/routes/admin_chat.js · routes/report.js(getActiveReportBlock) · services/admin_auth.js(vm 으로 따로 돌림)
 *                client/js/admin/admin.js(fetch 래퍼) · client/js/engagement/report_user.js · client/capacitor-plugins.js
 *  - 나를 부르는 곳 : scripts/refactor/verify_all.sh SUITES
 * [로드 순서] 독립 검사 — 자료 폴더는 임시 폴더, 외부 호출 없음(Firebase 미초기화라 푸시는 0건으로 끝난다).
 * [실행] node local_server/scripts/test_admin_chat.js
 * ============================================================================
 */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), assert = require('assert'), { createRequire } = require('module');
const root = path.join(__dirname, '../..'), express = require(path.join(root, 'local_server/node_modules/express'));
let pass = 0, fail = 0;
/** 사례 하나. 실패도 모두 찍고 끝에 요약. @param {string} name @param {function} fn @returns {Promise<void>} [연계] ← 아래 사례 */
async function check(name, fn) { try { await fn(); console.log('✅', name); pass++; } catch (e) { console.error('❌', name, e && e.message); fail++; } }

(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-chat-'));
    let server;
    try {
        // 관리자 인증 — test_report_admin_guard 와 같은 방식(실제 열쇠 파일·타이머를 건드리지 않는다)
        const authFile = path.join(root, 'local_server/services/admin_auth.js'), authMod = { exports: {} };
        vm.runInNewContext(fs.readFileSync(authFile, 'utf8'), { module: authMod, exports: authMod.exports, require: createRequire(authFile), __dirname: path.join(tmp, 'auth', 'services'), __filename: authFile,
            process: { env: { ADMIN_PASSWORD: 'test-only-password' } }, console: { log() {}, warn() {}, error() {} }, Buffer, Date, setInterval: () => ({ unref() {} }), clearInterval() {} }, { filename: authFile });
        fs.mkdirSync(path.join(tmp, 'auth', 'data'), { recursive: true });
        const auth = authMod.exports;
        require.cache[require.resolve(authFile)] = { id: authFile, filename: authFile, loaded: true, exports: auth };
        // 푸시는 보내지 않는다(관리자 푸시 서비스 자리를 빈 함수로)
        const apFile = require.resolve(path.join(root, 'local_server/services/admin_push'));
        const adminPushes = []; let pushResult = { sent: 1, failed: 0 };   // ⑫ 가 「못 보냄」(sent 0)·예외로 바꿔 본다
        // 문의는 sendAdminPushReached 를 쓴다(관리자 앱 4-27) — 가짜는 진짜와 같은 규칙으로 delivered 를 만든다: 평소 앱 1대 이상 또는 관리자 앱으로 닿음(app true)
        const fakeReached = async (t, b, d) => { adminPushes.push([t, b, d]); if (pushResult instanceof Error) throw pushResult; return { ...pushResult, delivered: pushResult.sent > 0 || pushResult.app === true }; };
        require.cache[apFile] = { id: apFile, filename: apFile, loaded: true, exports: { sendAdminPush: fakeReached, sendAdminPushReached: fakeReached } };
        // 자료 폴더만 임시 폴더로
        const cfgPath = require.resolve(path.join(root, 'local_server/config/server_config'));
        const realCfg = require(cfgPath); const upDir = path.join(tmp, 'uploads'); fs.mkdirSync(path.join(upDir, 'reports'), { recursive: true });
        const rFile = path.join(tmp, 'reports.json'), bFile = path.join(tmp, 'blocks.json'), sFile = path.join(tmp, 'subscriptions.json');
        require.cache[cfgPath].exports = Object.assign({}, realCfg, { DATA_DIR: tmp, UPLOAD_DIR: upDir, FILES: Object.assign({}, realCfg.FILES, { REPORTS: rFile, BLOCKS: bFile, SUBSCRIPTIONS: sFile }) });
        fs.writeFileSync(path.join(upDir, 'reports', '111_a.jpg'), 'IMG-A');
        const oldReports = [
            // dev-A: 답변 끝, 사용자는 답변을 아직 안 봄 → 진행은 종료, 사용자 안 읽음 1
            { id: 'r1', deviceId: 'dev-A', nickname: '은빛전갱이', category: '오류 제보', title: '물때', content: '안 넘어가요', attachments: ['111_a.jpg', 'missing.jpg'], status: '답변완료', isRead: true,
                createdAt: '2026-12-01T10:00:00.000+09:00', answer: '고쳤어요', answeredAt: '2026-12-01T11:00:00.000+09:00', answerRead: false, answerAttachments: [] },
            // dev-B: 관리자가 아직 안 연 접수 → 진행 중, 관리자 안 읽음 1
            { id: 'r2', deviceId: 'dev-B', category: '기능 건의', title: '건의', content: '지도', attachments: [], status: '접수', isRead: false, createdAt: '2026-12-02T09:00:00.000+09:00' },
            // dev-A 두 번째: 추가 의견까지 오갔음(시각순으로 섞여야 한다)
            { id: 'r3', deviceId: 'dev-A', category: '기타 문의', title: '질문', content: '알림', attachments: [], status: '답변완료', isRead: true, createdAt: '2026-11-30T08:00:00.000+09:00',
                answer: '설정에서요', answeredAt: '2026-11-30T09:00:00.000+09:00', answerRead: true, userComment: '고마워요', userCommentAt: '2026-11-30T10:00:00.000+09:00',
                additionalAnswer: '네', additionalAnsweredAt: '2026-11-30T11:00:00.000+09:00', additionalAnswerRead: true }
        ];
        fs.writeFileSync(rFile, JSON.stringify(oldReports, null, 2));
        const rBefore = fs.readFileSync(rFile, 'utf8');
        fs.writeFileSync(bFile, JSON.stringify({ reportBlocks: [{ deviceId: 'dev-X', reason: '도배', duration: 'permanent', until: 'permanent' }], tideBlocks: [],
            appBlocks: [{ deviceId: 'dev-Y', reason: '욕설', duration: '7d', until: '2099-01-01T00:00:00+09:00' }] }, null, 2));
        fs.writeFileSync(sFile, '[]');

        const chat = require(path.join(root, 'local_server/routes/admin_chat'));   // 여기서 이관이 한 번 돈다
        const roomFile = (dev) => path.join(tmp, 'admin_chat', 'rooms', chat.roomKey(dev) + '.json');
        const readRoom = (dev) => JSON.parse(fs.readFileSync(roomFile(dev), 'utf8'));

        await check('① 이관: 기기별 대화방·시각순·주제·사진 복사·원본 보존·한 번만', () => {
            const a = readRoom('dev-A');
            assert.deepStrictEqual(a.messages.map((m) => m.from + ':' + m.text), ['user:질문\n\n알림', 'admin:설정에서요', 'user:고마워요', 'admin:네', 'user:물때\n\n안 넘어가요', 'admin:고쳤어요']);
            assert.equal(a.messages[0].topic, '기타 문의'); assert.equal(a.messages[4].topic, '오류 제보');
            assert.equal(a.messages[4].images.length, 1, '없는 사진은 건너뛴다');
            assert.equal(fs.readFileSync(path.join(upDir, 'admin_chat', a.messages[4].images[0]), 'utf8'), 'IMG-A');
            assert.ok(fs.existsSync(path.join(upDir, 'reports', '111_a.jpg')), '옛 사진은 남는다');
            assert.equal(a.nickname, '은빛전갱이');
            assert.equal(fs.readFileSync(rFile, 'utf8'), rBefore, 'reports.json 은 그대로');
            assert.equal(chat.migrateReportsOnce(), null, '두 번째는 하지 않는다');
        });
        await check('① 이관: 읽음·종료 판정 — 안 본 답변은 사용자 안 읽음, 안 연 제보는 관리자 안 읽음', () => {
            const a = readRoom('dev-A'), b = readRoom('dev-B');
            assert.equal(a.status, 'closed'); assert.equal(a.userReadSeq, 5, '6번(고쳤어요)부터 안 읽음'); assert.equal(a.adminReadSeq, 6);
            assert.equal(b.status, 'open'); assert.equal(b.adminReadSeq, 0); assert.equal(b.userReadSeq, 1);
        });

        const app = express(); app.use(express.json());
        app.use(require(path.join(root, 'local_server/routes/report'))); app.use(chat);
        server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
        const base = 'http://127.0.0.1:' + server.address().port;
        const token = auth.issueToken('test-only-password', false).token;
        const H = { 'X-Admin-Token': token };
        // 사용자 주소는 기기마다 늘 같은 비밀 열쇠를 붙인다(화면 report_user.js chatHeaders 와 같은 몫). 머리글을 따로 주면 그것만 쓴다.
        const secretOf = (dev) => ('sec_' + dev + '_'.repeat(40)).slice(0, 40);
        const userH = (dev) => (dev ? { 'X-Chat-Secret': secretOf(dev) } : {});
        const devOf = (u) => { const m = /[?&]deviceId=([^&]+)/.exec(u); return m ? decodeURIComponent(m[1]) : null; };
        const get = async (u, h) => { const r = await fetch(base + u, { headers: h || userH(devOf(u)) }); return { status: r.status, body: await r.json().catch(() => null) }; };
        const post = async (u, fields, files, h) => {
            const fd = new FormData();
            for (const [k, v] of Object.entries(fields || {})) fd.append(k, v);
            for (const f of files || []) fd.append('images', new Blob([f.buf], { type: f.type || 'image/jpeg' }), f.name || 'a.jpg');
            const r = await fetch(base + u, { method: 'POST', body: fd, headers: h || userH(fields && fields.deviceId) });
            return { status: r.status, body: await r.json().catch(() => null) };
        };
        const keyC = chat.roomKey('dev-C');
        await check('⑪ 기기 비밀 열쇠: 옮겨 온 방은 처음 연 기기가 주인 · 열쇠 없으면 400 · 다른 열쇠는 읽기·숫자·보내기 모두 403 · 관리자 화면에 열쇠가 안 나간다', async () => {
            assert.ok(!readRoom('dev-A').secretHash, '옮겨 온 방은 아직 주인 열쇠가 없다');
            assert.equal((await get('/api/admin-chat/unread?deviceId=dev-A')).status, 200);
            const h = readRoom('dev-A').secretHash; assert.ok(/^[0-9a-f]{64}$/.test(h), '앱을 켤 때 숫자를 세면 그 기기 열쇠(해시)가 붙는다');
            assert.ok(!JSON.stringify(readRoom('dev-A')).includes(secretOf('dev-A')), '열쇠 원문은 저장하지 않는다');
            const other = { 'X-Chat-Secret': 'x'.repeat(40) }, pushes = adminPushes.length, before = readRoom('dev-A').messages.length;
            for (const u of ['/api/admin-chat/room?deviceId=dev-A', '/api/admin-chat/room?deviceId=dev-A&markRead=1', '/api/admin-chat/unread?deviceId=dev-A']) {
                const r = await get(u, other); assert.equal(r.status, 403, u); assert.equal(r.body.code, 'CHAT_SECRET_MISMATCH'); assert.ok(!r.body.messages, '메시지를 주지 않는다');
                assert.equal((await get(u, { 'X-Chat-Secret': 'short' })).status, 400, '꼴이 틀린 열쇠');
            }
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-A', {})).status, 400, '열쇠 없음');
            const p = await post('/api/admin-chat/messages', { deviceId: 'dev-A', text: '끼어들기' }, [], other);
            assert.equal(p.status, 403); assert.equal(readRoom('dev-A').messages.length, before, '남의 방에 글이 안 들어간다'); assert.equal(adminPushes.length, pushes, '푸시도 없음');
            assert.equal(readRoom('dev-A').userReadSeq, 5, '남이 읽음 처리하지 못했다');
            assert.equal(readRoom('dev-A').secretHash, h, '주인 열쇠가 바뀌지 않는다');
            const v = await get('/api/admin-chat/room?deviceId=dev-A'); assert.equal(v.status, 200); assert.equal(v.body.messages.length, 6, '주인 기기는 연다');
            const adminView = JSON.stringify((await get('/api/admin-chat/rooms/' + chat.roomKey('dev-A'), H)).body) + JSON.stringify((await get('/api/admin-chat/rooms', H)).body);
            assert.ok(!/secretHash/.test(adminView) && !adminView.includes(h), '관리자 화면에도 열쇠 해시가 안 나간다');
            const nv = await post('/api/admin-chat/messages', { deviceId: 'dev-new', text: '처음' }); assert.equal(nv.status, 200);
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-new', other)).status, 403, '새 방은 처음 보낸 기기가 주인');
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-new', text: '열쇠 없이' }, [], {})).status, 400, '보내기도 열쇠 없으면 400');
            // 관리자 「기기 열쇠 초기화」 — 열쇠 없이는 401 · 초기화하면 다음에 여는 기기가 주인 · 글은 그대로
            const keyN = chat.roomKey('dev-new'), msgsN = readRoom('dev-new').messages.length;
            assert.equal((await post('/api/admin-chat/rooms/' + keyN + '/reset-secret', {}, [], {})).status, 401);
            const rs = await post('/api/admin-chat/rooms/' + keyN + '/reset-secret', {}, [], H); assert.equal(rs.status, 200); assert.equal(rs.body.hadSecret, true);
            assert.ok(!readRoom('dev-new').secretHash); assert.equal(readRoom('dev-new').messages.length, msgsN, '글은 그대로');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-new', other)).status, 200, '초기화 뒤 처음 연 기기가 새 주인');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-new')).status, 403, '옛 열쇠는 이제 막힌다');
            assert.equal((await post('/api/admin-chat/rooms/' + 'f'.repeat(24) + '/reset-secret', {}, [], H)).status, 404);
            // 옛 제보를 다시 옮겨도(표식이 없어져도) 주인 열쇠는 남는다
            fs.unlinkSync(path.join(tmp, 'admin_chat', '_migrated_reports.json')); chat.migrateReportsOnce();
            assert.equal(readRoom('dev-A').secretHash, h, '다시 옮겨도 주인 열쇠가 남는다');
            const uSrc = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8');
            assert.ok(/chat\.refused = true/.test(uSrc) && /if \(chat\.timer \|\| chat\.refused\) return;/.test(uSrc) && /!chat\.loaded \|\| chat\.refused/.test(uSrc), '화면: 남의 방으로 막히면 다시 켜지 않는다');
            assert.ok(/reset-secret/.test(fs.readFileSync(path.join(root, 'client/js/admin/admin_chat.js'), 'utf8')), '관리자 화면에 초기화 단추');
        });
        await check('① 이관을 다시 돌려도(중간 실패 뒤 재시도) 번호가 비거나 읽음 번호가 메시지 수를 넘지 않는다 — 그 사이 쓴 글은 한 번만 이어 붙는다', async () => {
            // dev-B: 옮긴 글 1개 뒤 사용자가 새로 씀(seq 2, 사용자 읽음 2). 표식이 없어진 셈 치고 다시 옮긴다.
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-B', text: '이어서' })).status, 200);
            fs.unlinkSync(path.join(tmp, 'admin_chat', '_migrated_reports.json'));
            assert.ok(chat.migrateReportsOnce(), '다시 옮겼다');
            const b = readRoom('dev-B');
            assert.deepStrictEqual(b.messages.map((m) => m.seq + ':' + m.text), ['1:건의\n\n지도', '2:이어서']);
            assert.equal(b.seq, 2); assert.equal(b.userReadSeq, 2, '종전에는 3(메시지 수보다 큼) — 다음 관리자 답장이 안 읽음으로 안 잡혔다'); assert.equal(b.adminReadSeq, 0);
            await post('/api/admin-chat/rooms/' + chat.roomKey('dev-B') + '/messages', { text: '답', sendPush: 'false' }, [], H);
            assert.equal((await get('/api/admin-chat/unread?deviceId=dev-B')).body.count, 1, '관리자 답장 1개가 안 읽음으로 잡힌다');
            assert.equal(readRoom('dev-A').messages.length, 6, 'dev-A 도 두 번 들어가지 않는다');
            adminPushes.length = 0;
        });

        await check('② 사용자가 보내면 관리자 목록에 「안 읽음 1·답장 필요」, 건수 1 늘고, 관리자 푸시가 나간다', async () => {
            const before = (await get('/api/admin-chat/pending-count', H)).body.count;
            const r = await post('/api/admin-chat/messages', { deviceId: 'dev-C', nickname: '푸른고등어', text: '안녕하세요', topic: '오류 제보' });
            assert.equal(r.status, 200); assert.equal(r.body.message.seq, 1); assert.equal(r.body.message.topic, '오류 제보');
            const list = (await get('/api/admin-chat/rooms', H)).body.rooms, c = list.find((x) => x.key === keyC);
            assert.equal(c.unreadForAdmin, 1); assert.equal(c.needsReply, true); assert.equal(c.nickname, '푸른고등어'); assert.equal(list[0].key, keyC, '최신이 맨 위');
            assert.equal((await get('/api/admin-chat/pending-count', H)).body.count, before + 1);
            assert.equal(adminPushes.length, 1); assert.equal(adminPushes[0][2].type, 'admin_chat'); assert.ok(adminPushes[0][1].indexOf('푸른고등어: 안녕하세요') === 0);
        });
        await check('② 읽음: 관리자가 방을 보면(markRead=1) 사용자 쪽 adminReadSeq 가 올라 「읽음」이 된다 — 그냥 열기(markRead 없음)는 안 올린다', async () => {
            await get('/api/admin-chat/rooms/' + keyC + '?after=0', H);
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-C')).body.adminReadSeq, 0);
            const v = await get('/api/admin-chat/rooms/' + keyC + '?after=0&markRead=1', H);
            assert.equal(v.status, 200); assert.equal(v.body.deviceId, 'dev-C');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-C')).body.adminReadSeq, 1);
            assert.equal((await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyC).unreadForAdmin, 0);
        });
        await check('② 관리자 답장 → 사용자 안 읽음 1 → 사용자가 방을 보면 0, after 로 새 것만 받는다', async () => {
            const r = await post('/api/admin-chat/rooms/' + keyC + '/messages', { text: '확인했어요', sendPush: 'true' }, [], H);
            assert.equal(r.status, 200); assert.equal(r.body.message.from, 'admin'); assert.equal(r.body.pushed, 0, 'Firebase 없음 → 0');
            assert.equal((await get('/api/admin-chat/unread?deviceId=dev-C')).body.count, 1);
            const v = await get('/api/admin-chat/room?deviceId=dev-C&after=1&markRead=1');
            assert.deepStrictEqual(v.body.messages.map((m) => m.text), ['확인했어요']);
            assert.equal((await get('/api/admin-chat/unread?deviceId=dev-C')).body.count, 0);
            assert.equal((await get('/api/admin-chat/rooms/' + keyC, H)).body.userReadSeq, 2, '관리자 화면에 「읽음」');
            assert.equal((await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyC).needsReply, false);
        });
        await check('③ 사진: 100KB 이하 3장은 받고 주소로 보인다 · 100KB 넘으면 400 · 4장이면 400', async () => {
            const small = Buffer.alloc(100 * 1024, 1), big = Buffer.alloc(100 * 1024 + 1, 1);
            const ok = await post('/api/admin-chat/messages', { deviceId: 'dev-C' }, [{ buf: small }, { buf: small }, { buf: small }]);
            assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.message.images.length, 3); assert.equal(ok.body.message.text, '');
            const img = await fetch(base + '/api/admin-chat/image/' + ok.body.message.images[0]);
            assert.equal(img.status, 200); assert.equal((await img.arrayBuffer()).byteLength, 100 * 1024);
            const b = await post('/api/admin-chat/messages', { deviceId: 'dev-C' }, [{ buf: big }]);
            assert.equal(b.status, 400); assert.ok(/100KB/.test(b.body.error));
            const four = await post('/api/admin-chat/messages', { deviceId: 'dev-C' }, [{ buf: small }, { buf: small }, { buf: small }, { buf: small }]);
            assert.equal(four.status, 400); assert.ok(/3장/.test(four.body.error));
            assert.equal(readRoom('dev-C').messages.length, 3, '거절된 것은 저장 안 됨');
        });
        await check('⑦ 사진 주소: 꼴이 다르거나·다른 방 열쇠를 붙이거나·없는 이름이면 404', async () => {
            const name = readRoom('dev-C').messages[2].images[0];
            const otherKey = chat.roomKey('dev-A');
            for (const u of ['../x.jpg', name.replace(/^[0-9a-f]{24}/, otherKey), keyC + '_' + 'f'.repeat(24) + '.jpg', name.replace('.jpg', '.exe')])
                assert.equal((await fetch(base + '/api/admin-chat/image/' + encodeURIComponent(u))).status, 404, u);
        });
        await check('④ 차단·빈 글·1000자 넘음·도배(1분 11번째)', async () => {
            const x = await post('/api/admin-chat/messages', { deviceId: 'dev-X', text: '하이' });
            assert.equal(x.status, 403); assert.equal(x.body.blocked.until, 'permanent');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-X')).body.blocked.until, 'permanent');
            const pushesBefore = adminPushes.length, y = await post('/api/admin-chat/messages', { deviceId: 'dev-Y', text: '하이' });
            assert.equal(y.status, 403, '앱 차단도 대화를 막는다'); assert.equal(y.body.blocked.until, '2099-01-01T00:00:00+09:00'); assert.ok(!('reason' in y.body.blocked), '사용자 쪽엔 차단 사유를 주지 않는다');
            const nr = await get('/api/admin-chat/room?deviceId=dev-X', { 'X-Chat-Secret': 'z'.repeat(40) });
            assert.equal(nr.status, 200); assert.deepStrictEqual(nr.body.blocked, { until: 'permanent' }, '방 없는 기기 번호로 물어도 사유(도배)는 안 나간다'); assert.equal(adminPushes.length, pushesBefore, '막힌 글은 관리자 푸시 없음');
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: '   ' })).status, 400);
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: '가'.repeat(1001) })).status, 400);
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: '가'.repeat(1000) })).status, 200);
            for (let i = 0; i < 9; i++) assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: 'm' + i })).status, 200);
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: 'too' })).status, 429);
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-D', text: 'x', topic: '없는주제' })).status, 429);
        });
        await check('⑤ 종료 → 목록에서 「종료·답장 필요 아님」 → 사용자가 다시 쓰면 진행 중으로 다시 열림', async () => {
            assert.equal((await post('/api/admin-chat/rooms/' + keyC + '/close', {}, [], H)).status, 200);
            let s = (await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyC);
            assert.equal(s.status, 'closed'); assert.equal(s.needsReply, false);
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-C')).body.status, 'closed');
            await post('/api/admin-chat/messages', { deviceId: 'dev-C', text: '또 질문' });
            s = (await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyC);
            assert.equal(s.status, 'open'); assert.equal(s.needsReply, true);
        });
        await check('⑥ 관리자 주소는 열쇠 없이 401(가짜 열쇠도) · 없는 방·꼴이 다른 열쇠는 404', async () => {
            for (const [m, u] of [['GET', '/api/admin-chat/rooms'], ['GET', '/api/admin-chat/pending-count'], ['GET', '/api/admin-chat/rooms/' + keyC],
                ['POST', '/api/admin-chat/rooms/' + keyC + '/messages'], ['POST', '/api/admin-chat/rooms/' + keyC + '/close']]) {
                assert.equal((await fetch(base + u, { method: m })).status, 401, m + ' ' + u);
                assert.equal((await fetch(base + u, { method: m, headers: { 'X-Admin-Token': 'fake' } })).status, 401, '가짜 ' + u);
            }
            assert.equal((await get('/api/admin-chat/rooms/' + 'a'.repeat(24), H)).status, 404);
            assert.equal((await get('/api/admin-chat/rooms/..%2F..%2Fx', H)).status, 404);
            assert.equal((await get('/api/admin-chat/room')).status, 400, '기기 번호 없음');
        });
        await check('⑩ 공개 댓글 목록은 기기 번호를 싣지 않는다(그 번호로 남의 대화방을 열 수 있었다) — 「내 댓글」 여부만 준다', async () => {
            fs.writeFileSync(path.join(tmp, 'comments.json'), JSON.stringify([{ id: 'c1', postId: 'p1', deviceId: 'dev-C', nickname: '푸른고등어', content: '안녕', createdAt: '2026.12.01 10:00', isDeleted: false },
                { id: 'c2', postId: 'p1', deviceId: 'dev-Z', nickname: '남', content: '비밀', isSecret: true, createdAt: '2026.12.01 11:00', isDeleted: false }]));
            const capp = express(); capp.use(require(path.join(root, 'local_server/routes/comment')));
            const cs = capp.listen(0, '127.0.0.1'); await new Promise((r) => cs.once('listening', r));
            try {
                for (const q of ['?postId=p1', '?postId=p1&deviceId=dev-C', '?postId=p1&admin=true']) {
                    const t = await (await fetch('http://127.0.0.1:' + cs.address().port + '/api/comments' + q)).text();
                    assert.ok(!/dev-C|dev-Z|"deviceId"/.test(t), q + ' 에 기기 번호가 실렸다: ' + t.slice(0, 200));
                }
                const mine = await (await fetch('http://127.0.0.1:' + cs.address().port + '/api/comments?postId=p1&deviceId=dev-C')).json();
                assert.deepStrictEqual(mine.map((c) => c.isMine), [true, false]); assert.equal(mine[1].content, '__SECRET__', '남의 비밀 댓글은 여전히 숨김');
                assert.ok(/comment\.isMine === true/.test(fs.readFileSync(path.join(root, 'client/js/notice/comments/promo_comment2.js'), 'utf8')), '화면은 isMine 을 본다');
            } finally { cs.close(); }
        });
        await check('⑧ 30일 지난 사진만 지운다 — 글·대화방은 그대로(사용자 확정 2026-12-08) · 시각을 못 읽으면 안 지운다 · 화면은 지운 장수를 알린다', async () => {
            const imgA = readRoom('dev-A').messages[4].images[0], textBefore = readRoom('dev-A').messages.map((m) => m.text);
            const imgsC = readRoom('dev-C').messages.flatMap((m) => m.images);
            // 시각을 못 읽는 메시지(사진 1장) — 지우지 않아야 한다
            const keyQ = chat.roomKey('dev-Q'), nameQ = keyQ + '_' + 'a'.repeat(24) + '.jpg';
            fs.writeFileSync(path.join(upDir, 'admin_chat', nameQ), 'IMG-Q');
            fs.writeFileSync(roomFile('dev-Q'), JSON.stringify({ deviceId: 'dev-Q', status: 'open', seq: 1, userReadSeq: 1, adminReadSeq: 0, messages: [{ seq: 1, from: 'user', text: '', images: [nameQ], at: '언젠가' }] }));
            // 기준 2027-01-05 → dev-A 옛 사진(2026-12-01)은 30일 넘음 · dev-C 사진(지금 보낸 것)은 아님
            const removed = chat.cleanupOldChatPhotos(Date.parse('2027-01-05T00:00:00+09:00'));
            assert.equal(removed, 1, 'dev-A 사진 한 장');
            assert.ok(!fs.existsSync(path.join(upDir, 'admin_chat', imgA)), '그 사진 파일은 지움');
            const a = readRoom('dev-A');
            assert.deepStrictEqual(a.messages.map((m) => m.text), textBefore, '글은 하나도 안 지운다');
            assert.deepStrictEqual(a.messages[4].images, []); assert.equal(a.messages[4].imagesExpired, 1, '지운 장수를 남긴다');
            assert.ok(imgsC.length > 0 && imgsC.every((n) => fs.existsSync(path.join(upDir, 'admin_chat', n))), '30일 안 된 사진은 그대로');
            assert.ok(fs.existsSync(path.join(upDir, 'admin_chat', nameQ)), '시각을 못 읽는 메시지의 사진은 그대로');
            assert.equal(chat.cleanupOldChatPhotos(Date.parse('2027-01-05T00:00:00+09:00')), 0, '두 번 돌려도 더 지우지 않는다');
            assert.equal(chat.cleanupOldChatPhotos(Date.parse('2099-01-01T00:00:00+09:00')) >= imgsC.length, true);
            assert.ok(fs.existsSync(roomFile('dev-A')) && fs.existsSync(roomFile('dev-C')), '대화방 파일은 남는다');
            assert.equal((await get('/api/admin-chat/image/' + imgA)).status, 404, '지운 사진 주소는 404');
            const userSrc = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8'), adminSrc = fs.readFileSync(path.join(root, 'client/js/admin/admin_chat.js'), 'utf8');
            assert.equal((userSrc.match(/fetch\(CONFIG\.API_BASE \+ '\/api\/admin-chat\/(?:room|unread|messages)/g) || []).length, (userSrc.match(/headers: chatHeaders\(\)/g) || []).length, '사용자 화면의 대화 주소마다 기기 열쇠를 붙인다');
            assert.ok(/imagesExpired/.test(userSrc) && /imagesExpired/.test(adminSrc) && /보관 기간\(30일\)이 지나 지워졌어요/.test(userSrc + adminSrc), '두 화면이 지운 사진을 알린다');
            assert.ok(/cleanupOldChatPhotos\(\)/.test(fs.readFileSync(path.join(root, 'local_server/server.js'), 'utf8')), '매일 정리가 부른다');
        });
        await check('⑨ 화면 연결: 관리자 래퍼가 /api/admin-chat 에 열쇠를 붙인다 · 사용자 푸시는 ?popup=admin_chat · 옛 답변 팝업은 없다', () => {
            const adminSrc = fs.readFileSync(path.join(root, 'client/js/admin/admin.js'), 'utf8');
            const m = adminSrc.match(/const isReportAdminApi = sameOrigin && (\/.*\/)\.test/);
            assert.ok(m, '래퍼 정규식'); const re = eval(m[1]);
            for (const u of ['/api/admin-chat/rooms', '/api/admin-chat/rooms/abc/messages', '/api/admin-chat/pending-count', '/api/blocks']) assert.ok(re.test(u), u);
            assert.ok(!re.test('/api/admin-chatty'), '비슷한 이름은 아님');
            const chatSrc = fs.readFileSync(path.join(root, 'local_server/routes/admin_chat.js'), 'utf8');
            assert.ok(chatSrc.includes("'https://seagnal-server.fly.dev/?popup=admin_chat'"));
            const user = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8');
            assert.ok(user.includes("get('popup') === 'admin_chat'"), '푸시를 누르면 대화방을 연다');
            for (const gone of ['report-answer-popup', 'pending-answer', 'dismiss-answer', 'showAnswerPopup']) assert.ok(!user.includes(gone), '옛 팝업 흔적: ' + gone);
            const cap = fs.readFileSync(path.join(root, 'client/capacitor-plugins.js'), 'utf8');
            assert.ok(/d\.type === 'admin_chat'[\s\S]{0,200}refreshAdminChatBadge/.test(cap), '앱을 보는 중 푸시가 오면 숫자를 다시 센다');
            // 2026-12-13: 누름 처리는 js/push/push_open.js 한 곳으로 모였다(앱 화면 쪽은 그것을 부른다)
            const po = fs.readFileSync(path.join(root, 'client/js/push/push_open.js'), 'utf8');
            assert.ok(/SeagnalPushOpen\.open\(data\.url\)/.test(cap) && /popup === 'admin_chat'\)[\s\S]{0,120}fn\(\['openReportModal'\]\)[\s\S]{0,40}orm\(\)/.test(po), '푸시를 누르면 새로 고치지 않고 대화방만 연다');
        });
        await check('⑫ 관리자 푸시 도배 막기(사용자 확정 「추천대로」): 안 읽은 메시지가 이미 있으면 건너뛰고, 관리자가 읽거나 답하면 다시 알린다', async () => {
            const keyP = chat.roomKey('dev-P');
            adminPushes.length = 0;
            for (const t of ['하나', '둘', '셋']) assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: t })).status, 200);
            assert.equal(adminPushes.length, 1, '세 개 몰아 보내도 한 번만'); assert.ok(adminPushes[0][1].endsWith('하나'));
            assert.equal((await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyP).unreadForAdmin, 3, '목록 숫자는 그대로 3');
            await get('/api/admin-chat/rooms/' + keyP + '?after=0', H);   // 그냥 열기(읽음 안 남김)는 다시 켜지 않는다
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '넷' });
            assert.equal(adminPushes.length, 1);
            await get('/api/admin-chat/rooms/' + keyP + '?after=0&markRead=1', H);   // 관리자가 읽었다
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '다섯' });
            assert.equal(adminPushes.length, 2, '읽은 뒤 첫 메시지는 알린다');
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '여섯' });
            assert.equal(adminPushes.length, 2);
            await post('/api/admin-chat/rooms/' + keyP + '/messages', { text: '네', sendPush: 'false' }, [], H);   // 관리자가 답했다
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '일곱' });
            assert.equal(adminPushes.length, 3, '답한 뒤 첫 메시지도 알린다');
            // 알림이 실제로 못 갔으면(기기 0대·FCM 오류) 다음 메시지가 다시 시도한다 — 첫 알림 하나 잃으면 방이 조용해지던 것(독립 검토)
            await get('/api/admin-chat/rooms/' + keyP + '?after=0&markRead=1', H);
            pushResult = { sent: 0, failed: 1 };
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '여덟' });
            pushResult = new Error('FCM 잠깐 오류');
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '아홉' });
            pushResult = { sent: 1, failed: 0 };
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '열' });
            await post('/api/admin-chat/messages', { deviceId: 'dev-P', text: '열하나' });
            assert.equal(adminPushes.length, 6, '못 감 · 오류 · 성공 → 세 번 시도, 성공 뒤로는 조용');
            assert.ok(adminPushes[5][1].endsWith('열'));
            // ★관리자 앱 4-27(2026-12-16): 평소 앱 기기가 0대여도 관리자 앱으로 닿았으면 「보냈다」 — 종전에는 글마다 다시 울렸다(새 방 — dev-P 는 너무 빨리 보내기 한도에 닿는다)
            pushResult = { sent: 0, failed: 0, app: true };
            const n0 = adminPushes.length;
            for (const t of ['하나', '둘', '셋']) await post('/api/admin-chat/messages', { deviceId: 'dev-Q', text: t });
            assert.equal(adminPushes.length - n0, 1, '평소 앱 0대 · 관리자 앱 닿음 → 한 번만 울린다 ' + JSON.stringify(adminPushes.slice(n0).map((x) => x[1])));
            pushResult = { sent: 0, failed: 0, app: false };
            for (const t of ['하나', '둘']) await post('/api/admin-chat/messages', { deviceId: 'dev-R', text: t });
            assert.equal(adminPushes.length - n0, 3, '둘 다 못 감 → 다음 글이 다시 시도한다');
            pushResult = { sent: 1, failed: 0 };
        });
        await check('⑫ 옛 제보에서 옮겨 와 관리자가 안 연 제보가 남은 방(dev-B 류)도 첫 새 메시지는 알린다(독립 검토)', async () => {
            fs.writeFileSync(roomFile('dev-M'), JSON.stringify({ deviceId: 'dev-M', status: 'open', createdAt: '2026-12-02T09:00:00.000+09:00', seq: 1, userReadSeq: 1, adminReadSeq: 0,
                messages: [{ seq: 1, from: 'user', text: '옛 제보', images: [], at: '2026-12-02T09:00:00.000+09:00' }] }));
            adminPushes.length = 0;
            await post('/api/admin-chat/messages', { deviceId: 'dev-M', text: '아직이요?' });
            await post('/api/admin-chat/messages', { deviceId: 'dev-M', text: '또' });
            assert.equal(adminPushes.length, 1);
        });
        await check('⑬ 대화방 삭제(사용자 확정 「삭제 넣자」): 관리자만 · 글·사진·남은 사진·열쇠까지 지운다 · 다른 방·차단은 그대로 · 사용자가 다시 쓰면 1번부터', async () => {
            const keyZ = chat.roomKey('dev-Z'), img = { buf: Buffer.alloc(500, 1), type: 'image/jpeg' };
            const s1 = await post('/api/admin-chat/messages', { deviceId: 'dev-Z', text: '사진이요' }, [img, img]);
            assert.equal(s1.status, 200); const names = s1.body.message.images; assert.equal(names.length, 2);
            const stray = keyZ + '_' + 'b'.repeat(24) + '.jpg'; fs.writeFileSync(path.join(upDir, 'admin_chat', stray), 'X');   // 메시지에 안 적힌 남은 사진
            await post('/api/admin-chat/rooms/' + keyZ + '/messages', { text: '받았어요', sendPush: 'false' }, [img], H);
            const all = readRoom('dev-Z').messages.flatMap((m) => m.images);
            const roomIdBefore = (await get('/api/admin-chat/room?deviceId=dev-Z&after=0')).body.roomId;
            assert.ok(roomIdBefore && roomIdBefore === s1.body.roomId, '방 고유 번호(roomId)를 준다');
            assert.ok(readRoom('dev-B').roomId, '옛 제보에서 옮긴 방도 고유 번호가 있다');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-M&after=0')).body.roomId, '2026-12-02T09:00:00.000+09:00', '번호 없이 만든 방은 만든 시각을 쓴다');
            assert.equal(all.length, 3);
            const otherRoom = fs.readFileSync(roomFile('dev-C'), 'utf8');
            const del = async (k, h) => { const r = await fetch(base + '/api/admin-chat/rooms/' + k, { method: 'DELETE', headers: h || {} }); return { status: r.status, body: await r.json().catch(() => null) }; };
            assert.equal((await del(keyZ)).status, 401, '관리자 열쇠 없으면 못 지운다');
            assert.equal((await del(keyZ, userH('dev-Z'))).status, 401, '사용자 기기 열쇠로도 못 지운다');
            assert.ok(fs.existsSync(roomFile('dev-Z')));
            assert.equal((await del('../etc', H)).status, 404); assert.equal((await del('0'.repeat(24), H)).status, 404, '없는 방은 404');
            const r = await del(keyZ, H);
            assert.equal(r.status, 200); assert.equal(r.body.images, 4, '메시지 사진 3 + 남은 사진 1');
            assert.ok(!fs.existsSync(roomFile('dev-Z')), '대화방 파일이 없다');
            for (const n of all.concat([stray])) assert.ok(!fs.existsSync(path.join(upDir, 'admin_chat', n)), '사진 파일이 없다: ' + n);
            assert.equal((await get('/api/admin-chat/image/' + names[0])).status, 404);
            assert.ok(!(await get('/api/admin-chat/rooms', H)).body.rooms.some((x) => x.key === keyZ), '관리자 목록에서 빠진다');
            assert.equal(fs.readFileSync(roomFile('dev-C'), 'utf8'), otherRoom, '다른 방은 그대로');
            assert.ok(JSON.parse(fs.readFileSync(bFile, 'utf8')).reportBlocks.some((b) => b.deviceId === 'dev-X'), '차단 목록은 건드리지 않는다');
            const v = await get('/api/admin-chat/room?deviceId=dev-Z&after=0');
            assert.equal(v.status, 200); assert.equal(v.body.lastSeq, 0); assert.deepStrictEqual(v.body.messages, []); assert.equal(v.body.roomId, null, '방이 없으면 고유 번호도 없다');
            const again = await post('/api/admin-chat/messages', { deviceId: 'dev-Z', text: '다시요' }, [], { 'X-Chat-Secret': 'n'.repeat(40) });
            assert.equal(again.status, 200, '열쇠도 지워져 다음 기기가 새 주인'); assert.equal(again.body.message.seq, 1, '번호는 1부터');
            assert.ok(again.body.roomId && again.body.roomId !== roomIdBefore, '새 방은 고유 번호가 다르다 — 화면이 이것으로 지워진 것을 안다');
            assert.equal((await get('/api/admin-chat/room?deviceId=dev-Z&after=0', { 'X-Chat-Secret': 'n'.repeat(40) })).body.roomId, again.body.roomId, '읽기에도 같은 번호');
            const userSrc = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8');
            // 사용자 화면의 판정 함수를 떼어 실제로 돌려 본다(문자열만 보지 않는다 — 독립 검토)
            const fnSrc = /function sameRoom\(id\) \{[\s\S]*?\n    \}/.exec(userSrc); assert.ok(fnSrc, 'sameRoom 함수');
            const mk = (st) => { const chat = Object.assign({ roomId: null, lastSeq: 0 }, st); return { chat, f: new Function('chat', fnSrc[0] + '; return sameRoom;')(chat) }; };
            let t = mk({}); assert.equal(t.f(null), true, '방 없던 화면 · 방 없음'); assert.equal(t.f('a'), true, '방 없던 화면이 첫 번호를 삼는다'); assert.equal(t.chat.roomId, 'a');
            t = mk({ roomId: 'a', lastSeq: 1 }); assert.equal(t.f('b'), false, '지우고 새로 생긴 방(번호가 옛 화면을 따라잡아도)'); assert.equal(t.f(null), false, '지워져 방이 없다'); assert.equal(t.f('a'), true, '같은 방 — 늦게 온 옛 응답도 지운 것으로 오판하지 않는다');
            assert.ok(/if \(!sameRoom\(data\.roomId\)\) \{\s*(?:\/\/[^\n]*\s*)*clearRoomView\(\);\s*chat\.roomId = data\.roomId \|\| null;\s*chat\.again = true;\s*\} else if/.test(userSrc), 'poll: 다른 방이면 비우고 그 응답은 그리지 않고 다시 받는다');
            assert.ok(/data\.message\.seq === chat\.lastSeq \+ 1 && sameRoom\(data\.roomId\)/.test(userSrc), '보내기: 다른 방 답이면 poll 로 넘긴다');
            assert.ok(/chat\.roomId = data\.roomId \|\| null;\s*const divider = applyRoom/.test(userSrc), '처음 불러올 때 방 번호를 잡는다');
            const adminSrc = fs.readFileSync(path.join(root, 'client/js/admin/admin_chat.js'), 'utf8');
            assert.ok(/data-ac-act="delete"/.test(adminSrc) && /method: 'DELETE'/.test(adminSrc) && /a === 'delete'\) _deleteRoom\(st\)/.test(adminSrc), '관리자 화면: 삭제 단추 연결');
        });
        await check('⑭ 화면 모양(2026-12-08 사용자 사진): 사용자 창은 키보드를 뺀 보이는 화면 안에 · 관리자 머리줄은 단추 묶음이 줄을 바꿔 이름 칸을 남긴다', () => {
            const user = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8');
            assert.ok(/document\.body\.appendChild\(modal\);\s*bindKeyboardFit\(\);/.test(user), '창을 붙이자마자 키보드 따라가기');
            assert.ok(/function resetChat\(\) \{\s*stopPolling\(\);\s*unbindKeyboardFit\(\);/.test(user), '닫으면 끈다');
            assert.ok(/modal\.style\.top = vv\.offsetTop \+ 'px';\s*modal\.style\.height = vv\.height \+ 'px';/.test(user), '보이는 화면 위치·높이를 따른다');
            assert.ok(user.includes('height:calc(100% - 24px);max-height:85vh;') && !/max-width:420px;height:85vh;/.test(user), '창 높이는 바깥 틀(보이는 화면)을 따라 줄어든다 — 85vh 고정이면 키보드 때 위로 넘친다');
            const admin = fs.readFileSync(path.join(root, 'client/js/admin/admin_chat.js'), 'utf8');
            assert.ok(/\.ac-head \{[^}]*flex-wrap:wrap/.test(admin) && /\.ac-head-name \{ flex:1 1 140px; min-width:0;/.test(admin), '머리줄은 줄바꿈 · 이름 칸 최소 140px');
            // [2026-12-11] 머리줄이 탭 줄 아래에 틈 없이 붙는다 — 스크롤 칸의 위 여백만큼 위로 올린다(여백 24 인 작은 화면으로 실측: top:0 → 24 뜸 · 올리면 0)
            assert.ok(/querySelector\('\.ac-head'\)\.style\.top = \(-parseFloat\(getComputedStyle\(_scroller\(root\)\)\.paddingTop\) \|\| 0\) \+ 'px'/.test(admin), '머리줄을 스크롤 칸 위 여백만큼 올린다');
            const head = /function _drawHead\(\) \{[\s\S]*?\n    \}/.exec(admin)[0];
            for (const act of ['reset-secret', 'delete', 'block', 'close']) assert.ok(new RegExp('<div class="ac-head-acts">[\\s\\S]*data-ac-act="' + act + '"[\\s\\S]*</div>`;').test(head), '단추 묶음 안: ' + act);
        });
        await check('⑮ 보낸 곳(사용자 확정 2026-12-10 — 앱·모바일 웹·PC 웹): 메시지마다 남고 · 모르는 값은 버리고 · 목록엔 마지막으로 알려진 곳 · 화면 판정', async () => {
            const keyS = chat.roomKey('dev-S');
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-S', text: '앱에서요', source: 'app' })).body.message.source, 'app');
            const odd = (await post('/api/admin-chat/messages', { deviceId: 'dev-S', text: '이상한 값', source: '<b>x</b>' })).body.message;
            assert.ok(!('source' in odd), '모르는 값은 남기지 않는다');
            assert.equal((await get('/api/admin-chat/rooms', H)).body.rooms.find((x) => x.key === keyS).source, 'app', '값 없는 글은 건너뛰고 마지막으로 알려진 곳');
            await post('/api/admin-chat/messages', { deviceId: 'dev-S', text: 'PC 로 바꿈', source: 'pc' });
            const v = (await get('/api/admin-chat/rooms/' + keyS + '?after=0', H)).body;
            assert.equal(v.summary.source, 'pc'); assert.deepStrictEqual(v.messages.map((m) => m.source || null), ['app', null, 'pc']);
            await post('/api/admin-chat/rooms/' + keyS + '/messages', { text: '네', sendPush: 'false', source: 'app' }, [], H);
            const last = readRoom('dev-S').messages.pop();
            assert.ok(!('source' in last), '관리자 답장에는 붙이지 않는다');
            assert.equal(readRoom('dev-A').messages.some((m) => m.source), false, '옛 제보에서 옮긴 글은 모름');
            // 화면 판정 함수를 떼어 실제로 돌린다
            const user = fs.readFileSync(path.join(root, 'client/js/engagement/report_user.js'), 'utf8');
            const fn = /function chatSource\(\) \{[\s\S]*?\n    \}/.exec(user); assert.ok(fn, 'chatSource 함수');
            const run = (win, nav) => new Function('window', 'navigator', fn[0] + '; return chatSource();')(win, nav);
            const native = { Capacitor: { isNativePlatform: () => true } }, web = { Capacitor: { isNativePlatform: () => false } };
            const AND = 'Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 Version/4.0 Chrome/131 Mobile Safari/537.36';
            assert.equal(run(native, { userAgent: AND }), 'app', '우리 앱');
            assert.equal(run(web, { userAgent: AND }), 'mobile', '앱이 아닌 안드로이드 화면(카카오톡 안 브라우저 등)은 모바일 웹');
            // [2026-12-12] 아이폰·아이패드는 'ios' 로 따로(사용자 「모바일웹이 아닌 Ios로 표시되게」)
            assert.equal(run({}, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Safari/604.1' }), 'ios', '아이폰');
            assert.equal(run({}, { userAgent: 'Mozilla/5.0 (iPad; CPU OS 16_4 like Mac OS X) Safari/604.1' }), 'ios', '옛 아이패드');
            assert.equal(run({}, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 5 }), 'ios', '아이패드');
            assert.equal((await post('/api/admin-chat/messages', { deviceId: 'dev-S', text: '아이폰에서요', source: 'ios' })).body.message.source, 'ios', '서버가 ios 를 받는다');
            assert.equal(run({}, { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 0 }), 'pc', '맥');
            assert.equal(run({}, { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131 Safari/537.36' }), 'pc', '윈도');
            assert.ok(/fd\.append\('source', chatSource\(\)\);/.test(user), '보낼 때 함께 보낸다');
            const admin = fs.readFileSync(path.join(root, 'client/js/admin/admin_chat.js'), 'utf8');
            const tagFn = /function _sourceTag\(src, small\) \{[\s\S]*?\n    \}/.exec(admin)[0];
            const tag = new Function(tagFn + '; return _sourceTag;')();
            assert.ok(tag('app').includes('앱') && tag('mobile').includes('모바일 웹') && tag('pc').includes('PC 웹') && tag('ios').includes('iOS') && !tag('ios').includes('모바일 웹') && tag(null) === '' && tag('<x>') === '', '이름표 셋 · 모르면 빈 글(꾸민 값도 안 그린다)');
            assert.ok(/const src = _sourceTag\(r\.source\);/.test(admin) && /\$\{_sourceTag\(s\.source\)\}/.test(admin) && /_sourceTag\(m\.source, true\)/.test(admin), '목록·정보 줄·말풍선에 붙는다');
        });
    } finally { if (server) server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
    console.log(`\n${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
