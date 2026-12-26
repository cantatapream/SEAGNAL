# 위치 기반 해상특보 안전 경보 — 설계 문서 (합의본)

> 상태: **설계 합의 완료 / 구현 미착수**
> 본 문서는 대화로 디벨롭·합의한 내용을 정리한 것으로, 구현 작업의 기준이 된다.
> 작성 맥락: SEAGNAL(한국 연안 해양기상 앱, Android/Play 중심, Node.js+Express 백엔드 + Capacitor 앱).

---

## 1. 목표 (한 줄)
지금은 일회성으로만 쓰는 GPS 위치를, **앱이 꺼져 있어도 약 15분마다 단말에 갱신 저장하는 공통 위치 토대**로 만들고, 그 위에 **"내가 실제로 있는 해역에 특보가 걸리면 수준별로 단계적 경고"** 를 보내는 기능을 새로 얹는다. (기존 관심해역 구독 푸시와는 **완전히 별개**의 스트림)

위치 토대는 본 기능 전용이 아니라 **여러 기능이 공유하는 범용 인프라**로 설계한다. (예: 갯벌 침수 대피 안내 등 향후 기능에서 동일 위치 데이터 재사용)

---

## 2. 구성요소
1. **백그라운드 위치 저장소** — 권한 허용자에 한해 앱 종료 상태에서도 약 15분 주기로 위치 확인, **최신 1건만 갱신(overwrite)**, **단말 내부에만** 저장.
2. **위치 기반 단계적 특보 경고** — 저장된 위치가 어느 특보구역 안인지 판정 → 그 구역 특보를 수준별로 단계적 경고.

---

## 3. 프라이버시 · 법률 (확정)
- **위치 좌표 = 단말에만 저장, 서버 전송 절대 금지.** (개인정보 부담 회피 + 서버 부하 회피)
- **동의 기록 = 단말 + 서버 최소 기록.** "누가(푸시 토큰 기준)·언제·어떤 문구 버전에 동의" 만 서버에 남김(증거용). **위치 좌표는 서버에 안 보냄.** 위치 데이터와 동의 사실은 다른 것임에 유의.
- **한국 위치정보법**: "저장하지 않고 단말 내 처리·외부 미전송"은 위치기반서비스사업 **신고 면제에 유리**(단, 면제는 전문 법률 검토로 최종 확인 권장). 면제와 무관하게 **수집 동의(제15조)·약관 고지(제21조)·최소수집/파기(제18조)** 는 필수.
- **Google Play**: 백그라운드 위치는 최대 심사 관문. 권한 선언 양식 + prominent disclosure + 시연 영상 + 전경 서비스 location 타입 + 상시 알림 필요. 심사는 한 기능만 보므로 **사유를 "위치 기반 해상특보 안전 경보" 하나로** 집중.

---

## 4. 데이터 소스 (확정)
- **특보구역 폴리곤**: `local_server/assets/warn_zones.geojson` (메인 44개), 필요 시 `warn_zones_sub.geojson`(연안/평수 49개). GeoJSON, EPSG:4326, 좌표 `[경도, 위도]`, MultiPolygon. 식별자 `WarnCode`/`name`.
  - **앱에 내장(번들)** 하여 서버 호출 없이 단말에서 판정. (정적·소용량, 거의 불변)
  - 정밀도: 선분 중앙값 약 690m, 촘촘한 곳 약 195m. 섬·육지를 구멍(hole)으로 파내어 **이미 "바다만" 표현**.
- **육지 지도(`land_mask_korea.json`) → 폐기.** 한국 해안선 선분 중앙값 약 7.4km로 너무 거칠어 갯바위/방파제 판정 불가. 별도 육지 지도 불필요(특보구역 폴리곤이 육지를 이미 제외).
- **항·포구 좌표 데이터 = 없음 → 도입 안 함.** (관련 안내는 일반 문구로 처리)
- **암초·항행장애물·수심·해도(ENC) = 없음.** (장애물 판정 한계의 원인)

---

## 5. 전달 구조 (방식 A — 확정)
서버가 깨우고, 판단은 단말이 한다.
1. **(서버) 깨우는 신호**: 특보 발생 시 서버가 **위치기반 동의자**에게 조용한 신호 전송(그 자체로는 사용자에게 안 보임). 기존 특보 수집·푸시 파이프라인 재활용.
2. **(단말) 맞춤 경고**: 신호를 받은 폰이 내장 폴리곤 + 단말 저장 위치로 "내가 그 해역인가" 판정 → 해당하면 **폰이 직접 맞춤 경고(로컬 알림) 표출**, 아니면 조용히 무시.
- 결과: 위치가 폰 밖으로 안 나가고, 해당 해역 사용자에게만 경고. 15분 위치 갱신은 "신호 도착 시 최신 위치 준비" 역할.
- 기존 특보 푸시는 **관심해역 설정자** 대상 / 본 기능은 그와 **별개로 위치기반 동의자** 대상.

---

## 6. 바다/육지 · 구역 판정 로직 (확정)
- 특보구역 폴리곤으로 **point-in-polygon** 판정 → 어느 구역인지 + 바다/육지 동시 해결.
- **GPS 오차 반경 활용**: 점이 단순히 구역 안이 아니라, **오차 반경만큼 더 안쪽**으로 들어와 있어야 "해상"으로 인정.
- **경계 회색지대**(해안 언저리·오차 반경 걸침): 강한 경보 대신 **약한 안내**로 완화.
- 잔여 한계: 약 200~700m 미만의 작은 방파제·갯바위는 폴리곤에 안 잡힐 수 있음 → 위 오차반경 + 회색지대 규칙으로 흡수.

---

## 7. 최근접 무특보 구역 방위·거리 (확정)
- 사용자가 특보 구역에 있을 때, **특보 없는 가장 가까운 "이름 있는 구역"** 으로 안내(외해로는 보내지 않음).
- 각 무특보 구역 경계선에서 사용자 위치에 가장 가까운 점을 찾고, 그중 최단 구역 선택.
- **방위** = 진북 기준 0~360°(1° 단위) / **거리** = 그 최단 진입점까지 해리(10해리 미만 소수1자리, 이상 정수).
- 거리가 멀어도 **그대로 표시**(광역특보 별도 문구 전환 없음).
- **2단계(경보·태풍) 구역**에서는 목표 2개 제공: ① 최근접 **무특보** 해역(완전 안전) + ② 최근접 **"경보·태풍이 아닌(주의보/예비특보)"** 해역(큰 배는 여기까지만 가도 조업 가능할 수 있음, 보통 더 가까움). 두 목표가 같으면 ② 줄 생략.
- **장애물 표시**: 직선 경로에 **큰 육지·섬이 걸리는지**는 폴리곤 구멍으로 판정 가능(되도록 가로막힘 없는 지점 선택, 그래도 걸리면 표시). **암초·작은 장애물은 데이터 부재로 판정 불가** → "직선은 깨끗하다"고 절대 보증하지 않음. 푸터로 항상 유의 안내.
- 방위는 진북(해도) 기준. (자북 변환은 선택 사항, 현재 미적용)

---

## 8. 상황별 푸시 문구 (최종 확정)

### 공통 규칙 & 이모지
- `○○` = 현재 위치한 특보구역명 / `△△·□□` = 안내 대상 구역명
- 제목 마커 **📍** = 위치기반 알림 / **🚨** = 긴급경보에만(태그 안)
- 본문: **🕒** 발효 예정시각 · **🧭** 최근접 해역(방위·거리) · **⚠️** 장애물 유의 / **🌊** 항행 안전
- 미발표 해역 = 특보가 전혀 없는 해역 / 주의보·예비특보 해역 = 경보·태풍이 아닌 한 단계 낮은 해역
- 태그 2종: **안전정보**(예비·주의보) / **긴급경보**(경보·태풍)
- 시각: 명확형 `6월 17일 21시` / 범위형 `오늘 밤(21~24시)` 원문 형태
- 장애물 푸터(방위·거리 주는 메시지만): 큰 육지·섬 걸림 → ⚠️, 없으면 🌊 자동 분기
- 경계 회색지대 → 약한 안내 / **해제 → 알림 없음**
- 글자 수: 펼친 알림 한도(안드 약 240자/iOS 약 256자) 내. 접힌 화면 잘림 대비해 핵심(구역·특보·시각) 앞 배치. 긴 법적 장문은 푸시 미포함.

### ① 예비특보 발표 (안전정보 · 구속력 없음 · 방위 없음)
- **제목**: `📍 [위치기반 안전정보] ○○ 풍랑 예비특보 발표`
- **내용**:
  ```
  현재 위치하신 해역에 풍랑 예비특보가 발표되었습니다.
  🕒 발효 예정시각 : (수집 데이터 기반 — 명확형 또는 범위형)
  기상이 악화될 가능성이 있으니, 현지 해상·기상 상황을 살피고 안전에 유의하세요.
  ```

### ② 풍랑주의보 발효 예정 (안전정보 · 1단계 · 조건부 제한)
- **제목**: `📍 [위치기반 안전정보] ○○ 풍랑주의보 발효 예정`
- **내용**:
  ```
  현재 위치하신 해역에 풍랑주의보가 6월 17일 21시 발효 예정입니다.
  발효 시 선박 톤수·운항 시기, 수상레저 종사 여부 등에 따라 조업·활동이 제한될 수 있으니 안전한 해역으로 이동을 고려하세요.
  🧭 최근접 특보 미발표 해역 : △△ 225° - 8.3해리
  🌊 항행 안전에 유의하여 항행하세요.
  ```
- 변형: 이미 발효 시 "발효 예정/발효될 예정입니다" → "발효/발효 중입니다"

### ③ 풍랑경보·태풍경보·태풍주의보 발표 (긴급경보 · 2단계 · 발효 예정)
- **제목**: `📍 [위치기반 긴급경보🚨] ○○ 풍랑경보 발표`
- **내용**:
  ```
  현재 위치하신 해역에 풍랑경보가 0월 00일 00시(또는 범위형) 발효 예정입니다.
  해당 해역에서 조업 및 해상활동이 전면 제한되므로 즉시 안전한 해역·항포구로 이동하세요.
  🧭 최근접 특보 미발표 해역 : △△ 225° - 12해리
  🧭 최근접 주의보·예비특보 해역 : □□ 250° - 5.0해리
  ⚠️ 경로상 육지·섬이 있으니 항행 장애물에 유의하여 항행하세요.
  ```

