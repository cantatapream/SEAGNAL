# 육상 특보구역 부속 섬 만들기

`client/assets/gale_land_zones.geojson`(강풍·육지 태풍 구역 82곳)을 만드는 도구. 기상청이 구역을 바꿨을 때만 사람이 돌린다.

사용자 2027-01-01: 「육상의 경우 부속도서가 표시되지 않는 문제가 있어 … mmis 기준의 경위도를 사용하여 특보구역을 표출하면 부속도서도 제대로 될것같은데」

## 방식
- **뭍은 날씨누리 모양 그대로** 둔다. 뭍까지 mmis 로 바꾸면 바다·갯벌이 칠해지고(강원 고성 앞바다 등) 땅에 구멍이 난다 — 첫 시안에서 확인.
- **섬만** 바꾸거나 더한다. 앱 바탕지도의 섬마다 날씨누리·mmis·시군구 조각 가운데 가장 잘 겹치는 것을 고르고, 자료가 밀린 섬(추자도 등)은 옮겨 맞춘다.
- 섬의 구역은 날씨누리 → mmis → 같은 시군구의 가장 가까운 구역 순서. 틀린 곳은 `exceptions.json`([경도, 위도, 허용 오차, 구역 이름])으로 바로잡는다.

## 자료(작업 폴더에 둔다)
| 파일 | 어디서 |
|---|---|
| `wrnArea.geojson` | https://www.weather.go.kr/wnuri-map/data/boundary/wrnArea.geojson |
| `old.geojson` | `node ../build_gale_land_zones.js wrnArea.geojson` 의 결과(`client/assets/gale_land_zones_base.geojson`) |
| `area3.json` | https://marine.kma.go.kr/mmis_marine_api/v1/kma/fct/area?lvl=3 — 같은 번호가 여러 도형으로 나뉜 곳이 있다(울릉도·백령도) |
| `sggall.json` | marine.kma.go.kr geoserver WFS `mmis:shp_sgg_20260630` |
| `tiles/<i>_<j>.png` | 앱이 쓰는 국립해양조사원 바탕지도(BASEMAP_RLTM3857), `tiles.txt` 의 범위마다 256×256 |

## 순서
`need.py` → 타일 받기 → `mask.py` → `match.py` → `final.py` → `check.py new.geojson` → `new.geojson` 을 `client/assets/gale_land_zones.geojson` 으로 복사.
필요한 것: python3 의 shapely · numpy · scipy · Pillow.
