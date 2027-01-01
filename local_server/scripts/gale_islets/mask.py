"""
파일명: local_server/scripts/gale_islets/mask.py
역할  : 육상 특보구역 부속 섬 만들기 2단계 — 받은 바탕지도 조각을 이어 붙여 땅·갯벌·바다·지명 글자를 가른다(mask.npz).
[연계] 순서·자료·까닭은 같은 폴더 README.md / 결과는 client/assets/gale_land_zones.geojson
[로드 순서] 없음(사람이 작업 폴더에서 실행)
"""
import numpy as np
from PIL import Image
from scipy import ndimage as N
T=[l.split()[0] for l in open('tiles.txt')];ij=[tuple(map(int,t.split('_'))) for t in T]
i0=min(i for i,_ in ij);j0=min(j for _,j in ij);W=(max(i for i,_ in ij)-i0+1)*256;H=(max(j for _,j in ij)-j0+1)*256
land=np.zeros((H,W),bool);cov=np.zeros((H,W),bool);flat=np.zeros((H,W),bool);navy=np.zeros((H,W),bool);from collections import Counter;c=Counter()
for t,(i,j) in zip(T,ij):
    a=np.array(Image.open(f'tiles/{t}.png').convert('RGBA')).astype(int);y,x=(j-j0)*256,(i-i0)*256
    if len(c)<4000 and (i+j)%9==0: c.update(map(tuple,a[::16,::16].reshape(-1,4)))
    r,g,b,al=[a[...,k] for k in range(4)];flat[y:y+256,x:x+256]=(g>r+12)&(g>b+25);navy[y:y+256,x:x+256]=(r<120)&(b<190)&(al>200);land[y:y+256,x:x+256]=(r>=b-2)&(r>215)&(g>r-12)&(g<=r+12)&~((r>251)&(g>251)&(b>251));cov[y:y+256,x:x+256]=al>200
print(c.most_common(6),W,H,i0,j0,'덮인 비율',cov.sum()/(len(T)*65536))
land=N.binary_fill_holes(N.binary_closing(land,iterations=2)|land)&~flat;unk=N.binary_dilation(N.binary_closing(navy,iterations=3));np.savez_compressed('mask.npz',unk=unk,land=land,flat=flat,cov=cov,i0=i0,j0=j0)
l,n=N.label(land);s=np.bincount(l.ravel())[1:];print('조각',n,'>=4px',(s>=4).sum(),sorted(s)[-8:])