### ④ 풍랑경보·태풍경보·태풍주의보 발효 (긴급경보 · 2단계 · 발효 중)
- **제목**: `📍 [위치기반 긴급경보🚨] ○○ 풍랑경보 발효`
- **내용**:
  ```
  현재 위치하신 해역은 조업 및 해상활동이 전면 제한되는 구역입니다.
  즉시 안전한 해역·항포구로 이동하세요.
  🧭 최근접 특보 미발표 해역 : △△ 225° - 12해리
  🧭 최근접 주의보·예비특보 해역 : □□ 250° - 5.0해리
  ⚠️ 경로상 육지·섬이 있으니 항행 장애물에 유의하여 항행하세요.
  ```
- ③·④ 공통: "풍랑경보" 자리에 태풍경보·태풍주의보 동일 적용 / 두 목표 구역이 같으면 "주의보·예비특보 해역" 줄 생략

### ⑤ 특보 해제
- **알림 없음**

> 기존 일반 특보 푸시 이모지 체계(참고, `services/push_helpers.js`): 📢 발표 / 🚨 발효 / ✅ 해제 / 🔻 격하 / 🕐 시각변경. 본 위치기반 스트림은 📍 마커로 구분.

---

## 9. 백그라운드 위치 메커니즘 (확정)
- **검증된 백그라운드 위치 플러그인** 채택(직접 구현·기본 위치기능 대비 우월).
  - 이유: 앱 종료 상태 지속 동작(Doze·제조사 강제종료 대응), 배터리 최적화, 안드로이드 버전 변화 대응, Play 심사 대응 문서. 안전 기능이라 "어떤 폰에서도 멈추지 않는 신뢰성"이 최우선.
  - 무료(커뮤니티)/유료(상용) 옵션 존재 → 구체 제품·라이선스는 구현 단계에서 확정.
- **주기 약 15분** (안드로이드 최소 주기와 일치). 깨어남 → 위치 1건 확인 → 단말 최신 위치 갱신 → 잠듦.
- **상시 알림(안드로이드 의무)**: 최소화 → **"해상안전을 위해 위치 확인 중"** 만 표시(앱 이름·아이콘은 자동 부착).
- iOS는 백그라운드 위치 규칙이 더 제약적(현재 앱은 Android 중심이라 안드 기준). iOS 확장 시 별도 검토.

---

## 10. 동의 · 권한 UX 흐름 (확정)
순서가 중요(사전 고지가 시스템 권한창보다 먼저, 동의도 동시 수령).

> **★ 활성 권한 게이트 (확정)**: 본 기능 토글은 **기본 비활성이며 일반 사용자는 활성할 수 없다.**
> **관리자 권한으로 등록(로그인)된 휴대폰에서만** 활성 가능. (= `adminAuthenticated` 상태인 단말,
> 관리자 토큰 `seagnal_admin_token` 보유 기기) 비관리자에게는 토글이 비활성/잠금으로 표시된다.
> 서버 깨우는 신호(방식 A)도 활성한 관리자 단말의 구독만 대상이 된다. (통제된 단계적 도입 목적)

1. **기본 OFF + 관리자 단말만 활성 가능** — 푸시 설정(관심해역 옆)에 "위치 기반 특보 정보 제공" 토글 추가. opt-in. **비관리자는 잠금(활성 불가).**
2. **토글 ON → 우리 동의 팝업 먼저** (아래 문안). 위치정보법 동의 + 구글 사전 고지 동시 충족.
3. **[동의함] → 전경 위치 권한("앱 사용 중 허용") 요청.**
4. **백그라운드("항상 허용") 안내** — 안드로이드 11+는 권한창에서 바로 못 줌. 설정 화면으로 유도.
5. **허용 완료 → 기능 ON**, 동의 기록 저장(단말+서버 최소).
6. **"항상 허용" 거부자 = 아예 동작 안 함.** 허용자만 작동. 거부 시 토글 OFF 유지 + "항상 허용 필요" 1회 안내.
7. **OFF 시**: 위치 확인 중단 + 상시 알림 제거 + 단말 저장 위치 즉시 삭제.

### 동의·고지 팝업 문안 (초안 — 출시 전 운영 문안으로 재검토)
```
[위치 기반 특보 정보 제공 동의]

SEAGNAL은 이용자가 현재 위치한 해역의 해상특보를 신속히 안내해 드리기 위해 위치정보를 이용합니다.

• 수집 항목: 단말기 위치정보(GPS 좌표)
• 이용 목적: 현재 위치한 해역의 해상특보(예비특보·주의보·경보) 안전 경보 제공
• 수집 방식: 앱이 종료되어 있거나 사용 중이 아닐 때에도(백그라운드) 약 15분 주기로 위치를 확인합니다.
• 저장 및 보관: 수집된 위치정보는 이용자의 휴대폰 내부에만 저장되며, 서버 등 외부로 전송·수집되지 않습니다.
  최신 위치 1건만 갱신·보관하고, 본 기능을 해제하면 즉시 삭제됩니다.
• 동의 거부 권리: 동의를 거부하거나 설정에서 언제든 해제할 수 있습니다.
  다만 미동의 시 위치 기반 특보 경보는 제공되지 않습니다.

위 내용에 동의하시면 [동의함]을 선택해 주세요.

[ 동의함 ]   [ 동의하지 않음 ]
```

---

## 11. Google Play 제출 체크리스트
- [x] 사전 고지 팝업(10-2) = prominent disclosure
- [x] 상시 알림(9) = 전경 서비스 location 타입 요건
- [ ] 권한 선언 양식 제출 (사유 = 위치 기반 해상특보 안전 경보 하나로)
- [ ] 시연 영상 제출 (사전 고지 팝업 + 경고 동작 장면)
- [ ] 전경 서비스 타입 `location` 매니페스트 선언 + Play 콘솔(정책>앱 콘텐츠) 선언

---

## 12. 추후 과제 / 미해결
- 항·포구 좌표 데이터 도입(되면 "○○항 방향 ○해리" 가능) — 현재 보류.
- 방위 자북 변환(현재 진북) — 선택.
- 단말 내 "내 활동 유형(어선<15t/≥15t·수상레저·낚시)" 저장으로 문구 맞춤화 — 선택, 단말에만.
- 어선안전조업법·수상레저안전법 **실제 조문으로 톤수·계절·금지 기준 정밀 검증**(출시 전 필수).
- 위치정보법 신고 면제 여부 **전문 법률 검토**.
- warn_zones 해안 경계 약 200~700m 잔여 정밀도 한계(작은 갯바위/방파제) 인지.

---

## 12.5 검토(에이전트) 발견 및 조치 (2026-06-16)
별도 에이전트로 대화 결정사항 ↔ 코드 대조 검토. 14개 체크리스트 중 ✅11/⚠️3, 버그 4건 발견 → 조치:
- **[수정] 위험1(치명)**: 동의 토큰 키가 `fcm_token`(미존재)이라 동의가 서버에 한 건도 기록되지 않아 신호 대상이 항상 비던 문제 → 앱 표준 키 **`push_token`**으로 교정(`location_alert_ui.js` `getPushToken()`). 테스트 추가.
- **[수정] 위험3(설계 어긋남)**: 경계 회색지대에서 예비·주의보까지 전부 묵살되던 것 → **강경보(severe)만 보류**, 예비/주의보(안전정보)는 표출(`location_alert_runtime.js`). 테스트 추가.
- **[수정] 위험4(일관성)**: 둘째줄 생략 dedup 키 warnCode↔name 혼용 → **name 기준 통일**(`location_alert_core.js`).
- **[수정] 경미**: `_origFetch`(window 미존재) 폴백 제거, `root.fetch` 사용.
- **[미해결] 위험2**: 앱 **완전 종료(killed) 상태**의 데이터 메시지 수신은 포그라운드 리스너만 있어 미처리. 네이티브 FCM 서비스 보강 또는 전경 서비스 상시 가동으로 완화 필요(실기기 검증 대상).

## 12.6 시연(테스트) 기능 — 관리자 센터 하위탭 (2026-06-16)
통합 관리자 센터 > 시연 > **"위치 기반 특보 시연"** 하위탭 추가. **실제 푸시 경로** 검증용.
- `js/admin_location_demo.js` (`renderLocationAlertDemoTab`): 내 위치를 **제주도북부앞바다** 중심으로 임의 고정(단말 저장) → 시나리오(예비/주의보 발효예정·발효중/경보 발표·발효/태풍경보) 버튼 → ① 단말 미리보기(제목/본문) + ② 서버가 **이 관리자 기기에만** 실제 데이터 메시지 발송.
- 라우트 `POST /api/location-alert/demo`(`requireAdminToken` 보호): body `{token(기기 push_token), activeWarnings}` → `dispatchWake`로 그 토큰 1개에만 발송.
- 연결: `js/admin.js` 시연 하위탭 호스트에 'location' 추가, `index2.html` 스크립트 로딩.
- 2차 검토(에이전트): 직전 버그수정 4건 정확·완전, 회귀 없음 확인. 둘째줄 dedup 전용 테스트 추가(core 15항목).
- 테스트 총 63 통과(core 15 / ui 18 / server 21 / runtime 9).
- 실기기: 앱 켜진 상태에서 가장 확실히 수신. `push_token` 없으면 미리보기만 동작.

## 12.7 보강 (2026-06-16) — extract 정합화 / 종료상태 테스트 / 위치·토큰 표시
- **Q1 해결**: `extractActiveWarnings` 를 **실제 weather_alerts.json 구조**(루트 `empty_tree.json` + `report_alert_processor.js` 확인)에 맞춰 재작성. 지역 중첩 트리를 재귀 순회, 말단 구역 노드의 `current`/`upcoming`(**객체|null**, 필드 `wrnTp/wrnLvl/tmEf/tmFc/tmCc`)에서 추출. children(자식 구역)도 순회. 서버 테스트를 실제 구조로 교체·검증(현 23항목).
- **종료상태 수신 테스트 수단**: 시연 버튼을 **즉시 / 5분 후** 2종으로. `POST /api/location-alert/demo`에 `delayMs`(0~10분) 추가 — >0이면 서버가 setTimeout 예약 후 즉시 응답. "5분 후" 누르고 앱을 완전 종료해 두면 종료상태 수신을 검증할 수 있음.
- **Q2(a)**: 시연 탭에 "마지막 저장 위치(위경도·오차·N분 전)" 표시 + 새로고침. 백그라운드 수집 동작 확인용.
- **Q2(b)**: 시연 탭에 "이 기기 push_token" 표시(외부/교차 발송 테스트 참고용).
- **Q3**: 매니페스트에 전경 서비스(location) 선언은 플러그인 머지 의존 — **빌드 후 merged AndroidManifest 확인** 주석 추가(블라인드 직접 선언은 머지 충돌 위험이라 지양).

