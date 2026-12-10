# -*- coding: utf-8 -*-
"""
체험판(HTML) → 파워포인트 전체판 만들기 (2026-12-10, 사용자 요청: 「전체판으로 만들어줘」)

무엇을 하나(초보자용):
  record.js 가 체험판을 처음부터 끝까지 돌리며 적어 둔 기록(장면마다 휴대폰 화면 그림 · 강조 네모 · 말풍선 자리 · 설명 글)을 읽어,
  장면 하나를 슬라이드 한 장으로 옮기고 슬라이드 사이에 「모핑」 전환을 넣는다. 기능 18가지 · 105단계 + 시작 · 마무리 = 107단계 전부다.

쓰는 법:
  node record.js ../SEAGNAL_새기능_체험.html <기록 폴더>        ← 먼저 기록(1분쯤)
  python3 build_full.py <기록 폴더>                             ← 그다음 슬라이드
      → SEAGNAL_새기능_PPT_전체판_앱처럼.pptx (누르는 자리만 반응)
        SEAGNAL_새기능_PPT_전체판_일반.pptx   (보통 슬라이드 쇼)
  python3 check_text.py <pptx> <기록 폴더>                      ← 글자 검사(넘침 · 낱말 끊김 · 가운데)

글자 넣는 방식(2026-12-10 고침 — 실제 파워포인트에서 글이 칸 밖으로 나가고 낱말 가운데가 끊겼다):
  줄을 어디서 바꿀지 여기서 정해 박아 넣고, 파워포인트의 자동 줄바꿈은 끈다. 아래 「글자 엔진」 머리말 참고.

[연계] 도형 도우미(네모 · 그림자 · 모핑 전환)는 build_ppt.py(시험판)의 것을 쓴다. 글 · 알약 · 설명 카드 · 아래 안내 줄은 여기 것을 쓴다
       기록 형식은 record.js 머리말 · 자리 좌표는 전부 원본 1600×900 화면에서 잰 값(1px = 7620 EMU)
"""
import io, os, re, sys, json, math
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from lxml import etree
import build_ppt as B
from build_ppt import (HERE, FONT, FONT_T, EMOJI, EMO_DIR, BG, FOOT, STAGE_TOP, STAGE_BOTTOM, GROUP_CX, px, rgb,
                       no_effect, shadow, glow, box, title_icon_y, transition)

NOTO = '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf'

# ───────────── 그림문자 ─────────────
EMO_ONE = set('⚙⚠⚡⏱⏳⚖☁⚓')          # 글꼴에 따라 흑백 · 네모가 되는 것들(★ ☆ → ▲ 같은 기호는 맑은 고딕에 있어 글자 그대로 둔다)
is_emo = lambda ch: ord(ch) >= 0x1F000 or ch in EMO_ONE or ch == '↺'      # 🔺 포함
TRI = '🔺'                                 # 빨간 세모 — 글 속에서는 빨간 ▲ 글자로 바꾼다(어느 PC 에서나 같은 모양)


