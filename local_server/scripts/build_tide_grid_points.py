#!/usr/bin/env python3
"""
파일명: local_server/scripts/build_tide_grid_points.py
역할: 「조석 격자」로 TideBED 에 물어볼 바다 점 목록을 한 번 만든다(1km 전체 + 해안만 0.5km).
      이 목록을 collect_tide_grid.js 가 새벽마다 차례로 묻는다. 한 번 만들고 커밋하면 다시 돌릴 일은 없다.

[사용자 확정 2027-01-01]
  「1km 전체 + 해안 0.5km로 진행하자」
  「초록색으로 표현된 영역만큼 데이터를 제공하거즌」 — 범위 = 바다누리 지도(국립해양조사원)의 초록 영역
  「전체를 할수는 없을껄 ? 타이드베드가 호출해도 응답을 안할거야 초록구역 외에는」

[쓰는 법]
  python3 local_server/scripts/build_tide_grid_points.py <바다누리 지도 그림.jpg>
  → client/tide_data/tide_grid/_points.gridgz  (줄마다 "i j t")

[점 위치] 0.5km 바탕 격자의 칸 번호 i(위도)·j(경도)로 적는다. 좌표는 다음 식으로 되살린다.
    lat = LAT0 + i × DLAT,   lon = LON0 + j × DLON
    DLAT = 0.5/111.32 도,    DLON = 0.5/(111.32·cos35°) 도   (정사각 0.5km — 35°N 기준)
  1km 점 = i·j 가 둘 다 짝수인 칸.
  t: 1 = 1km 해안 · 2 = 1km 먼바다 · 3 = 해안 0.5km 추가분(1km 점과 겹치는 칸은 빼고)
  묻는 순서 = t 순서(해안 1km → 먼바다 1km → 해안 0.5km) — 사람들이 누르는 해안부터 채운다.

[범위]
  바다   = 기상청 해상특보 구역(client/assets/sea_sterm_zones.geojson) 안 + 「앞바다」 구역 바깥 2km 띠
           (구역선이 항구 안쪽까지 그려져 있지 않아서 띠를 붙인다)
  해안   = 「앞바다」 구역 + 그 바깥 2km 띠
  제공   = 사용자가 준 바다누리 지도 그림의 초록 영역(도시 표시 9곳으로 좌표를 맞춘다 — 맞춤 오차 최대 약 12px≈8km)
           ∪ 해안(그림에서는 굵은 해안선이 초록을 가려서 — 이미 받은 지점 1,363곳이 전부 남해·서해 연안이었다)
  빼는 곳 = 동해 36°N 이북(위도≥36·경도≥128) — TideBED 가 답하지 않는다(TIDE_YEARLY_RUNBOOK.md 「TideBED 동해」 실측)
  ⚠그림 판독은 어림이다 — 경계 바깥 점은 TideBED 가 「격자 없음」으로 답하고(1번), 그렇게 기록될 뿐이다.

[연계] 읽는 것: sea_sterm_zones.geojson · 그림 파일(저장소에 넣지 않는다) · 쓰는 것: client/tide_data/tide_grid/_points.gridgz
       다음 단계: local_server/scripts/collect_tide_grid.js
[로드 순서] 단독 실행 스크립트(서버·index2.html 과 무관). numpy·Pillow 필요.
"""
import sys, json, math, gzip, os
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
LAT0, LAT1, LON0, LON1 = 30.99, 39.01, 122.7, 132.81
DLAT = 0.5 / 111.32
DLON = 0.5 / (111.32 * math.cos(math.radians(35)))
# 그림 속 도시 표시(노란 점, 픽셀) ↔ 실제 좌표 — 사용자가 2027-01-01 보낸 그림(1262×2576) 기준
CTL = [((536, 729), (39.019, 125.738)), ((653, 918), (37.971, 126.554)), ((715, 986), (37.566, 126.978)),
       ((747, 1167), (36.480, 127.289)), ((769, 1204), (36.351, 127.385)), ((926, 1294), (35.871, 128.601)),
       ((1029, 1342), (35.539, 129.311)), ((997, 1402), (35.180, 129.076)), ((692, 1408), (35.160, 126.852))]


def merc(la):
    return math.log(math.tan(math.pi / 4 + math.radians(la) / 2))