## 12.8 종료상태 네이티브화(하이브리드) + 버전 게이팅 (2026-06-17, 진행 예정)
- **방향 확정**: 종료(killed) 상태 알림은 **방법 B(안드로이드 네이티브)** 로 구현. 위치 완전 on-device 유지(Play 데이터안전 "수집 안 함"). 웹앱은 그대로 iOS·안드 공통, 이 기능만 네이티브(안드 우선, iOS 추후). A(토픽)·암호화 전송은 위치가 단말 밖으로 나가 원칙 위배 + Play "근사위치 수집" 신고 대상 → 폐기.
- **구현 방식**: 독립 worktree 2개 에이전트 병렬 구현 → 1개 통합본 병합 → 대화기반 누락검토.
- **★ 신규 요구(버전 게이팅 — 통합 시 반드시 반영)**:
  - 위치기반 토글은 **관리자 + "네이티브 지원(최신 앱)"** 둘 다 충족해야 활성.
  - **앱 미업데이트(네이티브 기능 없음) 단말**: **토글 비활성화** + 토글 **아래 빨간 글씨로 "앱 업데이트 필요"** 안내.
  - **네이티브 지원 감지 = 앱 버전 정보 기반(확정)**: `@capacitor/app` 의 설치 앱 버전(versionName)을 읽어, 네이티브 기능이 포함된 **최소 버전(NATIVE_MIN_VERSION, 네이티브 APK 출시 시 확정·고정)** 과 비교. 미만이면 토글 `disabled` + 아래 빨간 글씨 "이 기능을 사용하려면 앱을 업데이트해 주세요". (웹 UI는 fly.dev 최신이라 토글은 보이지만, 네이티브는 업데이트된 APK에만 존재하므로 버전으로 가드.)
  - 활성 조건 = **관리자 게이트(seagnal_admin_token) AND 버전 게이트(versionName ≥ NATIVE_MIN_VERSION)** 둘 다 충족.

## 12.9 네이티브 종료상태 모듈 — 통합 완료 (2026-06-17)
- 독립 worktree 2개 에이전트(A·B)가 거의 동일 아키텍처로 수렴 → **B를 기준으로 통합**(매니페스트 FCM 서비스 공존을 `tools:node="remove"`+서브클래스로 결정적 처리, firebase-messaging 25.0.1 일치) + **A의 컴파일 안전장치(`implementation project(':capacitor-push-notifications')`) 흡수**.
- 구성: `android/app/src/main/java/com/seagnal/app/locationalert/`(LocationAlertCore/Decider/Store/WarnZoneAssets/Notifier/MessagingService) + `assets/warn_zones.geojson` 번들 + 매니페스트/`build.gradle` + JS 미러(`location_alert_background.js`·`location_alert_ui.js` → 위치·플래그를 @capacitor/preferences=SharedPreferences "CapacitorStorage"에 미러) + `package.json`(@capacitor/preferences).
- 두 에이전트 모두 핵심 로직을 JDK로 컴파일·JS와 byte-level 패리티(7케이스) 검증. 위치는 단말 밖 전송 0.
- **버전 게이팅 구현 완료**: `location_alert_ui.js` `NATIVE_MIN_VERSION='1.1.3'`, `@capacitor/app` versionName 비교(`cmpVersion`). 관리자라도 버전 미만이면 토글 비활성 + `#location-alert-update-note` 빨간 안내("앱을 최신 버전으로 업데이트"). 활성=관리자 AND 버전≥최소. 앱 버전 1.1.2→**1.1.3**(versionCode 4→5).
- 테스트 65 통과(core15/ui22/server23/runtime9). **남은 검증=실기기**: merged manifest 단일 FCM 서비스·일반 푸시 정상, firebase 버전 충돌 無, killed 수신, Preferences 키(`CapacitorStorage`) 일치.

## 12.10 관리자 통합(발송 이력·집계) + 태풍 하위탭 + 변화감지 (2026-06-17)
- **위치기반 발송 이력 기록**: `location_alert_dispatch.js` 의 dispatchWake 가 실제 발송 시 `data/custom_push_history.json` 에 `{tab:'location', type:'auto', title:'📍[위치기반] 해상특보 안전 경보 발송', content:구역요약, count:대상수}` 기록 + `push_counter.incrementSend(count)` 누적. (테스트는 `opts.record:false`)
- **관리자 UI**(`js/alert_push.js`): 카테고리 상단 탭에 **태풍 발생/소멸·위치기반** 추가(태풍은 필터엔 있었으나 상단탭 누락이던 버그 해소). 발송 이력 필터에 **위치기반** 카테고리 추가. 상단 태풍/위치 탭 진입 시 해당 `tab`으로 발송 이력 필터링 표시.
- **집계**: "총 N회 M개" 는 push_counter 기반이라 위치기반 발송도 자동 누적.
- **변화 감지**: `dispatchOnLatest` 가 직전 발송 스냅샷 시그니처(`data/location_alert_last_sig.json`)와 비교해 **동일 상황이면 재발송 안 함**(매 크롤 주기 중복 발송/이력 폭주 방지). 데모(`/demo`)는 변화감지 없이 항상 발송.
- JS/서버 변경 → fly.dev 재배포로 반영(APK 무관). 테스트 69 통과.

## 13. 구현 메모 / 진행 상황
- 구현 순서(합의): ① 폴리곤 판정·거리·방위·문구 순수 로직 → ② 백그라운드 위치 → ③ 동의/활성 UI → ④ 서버 신호 연동.
- **① 완료**: `js/location_alert_core.js` (순수 로직: 구역 판정·최근접 구역 방위/거리·경로 육지 판정·상황별 문구). 테스트 `scripts/test_location_alert_core.js` 실제 `warn_zones.geojson`로 13항목 통과.
  - 섬 제외 판정은 `properties._holedGeometry`(구멍 포함) 사용. 최상위 `geometry`는 구멍 없는 솔리드(외곽 거리 계산용).
