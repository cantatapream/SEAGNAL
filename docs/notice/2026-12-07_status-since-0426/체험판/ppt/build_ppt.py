# -*- coding: utf-8 -*-
"""
체험판(HTML) → 파워포인트 시험판 만들기 (2026-12-10, 사용자 요청: 「html 파일을 ppt 모핑 입혀서 … 몇 장을 예시로 만들어볼래?」)

무엇을 하나(초보자용):
  ../img/ 의 실제 앱 화면 사진으로 슬라이드를 만들고, 슬라이드 사이에 「모핑」 전환을 넣는다.
  화면 3가지(관제구역 확대 · 사고분석 그래프 탭 · 내 위치 GPS)만 옮긴 시험판이다.
  글꼴은 윈도우 기본 글꼴 「맑은 고딕」(사용자 지시: 「윈도우에 기본적으로 내장되어 있는 폰트로」).

쓰는 법:
  python3 build_ppt.py            → SEAGNAL_새기능_PPT_시험판_앱처럼.pptx (키오스크: 누르는 자리만 반응)
                                     SEAGNAL_새기능_PPT_시험판_일반.pptx   (보통 슬라이드 쇼: 키보드 · 아무 데나 클릭으로도 넘어감)

[연계] 사진 ../img/*.webp · 자리 좌표와 문구는 ../src.html 의 R · FEATURES 에서 옮김(390×844 휴대폰 화면 기준 픽셀)
       좌표계: 슬라이드 = HTML 1600×900 화면과 같은 비율. 1px = 1/120 인치(= 7620 EMU), 글자 1px = 0.6pt
"""
import io, os, re, sys, math, copy
from PIL import Image, ImageDraw, ImageFilter
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, '..', 'img')
FONT = '맑은 고딕'          # 내용 글
FONT_T = 'HY헤드라인M'      # 제목류(왼쪽 위 기능 이름 · 설명 칸 제목 · 시작/마무리 큰 제목) — 글꼴 자체가 굵어 「굵게」는 켜지 않는다
EMOJI = 'Segoe UI Emoji'
EMO_DIR = os.path.join(HERE, 'emoji')      # 이모지 그림(PNG). 글자로 넣으면 PC·프로그램에 따라 흑백이 되거나 네모로 깨져서 그림으로 넣는다
BG = (238, 242, 247)

px = lambda v: Emu(int(round(v * 7620)))
fpt = lambda v: Pt(round(v * 0.6 * 2) / 2)          # 글자 px → pt(0.5pt 단위)
rgb = lambda h: RGBColor.from_string(h.lstrip('#').upper())

# ───────────── 자리 좌표(../src.html 의 R 에서 옮김) ─────────────
R = dict(
    vtsZ86=[120, 290, 270, 190], vtsZ10=[110, 285, 280, 160],
    gpsBtnZ=[66, 60, 48, 42], gpsBtnV=[66, 55, 48, 42], gpsToastZ=[97, 662, 195, 42], gpsToastV=[97, 702, 195, 42],
    gpsDotZ=[160, 380, 60, 70], gpsDotV=[160, 404, 60, 70],
    statCard0=[14, 315, 362, 264], statTabRow0=[14, 269, 362, 35], statCard=[14, 322, 362, 264], statTabRow=[14, 276, 362, 35],
    tab=dict(trend=[18, 273, 71, 28], month=[89, 280, 70, 28], hourly=[160, 280, 70, 28], weekday=[230, 280, 71, 28], org=[301, 280, 71, 28]),
)

# ───────────── 휴대폰 사진 굽기: 테두리 · 그림자 · 어둡게 가리기(밝힐 자리만 뚫음)를 사진 한 장으로 ─────────────
M = 44          # 휴대폰 둘레 여백(그림자 자리, 휴대폰 화면 기준 px)
_cache = {}


def bake(key, spots, scale):
    """휴대폰 한 대 그림을 만든다. 예: bake('e_g_vts0', [[66,55,48,42]], 2.0) → JPEG 바이트
    @param key   ../img/<key>.webp
    @param spots 밝혀 둘 자리 목록(없으면 가리지 않음)
    @param scale 휴대폰 화면 1px 을 몇 화소로 그릴지
    [연계] HTML 의 .phone(414×868, 모서리 46) · .screen(390×844, 모서리 34) · 가림 색 rgba(3,9,22,.6) 과 같게"""
    ck = (key, tuple(map(tuple, spots)), scale)
    if ck in _cache:
        return _cache[ck]
    S = scale
    W, H = int((414 + 2 * M) * S), int((868 + 2 * M) * S)
    cv = Image.new('RGB', (W, H), BG)
    # 그림자
    sh = Image.new('L', (W, H), 0)
    ImageDraw.Draw(sh).rounded_rectangle([M * S, (M + 12) * S, (M + 414) * S, (M + 868 + 10) * S], radius=46 * S, fill=92)
    sh = sh.filter(ImageFilter.GaussianBlur(13 * S))
    cv.paste(Image.new('RGB', (W, H), (10, 30, 60)), (0, 0), sh)
    # 테두리(3배로 그려 줄여 모서리를 매끈하게)
    A = 3
    bz = Image.new('RGBA', (414 * A, 868 * A), (0, 0, 0, 0))
    d = ImageDraw.Draw(bz)
    d.rounded_rectangle([0, 0, 414 * A - 1, 868 * A - 1], radius=46 * A, fill=(42, 52, 66, 255))
    d.rounded_rectangle([2 * A, 2 * A, 414 * A - 1 - 2 * A, 868 * A - 1 - 2 * A], radius=44 * A, fill=(16, 21, 29, 255))
    bz = bz.resize((int(414 * S), int(868 * S)), Image.LANCZOS)
    cv.paste(bz, (int(M * S), int(M * S)), bz)
    # 화면
    ph = Image.open(os.path.join(IMG, key + '.webp')).convert('RGB').resize((int(390 * S), int(844 * S)), Image.LANCZOS)
    if spots:
        mk = Image.new('L', (390 * A, 844 * A), 153)                      # 0.6
        md = ImageDraw.Draw(mk)
        for x, y, w, h in spots:
            md.rounded_rectangle([x * A, y * A, (x + w) * A, (y + h) * A], radius=10 * A, fill=0)
        mk = mk.resize(ph.size, Image.LANCZOS)
        ph.paste(Image.new('RGB', ph.size, (3, 9, 22)), (0, 0), mk)
    sm = Image.new('L', (390 * A, 844 * A), 0)
    ImageDraw.Draw(sm).rounded_rectangle([0, 0, 390 * A - 1, 844 * A - 1], radius=34 * A, fill=255)
    sm = sm.resize(ph.size, Image.LANCZOS)
    cv.paste(ph, (int((M + 12) * S), int((M + 12) * S)), sm)
    buf = io.BytesIO()
    cv.save(buf, 'JPEG', quality=80, optimize=True)
    _cache[ck] = buf.getvalue()
    return _cache[ck]


