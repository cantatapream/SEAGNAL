#!/usr/bin/env python3
"""build_gale_zone_table.py — 날씨누리 특보구역 지도(wrnArea.geojson)에서 육상 특보구역 표(gale_zone_table.json)를 만든다.

왜: 통보문은 「강원도(강릉평지, 태백)」처럼 「시·도(구역, …)」 꼴로 적는데, 지도 파일에는 구역이 어느 시·도에 딸렸는지 적혀 있지 않다
    (구역 번호 앞자리도 안 맞는다 — 옹진은 번호가 경기도(L101…)인데 통보문은 「인천(옹진)」으로 쓴다).
    그래서 구역 도형이 어느 시·도 도형 안에 드는지를 재서 딸린 곳을 정한다. 2026-12-25 실측: 280곳 모두 한 곳에 절반 넘게 든다
    (흑산도.홍도만 「전남광주」와 「흑산도.홍도」 둘 다 — 통보문은 「전라남도(흑산도.홍도)」로 쓰므로 전남광주로 둔다).
출력 한 줄: {id 구역 번호, n 통보문 이름, N 긴 이름, leaf 더 나뉘지 않는 구역인가, parent 나뉘기 전 구역 번호, head 딸린 시·도}
    leaf 가 아닌 구역(45곳)은 「강릉」처럼 「강릉평지 + 강릉산지」로 다시 나뉜 구역이다 — 통보문이 이 이름을 쓰면 딸린 구역 전부를 뜻한다.
실행: python3 -I build_gale_zone_table.py <wrnArea.geojson>   (shapely 필요 — pip install shapely)
      원본: https://www.weather.go.kr/wnuri-map/data/boundary/wrnArea.geojson (2026-12-17 판으로 만들었다)
[연계] → gale_zone_table.json → gale_survey.js
"""
import json, sys, os, warnings
warnings.filterwarnings('ignore')
from shapely.geometry import shape

src = sys.argv[1]
A = [f for f in json.load(open(src, encoding='utf-8'))['features'] if f['properties']['code'] == 'L1']
heads, zones, seen = [], [], set()
for f in A:
    p = f['properties']
    if p['ground'] == 'global':
        heads.append((p['regko'], shape(f['geometry']).buffer(0)))
    elif p['regid'] not in seen:          # 같은 번호가 두 번 든 것(흑산도.홍도)은 한 번만
        seen.add(p['regid'])
        zones.append((p['regid'], p['regko'], p['regKo'], shape(f['geometry']).buffer(0)))
ids = {z[0] for z in zones}
parents = {i[:6] + '00' for i in ids if not i.endswith('00')} & ids
out = []
for i, n, N, g in zones:
    hit = sorted(((g.intersection(hg).area / g.area, hn) for hn, hg in heads), reverse=True)
    over = [hn for a, hn in hit if a > 0.5]
    if not over:
        sys.exit('딸린 시·도를 못 찾음: %s %s' % (i, n))
    head = '전남광주' if i == 'L1182500' else over[0]
    if len(over) > 1 and i != 'L1182500':
        sys.exit('딸린 시·도가 둘 이상: %s %s %s' % (i, n, over))
    par = i[:6] + '00'
    out.append({'id': i, 'n': n, 'N': N, 'leaf': i not in parents, 'parent': par if (par in ids and par != i) else None, 'head': head})
out.sort(key=lambda z: z['id'])
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gale_zone_table.json')
open(dst, 'w', encoding='utf-8').write('[\n' + ',\n'.join(json.dumps(z, ensure_ascii=False) for z in out) + '\n]\n')
print('구역 %d곳(더 나뉘지 않는 곳 %d · 다시 나뉜 곳 %d) → %s' % (len(out), sum(z['leaf'] for z in out), len(parents), dst))
