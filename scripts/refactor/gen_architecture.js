/**
 * ============================================================================
 * 파일명: scripts/refactor/gen_architecture.js
 * 역할  : [설계도면 생성] 실제 js/ 폴더 구조와 각 파일의 역할: 헤더를 읽어
 *         저장소 루트 ARCHITECTURE.md 의 "전체 구조 도면"과 "파일 인덱스"를
 *         자동 생성한다. (§12) — 도면과 코드가 어긋나지 않게.
 * 사용  : node scripts/refactor/gen_architecture.js > ARCHITECTURE.md
 *         node scripts/refactor/gen_architecture.js --check   저장된 도면이 낡았으면 exit 1 (verify_all.sh V3-b)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const JS = path.join(ROOT, 'client', 'js');

function roleOf(file) {
    const head = fs.readFileSync(file, 'utf8').split('\n').slice(0, 30);
    // ① "역할: ..." (콜론 스타일 — 같은 줄, 없으면 다음 줄)
    for (let i = 0; i < head.length; i++) {
        const m = head[i].match(/역할\s*[:：]\s*(.*)/);
        if (m) {
            let txt = m[1].trim();
            if (!txt) {
                for (let j = i + 1; j < head.length; j++) {
                    const t = head[j].replace(/^[\s*/]+/, '').trim();
                    if (t) { txt = t; break; }
                }
            }
            if (txt) return txt.replace(/\*\/\s*$/, '').trim().slice(0, 70);
        }
    }
    // ② "[역할] ..." 같은 줄, 또는 "[역할]" 다음 줄에 설명 (대괄호 스타일)
    for (let i = 0; i < head.length; i++) {
        const m = head[i].match(/\[역할\]\s*(.*)/);
        if (m) {
            let txt = m[1].trim();
            if (!txt) { // 다음 줄에서 설명 찾기
                for (let j = i + 1; j < head.length; j++) {
                    const t = head[j].replace(/^[\s*/]+/, '').trim();
                    if (t) { txt = t; break; }
                }
            }
            if (txt) return txt.replace(/\*\/\s*$/, '').trim().slice(0, 70);
        }
    }
    // ③ 제목 줄 "파일명.js — 설명"
    for (const l of head) {
        const m = l.match(/\.js\s*[—-]\s*(.+)/);
        if (m && m[1].trim()) return m[1].trim().replace(/\*\/\s*$/, '').trim().slice(0, 70);
    }
    return '(역할 헤더 미작성 — STEP 6 대상)';
}

// 탭/기능 그룹 한국어 라벨
const LABELS = {
    'core': '앱 구동(부트스트랩·설정·네이티브 브리지)',
    'shared': '공용 재료(유틸·UI·데이터)',
    'forecast': '[탭1] 특보정보',
    'ocean-map': '[탭2] 해양종합정보',
    'marine-life': '[탭3] 해양안전생활',
    'notice': '[탭4] 뉴스·공지·어황',
    'push': '⚡ 푸시 알림', 'location-alert': '⚡ 위치기반 경보', 'typhoon': '⚡ 태풍',
    'assistant': '⚡ AI 비서', 'ai-chat': '⚡ AI 챗봇(해양법령)', 'settings': '⚡ 설정', 'engagement': '⚡ 제보·설문',
    'admin': '⚡ 관리자 센터',
};

function tree(dir, prefix = '') {
    let out = '';
    const entries = fs.readdirSync(dir, { withFileTypes: true })
        // 그리는 것(폴더·.js)만 남긴다 — 안 그리는 파일이 끼면 "마지막 가지(└)"가 어긋난다.
        //   서버가 뜨면 build-gzip 이 .js 옆에 .gz/.br 을 만들어서, 서버를 켠 곳(CI)에서만 도면이 달라졌다(2026-12-06, V3-b 첫 실행).
        .filter((e) => e.isDirectory() || e.name.endsWith('.js'))
        .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    entries.forEach((e, i) => {
        const last = i === entries.length - 1;
        const branch = last ? '└── ' : '├── ';
        if (e.isDirectory()) {
            const rel = path.relative(JS, path.join(dir, e.name));
            const top = rel.split('/')[0];
            const label = dir === JS && LABELS[e.name] ? '  ← ' + LABELS[e.name] : '';
            out += prefix + branch + e.name + '/' + label + '\n';
            out += tree(path.join(dir, e.name), prefix + (last ? '    ' : '│   '));
        } else if (e.name.endsWith('.js')) {
            out += prefix + branch + e.name + '\n';
        }
    });
    return out;
}

function indexTables(dir) {
    let out = '';
    function rec(d) {
        const files = fs.readdirSync(d, { withFileTypes: true })
            .filter((e) => e.isFile() && e.name.endsWith('.js')).map((e) => path.join(d, e.name));
        if (files.length) {
            out += `\n### \`${path.relative(ROOT, d)}/\`\n\n| 파일 | 역할 |\n|------|------|\n`;
            for (const f of files.sort()) out += `| \`${path.basename(f)}\` | ${roleOf(f)} |\n`;
        }
        fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory())
            .forEach((e) => rec(path.join(d, e.name)));
    }
    rec(dir);
    return out;
}