# ───────────── 글자 · 도형 도우미 ─────────────
def set_font(run, size_px, bold=False, color='1b2430', face=FONT):
    f = run.font
    f.size, f.bold, f.color.rgb = fpt(size_px), bold, rgb(color)
    rPr = run._r.get_or_add_rPr()
    for tag in ('a:latin', 'a:ea', 'a:cs'):
        for old in rPr.findall(qn(tag)):
            rPr.remove(old)
    for tag in ('a:latin', 'a:ea'):
        el = etree.SubElement(rPr, qn(tag))
        el.set('typeface', face)


EMO = re.compile('[\U0001F000-\U0001FAFF☀-➿⬀-⯿⏩-⏿⚓️]+')


def add_runs(par, text, size_px, color='1b2430', bold=False, bold_color=None, face=FONT):
    """'보통 **굵게** 보통' 꼴의 글을 문단에 넣는다. 그림문자는 그림문자 글꼴로."""
    for i, seg in enumerate(text.split('**')):
        if not seg:
            continue
        b = bold or i % 2 == 1
        pos = 0
        for m in EMO.finditer(seg):
            if m.start() > pos:
                set_font(_run(par, seg[pos:m.start()]), size_px, b, bold_color if (i % 2 and bold_color) else color, face)
            set_font(_run(par, m.group()), size_px, False, color, EMOJI)
            pos = m.end()
        if pos < len(seg):
            set_font(_run(par, seg[pos:]), size_px, b, bold_color if (i % 2 and bold_color) else color, face)


def _run(par, t):
    r = par.add_run()
    r.text = t
    return r


def keep_words(par):
    """한글이 낱말 가운데에서 잘리지 않게(HTML 의 word-break: keep-all 과 같게)"""
    par._p.get_or_add_pPr().set('latinLnBrk', '0')


def tf_setup(shape, anchor=MSO_ANCHOR.MIDDLE, wrap=False, m=(0, 0, 0, 0)):
    tf = shape.text_frame
    tf.word_wrap = wrap
    tf.vertical_anchor = anchor
    tf.margin_left, tf.margin_top, tf.margin_right, tf.margin_bottom = [px(v) for v in m]
    return tf


def no_effect(sh):
    """도형의 테마 기본 꾸밈(그림자 등)을 끊는다 — p:style 을 지우고 빈 효과 목록을 둔다(미리보기 프로그램이 빈 목록만으로는 그림자를 그렸다)"""
    st = sh._element.find(qn('p:style'))
    if st is not None:
        sh._element.remove(st)
    sh.shadow.inherit = False


def shadow(sh, blur=22, dist=8, alpha=18, color='0A1E3C'):
    """도형에 부드러운 아래쪽 그림자"""
    spPr = sh._element.spPr
    for old in spPr.findall(qn('a:effectLst')):
        spPr.remove(old)
    el = etree.SubElement(spPr, qn('a:effectLst'))
    o = etree.SubElement(el, qn('a:outerShdw'))
    o.set('blurRad', str(int(blur * 7620))); o.set('dist', str(int(dist * 7620))); o.set('dir', '5400000'); o.set('algn', 't'); o.set('rotWithShape', '0')
    c = etree.SubElement(o, qn('a:srgbClr')); c.set('val', color)
    a = etree.SubElement(c, qn('a:alpha')); a.set('val', str(alpha * 1000))


def glow(sh, rad=7, color='50BEFF', alpha=70):
    spPr = sh._element.spPr
    for old in spPr.findall(qn('a:effectLst')):
        spPr.remove(old)
    el = etree.SubElement(spPr, qn('a:effectLst'))
    g = etree.SubElement(el, qn('a:glow')); g.set('rad', str(int(rad * 7620)))
    c = etree.SubElement(g, qn('a:srgbClr')); c.set('val', color)
    a = etree.SubElement(c, qn('a:alpha')); a.set('val', str(alpha * 1000))


def box(slide, x, y, w, h, fill=None, line=None, lw=1, radius=None, name=None, kind=None, alpha=None):
    """네모(또는 둥근 네모)를 그린다. radius 는 px."""
    kind = kind or (MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE)
    sh = slide.shapes.add_shape(kind, px(x), px(y), px(w), px(h))
    if radius and kind == MSO_SHAPE.ROUNDED_RECTANGLE:
        sh.adjustments[0] = min(0.5, radius / min(w, h))
    if fill:
        sh.fill.solid(); sh.fill.fore_color.rgb = rgb(fill)
        if alpha is not None:
            c = sh._element.spPr.find(qn('a:solidFill')).find(qn('a:srgbClr'))
            a = etree.SubElement(c, qn('a:alpha')); a.set('val', str(int(alpha * 1000)))
    else:
        sh.fill.background()
    if line:
        sh.line.color.rgb = rgb(line); sh.line.width = Emu(int(lw * 7620))
    else:
        sh.line.fill.background()
    no_effect(sh)
    if name:
        sh.name = name
    return sh


def label(slide, x, y, w, h, text, size, color='1b2430', bold=False, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.MIDDLE, name=None, wrap=True, bold_color=None, spacing=None, face=FONT):
    """글상자. text 에 줄바꿈(\\n)을 쓰면 그 자리에서 줄을 바꾼다."""
    tb = slide.shapes.add_textbox(px(x), px(y), px(w), px(h))
    tf = tf_setup(tb, anchor, wrap)
    for i, ln in enumerate(text.split('\n')):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        if spacing:
            p.line_spacing = spacing
        keep_words(p)
        add_runs(p, ln, size, color, bold, bold_color, face)
    if name:
        tb.name = name
    return tb


def pill(slide, x, y, w, h, text, size, fill, color='FFFFFF', name=None, bold=True, line=None):
    sh = box(slide, x, y, w, h, fill=fill, radius=h / 2, name=name, line=line)
    tf = tf_setup(sh)
    p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
    add_runs(p, text, size, color, bold)
    return sh


