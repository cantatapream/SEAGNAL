"""
파일명: local_server/scripts/gale_islets/need.py
역할  : 육상 특보구역 부속 섬 만들기 1단계 — 옛 모양·mmis·시군구 자료를 조각으로 풀고(src.pkl), 섬 둘레의 바탕지도 조각 목록(tiles.txt)을 적는다.
[연계] 순서·자료·까닭은 같은 폴더 README.md / 결과는 client/assets/gale_land_zones.geojson
[로드 순서] 없음(사람이 작업 폴더에서 실행)
"""
import json,math,pickle
from multiprocessing import Pool
from shapely.geometry import shape
from shapely import make_valid,STRtree
K=111.2*111.2*.82;Z=12;N=2**Z
def polys(g): return [q for p in getattr(g,'geoms',[g]) for q in getattr(p,'geoms',[p]) if q.geom_type=='Polygon' and q.area>0]
def g(f): return f['properties'],polys(make_valid(make_valid(shape(f['geometry'])).simplify(.00003)))
L=lambda p:json.load(open(p))['features']
if __name__=='__main__':
    old=L('old.geojson');ids={f['properties']['id'] for f in old}
    a3=[f for f in L('area3.json') if f['properties']['WarnCode'] in ids];sg=L('sggall.json')
    with Pool() as p: O=p.map(g,old,2);A=p.map(g,a3,2);S=p.map(g,sg,2)
    ot=[q for _,ps in O for q in ps];T=STRtree(ot);S=[(p,ps) for p,ps in S if any(len(T.query(q,'intersects')) for q in ps)]
    pickle.dump((O,A,S),open('src.pkl','wb'))
    t=set()
    for ps in [x for D in(O,A,S) for _,x in D]:
        for q in ps:
            if q.area*K>400: continue
            x0,y0,x1,y1=q.buffer(.012).bounds
            X=lambda x:int((x+180)/360*N);Y=lambda y:int((1-math.asinh(math.tan(math.radians(y)))/math.pi)/2*N)
            for i in range(X(x0),X(x1)+1):
                for j in range(Y(y1),Y(y0)+1): t.add((i,j))
    print(len(t),[p.get('SIG_KOR_NM') for p,_ in S][:80])
    M=20037508.342789244
    with open('tiles.txt','w') as f:
        for i,j in sorted(t):
            s=2*M/N;f.write(f"{i}_{j} {-M+i*s},{M-(j+1)*s},{-M+(i+1)*s},{M-j*s}\n")