const jsCount = require('child_process').execSync(`find ${JS} -name '*.js' | wc -l`).toString().trim();
// 서버 폴더의 .js 개수 — 손으로 적어 두면 낡는다(31·35 로 적힌 채 실제는 40·121 이었다, 2026-12-05).
const serverCount = (d) => fs.readdirSync(path.join(ROOT, 'local_server', d)).filter((n) => n.endsWith('.js')).length;

const doc = `# SEAGNAL 설계도면 (ARCHITECTURE)

> 이 문서 하나로 앱의 전체 구조·중점 원칙·각 파일의 특징을 파악할 수 있습니다.
> 자동 생성: \`node scripts/refactor/gen_architecture.js > ARCHITECTURE.md\` (구조 변경 시 재생성)
> 마지막 생성 기준: 프론트 JS ${jsCount}개 · 코드 추가·수정 규칙은 \`DEVELOPMENT_GUIDE.md\` 참고.

---

## 1. 이 앱은 무엇인가

SEAGNAL(바다날씨)은 해양 기상특보·해양종합정보·해양생활·공지를 제공하는
**하이브리드 모바일 앱**(Capacitor + 웹)입니다. 하단 4개 메인탭으로 구성됩니다:
특보정보 · 해양종합정보 · 해양안전생활 · 뉴스·공지·어황.

## 2. 설계 중점 사항 (5원칙)

1. **3분리**: \`client/\`(브라우저 — 정적 서빙 루트) · \`local_server/\`(Node 서버 전용) ·
   \`android/\`(네이티브 셸 — 저장소에 \`ios/\` 폴더는 없음). ※ STEP 7 완료 — 서버 코드는 더 이상 정적 서빙되지 않음.
2. **client 3계층**: \`core/\`(구동) · \`shared/\`(공용) · \`features/\`(기능).
   판단 — 없으면 앱이 안 뜨면 core, 여럿이 쓰면 shared, 하나의 기능이면 features.
3. **기능 폴더 = 자기완결 단위**: 코드 + README + (필요 시) guide/design 콜로케이션.
4. **문서 3종**: \`README.md\`(개요) · \`<파일>.guide.md\`(설명서) · \`<주제>.design.md\`(설계배경).
5. **주석 표준**: 파일 헤더(역할 + [연계] 4종 + 로드순서) + 함수 주석(설명+예시+연계).

## 3. 전체 구조 도면 (프론트 js/)

\`\`\`
client/js/
${tree(JS).trimEnd()}
\`\`\`

## 4. 전체 파일 인덱스

> "역할" 문구는 각 파일 헤더의 \`역할:\` 첫 줄과 동일 — 코드와 도면이 어긋나면 check_headers 가 잡음.
${indexTables(JS)}

## 5. 서버 구조 (요약)

- \`local_server/routes/\` (${serverCount('routes')}) — Express API 라우트
- \`local_server/services/\` (${serverCount('services')}) — 서버 서비스(캐시·푸시·수집 등)
- \`local_server/scheduler.js\` — 크롤러·수집 스케줄러
- \`local_server/data/\` — 런타임 데이터 (Fly 볼륨 /app/local_server/data — 경로 변경 금지)
- 예외: \`services/typhoon_radius.js\`·\`typhoon_message.js\` 는 서버·클라 공용 —
  server.js 가 이 2개 URL 만 명시적으로 서빙.

## 6. 규칙 문서

- 코드 추가·수정 규칙: \`DEVELOPMENT_GUIDE.md\` (루트)
- 리팩토링 계획 전문: \`00_docs/REFACTORING_PROPOSAL_STRUCTURE.md\`
- 데드코드 판정: \`docs/project/refactoring/DEADCODE_REPORT.md\`
- 검증 도구: \`scripts/refactor/\` (verify_all.sh 로 일괄 실행)

## 7. 갱신 규칙

파일을 추가·삭제·이동하면 이 도면을 재생성하고(§위 명령), 같은 커밋에 포함합니다.
파일 역할이 바뀌면 헤더 \`역할:\` 을 고치면 인덱스도 자동 반영됩니다.
`;

// --check: 다시 만든 도면이 저장된 ARCHITECTURE.md 와 같은지만 본다(파일은 안 바꾼다).
//   없으면: 파일을 더하고 재생성을 잊어도 아무도 모른다 — 서버 개수가 31·35 로 적힌 채 40·121 이 될 때까지 그랬다.
if (process.argv.includes('--check')) {
    const saved = fs.readFileSync(path.join(ROOT, 'ARCHITECTURE.md'), 'utf8');
    if (saved === doc) { console.log('  ✅ 설계도면이 최신이다 — 프론트 JS ' + jsCount + '개'); process.exit(0); }
    const a = saved.split('\n'), b = doc.split('\n');
    const i = b.findIndex((l, k) => l !== a[k]);
    console.log('  ❌ ARCHITECTURE.md 가 낡았다 — 다시 만들면 달라진다. 처음 달라지는 곳(' + (i + 1) + '행):');
    console.log('     저장된 것: ' + (a[i] === undefined ? '(줄 없음)' : a[i]));
    console.log('     다시 만든 것: ' + (b[i] === undefined ? '(줄 없음)' : b[i]));
    console.log('     고치기: node scripts/refactor/gen_architecture.js > ARCHITECTURE.md');
    process.exit(1);
}
process.stdout.write(doc);
