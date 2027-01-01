"""
파일명: local_server/scripts/gale_islets/check.py
역할  : 육상 특보구역 부속 섬 만들기 확인 — 바탕지도와 픽셀로 대조해 바다에 칠한 넓이·사라진 땅·칠해진 섬 수를 옛것과 견준다.
[연계] 순서·자료·까닭은 같은 폴더 README.md / 결과는 client/assets/gale_land_zones.geojson
[로드 순서] 없음(사람이 작업 폴더에서 실행)
"""
import json,sys,math,pickle
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as N
from shapely.geometry import Polygon
from shapely import make_valid,STRtree
K=111.2*111.2*.82
m=np.load('mask.npz');land,flat,unk,cov=m['land'],m['flat'],m['unk'],m['cov'];i0,j0=int(m['i0']),int(m['j0']);n=256*4096;H,W=land.shape
ll=lambda x,y:(round((x+i0*256)/n*360-180,3),round(math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+j0*256)/n)))),3))
def ras(fn):
    a=np.zeros((H,W),np.uint8)
    im=Image.new('L',(W,H));d=ImageDraw.Draw(im)
    for zi,f in enumerate(json.load(open(fn))['features'],1):
        for p in f['geometry']['coordinates']:
            for k,r in enumerate(p):
                c=np.array(r);x=(c[:,0]+180)/360*n-i0*256-.5;y=(1-np.arcsinh(np.tan(np.radians(c[:,1])))/math.pi)/2*n-j0*256-.5
                d.polygon(list(zip(x,y)),fill=0 if k else zi)
    return np.array(im)
nm=[f['properties']['name'] for f in json.load(open('old.geojson'))['features']]
o,w=ras('old.geojson'),ras(sys.argv[1]);k=.00098*.98
k=(40075016.7/n*.82)**2/1e6
sea=cov&~land&~flat&~unk;sea=N.binary_erosion(sea,iterations=2)
print('바다 위 칠 옛 %.1f 새 %.1f km2 | 갯벌 위 칠 옛 %.1f 새 %.1f'%tuple(k*x.sum() for x in((o>0)&sea,(w>0)&sea,(o>0)&flat,(w>0)&flat)))
def rep(t,b,mn):
    l,c=N.label(N.binary_opening(b));s=np.bincount(l.ravel())*k;r=[(round(s[i],2),)+ll(*N.center_of_mass(l[q]==i)[::-1] if 0 else ((q[1].start+q[1].stop)/2,(q[0].start+q[0].stop)/2)) for i,q in enumerate(N.find_objects(l),1) if s[i]>mn]
    print(t,'%.1f km2'%(b.sum()*k),sorted(r)[::-1][:14])
rep('새로 바다에 칠',(w>0)&(o==0)&sea,.1);rep('옛칠 땅이 사라짐',(o>0)&(w==0)&land,.08);rep('구역 바뀐 땅',(o>0)&(w>0)&(o!=w)&land,.05)
l,c=N.label(land,np.ones((3,3)));s=np.bincount(l.ravel())*k;pn=np.bincount(l.ravel(),((w>0)).ravel())*k;po=np.bincount(l.ravel(),((o>0)).ravel())*k;ob=N.find_objects(l)
for a,b in((.02,.1),(.1,1),(1,50)):
    q=[i for i in range(1,c+1) if a<=s[i]<b];
    q=[i for i in q if N.binary_dilation(l[ob[i-1]]==i).any()]
    print('섬/땅덩이 %.2f~%.0fkm2'%(a,b),len(q),'개 중 반 넘게 칠한 것 옛',sum(po[i]>.5*s[i] for i in q),'새',sum(pn[i]>.5*s[i] for i in q))
