# 운영 앱이 직접 그린 화면 구조(HTML)와 그 화면에 실제로 걸린 CSS 를 체험판에 맞게 다듬는다(한 번만 돌리면 된다).
# 입력: 작업 세션 임시 폴더의 V2DOM.json — 촬영 스크립트 s_v2.js / s_v2m.js 가 운영 앱에서 뽑은 것.
#        (챗봇 질문은 브라우저 안에서 가로채 앞서 받은 실제 답변을 돌려줬다 — 운영 서버로 질문을 보내지 않았다.)
# 출력: app/app.css   — 앱 CSS 를 체험판의 .app 상자 안에서만 먹도록 바꾼 것(휴대폰 화면 390×844 기준)
#        app/parts.json — 화면 조각 HTML(챗봇·조문 창·별표 창·통보문 목록·전체 메뉴)
# 임시 폴더가 지워진 뒤에는 app/ 에 남은 파일을 그대로 쓴다.
import json, os, re
D = os.path.dirname(os.path.abspath(__file__))
SRC = '/tmp/claude-0/s/245645095461/scratchpad/b2/raw/V2DOM.json'
data = json.load(open(SRC, encoding='utf-8'))
os.makedirs(os.path.join(D, 'app'), exist_ok=True)

# ── CSS ──
def split_sel(s):  # 쉼표로 나누되 괄호 안 쉼표는 그대로
    out, depth, cur = [], 0, ''
    for ch in s:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ',' and depth == 0:
            out.append(cur.strip()); cur = ''
        else:
            cur += ch
    out.append(cur.strip())
    return out

def scope(sel):
    parts = []
    for p in split_sel(sel):
        if p in (':root', ':host'):
            parts.append('.app'); continue
        if p == '*':
            parts += ['.app', '.app *']; continue
        m = re.match(r'^(html|body)(?=[.#:\[\s>]|$)', p)
        parts.append('.app' + p[m.end():] if m else '.app ' + p)
    return ', '.join(dict.fromkeys(parts))

def units(body):
    body = re.sub(r'(\d*\.?\d+)d?vh\b', lambda m: '%.2fpx' % (float(m.group(1)) * 8.44), body)
    return re.sub(r'(\d*\.?\d+)d?vw\b', lambda m: '%.2fpx' % (float(m.group(1)) * 3.90), body)

rules, frames = [], {}
for r in data['css']:
    if r.startswith('@keyframes'):
        frames[r.split()[1]] = r; continue
    if r.startswith('@'):
        continue
    sel, body = r.split('{', 1)
    sel = sel.strip()
    if sel in ('html', 'body', 'body::before') or 'scrollbar' in sel or ':host' in sel and '--fa' in body:
        continue
    rules.append(scope(sel) + ' {' + units(body))
css = '\n'.join(rules)
used = [k for k in frames if re.search(r'animation[^;]*\b' + re.escape(k) + r'\b', css)]
css += '\n' + '\n'.join(frames[k] for k in used)
open(os.path.join(D, 'app', 'app.css'), 'w', encoding='utf-8').write(css)
print('css', len(rules), 'rules,', len(used), 'keyframes,', len(css), 'bytes')

# ── HTML ──
SVG = {
    'chevron-right': '<svg viewBox="0 0 320 512" width="0.62em" height="1em"><path fill="currentColor" d="M310 233 120 43a32 32 0 0 0-45 45l168 168L75 424a32 32 0 0 0 45 45l190-190a32 32 0 0 0 0-46z"/></svg>',
    'chevron-down': '<svg viewBox="0 0 512 512" width="1em" height="1em"><path fill="currentColor" d="M233 407a32 32 0 0 0 46 0l192-192a32 32 0 0 0-46-46L256 339 87 169a32 32 0 0 0-46 46l192 192z"/></svg>',
    'xmark': '<svg viewBox="0 0 384 512" width="0.75em" height="1em"><path fill="currentColor" d="M343 151a32 32 0 0 0-46-46L192 211 87 105a32 32 0 0 0-46 46l106 105L41 361a32 32 0 0 0 46 46l105-106 105 106a32 32 0 0 0 46-46L237 256z"/></svg>',
    'bars': '<svg viewBox="0 0 448 512" width="0.875em" height="1em"><path fill="currentColor" d="M0 96c0-18 14-32 32-32h384a32 32 0 0 1 0 64H32C14 128 0 114 0 96zm0 160c0-18 14-32 32-32h384a32 32 0 0 1 0 64H32c-18 0-32-14-32-32zm448 160c0 18-14 32-32 32H32a32 32 0 0 1 0-64h384c18 0 32 14 32 32z"/></svg>',
}
STAR = {'fa-solid': '★', 'fa-regular': '☆'}

def fa(m):
    cls = m.group(1).split()
    style = next((c for c in cls if c in ('fa-solid', 'fa-regular')), 'fa-solid')
    icon = next((c[3:] for c in cls if c.startswith('fa-') and c not in ('fa-solid', 'fa-regular')), '')
    keep = ' '.join(c for c in cls if not c.startswith('fa-'))
    glyph = STAR[style] if icon == 'star' else SVG.get(icon, '')
    return '<i class="fic %s" aria-hidden="true">%s</i>' % (keep, glyph)

parts = {}
for k, h in data['parts'].items():
    if not h:
        continue
    h = re.sub(r'<i class="([^"]*\bfa-[^"]*)"[^>]*></i>', fa, h)
    h = h.replace('images/nariya_character.png', 'IMG:character')
    for i, s in enumerate(['03', '05', '07', '09', '11', '13']):
        h = h.replace('https://www.law.go.kr/LSW/flDownload.do?flSeq=1624218' + s, 'IMG:byl%d' % (i + 1))
    h = h.replace(' loading="lazy"', '')
    parts[k] = h
json.dump(parts, open(os.path.join(D, 'app', 'parts.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('parts', {k: len(v) for k, v in parts.items()})
