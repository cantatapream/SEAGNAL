/**
 * ============================================================================
 * 파일명: js/assistant_deeplink.js
 * 역할: 알림을 눌러 들어온 주소(?assistant=ocean&layer=…)를 읽어 해양종합정보 화면의
 *       해당 레이어(태풍 등)를 켜진 상태로 열어 준다.
 *       ※ AI 비서 기능은 2026-12-07 삭제됐다. 이 파일은 태풍 푸시·위치 기반 태풍 알림이 쓰므로 남긴다.
 *         주소의 assistant 라는 이름은 이미 깔린 앱이 만들어 보내므로 바꾸지 않는다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : js/forecast/alerts/marine.js (switchMainTab),
 *                    js/ocean-map/map/ocean_overlay.js, js/ocean-map/observation/ocean_buoy.js,
 *                    js/typhoon/ocean_typhoon.js (window.OceanTyphoon),
 *                    js/ocean-map/cctv/ocean_cctv.js, js/core/config.js (showBuoyLocationOnMap)
 *  - 서버 API      : 없음 (URL 쿼리 파라미터만 소비)
 *  - 마크업        : index2.html #ocean-map-section, .ocean-overlay-btn[data-layer],
 *                    #ocean-buoy-toggle-btn, #ocean-typhoon-toggle-btn, #ocean-cctv-toggle-btn
 *  - 나를 쓰는 곳  : index2 로드 시 URL 파라미터 감지해 자가 실행 · js/push/push_open.js(앱이 켜져 있을 때 알림 누름 → window.SeagnalAssistantDeeplink.run)
 *                    이 주소를 만드는 곳 — 서버 services/typhoon_message.js · routes/push.js(/api/push-typhoon) ·
 *                    안드로이드 locationalert/TyphoonRadiusDecider.java
 * ============================================================================
 *
 * [동작]
 *   태풍 알림을 누르면(예전에는 AI 비서 페이지의 바로가기도) 메인 앱이 이 주소로 열린다:
 *     /?assistant=ocean&layer=<current|wind|wave|buoy|typhoon|cctv>[&buoy=<id>]
 *   이 스크립트가 index2 로드 시 그 파라미터를 읽어, 해양종합정보 탭을 열고
 *   해당 레이어 버튼을 활성화한다. 처리 후 URL 파라미터는 깨끗이 제거.
 *
 * [안전성 — 프로덕션 메인 앱에 얹는 추가 코드라 매우 방어적으로 작성]
 *   - index2 페이지에서만 동작 (window.__SEAGNAL_PAGE === 'index2').
 *   - assistant 파라미터가 없으면 즉시 종료 (기존 동작 영향 0).
 *   - 필요한 전역 함수/버튼이 준비될 때까지 폴링, 끝내 없으면 조용히 종료.
 *   - 이미 켜져 있는 토글 레이어는 다시 클릭(=끄기)하지 않는다.
 *   - 모든 단계 try/catch.
 *
 * [연계]
 *   - js/marine.js → window.switchMainTab('ocean-map-section')
 *   - js/ocean_overlay.js → .ocean-overlay-btn[data-layer="current|wind|wave"]
 *   - js/ocean_buoy.js → #ocean-buoy-toggle-btn
 *   - js/ocean_typhoon.js → #ocean-typhoon-toggle-btn
 *   - js/ocean_cctv.js → #ocean-cctv-toggle-btn
 *   - js/config.js → window.showBuoyLocationOnMap(buoyId)
 * ============================================================================
 */
