# -*- coding: utf-8 -*-
"""
전체판 PPT 의 글자 검사 (2026-12-10) — 만든 pptx 를 다시 열어, 슬라이드마다 모든 글을 본다.

무엇을 보나(초보자용) — 사용자가 실제 파워포인트에서 짚은 네 가지:
  ① 넘침      글이 자기 칸(알약 · 말풍선 · 구조도 칸 · 설명 카드)보다 길거나 높지 않은가, 화면 밖으로 나가지 않는가
  ② 낱말 끊김 모든 글 도형의 「자동 줄바꿈」이 꺼져 있는가(꺼져 있으면 파워포인트가 스스로 줄을 바꾸지 못한다)
              + 우리가 박아 넣은 줄바꿈이 전부 빈칸 자리(또는 길게 이은 「·」 뒤)인가
  ③ 가운데    칸(바탕 · 테두리가 있는 도형) 안의 글이 가로 · 세로 가운데인가
  ④ 겹침      글끼리 겹치지 않는가

쓰는 법:
  python3 check_text.py <pptx> <기록 폴더>      (기록 폴더에 build_full.py 가 남긴 <pptx 이름>.texts.json 이 있어야 한다)

[연계] 글자 폭 어림은 build_full.cw 를 그대로 쓴다(실제보다 조금 넓게 잡은 값) — 그 어림이 틀리면 이 검사도 같이 틀린다.
       그래서 「넘치지 않는다」는 「어림 폭 기준으로」라는 뜻이다. 실제 화면 확인은 파워포인트가 있는 PC 에서만 할 수 있다.
"""
import os, re, sys, json, zipfile
from lxml import etree
from build_full import cw, FONT, FONT_T, EMOJI

A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
P = '{http://schemas.openxmlformats.org/presentationml/2006/main}'
PX = 7620.0
LEFT_OK = re.compile(r'^!!(mi\d+|a_g\d+)$')        # 일부러 왼쪽 정렬인 칸: 왼쪽 목록의 줄 · 설명 카드의 초록/노란 안내 칸(여러 줄 글)


def shapes(root):
    """슬라이드의 도형을 그린 순서대로 → [{name, x, y, w, h, vis 눈에 보이는 칸인가, pic 그림인가, body}]"""
    out = []
    for el in root.iter(P + 'sp', P + 'pic'):
        c = el.find('.//' + P + 'cNvPr')
        off, ext = el.find('.//' + A + 'off'), el.find('.//' + A + 'ext')
        if off is None:
            continue
        sp = el.find(P + 'spPr')
        fill = sp.find(A + 'solidFill') if sp is not None else None
        grad = sp.find(A + 'gradFill') if sp is not None else None
        alpha = fill.find('.//' + A + 'alpha') if fill is not None else None
        ln = sp.find(A + 'ln') if sp is not None else None
        vis = (fill is not None and (alpha is None or int(alpha.get('val')) > 0)) or grad is not None or (ln is not None and ln.find(A + 'solidFill') is not None)
        out.append(dict(name=c.get('name'), x=int(off.get('x')) / PX, y=int(off.get('y')) / PX, w=int(ext.get('cx')) / PX, h=int(ext.get('cy')) / PX,
                        vis=vis, pic=el.tag == P + 'pic', body=el.find(P + 'txBody')))
    return out


def lines_of(body):
    """글 → 줄 목록 [[(글, 크기 px, 굵게, 글꼴, 자간 em)]] 과 줄 높이(px)"""
    out, lh = [], None
    for p in body.findall(A + 'p'):
        sp = p.find(A + 'pPr/' + A + 'lnSpc/' + A + 'spcPts')
        if sp is not None:
            lh = int(sp.get('val')) / 100 / .6
        cur = []
        for el in p:
            if el.tag == A + 'br':
                out.append(cur); cur = []
            elif el.tag == A + 'r':
                rp = el.find(A + 'rPr')
                size = int(rp.get('sz')) / 100 / .6
                face = rp.find(A + 'latin').get('typeface')
                cur.append((el.find(A + 't').text or '', size, rp.get('b') == '1', face, int(rp.get('spc', 0)) / 100 / .6 / size))
        out.append(cur)
    return out, lh


def width(line):
    return sum((cw(ch, b, face) + spc) * size for t, size, b, face, spc in line for ch in t)


