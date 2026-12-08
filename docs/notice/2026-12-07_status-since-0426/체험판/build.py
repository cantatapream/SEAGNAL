# 체험판 한 파일 만들기: src.html 의 자리표시를 채워 「SEAGNAL_새기능_체험.html」 하나로 만든다(인터넷 없이 파일만 보내도 열림).
#   /*IMAGES*/{}  ← img/ 의 사진·그림(jpg·gif·png)을 글자(base64)로
#   /*PARTS*/{}   ← app/parts.json (운영 앱이 직접 그린 화면 조각 HTML)
#   /*APPCSS*/    ← app/app.css   (그 화면에 걸린 앱 CSS)
#   /*FONTS*/     ← 앱 글꼴(Noto Sans KR · Inter, client/assets/vendor/fonts) 중 이 파일에 실제로 나오는 글자가 든 묶음만
import base64, glob, json, os, re
D = os.path.dirname(os.path.abspath(__file__))
FONTDIR = os.path.join(D, '../../../../client/assets/vendor/fonts')
MIME = {'.jpg': 'image/jpeg', '.gif': 'image/gif', '.png': 'image/png', '.webp': 'image/webp'}

imgs = {}
for p in sorted(glob.glob(os.path.join(D, 'img', '*'))):
    k, ext = os.path.splitext(os.path.basename(p))
    if ext in MIME:
        imgs[k] = 'data:%s;base64,%s' % (MIME[ext], base64.b64encode(open(p, 'rb').read()).decode())
parts = open(os.path.join(D, 'app', 'parts.json'), encoding='utf-8').read()
appcss = open(os.path.join(D, 'app', 'app.css'), encoding='utf-8').read()
src = open(os.path.join(D, 'src.html'), encoding='utf-8').read()
for mark in ('/*IMAGES*/{}', '/*PARTS*/{}', '/*APPCSS*/', '/*FONTS*/'):
    assert src.count(mark) == 1, mark

# 글꼴 묶음 하나에서 실제로 쓰는 글자만 남긴다(fontTools 가 있으면. 없으면 묶음 그대로 — 파일이 2MB 쯤 커진다)
def shrink(path, chars):
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
    except ImportError:
        return open(path, 'rb').read()
    import io
    f = TTFont(path); cmap = set(f.getBestCmap())
    opt = subset.Options(); opt.flavor = 'woff2'; opt.layout_features = ['*']
    sub = subset.Subsetter(opt); sub.populate(unicodes=[c for c in chars if c in cmap]); sub.subset(f)
    b = io.BytesIO(); f.flavor = 'woff2'; f.save(b); return b.getvalue()

# 글꼴: 화면에 나올 수 있는 글자 전부(본문 틀 + 앱 조각)
chars = {ord(c) for c in src + parts + appcss}
faces, nbytes = [], 0
for blk in re.findall(r'@font-face\s*{[^}]*}', open(os.path.join(FONTDIR, 'fonts.css'), encoding='utf-8').read()):
    fam = re.search(r"font-family:\s*'([^']+)'", blk).group(1)
    w = int(re.search(r'font-weight:\s*(\d+)', blk).group(1))
    if fam not in ('Noto Sans KR', 'Inter') or w not in (400, 500, 700):
        continue
    rng = re.search(r'unicode-range:\s*([^;]+);', blk).group(1)
    hit = False
    for r in rng.split(','):
        a, _, b = r.strip()[2:].partition('-')
        lo, hi = int(a, 16), int(b or a, 16)
        if any(lo <= c <= hi for c in chars):
            hit = True; break
    if not hit:
        continue
    url = re.search(r'url\(([^)]+)\)', blk).group(1)
    raw = shrink(os.path.join(FONTDIR, url), chars); nbytes += len(raw)
    faces.append("@font-face{font-family:'%s';font-weight:%d;font-style:normal;font-display:block;src:url(data:font/woff2;base64,%s) format('woff2');unicode-range:%s}"
                 % (fam, w, base64.b64encode(raw).decode(), rng))

out = (src.replace('/*IMAGES*/{}', json.dumps(imgs)).replace('/*PARTS*/{}', parts)
       .replace('/*APPCSS*/', appcss).replace('/*FONTS*/', '\n'.join(faces)))
open(os.path.join(D, 'SEAGNAL_새기능_체험.html'), 'w', encoding='utf-8').write(out)
print(len(imgs), 'images,', len(faces), 'font files (%.0f KB),' % (nbytes / 1024), round(len(out.encode()) / 1024 / 1024, 2), 'MB')