- **③ (UI/동의 흐름) 완료**: `js/location_alert_ui.js` + 푸시 설정 탭 카드(`index2.html` #location-alert-card) + `settings.js`(openSettingsModal에서 `initLocationAlertUI()` 호출).
  - 관리자 게이트(`seagnal_admin_token` 보유 단말만 활성, 비관리자 잠금+배지), 동의 팝업(앱 내부 저장 명시), 전경 위치 권한, "항상 허용" 안내, 동의 기록(단말 저장 + 서버 최소기록 hook `/api/location-alert/consent`).
  - 테스트 `scripts/test_location_alert_ui.js` 16항목 통과(게이트/저장/문안).
- **② (백그라운드 위치 + 단말 수신 핸들러) 코드 완료 / 실기기 검증 대기**:
  - `js/location_alert_background.js` — `@capacitor-community/background-geolocation`로 전경 서비스(상시 알림 "해상안전을 위해 위치 확인 중") 기반 위치 수집. 최신 1건만 localStorage 저장(약 15분 throttle), 해제 시 즉시 삭제. `window.LocationAlertBackground.start/stop` (③ hook과 연결됨).
  - `js/location_alert_runtime.js` — `decideAlert(pos, features, snapshot)` 순수 판정(구역·tier·최근접·문구) + `handleWake(snapshot)` 표시 셸(로컬 알림). `capacitor-plugins.js`의 `pushNotificationReceived`에서 `type:'location_alert_wake'` 시 호출.
  - `@capacitor/local-notifications` 추가, `AndroidManifest.xml`에 `ACCESS_BACKGROUND_LOCATION`·`FOREGROUND_SERVICE_LOCATION` 추가, `package.json` 의존성 추가, `index2.html` 스크립트 로딩.
  - 테스트 `scripts/test_location_alert_runtime.js` 7항목 통과(decideAlert 순수 로직).
  - **실기기 필요(이 환경 검증 불가)**: `npm install && npx cap sync`, 백그라운드 위치 권한 흐름, 전경 서비스, Play 백그라운드 위치 심사. **앱 완전 종료(killed) 상태에서 데이터 메시지 수신**은 플랫폼 제약이 있어 별도 검증 필요(전경 서비스 상시 가동으로 완화되나, 필요 시 네이티브 FCM 서비스 보강).
- **④ (서버 신호 + 동의기록) 완료**:
  - `services/location_alert_store.js` — 동의 사실 최소 기록(`data/location_alert_consents.json`, 위치 좌표 미저장). upsert/철회/활성조회.
  - `routes/location_alert.js` — `POST /api/location-alert/consent`(클라이언트 토글이 호출), `GET /api/location-alert/stats`. `server.js`에 등록.
  - `services/location_alert_dispatch.js` — 활성 특보→스냅샷(`{zones:{구역명:{...,tier}}}`), 동의 단말 타깃 선택, **데이터 전용(조용한) FCM** 메시지, `dispatchOnLatest()`(weather_alerts.json 읽어 전송). tier는 `location_alert_core.classifyTier` 재사용.
  - 크롤러 hook: `marine_warning_crawler.js` 사용자 푸시 직후 `dispatchOnLatest()` 호출(try/catch로 기존 푸시와 완전 격리).
  - 테스트 `scripts/test_location_alert_server.js` 21항목 통과(저장소/스냅샷/타깃/페이로드/추출).
  - **남은 검증/연결점**:
    - `extractActiveWarnings(weatherTree)` 는 실제 `weather_alerts.json` 구조로 **최종 검증 필요**(개발환경에 파일 없음, 방어적 작성 + hook은 가드됨).
    - **단말 수신 핸들러 미구현**: 데이터 메시지(`type:'location_alert_wake'`) 수신 시 단말이 `location_alert_core`로 판정→로컬 알림 표출하는 클라이언트 핸들러(②/푸시 핸들러에서 연결).
- 신규/확장 지점(참고): 푸시 설정 UI(`js/settings.js` 등) + **관리자 게이트(`js/admin.js`의 `adminAuthenticated`/`seagnal_admin_token`)**, 권한 처리(`capacitor-plugins.js`), 특보 수집·푸시(`report_alert_processor.js`, `services/push_helpers.js`, `push_sender.js`, `scheduler.js`), 폴리곤 자산(`assets/warn_zones.geojson`).

## 14. 예측 기상(최악 기상) 줄 추가 (2026-06-17)
- **목적**: 각 tier 푸시(예비/주의보/경보) 본문에 "특보 기간 중 최악 예측 기상" 한 줄(`🌬️ {일}일 예측 기상 : ...`)을 추가해, 사용자가 악화 정도를 바로 가늠하도록 함.
- **줄 형식**:
  - 단기(풍향/풍속 있음): `🌬️ {일}일 예측 기상 : {풍향}풍 {풍속}m/s, 파고 {파고}m` (예: `🌬️ 20일 예측 기상 : 남동풍 4~12m/s, 파고 1.0~2.0m`)
  - 중기만(파고만): `🌬️ {일}일 예측 기상 : 파고 {파고}m`
  - `{일}` 없으면 `🌬️ 예측 기상 : ...`, 데이터 없음 → 줄 통째 생략(graceful).
- **개인정보(핵심)**: 위치기반 경보는 단말 GPS 가 서버로 절대 나가지 않는다. 따라서 "예측 기상"도 단말이 자기 위치로 직접 조회하면 위치(개략)가 유출되므로, **서버가 구역별로 미리 계산하여 스냅샷에 주입**한다(`zones[구역명].forecast = {day, summary}`). 단말은 자기 구역의 forecast 문자열만 꺼내 표시 — 위치로 직접 예보를 받지 않는다(좌표 유출 방지).
- **데이터 출처(앱 "기상예보" 버튼과 동일)**: 앞바다 `regionalForecastCollector.loadCoastalForecasts()`, 먼바다(구역명에 '먼바다' 포함) `loadMarineForecasts()`. period: `{date:'YYYYMMDD', period:'am'|'pm', wind:'동~남동 / 4~8', weather, waveHeight:'0.5~1.0'}`. 중기(선택, 파고만, 4~10일)는 `dataCache.midTermSeaForecasts`(= `/api/mid-term-sea-forecasts`) + `getMidTermRegId` + `parseMidTermSeaData` 규약 포팅.
- **최악 선정 규칙**: (1) wind 파싱 — 방향군 첫 토큰이 풍향("동~남동"→"동"), 풍속 범위 유지. (2) 파고 비교는 범위의 최대 수치. (3) 날짜별 am/pm 중 더 나쁜 쪽(파고 max↑, 동률이면 풍속 max↑). (4) 날짜들 중 최악도 동일 기준 = 단기 최악. (5) 중기는 단기 최악보다 파고 max 가 **엄격히 클 때만** 사용(이때 파고만, 풍향/풍속 없음). (6) `{일}` = YYYYMMDD → DD → parseInt(앞 0 제거). (7) 어떤 결손/형식오류에도 throw 없이 null(줄 생략).
- **구현 파일**:
  - 신규 `services/location_alert_forecast.js` — `worstForZone(zoneName, deps?)`. deps 주입으로 단위 테스트 가능(데이터 파일은 런타임 생성 — dev 환경엔 부재). 내부 헬퍼는 `_internals` 로 노출.
  - `services/location_alert_dispatch.js` `buildSnapshot` — 레코드 자체 `forecast`(데모 오버라이드) 우선, 없으면 `worstForZone(zoneName)`(try/catch) → `zones[z].forecast`.
  - `js/location_alert_core.js` `buildMessage` — `forecastLine(fc)` + tier별 줄 배치. 제목 "현재 해역", prelim 접두("기상이 악화될...") 제거 + 빈 줄, advisory 활성문 선두 "현재" 제거, severe publish "즉시"→"사전에".
  - `js/location_alert_runtime.js` `decideAlert` — `forecast: z.forecast || null` 전달.
  - `js/admin_location_demo.js` — 시나리오별 `forecast` 샘플 추가(태풍 시나리오는 파고-only 예시 포함) + 데모 `buildSnapshot`에 forecast 복사.
- **네이티브(APK 재빌드 필요)**: `LocationAlertCore.java`(`MessageCtx.forecastDay/forecastSummary` + `forecastLine` + buildMessage 미러 — JS 와 **byte-identical**), `LocationAlertDecider.java`(스냅샷 `forecast` 객체 `{day, summary}` 방어적 파싱 → MessageCtx). 서버/JS 변경분은 재배포로 반영되나, 종료 상태 native 표시는 새 APK 빌드·배포가 필요하다.
- **테스트**: `scripts/test_location_alert_forecast.js`(19항목 — 최악 선정/풍향 첫 토큰/중기 엄격비교·전용/파고-only 단기/방어성, mock 주입), `scripts/test_location_alert_server.js`(29항목 — forecast 부착·줄 포함/생략·"현재 해역" 제목·day-less 렌더). 모두 통과.

## 15. 데모 위치 격리 + 단말 진단 로그 (2026-06-19)
- **버그(근본원인)**: 관리자 "위치 기반 특보 시연"이 시연 위치를 **실제 운영과 동일한** `location_alert_last_pos`(POS_KEY)에 써서, 시연이 활성인 동안 **실제 특보** wake 가 시연용 가짜 구역(제주도북부앞바다)으로 판정되어 엉뚱한 구역/발효예정시각 알림이 표출됐다.
- **수정 1 — 데모 위치 격리**: 시연 위치는 **POS_KEY 에 절대 쓰지 않는다**. 대신 wake 메시지 안으로만 실어 보낸다(`demoLat`/`demoLng`/`demoAcc`, 모두 문자열).
  - `services/location_alert_dispatch.js` `buildDataMessage(snapshot, demoPos)` — `demoPos`(유한 lat/lng) 있을 때만 data 에 `demoLat/demoLng/demoAcc` 추가. 실제 운영 wake 는 demoPos 가 없어 이 필드가 전혀 없다.
  - `dispatchWake(active, { ..., demoPos })` → `routes/location_alert.js` `/api/location-alert/demo`(즉시·지연 두 경로 모두)에서 `req.body.demoPos` 전달.
  - `js/admin_location_demo.js` — 모듈 스코프 `_demoPos`(시연 위치). `laDemoSetPosition`은 내부점을 계산해 `_demoPos`에만 저장하고 POS_KEY/미러 위치는 건드리지 않음(게이팅 플래그 `location_alert_active`/`location_alert_consent`만 ON). 미리보기·POST(`demoPos:_demoPos`)도 `_demoPos` 사용.
  - **단말 처리**: `js/location_alert_runtime.js` `handleWake(snapshotStr, data)` — `data.demoLat/demoLng` 있으면 그 위치(src='demo'), 없으면 진짜 백그라운드 GPS `getPosition()`(src=pos.src||'gps'). 네이티브 `LocationAlertMessagingService.handleWake(ctx, data)`도 동일(demo 필드 있으면 메시지 위치, 없으면 `LocationAlertStore.getPosition`).
  - 실제 운영 wake 는 **항상 진짜 백그라운드 GPS**(`location_alert_last_pos`, `savePosition`이 `src:'gps'` 표시)를 사용 → 데모가 실제 판정을 오염시키지 않는다. (GPS 좌표는 단말 밖으로 절대 나가지 않음 — 변동 없음.)
- **수정 2 — 단말 진단 로그(개인정보 안전)**: 위치 알림을 표출할 때 어느 구역이 판정됐는지 + 위치 출처를 단말 로컬 키 `location_alert_last_match` 에 기록(localStorage + Capacitor Preferences/SharedPreferences "CapacitorStorage"). 형태: `{ zone, lat, lng, src('gps'|'demo'), tier, event, at(ISO-8601) }`. **네트워크 전송 없음(on-device 전용)**, 관리자 시연 탭에서 조회.
  - `js/location_alert_runtime.js` `decideAlert` 가 반환 메시지에 `zone/tier/event` 주석(텍스트 불변), `handleWake`가 `writeLastMatch`로 기록. 네이티브는 `LocationAlertDecider`가 `Message.zone/tier/event` 주석 + `LocationAlertStore.putLastMatch(ctx, json)`(이 클래스의 유일한 WRITE).
  - `admin_location_demo.js` 시연 탭은 (1) 실제 저장 위치(real GPS) (2) 시연 위치(_demoPos) (3) 마지막 판정(`location_alert_last_match` — Preferences 우선/없으면 localStorage) 세 가지를 구역/출처(src)/단계(tier)/시각으로 표시.
- **buildMessage 텍스트 불변**: title/body/예측기상 줄은 변경하지 않음 — JS↔Java buildMessage 출력은 byte-identical 유지. zone/tier/event 는 주석 필드로만 추가.
- **네이티브(APK 재빌드 필요)**: `LocationAlertMessagingService`(data 맵 수신·demo 위치 분기·진단 기록), `LocationAlertStore`(`putLastMatch`), `LocationAlertCore.Message`(zone/tier/event 필드), `LocationAlertDecider`(주석). 서버/JS 변경은 재배포로 반영되나, 종료 상태 native 표시는 새 APK 빌드·배포 필요.
- **테스트**: `scripts/test_location_alert_server.js` — `buildDataMessage(snap, {lat,lng,acc})` 가 `demoLat/demoLng/demoAcc` 문자열 포함, `buildDataMessage(snap)` 은 전혀 미포함 검증(35항목 통과). 기존 runtime/core/forecast/ui 테스트 전부 통과.

## 16. 위치 수집 견고화 — 자동 재가동 + 주기 갱신 + 낡음 가드 (2026-06-25)
백그라운드 위치 수집의 세 가지 취약점을 보완한다. 핵심 원칙(좌표는 단말 밖으로 절대 나가지 않음)은 불변.

- **취약점 1 — 자동 재가동 부재**: 백그라운드 워처 `start()`가 활성 토글에서만 호출돼, Android 배터리 최적화가 전경 위치 서비스를 죽이면 사용자가 토글을 다시 켜기 전까지 죽은 채로 남아 저장 위치가 며칠씩 낡았다.
  - **수정**: `js/location_alert_background.js`에 `ensureStarted()` 추가(public api). 네이티브 + 플러그인 + 기능 활성일 때만 `start()`(idempotent — `root[WATCHER_KEY]` 설정 시 early-return). 활성 판정은 `LocationAlertSettings.get().enabled === true` 우선, 없으면 영속 플래그(`location_alert_active` && `location_alert_consent` 둘 다 `'true'`) 폴백. 절대 throw 안 함.
  - **호출 지점**: `local_server/capacitor-plugins.js`의 `initPushNotifications()`에서 푸시 리스너 등록 직후, `setTimeout(…, 1500ms)` 지연 + `typeof` 가드로 호출(LocationAlertBackground 미로드 대비). 네이티브에서만, 활성일 때만.
- **취약점 2 — 정지 시 시간기반 갱신 부재**: 워처는 `distanceFilter: 200`(≥200m 이동 시에만 갱신)이라 정지 단말은 신선화되지 않았다("15분"은 최대 1회/15분 throttle 일 뿐 주기 트리거가 아님).
  - **수정**: `start()` 성공 시 `root._locationAlertRefreshTimer`에 ~15분 주기 타이머를 건다. 각 tick은 `@capacitor/geolocation`의 `getCurrentPosition({enableHighAccuracy:false, timeout:15000, maximumAge:60000})`로 현재 위치를 읽어 `savePosition` 한다(정지 단말도 신선화). 실패 tick / 플러그인 부재는 try/catch 로 무시(no-op). `stop()`에서 `clearInterval` 후 null.
  - **한계(killed 상태)**: JS 타이머는 앱이 완전 종료되면 동작하지 않는다 → 종료 상태의 정지 단말은 여전히 "이동(distanceFilter) + 낡음 가드"에 의존한다.
- **취약점 3 — 낡음 가드 부재**: `handleWake`가 저장 위치의 나이를 보지 않고 사용 → 며칠 지난 위치로 엉뚱한 구역 알림.
  - **튜닝 상수**: `STALE_MAX_MS = 12 * 60 * 60 * 1000`(12시간, JS·네이티브 동일).
  - **순수 헬퍼**: `isStale(rec, nowMs, maxMs)` — `rec.at`이 유한 시각이고 `nowMs - parsed > maxMs`일 때만 true. `at` 누락/파싱불가 → false(낡지 않음으로 취급, 유효 알림 억제 방지). `isStale`/`STALE_MAX_MS` export.
  - **JS `handleWake`(실제 GPS `src==='gps'` 한정, 데모 제외)**: 낡았으면 먼저 전경 fresh fix(`getCurrentPosition({timeout:8000, maximumAge:0})`) 시도 → 성공 시 신선 위치로 교체·저장 후 진행. 실패 시 알림하지 않고 `writeLastMatch({src:'gps-stale', skipped:'stale', ageMin, …})` 진단만 남기고 return. 데모(`src==='demo'`)는 낡음 가드 미적용.
  - **네이티브 `LocationAlertMessagingService.handleWake`(저장 GPS 한정, 데모 제외)**: `pos.at`(ISO-8601 UTC)을 `SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", UTC)`(초단위 폴백 포함)으로 파싱해 나이 계산. 12h 초과 시 알림 없이 `LocationAlertStore.putLastMatch`로 `{"zone":"","src":"gps-stale","skipped":"stale","ageMin":n,"at":nowIso}` 기록 후 return. 파싱 실패 → 낡지 않음으로 취급(진행). **네이티브 v1은 fresh fix를 시도하지 않음(문서화된 한계 — killed 상태에서 안정적 위치 획득 곤란).**
- **테스트**: `scripts/test_location_alert_background.js` 신규 — `isStale` 검증(fresh→false, 13h→true, missing at→false, unparseable→false, 12h 경계). 기존 server/forecast/core/runtime/ui 테스트 전부 통과.
- **네이티브(APK 재빌드 필요)**: `LocationAlertMessagingService`(낡음 가드 + ISO 파싱 헬퍼). 서버/JS 변경은 재배포로 반영되나, 종료 상태 native 표시는 새 APK 빌드·배포가 필요하다.

## 17. 이벤트 기반 fresh-fix 전환 — 상시 수집·상시 알림 제거 (2026-06-26)
상시 백그라운드 GPS 수집(전경 서비스 + 상시 알림 + 15분 주기 타이머)을 제거하고, **특보 발표·변경(wake) 시점에 그 순간 위치 1회(fresh fix)** 를 수집해 판정하는 **이벤트 기반** 구조로 전환한다. 제품 책임자 확인: "특보 발표·변경 시점에 (앱이 켜졌든 꺼졌든) 그 순간 위치 1회 수집 → 그 위치로 특보 구역에 속하는지 계산 → 속하면 알림." **상시 수집 없음·상시 알림 없음.** 개인정보 원칙(좌표는 단말 밖으로 절대 나가지 않음)은 불변.

- **제거된 상시 수집(JS `js/location_alert_background.js`)**:
  - `@capacitor-community/background-geolocation`의 `addWatcher(...)` 호출 — 전경 서비스 + 상시 알림("해상안전을 위해 위치 확인 중") 트리거 — **제거**.
  - 15분 주기 갱신 타이머(`startRefreshTimer`/`stopRefreshTimer`/`REFRESH_TIMER_KEY`/`REFRESH_INTERVAL_MS`) — **제거**.
  - 워처 경쟁 가드 기계장치(`WATCHER_KEY`/`_laStarting`/`_laStopRequested`/`isRunning`/`removeWatcher`) — 더 이상 워처가 없어 **제거**(연결 함수 영향 없음 — `isRunning`은 외부 미사용, 워처 테스트만 사용했음).
- **공용 fresh-fix 헬퍼 — JS `getFreshPosition()`(export)**: wake/앱오픈 시점에 그 순간 위치 1회 수집.
  1) `@capacitor/geolocation`의 1회 `getCurrentPosition({enableHighAccuracy:false, timeout:8000, maximumAge:60000})` 시도. 성공 → `savePosition(...)`(새 last 저장, `src:'gps'`) 후 `getPosition()`으로 재읽어 `{lat,lng,acc,at,src}` 반환.
  2) 실패/플러그인 부재 → `getPosition()`(마지막 저장 위치) 폴백(null 가능).
  완전 방어적. **향후 태풍 반경 엔진과 공유**(공용 헬퍼).
