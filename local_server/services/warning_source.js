'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/warning_source.js
 * 역할  : 해상 특보(화면·푸시)의 기준 자료 — **통보문(방재기상플랫폼)으로 고정**이다. 바꿀 수 없다.
 *         종전에는 'mmis'(해양기상정보포털) ↔ 'bulletin'(통보문)을 관리자 화면에서 바꾸는 스위치였고, 설정 파일이 없거나 깨지면 'mmis' 였다.
 * 사용자 확정(원문):
 *   2026-11-30 「지금부터는 우리가 통보문 방식으로 전환을 하고자 해 … MMIS 정보가 아니라 통보문 기준으로 푸시 알림이 나가도록」
 *   2027-01-02 「더이상 mmis 수집은 하지않을거야 … 통보문 기준 수집방식에는 절대 영향을 미치면 안돼」 · 「Mmis되돌리기 없앨거야」
 * 고정한 까닭: 기준이 'mmis' 로 읽히면 통보문 실행기(bulletin_live)는 화면도 푸시도 내지 않는데 스케줄러는 그 회차를 「정상」으로 보고했다.
 *   MMIS 수집을 끈 뒤에 그렇게 되면(설정 파일이 지워짐·깨짐·되돌리기 버튼) 아무도 특보를 알리지 않는데 조용하다 — 설계 services/bulletin_live.design.md §13.2 A1.
 *   그래서 저장 파일(data/warning_source.json)은 더 읽지 않는다 — 운영 볼륨에 남아 있어도 아무 영향이 없다.
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 저장          : 없음
 *  - 서버 API      : 없음
 *  - 나를 쓰는 곳  : services/bulletin_live · services/bulletin_escalation_push · services/bulletin_admin_decide · routes/weather.js · services/watchdog_link ·
 *                   marine_warning_crawler.run(늘 그림자) · services/bulletin_compare — 걷어내기 4단계에서 이 파일과 함께 이 물음들도 지운다(§13)
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */

/** 지금 기준. 예: get() → { source:'bulletin' } @returns {{source:'bulletin'}} [연계] ← services/bulletin_live.status · services/watchdog_link */
const get = () => ({ source: 'bulletin' });

/** 통보문 기준인가 — 늘 참. 예: isBulletin() → true @returns {boolean} [연계] ← 위 「나를 쓰는 곳」 */
const isBulletin = () => true;

module.exports = { get, isBulletin };