def emoji(slide, ch, x, y, size, name=None):
    """이모지 한 개를 그림으로 넣는다. 예) emoji(slide, '📍', 10, 10, 16)
    [연계] 그림 파일은 emoji/<유니코드 16진수>.png — Noto Color Emoji 로 뽑아 둔 것(README 참고). 없는 이모지를 쓰면 여기서 멈춘다."""
    fn = os.path.join(EMO_DIR, '-'.join('%x' % ord(c) for c in ch if ord(c) != 0xFE0F) + '.png')
    pic = slide.shapes.add_picture(fn, px(x), px(y), px(size), px(size))
    if name:
        pic.name = name
    return pic


def icon_pill(slide, x, y, w, h, icon, text, size, fill, color='FFFFFF', name=None):
    """앞에 이모지 그림이 붙은 알약 단추. 그림 + 글 묶음을 가운데에 놓는다. 돌려주는 값 = (알약, 그림)"""
    isz, gap = round(size * 1.2), size * .4
    xs = x + (w - (isz + gap + tw(text, size))) / 2
    sh = box(slide, x, y, w, h, fill=fill, radius=h / 2, name=name)
    tf = tf_setup(sh, m=(xs - x + isz + gap, 0, 0, 0))
    p = tf.paragraphs[0]; p.alignment = PP_ALIGN.LEFT
    add_runs(p, text, size, color, True)
    return sh, emoji(slide, icon, xs, y + (h - isz) / 2, isz, name + 'e' if name else None)


def tw(text, size, wide=False):
    """글 폭 어림(px) — 한글 0.92em · 대문자 0.67 · 소문자 0.54 · 숫자 0.61 · 빈칸 0.25.
    원본 체험판(HTML)을 이 작업 환경의 브라우저로 열어 잰 글자 폭에 맞춘 값이다(그 줄 수가 원본 화면과 같게 나오는지 4개 단계로 대조했다).
    [연계] 알약 꼴 글자 칸 · 말풍선 폭과 lines() 가 쓴다. ⚠맑은 고딕의 실제 폭은 이 환경에 글꼴이 없어 재지 못했다 — PC 에서 줄 수가 달라질 수 있다."""
    n = 0.0
    for ch in text.replace('**', ''):
        if wide:            # 제목 글꼴(HY헤드라인M)은 한글이 1em 꽉 찬 폭이다 — 넉넉히 어림(이 환경에 글꼴이 없어 재지 못했다)
            n += 0.4 if ch == ' ' else 0.7 if ch in '·.,' else 1.0 if ord(ch) > 0x2E7F else 0.65
            continue
        if ch == ' ':
            n += 0.25
        elif ch in '·.,':
            n += 0.28
        elif ch in '「」':
            n += 0.6
        elif ch in '()/:\'':
            n += 0.38
        elif ch in '—→←↺':
            n += 0.95
        elif ch.isdigit():
            n += 0.61
        elif 'a' <= ch <= 'z':
            n += 0.54
        elif 'A' <= ch <= 'Z':
            n += 0.67
        elif ord(ch) > 0x2E7F:
            n += 0.92
        else:
            n += 1.0
    return n * size


def lines(text, size, width, wide=False):
    """글이 width 폭에서 몇 줄이 되는지 센다. 낱말(빈칸) 단위로만 줄을 바꾼다 — 원본의 word-break: keep-all 과 같은 규칙.
    예) lines('가나 다라', 10, 20) → 2"""
    n, cur = 1, 0.0
    for wd in text.replace('**', '').split(' '):
        w = tw(wd, size, wide)
        sp = size * (0.4 if wide else 0.25)
        if cur and cur + sp + w > width:
            n, cur = n + 1, w
        else:
            cur = cur + (sp if cur else 0) + w
    return n


# ───────────── 내용: 기능 · 단계 · 장면 ─────────────
FOOT = '2026. 12. 8. 실제 앱에서 찍은 화면과, 실제 앱이 그린 화면 구조로 만들었어요. 앱을 여는 시각에 따라 특보·숫자는 다르게 보여요.'
CHIP = dict(new=('새 기능', '7b3fc4'), result=('결과', '2f9e44'), tr=('눌러 보기', 'e8890c'), how=('시작', '0b2a5b'), end=('마무리', '2f9e44'))

FEATS = [
    dict(icon='▶️', name='시작 화면', grp='들어가며', title='PPT 시험판을 시작해요'),
    dict(icon='⚓', name='위험지형 · 금지구역 · 항행경보', name2='위험지형 ·\n금지구역 ·\n항행경보', menu='관제구역 확대', grp='Ⅲ. 해양종합정보 탭',
         title='해양안전정보 ② — 바위 · 금지구역 · 경보구역 · 항로 · 갯벌'),
    dict(icon='🛟', name='위험예측 · 사고 이력·분석', name2='위험예측 · 사고\n이력·분석', menu='사고분석 그래프 탭', grp='Ⅲ. 해양종합정보 탭',
         title='해양안전정보 ① — 어디가 위험한지, 어디서 사고가 났는지'),
    dict(icon='📍', name='내 위치(GPS) 다시 켬', menu='내 위치(GPS) 다시 켬', grp='Ⅴ. 다시 켠 기능',
         title='지도에서 내 위치를 다시 볼 수 있어요 (11. 18.)'),
    dict(icon='🏁', name='마무리', grp='마치며', title='시험판은 여기까지예요'),
]

VTS = dict(feat=1, dots=(13, 10), pill='11/13 · 관제구역 · 항로', chip=('new', '11/13'), h='VTS 관제구역과 관제 채널', body=[
    ('p', '해양경찰청 **VTS 관제구역과 관제 채널 · 연락처**, 통항분리대 · 지정항로, 한중 · 한일 해양경계를 보여 줘요(8. 3.).'),
    ('p', '확대하면 구역마다 이름과 채널이 적혀 있어요(예: 부산항 VTS Ch.12 · 부산신항 VTS Ch.10).')])
STAT = dict(feat=2, dots=(17, 8), pill='9/17 · 그래프 5가지', chip=('result', '9/17'), h='연도별 · 월별 · 시간대별 · 요일별 · 관할서별', body=[
    ('p', '탭을 누를 때마다 같은 칸의 사고를 다른 기준으로 나눈 그래프가 나와요.'),
    ('li', '**연도별** — 해마다 몇 건(해를 누르면 그해 월별)'), ('li', '**월별 · 요일별** — 어느 달 · 어느 요일에 많은지'),
    ('li', '**시간대별** — 몇 시에 많은지(발생 시각이 있는 선박사고만)'), ('li', '**관할서별** — 어느 해양경찰서 관할에서 났는지'),
    ('p', '아래에는 **특보 중 사고 발생 현황**이 이어져요.')])