- **`start()`/`ensureStarted()` 재정의**: 더 이상 워처를 만들지 않는다. `start()`는 `getFreshPosition()` 1회를 수행해 저장 위치를 즉시 최신화하고 `true` 반환(시연 진단/폴백용). `ensureStarted()`는 네이티브+활성일 때 `start()`를 호출. `stop()`은 제거할 워처/타이머가 없어 `clearPosition()`(해제 시 단말 위치 삭제)만 수행.
- **JS `handleWake`(실제 GPS 분기, 데모 제외)**: 저장 `getPosition()` 읽기를 **`await getFreshPosition()`** 로 교체 — wake 시점에 그 순간 픽스를 받는다. 데모 분기(`demoLat/demoLng`)는 불변. fresh fix·저장 모두 null 이면 알림하지 않음(null-guard skip). `subAlert` 게이트·`location_alert_last_match` 진단·`buildMessage` 텍스트 불변. 이전의 "낡음→fresh 시도" 블록은 항상 fresh 를 받으므로 단순화(null-guard 만 유지).
- **UI(`js/location_alert_ui.js`)**: `onToggle` ON 경로의 `start()` 호출은 유지(이제 워처 대신 fresh fix 1회). OFF 경로 `stop()`(저장 위치 삭제) 유지. **동의 + 전경/백그라운드 권한 흐름은 불변** — 종료 상태 wake 시 1회 위치 수집을 위해 `ACCESS_BACKGROUND_LOCATION`("항상 허용")이 계속 필요하다.
- **네이티브(APK 재빌드 필요)**:
  - 신규 `LocationAlertLocator.java` — `getFresh(Context)`: ① 권한 게이트(FINE/COARSE) ② **활성 단발 픽스**(API 30+ `LocationManager.getCurrentLocation`, 그 외 `requestSingleUpdate`, GPS→NETWORK, ~8s 타임아웃) ③ `getLastKnownLocation` over GPS/NETWORK/PASSIVE(가장 최근, `VoiceAssistantService.getLastLocation` 패턴 재사용) ④ `LocationAlertStore.getPosition` 저장 폴백. fresh fix 성공 시 `LocationAlertStore.putPosition` 으로 저장 캐시·진단 갱신. **Google Play Services 의존 없음**(`android.location.LocationManager` 만 사용 — 신규 의존성 0).
  - `LocationAlertStore.java` — `putPosition(ctx, lat, lng, acc, atIso)` 추가: `location_alert_last_pos` 에 JS 와 동일 JSON `{lat,lng,acc,at,src:'gps'}` 기록(JS `getPosition` 이 같은 값 읽음).
  - `LocationAlertMessagingService.handleWake`(실제 GPS 분기): `LocationAlertStore.getPosition` 을 **`LocationAlertLocator.getFresh(ctx)`** 로 교체. 데모 분기·게이팅·null-skip·`location_alert_last_match` 진단 불변. 낡음 가드는 유지(활성 픽스 실패로 `getLastKnownLocation`/저장 폴백을 쓴 경우의 안전망).
- **killed 상태 동작 + 한계**: 종료 상태에서도 FCM 으로 `LocationAlertMessagingService` 가 깨어나 `getFresh()` 로 그 순간 위치를 받는다. **한계** — 종료·정지 단말에서는 OS 절전으로 활성 단발 픽스가 throttle 돼 ~8s 내 즉시 반환이 보장되지 않을 수 있다. 이때는 `getLastKnownLocation` 캐시(최근 OS 보유 위치)로 폴백하며, 그 캐시가 12시간(STALE_MAX_MS)보다 낡으면 낡음 가드가 알림을 막는다. 활성 픽스 신뢰도는 기기·안드로이드 버전·절전 상태에 따라 달라진다(미검증 — 실기기 검증 필요).
- **재빌드**: 서버/JS 변경은 재배포로 반영되나, **네이티브 fresh-fix(종료 상태 표시)는 새 APK 빌드·배포가 필요**하다.
- **테스트**: `scripts/test_location_alert_background.js`에 `getFreshPosition` 항목 추가(존재→fresh+저장, 부재→저장 폴백, 저장 없음→null). 기존 워처 경쟁 테스트(`test_location_alert_start_race.js`)는 워처 제거로 무효가 되어 **`test_location_alert_fresh_fix.js`로 교체**(getFreshPosition/start/stop 이벤트 기반 동작 + `addWatcher` 0회 호출 검증). 기존 core/forecast/runtime/ui/server 테스트 전부 통과.

## 18. 발송 신뢰성 + 스냅샷 축약 — 서버만, 앱 업데이트 없음 (2026-10-15)
> 사용자 결정(2026-10-15) 원문 요지: **"①②둘 다, 서버만, 앱 업데이트 없음."**
> ① 신뢰성 — (a) 발송마다 토큰별 실패 코드 요약(코드별 건수, 토큰 미기록)과 성공/실패 수를 로그로 (b) 이력 count = 실제 successCount(예외·미구성은 0) (c) 성공 0이면 지문을 저장하지 않아 다음 주기에 재시도 (d) 토큰을 500개 이하로 나눠 보내고 합산. 태풍 반경 디스패치에도 같게.
> ② 축약 — 구역은 하나도 빼지 않고(BUG A 방지), 단말이 안 읽는 필드만 뺀다.