def emo_png(ch):
    """이모지 그림 파일 경로를 돌려준다. 없으면 Noto Color Emoji 글꼴로 뽑아 emoji/ 에 만들어 둔다. 예) emo_png('📋') → …/emoji/1f4cb.png"""
    fn = os.path.join(EMO_DIR, '-'.join('%x' % ord(c) for c in ch if ord(c) != 0xFE0F) + '.png')
    if not os.path.exists(fn):
        f = ImageFont.truetype(NOTO, 109)
        im = Image.new('RGBA', (220, 220), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((40, 40), ch.replace('️', ''), font=f, embedded_color=True)
        bb = im.getbbox()
        assert bb, '이모지 그림을 못 만듦: %r' % ch
        im = im.crop(bb)
        s = max(im.size)
        sq = Image.new('RGBA', (s, s), (0, 0, 0, 0))
        sq.paste(im, ((s - im.size[0]) // 2, (s - im.size[1]) // 2))
        sq.save(fn, optimize=True)
        print('  이모지 그림 새로 만듦:', ch, os.path.basename(fn))
    return fn


def emoji(slide, ch, x, y, size, name=None):
    """이모지 한 개를 그림으로 넣는다(없으면 만들어서). 예) emoji(slide, '📍', 10, 10, 16)"""
    pic = slide.shapes.add_picture(emo_png(ch), px(x), px(y), px(size), px(size))
    if name:
        pic.name = name
    return pic


hexc = lambda c: '%02X%02X%02X' % tuple(int(round(v)) for v in c[:3])


def lead_emoji(text):
    """글이 그림문자로 시작하면 (그림문자, 나머지 글) — 아니면 (None, 글). 예) '📋 를 눌러 보세요' → ('📋', '를 눌러 보세요')"""
    t = text.replace('️', '')
    if len(t) > 2 and is_emo(t[0]) and t[1] == ' ':
        return t[0], t[2:]
    return None, text


# ───────────── 화면 그림 ─────────────
_jpg = {}


def screen_jpg(rec, h):
    """기록한 화면 그림(PNG)을 JPEG 로 줄여 돌려준다 — 같은 그림은 한 번만 만든다(파일에도 한 번만 들어간다)"""
    if h not in _jpg:
        im = Image.open(os.path.join(rec, 'screens', h + '.png')).convert('RGB')
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=74, optimize=True)
        _jpg[h] = buf.getvalue()
    return _jpg[h]


def rr_pts(x, y, w, h, r, cw=True, n=6):
    """둥근 네모의 꼭짓점 목록(모서리는 짧은 선 n 개로). cw=False 면 거꾸로 도는 순서 — 구멍을 뚫을 때 쓴다"""
    import math
    r = min(r, w / 2, h / 2)
    pts = []
    for cx, cy, a0 in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts if cw else pts[::-1]


def dim(slide, sx, sy, k, spots, name):
    """휴대폰 화면을 어둡게 덮고 밝힐 자리만 구멍을 낸 도형 하나. 예) dim(slide, 557, 85, .83, [[66,60,48,42,12]], '!!dim0')
    [연계] 원본의 .fx svg(가림 색 rgba(3,9,22,.6) · 구멍 모서리 rx). 바깥 테두리와 구멍을 서로 반대로 돌려 그려야 구멍이 뚫린다"""
    U = 100.0                                    # 도형 안 좌표 1 = 0.01px
    P = lambda pts: [(int(round(a * U)), int(round(b * U))) for a, b in pts]
    outer = P(rr_pts(sx, sy, 390 * k, 844 * k, 34 * k))
    fb = slide.shapes.build_freeform(outer[0][0], outer[0][1], scale=7620.0 / U)
    fb.add_line_segments(outer[1:], close=True)
    for x, y, w, h, r in spots:
        hole = P(rr_pts(sx + x * k, sy + y * k, w * k, h * k, r * k, cw=False))
        fb.move_to(*hole[0])
        fb.add_line_segments(hole[1:], close=True)
    sh = fb.convert_to_shape()
    sh.fill.solid(); sh.fill.fore_color.rgb = rgb('030916')
    c = sh._element.spPr.find(qn('a:solidFill')).find(qn('a:srgbClr'))
    etree.SubElement(c, qn('a:alpha')).set('val', '60000')
    sh.line.fill.background()
    no_effect(sh)
    sh.name = name
    return sh


# ───────────── 글자 엔진: 줄바꿈을 우리가 정해 박아 넣는다 ─────────────
# 사용자 확정(2026-12-10, 실제 파워포인트에서 본 뒤):
#   「1. 영역보다 텍스트가 더 많아 영역 밖으로 텍스트가 튀어나감  2. 글자를 어절단위로 줄바꿈했으면 좋겠어
#     3. 박스 영역 내 텍스트는 박스 중앙에 정렬되어야함 한쪽으로 치우치지 않고
#     4. 어절단위로 끊었을때 다음줄에 텍스트가 별로 없다면 그 문장 줄 부분을 자간을 줄여서 올릴 수 있음」
#   「만약 필요하다면 오른쪽 설명 박스에 한해서는 박스 영역을 더 넓혀도돼」
# 방법: 모든 글상자의 「자동 줄바꿈」을 끄고(wrap=none), 줄을 어디서 바꿀지 여기서 정해 줄바꿈 표시를 박아 넣는다.
#       → 파워포인트가 스스로 줄을 바꾸지 않으니 낱말 가운데가 잘릴 수 없고, 어느 PC 에서나 같은 자리에서 줄이 바뀐다.
#       글자 폭은 「실제보다 조금 넓게」 어림한다(cw). 실제 글이 어림보다 좁으면 칸 안에 여유가 남을 뿐이고, 넘치지는 않는다.
LIMIT = 0.07            # 자간을 줄이는 한도(글자 크기의 7%) — 이보다 더 줄이면 글자끼리 붙는다
SPCS = [0, -.01, -.02, -.03, -.04, -.05, -.06, -.07]
SCALES = [1, .97, .94, .91, .88, .85, .82, .79, .76, .73, .7, .65, .6]
WIDE1 = set('—→←↺▶◀▲▼★☆○•›…×℃①②ⅠⅡⅢⅣⅤ')
GLUE = set('·—→=›+×')   # 앞 낱말에 붙여 두는 기호 — 줄 첫머리에 혼자 오지 않게
LOG = []                # 검사용 기록: 슬라이드마다 {도형 이름: 원래 글 · 줄}
SLIDE_NO = [0]
PROBLEMS = []           # 끝내 칸에 못 넣은 글(있으면 안 된다)


def cw(ch, bold=False, face=FONT):
    """글자 하나의 폭(글자 크기의 몇 배인지) — 실제보다 조금 넓게 잡은 값. 예) cw('가') → 1.0 · cw(' ') → 0.36
    [근거] 사용자가 실제 파워포인트 화면을 찍어 보낸 사진에서 잰 값: 맑은 고딕 한글 0.95~0.99(굵게 약 1.0) · 빈칸 약 0.34,
           HY헤드라인M 한글 약 1.0 · 숫자 약 0.5. 이 작업 환경에는 두 글꼴이 없어 글꼴 파일로 직접 재지는 못했다."""
    o = ord(ch)
    if face == EMOJI:
        return 1.4
    if face == FONT_T:
        if ch == ' ':
            return 0.42
        if o > 0x2E7F or ch in WIDE1:
            return 1.03
        if ch in '·.,:\'':
            return 0.5
        return 0.62
    if o > 0x2E7F or ch in WIDE1:
        return 1.03 if bold else 1.0
    if ch == ' ':
        return 0.38 if bold else 0.36
    if ch in '·.,:;\'!|':
        return 0.36
    if ch in '()[]/-':
        return 0.42
    if ch.isdigit():
        return 0.62 if bold else 0.6
    if ch in 'mwMW%':
        return 0.95
    if 'a' <= ch <= 'z':
        return 0.64 if bold else 0.6
    if 'A' <= ch <= 'Z':
        return 0.76 if bold else 0.72
    return 0.75


def R(t, size, color='1b2430', b=False, face=FONT, strike=False):
    """글 한 토막. 예) R('다음 ▶', 15, 'FFFFFF', True)"""
    return [dict(t=t, size=size, color=color, b=b, face=face, strike=strike)]


def md(text, size, color='1b2430', bold=False, bold_color=None, face=FONT):
    """'보통 **굵게** 보통' → 글 토막 목록"""
    return [dict(t=seg, size=size, color=bold_color if (i % 2 and bold_color) else color, b=bold or i % 2 == 1, face=face, strike=False)
            for i, seg in enumerate(text.split('**')) if seg]


def norm(runs):
    """그림문자는 그림문자 글꼴로, 🔺 는 빨간 ▲ 로, ➜ 는 → 로 바꾼 토막 목록"""
    out = []
    for r in runs:
        if r['t'] == '\n':
            out.append(r); continue
        buf, kind = '', None
        for ch in r['t'].replace('️', '').replace('➜', '→') + '\0':
            k = None if ch == '\0' else 'tri' if ch == TRI else 'emo' if is_emo(ch) else 'txt'
            if k != kind and buf:
                out.append(dict(r, t='▲' * len(buf), color='e03131', face=FONT) if kind == 'tri' else dict(r, t=buf, face=EMOJI, b=False) if kind == 'emo' else dict(r, t=buf))
                buf = ''
            kind = k
            if k:
                buf += ch
    return out


def plain(runs):
    return ''.join(r['t'] for r in runs)


def tokens(runs):
    """글을 「줄을 바꿔도 되는 자리」로 나눈 낱말 목록. 낱말 = {p: [(토막, 글)], gap: 앞의 빈칸(' ' 또는 ''), gs: 그 빈칸의 토막} · 줄바꿈은 'BR'
    규칙: 빈칸에서만 줄을 바꾼다(어절 단위). 다만 ① 「·」「—」「→」 같은 기호는 앞 낱말에 붙이고 ② 「12. 5.」 같은 날짜는 떼지 않으며
          ③ 빈칸 없이 「·」 로 길게 이은 낱말(법률·시행령·시행규칙·…)은 「·」 뒤에서 바꿔도 된다."""
    toks, cur, gap = [], None, None
    for r in norm(runs):
        if r['t'] == '\n':
            toks.append('BR'); cur, gap = None, None
            continue
        for part in re.split('( )', r['t']):
            if part == '':
                continue
            if part == ' ':
                cur, gap = None, (' ', r)
            else:
                if cur is None:
                    cur = dict(p=[], gap=gap[0] if gap else '', gs=gap[1] if gap else r)
                    toks.append(cur); gap = None
                cur['p'].append((r, part))
    text = lambda t: ''.join(s for _, s in t['p'])
    out = []
    for t in toks:
        if t != 'BR' and out and out[-1] != 'BR' and t['gap'] == ' ':
            a, b = text(out[-1]), text(t)
            if b in GLUE or (re.search(r'\d\.$', a) and b[0].isdigit()):
                out[-1]['p'] += [(t['gs'], ' ')] + t['p']
                continue
        out.append(t)
    res = []
    for t in out:
        if t == 'BR' or ' ' in text(t) or text(t).count('·') < 3:
            res.append(t); continue
        first = True
        for r, s in t['p']:
            for part in re.split('(?<=·)', s):
                if part:
                    res.append(dict(p=[(r, part)], gap=t['gap'] if first else '', gs=t['gs']))
                    first = False
    return res


def pw(p, spc, sc):
    return sum((cw(ch, r['b'], r['face']) + spc) * r['size'] * sc for r, s in p for ch in s)


def gw(t, spc, sc):
    return (cw(' ', t['gs']['b'], t['gs']['face']) + spc) * t['gs']['size'] * sc if t['gap'] == ' ' else 0


def wrap(toks, width, spc=0.0, sc=1.0):
    """낱말 목록을 width 폭에 맞춰 줄로 나눈다 → [(낱말들, 그 줄의 폭)]"""
    out, cur, w = [], [], 0.0
    for t in toks:
        if t == 'BR':
            out.append((cur, w)); cur, w = [], 0.0
            continue
        tw_ = pw(t['p'], spc, sc)
        g = gw(t, spc, sc)
        if cur and w + g + tw_ > width + 1e-6:
            out.append((cur, w)); cur, w = [t], tw_
        else:
            w += (g if cur else 0) + tw_
            cur.append(t)
    out.append((cur, w))
    return out


def fit(runs, width, max_lines=None, balance=False, orphan=True, force=None):
    """글을 width 폭 · max_lines 줄 안에 넣는 방법을 정한다. 순서: 그대로 → 자간 줄이기(7%까지) → 글자 크기 줄이기.
    @param balance 여러 줄일 때 줄 길이를 비슷하게(가운데 정렬 글 · 제목용 — 마지막 줄에 한 낱말만 남지 않게)
    @param orphan  줄 수를 한 줄 줄일 수 있으면 그 문장 전체의 자간을 줄여 끌어올린다(사용자 규칙 4)
    @param force   (자간, 크기 배율)을 밖에서 정해 줄 때
    @returns {lines: [[(토막, 글)…]…], spc, scale, n 줄 수, w 가장 긴 줄의 폭, over 끝내 못 넣었는가}"""
    toks = tokens(runs)

    def attempt(sc, spc, wd=None):
        L = wrap(toks, wd or width, spc, sc)
        ok = all(w <= (wd or width) + .01 for _, w in L) and (max_lines is None or len(L) <= max_lines)
        return L, ok
    best = None
    if force:
        best = (attempt(force[1], force[0])[0], force[0], force[1])
    else:
        for sc in SCALES:
            for spc in SPCS:
                L, ok = attempt(sc, spc)
                if ok:
                    best = (L, spc, sc); break
            if best:
                break
    over = best is None
    if over:
        best = (attempt(SCALES[-1], SPCS[-1])[0], SPCS[-1], SCALES[-1])
    L, spc, sc = best
    if orphan and not force and spc == 0 and sc == 1 and len(L) >= 2:
        for s2 in SPCS[1:]:
            L2, ok = attempt(1, s2)
            if ok and len(L2) < len(L):
                L, spc = L2, s2; break
    if balance and len(L) >= 2:
        lo, hi, n = 0.0, width, len(L)
        for _ in range(14):
            mid = (lo + hi) / 2
            L2, ok = attempt(sc, spc, mid)
            if ok and len(L2) <= n and all(w <= mid + .01 for _, w in L2):
                hi = mid
            else:
                lo = mid
        L = attempt(sc, spc, hi)[0]
    lines = []
    for ts, _ in L:
        ps = []
        for i, t in enumerate(ts):
            for r, s in ([(t['gs'], ' ')] if i and t['gap'] == ' ' else []) + t['p']:
                if ps and ps[-1][0] is r:
                    ps[-1] = (r, ps[-1][1] + s)
                else:
                    ps.append((r, s))
        lines.append(ps)
    return dict(lines=lines, spc=spc, scale=sc, n=len(L), w=max(w for _, w in L), over=over, src=plain(runs))


def write(sh, f, lh=None, align='l', anchor='m', m=(0, 0, 0, 0)):
    """fit() 이 정한 줄 그대로 도형 안에 글을 써 넣는다. 자동 줄바꿈은 끈다 — 줄은 우리가 박아 넣은 자리에서만 바뀐다.
    @param lh 줄 높이(px, 고정) · m 안쪽 여백(왼, 위, 오른, 아래 px)"""
    tf = sh.text_frame
    tf.word_wrap = False
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE if anchor == 'm' else MSO_ANCHOR.TOP
    tf.margin_left, tf.margin_top, tf.margin_right, tf.margin_bottom = [px(v) for v in m]
    p = tf.paragraphs[0]
    p.alignment = dict(l=PP_ALIGN.LEFT, c=PP_ALIGN.CENTER, r=PP_ALIGN.RIGHT)[align]
    big = max(r['size'] for ln in f['lines'] for r, _ in ln) * f['scale'] if any(f['lines']) else 10
    if lh or f['n'] > 1:
        p.line_spacing = Pt(round((lh or big * 1.3) * .6, 2))
    p._p.get_or_add_pPr().set('latinLnBrk', '0')
    for i, ln in enumerate(f['lines']):
        if i:
            p.add_line_break()
        for r, s in ln:
            run = p.add_run()
            run.text = s
            size = r['size'] * f['scale']
            run.font.size = Pt(math.floor(size * .6 * 10 + 1e-6) / 10)      # 0.1pt 단위로 내림 — 올림하면 어림보다 넓어져 칸을 넘을 수 있다
            run.font.bold = bool(r['b'])
            run.font.color.rgb = rgb(r['color'])
            rPr = run._r.get_or_add_rPr()
            rPr.set('lang', 'ko-KR'); rPr.set('altLang', 'en-US')
            if f['spc']:
                rPr.set('spc', str(int(math.floor(f['spc'] * size * .6 * 100))))
            if r.get('strike'):
                rPr.set('strike', 'sngStrike')
            for tag in ('a:latin', 'a:ea'):
                etree.SubElement(rPr, qn(tag)).set('typeface', r['face'])
    if f['over']:
        PROBLEMS.append((SLIDE_NO[0], sh.name, f['src']))
    assert sh.name not in LOG[-1], '같은 이름의 글 도형이 두 개: %s' % sh.name
    LOG[-1][sh.name] = dict(src=f['src'], lines=[''.join(s for _, s in ln) for ln in f['lines']], spc=f['spc'], scale=f['scale'])


def T(slide, x, y, w, h, runs, name, align='l', anchor='m', lh=None, width=None, max_lines=None, balance=False, orphan=True, m=(0, 0, 0, 0), sh=None, force=None):
    """글 도형 하나. sh 를 주면 그 도형(알약 · 칸) 안에 쓰고, 없으면 바탕 없는 네모를 새로 만든다. @returns (도형, fit 결과)
    [연계] 글상자(textbox)가 아니라 도형을 쓰는 까닭: 자동 줄바꿈을 끈 글상자는 프로그램마다 놓는 자리가 달랐다"""
    if sh is None:
        sh = box(slide, x, y, w, h, name=name)
    else:
        w = sh.width / 7620.0
    f = fit(runs, width if width is not None else w - m[0] - m[2], max_lines, balance, orphan, force)
    write(sh, f, lh, align, anchor, m)
    return sh, f


def icon_text(slide, x, y, w, h, icon, runs, name, sh=None, center=True, pad=0, force=None):
    """앞에 이모지 그림이 붙은 한 줄 글(알약 · 말풍선 · 칩 · 안내 줄). 그림 + 글 묶음을 칸 가운데에 둔다. @returns [글 도형, 그림]
    글은 「칸 가운데에서 (그림 + 틈)의 절반만큼 오른쪽」에 가운데 정렬로 쓴다 — 실제 글 폭이 어림과 달라도 글은 제자리에 있다."""
    if sh is None:
        sh = box(slide, x, y, w, h, name=name)
    f = fit(runs, w - 2 * pad - runs[0]['size'] * 1.45, 1, force=force)
    size = runs[0]['size'] * f['scale']
    isz, gap = size * 1.15, size * .3
    if center:
        write(sh, f, None, 'c', 'm', (isz + gap, 0, 0, 0))
        xi = x + w / 2 - (isz + gap + f['w'] * .97) / 2
    else:
        write(sh, f, None, 'l', 'm', (pad + isz + gap, 0, 0, 0))
        xi = x + pad
    return [sh, emoji(slide, icon, xi, y + (h - isz) / 2, isz, name + 'e')]


def pill(slide, x, y, w, h, runs, fill, name, line=None, edge=4):
    """알약 꼴 칸에 한 줄 글 — 글은 칸 한가운데. edge = 글과 칸 끝 사이에 꼭 남길 틈(px)"""
    sh = box(slide, x, y, w, h, fill=fill, radius=h / 2, name=name, line=line)
    T(slide, x, y, w, h, runs, name, 'c', max_lines=1, width=w - 2 * edge, sh=sh)
    return sh


def one_w(runs):
    """한 줄로 쓸 때의 폭(px)"""
    return fit(runs, 1e9, orphan=False)['w']


# ───────────── 공통 틀: 위 띠 · 왼쪽 목록 · 왼쪽 위 제목 ─────────────
def chrome(slide, NAV, st, icon_y):
    """위 띠 · 왼쪽 목록(기능 20줄 — 원본은 스크롤되지만 슬라이드는 못 하므로 한 화면에 들어가게 줄 높이를 줄였다) · 왼쪽 위 묶음 이름과 아이콘.
    @returns {('feat', 기능번호): [도형…]} — 누르면 그 기능으로 가게 나중에 잇는다"""
    links = {}
    top = box(slide, 0, 0, 1600, 60, fill='0b2a5b', name='!!top')
    top.fill.gradient(); top.fill.gradient_angle = 0
    top.fill.gradient_stops[0].color.rgb = rgb('0b2a5b'); top.fill.gradient_stops[1].color.rgb = rgb('13508f')
    T(slide, 24, 12, 136, 36, R('SEA:GNAL', 22, 'FFFFFF', True), '!!brand', max_lines=1)
    T(slide, 164, 14, 520, 34, R('새 기능 둘러보기 · 2026년 4월 ~ 12월 업데이트', 15, 'dbe7f7'), '!!brandsub', max_lines=1)
    T(slide, 880, 14, 696, 34, md('**휴대폰 화면을 누르면** 다음으로 · 휴대폰 바깥 **왼쪽 = 이전** · **오른쪽 = 다음**', 12.5, 'dbe7f7', bold_color='9fe0ff'), '!!tophelp', 'r', max_lines=1)
    box(slide, 0, 60, 260, 840, fill='FFFFFF', name='!!side')
    box(slide, 259, 60, 1, 840, fill='d7dee8', name='!!sideln')
    y, g = 64, 0
    for it in NAV:
        if 'grp' in it:
            T(slide, 18, y + 3, 232, 18, R(it['grp'], 11.5, '6b7a90', True), '!!grp%d' % g, max_lines=1)
            y += 21; g += 1
            continue
        i, on = it['i'], it['i'] == st['fi']
        room = 195 - (36 if it['isNew'] else 0)
        col = '0b4fa3' if on else '1b2430'
        row = box(slide, 10, y, 239, 31, fill='e3edfb' if on else 'FFFFFF', radius=8, name='!!mi%d' % i)
        m = (40, 0, 239 - 40 - room, 0)
        if one_w(R(it['name'], 13, col, True)) <= room:      # 고른 줄은 굵게 — 굵은 폭으로 재서 고르든 안 고르든 줄 수가 같게
            T(slide, 0, 0, 0, 0, R(it['name'], 13, col, on), row.name, max_lines=1, width=room, m=m, sh=row)
        else:                                                 # 한 줄에 안 들어가는 이름은 작은 글씨 두 줄로(원본도 두 줄로 접힌다)
            f = fit(R(it['name'], 11.5, col, True), room, 2, balance=True)
            T(slide, 0, 0, 0, 0, R(it['name'], 11.5, col, on), row.name, lh=13.5, width=room, m=m, sh=row, force=(f['spc'], f['scale']), max_lines=2, balance=True)
        sq = box(slide, 18, y + 4.5, 22, 22, fill='0b4fa3' if on else 'edf1f7', radius=6, name='!!mic%d' % i)
        em = emoji(slide, it['icon'], 22.5, y + 9, 13, '!!mie%d' % i)
        sh = [row, sq, em]
        if it['isNew']:
            sh.append(pill(slide, 213, y + 8, 30, 15, R('NEW', 9, 'FFFFFF', True), 'e8590c', '!!min%d' % i, edge=3))
        links[('feat', i)] = sh
        y += 33
    assert y <= 896, '왼쪽 목록이 화면을 넘는다: %d' % y
    T(slide, 282, 76, 400, 20, R(st['ttl']['g'], 13, '6b7a90', True), '!!tg', max_lines=1)
    box(slide, 282, icon_y, 40, 40, fill='0b4fa3', radius=10, name='!!tic')
    emoji(slide, st['ttl']['icon'], 291, icon_y + 9, 22, '!!tie')
    return links


def title_fit(st, single):
    """왼쪽 위 기능 이름을 몇 줄로 쓸지. 휴대폰 한 대 화면에서는 이름이 휴대폰(x547)에 닿지 않게 195px 안에서 줄을 나눈다"""
    runs = R(st['ttl']['name'], 24, '0b2a5b', face=FONT_T)
    return fit(runs, 195, 3, balance=True) if single else fit(runs, 600, 1)


def title_block(slide, st, single):
    """왼쪽 위 기능 이름과 「몇 번째 · 무엇」 알약"""
    f = title_fit(st, single)
    nl = f['n']
    runs = R(st['ttl']['name'], 24, '0b2a5b', face=FONT_T)
    if nl == 1:
        T(slide, 332, 101, 205 if single else 610, 40, runs, '!!tn', max_lines=1, force=(f['spc'], f['scale']))
    else:
        T(slide, 332, 101, 205, nl * 31.2, runs, '!!tn', lh=31.2, width=195, max_lines=3, balance=True)
    s = R(st['ttl']['s'], 15, '0b4fa3', True)
    lim = (541 - 282 - 24) if single else 1e9            # 휴대폰 한 대 화면: 알약이 휴대폰에 닿지 않게
    fs = fit(s, lim, 1)
    sh = box(slide, 282, 151 if nl == 1 else 101 + nl * 31.2 + 10, fs['w'] + 24, 31, fill='e3edfb', radius=15.5, name='!!ts')
    T(slide, 0, 0, 0, 0, s, '!!ts', 'c', sh=sh, force=(fs['spc'], fs['scale']))


# ───────────── 오른쪽 설명 카드 ─────────────
def conv(runs, size, color, bold_color, small):
    """기록한 글 토막 [{t, b, s}] → 글 토막 목록('\\n' 은 줄바꿈)"""
    return [r if r['t'] == '\n' else dict(t=r['t'], size=small if r.get('s') else size, color=bold_color if r.get('b') else color, b=bool(r.get('b')), face=FONT, strike=False)
            for r in runs]


def aside(slide, st, stats):
    """오른쪽 설명 카드. 줄은 fit() 이 어절 단위로 정하고, 카드 높이는 그 줄 수에 맞춘다(글이 카드 밖으로 나갈 수 없다).
    글자 크기 · 줄 간격 · 띄움은 원본 CSS 값(맨 윗줄 13px · 제목 22px 줄 29.7 · 본문 15.5px 줄 27.125 · 아랫글 11.5px 줄 17.25).
    카드 폭: 원본 396px → 오른쪽에 빈 자리가 있는 화면은 430px 로 넓힌다(사용자: 「설명 박스에 한해서는 박스 영역을 더 넓혀도돼」).
             실제 글꼴이 원본을 잰 글꼴보다 한글이 약 9% 넓어서, 그만큼 넓혀야 한 줄에 들어가는 글자 수가 원본과 비슷하다.
    @param stats 카드마다 (기능, 단계, 줄인 배율, 높이)를 모아 두는 목록"""
    A = st['aside']
    x, y0 = A['rect'][0], A['rect'][1]
    w = max(A['rect'][2], min(430, 1580 - x))
    pad = 24
    iw = w - pad * 2
    bl = A['blocks']

    def plan(s):
        it, y = [], pad
        f = fit(R('%s — %s' % (st['ttl']['name'], A['title']), 13 * s, '6b7a90', True), iw - 19)
        it.append(('head', y, f, f['n'] * 19 * s)); y += f['n'] * 19 * s + 6
        it.append(('chip', y, None, 25)); y += 35
        f = fit(R(A['h'], 22 * s, '1b2430', face=FONT_T), iw, balance=True)
        it.append(('h', y, f, f['n'] * 29.7 * s)); y += f['n'] * 29.7 * s + 12
        for i, b in enumerate(bl):
            k = b['k']
            if k in ('p', 'li'):
                f = fit(conv(b['runs'], 15.5 * s, '1b2430', '0b4fa3', 13 * s), iw - (20 if k == 'li' else 0))
                it.append((k, y, f, f['n'] * 27.125 * s, i))
                y += f['n'] * 27.125 * s + (5 if k == 'li' and i + 1 < len(bl) and bl[i + 1]['k'] == 'li' else 10)
            else:
                assert k in ('good', 'note'), k
                size, lh = (15.5, 27.125) if k == 'good' else (13.5, 23.625)
                f = fit(conv(b['runs'], size * s, '1b2430' if k == 'good' else '5b4a17', '0b4fa3', 11.5 * s), iw - 32)
                it.append((k, y, f, f['n'] * lh * s + 16, i)); y += f['n'] * lh * s + 16 + 10
        y += 16
        f = fit(R(FOOT, 11.5 * s, '8692a3'), iw)
        it.append(('foot', y, f, f['n'] * 17.25 * s)); y += f['n'] * 17.25 * s
        return it, y + 12
    for s in (1, .97, .94, .91, .88, .85, .82, .79, .76):
        items, total = plan(s)
        if total <= STAGE_BOTTOM - STAGE_TOP:
            break
    else:
        PROBLEMS.append((SLIDE_NO[0], '!!aside', '설명 카드가 화면보다 길다'))
    stats.append((st['id'], st['si'] + 1, s, round(total), round(A['rect'][3])))
    y = max(STAGE_TOP, min(y0, STAGE_BOTTOM - total))
    card = box(slide, x, y, w, total, fill='FFFFFF', line='d7dee8', lw=1, radius=18, name='!!aside')
    shadow(card, 26, 10, 12)
    X = x + pad
    for item in items:
        k, yy, f, hh = item[:4]
        yy += y
        fc = (f['spc'], f['scale']) if f else None
        if k == 'head':
            emoji(slide, st['ttl']['icon'], X, yy + 2 * s, 14 * s, '!!a_heade')
            T(slide, X + 19, yy, iw - 19, hh, R('%s — %s' % (st['ttl']['name'], A['title']), 13 * s, '6b7a90', True), '!!a_head', lh=19 * s)
        elif k == 'chip':
            m = re.match(r'rgba?\((\d+), (\d+), (\d+)', A['chipBg'])
            c = R(A['chip'], 13, 'FFFFFF', True)
            pill(slide, X, yy, one_w(c) + 22, 25, c, hexc([int(v) for v in m.groups()]), '!!a_chip')
        elif k == 'h':
            T(slide, X, yy, iw, hh, R(A['h'], 22 * s, '1b2430', face=FONT_T), '!!a_h', lh=29.7 * s, balance=True)
        elif k in ('p', 'li'):
            i = item[4]
            ind = 20 if k == 'li' else 0
            if ind:
                T(slide, X + 1, yy, 18, 27.125 * s, R('•', 15.5 * s, '1b2430'), '!!a_u%d' % i, 'c', max_lines=1)
            T(slide, X + ind, yy, iw - ind, hh, conv(bl[i]['runs'], 15.5 * s, '1b2430', '0b4fa3', 13 * s), '!!a_b%d' % i, lh=27.125 * s)
        elif k in ('good', 'note'):
            i = item[4]
            good = k == 'good'
            bg = box(slide, X, yy, iw, hh, fill='ecf8ef' if good else 'fff8e1', radius=8, name='!!a_g%d' % i)
            box(slide, X, yy + 5, 4, hh - 10, fill='2f9e44' if good else 'e8a30c', name='!!a_gb%d' % i)
            size, lh = (15.5, 27.125) if good else (13.5, 23.625)
            T(slide, 0, 0, 0, 0, conv(bl[i]['runs'], size * s, '1b2430' if good else '5b4a17', '0b4fa3', 11.5 * s), bg.name, lh=lh * s, width=iw - 32, m=(16, 0, 16, 0), sh=bg)
        else:
            T(slide, X, yy, iw, hh, R(FOOT, 11.5 * s, '8692a3'), '!!a_foot', lh=17.25 * s)


# ───────────── 휴대폰 ─────────────
def phone(slide, j, P, F, rec):
    """휴대폰 한 대: 테두리 · 화면 그림 · 어둡게 가림 · 강조 네모 · 누를 자리 · 말풍선.
    @param P 단계 기록의 휴대폰 자리 {rect} · F 이 장면의 휴대폰 {img, spots, tips, taps}"""
    x0, y0, k = P['rect'][0], P['rect'][1], P['rect'][2] / 414.0
    bz = box(slide, x0, y0, 414 * k, 868 * k, fill='10151d', line='2a3442', lw=2 * k, radius=46 * k, name='!!bz%d' % j)
    shadow(bz, 26, 12, 34)
    sx, sy = x0 + 12 * k, y0 + 12 * k
    pic = slide.shapes.add_picture(io.BytesIO(screen_jpg(rec, F['img'])), px(sx), px(sy), px(390 * k), px(844 * k))
    pic.name = '!!phone%d' % j
    if F['spots']:
        dim(slide, sx, sy, k, F['spots'], '!!dim%d' % j)
        for n, (x, y, w, h, r) in enumerate(F['spots']):
            g = box(slide, sx + x * k, sy + y * k, w * k, h * k, line='7fd4ff', lw=2.5 * k + 0.6, radius=r * k, name='!!ring%d_%d' % (j, n))
            glow(g, 6 * k + 2)
    for n, (x, y, w, h) in enumerate(F['taps']):
        d = 46 * k
        e = slide.shapes.add_shape(MSO_SHAPE.OVAL, px(sx + (x + w / 2) * k - d / 2), px(sy + (y + h / 2) * k - d / 2), px(d), px(d))
        no_effect(e); e.fill.background(); e.line.color.rgb = rgb('FFFFFF'); e.line.width = Emu(int((2.5 * k + 0.5) * 7620)); glow(e, 5)
        e.name = '!!tap%d_%d' % (j, n)
    for n, t in enumerate(F['tips']):             # 말풍선: 폭을 글에 맞춘다(휴대폰 화면 폭을 넘으면 자간 → 글자 크기 순으로 줄인다)
        fs = 14 * k
        ic, rest = lead_emoji(t['text'])
        runs = R(rest if ic else t['text'], fs, '10233f', True)
        extra = fs * 1.45 if ic else 0
        f = fit(runs, 390 * k - 6 - 22 * k - extra, 1)
        w, h = max(t['w'] * k, f['w'] + 22 * k + extra), t['h'] * k
        cx = sx + (t['x'] + t['w'] / 2) * k
        x = max(sx + 3, min(cx - w / 2, sx + 390 * k - 3 - w))
        y = sy + t['y'] * k
        ax, a = sx + (t['x'] + t['ax']) * k, 7 * k
        ar = slide.shapes.add_shape(MSO_SHAPE.ISOSCELES_TRIANGLE, px(ax - a), px(y + h - 1 if t['up'] else y - a + 1), px(a * 2), px(a))
        ar.fill.solid(); ar.fill.fore_color.rgb = rgb('FFFFFF'); ar.line.fill.background(); no_effect(ar)
        if t['up']:
            ar.rotation = 180
        ar.name = '!!tipar%d_%d' % (j, n)
        tb = box(slide, x, y, w, h, fill='FFFFFF', radius=10 * k, name='!!tip%d_%d' % (j, n))
        shadow(tb, 14, 5, 32, '000000')
        if ic:
            icon_text(slide, x, y, w, h, ic, runs, tb.name, sh=tb, pad=11 * k, force=(f['spc'], f['scale']))
        else:
            T(slide, 0, 0, 0, 0, runs, tb.name, 'c', sh=tb, force=(f['spc'], f['scale']))
    if P['cap']:
        cx_, cy_, cw_, ch_ = P['cap']['rect']
        c = R(P['cap']['text'], 16, 'FFFFFF', True)
        w = max(cw_, one_w(c) + 28)
        pill(slide, cx_ + cw_ / 2 - w / 2, cy_, w, ch_, c, '7b8494' if P['cap']['old'] else '0b6fd6', '!!cap%d' % j)
    return (x0, y0, 414 * k, 868 * k)


# ───────────── 구조도(휴대폰 대신 흰 카드에 칸과 글) ─────────────
def diagram(slide, st):
    """구조도 화면을 기록한 칸 · 글 그대로 도형으로 그린다. 칸의 자리 · 크기는 원본 그대로 두고, 글을 그 칸에 맞춘다(자간 → 글자 크기).
    글 길이에 맞춰 크기가 정해지는 칸(마무리 화면의 기능 이름 칩 · 「처음부터 다시 보기」 단추)만 글에 맞춰 다시 잰다.
    @returns {('feat', n): [도형…]} — 마무리 화면의 기능 이름 · 「처음부터 다시 보기」"""
    D, links = st['dgDump'], {}
    x, y, w, h = st['dg']['rect']
    card = box(slide, x, y, w, h, fill='FFFFFF', radius=20, name='!!dg')
    shadow(card, 28, 10, 14)
    boxes = [dict(b, rect=list(b['rect'])) for b in D['boxes']]
    texts = [dict(t, rect=list(t['rect'])) for t in D['texts']]
    same = lambda a, b: all(abs(p - q) < .6 for p, q in zip(a, b))
    inside = lambda r, b: b[0] - 1 <= r[0] + r[2] / 2 <= b[0] + b[2] + 1 and b[1] - 1 <= r[1] + r[3] / 2 <= b[1] + b[3] + 1

    def sruns(t, face):
        return [r if r['t'] == '\n' else dict(t=r['t'], size=r['size'], color=hexc(r['color']), b=bool(r['b']) and face == FONT, face=face, strike=r['strike']) for r in t['runs']]
    for t in texts:
        t['face'] = FONT_T if t['tag'] == 'H3' else FONT
        t['own'] = next((b for b in boxes if same(b['rect'], t['rect'])), None) if (t['tag'] == 'BUTTON' or 'go' in t['cls'].split()) else None
        cont = [b for b in boxes if b is not t['own'] and inside(t['rect'], b['rect'])]
        t['cont'] = min(cont, key=lambda b: b['rect'][2] * b['rect'][3]) if cont else None
    # ① 글에 맞춰 크기가 정해지는 칸(칩 · 단추)을 실제 글꼴 폭으로 다시 잰다 — 칩은 줄마다 묶어 그 줄을 칸 가운데에
    sized = [t for t in texts if t['own']]
    for t in sized:
        t['icon'], rest = lead_emoji(plain(t['runs']))
        t['rr'] = [dict(sruns(t, t['face'])[0], t=rest)]

    def need(t, spc, sc):
        f = fit(t['rr'], 1e9, force=(spc, sc))
        s = t['rr'][0]['size'] * sc
        return t['pad'][0] + t['pad'][2] + (s * 1.45 if t['icon'] else 0) + f['w']
    rows = {}
    for t in sized:
        rows.setdefault((id(t['cont']), round(t['rect'][1])), []).append(t)
    for row in rows.values():
        row.sort(key=lambda t: t['rect'][0])
        cont = row[0]['cont']
        gaps = sum(b['rect'][0] - (a['rect'][0] + a['rect'][2]) for a, b in zip(row, row[1:]))
        cx = (row[0]['rect'][0] + row[-1]['rect'][0] + row[-1]['rect'][2]) / 2
        room = cont['rect'][2] - 24 if cont else 1e9
        pick = next(((spc, sc) for sc in SCALES for spc in SPCS if sum(need(t, spc, sc) for t in row) + gaps <= room), None)
        if pick is None:
            PROBLEMS.append((SLIDE_NO[0], 'chips', plain(row[0]['runs']))); pick = (SPCS[-1], SCALES[-1])
        ws = [need(t, *pick) for t in row]
        xx = cx - (sum(ws) + gaps) / 2
        for n, t in enumerate(row):
            if n:
                xx += t['rect'][0] - (row[n - 1]['old'][0] + row[n - 1]['old'][2])
            t['old'] = list(t['rect'])
            t['rect'][0], t['rect'][2] = xx, ws[n]
            t['own']['rect'][0], t['own']['rect'][2] = xx, ws[n]
            t['force'] = pick
            xx += ws[n]
    # ② 칸
    shp = {}
    for n, b in enumerate(boxes):
        bx, by, bw, bh = b['rect']
        sh = box(slide, bx, by, bw, bh, fill=hexc(b['bg']) if b['bg'] else None, line=hexc(b['bc']) if b['bc'] else None, lw=b['bw'] or 1,
                 radius=min(b['rad'], bh / 2) if b['rad'] else None, name='!!dgb%d' % n)
        shp[id(b)] = sh
        if b['go'] is not None:
            links.setdefault(('feat', b['go']), []).append(sh)
    # ③ 글
    for n, t in enumerate(texts):
        name = '!!dgt%d' % n
        tx, ty, tw_, th = t['rect']
        cls = t['cls'].split(' ')[0]
        if cls == 'ar':                         # 칸 사이 화살표 — 글자 대신 도형으로(글꼴에 없는 기호라 깨질 수 있다)
            a = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, px(tx + 1), px(ty + th / 2 - 8), px(20), px(16))
            a.fill.solid(); a.fill.fore_color.rgb = rgb(hexc(t['runs'][0]['color'])); a.line.fill.background(); no_effect(a); a.name = name
            continue
        cont = t['cont']
        center = t['align'] == 'center' or t['tag'] == 'BUTTON'
        runs = sruns(t, t['face'])
        if t['own']:                            # 칩 · 단추: 그 칸 도형 안에 쓴다(칸 한가운데)
            sh = shp[id(t['own'])]
            sh.name = name
            made = icon_text(slide, tx, ty, tw_, th, t['icon'], t['rr'], name, sh=sh, force=t['force']) if t['icon'] else [T(slide, 0, 0, 0, 0, t['rr'], name, 'c', sh=sh, force=t['force'])[0]]
            go = t['own']['go']
            if go is not None:
                links.setdefault(('feat', go), []).extend(made[1:])
            continue
        ic, rest = lead_emoji(plain(runs))
        if ic and len(runs) == 1:               # 그림문자로 시작하는 안내 줄
            icon_text(slide, tx, ty, tw_, th, ic, [dict(runs[0], t=rest)], name, center=center)
            continue
        lh = t['lh']
        html = max(1, round(th / lh)) if lh else 1
        if t['tag'] in ('B', 'SPAN') and cont:  # 칸 안의 짧은 글(글 길이만큼만 자리를 잡는 꼴) — 칸 폭 전체를 글 자리로
            sx_, sw_ = cont['rect'][0] + 6, cont['rect'][2] - 12
        elif t['tag'] in ('B', 'SPAN'):
            sx_, sw_ = tx - 30, tw_ + 60
        else:
            sx_, sw_ = tx + t['pad'][0], tw_ - t['pad'][0] - t['pad'][2]
        extra = 0
        if lh and cont and not any(o is not t and o['cont'] is cont and o['rect'][1] > ty + th - 1 for o in texts):
            extra = max(0, int((cont['rect'][1] + cont['rect'][3] - 10 - (ty + th)) // lh))      # 그 칸 아래쪽에 빈 자리가 있으면 줄을 더 써도 된다
        f = fit(runs, sw_, html + extra, balance=center)
        hh = max(th, f['n'] * lh) if lh else th
        T(slide, sx_, ty, sw_, hh, runs, name, 'c' if center else 'l', lh=lh, force=(f['spc'], f['scale']), max_lines=html + extra, balance=center)
    return links


# ───────────── 아래: 안내 줄 · ◀ 이전 · 점 · 다음 ▶ ─────────────
def nav(slide, dots, busy, first, last, next_feat=False):
    """안내 줄과 단추의 폭을 글에 맞춘다(원본 치수로 고정하면 실제 글꼴에서 글이 알약 밖으로 나갔다). 자리(y811 · y853)와 점 간격은 원본 그대로.
    dots = (점 개수, 지금 몇 번째) · next_feat = 그 기능의 마지막 단계라 단추 글이 「다음 기능 ▶」 인지"""
    n_steps, si = dots
    links = {}
    if last:
        ic, t, fill, col = None, '끝까지 보셨어요 · 기능 이름을 누르면 다시 볼 수 있어요', '0b4fa3', 'FFFFFF'
    elif busy:
        ic, t, fill, col = '⏳', '화면이 넘어가는 중이에요 · 끝나면 눌러 주세요', 'FFFFFF', '5a6a80'
    else:
        ic, t, fill, col = '👆', '화면을 누르면 다음으로', '0b4fa3', 'FFFFFF'
    runs = R(t, 14, col, True)
    w = one_w(runs) + 2 * 20 + (14 * 1.45 if ic else 0)
    hx = B.STAGE_CX - w / 2
    hs = box(slide, hx, 811, w, 34, fill=fill, radius=17, name='!!hint')
    shadow(hs, 12, 4, 18)
    if ic:
        icon_text(slide, hx, 811, w, 34, ic, runs, '!!hint', sh=hs, pad=20)
    else:
        T(slide, 0, 0, 0, 0, runs, '!!hint', 'c', sh=hs, max_lines=1, width=w - 30)
    t1, t2 = R('◀ 이전', 15, 'FFFFFF', True), R('다음 기능 ▶' if next_feat else '다음 ▶', 15, 'FFFFFF', True)
    bw, bw2 = one_w(t1) + 34, one_w(t2) + 34
    gap = n_steps * 17 + 14
    x0 = B.STAGE_CX - (bw + gap + bw2) / 2
    b1 = pill(slide, x0, 853, bw, 39, t1, 'b8c3d3' if first else '0b4fa3', '!!bprev')
    for i in range(n_steps):
        on = i == si
        d = slide.shapes.add_shape(MSO_SHAPE.OVAL, px(x0 + bw + 10 + i * 17 - (1.4 if on else 0)), px(867 - (1.4 if on else 0)), px(13.8 if on else 11), px(13.8 if on else 11))
        d.fill.solid(); d.fill.fore_color.rgb = rgb('0b4fa3' if on else 'c3cddb'); d.line.fill.background(); no_effect(d); d.name = '!!dot%d' % i
    b2 = pill(slide, x0 + bw + gap, 853, bw2, 39, t2, 'b8c3d3' if last else '0b4fa3', '!!bnext')
    if not first:
        links[('prev',)] = [b1]
    if not last:
        links[('nextstep',)] = [b2]
    return links


# ───────────── 슬라이드 한 장 ─────────────
def draw(prs, NAV, st, F, rec, stats):
    """장면 하나를 슬라이드 한 장으로. @returns (슬라이드, {눌러서 갈 곳: [도형…]})"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = RGBColor(*BG)
    SLIDE_NO[0] += 1
    LOG.append({})
    rest = F['hold'] is None
    first, last = st['bar']['prevOff'], st['bar']['nextOff']
    links = {}
    if rest:            # 바깥 빈 곳: 왼쪽 = 이전 · 오른쪽 = 다음 (넘어가는 중인 장에는 두지 않는다)
        if first:
            links[('next',)] = [box(slide, 260, 60, 1340, 840, fill='eef2f7', alpha=0, name='!!hotR')]
        else:
            links[('prev',)] = [box(slide, 260, 60, GROUP_CX - 260, 840, fill='eef2f7', alpha=0, name='!!hotL')]
            if not last:
                links[('next',)] = [box(slide, GROUP_CX, 60, 1600 - GROUP_CX, 840, fill='eef2f7', alpha=0, name='!!hotR')]
    hot = []
    if st['dgDump']:
        for k_, v in diagram(slide, st).items():
            links.setdefault(k_, []).extend(v)
        if not last:
            hot.append(st['dg']['rect'])
    else:
        for j, (P, Fp) in enumerate(zip(st['phones'], F['phones'])):
            hot.append(phone(slide, j, P, Fp, rec))
    single = len(st['phones']) == 1
    for k_, v in chrome(slide, NAV, st, title_icon_y(title_fit(st, single)['n'])).items():
        links.setdefault(k_, []).extend(v)
    title_block(slide, st, single)
    aside(slide, st, stats)
    for k_, v in nav(slide, (st['bar']['dots'], st['bar']['on']), not rest, first=first, last=last, next_feat='기능' in st['bar']['next']).items():
        links.setdefault(k_, []).extend(v)
    if rest and not last:       # 휴대폰(또는 구조도) 위를 덮는 안 보이는 단추 — 그 위의 네모 · 말풍선을 눌러도 다음으로 가게 맨 위에 둔다
        for n, (hx, hy, hw, hh) in enumerate(hot):
            links.setdefault(('next',), []).append(box(slide, hx, hy, hw, hh, fill='eef2f7', alpha=0, radius=20, name='!!hotP%d' % n))
    return slide, links


def thin(frames, least=100):
    """너무 짧은 장면(글자가 한 자씩 찍히는 0.03초짜리 등)을 다음 장면과 합쳐 least 밀리초 이상이 되게 한다 — 그림은 뒤의 것을 쓰고 시간은 더한다"""
    out = []
    for f in frames:
        if out and f['hold'] is not None and out[-1]['hold'] is not None and out[-1]['hold'] < least:
            out[-1] = dict(f, hold=out[-1]['hold'] + f['hold'])
        else:
            out.append(dict(f))
    return out


def timing(hold, first):
    """장면에 머문 시간 → (모핑 길이, 그 뒤 기다림). 멈춰 기다리는 장면(hold None)은 스스로 넘어가지 않는다"""
    if hold is None:
        return (600 if first else 450), None
    if first:
        d = int(max(250, min(600, hold)))
    else:
        d = int(hold) if hold < 240 else int(min(450, hold / 2))
    return d, int(max(0, hold - d))


def build(rec, kiosk, out, only=None):
    data = json.load(open(os.path.join(rec, 'frames.json'), encoding='utf-8'))
    NAV, steps = data['nav'], data['steps']
    if only:                # 시험용: 고른 기능만(왼쪽 목록에서 빠진 기능을 누르면 아무 일도 없다)
        steps = [s for s in steps if s['id'] in only]
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    made, stats = [], []      # made: (slide, links, 단계 번호, 머무는 시간, 그 단계의 첫 장인가)
    del LOG[:], PROBLEMS[:]
    SLIDE_NO[0] = 0
    for n, st in enumerate(steps):
        for j, F in enumerate(thin(st['frames'])):
            slide, links = draw(prs, NAV, st, F, rec, stats if j == 0 else [])
            made.append((slide, links, n, F['hold'], j == 0))
    step_first, feat_first = {}, {}
    for i, m in enumerate(made):
        step_first.setdefault(m[2], i)
        feat_first.setdefault(steps[m[2]]['fi'], i)
    for i, (slide, links, n, hold, first) in enumerate(made):
        tgt = {('next',): i + 1 if i + 1 < len(made) else None, ('prev',): step_first.get(n - 1), ('nextstep',): step_first.get(n + 1)}
        for k, shapes in links.items():
            t = feat_first.get(k[1]) if k[0] == 'feat' else tgt[k]
            if t is None:
                continue
            for sh in shapes:
                sh.click_action.target_slide = made[t][0]
        transition(slide, *timing(hold, first))
    if kiosk:
        for part in prs.part.package.iter_parts():
            if str(part.partname) == '/ppt/presProps.xml':
                x = part.blob.decode('utf-8')
                assert '<p:showPr' not in x
                x = re.sub(r'(<p:presentationPr[^>]*>)', r'\1<p:showPr showNarration="1" useTimings="1"><p:kiosk restart="86400000"/><p:sldAll/></p:showPr>', x, count=1)
                part._blob = x.encode('utf-8')
                break
        else:
            raise SystemExit('presProps.xml 을 찾지 못함')
    prs.save(out)
    json.dump(LOG, open(os.path.join(rec, os.path.basename(out) + '.texts.json'), 'w', encoding='utf-8'), ensure_ascii=False)      # check_text.py 가 읽는다
    small = [c for c in stats if c[2] < 1]
    print(os.path.basename(out), '단계', len(steps), '슬라이드', len(made), '화면 그림', len(_jpg), '크기', round(os.path.getsize(out) / 1e6, 2), 'MB')
    print('  설명 카드: 글자를 줄여야 들어간 단계', len(small), small, '· 가장 긴 카드', max(c[3] for c in stats), 'px (화면에 들어가는 높이', STAGE_BOTTOM - STAGE_TOP, ')')
    print('  끝내 칸에 못 넣은 글:', len(PROBLEMS), PROBLEMS[:20])
    return made


if __name__ == '__main__':
    REC = sys.argv[1]
    if len(sys.argv) > 3:       # 시험용: python3 build_full.py <기록 폴더> <기능 id,…> <결과 파일>
        build(REC, True, sys.argv[3], only=sys.argv[2].split(','))
        sys.exit()
    build(REC, True, os.path.join(HERE, 'SEAGNAL_새기능_PPT_전체판_앱처럼.pptx'))
    build(REC, False, os.path.join(HERE, 'SEAGNAL_새기능_PPT_전체판_일반.pptx'))
