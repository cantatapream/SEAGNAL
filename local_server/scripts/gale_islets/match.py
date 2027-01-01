"""
파일명: local_server/scripts/gale_islets/match.py
역할  : 육상 특보구역 부속 섬 만들기 3단계 — 바탕지도의 섬마다 가장 잘 맞는 조각을 고르고(밀렸으면 옮기고) 어느 구역인지 정한다(v2.pkl).
[연계] 순서·자료·까닭은 같은 폴더 README.md / 결과는 client/assets/gale_land_zones.geojson
[로드 순서] 없음(사람이 작업 폴더에서 실행)
"""
import json,math,os,pickle,sys
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as N
from shapely.geometry import Polygon,Point,box
from shapely.ops import unary_union
from shapely import STRtree,make_valid
from shapely.affinity import translate
K=111.2*111.2*.82
# 섬이 본체인 구역 — 나머지 구역은 가장 큰 조각(뭍)을 늘 옛 모양 그대로 둔다
ISLZ={'신안(흑산면제외)','흑산도.홍도','완도(여서도 제외)','완도여서도','진도','군산옥도면(어청도 제외)','군산어청도','부안위도면','영광낙월면','거문도.초도','추자도','연평도.우도','백령도.대청도','보령도서','옹진','울릉도.독도','거제','남해','강화','인천영종'}
def polys(g): return [q for p in getattr(g,'geoms',[g]) for q in getattr(p,'geoms',[p]) if q.geom_type=='Polygon' and q.area>0]
m=np.load('mask.npz');land=m['land'];cov=m['cov'];unk=m['unk'];i0,j0=int(m['i0']),int(m['j0']);n=256*4096
def px(lon,lat): return ((np.asarray(lon)+180)/360*n-i0*256,(1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*n-j0*256)
def ll(x,y): return (x+i0*256)/n*360-180,math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+j0*256)/n))))
O,A,S=pickle.load(open('src.pkl','rb'))
names={p['id']:p['name'] for p,_ in O}
src={'O':[(p['id'],q) for p,ps in O for q in ps],'A':[(p['WarnCode'],q) for p,ps in A for q in ps],'S':[(p['SIG_CD'],q) for p,ps in S for q in ps if q.area*K<2500]}
_n={p['id']:p['name'] for p,_ in O}
_b={}
for z,q in src['A']:
    if _n[z] not in ISLZ: _b[z]=max(_b.get(z,0),q.area)
src['A']=[(z,q) for z,q in src['A'] if q.area<_b.get(z,9)]
T={k:STRtree([q for _,q in v]) for k,v in src.items()}
def ras(ps,x0,y0,w,h):
    im=Image.new('1',(w,h));d=ImageDraw.Draw(im)
    for p in ps:
        for k,r in enumerate([p.exterior]+list(p.interiors)):
            c=np.array(r.coords);x,y=px(c[:,0],c[:,1]);d.polygon(list(zip(x-x0-.5,y-y0-.5)),fill=0 if k else 1)
    return np.array(im,bool)
lab,cnt=N.label(land,structure=np.ones((3,3)));size=np.bincount(lab.ravel());ob=N.find_objects(lab)
pk=lambda lat:(40075016.7/n*math.cos(math.radians(lat)))**2/1e6
comps=[]
for c in range(1,cnt+1):
    if size[c]<4: continue
    s=ob[c-1];y0,y1,x0,x1=s[0].start,s[0].stop,s[1].start,s[1].stop
    lon,lat=ll((x0+x1)/2,(y0+y1)/2);comps.append((c,x0,y0,x1,y1,lon,lat,size[c]*pk(lat)))
# 옛 조각이 어느 땅덩이에 얼마나 걸리나
owner={} # comp -> {zone:px}
oldc=[]
for z,q in src['O']:
    x,y=px(*[np.array(v) for v in zip(*q.exterior.coords)]);x0,y0,x1,y1=int(max(0,x.min())),int(max(0,y.min())),int(x.max())+2,int(y.max())+2
    L=lab[y0:y1,x0:x1];r=ras([q],x0,y0,L.shape[1],L.shape[0]);b=np.bincount(L[r],minlength=1);d={int(k):int(b[k]) for k in np.nonzero(b)[0] if k}
    oldc.append((z,q,d,int(r.sum())))
    for k,v in d.items(): owner.setdefault(k,{});owner[k][z]=owner[k].get(z,0)+v