**왜**: 운영 2026-10-14 15:02 KST 위치기반 발송 이력이 count 0 으로 남았고(관리자 배지 숨김), 그 스냅샷이 5772B 로 FCM data 한도 4096B 를 넘었다. 또 종전 코드는 ① 동의 토큰 전부를 `sendEachForMulticast` 한 번에 넘겨 500개를 넘으면 SDK 가 예외를 던지고(전원 미수신) ② 결과와 무관하게 대상 수를 `sent` 로 돌려 지문을 저장해, 실패한 발송이 특보 상황이 바뀔 때까지 다시 시도되지 않았다.

- **분할 발송** — 신규 `local_server/services/fcm_multicast_chunked.js`(`sendMulticastChunked`): 500개씩 호출·합산, 한 묶음이 예외여도 나머지는 계속 보냄. 실패는 `errorCodes`(코드→건수)로 모은다.
- **실제 성공 수** — `dispatchWake` 의 `sent` 는 이제 **실제 성공 수**(종전: 대상 수), `targets` 는 대상 수, `failed` 는 실패 수. 이력 count 도 같은 성공 수(숫자 successCount 가 없으면 0).
- **재시도** — `dispatchOnLatest` 는 `sent>0` 일 때만 지문을 저장한다 → 성공 0이면 다음 크롤러 주기(1분)에 다시 보낸다. 같은 상황이 계속 실패하면 **0건 이력은 첫 번만** 남기고(프로세스 메모리 `_lastFailedSig`, 서버 재시작 시 비워짐), **로그는 주기당 1줄**(`[LocationAlertDispatch] 발송 결과 — 대상·호출·성공·실패·실패코드·데이터 바이트`)만 찍는다. 묶음 예외가 났을 때만 첫 예외 1줄이 더 찍힌다.
  - ⚠**한도 초과가 계속되는 경우**: 4096B 를 넘는 스냅샷은 FCM 이 계속 거절할 수 있다. 그때는 상황이 바뀔 때까지 **매 분 전원에게 재발송 시도**가 일어난다(로그 1줄·이력 0건 1회). 사용자 지시대로 구역을 빼지 않고 보내되 로그에 `⚠FCM 4096B 한도 초과 — 구역은 빼지 않고 그대로 보냄` 을 남긴다.
- **지문 호환** — 스냅샷에서 `event:'active'` 를 생략해도 `_signatureOf` 가 기본값 `active` 를 채워 **종전 지문 문자열과 같다**(배포 직후 같은 상황 재발송 없음).
- **스냅샷 축약** — `{ zones: { [구역명]: { tier, warnType?, event?, efTime?, forecast? } } }`
  - 뺀 것: `level`·`ynTime`(단말 미사용), 최상위 `generatedAt`(단말 미사용).
  - 기본값이면 생략: `warnType:'풍랑'`, `event:'active'`, `forecast:null`.
  - `efTime` 은 **단말이 문구에 쓰는 경우에만**: `tier==='prelim'` 또는 `event!=='active'`.
  - 근거(코드 확인): Java `LocationAlertDecider.optStr(z,"warnType","풍랑")`·`optStr(z,"event","active")`·`optStr(z,"efTime","")`·`z.optJSONObject("forecast")` / JS `location_alert_runtime.decideAlert` 의 `z.warnType || '풍랑'`·`z.event || 'active'`·`z.efTime || ''`·`z.forecast || null`. 문구의 timeText 사용처는 Java·JS `buildMessage` 모두 예비 분기와 `event!=='active'` 분기뿐. 첫 네이티브판(7bbeca349)·첫 JS판(0fcd4ba69)부터 같은 기본값이다(git show 로 확인).
  - 측정(`buildSnapshot`, 폴리곤 44개 표준 구역명, forecast `{day:'14', summary:'북서풍 12~18m/s, 파고 2.0~4.0m'}`): 44개 전부 주의보 발효중 10366B → **5353B** · 22개 5218B → **2691B** · 44개 혼합(경보·예비·발효예정) 10278B → **6321B** · 22개 혼합 5173B → **3129B** · forecast 없음 44개 7902B → 2185B · 22개 3986B → 1107B. **⚠44개 전역 특보 + 예측 기상이 있으면 축약 후에도 4096B 를 넘는다** — 이 경우는 앱 업데이트 없이는 풀리지 않는다(구역 분할·드롭 금지).
- **검사**: `local_server/scripts/test_location_dispatch_reliability.js`(verify_all SUITES 등록) — 1201 토큰 → 500/500/201 호출·합산, 성공 0 ⇒ 지문 미저장·이력 0·같은 상황 재실패 시 이력 추가 없음·주기당 로그 1줄·로그에 토큰 없음, 예외/no_admin ⇒ 0, 종전 지문 호환, 44구역 전부 tier 보유·필드 규칙, **JS decideAlert 를 종전 스냅샷과 축약 스냅샷에 돌려 제목·본문·tier·event·진단이 전부 같음**(340건). 태풍도 분할·성공 0 ⇒ 키 미저장·이력 0.
  - Java 판정기(`LocationAlertCore`·`LocationAlertDecider`)는 2026-10-15 에 **임시 검사로 한 번** 돌렸다(저장소 미등록): 저장소 `node_modules/@trapezedev/gradle-parse/lib/json-20210307.jar`(JSON-java)로 컴파일해 3개 시나리오×858 위치 = 2574건 비교, 알림 1472건, 차이 0. efTime 을 전부 지운 변이본은 251건 차이로 잡혔다. ⚠안드로이드 내장 org.json 이 아니라 JSON-java 로 돌린 것이다(없는 키 → 기본값 처리는 두 구현 모두 같다고 보지만 단말에서 직접 확인하지는 않았다).

### 18.1 독립 검증에서 나온 재시도 위험과 사용자 결정 (2026-10-15)
독립 리뷰(적대검증)가 「성공 0이면 다음 주기 재시도」 정책의 위험을 넷 짚었다 — ①FCM 세션 오류로 실제 도달했는데 0건으로 세면
매 분 중복 알림(단말에 중복 제거 없음: 알림 id 가 매번 새 시각) ②한도 초과(약 34구역 이상+예측 기상)·전 토큰 무효·firebase 미구성이면
매 분 무한 재시도 ③500명 초과 부분 성공 시 실패 묶음은 재발송 안 함 ④배포 전에 0건으로 끝난 상황은 배포 뒤 재시도 안 됨.
재시도 횟수 상한(예: 3회)을 제안했으나 **사용자 결정: 그대로 둔다.**
> 사용자 원문: *"오류가 나지 않는다는 가정 하에 진행하자."*
위 경우가 실제로 관측되면(같은 알림 반복 수신·매 분 같은 `[location-alert]` 실패 로그) 이 절로 돌아와 상한을 다시 논의한다.

### 18.2 특보 파일의 「현재」 트리를 읽게 수정 (2026-10-15)
독립 리뷰가 찾고 재현한 기존 결함: `extractActiveWarnings` 가 `weather_alerts.json` 맨 위 감싸개
`{ updatedAt, …, previous, current }` 를 통째로 순회하면서 `'current'` 키를 말단 필드 목록(`LEAF_KEYS`)으로 건너뛰어
**`previous`(직전 주기) 트리만** 읽었다. 크롤러는 발송(`dispatchOnLatest`)을 그 주기의 파일 쓰기보다 먼저 하므로
N번째 주기의 깨우기는 N−2번째 주기 상황(약 2분 전)이었다.
- 수정: 감싸개(`previous`·`current` 둘 다 있음)면 `current` 트리만 읽는다. 맨 트리(시험·옛 구조)는 그대로.
- 남는 지연: 발송이 그 주기 파일 쓰기보다 앞이라 **1주기(약 1분)** 는 여전히 늦다. 크롤러 순서를 바꾸는 일이라 이번엔 손대지 않았다.
- 시험: `test_location_dispatch_reliability.js` [5-b] — 수정 전 코드에선 2 FAIL(현재에만 경보 → 0건, 직전에만 주의보 → 1건).
> 사용자 원문: *"진행"* (위 설명 — 「현재 칸을 읽도록 한 줄 수정 + 실제 두 칸 구조 시험」 제안에 대한 답)

## 19. 노출 범위 3단 — 일반 공개 / 관리자만 노출 / 모두 비노출 (2026-11-19)

### 19.1 사용자 확정 사항 (원문)
> *"우리 앱 설정에는 푸시 알림에 위치기반 기상 정보 제공이라는 부분이 있는데 그 부분에 대해서 일단 관리자에게만 표출되도록 해줘. 만약 나중에 내가 일반 사용자에게 오픈하고 싶다. 그러면 관리자가 일반에게 공개할 수 있도록 선택하는 란을 통합 관리자 센터에서 위치기반이라는 탭에서 버튼 3개 일반 공개, 관리자만 노출, 모두 비노출 선택할 수 있도록 인터페이스를 만들어줘."*

질문과 답(2026-11-19):
- 버튼 위치 — ⓐ 관리자 센터 맨 위 탭 「위치 기반」 / ⓑ 특보 알림 관리 안의 하위 탭 「위치기반」 → 답 *"1-a"*
- 숨기면 기능도 멈추나 — ⓐ 화면에서만 숨김 / ⓑ 알림도 같이 멈춤 → 답 *"2-b"*
- 스테이징 → *"스테이징은 사용하지 않으려고해."* (본 서버에 바로 반영)

### 19.2 종전과 무엇이 달라졌나
| | 종전 | 지금 |
|---|---|---|
| 일반 사용자 화면 | 카드가 **흐리게 잠긴 채 보였다**(「관리자 전용」 딱지) | 노출 범위가 「일반 공개」가 아니면 **카드가 아예 안 보인다** |
| 누가 켤 수 있나 | 관리자 토큰이 저장된 기기(화면 쪽 판정) | **서버가 정한다** — `GET /api/location-alert/exposure` |
| 알림 대상 | 동의한 기기 전부 | 노출 범위로 거른 기기 — `location_alert_store.getTargetConsents()` |

### 19.3 값과 동작
값 이름은 활동지점 안전 브리핑의 노출 범위와 같다(`services/station_briefing.js decideExposure`).

| 값 | 버튼 | 카드가 보이는 기기 | 알림(깨우는 신호) 대상 |
|---|---|---|---|
| `user` | 일반 공개 | 모든 기기 | 동의한 기기 전부 |
| `admin` **(기본)** | 관리자만 노출 | 관리자 기기 + 관리자 기기로 동의해 둔 기기 | 동의 레코드의 `admin` 칸이 `false` 가 아닌 기기 |
| `off` | 모두 비노출 | 없음(관리자도 안 보인다) | 없음 |

