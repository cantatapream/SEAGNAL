# observation  `local_server/js/ocean-map/observation/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `ocean_buoy.js` | 해양종합 지도 – 기상부이 + 주요지명 격자 샘플링 레이어 (INDEX2 전용) | `_gridParamsForZoom`, `createBuoyFeatures`, `createStationFeatures`, `getBuoyStyle`, `getStationStyle`, `layerStyleFunction` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 확대·축소 때 표시가 미끄러지듯 움직인다 (2026-12-06)
- 사용자 원문: 「나는 우리 기상부이에도 그런 작동방식을 적용하고 싶은데 … 동일한 속도감으로」 · 「주요지점은 이미 표출이 안되고 있으니 CCTV에도 반영해줘. 주요지점에는 반영 불필요」
- 대상: 기상부이·CCTV (`ocean_buoy.js` 의 `GLIDE_TYPES`). 주요지점은 움직이지 않는다.
- 동작: 확대해 새로 나타나는 표시는 가장 가까운 '방금까지 보이던 표시(부이·CCTV 가리지 않고)' 자리에서 나와 제자리로 가고,
  축소해 빠지는 표시는 가장 가까운 '계속 남는 표시' 자리로 모인 뒤 빠진다. 0.32초·세제곱 감속 — 조석 말풍선(`tide_points_layer.js` `GLIDE_MS`)과 같다.
- 지도를 밀기만 할 때·화면에서 400점 넘게 떨어진 곳·「동작 줄이기」 설정에서는 움직이지 않는다. 어떤 표시를 고르는지(격자 샘플링)는 그대로다.
- 검사: `local_server/scripts/test_ocean_marker_glide.js` (verify_all.sh SUITES 등록)