big={c[0] for c in comps if c[7]>400}
# 섬이 본체인 구역이 아니면 가장 큰 조각(뭍)은 늘 옛 모양 그대로. 다른 구역과 붙어 있는 조각도 뭍으로 본다
biggest={}
for i,(z,q,d,t) in enumerate(oldc):
    if names[z] not in ISLZ and (z not in biggest or q.area>oldc[biggest[z]][1].area): biggest[z]=i
OT=STRtree([o[1] for o in oldc])
mainl=set(biggest.values())|{i for i,o in enumerate(oldc) if any(j!=i and oldc[j][0]!=o[0] and o[1].buffer(.0003).intersection(oldc[j][1].buffer(.0003)).length>.02 for j in OT.query(o[1].buffer(.0005)))}
# 구역 경계가 지나가는 땅덩이(뭍·제주 등)는 옛 모양 그대로
for c,d in owner.items():
    t=sum(d.values())
    if sum(v>.03*t and v>30 for v in d.values())>1: big.add(c)
kept=[];
for i,(z,q,d,t) in enumerate(oldc):
    s=sum(d.values())
    if i in mainl or s and sum(v for k,v in d.items() if k in big)>.5*s: kept.append((z,q))
KT=STRtree([q for _,q in kept])
# 시군구 -> 구역(그 시군구 안에 있는 옛/ mmis 구역)
near={}
Z0={z:unary_union([make_valid(q) for zz,q in src['O'] if zz==z]) for z in names}
for p,ps in S:
    zs={}
    for q in ps:
        for i in T['O'].query(q,'intersects'):
            a=q.intersection(src['O'][i][1]).area
            if a*K>.05 or a>.3*src['O'][i][1].area: zs[src['O'][i][0]]=zs.get(src['O'][i][0],0)+a
        for i in T['A'].query(q,'intersects'):
            a=q.intersection(src['A'][i][1]).area
            if a>.3*src['A'][i][1].area and a*K>.02: zs[src['A'][i][0]]=zs.get(src['A'][i][0],0)+a
    t=sum(zs.values());near[p['SIG_CD']]={z for z,a in zs.items() if a>.1*t or a>.5*Z0[z].area}