- 저장: `data/location_alert_exposure.json` `{exposure, at}`(임시 파일에 쓰고 이름을 바꾼다). 파일이 없으면 `admin` — 배포 직후 동작이 종전(관리자 전용)과 같다.
  파일이 있는데 못 읽으면 `admin` 으로 보되 **서버 로그에 경고**를 남긴다(조용히 「일반 공개」가 「관리자만」이 되지 않게).
- 관리자 기기 판정: ①등록된 관리자 기기(`admin_devices.json` 의 FCM 토큰) ②유효한 관리자 로그인 토큰(`X-Admin-Token`).
- 화면은 **숨긴 채 시작**한다(`index2.html` 의 카드 기본값 `display:none`). 서버가 `display:true` 를 준 기기에서만 나타난다.
  서버에 못 물으면(오프라인·오류) 숨김 유지 — 보수적.
- 「관리자 전용」 딱지는 이제 **관리자에게** 보인다 — "지금 일반 사용자에게는 안 보이는 상태"라는 표시.

### 19.4 동의 레코드의 `admin` 칸 — 왜 "한번 관리자면 유지"인가
`recordConsent` 는 요청이 관리자 기기로 확인되면 `admin:true` 를 남긴다. 확인이 안 되면 **종전 값을 그대로 둔다.**
- 관리자 로그인 토큰은 24시간(또는 30일) 뒤 풀린다. 앱은 켤 때마다 동의를 다시 보낸다(`resyncConsentToServer`).
  매번 새로 판정해 덮어쓰면 **로그인이 풀린 날부터 알림이 조용히 끊긴다** — 종전에는 한번 켜 두면 계속 왔다.
- `admin` 칸이 없는 옛 레코드는 관리자로 본다. 그 레코드가 만들어진 때에는 관리자 기기만 켤 수 있었다(화면 게이트).
  ⚠이 전제는 화면 코드로 확인한 것이고, 운영 서버의 동의 파일을 직접 열어 보지는 않았다(이 작업 환경에서 접속 불가).
- 그래서 「관리자만」일 때 "알림은 받는데 카드는 안 보이는" 기기가 생기지 않도록, 노출 판정은
  **관리자 기기로 동의해 둔 기기**(`isAdminConsent`)에도 카드를 보여 준다 — 끌 수 있어야 한다.

### 19.5 범위를 바꿨을 때 (대기 중 상태 변화 표)
| 바꾼 방향 | 이미 켜 둔 일반 기기 | 이미 켜 둔 관리자 기기 |
|---|---|---|
| `user` → `admin` | 카드 숨김, 알림 멈춤. 기기 안의 설정값은 켜진 채 남는다 | 변화 없음 |
| `admin` → `user` | 다시 보이고, **다음 특보 변화부터** 알림이 온다(같은 상황은 다시 보내지 않는다 — 지문 중복 방지) | 변화 없음 |
| 어느 쪽 → `off` | 카드 숨김, 알림 멈춤 | 카드 숨김, 알림 멈춤 |
| `off` → `admin`/`user` | `off` **동안 새로 생긴** 특보 상황은 다음 주기에 보낸다(`off` 동안은 `no_targets` 라 지문을 저장하지 않는다). `off` 로 가기 **전에 이미 보낸** 상황은 지문이 남아 있어 다시 보내지 않는다 — 다음 변화부터 | 같음 |

> 위 표의 마지막 줄은 독립 검토 C 가 실행으로 바로잡았다(2026-11-19): 처음 적은 *"같은 상황도 다음 주기에 보낸다"* 는
> `off` 전에 이미 보낸 상황에는 맞지 않았다(`dispatchOnLatest` 가 `unchanged` 로 끝난다). 태풍 쪽도 같은 모양이다(`already_sent`).

**숨겨진 기기의 동의는 그대로 둔다** — 사용자 결정(2026-11-19):
> 원문: *"ⓐ 그대로 두기: 나중에 다시 공개하면 자동으로 이어져요." 이대로 갈게.*
- 숨겨진 기기는 카드가 안 보여 스스로 끌 수 없다. 기기 안의 설정값과 서버의 동의 레코드(`agreed:true`)는 남고, 앱 실행 때마다
  동의 재등록(`resyncConsentToServer`)도 계속된다. 다시 공개하면 새 동의 없이 알림이 이어진다. (검토 A·C 가 짚은 것 — 대안은 「숨길 때 자동 철회」였다.)
- 숨겨진 동안 단말이 위치를 읽는가: **읽지 않는다.** 위치는 깨우는 신호가 올 때만 읽는데, 숨겨진 기기에는 신호가 가지 않는다.
  ⚠`capacitor-plugins.js` 의 「앱 실행 시 위치 1회 갱신」(`LocationAlertBackground.ensureStarted`)은 **노출과 무관하게 지금도 동작하지 않는다** —
  설정을 불러오기(`LocationAlertSettings.init`) 전에 불려 늘 `false` 로 끝난다(2026-11-19 실행으로 확인: init 전 `false`, init 뒤 `true`).
  이번 작업 전부터 그랬고 이번에 고치지 않았다(고치면 켜 둔 기기가 앱을 켤 때마다 위치를 읽기 시작한다 — 따로 결정할 일).

⚠알려진 한계: 관리자 로그인이 만료됐고, 관리자 기기로 등록(`admin_devices.json`)도 안 했고, 아직 켠 적도 없는 관리자 기기는
「관리자만」에서 카드가 안 보인다 — 종전에는 만료된 토큰이 저장돼 있기만 해도 보였다. **관리자 센터에 다시 로그인한 뒤 설정을 열면 보인다.**

⚠알려진 한계: FCM 토큰이 바뀐 관리자 기기는 새 토큰으로 새 레코드가 생긴다. 그때 관리자 확인이 안 되면(로그인 만료 + 기기 미등록)
`admin:false` 가 되어 「관리자만」에서 알림이 안 온다 — 관리자 로그인 뒤 앱을 다시 켜면 `admin:true` 로 올라간다.

### 19.6 API
- `GET /api/location-alert/exposure` — 헤더 `X-Admin-Device`(기기 FCM 토큰)·`X-Admin-Token`(선택) → `{ok, audience, display}`
- `GET /api/admin/location-alert/exposure` — `{ok, exposure, consents, targets}` (관리자 토큰 필수)
- `POST /api/admin/location-alert/exposure` `{exposure}` — 같은 모양으로 답한다. 모르는 값은 400.
- `POST /api/location-alert/consent` — 종전과 같다. `X-Admin-Token` 헤더가 유효하면 레코드에 `admin:true`.

### 19.7 검사
`local_server/scripts/test_location_alert_exposure.js`(verify_all SUITES 등록) — 저장소 기본값·깨진 파일(경고)·임시 파일 안 남음, 관리자 표시 유지·승격,
대상 거르기, 특보·태풍 발송 경로가 거른 대상을 쓰는지, 라우트(노출 판정 9가지·관리자 인증 401·400),
화면(숨긴 채 시작·못 물으면 숨김·늦게 온 옛 판정이 새 판정을 덮지 않음).

### 19.8 독립 검토 결과 (2026-11-19, 세 각도)
- A(옛 APK 호환)·C(노출 범위): 치명·높음 없음. 반영한 것 — 판정 응답 순번(늦게 온 옛 판정 버림), 깨진 파일 경고 + 원자적 저장,
  스크립트 쿼리 올림(`location_alert_ui.js`·`admin_location_status.js` — 서비스워커가 옛 JS 를 한 번 내주는 구간), 위 표 문구 정정.
- 알고 넘어간 것: 임의의 FCM 토큰을 `X-Admin-Device` 로 넣어 "그 토큰이 관리자 동의 기기인가"를 알아낼 수 있다(토큰이 긴 비밀값이라 낮음) ·
  동의 POST 의 `agreed` 에 문자열 `"false"` 를 넣으면 참으로 읽힌다(이번 변경 전부터 그랬다 — `!!agreed`).
- 검토자 말을 검산한 것: C 의 「숨겨진 기기도 앱을 켤 때마다 GPS 를 읽는다」는 **실행해 보니 틀렸다**(위 ⚠ — 코드만 읽고 내린 판정이었다).

## 20. 분할 전 도형을 쓰는 단말 — 서버가 옛 구역 이름 칸도 함께 보낸다 (2026-12-06)

### 20.1 사용자 확정 사항 (원문)
> 「서버에서 옛 이름도 함께 보내기: 앱 업데이트 없이 바로 됩니다. 다만 옛 구역이 둘로 나뉜 곳은 한쪽에만 특보가 있어도 옛 구역 전체에 알림이 갑니다(조금 넓게 알림)
> 진행하고, 나머지는 추후과제로 남겨두자」

(물은 것: (가) 서버에서 옛 이름도 함께 보내기 · (나) 앱 새 버전에 새 지도 넣기. 「나머지」 = (나)와 아래 20.4.)

### 20.2 무엇이 문제였나
- 안드로이드 앱 안에 든 구역 도형(`android/app/src/main/assets/warn_zones.geojson`)은 분할 전 44구역이다(`client/assets/warn_zones.geojson` 과 바이트까지 같다).
  먼바다 이름이 「제주도 남쪽 바깥먼바다」「서해중부안쪽먼바다」「서해중부바깥먼바다」다. `zone_split.design.md` 는 분할 때 이것을 「그대로다」로 적어 두었다(위치 알림이 관리자만 노출이라).
- 앱이 완전히 꺼진 상태의 위치 알림은 네이티브(`LocationAlertDecider`)가 이 도형으로 「내 구역 이름」을 정하고, 서버가 보낸 구역별 특보에서 그 **이름**을 찾는다(`lookupZone`).
  서버 스냅샷에는 새 이름(제주도남서쪽·남동쪽바깥먼바다, 서해중부북쪽·남쪽 안쪽·바깥먼바다)만 있어 「내 구역에 특보 없음(no-warning)」으로 끝났다.
- 확인한 방법: 같은 규칙의 자바스크립트 판정(`location_alert_runtime.decideAlert`)에 옛 도형과 새 이름 스냅샷을 넣어 실행 — 옛 두 도형 안의 위치에서 `no-warning` 이 나왔다
  (`test_location_dispatch_reliability` [6-b]). 자바 쪽은 코드를 읽었고 기기에서 재현하지는 않았다.
