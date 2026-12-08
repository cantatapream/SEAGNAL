# 체험판 한 파일 만들기: src.html 의 /*IMAGES*/ 자리에 img/*.jpg 를 글자(base64)로 넣어
# 「SEAGNAL_새기능_체험.html」 하나로 만든다(인터넷 없이 파일만 보내도 열림).
import base64, glob, json, os
D = os.path.dirname(os.path.abspath(__file__))
imgs = {os.path.basename(p)[:-4]: 'data:image/jpeg;base64,' + base64.b64encode(open(p, 'rb').read()).decode()
        for p in sorted(glob.glob(os.path.join(D, 'img', '*.jpg')))}
src = open(os.path.join(D, 'src.html'), encoding='utf-8').read()
assert src.count('/*IMAGES*/{}') == 1
out = src.replace('/*IMAGES*/{}', json.dumps(imgs))
open(os.path.join(D, 'SEAGNAL_새기능_체험.html'), 'w', encoding='utf-8').write(out)
print(len(imgs), 'images,', round(len(out) / 1024 / 1024, 1), 'MB')