GPS1 = dict(feat=3, dots=(2, 0), pill='1/2 · 내 위치 버튼', chip=('tr', '1/2'), h='왼쪽 위 「기본맵」 바로 아래 「내 위치」', body=[
    ('p', '9월에 화면에서 뺐던 **「내 위치」(GPS) 버튼**을 **11월 18일**에 다시 넣었어요.'),
    ('li', '자리는 지도 왼쪽 위 **「기본맵」 바로 아래**예요.'), ('li', '해양종합정보 · 해양안전정보 · 해양생활 지도 어디서든 같은 자리에 있어요.'),
    ('p', '두 화면에서 함께 눌러 볼게요. 어느 휴대폰을 눌러도 돼요.')])
GPS2 = dict(feat=3, dots=(2, 1), pill='2/2 · 위치 확인 → 확대', chip=('result', '2/2'), h='토스트가 뜨고, 지도가 내 위치로 확대돼요', body=[
    ('li', '누르면 아래에 **「위치정보를 확인하고 있어요」**가 떠요.'),
    ('li', '위치를 찾으면 **초록 체크 「위치정보를 확인했어요」**로 바뀌고, 지도가 **내 위치로 확대**되며 그 자리에 **파란 점**이 찍혀요.'),
    ('li', '특보구역 현황 · 관제구역처럼 켜 둔 정보는 그대로 보여요.'),
    ('good', '내 위치 정보는 **폰 안에서만** 처리되고 서버로 보내지 않아요. 지도에 점을 찍는 데에만 쓰여요.'),
    ('p', '폰의 위치 기능이 꺼져 있거나 앱에 위치 권한을 주지 않았으면 「위치를 확인하지 못했어요」가 떠요.'),
    ('note', '찍을 때 위치를 부산 영도 부근으로 정해 두고 찍은 실제 앱 화면이에요.')])

# 장면 하나 = 슬라이드 한 장. auto = 이 장에 머무는 시간(ms, None 이면 눌러야 넘어감) · dur = 이 장으로 들어올 때 모핑 길이(ms)
# phones: (사진, 밝힐 자리들, 말풍선(자리, 글, 'up'|'dn') 또는 None, 누를 자리 또는 None)
SC = []


def scene(step, phones, auto=None, dur=600, caps=None):
    SC.append(dict(step=step, phones=phones, auto=auto, dur=dur, caps=caps))


scene(VTS, [('e_g_vts0', [], None, None)], auto=1400, dur=600)
scene(VTS, [('e_g_vts_z86', [R['vtsZ86']], (R['vtsZ86'], '남해 동부를 확대하면', 'up'), None)], auto=2200, dur=700)
scene(VTS, [('e_g_vts_z10', [R['vtsZ10']], (R['vtsZ10'], '부산 앞바다 — 관제구역마다 채널', 'up'), None)], dur=700)

scene(STAT, [('e_b_stat_trend', [R['statTabRow0'], R['statCard0']], (R['tab']['trend'], '연도별', 'up'), None)], auto=1000, dur=600)
for k, t in [('month', '월별'), ('hourly', '시간대별 (선박사고만)'), ('weekday', '요일별'), ('org', '관할서별')]:
    scene(STAT, [('e_b_stat_' + k, [R['statTabRow'], R['statCard']], (R['tab'][k], t, 'up'), None)], auto=None if k == 'org' else 1100, dur=450)

CAPS = ['특보구역 현황', '관제구역 · 항로']
scene(GPS1, [('e_g_zone0', [R['gpsBtnZ']], (R['gpsBtnZ'], '「내 위치」를 눌러 보세요', 'dn'), R['gpsBtnZ']),
             ('e_g_vts0', [R['gpsBtnV']], (R['gpsBtnV'], '같은 자리에 같은 버튼', 'dn'), None)], caps=CAPS, dur=600)
scene(GPS2, [('e_g_zone_load', [R['gpsToastZ']], None, None), ('e_g_vg_load', [R['gpsToastV']], None, None)], auto=1300, dur=400, caps=CAPS)
# 확대 10장: 첫 장(토스트 「확인했어요」)만 토스트를 밝히고, 그 뒤로는 가리지 않는다 — 토스트가 사라진 뒤에도 그 자리를 밝혀 두면 빈 밝은 네모만 남는다
for i in range(10):
    scene(GPS2, [('e_g_zone_z%d' % i, [R['gpsToastZ']] if i == 0 else [], None, None), ('e_g_vg_z%d' % i, [R['gpsToastV']] if i == 0 else [], None, None)],
          auto=500 if i == 0 else 0, dur=300 if i == 0 else 110, caps=CAPS)
scene(GPS2, [('e_g_zone_end', [], None, None), ('e_g_vg_end', [], None, None)], auto=500, dur=350, caps=CAPS)
scene(GPS2, [('e_g_zone_end', [R['gpsDotZ']], (R['gpsDotZ'], '내 위치', 'up'), None), ('e_g_vg_end', [R['gpsDotV']], (R['gpsDotV'], '내 위치', 'up'), None)], caps=CAPS, dur=600)


# ───────────── 슬라이드 그리기 ─────────────
STAGE_CX = 930          # 가운데(왼쪽 목록 260 을 뺀 무대의 가운데)
GROUP_CX = 720          # 휴대폰 묶음의 가운데 — 이 왼쪽 빈 곳은 「이전」, 오른쪽은 「다음」