Z={}
for z in names: Z[z]=unary_union([make_valid(q) for k in'OA' for zz,q in src[k] if zz==z])
EXC=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'exceptions.json')))
out=[];log=[];st={}
done=[]
for c,x0,y0,x1,y1,lon,lat,a in sorted(comps,key=lambda c:-c[7]):
    if c in big: continue
    P=14 if a<3 else 30;X0,Y0=max(0,x0-P),max(0,y0-P);X1,Y1=min(land.shape[1],x1+P),min(land.shape[0],y1+P)
    C=lab[Y0:Y1,X0:X1]==c;C=N.binary_dilation(C) if a<.3 else C;other=(lab[Y0:Y1,X0:X1]>0)&~C;w,h=C.shape[1],C.shape[0]
    if not cov[Y0:Y1,X0:X1].any(): continue
    l0,t0=ll(X0,Y1);l1,t1=ll(X1,Y0);bb=box(l0,t0,l1,t1);best=(0,);G=~unk[Y0:Y1,X0:X1];Ld=(lab[Y0:Y1,X0:X1]>0)|C
    pr=[p for b,p in done if b.intersects(bb)]
    if pr and (ras(pr,X0,Y0,w,h)&C).sum()>.5*C.sum(): st['이미 칠함']=st.get('이미 칠함',0)+1;continue
    if (C&G).sum()<3: G=G|True
    if len(KT.query(bb)) :
        kr=ras([kept[i][1] for i in KT.query(bb)],X0,Y0,w,h)
        if (kr&C).sum()>.5*C.sum(): st['뭍 모양에 이미 포함']=st.get('뭍 모양에 이미 포함',0)+1;continue
    cand={}
    for k in'ASO':
        ps=[(i,)+src[k][i] for i in T[k].query(bb)]
        ps=[(z,q,ras([q],X0,Y0,w,h)) for _,z,q in ps if q.area*K<max(12*a,.2)+a]
        cand[k]=ps;ch=[t for t in ps if t[2].any() and (t[2]&Ld&G).sum()>.35*(t[2]&G).sum() and (t[2]&C).any()]
        if ch:
            u=np.any([t[2] for t in ch],0);iou=(u&Ld&G).sum()/max(1,((u|C)&G).sum())+{'A':.03,'S':0,'O':-.08}[k]
            if iou>best[0]: best=(iou,k,[(t[0],t[1]) for t in ch],(0,0))
    if best[0]<.5:   # 자료가 밀린 섬: 조각을 통째로 옮겨 맞춘다
        for k in'SA':
            for z,q,r in cand[k]:
                if not .4<q.area*K/a<2.2: continue
                ys,xs=np.nonzero(r)
                if not len(ys): continue
                cy,cx=N.center_of_mass(C);dx,dy=cx-xs.mean(),cy-ys.mean()
                gx=(ll(X0+cx,Y0+cy)[0]-ll(X0+xs.mean(),0)[0]);gy=ll(0,Y0+cy)[1]-ll(0,Y0+ys.mean())[1]
                q2=translate(q,gx,gy);r2=ras([q2],X0,Y0,w,h);iou=(r2&C).sum()/(r2|C).sum()-.05
                if iou>max(best[0],.5): best=(iou,k,[(z,q2)],(round(dx*30),round(-dy*30)))
    if best[0]<.25: 
        if a>.03: log.append(('못 채움',round(lon,3),round(lat,3),round(a,2),round(best[0],2)))
        st['못 채움']=st.get('못 채움',0)+1;continue
    # 구역 정하기: 날씨누리 > mmis > 같은 시군구의 가장 가까운 구역
    pt=Point(lon,lat);how='옛';own=owner.get(c,{});zone=max(own,key=own.get) if own and max(own.values())>=.15*C.sum() else None
    if not zone:
        ch=[t for t in cand['A'] if (t[2]&C).sum()>.15*C.sum()];how='mmis'
        if ch: zone=max(ch,key=lambda t:(t[2]&C).sum())[0]
    if not zone:
        how='시군구';ss=[(z,q) for z,q in best[2]] if best[1]=='S' else [(t[0],t[1]) for t in cand['S'] if (t[2]&C).sum()>.1*C.sum()]
        sc=ss[0][0] if ss else None;zs=near.get(sc) or ()
        if zs: zone=min(zs,key=lambda z:Z[z].distance(pt))
    for e in EXC:
        if abs(lon-e[0])<e[2] and abs(lat-e[1])<e[2]: zone=next(z for z,nm in names.items() if nm==e[3]);how='예외'
    if not zone: log.append(('구역 모름',round(lon,3),round(lat,3),round(a,2),0));continue
    st[(best[1],how)]=st.get((best[1],how),0)+1
    if best[3]!=(0,0): st['옮김']=st.get('옮김',0)+1
    for _,q in best[2]: done.append((box(*q.bounds),q))
    out.append((zone,unary_union([make_valid(q) for _,q in best[2]]),lon,lat,a,round(best[0],2),best[1],how,best[3]))
print(st,len(kept),'뭍 조각');log=[t for t in log if KT.geometries[KT.nearest(Point(t[1],t[2]))].distance(Point(t[1],t[2]))>0]
print(sorted(log,key=lambda t:-t[3])[:40])
pickle.dump((kept,out,names),open('v2.pkl','wb'))
print('시군구로 정한 큰 섬',[(names[o[0]],round(o[2],3),round(o[3],3),round(o[4],2)) for o in sorted(out,key=lambda o:-o[4]) if o[7]=='시군구'][:60])
print('낮은 점수',[(names[o[0]],round(o[2],3),round(o[3],3),round(o[4],2),o[5],o[6]) for o in sorted(out,key=lambda o:-o[4]) if o[5]<.55][:30])
