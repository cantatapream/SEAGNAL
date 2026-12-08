# 바다타임 CCTV 출처 분석 — 우리 앱에 더 붙일 수 있는 CCTV (2026-12-08)

> 사용자 「https://www.badatime.com/cctv 이 페이지를 들어가면 지도에 각 지점별 cctv 위치와 리스트가 있는데
> 이 페이지에서 cctv 제공 출처 종류와 제공 페이지, 그리고 각 제공페이지별 데이터를 어떻게 받아와야 할지.
> 그리고 우리 앱에 어떻게 적용해야할지 분석해서 정리해봐」 → 분석 보고 뒤 「추천대로 진행」(문서로 남기기 포함).

**이 문서는 분석 기록이다. 아래 ①~④ 중 실제로 만든 것은 없다**(같은 날 만든 것은 제주 12곳 — `README.md` 「제주 재해위험지구」 절).

## 1. 바다타임이 데이터를 두는 곳 (2026-12-08 직접 받아 확인)

- **목록**: `https://www.badatime.com/cctv` HTML 안의 `var CCTV_LIST = [...]` 한 줄에 393곳이 통째로 있다.
  칸: `idx · name · loc · media(image|hls) · src(출처) · key · img · lat · lng`. 좌표 없는 곳 10곳(전부 옹진).
- **지점별 영상 주소**: `https://www.badatime.com/cctv/{idx}` HTML 안의 `var CCTV = { url, media, src, key, page, lat, lng }`.
  http 영상은 `url: '/r/hls_relay.jsp?u=<원래 주소>'` — **바다타임 서버가 중계**해서 https 로 내준다.
- 사진 출처(기상청)는 화면이 기상청 API 를 직접 부른다(`CctvStill.resolve`, 목록 HTML 안).

## 2. 출처별 정리

| 출처(`src`) | 곳 | 방식 | 원래 주소 — 확인한 것 | 우리 앱(2026-12-08) |
|---|---|---|---|---|
| 기상청 해상 CCTV `KMA_VS` | 106 | 사진 | `https://marine.kma.go.kr/mmis_marine_api/v1/kma/obs/vs/cctv/img?eng_cd={key 뒤}&stn_id={key 앞}` → `data.img_file`(경로, 파일 이름에 `_YYYYMMDDHHmm_` 촬영 시각) → `https://marine.kma.go.kr` + 경로. `key` 예 `45\|` | 없음 |
| 기상청 교량 CCTV `KMA_BRIDGE` | 52 | 사진 | `…/v1/kma/svc/bridge-cctv/list` 한 번에 전체 → `data[].svc[]` 의 `eng_nm`(= key, 예 `GWANGAN_17`)·`img_file_nm`·`img_file_time` | 없음 |
| 옹진군 `ONGJIN` | 88 | 영상(http) | `http://218.148.169.193:1935/live/{번호}.stream/playlist.m3u8` (표본 1곳 `고봉포구` = 32) → 바다타임 중계 | 85곳(새 창으로만) |
| 부산시 `BUSAN` | 60 | 영상 | `https://safecity.busan.go.kr:30443/play/hls/{코드}/index.m3u8` | 48곳 |
| 해수부 연안포털 `MOF` | 39 | 사진 | `https://coast.mof.go.kr/serviceGateway.jsp?http://10.176.62.134:9001/tilemapApi.do?url=http://220.95.232.18/camera/{n}_0.jpg` | 38곳(`coastal`) |
| 거제시 `GEOJE` | 21 | 영상 | 우리와 같은 `https://www.geoje.go.kr/safety/stream/v1/hls/vurix/100001/{id}/0/0` | 27곳 |
| 국립해양조사원 `KHOA` | 15 | **영상** | `https://www.khoa.go.kr/SEAFOG/m4NiLawsC202gM5ixA7MPTYtO19KmV/hls/khoa/{지점}/s.m3u8` (지점 예 `Incheon`·`SeaFog_Incheon`·`Moseulpo`) | 9곳 — 사진(`seafog`) |
| 제주 `JEJU` | 12 | 영상(http) | 방재 9곳 `http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/{번호}/0/0` + 제주공항·서귀포항·성산일출봉 3곳 `http://123.140.197.51/stream/{33·35·34}/play.m3u8`(바다타임에 원래 기관 표시 없음) → 바다타임 중계 | 12곳(방재, 새 창 — 2026-12-08) |

바다타임에는 KBS 가 없다(우리 30곳).
옹진·부산·연안·거제 수가 우리와 다른 까닭은 대조하지 않았다.

## 3. 우리 앱에 적용하는 안 (추천 순서)

1. **기상청 158곳(해상 106 + 교량 52) 추가** — 사진 방식이라 연안침식(`type:'image'`)처럼 보여 주면 된다.
   우리 서버는 이미 `marine.kma.go.kr` 을 부른다(`/api/kma-png-proxy`). 파일 이름의 촬영 시각으로 「멈춘 사진」 판정도 그대로 붙는다
   (바다타임도 1시간 넘으면 최신 아님으로 본다).
   ⚠**해상 CCTV 의 전체 목록(stn_id·eng_cd·좌표)을 주는 기상청 주소는 못 찾았다** — 바다타임은 목록을 자기 페이지에 적어 뒀다.
2. **해양조사원 9곳을 사진 → 실시간 영상으로** (+ 바다타임에만 있는 6곳). ⚠주소 가운데 긴 문자열이 바뀌는 열쇠인지 확인 안 함.
3. **우리 서버에 영상 중계** — 옹진 85곳·제주 12곳을 새 창 대신 앱 안에서 재생. ⚠운영 서버(도쿄)에서 그 서버들이 열리는지 먼저 시험해야 한다
   (거제는 도쿄에서 접속 시간 초과였다 — `README.md` 작동현황 절).
4. 부산·옹진·연안을 바다타임 목록과 대조해 빠진 곳만 보충.

## 4. 주의

- 목록·좌표를 바다타임에서 통째로 옮기지 않는다 — 남이 모아 정리한 데이터다. 원래 기관 주소에서 받고, 바다타임은 「어디에 무엇이 있나」를 찾는 참고로만 쓴다.
  (예외: 제주 9곳 좌표 — 원래 기관 페이지에 좌표가 아예 없어 사용자 「추천대로」로 바다타임 좌표를 썼다.)
- **확인 못 한 것**: 위 주소의 영상·사진이 지금 실제로 나오는지는 하나도 열어 보지 않았다(작업 컴퓨터에서 기관 서버 직접 접속이 막혀 있었다).
  지점별 주소는 출처마다 1곳씩만(제주·해양조사원은 전부) 받아 봤다.