def chrome(slide, fi, icon_y=101):
    """위 띠 · 왼쪽 목록 · 왼쪽 위 제목 · 아래 안내 줄과 ◀ ▶ — 모든 슬라이드 공통. 눌러서 갈 곳은 link 에 적어 두고 나중에 잇는다."""
    f = FEATS[fi]
    links = {}
    top = box(slide, 0, 0, 1600, 60, fill='0b2a5b', name='!!top')
    top.fill.gradient(); top.fill.gradient_angle = 0
    top.fill.gradient_stops[0].color.rgb = rgb('0b2a5b'); top.fill.gradient_stops[1].color.rgb = rgb('0b4fa3')
    label(slide, 24, 12, 140, 36, 'SEA:GNAL', 22, 'FFFFFF', True, name='!!brand')
    label(slide, 160, 14, 520, 34, '새 기능 둘러보기 · 2026년 4월 ~ 12월 업데이트 · PPT 시험판', 15, 'dbe7f7', name='!!brandsub')
    label(slide, 880, 14, 696, 34, '**휴대폰 화면을 누르면** 다음으로 · 휴대폰 바깥 **왼쪽 = 이전** · **오른쪽 = 다음**', 12.5, 'dbe7f7', align=PP_ALIGN.RIGHT, name='!!tophelp', bold_color='8fd0ff')
    # 왼쪽 목록
    box(slide, 0, 60, 260, 840, fill='FFFFFF', name='!!side')
    box(slide, 259, 60, 1, 840, fill='dfe5ee', name='!!sideln')
    y = 78
    lastg = None
    for i, g in enumerate(FEATS):
        if g['grp'] != lastg:
            label(slide, 18, y + 4, 230, 22, g['grp'], 12.5, '6b7a90', True, name='!!grp%d' % i)
            y += 30; lastg = g['grp']
        on = i == fi
        it = box(slide, 10, y, 239, 48, fill='e3edfb' if on else 'FFFFFF', radius=10, name='!!mi%d' % i)
        tile = box(slide, 20, y + 9, 30, 30, fill='0b4fa3' if on else 'eef2f7', radius=8, name='!!mic%d' % i)
        em = emoji(slide, g['icon'], 27, y + 16, 16, '!!mie%d' % i)
        lb = label(slide, 60, y, 186, 48, g.get('menu', g['name']), 15, '0b4fa3' if on else '1b2430', on, name='!!mil%d' % i)
        for sh in (it, tile, em, lb):
            links.setdefault(('feat', i), []).append(sh)
        y += 52
    # 제목
    label(slide, 282, 76, 400, 20, f['grp'], 13, '6b7a90', True, name='!!tg')
    ic = box(slide, 282, icon_y, 40, 40, fill='0b4fa3', radius=10, name='!!tic')
    emoji(slide, f['icon'], 282 + 9, icon_y + 9, 22, '!!tie')
    return links


def title_lines(fi, single):
    """왼쪽 위 기능 이름이 몇 줄인지 — 휴대폰 한 대 화면에서는 이름이 휴대폰에 닿지 않게 두 줄로 접힌다(원본과 같다)"""
    f = FEATS[fi]
    return (f.get('name2', f['name']) if single else f['name']).count('\n') + 1


def title_icon_y(nl):
    """왼쪽 위 아이콘의 y — 이름이 여러 줄이면 그 줄들의 가운데에 맞춘다(원본: 한 줄 101 · 두 줄 112)"""
    return 101 if nl == 1 else 101 + (nl * 31.2 - 40) / 2


def title_block(slide, fi, pill_text, single):
    """왼쪽 위 기능 이름과 「몇 번째 · 무엇」 알약. 자리 = 원본 1600×900 에서 잰 값(이름 x332 · 한 줄 y105 · 여러 줄 y101, 알약은 이름 아래 10px).
    휴대폰 한 대 화면에서는 이름이 휴대폰(x547)에 닿지 않게 name2 의 줄바꿈대로 접는다 — 가장 긴 줄도 제목 글꼴의 가장 넓은 어림으로 x524 를 넘지 않게 끊어 뒀다."""
    f = FEATS[fi]
    nm = f.get('name2', f['name']) if single else f['name']
    nl = title_lines(fi, single)
    if nl == 1:
        label(slide, 332, 101, 560, 40, nm, 24, '0b2a5b', name='!!tn', face=FONT_T)
    else:
        assert max(tw(ln, 24, True) for ln in nm.split('\n')) <= 195, '기능 이름 한 줄이 너무 길다 — name2 를 더 끊을 것'
        label(slide, 332, 101, 215, nl * 31.2 + 2, nm, 24, '0b2a5b', name='!!tn', anchor=MSO_ANCHOR.TOP, spacing=Pt(31.2 * .6), face=FONT_T)
    pill(slide, 282, 151 if nl == 1 else 101 + nl * 31.2 + 10, tw(pill_text, 15) + 24, 31, pill_text, 15, 'e3edfb', '0b4fa3', name='!!ts')


def nav(slide, dots, busy, first, last, next_feat=False):
    """아래: 안내 줄 · ◀ 이전 · 점 · 다음 ▶ — 자리·크기는 원본에서 잰 값(안내 줄 y811 높이 34 · 단추 82×39 y853 · 점 11px 간격 6px).
    dots = (점 개수, 지금 몇 번째) · next_feat = 그 기능의 마지막 단계라 단추 글이 「다음 기능 ▶」 인지"""
    n_steps, si = dots
    links = {}
    if last:
        t, fill, col, w = '끝까지 보셨어요 · 기능 이름을 누르면 다시 볼 수 있어요', '0b4fa3', 'FFFFFF', 350
    elif busy:
        t, fill, col, w = '⏳ 화면이 넘어가는 중이에요 · 끝나면 눌러 주세요', 'FFFFFF', '5a6a80', 322
    else:
        t, fill, col, w = '👆 화면을 누르면 다음으로', '0b4fa3', 'FFFFFF', 188
    if last:
        h = pill(slide, STAGE_CX - w / 2, 811, w, 34, t, 14, fill, col, name='!!hint')
    else:
        h, _ = icon_pill(slide, STAGE_CX - w / 2, 811, w, 34, t[0], t[2:], 14, fill, col, name='!!hint')
    shadow(h, 12, 4, 18)
    gap = n_steps * 17 + 14
    bw, bw2 = 82, 113 if next_feat else 82
    x0 = STAGE_CX - (bw + gap + bw2) / 2
    b1 = pill(slide, x0, 853, bw, 39, '◀ 이전', 15, 'b8c3d3' if first else '0b4fa3', name='!!bprev')
    for i in range(n_steps):
        on = i == si
        d = slide.shapes.add_shape(MSO_SHAPE.OVAL, px(x0 + bw + 10 + i * 17 - (1.4 if on else 0)), px(867 - (1.4 if on else 0)), px(13.8 if on else 11), px(13.8 if on else 11))
        d.fill.solid(); d.fill.fore_color.rgb = rgb('0b4fa3' if on else 'c3cddb'); d.line.fill.background(); no_effect(d); d.name = '!!dot%d' % i
    b2 = pill(slide, x0 + bw + gap, 853, bw2, 39, '다음 기능 ▶' if next_feat else '다음 ▶', 15, 'b8c3d3' if last else '0b4fa3', name='!!bnext')
    if not first:
        links[('prev',)] = [b1]
    if not last:
        links[('nextstep',)] = [b2]
    return links


