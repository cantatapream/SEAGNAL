# map  `local_server/js/ocean-map/map/`

> 이 폴더의 파일별 상세 설명은 각 `<파일명>.guide.md` 참고 (단일 파일이면 이 문서에 통합).
> 이 초안은 파일 헤더의 `역할:` 에서 자동 생성됨 — 데이터 흐름·주의사항은 검수하며 보강.

## 파일 구성

| 파일 | 역할 | 주요 함수 |
|------|------|-----------|
| `ocean_map.js` | 해양종합정보 지도 초기화 + 베이스맵 전환 + 기본 인터랙션 | `createKhoaLayer`, `_bboxOfRing`, `initMarineZoneGridLayers`, `bindMarineZoneGridToggle`, `_isSubVisibleZoom`, `_styleSelectedMainFeature` |
| `ocean_markers.js` | 해양종합정보 조석 표준항 마커 + 클릭 처리 | `initOceanMarkers`, `showOceanMarkers`, `handleOceanMarkerClick` |
| `ocean_northup.js` | 해양종합정보 지도의 "진북(North Up)" 회전 컨트롤 | `_renderButton`, `_rotateToNorth`, `_setRotateInteraction`, `_toast`, `_applyState`, `_onClick` |
| `ocean_overlay_labels.js` | 색칠 지도 위 수치 라벨 그리기 — 풍향·풍속/파고·파향 등치선+값, 유향·유속 화살표+값 | `contourSegments`, `drawContourLines`, `drawContourLabels`, `drawCurrentLabels`, `contourLabelText`, `currentLabelText`, `pickGridStep` |
| `ocean_overlay.js` | 해양현황 캔버스 오버레이 (해류/바람/파고 색상 + 파티클 애니메이션) | `_hideOverlayCanvas`, `_onCompositePrerender`, `_hookParticleCompositing`, `_offsetToDateHour`, `resizeCanvas`, `setActiveLayer` |

## 로드 순서

index.html 의 script 태그 순서를 따름 — 변경 금지 (번들러 없음).

## 수치 라벨 (2026-11-18 사용자 확정)

오른쪽 버튼으로 유향·유속 / 풍향·풍속 / 파고·파향을 켜면, 색 위에 그 자리 값이 글자로 **늘** 함께 나온다(끄는 버튼 없음).

| 항목 | 모양 | 밀도 |
|------|------|------|
| 풍향·풍속 | 색 경계 등치선(2·5·8·12·16·20 m/s) + 선 위 값 알약 | 빽빽(같은 선 170px·다른 라벨 70px) |
| 파고·파향 | 색 경계 등치선(0.5·1·1.5·2·3·4 m) + 선 위 값 알약 | 빽빽 |
| 유향·유속 | 흰 화살표(검정 테두리, 흘러가는 쪽) + 값 — 방위 글자·동그라미 없음 | 보통(라벨 중심 84px 이상, 0.25°~3° 격자) |

- 범례를 눌러 m/s ↔ kts 로 바꾸면 라벨도 같이 바뀐다(파고는 m 고정). 바텀시트에서 바꿔도 같다(`oceanOverlayUpdateLegend`).
- 라벨은 그림일 뿐 누름 처리가 없다 — 지도를 누르면 종전대로 지도 자체의 동작(바텀시트)만 일어난다.
- 그리는 자리: `ocean_overlay.js` 의 `renderGridToOffscreen` 이 색과 같은 값으로 등치선을 긋고(육지 펀치아웃 전),
  `_renderLabels` 가 라벨 전용 캔버스에 라벨을 그린다. `animate` 가 히트맵 → 흰 흐름선 → 라벨 순으로 합성한다.
- 검색창·지도 버튼·색 범례·특보 범례 밑에는 라벨을 놓지 않는다(`_labelAvoidRects`). 육지·자료 없는 칸에도 안 놓는다.
- 시험: `local_server/scripts/test_ocean_overlay_labels.js` (verify_all SUITES 등록).

## 누른 자리의 핀 — 지도 그림 안에 직접 그린다 (2026-12-14)
- 사용자(아이폰 홈 화면 앱) 2026-12-14 「1. 핀이 꼽힌데는 잔상이 모두 남고있음」「3. … 클릭하는 순간 핀 꼽힌곳은 잔상이 남고 화면이 이동되면서 버벅거리면서 이동됨.
  또한 x로 그 팝업창을 끄면 정상인데, 팝업창 바깥을 클릭해서 창을 닫으면 버벅거려짐. 핀 잔상은 계속되고.」「핀포인트가 문제같은데 ?」「아이폰에서만 발생하는 문제임.」
- **종전**: 핀은 지도 위에 얹는 화면 요소(`ol.Overlay` + `.ocean-click-pin`)였고 그림자를 CSS `filter: drop-shadow` 로 달았다. 지도가 움직이는 동안 장면마다 이 요소의 자리가 바뀐다.
- **지금**: `ocean_map.js` 의 `oceanDropClickPin` 이 빈 레이어를 하나 두고, 지도를 한 장 그릴 때마다(`postrender`) 핀 그림을 그 위에 옮겨 그린다(`_makeClickPinImage` · `_drawClickPin`).
  방식은 `ocean_overlay.js` 의 파티클 합성과 같다. 핀은 지도와 한 장의 그림이라 따로 남을 수 없고, 지도 위에 얹힌 화면 요소가 늘지 않는다.
  모양·크기·자리는 종전과 같게 맞췄다(운영 화면에서 나란히 찍어 비교 — 높이 26px·폭 19px, 뾰족한 끝이 누른 지점).
- **근거와 한계**
  - 누르기 전에는 지도 위에 보이는 화면 요소가 없다(운영 화면: 숨겨진 태풍 말풍선 둘뿐). 누른 뒤부터 핀이 계속 남는다 — 「처음에는 문제가 없는데 클릭한 이후부터」와 맞는다.
  - 사파리 계열(WebKit)에는 drop-shadow 를 단 요소가 움직일 때 옛 그림이 지워지지 않는 결함 보고가 있다(bugs.webkit.org 202472 「Drop-shadow filter repaints incorrectly …」 — 그림자 자국이 남는다는 보고).
  - ⚠**아이폰 실기에서 이것으로 잔상·버벅임이 사라지는지는 확인하지 못했다**(이 환경에는 크로미움뿐이다). 「✕ 로 닫으면 정상, 바깥을 눌러 닫으면 버벅임」의 차이는
    코드로는 「바깥을 누르면 그 누름으로 핀이 새 자리로 옮겨진다」 하나뿐이다(`ocean_warn_active5.js` `_omHandleClick` 은 닫기만 하고 끝난다) — 핀과 맞지만 기기에서 잰 것은 아니다.
  - 그래도 버벅이면 다음 후보: 특보 해역을 누를 때 지도가 가운데로 0.5초 움직이는 동작(`_omHandleClick` 의 `view.animate`).
- 핀은 누름 판정에 걸리지 않는다(레이어에 담긴 것이 없다). 지우기는 종전대로 `oceanClearClickPin`(우측 기능 버튼 · 물빠짐).
- 검사: `local_server/scripts/test_ocean_click_pin.js` 7건(화면 요소가 생기지 않는다 · 지도를 움직이면 같이 움직이고 옛 자리에 안 남는다 · 다른 곳을 누르면 옮겨 간다 · 지우기). 종전 코드로 돌리면 5 FAIL.