- 범위: 2026-12-06 운영 서버의 노출 범위는 **관리자만**이다(`GET /api/location-alert/exposure` → `audience: "admin"`). 지금 이 문제를 겪는 것은 관리자 기기뿐이다.
  앱이 켜져 있을 때의 자바스크립트 쪽은 서버의 새 도형(`/api/warn-zones`)을 받아 문제없다.

### 20.3 어떻게 고쳤나
- `location_alert_dispatch.withOldNames(snapshot)` — 보내기 직전, 새 구역 칸에서 옛 이름 칸을 만들어 덧붙인다(`config/zone_split.oldNamesOf`).
  - 옛 이름 칸 = 그 옛 구역에서 갈라진 새 구역들 가운데 **가장 높은 단계**의 칸. 한쪽에만 특보가 있어도 옛 구역 전체가 그 특보로 판정된다(사용자가 받아들인 「조금 넓게 알림」).
    단계가 같으면 **발효 중인 쪽**, 그것도 같으면 **발효 시각이 이른 쪽**이다(`_betterForOld` — 입력 순서와 무관). 처음에는 「같으면 먼저 나온 것」이었는데,
    한쪽이 이미 발효 중인데 옛 도형 단말이 「발효 예정」 문구를 받는 경우가 독립 검토에서 재현돼 고쳤다(20.6).
  - 예측 문구(`forecast`)는 옛 이름 칸에 싣지 않는다 — 두 구역 중 어느 쪽 예측인지 말할 수 없고, 데이터 크기를 덜 키우려고. 단말은 없으면 예측 줄을 생략한다.
  - 같은 이름 칸이 이미 있으면 건드리지 않는다(제주 전환 전에는 「제주도남쪽바깥먼바다」가 지금 구역이다).
- **보내는 데이터에만** 덧붙인다. 변화 감지 지문(`dispatchOnLatest`)과 발송 이력은 덧붙이기 전 스냅샷 그대로다 — 배포 직후 지문이 달라져 같은 상황을 한 번 더 보내는 일이 없다.
- 새 도형을 쓰는 단말(자바스크립트)에는 영향이 없다 — 단말은 도형 이름으로만 칸을 찾고(`zonesRaw[name] || normZones[canon(name)]`), 스냅샷의 칸을 따로 돌지 않는다. 새 도형에는 옛 이름이 없다.
- 크기: 전 구역(47)에 특보가 있고 예측 문구가 다 붙은 최악의 경우 옛 이름 칸 3개가 더하는 양은 147~285B 다(실측).
  **옛 이름 칸 때문에 4096B 한도를 넘게 되면 붙이지 않고 보낸다**(`dispatchWake` — 안 붙이면 안 넘는 때만. 없으면: 덧붙인 양이 한도를 넘겨 발송 전체가 실패하는 구간이 새로 생긴다 —
  검토자 실측: 특보 구역 33개일 때 4,039B → 4,192B). 안 붙여도 넘는 때는 종전대로 붙여서 그대로 보낸다(구역은 빼지 않는다 — 아래 20.4 의 기존 한도 문제).
- 이미 걸려 있는 특보는 다시 보내지 않는다(지문이 같다). 배포 뒤 **다음 상황 변화 때부터** 옛 이름 칸이 단말에 간다.

### 20.4 남긴 것 (추후과제 — 사용자 「나머지는 추후과제로 남겨두자」)
- **앱 새 버전에 새 도형 넣기**. 그때까지 옛 구역이 나뉜 곳은 넓게 알린다.
- **남해동부**: 옛 「남해동부 안쪽먼바다」 도형은 새 「남해동부중간먼바다」까지 덮는데, 이름이 새 안쪽 구역과 같아 덧붙일 옛 이름이 없다.
  옛 도형으로 중간 구역에 있는 단말은 **안쪽 구역의 특보**로 판정된다(중간에만 특보가 있으면 못 받는다). 새 도형을 넣어야 풀린다.
  - **크기(독립 검토 2026-12-06, 0.02° 격자 표본으로 다시 잼)**: 옛 「남해동부 안쪽먼바다」 도형 넓이의 **87.4% 가 새 중간 구역**이고 새 안쪽 구역은 12.4% 다 — 옛 도형 안 단말은 대부분 중간 구역에 있다.
    처음 적을 때는 「중간 구역까지 덮는다」고만 써서 작아 보였다. 남해동부 바깥먼바다는 넓이가 그대로다(1.0).
  - **안내 문구도 틀린다**: 「최근접 특보 미발표 해역」이 옛 안쪽 도형을 통째로 한 구역으로 본다. 바깥·중간이 둘 다 경보일 때 옛 바깥 도형 안 표본 719점 중 191점이
    「남해동부 안쪽먼바다」를 미발표 해역으로 안내했다(그 도형 대부분은 경보 중인 중간 구역이다 — 자바스크립트 판정으로 잰 값, 자바는 같은 규칙을 코드로 읽음).
  - 서버만으로는 못 고친다 — 옛 이름이 새 안쪽 구역 이름과 같아, 안쪽 칸에 중간 단계를 섞으면 새 도형을 쓰는 단말이 틀어진다.
- **4096B 한도(이번 변경 전부터)**: 전 구역 특보 + 예측 문구가 다 붙은 경우를 만들어 재 보니 지금도 5,877~8,039B 로 한도를 넘는다(옛 이름 칸 없이).
  코드는 「넘어도 구역은 빼지 않고 로그로만 알린다」로 돼 있고, FCM 이 한도를 세는 정확한 방식은 확인하지 않았다(코드 주석 그대로). 실제로 그만큼 큰 발송이 있었는지는 보지 못했다.
- **상시 검사에 없는 위치 알림 검사 9종**: `test_location_alert_`{`background`·`core`·`fresh_fix`·`last_wake`·`resync`·`runtime`·`server`·`ui`·`zonematch`} 는 `verify_all.sh` 에 등록돼 있지 않다.
  그중 `zonematch`(도형 이름 44개가 표준 구역 이름과 맞는가)는 2026-11-28 개편 뒤로 실패 중이다(서해중부안쪽·바깥 2건 — 이번 변경과 무관하게 본선에서도 실패함을 실행으로 확인).
  같은 보호를 등록된 검사에 넣었다 — `test_location_dispatch_reliability` [6-b] 「기기 안 도형 이름 44개 전부가 보내는 데이터에 있다」.

### 20.5 검사
`test_location_dispatch_reliability` [6-b] — 옛 이름 칸의 단계 고르기 · 예측 문구 없음 · 받은 스냅샷 불변 · 덧붙일 것 없으면 그대로 · 기기 안 도형과 같은 파일인지 ·
★옛 도형 안 단말이 종전 데이터로는 `no-warning`, 새 데이터로는 알림 · 도형 이름 44개 전수 · 실제 발송 길(보내는 데이터에만) · 제주 전환 전 ·
대표 고르기(높은 단계가 먼저/나중·동점·둘 다 예정·모르는 단계 — 입력 순서를 뒤집어 둘 다) · 크기 한도(경계·여유·이미 초과). 61 PASS.
고치기 전 발송 코드로는 옛 이름 칸 검사가 실패한다. 대표 고르기·크기 한도 검사도 그 규칙을 되돌리면 4건이 실패한다.

### 20.6 독립 검토 (2026-12-06)
다른 에이전트가 따로 읽고 돌려 본 결과. 지적은 직접 재현한 뒤 고쳤다.
- **문제없음으로 확인된 것**: 기기 안 도형 이름 44개가 제주 전환 켬·끔 모두에서 보내는 데이터에서 찾아진다 · 자바(`LocationAlertDecider`·`LocationAlertCore`·`LocationAlertMessagingService`)는 줄 단위로 읽었고
  없는 칸(`forecast`·`warnType`·`event`·`efTime`)에 기본값이 있어 예외가 없다(**자바는 실행하지 못했다** — 이 환경에 `org.json` 이 없다) · 자바스크립트 단말은 이름으로만 칸을 찾는다 ·
  지문·이력에는 옛 이름이 안 들어간다 · `null`·빈 입력에 예외 없음.
- **고친 것**: ① 단계가 같을 때 「발효 예정」이 「발효 중」을 이길 수 있던 것(위 20.3) ② 검사가 대표 고르기를 약하게 지키던 것(「항상 마지막 것」으로 바꿔도 통과했다 → 순서를 뒤집어 둘 다 본다)
  ③ 덧붙인 양 때문에 한도를 새로 넘는 구간(위 20.3 크기).
- **적어만 둔 것**: 남해동부의 크기와 안내 문구 오류(위 20.4) · 발송 로그의 「구역 N개」는 덧붙이기 전 구역 수이고 바이트는 덧붙인 뒤 크기다(로그 표시만 다르다).


## 21. 특보 변화 때 나가던 자동 발송을 끈다 — 스위치 (2026-12-14)

> 사용자 원문: *"위치 알림 발송 실패. 이거 발송이 되지 않도록 해줘. 지금 사용하지 않고 있는 기능이야."*

- **무엇이 문제였나**(사용자가 붙인 2026-12-14 운영 로그): 보내는 데이터가 4,932B 로 FCM 한도 4,096B 를 넘고 대상 9대가 모두 실패했다.
  성공이 0이면 지문을 저장하지 않으므로(§18) 같은 발송을 1분마다 다시 시도했다.
- **바꾼 것**: `services/location_alert_dispatch.js` `dispatchOnLatest` 맨 앞에 스위치 하나. 서버 환경값 `LOCATION_ALERT_DISPATCH` 가
  `on` 이 아니면 `{ sent: 0, reason: 'disabled' }` 만 돌려주고 끝난다 — 보내지 않고, 지문·이력·로그도 남기지 않는다. **기본은 꺼짐.**
- **다시 켜는 법**: `fly secrets set LOCATION_ALERT_DISPATCH=on -a seagnal-server` (끄기: `fly secrets unset LOCATION_ALERT_DISPATCH -a seagnal-server`). 코드는 지우지 않았다.
- **건드리지 않은 것**: 특보 푸시(`push_sender`) · 태풍 반경 신호(`typhoon_radius_dispatch`) · 관리자 시연 발송(`POST /api/location-alert/demo` 는
  `dispatchWake` 를 직접 부르므로 그대로 된다) · 설정 카드와 동의 기록 · 노출 범위(§19).
- **남은 것**: 4,096B 초과 자체는 고치지 않았다 — 다시 켜기 전에 먼저 풀어야 한다.
- **검사**: `scripts/test_location_dispatch_reliability.js` [3] — 환경값 없음 → 보내지 않음·흔적 없음, `on` → 다시 보냄.