def cell_left_bar(cell, color, w_px=4):
    """표 칸 왼쪽에 색 줄을 긋는다(원본의 초록·노란 안내 칸 왼쪽 띠)"""
    tcPr = cell._tc.get_or_add_tcPr()
    ln = etree.Element(qn('a:lnL')); ln.set('w', str(int(w_px * 7620))); ln.set('cap', 'flat'); ln.set('cmpd', 'sng'); ln.set('algn', 'ctr')
    sf = etree.SubElement(ln, qn('a:solidFill')); c = etree.SubElement(sf, qn('a:srgbClr')); c.set('val', color)
    etree.SubElement(ln, qn('a:prstDash')).set('val', 'solid')
    tcPr.insert(0, ln)
    for n_, tag in enumerate(('a:lnR', 'a:lnT', 'a:lnB')):      # 나머지 세 변은 줄 없음이라고 적어 둔다(안 적으면 미리보기 프로그램이 오른쪽에도 줄을 그렸다)
        e = etree.Element(qn(tag)); etree.SubElement(e, qn('a:noFill')); tcPr.insert(1 + n_, e)


STAGE_TOP, STAGE_BOTTOM = 74, 803      # 원본에서 설명 칸이 움직일 수 있는 위·아래 끝


def aside(slide, x, y, w, step):
    """오른쪽 설명 카드. 글자 크기·줄 간격·칸 사이 띄움은 원본 CSS 값 그대로다(맨 윗줄 13px · 제목 22px 줄 29.7 · 본문 15.5px 줄 27.125 · 아랫글 11.5px 줄 17.25).
    카드 높이는 원본처럼 글 길이에 딱 맞춘다 — 줄 수는 lines() 로 센다.
    글은 표(왼쪽 여백 · 글 · 오른쪽 여백 3칸, 전부 흰 바탕)의 줄로 쌓는다 — 맑은 고딕에서 줄이 더 생기면 표가 스스로 늘어나 글끼리 겹치지 않고,
    늘어난 만큼은 흰 카드가 아래로 길어진 것처럼 보인다(아래 모서리만 각지게 된다).
    [연계] 자리 y 는 원본 placeAside() 규칙 — 휴대폰(또는 가운데 카드) 윗선에 맞추되 아래 끝(803)을 넘으면 위로 올린다."""
    f = FEATS[step['feat']]
    pad = 24
    iw = w - pad * 2
    rows = []      # (종류, 글, 높이)
    head = '%s — %s' % (f['name'], f['title'])
    rows.append(('head', head, 19 * lines('가 ' + head, 13, iw) + 6))      # 앞의 '가 ' = 이모지 그림 자리
    rows.append(('chip', '', 35))
    rows.append(('h', step['h'], 29.7 * lines(step['h'], 22, iw, True) + 12))
    cur = []

    def flush():
        if cur:
            hh = 0
            for n_, (k, t) in enumerate(cur):
                hh += lines(t, 15.5, iw - (20 if k == 'li' else 0)) * 27.125 + (5 if k == 'li' and n_ + 1 < len(cur) and cur[n_ + 1][0] == 'li' else 10)
            rows.append(('body', list(cur), hh)); cur.clear()
    for k, t in step['body']:
        if k in ('p', 'li'):
            cur.append((k, t))
        else:
            flush()
            rows.append((k, t, lines(t, 15.5 if k == 'good' else 13.5, iw - 28) * (27.125 if k == 'good' else 23.625) + 16))
            rows.append(('gap', '', 10))
    flush()
    rows.append(('gap', '', 16))
    rows.append(('foot', FOOT, lines(FOOT, 11.5, iw) * 17.25))
    total = sum(r[2] for r in rows) + pad + 12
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
    sid.text = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'          # 스타일 없음 · 눈금 없음
    tbl.columns[0].width = tbl.columns[2].width = px(pad - 1)
    tbl.columns[1].width = px(iw)
    cy = y + pad
    chip_y = None
    LH = lambda v: Pt(v * .6)      # 줄 간격을 px 로 받아 「고정」 값으로 — 글꼴이 달라도 줄 높이는 원본과 같다
    for i, (k, t, hh) in enumerate(rows):
        tbl.rows[i].height = px(hh)
        for side in (0, 2):                 # 양옆 여백 칸 — 흰 바탕만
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
            p0._p.get_or_add_pPr().set('indent', str(int(19 * 7620)))      # 첫 줄은 이모지 그림만큼 들여 쓴다
            emoji(slide, f['icon'], x + pad, cy + 2, 14, '!!heade')
        elif k == 'chip':
            chip_y = cy
            add_runs(p0, ' ', 4)
        elif k == 'h':
            keep_words(p0); p0.line_spacing = LH(29.7); add_runs(p0, t, 22, '1b2430', face=FONT_T)
        elif k == 'body':
            for j, (kk, tt) in enumerate(t):
                p = p0 if j == 0 else tf.add_paragraph()
                keep_words(p); p.line_spacing = LH(27.125)
                p.space_after = Pt((5 if kk == 'li' and j + 1 < len(t) and t[j + 1][0] == 'li' else 10) * .6)
                if kk == 'li':
                    pPr = p._p.get_or_add_pPr(); pPr.set('marL', str(int(20 * 7620))); pPr.set('indent', str(int(-14 * 7620)))
                    bu = etree.SubElement(pPr, qn('a:buChar')); bu.set('char', '•')
                add_runs(p, tt, 15.5, '1b2430', bold_color='0b4fa3')
        elif k in ('good', 'note'):
            c.fill.solid(); c.fill.fore_color.rgb = rgb('ecf8ef' if k == 'good' else 'fff8e1')
            c.margin_left = px(16); c.margin_right = px(12); c.margin_top = px(8); c.margin_bottom = px(8)
            cell_left_bar(c, '2f9e44' if k == 'good' else 'e8a30c')
            keep_words(p0); p0.line_spacing = LH(27.125 if k == 'good' else 23.625)
            add_runs(p0, t, 15.5 if k == 'good' else 13.5, '1b2430' if k == 'good' else '5b4a17', bold_color='0b4fa3')
        elif k == 'foot':
            keep_words(p0); p0.line_spacing = LH(17.25)
            add_runs(p0, t, 11.5, '8692a3')
        else:
            add_runs(p0, ' ', 2)
        cy += hh
    kind, num = step['chip']
    ct = '%s · %s' % (num, CHIP[kind][0])
    pill(slide, x + pad, chip_y, tw(ct, 13) + 22, 25, ct, 13, CHIP[kind][1], name='!!chip')
    return card


def phone_geom(n):
    """휴대폰 n 대의 자리: [(x, y, 배율)], 설명 카드 x, 설명 카드 y — 원본 1600×900 화면에서 잰 값"""
    if n == 1:
        return [(547, 75, 345 / 414)], 917, 74
    k = 265 / 414
    return [(427, 243, k), (748, 243, k)], 1037, 194