def green_mask(img_path):
    """그림의 초록 영역(글자 구멍은 메움, 작은 조각은 버림) → (mask, 좌표→픽셀 계수)."""
    im = np.asarray(Image.open(img_path).convert('RGB')).astype(int)
    H, W = im.shape[:2]
    if (W, H) != (1262, 2576):
        sys.exit(f'그림 크기가 다르다({W}×{H}) — CTL 픽셀 좌표를 다시 찍어야 한다')
    ax, cx = np.linalg.lstsq(np.array([[lo, 1] for _, (la, lo) in CTL]), np.array([p[0] for p, _ in CTL]), rcond=None)[0]
    ay, cy = np.linalg.lstsq(np.array([[merc(la), 1] for _, (la, lo) in CTL]), np.array([p[1] for p, _ in CTL]), rcond=None)[0]
    R, G, B = im[..., 0], im[..., 1], im[..., 2]
    green = (G - B > 15) & (G - R > 10)
    out = np.zeros((H, W), bool)
    q = deque([(y, x) for x in range(W) for y in (0, H - 1)] + [(y, x) for y in range(H) for x in (0, W - 1)])
    while q:
        y, x = q.popleft()
        if y < 0 or x < 0 or y >= H or x >= W or out[y, x] or green[y, x]:
            continue
        out[y, x] = True
        q.extend([(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)])
    region = ~out
    lab = np.zeros((H, W), int); sizes = {}; k = 0
    for y0 in range(H):
        for x0 in range(W):
            if region[y0, x0] and not lab[y0, x0]:
                k += 1; q = deque([(y0, x0)]); lab[y0, x0] = k; n = 0
                while q:
                    y, x = q.popleft(); n += 1
                    for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                        if 0 <= yy < H and 0 <= xx < W and region[yy, xx] and not lab[yy, xx]:
                            lab[yy, xx] = k; q.append((yy, xx))
                sizes[k] = n
    keep = [k for k, n in sizes.items() if n > 2000]
    return np.isin(lab, keep), (ax, cx, ay, cy)


def zones(LA, LO):
    """해상특보 구역 안(M)·앞바다 구역 안(N) — 점-다각형 포함(홀짝 규칙)."""
    X, Y = LO.ravel(), LA.ravel()
    j = json.load(open(os.path.join(ROOT, 'client', 'assets', 'sea_sterm_zones.geojson')))
    ins = np.zeros(X.size, bool); near = np.zeros(X.size, bool)
    for f in j['features']:
        isn = '앞바다' in f['properties']['sterm_parent']
        for poly in f['geometry']['coordinates']:
            rr = np.concatenate([np.asarray(r) for r in poly])
            idx = np.where((X >= rr[:, 0].min()) & (X <= rr[:, 0].max()) & (Y >= rr[:, 1].min()) & (Y <= rr[:, 1].max()))[0]
            xs, ys = X[idx], Y[idx]; inn = np.zeros(idx.size, bool)
            for r in poly:
                r = np.asarray(r)
                for a, b, c, d in zip(r[:-1, 0], r[:-1, 1], r[1:, 0], r[1:, 1]):
                    cond = (b > ys) != (d > ys)
                    if cond.any():
                        t = np.zeros(idx.size, bool); t[cond] = xs[cond] < a + (ys[cond] - b) * (c - a) / (d - b); inn ^= t
            ins[idx[inn]] = True
            if isn:
                near[idx[inn]] = True
    return ins.reshape(LA.shape), near.reshape(LA.shape)


def dilate(A, k):
    B = A.copy()
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            if dy * dy + dx * dx <= k * k:
                B |= np.roll(np.roll(A, dy, 0), dx, 1)
    return B


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    reg, (ax, cx, ay, cy) = green_mask(sys.argv[1])
    H, W = reg.shape
    lats = LAT0 + np.arange(int((LAT1 - LAT0) / DLAT) + 1) * DLAT
    lons = LON0 + np.arange(int((LON1 - LON0) / DLON) + 1) * DLON
    LO, LA = np.meshgrid(lons, lats)
    M, N = zones(LA, LO)
    band = dilate(N, 4)                       # 2km = 0.5km × 4칸
    sea = M | (band & ~M)
    coast = band & sea
    PX = np.rint(ax * lons + cx).astype(int); PY = np.rint(ay * np.array([merc(l) for l in lats]) + cy).astype(int)
    ok = (PY[:, None] >= 0) & (PY[:, None] < H) & (PX[None, :] >= 0) & (PX[None, :] < W)
    G = reg[np.clip(PY, 0, H - 1)[:, None], np.clip(PX, 0, W - 1)[None, :]] & ok
    eastN = (LA >= 36) & (LO >= 128)
    even = (np.arange(LA.shape[0]) % 2 == 0)[:, None] & (np.arange(LA.shape[1]) % 2 == 0)[None, :]
    serve = ((G & sea) | coast) & ~eastN
    t1 = serve & even & coast
    t2 = serve & even & ~coast
    t3 = serve & ~even & coast
    out = os.path.join(ROOT, 'client', 'tide_data', 'tide_grid', '_points.gridgz')
    with gzip.open(out, 'wt') as f:
        for t, A in ((1, t1), (2, t2), (3, t3)):
            for i, jj in zip(*np.nonzero(A)):
                f.write(f'{i} {jj} {t}\n')
    print(f'1km 해안 {int(t1.sum())} · 1km 먼바다 {int(t2.sum())} · 해안 0.5km 추가 {int(t3.sum())} · 합계 {int((t1 | t2 | t3).sum())} → {out}')


if __name__ == '__main__':
    main()