(function () {
  'use strict';
  if (window.__SEAGNAL_PAGE !== 'index2') return;

  /**
   * 지금 주소(?assistant=…)를 읽어 그 화면을 연다. 페이지가 열릴 때 한 번 돌고,
   * 앱이 켜져 있을 때 알림을 누르면 js/push/push_open.js 가 주소만 바꾼 뒤 다시 부른다(2026-12-13 — 다시 불러오기 없이).
   * 예: 주소가 /?assistant=ocean&layer=typhoon 이면 해양지도를 열고 태풍 버튼을 켠다. assistant 가 없으면 아무것도 안 한다.
   * [연계] ← 아래 자가 실행 · window.SeagnalAssistantDeeplink.run(js/push/push_open.js)
   */
  function start() {
  var params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
  var aMode = params.get('assistant');           // 'ocean' | 'tab' | 'tide'
  if (aMode !== 'ocean' && aMode !== 'tab' && aMode !== 'tide') return;

  var layer = params.get('layer') || '';
  var buoyId = params.get('buoy') || '';
  var target = params.get('target') || '';
  // [태풍 시연 전용] 테스트 푸시는 실제 통보문 식별자(연도/호수/코드)를 함께 실어 보낸다.
  //   → 실데이터 그대로 로드(라벨·정보·이미지·지도 이동), 버튼 비활성이어도 강제 활성화.
  var demoTphn = params.get('demoTphn') === '1';
  var dtYear = params.get('dtYear') || '';
  var dtSeq = params.get('dtSeq') || '';
  var dtCode = params.get('dtCode') || '';
  var dtGuide = params.get('dtGuide') || '';  // '1' 이면 탭 시 행동요령(2탭) 팝업 자동 표출(위치기반 반경 시연)
  var lat = parseFloat(params.get('lat'));
  var lon = parseFloat(params.get('lon'));
  var label = params.get('label') || '';

  // 탭 이동 허용 섹션 화이트리스트 (방어적 — 임의 값으로 switchMainTab 호출 방지)
  var ALLOWED_TABS = {
    'weather-alert-section': 1, 'typhoon-section': 1,
    'marine-chart-section': 1, 'ocean-map-section': 1, 'fishing-section': 1,
    'surfing-section': 1, 'promo-section': 1
  };

  // data-layer 오버레이 레이어(라디오식) / 토글 버튼 구분
  var OVERLAY_LAYERS = { current: 1, wind: 1, wave: 1 };
  var TOGGLE_BTN_IDS = {
    buoy: 'ocean-buoy-toggle-btn',
    typhoon: 'ocean-typhoon-toggle-btn',
    cctv: 'ocean-cctv-toggle-btn'
  };

  function cleanUrl() {
    try {
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (e) { /* history 를 못 쓰는 환경(파일 열기·오래된 웹뷰)이면 던진다 — 주소만 안 지워진다 */ }
  }

  // 준비될 때까지 폴링 (최대 ~12초). ready() 가 true 가 되면 done() 1회 호출.
  function waitFor(ready, done, timeoutMs) {
    var waited = 0, step = 200, limit = timeoutMs || 12000;
    (function tick() {
      var ok = false;
      try { ok = !!ready(); } catch (e) { ok = false; }
      if (ok) { try { done(); } catch (e) { /* 기다리던 것이 준비됐을 때 부르는 콜백이다 — 저쪽에서 던져도 기다림 고리는 여기서 끝낸다 */ } return; }
      waited += step;
      if (waited >= limit) return; // 끝내 준비 안 되면 조용히 포기
      setTimeout(tick, step);
    })();
  }

  function activateOverlay(name) {
    var btn = document.querySelector('.ocean-overlay-btn[data-layer="' + name + '"]');
    if (!btn) return;
    // 이미 활성(active)이면 클릭 시 꺼질 수 있으므로 비활성일 때만 클릭
    if (!btn.classList.contains('active')) btn.click();
  }

  function activateToggle(id) {
    var btn = document.getElementById(id);
    if (!btn) return;
    if (!btn.classList.contains('active')) btn.click();
  }

  function run() {
    try {
      // 탭 이동(특보/태풍/해구/일기도/기상예보 등)
      if (aMode === 'tab') {
        if (ALLOWED_TABS[target] && typeof window.switchMainTab === 'function') {
          window.switchMainTab(target);
        }
        cleanUrl();
        return;
      }

      // 물때: 해양종합정보를 열고, 지정 해점(lat/lon)에서 조석 바텀시트를 올린다.
      if (aMode === 'tide') {
        if (!isFinite(lat) || !isFinite(lon)) { cleanUrl(); return; }
        if (typeof window.switchMainTab === 'function') window.switchMainTab('ocean-map-section');
        // 지도/시트 초기화 여유를 두고 바텀시트 호출 (함수가 준비될 때까지 잠깐 폴링)
        waitFor(function () { return typeof window.showOceanBottomSheet === 'function'; }, function () {
          setTimeout(function () {
            try { window.showOceanBottomSheet(lat, lon, label ? { name: label } : undefined); } catch (e) { /* 바닥 시트가 그새 다른 화면으로 바뀌었으면 던진다 — 딥링크는 여기까지가 할 일이다 */ }
            cleanUrl();
          }, 600);
        }, 8000);
        return;
      }

      // 특정 부이: 전체 시퀀스를 처리하는 전역 함수가 있으면 그것을 사용
      if (layer === 'buoy' && buoyId && typeof window.showBuoyLocationOnMap === 'function') {
        window.showBuoyLocationOnMap(buoyId);
        cleanUrl();
        return;
      }

      // 해양종합정보 탭 열기
      if (typeof window.switchMainTab === 'function') {
        window.switchMainTab('ocean-map-section');
      }

      // 탭/지도 초기화 여유를 둔 뒤 레이어 활성화
      setTimeout(function () {
        try {
          if (layer === 'typhoon' && demoTphn && dtCode) {
            // [위치기반 태풍 반경 알림 탭] 알림에 실린 실제 통보문(연도/호수/코드)을 강제 활성화
            //   표출 + 지도 이동 (버튼 비활성이어도 동작). dtGuide=1 이면 행동요령(2탭) 팝업 자동 표출.
            waitFor(function () { return window.OceanTyphoon && typeof window.OceanTyphoon.demoFocus === 'function'; }, function () {
              window.OceanTyphoon.demoFocus({ year: dtYear, seq: dtSeq, code: dtCode, openGuide: (dtGuide === '1') });
              cleanUrl();
            }, 8000);
            return; // demoFocus 경로는 자체적으로 cleanUrl 호출
          } else if (OVERLAY_LAYERS[layer]) {
            activateOverlay(layer);
          } else if (TOGGLE_BTN_IDS[layer]) {
            activateToggle(TOGGLE_BTN_IDS[layer]);
          }
        } catch (e) { /* 딥링크가 가리킨 층·버튼이 이 빌드에 없으면 던진다 — 아래 cleanUrl 은 반드시 돈다 */ }
        cleanUrl();
      }, 450);
    } catch (e) { cleanUrl(); }
  }

  // 앱이 충분히 로드되어 진입 함수/버튼이 준비되면 실행
  function appReady() {
    return typeof window.switchMainTab === 'function' &&
      document.getElementById('ocean-map-section') !== null;
  }

  waitFor(appReady, run);
  }

  window.SeagnalAssistantDeeplink = { run: start };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    start();
  } else {
    window.addEventListener('DOMContentLoaded', start);
  }
})();