def check(pptx, rec):
    log = json.load(open(os.path.join(rec, os.path.basename(pptx) + '.texts.json'), encoding='utf-8'))
    z = zipfile.ZipFile(pptx)
    n_slides = len([n for n in z.namelist() if re.match(r'ppt/slides/slide\d+\.xml$', n)])
    assert n_slides == len(log), (n_slides, len(log))
    bad, count = [], dict(글도형=0, 줄=0, 자간줄임=0, 글자줄임=0, 여러줄=0)
    for no in range(1, n_slides + 1):
        S = shapes(etree.fromstring(z.read('ppt/slides/slide%d.xml' % no)))
        L = log[no - 1]
        inks = []
        for i, s in enumerate(S):
            b = s['body']
            if b is None or not ''.join(b.itertext()).strip():
                continue
            count['글도형'] += 1
            name = s['name']
            bp = b.find(A + 'bodyPr')
            err = lambda kind, msg: bad.append((no, name, kind, msg))
            # ② 자동 줄바꿈이 꺼져 있나
            if bp.get('wrap') != 'none':
                err('낱말 끊김', '자동 줄바꿈이 켜져 있다')
            ls, lh = lines_of(b)
            count['줄'] += len(ls)
            count['여러줄'] += len(ls) > 1
            txt = [''.join(t for t, *_ in ln) for ln in ls]
            # ② 박아 넣은 줄바꿈이 빈칸 자리인가 — 원래 글에서 줄 사이가 빈칸(또는 「·」 뒤)인지 본다
            if name not in L:
                err('기록', '만들 때의 기록에 없는 글 도형')
            else:
                src = L[name]['src'].replace('️', '').replace('➜', '→').replace('🔺', '▲')
                pos, okb = 0, True
                for k, ln in enumerate(txt):
                    at = src.find(ln, pos)
                    if at < 0:
                        okb = False; break
                    gap = src[pos:at]
                    if k and not (gap in (' ', '\n') or (gap == '' and txt[k - 1].endswith('·'))):
                        okb = False; break
                    pos = at + len(ln)
                if not okb or src[pos:].strip():
                    err('낱말 끊김', '줄바꿈이 빈칸 자리가 아니다: %r ← %r' % (txt, src))
                count['자간줄임'] += L[name]['spc'] < 0
                count['글자줄임'] += L[name]['scale'] < 1
            # ① 넘침 — 폭 · 높이
            ins = [int(bp.get(k, 91440)) / PX for k in ('lIns', 'tIns', 'rIns', 'bIns')]
            iw = s['w'] - ins[0] - ins[2]
            mw = max(width(ln) for ln in ls)
            big = max(sz for ln in ls for _, sz, *_ in ln)
            th = len(ls) * (lh or big * 1.3) if (lh or len(ls) > 1) else big * 1.25
            if mw > iw + .6:
                err('넘침', '글 폭 %.1f > 칸 안쪽 폭 %.1f  %r' % (mw, iw, txt))
            if th > s['h'] + 1.5 and not (len(ls) == 1 and big * 1.05 <= s['h']):
                err('넘침', '글 높이 %.1f > 칸 높이 %.1f  %r' % (th, s['h'], txt))
            algn = (b.find(A + 'p/' + A + 'pPr').get('algn') or 'l')
            anchor = bp.get('anchor', 't')
            x0 = s['x'] + ins[0] + (0 if algn == 'l' else (iw - mw) / 2 if algn == 'ctr' else iw - mw)
            y0 = s['y'] + ((s['h'] - th) / 2 if anchor == 'ctr' else ins[1])
            ink = (x0, y0, x0 + mw, y0 + th)
            if ink[0] < -.5 or ink[2] > 1600.5 or ink[1] < -.5 or ink[3] > 900.5:
                err('넘침', '화면 밖으로 나간다 %s' % (tuple(round(v) for v in ink),))
            # ① 넘침 — 이 글을 담은 칸(이 도형보다 먼저 그린, 눈에 보이는 가장 작은 칸) 밖으로 나가지 않는가
            cx, cy = (ink[0] + ink[2]) / 2, (ink[1] + ink[3]) / 2
            holder = [o for o in S[:i + 1] if o['vis'] and not o['pic'] and o['x'] - .5 <= cx <= o['x'] + o['w'] + .5 and o['y'] - .5 <= cy <= o['y'] + o['h'] + .5
                      and not o['name'].startswith(('!!bz', '!!dim', '!!ring', '!!tap', '!!top', '!!side'))]
            if holder:
                o = min(holder, key=lambda o: o['w'] * o['h'])
                if ink[0] < o['x'] - .6 or ink[2] > o['x'] + o['w'] + .6 or ink[1] < o['y'] - 2.5 or ink[3] > o['y'] + o['h'] + 2.5:
                    err('넘침', '담긴 칸 %s 밖으로 나간다  %r' % (o['name'], txt))
            # ③ 가운데 — 눈에 보이는 칸에 직접 쓴 글
            if s['vis'] and not LEFT_OK.match(name):
                if algn != 'ctr' or anchor != 'ctr':
                    err('가운데', '칸 안의 글이 가운데 정렬이 아니다(가로 %s · 세로 %s)' % (algn, anchor))
                else:
                    pic = next((o for o in S if o['pic'] and o['name'] == name + 'e'), None)
                    lft = pic['x'] if pic else ink[0]
                    off = (lft + ink[2]) / 2 - (s['x'] + s['w'] / 2)
                    if abs(off) > 3:
                        err('가운데', '글(과 앞 그림) 묶음이 칸 가운데에서 %.1fpx 벗어났다  %r' % (off, txt))
                    if ins[1] != ins[3]:
                        err('가운데', '위 · 아래 여백이 다르다')
            if s['vis'] and LEFT_OK.match(name) and anchor != 'ctr':
                err('가운데', '세로 가운데가 아니다')
            inks.append((name, ink, txt))
        # ④ 겹침 — 글끼리
        for a in range(len(inks)):
            for c in range(a + 1, len(inks)):
                (n1, r1, t1), (n2, r2, t2) = inks[a], inks[c]
                ox, oy = min(r1[2], r2[2]) - max(r1[0], r2[0]), min(r1[3], r2[3]) - max(r1[1], r2[1])
                if ox > 1.5 and oy > 2.5:
                    bad.append((no, n1 + ' × ' + n2, '겹침', '%r 와 %r 가 %.0f×%.0fpx 겹친다' % (t1, t2, ox, oy)))
    return n_slides, count, bad


if __name__ == '__main__':
    n, count, bad = check(sys.argv[1], sys.argv[2])
    print(os.path.basename(sys.argv[1]), '슬라이드', n, count)
    kinds = {}
    for b in bad:
        kinds[b[2]] = kinds.get(b[2], 0) + 1
    print('  문제', len(bad), kinds)
    seen = set()
    for no, name, kind, msg in bad:
        key = (name, kind, msg)
        if key in seen:
            continue
        seen.add(key)
        print('   슬라이드 %d  %s  [%s] %s' % (no, name, kind, msg))
    sys.exit(1 if bad else 0)
