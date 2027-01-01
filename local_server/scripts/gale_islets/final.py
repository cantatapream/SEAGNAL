"""
파일명: local_server/scripts/gale_islets/final.py
역할  : 육상 특보구역 부속 섬 만들기 4단계 — 옛 뭍 + 고른 섬을 합쳐 앱이 읽는 파일(new.geojson)을 쓴다.
[연계] 순서·자료·까닭은 같은 폴더 README.md / 결과는 client/assets/gale_land_zones.geojson
[로드 순서] 없음(사람이 작업 폴더에서 실행)
"""
import json,pickle,sys,gzip
import numpy as np,shapely
from shapely.geometry import shape,Polygon
from shapely.ops import unary_union
from shapely import make_valid,STRtree
K=111.2*111.2*.82
def polys(g): return [q for p in getattr(g,'geoms',[g]) for q in getattr(p,'geoms',[p]) if q.geom_type=='Polygon' and q.area>0]
kept,out,names=pickle.load(open('v2.pkl','rb'));old=json.load(open('old.geojson'))['features']
oldp={}
for f in old:
    for p in f['geometry']['coordinates']: oldp.setdefault(f['properties']['id'],[]).append((Polygon(p[0]).representative_point() if Polygon(p[0]).is_valid else make_valid(Polygon(p[0])).representative_point(),p))
keep={z:[] for z in names};KP=[q for _,q in kept]
for z,q in kept:
    for pt,p in oldp[z]:
        if q.buffer(1e-4).contains(pt) and p not in keep[z]: keep[z].append(p)
KT=STRtree(KP);isl={z:[] for z in names};done=[]
for z,g,lon,lat,a,*r in sorted(out,key=lambda o:-o[4]):
    for q in polys(g):
        for i in KT.query(q,'intersects'): q=q.difference(KP[i])
        for d in done:
            if d.intersects(q): q=q.difference(d)
        for x in polys(q):
            if x.area*K>.002 and x.buffer(-.00015).area>0: isl[z].append(x);done.append(x)
# 바꾼 섬에서 옛 모양에는 있던 땅(앱 지도로도 땅)이 빠졌으면 되살린다
import math
from PIL import Image,ImageDraw
_m=np.load('mask.npz');_l=_m['land'];_i,_j=int(_m['i0']),int(_m['j0']);_n=256*4096
def onland(p):
    c=np.array(p.exterior.coords);x=(c[:,0]+180)/360*_n-_i*256;y=(1-np.arcsinh(np.tan(np.radians(c[:,1])))/math.pi)/2*_n-_j*256
    x0,y0=int(x.min()),int(y.min());im=Image.new('1',(int(x.max())-x0+2,int(y.max())-y0+2));ImageDraw.Draw(im).polygon(list(zip(x-x0,y-y0)),fill=1);r=np.array(im)
    return (_l[y0:y0+r.shape[0],x0:x0+r.shape[1]]&r).sum()/max(1,r.sum())
allz=unary_union(KP+[x for v in isl.values() for x in v])
for z,v in oldp.items():
    for pt,p in v:
        if p in keep[z]: continue
        for d in polys(make_valid(Polygon(p[0],p[1:])).difference(allz)):
            for e in polys(d.buffer(-.0006).buffer(.0007).intersection(d)):
                if e.area*K>.06 and onland(e)>.75:
                    t=[i for i,x in enumerate(isl[z]) if x.distance(e)<1e-6];print('되살림',names[z],round(e.area*K,2),[round(c,3) for c in e.centroid.coords[0]])
                    g=unary_union([e.buffer(.00005)]+[isl[z][i] for i in t]);isl[z]=[x for i,x in enumerate(isl[z]) if i not in t]+polys(g)
def ring(r):
    o=[]
    for x,y in r.coords:
        c=[round(x,4),round(y,4)]
        if not o or o[-1]!=c:o.append(c)
    return o if len(o)>=4 else None
feats=[]
W=json.load(open('wrnArea.geojson'))['features']
G=lambda c,t:unary_union([make_valid(shape(f['geometry'])).simplify(t) for f in W if f['properties']['regid'][0]==c])
LAND=shapely.union(G('L',.0001),unary_union([make_valid(x.buffer(0)) for v in isl.values() for x in v]));SEA=G('S',.0003);shapely.prepare(LAND);shapely.prepare(SEA)
oc={f['properties']['id']:f for f in old}
for f in old:
    z=f['properties']['id'];ps=list(keep[z]);nk=len(ps)
    for x in isl[z]:
        s=x.simplify(.00015)
        for y in polys(s if s.is_valid and not s.is_empty else x):
            rs=[ring(y.exterior)]+[ring(h) for h in y.interiors if Polygon(h).area*K>.02]
            if rs[0] and Polygon(rs[0]).area*K>.0015: ps.append([r for r in rs if r])
    ps.sort(key=lambda p:-Polygon(p[0]).area)
    coast=[]
    for pi,poly in enumerate(ps):
        for ri,r in enumerate(poly):
            a=np.array(r);A,B=a[:-1],a[1:];m=(A+B)/2;kx=np.cos(np.radians(a[0][1]));dx=(B[:,0]-A[:,0])*kx;dy=B[:,1]-A[:,1];l=np.hypot(dx,dy);l[l==0]=1;nx=-dy/l/kx;ny=dx/l;sea=np.zeros(len(A),bool)
            for sg in(1,-1):
                ok=~shapely.contains_xy(LAND,m[:,0]+nx*.006*sg,m[:,1]+ny*.006*sg);s=np.zeros(len(A),bool)
                for t in(.006,.02,.05): s|=shapely.contains_xy(SEA,m[:,0]+nx*t*sg,m[:,1]+ny*t*sg)
                sea|=ok&s
            i=0
            while i<len(sea):
                if sea[i]:
                    j=i
                    while j<len(sea) and sea[j]: j+=1
                    coast.append([pi,ri,i,j]);i=j
                else:i+=1
    feats.append({'type':'Feature','properties':{'id':z,'name':f['properties']['name'],'coast':coast},'geometry':{'type':'MultiPolygon','coordinates':ps}})
s=json.dumps({'type':'FeatureCollection','features':feats},ensure_ascii=False,separators=(',',':'));open('new.geojson','w').write(s)
print('조각',sum(len(f['geometry']['coordinates']) for f in feats),'점',sum(len(r) for f in feats for p in f['geometry']['coordinates'] for r in p),'KB',len(s.encode())//1024,'gz',len(gzip.compress(s.encode()))//1024,'빈 구역',[f['properties']['name'] for f in feats if not f['geometry']['coordinates']],'뭍 그대로',sum(map(len,keep.values())))