def draw_scene(prs, sc, idx):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = RGBColor(*BG)
    step = sc['step']
    fi = step['feat']
    busy = sc['auto'] is not None
    links = {}
    n = len(sc['phones'])
    geo, ax, ay = phone_geom(n)
    # 바깥 빈 곳: 왼쪽 = 이전 · 오른쪽 = 다음(넘어가는 중인 장에는 두지 않는다 — 눌러도 반응 없음)
    if not busy:
        links[('prev',)] = [box(slide, 260, 60, GROUP_CX - 260, 840, fill='eef2f7', alpha=0, name='!!hotL')]
        links[('next',)] = [box(slide, GROUP_CX, 60, 1600 - GROUP_CX, 840, fill='eef2f7', alpha=0, name='!!hotR')]
    scale = 2.0 if n == 1 else 1.5
    over = []
    for j, ((key, spots, tip, tap), (x0, y0, k)) in enumerate(zip(sc['phones'], geo)):
        blob = bake(key, spots, scale)
        pic = slide.shapes.add_picture(io.BytesIO(blob), px(x0 - M * k), px(y0 - M * k), px((414 + 2 * M) * k), px((868 + 2 * M) * k))
        pic.name = '!!phone%d' % j
        if not busy:
            links.setdefault(('next',), []).append(pic)
        X = lambda v: x0 + (12 + v) * k
        Y = lambda v: y0 + (12 + v) * k
        for si_, (rx, ry, rw, rh) in enumerate(spots):
            over.append(('ring', j, si_, X(rx), Y(ry), rw * k, rh * k, k))
        if tap:
            rx, ry, rw, rh = tap
            over.append(('tap', j, 0, X(rx + rw / 2), Y(ry + rh / 2), k))
        if tip:
            (rx, ry, rw, rh), text, dr = tip
            over.append(('tip', j, 0, X(rx + rw / 2), Y(ry) if dr == 'up' else Y(ry + rh), text, dr, k, X(0), X(390)))
    for o in over:
        if o[0] == 'ring':
            _, j, s, x, y, w, h, k = o
            r = box(slide, x, y, w, h, line='7fd4ff', lw=2.5 * k + 0.6, radius=10 * k, name='!!ring%d_%d' % (j, s))
            glow(r, 6 * k + 2)
            if not busy:
                links.setdefault(('next',), []).append(r)
        elif o[0] == 'tap':
            _, j, s, cx, cy, k = o
            d = 46 * k
            e = slide.shapes.add_shape(MSO_SHAPE.OVAL, px(cx - d / 2), px(cy - d / 2), px(d), px(d))
            no_effect(e); e.fill.background(); e.line.color.rgb = rgb('FFFFFF'); e.line.width = Emu(int((2.5 * k + 0.5) * 7620)); glow(e, 5); e.name = '!!tap%d' % j
            links.setdefault(('next',), []).append(e)
        else:
            _, j, s, cx, ey, text, dr, k, xmin, xmax = o
            fs = 14 * k
            w = tw(text, fs) + 26 * k
            h = 31 * k
            x = max(xmin + 4, min(cx - w / 2, xmax - 4 - w))
            y = ey - 9 * k - h if dr == 'up' else ey + 9 * k
            a = 8 * k
            ar = slide.shapes.add_shape(MSO_SHAPE.ISOSCELES_TRIANGLE, px(cx - a), px(y + h - 1 if dr == 'up' else y - a + 1), px(a * 2), px(a))
            ar.fill.solid(); ar.fill.fore_color.rgb = rgb('FFFFFF'); ar.line.fill.background(); no_effect(ar)
            if dr == 'up':
                ar.rotation = 180
            ar.name = '!!tipar%d' % j
            t = box(slide, x, y, w, h, fill='FFFFFF', radius=10 * k, name='!!tip%d' % j)
            shadow(t, 14, 5, 32, '000000')
            tf = tf_setup(t); p = tf.paragraphs[0]; p.alignment = PP_ALIGN.CENTER
            add_runs(p, text, fs, '10233f', True)
    if sc['caps']:
        for (x0, y0, k), cap in zip(geo, sc['caps']):
            w = tw(cap, 16) + 32
            pill(slide, x0 + 207 * k - w / 2, y0 - 48, w, 36, cap, 16, '0b6fd6', name='!!cap%d' % geo.index((x0, y0, k)))
    steps_of_feat = [s for s in STEPS if s['feat'] == fi]
    si = steps_of_feat.index(step)
    for kk, v in chrome(slide, fi, title_icon_y(title_lines(fi, n == 1))).items():
        links.setdefault(kk, []).extend(v)
    title_block(slide, fi, step['pill'], n == 1)
    aside(slide, ax, ay, 394, step)
    for kk, v in nav(slide, step['dots'], busy, first=False, last=False, next_feat=step['dots'][1] == step['dots'][0] - 1).items():
        links.setdefault(kk, []).extend(v)
    return slide, links


def tile(slide, x, y, w, h, k, v, d, name):
    t = box(slide, x, y, w, h, fill='f6f9fd', line='d6e2f1', lw=2, radius=16, name=name)
    label(slide, x + 10, y + 16, w - 20, 22, k, 15, '5a6a80', True, align=PP_ALIGN.CENTER, name=name + 'k')
    label(slide, x + 10, y + 44, w - 20, 38, v, 24, '0b4fa3', True, align=PP_ALIGN.CENTER, name=name + 'v')
    label(slide, x + 14, y + 88, w - 28, h - 98, d, 13.5, '66758a', align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.TOP, wrap=True, name=name + 'd', spacing=1.15)
    return t


