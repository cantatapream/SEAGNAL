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

[연계] 그리기 도우미(글상자 · 알약 · 설명 카드 치수 · 모핑 전환)는 build_ppt.py(시험판)의 것을 그대로 쓴다
       기록 형식은 record.js 머리말 · 자리 좌표는 전부 원본 1600×900 화면에서 잰 값(1px = 7620 EMU)
"""
import io, os, re, sys, json
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from lxml import etree
import build_ppt as B
from build_ppt import (HERE, FONT, FONT_T, EMOJI, EMO_DIR, BG, FOOT, STAGE_TOP, STAGE_BOTTOM, GROUP_CX, px, fpt, rgb, set_font, keep_words, tf_setup,
                       no_effect, shadow, glow, box, label, pill, icon_pill, tw, lines, cell_left_bar, title_icon_y, nav, transition)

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
    """이모지 한 개를 그림으로 넣는다(없으면 만들어서). [연계] build_ppt.emoji 를 이것으로 바꿔 끼운다 — icon_pill · nav 가 함께 쓴다"""
    pic = slide.shapes.add_picture(emo_png(ch), px(x), px(y), px(size), px(size))
    if name:
        pic.name = name
    return pic


def emit(par, text, size_px, color='1b2430', bold=False, face=FONT, strike=False):
    """글 한 토막을 문단에 넣는다. 그림문자는 그림문자 글꼴로, 🔺 는 빨간 ▲ 로, ➜ 는 → 로."""
    text = text.replace('️', '').replace('➜', '→')
    buf, kind = '', None

    def flush():
        if not buf:
            return
        r = par.add_run()
        r.text = '▲' * len(buf) if kind == 'tri' else buf
        set_font(r, size_px, False if kind == 'emo' else bold, 'e03131' if kind == 'tri' else color, EMOJI if kind == 'emo' else FONT if kind == 'tri' else face)
        if strike:
            r._r.get_or_add_rPr().set('strike', 'sngStrike')
    for ch in text:
        k = 'tri' if ch == TRI else 'emo' if is_emo(ch) else 'txt'
        if k != kind:
            flush(); buf, kind = '', k
        buf += ch
    flush()


def add_runs(par, text, size_px, color='1b2430', bold=False, bold_color=None, face=FONT):
    """'보통 **굵게** 보통' 꼴의 글을 문단에 넣는다. [연계] build_ppt.add_runs 를 이것으로 바꿔 끼운다(★ ☆ 를 그림문자 글꼴로 보내지 않게)"""
    for i, seg in enumerate(text.split('**')):
        if seg:
            emit(par, seg, size_px, bold_color if (i % 2 and bold_color) else color, bold or i % 2 == 1, face)


B.emoji, B.add_runs = emoji, add_runs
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


# ───────────── 공통 틀: 위 띠 · 왼쪽 목록 · 왼쪽 위 제목 ─────────────
def chrome(slide, NAV, st, icon_y):
    """위 띠 · 왼쪽 목록(기능 20줄 — 원본은 스크롤되지만 슬라이드는 못 하므로 한 화면에 들어가게 줄 높이를 줄였다) · 왼쪽 위 묶음 이름과 아이콘.
    @returns {('feat', 기능번호): [도형…]} — 누르면 그 기능으로 가게 나중에 잇는다"""
    links = {}
    top = box(slide, 0, 0, 1600, 60, fill='0b2a5b', name='!!top')
    top.fill.gradient(); top.fill.gradient_angle = 0
    top.fill.gradient_stops[0].color.rgb = rgb('0b2a5b'); top.fill.gradient_stops[1].color.rgb = rgb('13508f')
    label(slide, 24, 12, 140, 36, 'SEA:GNAL', 22, 'FFFFFF', True, name='!!brand')
    label(slide, 160, 14, 520, 34, '새 기능 둘러보기 · 2026년 4월 ~ 12월 업데이트', 15, 'dbe7f7', name='!!brandsub')
    label(slide, 880, 14, 696, 34, '**휴대폰 화면을 누르면** 다음으로 · 휴대폰 바깥 **왼쪽 = 이전** · **오른쪽 = 다음**', 12.5, 'dbe7f7', align=PP_ALIGN.RIGHT, name='!!tophelp', bold_color='9fe0ff')
    box(slide, 0, 60, 260, 840, fill='FFFFFF', name='!!side')
    box(slide, 259, 60, 1, 840, fill='d7dee8', name='!!sideln')
    y, g = 64, 0
    for it in NAV:
        if 'grp' in it:
            label(slide, 18, y + 3, 230, 18, it['grp'], 11.5, '6b7a90', True, name='!!grp%d' % g)
            y += 21; g += 1
            continue
        i, on = it['i'], it['i'] == st['fi']
        room = 195 - (36 if it['isNew'] else 0)
        long = tw(it['name'], 13) * 1.1 > room            # 한 줄에 안 들어가는 이름은 작은 글씨 두 줄로(원본도 두 줄로 접힌다) · 1.1 = 글꼴 차이 여유
        row = box(slide, 10, y, 239, 31, fill='e3edfb' if on else 'FFFFFF', radius=8, name='!!mi%d' % i)
        tf = tf_setup(row, wrap=long, m=(40, 0, 239 - 40 - room, 0))
        tf.paragraphs[0].alignment = PP_ALIGN.LEFT
        if long:
            keep_words(tf.paragraphs[0]); tf.paragraphs[0].line_spacing = Pt(13.5 * .6)
        add_runs(tf.paragraphs[0], it['name'], 11.5 if long else 13, '0b4fa3' if on else '1b2430', on)
        sq = box(slide, 18, y + 4.5, 22, 22, fill='0b4fa3' if on else 'edf1f7', radius=6, name='!!mic%d' % i)
        em = emoji(slide, it['icon'], 22.5, y + 9, 13, '!!mie%d' % i)
        sh = [row, sq, em]
        if it['isNew']:
            sh.append(pill(slide, 213, y + 8, 30, 15, 'NEW', 9, 'e8590c', name='!!min%d' % i))
        links[('feat', i)] = sh
        y += 33
    assert y <= 896, '왼쪽 목록이 화면을 넘는다: %d' % y
    label(slide, 282, 76, 400, 20, st['ttl']['g'], 13, '6b7a90', True, name='!!tg')
    box(slide, 282, icon_y, 40, 40, fill='0b4fa3', radius=10, name='!!tic')
    emoji(slide, st['ttl']['icon'], 291, icon_y + 9, 22, '!!tie')
    return links


def wrap_name(name, limit):
    """기능 이름을 limit 폭 안에 들어가게 줄로 나눈다(제목 글꼴의 넉넉한 폭 어림으로). 「·」 는 앞 낱말에 붙여 줄 첫머리에 오지 않게 한다.
    예) wrap_name('위험지형 · 금지구역 · 항행경보', 195) → ['위험지형 ·', '금지구역 ·', '항행경보']"""
    W = lambda s: tw(s, 24, True)
    if W(name) <= limit:
        return [name]
    units = []
    for wd in name.split(' '):
        if wd == '·' and units:
            units[-1] += ' ·'
        else:
            units.append(wd)
    out, cur = [], ''
    for u in units:
        t = (cur + ' ' + u) if cur else u
        if cur and W(t) > limit:
            out.append(cur); cur = u
        else:
            cur = t
    out.append(cur)
    if len(out) == 2:           # 두 줄이면 두 줄 길이가 비슷하게 나눈다
        best = min(range(1, len(units)), key=lambda i: max(W(' '.join(units[:i])), W(' '.join(units[i:]))))
        out = [' '.join(units[:best]), ' '.join(units[best:])]
    assert max(W(l) for l in out) <= limit, '기능 이름 한 줄이 너무 길다: %s' % out
    return out


def title_block(slide, st, single):
    """왼쪽 위 기능 이름과 「몇 번째 · 무엇」 알약. 휴대폰 한 대 화면에서는 이름이 휴대폰(x547)에 닿지 않게 줄을 나눈다. @returns 이름 줄 수"""
    nm = wrap_name(st['ttl']['name'], 195) if single else [st['ttl']['name']]
    nl = len(nm)
    if nl == 1:
        label(slide, 332, 101, 215 if single else 560, 40, nm[0], 24, '0b2a5b', name='!!tn', face=FONT_T)
    else:
        label(slide, 332, 101, 215, nl * 31.2 + 2, '\n'.join(nm), 24, '0b2a5b', name='!!tn', anchor=MSO_ANCHOR.TOP, spacing=Pt(31.2 * .6), face=FONT_T)
    s = st['ttl']['s']
    w = tw(s, 15) + 24
    if single and 282 + w > 541:
        print('  ⚠알약이 휴대폰에 닿을 수 있음:', st['id'], st['si'] + 1, s, round(282 + w))
    pill(slide, 282, 151 if nl == 1 else 101 + nl * 31.2 + 10, w, 31, s, 15, 'e3edfb', '0b4fa3', name='!!ts')
    return nl


# ───────────── 오른쪽 설명 카드 ─────────────
def run_par(par, runs, size, color, bold_color, small=13):
    """기록한 글 토막 목록 [{t, b, s}] 을 문단에 넣는다('\\n' 토막은 줄바꿈)"""
    for r in runs:
        if r['t'] == '\n':
            par.add_line_break()
        else:
            emit(par, r['t'], small if r.get('s') else size, bold_color if r.get('b') else color, bool(r.get('b')))


def nlines(runs, size, width):
    return sum(lines(part, size, width) for part in ''.join(r['t'] for r in runs).split('\n'))


def aside(slide, st, check):
    """오른쪽 설명 카드를 기록한 글 그대로 그린다. 치수(글자 크기 · 줄 간격 · 칸 사이 띄움)는 build_ppt.aside 와 같다 — 원본 CSS 값.
    @param check 원본 카드 높이와 어림 높이의 차이를 모아 두는 목록(줄 수 어림이 원본과 같은지 보는 검사용)"""
    A = st['aside']
    x, y, w = A['rect'][0], A['rect'][1], A['rect'][2]
    pad = 24
    iw = w - pad * 2
    head = '%s — %s' % (st['ttl']['name'], A['title'])
    rows = [('head', head, 19 * lines('가 ' + head, 13, iw) + 6), ('chip', '', 35), ('h', A['h'], 29.7 * lines(A['h'], 22, iw, True) + 12)]
    cur = []

    def flush():
        if cur:
            hh = 0
            for n_, b in enumerate(cur):
                li = b['k'] == 'li'
                hh += nlines(b['runs'], 15.5, iw - (20 if li else 0)) * 27.125 + (5 if li and n_ + 1 < len(cur) and cur[n_ + 1]['k'] == 'li' else 10)
            rows.append(('body', list(cur), hh)); cur.clear()
    for b in A['blocks']:
        if b['k'] in ('p', 'li'):
            cur.append(b)
        else:
            assert b['k'] in ('good', 'note'), b['k']
            flush()
            rows.append((b['k'], b['runs'], nlines(b['runs'], 15.5 if b['k'] == 'good' else 13.5, iw - 28) * (27.125 if b['k'] == 'good' else 23.625) + 16))
            rows.append(('gap', '', 10))
    flush()
    rows.append(('gap', '', 16))
    rows.append(('foot', FOOT, lines(FOOT, 11.5, iw) * 17.25))
    total = sum(r[2] for r in rows) + pad + 12
    check.append((st['id'], st['si'] + 1, round(total - A['rect'][3], 1)))
    y = max(STAGE_TOP, min(y, STAGE_BOTTOM - total))
    card = box(slide, x, y, w, total, fill='FFFFFF', line='d7dee8', lw=1, radius=18, name='!!aside')
    shadow(card, 26, 10, 12)
    gf = slide.shapes.add_table(len(rows), 3, px(x + 1), px(y + pad), px(w - 2), px(sum(r[2] for r in rows)))
    gf.name = '!!desc'
    tbl = gf.table
    tblPr = tbl._tbl.tblPr
    for a in ('firstRow', 'bandRow'):
        tblPr.set(a, '0')
    sid = tblPr.find(qn('a:tableStyleId'))
    if sid is None:
        sid = etree.SubElement(tblPr, qn('a:tableStyleId'))
    sid.text = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'
    tbl.columns[0].width = tbl.columns[2].width = px(pad - 1)
    tbl.columns[1].width = px(iw)
    cy, chip_y = y + pad, None
    LH = lambda v: Pt(v * .6)
    for i, (k, t, hh) in enumerate(rows):
        tbl.rows[i].height = px(hh)
        for side in (0, 2):
            sc_ = tbl.cell(i, side)
            sc_.margin_left = sc_.margin_right = sc_.margin_top = sc_.margin_bottom = 0
            sc_.fill.solid(); sc_.fill.fore_color.rgb = rgb('FFFFFF')
            add_runs(sc_.text_frame.paragraphs[0], ' ', 2)
        c = tbl.cell(i, 1)
        c.margin_left = c.margin_right = c.margin_top = c.margin_bottom = 0
        c.vertical_anchor = MSO_ANCHOR.TOP
        c.fill.solid(); c.fill.fore_color.rgb = rgb('FFFFFF')
        tf = c.text_frame; tf.word_wrap = True
        p0 = tf.paragraphs[0]
        if k == 'head':
            keep_words(p0); p0.line_spacing = LH(19); add_runs(p0, t, 13, '6b7a90', True)
            p0._p.get_or_add_pPr().set('indent', str(int(19 * 7620)))
            emoji(slide, st['ttl']['icon'], x + pad, cy + 2, 14, '!!heade')
        elif k == 'chip':
            chip_y = cy
            add_runs(p0, ' ', 4)
        elif k == 'h':
            keep_words(p0); p0.line_spacing = LH(29.7); add_runs(p0, t, 22, '1b2430', face=FONT_T)
        elif k == 'body':
            for j, b in enumerate(t):
                p = p0 if j == 0 else tf.add_paragraph()
                li = b['k'] == 'li'
                keep_words(p); p.line_spacing = LH(27.125)
                p.space_after = Pt((5 if li and j + 1 < len(t) and t[j + 1]['k'] == 'li' else 10) * .6)
                if li:
                    pPr = p._p.get_or_add_pPr(); pPr.set('marL', str(int(20 * 7620))); pPr.set('indent', str(int(-14 * 7620)))
                    etree.SubElement(pPr, qn('a:buChar')).set('char', '•')
                run_par(p, b['runs'], 15.5, '1b2430', '0b4fa3')
        elif k in ('good', 'note'):
            c.fill.solid(); c.fill.fore_color.rgb = rgb('ecf8ef' if k == 'good' else 'fff8e1')
            c.margin_left = px(16); c.margin_right = px(12); c.margin_top = px(8); c.margin_bottom = px(8)
            cell_left_bar(c, '2f9e44' if k == 'good' else 'e8a30c')
            keep_words(p0); p0.line_spacing = LH(27.125 if k == 'good' else 23.625)
            run_par(p0, t, 15.5 if k == 'good' else 13.5, '1b2430' if k == 'good' else '5b4a17', '0b4fa3', small=11.5)
        elif k == 'foot':
            keep_words(p0); p0.line_spacing = LH(17.25)
            add_runs(p0, t, 11.5, '8692a3')
        else:
            add_runs(p0, ' ', 2)
        cy += hh
    m = re.match(r'rgba?\((\d+), (\d+), (\d+)', A['chipBg'])
    pill(slide, x + pad, chip_y, tw(A['chip'], 13) + 22, 25, A['chip'], 13, hexc([int(v) for v in m.groups()]), name='!!chip')


# ───────────── 휴대폰 ─────────────
def icon_label(slide, x, y, w, h, text, size, color, bold, center, name, face=FONT):
    """한 줄 글. 그림문자로 시작하면 그 글자는 그림으로 넣고 나머지 글을 옆에 둔다. @returns [도형…]"""
    ic, rest = lead_emoji(text)
    if not ic:
        return [label(slide, x, y, w, h, text, size, color, bold, align=PP_ALIGN.CENTER if center else PP_ALIGN.LEFT, name=name, wrap=False, face=face)]
    isz, gap = size * 1.15, size * .3
    xs = x + (w - (isz + gap + tw(rest, size))) / 2 if center else x
    tb = box(slide, xs, y, max(10, x + w - xs), h, name=name)          # 글상자가 아니라 도형 — 줄바꿈 없는 글상자는 프로그램마다 놓는 자리가 달랐다
    tf = tf_setup(tb, m=(isz + gap, 0, 0, 0))
    tf.paragraphs[0].alignment = PP_ALIGN.LEFT
    emit(tf.paragraphs[0], rest, size, color, bold, face)
    return [tb, emoji(slide, ic, xs, y + (h - isz) / 2, isz, name + 'e')]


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
    for n, t in enumerate(F['tips']):
        fs = 14 * k
        w, h = max(t['w'] * k, tw(t['text'], fs) + 22 * k), t['h'] * k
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
        icon_label(slide, x, y, w, h, t['text'], fs, '10233f', True, True, '!!tipt%d_%d' % (j, n))
    if P['cap']:
        cx_, cy_, cw_, ch_ = P['cap']['rect']
        w = max(cw_, tw(P['cap']['text'], 16) + 28)
        pill(slide, cx_ + cw_ / 2 - w / 2, cy_, w, ch_, P['cap']['text'], 16, '7b8494' if P['cap']['old'] else '0b6fd6', name='!!cap%d' % j)
    return (x0, y0, 414 * k, 868 * k)


# ───────────── 구조도(휴대폰 대신 흰 카드에 칸과 글) ─────────────
def diagram(slide, st):
    """구조도 화면을 기록한 칸 · 글 그대로 도형으로 그린다. @returns {('feat', n): [도형…]} — 마무리 화면의 기능 이름 · 「처음부터 다시 보기」"""
    D, links = st['dgDump'], {}
    x, y, w, h = st['dg']['rect']
    card = box(slide, x, y, w, h, fill='FFFFFF', radius=20, name='!!dg')
    shadow(card, 28, 10, 14)
    for n, b in enumerate(D['boxes']):
        bx, by, bw, bh = b['rect']
        sh = box(slide, bx, by, bw, bh, fill=hexc(b['bg']) if b['bg'] else None, line=hexc(b['bc']) if b['bc'] else None, lw=b['bw'] or 1,
                 radius=min(b['rad'], bh / 2) if b['rad'] else None, name='!!dgb%d' % n)
        if b['go'] is not None:
            links.setdefault(('feat', b['go']), []).append(sh)
    inside = lambda r, b: b[0] - 1 <= r[0] + r[2] / 2 <= b[0] + b[2] + 1 and b[1] - 1 <= r[1] + r[3] / 2 <= b[1] + b[3] + 1
    for n, t in enumerate(D['texts']):
        name = '!!dgt%d' % n
        tx, ty, tw_, th = t['rect']
        cls = t['cls'].split(' ')[0]
        if cls == 'ar':                         # 칸 사이 화살표 — 글자 대신 도형으로(글꼴에 없는 기호라 깨질 수 있다)
            a = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, px(tx + 1), px(ty + th / 2 - 8), px(20), px(16))
            a.fill.solid(); a.fill.fore_color.rgb = rgb(hexc(t['runs'][0]['color'])); a.line.fill.background(); no_effect(a); a.name = name
            continue
        cont = [b for b in D['boxes'] if inside(t['rect'], b['rect'])]
        cont = min(cont, key=lambda b: b['rect'][2] * b['rect'][3]) if cont else None
        go = cont['go'] if cont and cont['go'] is not None else None
        center = t['align'] == 'center' or t['tag'] == 'BUTTON'
        runs = t['runs']
        plain = ''.join(r['t'] for r in runs)
        face = FONT_T if t['tag'] == 'H3' else FONT
        made = []
        if lead_emoji(plain)[0] and len(runs) == 1:          # 그림문자로 시작하는 한 줄(기능 이름 칩 · 안내 줄 · 다시 보기 단추)
            r = runs[0]
            made = icon_label(slide, tx + t['pad'][0], ty, tw_ - t['pad'][0] - t['pad'][2], th, plain, r['size'], hexc(r['color']), r['b'], center or go is not None, name, face)
        else:
            if t['tag'] in ('B', 'SPAN') and cont:              # 칸 안의 짧은 글 — 글꼴이 달라 조금 길어져도 되게 칸 폭 전체를 글 자리로
                tx, tw_ = cont['rect'][0] + 4, cont['rect'][2] - 8
            elif t['tag'] in ('B', 'SPAN'):
                tx, tw_ = tx - 30, tw_ + 60
            tb = slide.shapes.add_textbox(px(tx), px(ty), px(tw_), px(th))
            multi = bool(t['lh'] and th > t['lh'] * 1.5)
            tf = tf_setup(tb, MSO_ANCHOR.TOP if multi else MSO_ANCHOR.MIDDLE, True, (t['pad'][0], 0, t['pad'][2], 0))
            par = tf.paragraphs[0]
            for r in runs:
                if r['t'] == '\n':
                    par = tf.add_paragraph(); continue
                emit(par, r['t'], r['size'], hexc(r['color']), r['b'] and face == FONT, face, r['strike'])
            for par in tf.paragraphs:
                par.alignment = PP_ALIGN.CENTER if center else PP_ALIGN.LEFT
                keep_words(par)
                if multi:
                    par.line_spacing = Pt(t['lh'] * .6)
            tb.name = name
            made = [tb]
        if go is not None:
            links.setdefault(('feat', go), []).extend(made)
    return links


# ───────────── 슬라이드 한 장 ─────────────
def draw(prs, NAV, st, F, rec, check):
    """장면 하나를 슬라이드 한 장으로. @returns (슬라이드, {눌러서 갈 곳: [도형…]})"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = RGBColor(*BG)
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
    nl = len(wrap_name(st['ttl']['name'], 195)) if single else 1
    for k_, v in chrome(slide, NAV, st, title_icon_y(nl)).items():
        links.setdefault(k_, []).extend(v)
    title_block(slide, st, single)
    aside(slide, st, check)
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
    made, check = [], []      # made: (slide, links, 단계 번호, 머무는 시간, 그 단계의 첫 장인가)
    for n, st in enumerate(steps):
        for j, F in enumerate(thin(st['frames'])):
            slide, links = draw(prs, NAV, st, F, rec, check if j == 0 else [])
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
    diff = [c for c in check if abs(c[2]) > 1]
    print(os.path.basename(out), '단계', len(steps), '슬라이드', len(made), '화면 그림', len(_jpg), '크기', round(os.path.getsize(out) / 1e6, 2), 'MB')
    print('  설명 카드 높이가 원본과 다른 단계(줄 수 어림 차이):', len(diff), '/', len(check), diff[:40])
    return made


if __name__ == '__main__':
    REC = sys.argv[1]
    if len(sys.argv) > 3:       # 시험용: python3 build_full.py <기록 폴더> <기능 id,…> <결과 파일>
        build(REC, True, sys.argv[3], only=sys.argv[2].split(','))
        sys.exit()
    build(REC, True, os.path.join(HERE, 'SEAGNAL_새기능_PPT_전체판_앱처럼.pptx'))
    build(REC, False, os.path.join(HERE, 'SEAGNAL_새기능_PPT_전체판_일반.pptx'))