def draw_card_slide(prs, which, kiosk):
    """시작 화면 · 마무리 화면(휴대폰 대신 흰 카드)"""
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    slide.background.fill.solid(); slide.background.fill.fore_color.rgb = RGBColor(*BG)
    links = {}
    start = which == 'start'
    fi = 0 if start else len(FEATS) - 1
    step = START if start else END
    links[('prev',)] = [] if start else [box(slide, 260, 60, GROUP_CX - 260, 840, fill='eef2f7', alpha=0, name='!!hotL')]
    if start:
        links[('next',)] = [box(slide, 260, 60, 1340, 840, fill='eef2f7', alpha=0, name='!!hotR')]
    cx, cy, cw, ch = 280, 200, 880, 460
    card = box(slide, cx, cy, cw, ch, fill='FFFFFF', radius=20, name='!!dg')
    shadow(card, 28, 10, 14)
    if start:
        links[('next',)].append(card)
    label(slide, cx, cy + 34, cw, 44, 'SEA:GNAL 새 기능 둘러보기 — PPT 시험판' if start else '시험판은 여기까지예요', 30, '0b2a5b', align=PP_ALIGN.CENTER, name='!!dgh', face=FONT_T)
    label(slide, cx, cy + 86, cw, 28, '체험판(HTML)의 화면 **3가지 · 4단계**를 파워포인트로 옮겨 봤어요' if start else '다시 보고 싶은 화면을 눌러 보세요', 17, '5a6a80',
          align=PP_ALIGN.CENTER, name='!!dgl', bold_color='0b4fa3')
    tiles = [('관제구역 확대', '화면 바뀜', '전국 → 남해 동부 → 부산 앞바다로 화면이 부드럽게 바뀌는지'),
             ('사고분석 그래프 탭', '강조 네모 이동', '탭 5개가 차례로 바뀔 때 강조 네모와 말풍선이 미끄러지듯 옮겨 가는지'),
             ('내 위치(GPS)', '지도 확대', '토스트가 뜬 뒤 지도가 내 위치로 끊기지 않고 확대되는지')]
    tw_, gap = 248, 16
    tx0 = cx + (cw - tw_ * 3 - gap * 2) / 2
    for i, (k, v, d) in enumerate(tiles):
        t = tile(slide, tx0 + i * (tw_ + gap), cy + 140, tw_, 200, k, v, d, '!!tile%d' % i)
        if not start:
            links.setdefault(('feat', i + 1), []).append(t)
    if start:
        t_ = '화면을 누르면 시작해요'
        xs = cx + (cw - (19 + 6 + tw(t_, 16))) / 2
        links[('next',)] += [label(slide, xs + 25, cy + 384, 400, 30, t_, 16, '2b8a3e', True, name='!!dgn'), emoji(slide, '👆', xs, cy + 384 + 5.5, 19, '!!dgne')]
    else:
        b, be = icon_pill(slide, cx + cw / 2 - 110, cy + 376, 220, 46, '↺', '처음부터 다시 보기', 17, '0b4fa3', name='!!again')
        links.setdefault(('feat', 0), []).extend([b, be])
    for kk, v in chrome(slide, fi).items():
        links.setdefault(kk, []).extend(v)
    title_block(slide, fi, step['pill'], False)
    aside(slide, 1185, 198, 394, step)
    for kk, v in nav(slide, (1, 0), False, first=start, last=not start, next_feat=start).items():
        links.setdefault(kk, []).extend(v)
    return slide, links


def transition(slide, dur, adv):
    """모핑 전환을 슬라이드에 넣는다. adv = 이 장에 머무는 시간(ms) — None 이면 자동으로 넘어가지 않는다.
    [연계] 파워포인트 2019 이상 · 365 만 모핑을 안다 — 모르는 프로그램은 Fallback 의 「밝기 변화」로 보여 준다."""
    P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
    a = '' if adv is None else ' advTm="%d"' % adv
    xml = ('<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p="%s">'
           '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">'
           '<p:transition xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" spd="slow" p14:dur="%d"%s><p159:morph option="byObject"/></p:transition>'
           '</mc:Choice><mc:Fallback><p:transition spd="med"%s><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>') % (P, dur, a, a)
    slide._element.append(etree.fromstring(xml))


START = dict(feat=0, pill='1/1 · 시작', chip=('how', '1/1'), h='슬라이드 쇼로 보면서 눌러 보세요', body=[])
END = dict(feat=len(FEATS) - 1, pill='1/1 · 마무리', chip=('end', '1/1'), h='확인해 주실 것 4가지', body=[
    ('li', '**모핑** — 화면이 뚝뚝 끊기지 않고 부드럽게 이어졌는지'),
    ('li', '**빠르기** — 스스로 넘어가는 장면(그래프 탭 · 지도 확대)이 너무 빠르거나 느리지 않았는지'),
    ('li', '**글자** — 깨지거나 칸 밖으로 나간 글자가 없는지'),
    ('li', '**누르는 자리** — 휴대폰 · 왼쪽 목록 · 아래 ◀ ▶ 가 생각대로 움직였는지')])
STEPS = [START, VTS, STAT, GPS1, GPS2, END]


def build(kiosk, out):
    START['body'] = [
        ('li', '**F5**(슬라이드 쇼)로 보세요. 편집 화면에서는 움직이지 않아요.'),
        ('li', '**휴대폰 화면**이나 휴대폰 바깥 **오른쪽**을 누르면 다음, 바깥 **왼쪽**을 누르면 이전이에요.'),
        ('li', '화면이 스스로 넘어가는 중에는 끝날 때까지 기다려 주세요.'),
        ('li', '**왼쪽 목록**을 누르면 그 화면으로 바로 가요.'),
        ('note', '이 파일은 누르는 자리만 반응해요. 키보드(← →)로는 넘어가지 않고, 끝낼 때는 **Esc** 를 눌러요.') if kiosk else
        ('note', '이 파일은 보통 슬라이드 쇼예요. 키보드(← →)나 아무 데나 눌러도 넘어가요(넘어가는 중에 눌러도 넘어감).')]
    prs = Presentation()
    prs.slide_width, prs.slide_height = Emu(12192000), Emu(6858000)
    made = []      # (slide, links, step, auto, dur)
    s, l = draw_card_slide(prs, 'start', kiosk); made.append((s, l, START, None, 600))
    for i, sc in enumerate(SC):
        s, l = draw_scene(prs, sc, i); made.append((s, l, sc['step'], sc['auto'], sc['dur']))
    s, l = draw_card_slide(prs, 'end', kiosk); made.append((s, l, END, None, 600))
    first_of = {}
    for i, m in enumerate(made):
        first_of.setdefault(id(m[2]), i)
    feat_first = {}
    for i, m in enumerate(made):
        feat_first.setdefault(m[2]['feat'], i)
    for i, (slide, links, step, auto, dur) in enumerate(made):
        si = STEPS.index(step)
        tgt = {('next',): i + 1 if i + 1 < len(made) else None,
               ('prev',): first_of[id(STEPS[si - 1])] if si > 0 else None,
               ('nextstep',): first_of[id(STEPS[si + 1])] if si + 1 < len(STEPS) else None}
        for k, shapes in links.items():
            t = feat_first[k[1]] if k[0] == 'feat' else tgt[k]
            if t is None:
                continue
            for sh in shapes:
                sh.click_action.target_slide = made[t][0]
        transition(slide, dur, auto)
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
    print(os.path.basename(out), len(made), 'slides', round(os.path.getsize(out) / 1e6, 2), 'MB')


if __name__ == '__main__':
    build(True, os.path.join(HERE, 'SEAGNAL_새기능_PPT_시험판_앱처럼.pptx'))
    build(False, os.path.join(HERE, 'SEAGNAL_새기능_PPT_시험판_일반.pptx'))
