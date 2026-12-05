'use strict';
// ============================================================================
// [§7.7.23] bulletin_cancel_scanner 단위 테스트 — node scripts/test_bulletin_cancel_scanner.js
//   네트워크 없이 파싱·매칭만 검증 (합성 KMA 문구 + 인라인 HTML).
// ============================================================================
require('../config/zone_split')._forceForTest(false);   // 2026-11-26 구역 분할 전 기준으로 고정 — 이 검사는 옛 이름(제주도남쪽바깥먼바다)을 쓴다. 전환 뒤 동작은 test_zone_split 이 본다(시각 의존 금지)
const sc = require('../services/bulletin_cancel_scanner');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; } else { fail++; console.log('❌ FAIL:', name); } };
const P = s => sc.parseCancelPhrases('참고사항 o ' + s);

// ── V3 10변형 대표 (5년 6,200건 조사 계보) ─────────────────────────────────
const V3S = [
    '동해남부먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다',                      // 기본형(의/낮아져/합니다)
    '남해서부동쪽먼바다에 풍랑특보는 발표 가능성이 적어져 풍랑예비특보를 해제하나, 내일까지 바람이 강하겠습니다', // 에/예비생략/적어져/종결반복/하나
    '흑산도.홍도의 풍랑 예비특보는 발표 가능성이 낮아 해제합니다',                          // 낮아(-져 생략)
    '제주도남쪽바깥먼바다의 태풍 예비특보는 발효 가능성이 적어져 해제 합니다',                // 태풍/발효 오기/공백 삽입
    '울릉도.독도의 풍랑 예비특보는 발표 가능성이 낮아져 해제하였으나, 너울이 유입되겠습니다',   // 하였으나
    '동해중부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하며, 동해남부앞바다는 유지됩니다' // 하며
];
for (const s of V3S) ok('V3: ' + s.slice(0, 16), P(s).length === 1);

// ── V4 괄호형 (보수적 신설) ────────────────────────────────────────────────
const v4 = P('제주도동부앞바다의 풍랑 예비특보(북동연안바다, 우도연안바다)는 발표 가능성이 낮아져 해제합니다');
ok('V4 괄호 자식 캡처', v4.length === 1 && v4[0].parenChildren.join(',') === '북동연안바다,우도연안바다');
const v4sp = P('제주도동부앞바다의 풍랑 예비특보 (북동연안바다)는 발표 가능성이 낮아져 해제합니다');
ok('V4 공백+괄호 허용', v4sp.length === 1 && v4sp[0].parenChildren[0] === '북동연안바다');
const v4date = P('남해동부안쪽먼바다의 풍랑 예비특보(11일 05시 발표)는 발표 가능성이 낮아져 해제합니다');
ok('V4 비해역 괄호는 토큰 제외(부모 대표 폴백 보존)', v4date.length === 1 && v4date[0].parenChildren.length === 0);

// ── [아카이브 실물 2026-04-04] 도서명 마침표 + 복합 주어 (풍랑특보와 …강풍특보는) ──
const vDot = P('오늘(4일) 오후로 예고되었던 동해중부안쪽먼바다의 풍랑특보와 울릉도.독도의 강풍특보는 발표가능성이 낮아져 해제합니다');
ok('도서명 마침표 복합 주어 매치(풍랑)', vDot.length === 1 && vDot[0].wrnTp === '풍랑');
ok('해당 해역 매칭', sc.matchesZone(vDot[0], '동해중부안쪽먼바다'));

// ── 오탐 방어 ──────────────────────────────────────────────────────────────
ok('오탐: 해제예고 연장(실물 문구)', P('(1) 남해동부바깥먼바다의 풍랑 특보 해제 시점을 당초 13일 새벽에서 15일 오후로 연장하여 발표합니다').length === 0);
ok('오탐: 가능성 접두 없음', P('남해동부안쪽먼바다의 풍랑 예비특보는 해제 예고: 15일 늦은 오후').length === 0);
ok('오탐: 육상 종류', P('한편, 호우예비특보는 해제하나 비가 오겠습니다').length === 0);

// ── [적대검증 3] ReDoS 상한 — 장문 skip + 수행시간 ────────────────────────
const long = '남해동부의 바다에 ' + '어제와 오늘의 해상 상황에 관한 안내와 '.repeat(200) + ' 풍랑 특보 관련 안내';
const t0 = Date.now();
ok('장문(>500자) skip', sc.parseCancelPhrases('참고사항 ' + long).length === 0);
ok('장문 처리 100ms 미만', Date.now() - t0 < 100);
const foot = sc._refSection('앞내용 참고사항 o 본문입니다. 관련 페이지 링크 개인정보처리방침 아주긴꼬리'.padEnd(9000, '꼬'));
ok('참고사항 footer 절단', foot.indexOf('관련 페이지 링크') === -1 && foot.length <= 4000);

// ── 매칭 4단 ──────────────────────────────────────────────────────────────
const rel = v4[0];
ok('1순위 괄호 자식명', sc.matchesChild(rel, '제주도동부앞바다', '북동연안바다'));
ok('1순위 타 자식 비매치', !sc.matchesChild(rel, '제주도서부앞바다', '북서연안바다'));
ok('1순위 괄호 있으면 미지목 자식 비대표', !sc.matchesChild(rel, '제주도동부앞바다', '남동연안바다'));
const relFull = P('제주도북부앞바다중연안바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('0순위 자식 정식명 직접', sc.matchesChild(relFull, '제주도북부앞바다', '제주도북부앞바다중연안바다'));
ok('[적대검증 4] 자식 정식명이 부모를 오확정하지 않음', !sc.matchesZone(relFull, '제주도북부앞바다'));
const relP = P('강원남부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('2순위 부모명', sc.matchesZone(relP, '강원남부앞바다'));
ok('2순위 부모명→자식 대표', sc.matchesChild(relP, '강원남부앞바다', '강원남부앞바다중연안바다'));
ok('2순위 타 부모 비매치', !sc.matchesZone(relP, '강원북부앞바다'));
const relU = P('동해중부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('3순위 묶음명→강원 3해역', sc.matchesZone(relU, '강원남부앞바다') && sc.matchesZone(relU, '강원북부앞바다') && sc.matchesZone(relU, '강원중부앞바다'));
ok('3순위 비대상 해역 비매치', !sc.matchesZone(relU, '제주도동부앞바다'));
const relJ = P('제주도전해상의 풍랑 예비특보는 발표 가능성이 적어져 해제합니다')[0];
ok('3순위 전해상→제주 먼바다', sc.matchesZone(relJ, '제주도남쪽바깥먼바다'));

// ── [강원청 서식 실측 2026-07-12] 묶음명(개별 부모) 괄호형 — 괄호가 권위, 묶음 확장 금지 ──
const relG = P('동해중부앞바다(강원북부앞바다, 강원중부앞바다)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('괄호 나열 부모는 매치', sc.matchesZone(relG, '강원북부앞바다') && sc.matchesZone(relG, '강원중부앞바다'));
ok('괄호에 없는 부모는 묶음 확장 금지', !sc.matchesZone(relG, '강원남부앞바다'));
// [3차 검증 보정] 해역 나열이 아닌 괄호(시각·요약·제외 단서)는 확장을 막지 않는다
const relT = P('동해중부앞바다(12일 05시 발표)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('비해역 괄호(시각)는 묶음 확장 유지', sc.matchesZone(relT, '강원남부앞바다') && sc.matchesZone(relT, '강원북부앞바다'));
const relE2 = P('동해중부앞바다(먼바다 제외)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('제외 단서 괄호는 확장 유지(앞바다 3해역)', sc.matchesZone(relE2, '강원남부앞바다'));

// ── [4차 레드팀 1-A/1-B/1-C] 취소 절 한정 + 과거 회고 차단 ─────────────────
const relKeep = P('동해남부남쪽바깥먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나 남해동부안쪽먼바다는 풍랑 예비특보를 유지합니다')[0];
ok('1-A 취소 절 해역은 매치', sc.matchesZone(relKeep, '동해남부남쪽바깥먼바다'));
ok('1-A 유지 절 해역은 비매치', !sc.matchesZone(relKeep, '남해동부안쪽먼바다'));
const relEff = P('부산앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나 남해동부먼바다에는 풍랑주의보가 발효 중입니다')[0];
ok('1-B 부가 절 묶음명 비확장', !sc.matchesZone(relEff, '남해동부안쪽먼바다') && !sc.matchesZone(relEff, '남해동부바깥먼바다'));
ok('1-C 과거 회고 비매치', P('지난 10일 남해동부안쪽먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하였으나 다시 발효되었습니다').length === 0);
ok('정당 하였으나(현재형)는 매치 유지', P('울릉도.독도의 풍랑 예비특보는 발표 가능성이 낮아져 해제하였으나, 너울이 유입되겠습니다').length === 1);

// ── [5차 전수열거] 재발효 회고 + 교차문장 유지 선언 ─────────────────────────
ok('재발효 회고 비매치', P('남해동부안쪽먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하였으나 다시 발표되었습니다').length === 0);
ok('미래 재발표 안내는 정당 매치 유지(대구 실물형)', P('경북남부앞바다(평수구역)의 풍랑예비특보는 발표 가능성이 낮아져 해제하나, 오후에 동풍이 강해지면서 풍랑특보가 발표될 가능성이 있으니 유의 바랍니다').length === 1);
const relCross = sc.parseCancelPhrases('참고사항 o 남해동부먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다. 한편 남해동부안쪽먼바다는 풍랑 예비특보를 유지합니다')[0];
ok('교차문장 유지: 유지 선언 해역은 묶음 확장에서도 제외', !sc.matchesZone(relCross, '남해동부안쪽먼바다'));
ok('교차문장 유지: 유지 아닌 멤버는 매치', sc.matchesZone(relCross, '남해동부바깥먼바다'));

// ── [실물 2026-07-14 제07-17호] 0.5순위 "묶음명 중 단축자식명" — 전남 평수 7해역 누락 보강 ──
const rel714 = P('당초 오늘(14일) 오전으로 예정되었던 서해남부앞바다 중 평수구역과 남해서부앞바다 중 평수구역의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나, 오후에 풍랑특보가 발표될 가능성이 있으니 앞으로 발표되는 기상정보를 참고하시기 바랍니다');
ok('0.5순위: 실물 문구 발견', rel714.length === 1 && rel714[0].wrnTp === '풍랑');
const r714 = rel714[0];
ok('0.5순위: 묶음명 중 평수구역 → 자식 확정(서해남부권)', sc.matchesChild(r714, '전남북부서해앞바다', '전남북부서해앞바다중평수구역')
    && sc.matchesChild(r714, '전남남부서해앞바다', '전남남부서해앞바다중평수구역'));
ok('0.5순위: 단축명 포함 변형(먼/앞평수구역)도 확정', sc.matchesChild(r714, '전남중부서해앞바다', '전남중부서해앞바다중먼평수구역')
    && sc.matchesChild(r714, '전남중부서해앞바다', '전남중부서해앞바다중앞평수구역'));
ok('0.5순위: 남해서부권 자식 확정', sc.matchesChild(r714, '전남동부남해앞바다', '전남동부남해앞바다중서부평수구역')
    && sc.matchesChild(r714, '전남서부남해앞바다', '전남서부남해앞바다중평수구역'));
ok('0.5순위: 부모·묶음은 비확정(중 가드 유지 — 부모는 주의보로 발표된 실물)', !sc.matchesZone(r714, '서해남부앞바다')
    && !sc.matchesZone(r714, '남해서부앞바다') && !sc.matchesZone(r714, '전남북부서해앞바다'));
ok('0.5순위: 단축명 불일치 자식 비확정', !sc.matchesChild(r714, '전남북부서해앞바다', '전남북부서해앞바다중연안바다'));
ok('0.5순위: 타 그룹 자식 비확정', !sc.matchesChild(r714, '제주도동부앞바다', '북동연안바다'));
const rel714ex = P('전남북부서해앞바다 중 평수구역을 제외한 전남 해상의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다');
ok('0.5순위: "중 평수구역을 제외" 문맥은 비확정(을 조사 가드)', rel714ex.length === 1
    && !sc.matchesChild(rel714ex[0], '전남북부서해앞바다', '전남북부서해앞바다중평수구역'));

// ── [실물 2026-07-14 제07-45호] 해당구역 절 제외 단서 → 자식 취소 긍정 근거 ──
const bull714 = '발효시각 (3) 풍랑주의보 발표 : 2026년 07월 15일 00시 00분 해당구역 (2) 풍랑주의보 발표 : 동해남부앞바다(경북북부앞바다) (3) 풍랑주의보 발표 : 동해남부앞바다(경북남부앞바다) o 경북남부앞바다(평수구역 제외) 내용 (3) 풍랑주의보 발표 o 해제 예고: 15일 늦은 오후(15시~18시)';
const excs = sc.parseExclusions(bull714);
ok('제외 단서 파싱(실물)', excs.length === 1 && excs[0].parent === '경북남부앞바다' && excs[0].excluded.join(',') === '평수구역' && excs[0].tp === '풍랑');
ok('제외 단서 → 평수구역 자식 확정', sc.matchesChildExclusion(excs[0], '경북남부앞바다', '경북남부앞바다중평수구역'));
ok('제외 단서: 연안바다 자식은 비확정', !sc.matchesChildExclusion(excs[0], '경북남부앞바다', '경북남부앞바다중연안바다'));
ok('제외 단서: 타 부모 비확정', !sc.matchesChildExclusion(excs[0], '경북북부앞바다', '경북북부앞바다중평수구역'));
ok('비해역 괄호 제외("시각 제외") 무시', sc.parseExclusions('동해남부앞바다(15일 09시 제외)').length === 0);
ok('괄호 없는 "를 제외한"은 제외 단서 아님', sc.parseExclusions('거제시동부앞바다를 제외한 남해동부앞바다의 풍랑 예비특보').length === 0);
const excMulti = sc.parseExclusions('풍랑주의보 발표 : 부산앞바다(동부평수구역, 서부평수구역 제외)');
ok('복수 제외 토큰', excMulti.length === 1 && excMulti[0].excluded.length === 2 && sc.matchesChildExclusion(excMulti[0], '부산앞바다', '부산앞바다중동부평수구역'));

// ── [적대검증 2] 제외 단서 부정 처리 ───────────────────────────────────────
const relEx = P('거제시동부앞바다를 제외한 남해동부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('제외된 해역 비매치', !sc.matchesZone(relEx, '거제시동부앞바다'));
ok('제외 아닌 해역(묶음 번역)은 매치', sc.matchesZone(relEx, '부산앞바다'));
ok('긍정 언급이 별도로 있으면 매치 유지', sc.matchesZone(P('부산앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0], '부산앞바다'));

// ── [실물 2026-07-14 제주 제07-33·36·44호] 지정 단서(c3) — "부모( 남는 자식만 )" ──
const bullJeju36 = '제07-36호 풍랑주의보 발표 발효시각 (1) 풍랑주의보 발표 : 2026년 07월 11일 18시 00분 해당구역 (1) 풍랑주의보 발표 : 제주도동부앞바다( 북동연안바다 ), 제주도서부앞바다( 북서연안바다 ) 내용 (1) 풍랑주의보 발표 o 해제 예고: 15일 오전(09시~12시)';
const desg = sc.parseDesignations(bullJeju36);
ok('지정 단서 파싱(발표 문맥, 2건·공백 괄호)', desg.length === 2 && desg[0].parent === '제주도동부앞바다'
    && desg[0].listed.join(',') === '북동연안바다' && desg[0].tp === '풍랑' && desg[1].parent === '제주도서부앞바다');
ok('지정 단서 → 나열에서 빠진 자식 확정(남동·우도)', sc.matchesChildDesignation(desg[0], '제주도동부앞바다', '제주도동부앞바다중남동연안바다')
    && sc.matchesChildDesignation(desg[0], '제주도동부앞바다', '제주도동부앞바다중우도연안바다'));
ok('지정 단서: 나열된 자식은 비확정(북동)', !sc.matchesChildDesignation(desg[0], '제주도동부앞바다', '제주도동부앞바다중북동연안바다'));
ok('지정 단서: 타 부모 비확정', !sc.matchesChildDesignation(desg[0], '제주도서부앞바다', '제주도서부앞바다중차귀도연안바다'));
const bullJeju44 = '제07-44호 풍랑주의보 해제 발효시각 (1) 풍랑주의보 해제 : 2026년 07월 13일 05시 00분 해당구역 (1) 풍랑주의보 해제 : 제주도동부앞바다( 북동연안바다 ), 제주도서부앞바다( 북서연안바다 )';
ok('해제 문맥 지정형 비수집(07-44호 실물 — 해제의 부재는 유지)', sc.parseDesignations(bullJeju44).length === 0);
ok('취소 문맥 지정형 비수집', sc.parseDesignations('풍랑 예비특보 취소 : 제주도동부앞바다( 북동연안바다 )').length === 0);
ok('시각 괄호 비수집', sc.parseDesignations('풍랑주의보 발표 : 동해남부앞바다(15일 09시~12시)').length === 0);
ok('제외 괄호는 지정 아님((c2) 소관)', sc.parseDesignations('풍랑주의보 발표 : 경북남부앞바다(평수구역 제외)').length === 0);
ok('포함 병기 괄호는 지정 아님', sc.parseDesignations('풍랑주의보 발표 : 울산앞바다(연안바다 포함)').length === 0);
ok('동작어 없는 문맥 비수집(발효 중 회고 등)', sc.parseDesignations('현재 제주도동부앞바다( 북동연안바다 )에 풍랑주의보 발효 중').length === 0);
const desgGrp = sc.parseDesignations('(2) 풍랑주의보 발표 : 동해남부앞바다(경북북부앞바다)');
ok('묶음명 지정(부모 나열)은 실해역 부모 불일치로 불활성', desgGrp.length === 1
    && !sc.matchesChildDesignation(desgGrp[0], '경북북부앞바다', '경북북부앞바다중평수구역')
    && !sc.matchesChildDesignation(desgGrp[0], '경북남부앞바다', '경북남부앞바다중평수구역'));

// ── [적대검증(c3) 결함 고정] 유지선언·병기괄호·tp산문·괄호공존 ─────────────
const relKeepD = P('동해중부앞바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다. 한편 강원북부앞바다(연안바다)는 풍랑 예비특보를 유지합니다')[0];
ok('[결함1] 유지 절의 지정 괄호에도 유지 선언 유효(부모)', !sc.matchesZone(relKeepD, '강원북부앞바다'));
ok('[결함1] 유지 절의 지정 괄호에도 유지 선언 유효(자식)', !sc.matchesChild(relKeepD, '강원북부앞바다', '강원북부앞바다중연안바다'));
ok('[결함1] 유지 아닌 묶음 멤버는 매치 유지', sc.matchesZone(relKeepD, '강원남부앞바다'));
ok('[결함2] 해제+병기 괄호("19일 05시 발표") 비수집', sc.parseDesignations('해당구역 o 풍랑주의보 해제 : 제주도북부앞바다(19일 05시 발표), 제주도동부앞바다( 북동연안바다 )').length === 0);
ok('[결함2] 캡션 "발표구역" 비수집', sc.parseDesignations('풍랑주의보 발표구역 현황 : 제주도동부앞바다( 북동연안바다 )').length === 0);
ok('[결함2] 회고("발표된"/"지난") 비수집', sc.parseDesignations('지난 13일 05시에 발표된 제주도동부앞바다( 북동연안바다 )').length === 0
    && sc.parseDesignations('13일 05시에 발표된 제주도동부앞바다( 북동연안바다 )').length === 0);
ok('[결함2] "발표 가능성" 산문 비수집', sc.parseDesignations('풍랑특보가 발표 가능성이 있음. 현재 특보 구역은 제주도동부앞바다( 북동연안바다 )').length === 0);
const dTp = sc.parseDesignations('o 풍랑주의보 변경 : 제12호 태풍 북상의 영향으로 제주도동부앞바다( 북동연안바다 )');
ok('[결함3] 종류는 동작어 직전에서만(산문 태풍 무시)', dTp.length === 1 && dTp[0].tp === '풍랑');
const dTp2 = sc.parseDesignations('o 태풍주의보 발표 : 바깥 해상은 풍랑이 높겠음 울산앞바다( 연안바다 )');
ok('[결함3] 역방향(태풍 헤더+풍랑 산문)도 정귀속', dTp2.length === 1 && dTp2[0].tp === '태풍');
const relCoex = P('제주도동부앞바다(13일 05시 발표)와 제주도동부앞바다(북동연안바다)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0];
ok('[결함5] 비지정 괄호와 공존해도 지정 괄호 권위(북동만)', sc.matchesChild(relCoex, '제주도동부앞바다', '제주도동부앞바다중북동연안바다')
    && !sc.matchesChild(relCoex, '제주도동부앞바다', '제주도동부앞바다중우도연안바다'));

// ── [실물 대구형] 취소 절 안의 지정 괄호 — "경북남부앞바다(평수구역)의 …해제" ──
const relDaegu = P('경북남부앞바다(평수구역)의 풍랑예비특보는 발표 가능성이 낮아져 해제하나, 오후에 동풍이 강해지면서 풍랑특보가 발표될 가능성이 있으니 유의 바랍니다')[0];
ok('절 내 지정: 나열 자식 확정(평수구역)', sc.matchesChild(relDaegu, '경북남부앞바다', '경북남부앞바다중평수구역'));
ok('절 내 지정: 빠진 자식 비확정(부모 대표 금지)', !sc.matchesChild(relDaegu, '경북남부앞바다', '경북남부앞바다중연안바다'));
ok('절 내 지정: 부모 오확정 차단(_mentions ③)', !sc.matchesZone(relDaegu, '경북남부앞바다'));
ok('제외 괄호 부모 언급은 유효 유지', sc.matchesZone(P('경북남부앞바다(평수구역 제외)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0], '경북남부앞바다'));
ok('비해역 괄호 부모 언급 유효([적대검증 10] 유지)', sc.matchesZone(P('울산앞바다(19일 05시 발표)의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다')[0], '울산앞바다'));

// ── 통보문 목록/발행시각 유틸 ───────────────────────────────────────────────
const listHtml = '<select><option value="met:202606201000:7" selected="selected">제06-7호</option>' +
    '<option value="met:202606200800:5">제06-5호</option></select>' +
    '<select><option value="met:202606201000:7">제06-7호(모바일 중복)</option></select>';
const opts = sc._parseOptions(listHtml);
ok('option 파싱+중복 제거', opts.length === 2 && opts[0].reportId === 'met:202606201000:7');
const ts = sc._reportIssuedAtMs('pwn:202607110930:16');
ok('[적대검증 1] 발행시각 파싱(KST)', ts === Date.UTC(2026, 6, 11, 0, 30));
ok('발행시각 파싱 불가 → null', sc._reportIssuedAtMs('garbage') === null);

// ── [2026-12-06] 줄여 쓴 묶음 이름 — MMIS 쪽도 통보문 쪽과 같은 뜻으로(사용자 확정 「3번에 나」) ─────────────
//   사용자 원문: 「제주도바깥먼바다는 제주도남서쪽바깥먼바다와 제주도남동쪽바깥먼바다를 합쳐서 표현하는거고 제주도안쪽먼바다는 제주도남서쪽안쪽먼바다와
//   제주도남동쪽안쪽먼바다를 합쳐서 표현하는것이며 제주도먼바다는 이 4개 개소를 모두 포함한 것을 의미해.」 · 「1번에 가 / 2번도 안쪽 2곳이 맞아 / 3번에 나」
{
    const ZS = require('../config/zone_split');
    const SW = '제주도남서쪽바깥먼바다', SE = '제주도남동쪽바깥먼바다', IW = '제주도남서쪽안쪽먼바다', IE = '제주도남동쪽안쪽먼바다';
    const END = '의 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다';
    const hits = (text, zones) => { const r = P(text)[0]; return zones.filter((z) => r && sc.matchesZone(r, z)).join(','); };
    const ALL = [SW, SE, IW, IE];
    ZS._forceForTest(true);   // 지금 구역(전환 뒤) 기준
    try {
        ok('줄임 묶음: 「제주도바깥먼바다」 해제 = 바깥 두 곳만(종전: 맞는 구역 없음)', hits('제주도바깥먼바다' + END, ALL) === [SW, SE].join(','));
        ok('줄임 묶음: 「제주도안쪽먼바다」 해제 = 안쪽 두 곳만', hits('제주도안쪽먼바다' + END, ALL) === [IW, IE].join(','));
        ok('줄임 묶음: 「제주도남쪽먼바다」 = 네 곳 · 「제주도남쪽안쪽먼바다」 = 안쪽 두 곳', hits('제주도남쪽먼바다' + END, ALL) === ALL.join(',') && hits('제주도남쪽안쪽먼바다' + END, ALL) === [IW, IE].join(','));
        ok('줄임 묶음(같은 꼴): 「서해남부바깥먼바다」 = 북쪽·남쪽 바깥만 — 안쪽·서해중부는 아니다',
            hits('서해남부바깥먼바다' + END, ['서해남부북쪽바깥먼바다', '서해남부남쪽바깥먼바다', '서해남부북쪽안쪽먼바다', '서해중부남쪽바깥먼바다']) === '서해남부북쪽바깥먼바다,서해남부남쪽바깥먼바다');
        ok('줄임 묶음 + 유지 선언: 「…해제하나 제주도남동쪽바깥먼바다는 … 유지」 → 남동쪽은 빠진다',
            hits('제주도바깥먼바다의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나 제주도남동쪽바깥먼바다는 풍랑 예비특보를 유지합니다', ALL) === SW);
        ok('줄임 묶음 + 괄호로 한쪽만: 「제주도바깥먼바다(제주도남서쪽바깥먼바다)」 → 괄호 안만', hits('제주도바깥먼바다(제주도남서쪽바깥먼바다)' + END, ALL) === SW);
        ok('종전 묶음·옛 이름은 그대로: 「제주도먼바다」 = 네 곳 · 「제주도남쪽바깥먼바다」 = 바깥 두 곳', hits('제주도먼바다' + END, ALL) === ALL.join(',') && hits('제주도남쪽바깥먼바다' + END, ALL) === [SW, SE].join(','));
        ok('뜻이 여럿인 말은 여전히 안 맞춘다 — 「서해바깥먼바다」', hits('서해바깥먼바다' + END, ['서해남부북쪽바깥먼바다', '서해중부남쪽바깥먼바다']) === '');
        // AI 보고서 판독(ai_report_parser) — 글을 AI 에게 주기 전에 줄임 묶음 이름도 펼친다. 지시문(SYSTEM_INSTRUCTION)은 건드리지 않았다.
        if (!process.env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = 'test-no-call';   // 맨 끝 검사가 parseNoticeWithAI 를 가짜 AI 로 돌린다 — 그 파일은 읽힐 때 열쇠 유무를 굳힌다(실제 호출 없음)
        const AP = require('../ai_report_parser'), log = console.log; let out1, out2, gm;
        console.log = () => {};
        try { out1 = AP.resolveParenthesizedZones('제주도바깥먼바다, 제주도안쪽먼바다에 풍랑주의보'); out2 = AP.resolveParenthesizedZones('제주도남동쪽안쪽먼바다, 강원북부앞바다에 풍랑주의보'); gm = AP.groupMapWithShort(); } finally { console.log = log; }
        ok('AI 보고서 판독: 「제주도바깥먼바다, 제주도안쪽먼바다」를 네 곳 이름으로 미리 펼친다(종전: 그대로 둠)', ALL.every((z) => out1.includes(z)) && !/제주도바깥먼바다|제주도안쪽먼바다/.test(out1));
        ok('AI 보고서 판독: 정식 이름만 있는 글은 한 글자도 안 바뀐다', out2 === '제주도남동쪽안쪽먼바다, 강원북부앞바다에 풍랑주의보');
        ok('AI 보고서 판독: 합친 표는 묶음표 21개를 그대로 담고 줄임 이름을 더한다', Object.keys(require('../config/zone_group_map').ZONE_GROUP_MAP).every((k) => JSON.stringify(gm[k]) === JSON.stringify(require('../config/zone_group_map').ZONE_GROUP_MAP[k]))
            && JSON.stringify(gm['제주도남쪽먼바다'].slice().sort()) === JSON.stringify(ALL.slice().sort()) && !gm['서해바깥먼바다']);
        // [독립 검토 2026-12-06 반영] 줄임 이름으로 한 유지·제외·자식 지목 — 고치기 전 코드로는 아래 6건이 실패한다.
        const KEEP = '의 풍랑 예비특보는 발표 가능성이 낮아져 해제하나 제주도안쪽먼바다는 풍랑 예비특보를 유지합니다';
        ok('줄임 이름으로 유지 선언: 「제주도남쪽먼바다 … 해제하나 제주도안쪽먼바다는 … 유지」 → 바깥 두 곳만(종전: 네 곳 전부)', hits('제주도남쪽먼바다' + KEEP, ALL) === [SW, SE].join(','));
        ok('줄임 이름으로 유지 선언: 묶음표 이름 「제주도먼바다 … 해제하나 제주도안쪽먼바다는 … 유지」도 바깥 두 곳만', hits('제주도먼바다' + KEEP, ALL) === [SW, SE].join(','));
        ok('줄임 이름을 제외: 「제주도안쪽먼바다를 제외한 제주도남쪽먼바다」 → 바깥 두 곳만 · 「제주도바깥먼바다를 제외한 제주도먼바다」 → 안쪽 두 곳만',
            hits('제주도안쪽먼바다를 제외한 제주도남쪽먼바다' + END, ALL) === [SW, SE].join(',') && hits('제주도바깥먼바다를 제외한 제주도먼바다' + END, ALL) === [IW, IE].join(','));
        {
            const Pz = '서해남부남쪽안쪽먼바다', kid = Pz + '중조도부근평수구역', r = P('서해남부안쪽먼바다 중 조도부근평수구역' + END)[0];
            ok('줄임 이름 + 중 + 자식: 「서해남부안쪽먼바다 중 조도부근평수구역」 → 그 자식만(부모는 아니다)', !!r && sc.matchesChild(r, Pz, kid) === true && sc.matchesZone(r, Pz) === false);
        }
        {
            let o3, o4, o5; console.log = () => {};
            try { o3 = AP.resolveParenthesizedZones('동해남부북쪽먼바다(24일 02시 해제)의 풍랑특보는 해제하나'); o4 = AP.resolveParenthesizedZones('제주도바깥먼바다(제주도남서쪽바깥먼바다)에 풍랑주의보');
                o5 = AP.resolveParenthesizedZones('제주도앞바다(제주도동부앞바다)에 풍랑주의보'); } finally { console.log = log; }
            ok('AI 보고서 판독: 줄임 이름 뒤 괄호가 해역이 아니면 이름을 지우지 않는다(2026-04 통보문 꼴 — 종전: 「24일 02시 해제의 …」로 해역이 사라짐)',
                o3 === '동해남부북쪽안쪽먼바다, 동해남부북쪽바깥먼바다(24일 02시 해제)의 풍랑특보는 해제하나');
            ok('AI 보고서 판독: 줄임 이름 뒤 괄호가 해역이면 괄호 안만 · 묶음표 이름 쪽은 종전 그대로', o4 === '제주도남서쪽바깥먼바다에 풍랑주의보' && o5 === '제주도동부앞바다에 풍랑주의보');
            const mk = (zones, command) => ({ type: '풍랑', command, zones });
            const ev = [mk([IE, IW, '제주도남부앞바다'], '해제'), mk([IE, IW], '발표')];
            AP.validateParenthesisZones(ev, '풍랑주의보 해제: 제주도전해상(제주도안쪽먼바다, 제주도남부앞바다)\n풍랑주의보 발표: 제주도안쪽먼바다');
            ok('AI 보고서 판독: 괄호 안 줄임 이름도 지목으로 센다 — 다른 사건의 안쪽 두 곳을 남부앞바다로 바꾸지 않는다(종전: 바뀜)', JSON.stringify(ev[1].zones) === JSON.stringify([IE, IW]));
        }
        // [2026-12-06 사용자 「1번은 수정하고」] 취소 문구 읽기의 기존 약점 다섯(독립 검토가 찾은 ⓐ~ⓔ) — 고치기 전 코드로는 「종전:」이 붙은 7건이 실패한다.
        //   22개월 실제 취소 문구 74건에는 이 다섯 꼴이 하나도 없었다(그래서 실제 문구로는 못 지킨다 — 지어낸 문장으로 지킨다).
        const REL = '의 풍랑 예비특보는 발표 가능성이 낮아져 해제';
        ok('ⓐ 유지 절에 이름을 쉼표로 나열: 「…해제하나 A, B는 … 유지」 → 둘 다 유지(종전: 마지막 이름만 유지)',
            hits('제주도먼바다' + REL + '하나 ' + IE + ', ' + IW + '는 풍랑 예비특보를 유지합니다', ALL) === [SW, SE].join(','));
        ok('ⓐ 쉼표 앞이 해역 이름으로 끝나지 않으면 종전대로 거기서 끊는다: 「…해제하며, X에는 풍랑주의보가 발효 중이고, B는 … 유지」 → X 는 유지가 아니다',
            hits('제주도먼바다' + REL + '하며, ' + SW + '에는 풍랑주의보가 발효 중이고, ' + IE + '는 풍랑 예비특보를 유지합니다', ALL) === [SW, SE, IW].join(','));
        ok('ⓑ 「…해제하며 X의 풍랑 예비특보는 유지됩니다」 꼴도 유지 선언이다(종전: 못 읽어 네 곳 전부 취소)',
            hits('제주도남쪽먼바다' + REL + '하며 ' + IE + '의 풍랑 예비특보는 유지됩니다', ALL) === [SW, SE, IW].join(','));
        ok('ⓑ 종류가 다른 유지 선언(태풍)은 풍랑 취소를 막지 않는다', hits('제주도남쪽먼바다' + REL + '하며 ' + IE + '의 태풍 예비특보는 유지됩니다', ALL) === ALL.join(','));
        ok('ⓒ 「묶음 가운데 X」 → X 만(종전: 「중」만 막혀 있어 묶음 네 곳 전부)', hits('제주도남쪽먼바다 가운데 ' + IE + END, ALL) === IE);
        {
            const rg = P('서해남부앞바다 가운데 평수구역' + END)[0];
            ok('ⓒ 「묶음 가운데 자식」 → 부모는 아니고(종전: 부모 전체 취소) 그 자식은 맞다', !!rg && !sc.matchesZone(rg, '전남북부서해앞바다')
                && sc.matchesChild(rg, '전남북부서해앞바다', '전남북부서해앞바다중평수구역'));
        }
        ok('ⓓ 「묶음(X, Y 제외)」 → 괄호 안에 나열한 이름 전부가 빠진다(종전: 「제외」 바로 앞 이름만)',
            hits('제주도남쪽먼바다(' + IW + ', ' + IE + ' 제외)' + END, ALL) === [SW, SE].join(','));
        ok('ⓓ 괄호 안 「포함」 뒤의 「제외」는 앞 이름까지 빼지 않는다: 「묶음(X 포함, Y 제외)」 → Y 만 빠진다',
            hits('제주도남쪽먼바다(' + IW + ' 포함, ' + IE + ' 제외)' + END, ALL) === [SW, SE, IW].join(','));
        ok('ⓔ 한 절에 「A의 풍랑 주의보 및 B의 풍랑 예비특보는 … 해제」 → 예비 취소는 B 만(종전: A 까지 네 곳)',
            hits('제주도남쪽먼바다의 풍랑 주의보 및 제주도바깥먼바다' + END, ALL) === [SW, SE].join(','));
        ok('ⓔ 「A의 풍랑경보는 해제되었으며, B의 풍랑 예비특보는 … 해제」도 B 만(종전: A 까지)',
            hits(IE + '의 풍랑경보는 해제되었으며, ' + SW + END, ALL) === SW);
        // [독립 검토 2026-12-06 반영] 위 수정이 새로 만든 「취소 누락」 둘(R1·R2)과 변형·헐거운 검사 — 「검토 전:」이 붙은 문항은 검토 전 코드(1d0abdda2)로 실패한다.
        ok('ⓑ 취소 절 자신의 「유지되고 있으나 … 해제합니다」는 유지 선언이 아니다(검토 전: 유지로 읽어 취소를 놓침)',
            hits(SW + '의 풍랑 예비특보는 유지되고 있으나 발표 가능성이 낮아져 해제합니다', ALL) === SW && hits(SW + '의 풍랑 예비특보는 계속 유지되나 발표 가능성이 낮아져 해제합니다', ALL) === SW);
        ok('ⓑ 「…해제하며 X의 풍랑 예비특보는 계속 유지됩니다」도 유지 선언이다', hits('제주도남쪽먼바다' + REL + '하며 ' + IE + '의 풍랑 예비특보는 계속 유지됩니다', ALL) === [SW, SE, IW].join(','));
        ok('ⓔ 같은 해역의 주의보와 예비특보를 함께 적은 꼴은 자르지 않는다: 「A와 B의 풍랑주의보와 풍랑 예비특보는 … 해제」 → A·B(검토 전: 해역 이름이 잘려 없음)',
            hits(SW + '와 ' + SE + '의 풍랑주의보와 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다', ALL) === [SW, SE].join(',')
            && hits('제주도남쪽먼바다의 풍랑경보 및 풍랑 예비특보는 발표 가능성이 낮아져 해제합니다', ALL) === ALL.join(','));
        ok('ⓔ 괄호 안의 「주의보」는 자르는 자리가 아니다: 「A(풍랑주의보 발효 중)의 …」 → A · 「묶음(풍랑주의보 발효 중인 X 제외)의 …」 → X 만 빠짐(검토 전: 둘 다 없음)',
            hits(SW + '(풍랑주의보 발효 중)' + END, ALL) === SW && hits('제주도먼바다(풍랑주의보 발효 중인 ' + SW + ' 제외)' + END, ALL) === [SE, IW, IE].join(','));
        ok('ⓔ 앞 절이 다른 해역의 주의보이면 종전대로 자른다: 「A에는 풍랑경보가 발효 중이며, B의 …」 → B · 「풍랑주의보가 발효 중인 A와 B의 …」 → A·B',
            hits(IE + '에는 풍랑경보가 발효 중이며, ' + SW + END, ALL) === SW && hits('풍랑주의보가 발효 중인 ' + SW + '와 ' + SE + END, ALL) === [SW, SE].join(','));
        ok('ⓐ 쉼표 앞 이름에 닫힌 괄호가 붙어도 잇는다: 「…해제하나 A(풍랑주의보 발효 중), B는 … 유지」 → 둘 다 유지(검토 전: A 는 취소)',
            hits('제주도먼바다' + REL + '하나 ' + IE + '(풍랑주의보 발효 중), ' + IW + '는 풍랑 예비특보를 유지합니다', ALL) === [SW, SE].join(','));
        ok('ⓐ 「해상」으로 끝나는 이름을 사이에 둔 나열도 잇는다: 「…해제하나 A, 남해동부전해상, B는 … 유지」 → A·B 유지',
            hits('제주도먼바다' + REL + '하나 ' + IE + ', 남해동부전해상, ' + IW + '는 풍랑 예비특보를 유지합니다', ALL) === [SW, SE].join(','));
        {
            const rk = P('서해남부앞바다' + REL + '하나 전남북부서해앞바다중평수구역, 전남남부서해앞바다는 풍랑 예비특보를 유지합니다')[0];
            ok('ⓐ 「구역」으로 끝나는 이름(자식 정식 이름)도 잇는다 → 그 자식은 유지 · 다른 부모의 자식은 취소', !!rk && !sc.matchesChild(rk, '전남북부서해앞바다', '전남북부서해앞바다중평수구역')
                && sc.matchesChild(rk, '전남중부서해앞바다', '전남중부서해앞바다중먼평수구역'));
            const E = '제주도동부앞바다', kids = require('../marine_warning_crawler').PARENT_TO_CHILDREN[E];
            const k2 = kids.filter((c) => /북동연안바다$|남동연안바다$/.test(c)), k1 = kids.filter((c) => !k2.includes(c));
            const rl = P(E + ' 가운데 북동연안바다, 남동연안바다' + END)[0], rw = P(E + ' 중 북동연안바다와 남동연안바다' + END)[0];
            ok('ⓒ 「부모 가운데 자식1, 자식2」 → 나열한 자식 둘 다 · 나머지 자식과 부모는 아니다(검토 전: 첫 자식만) · 「중」도 같다', k2.length === 2 && k1.length >= 1 && !!rl && !!rw
                && [rl, rw].every((r) => k2.every((c) => sc.matchesChild(r, E, c)) && k1.every((c) => !sc.matchesChild(r, E, c)) && !sc.matchesZone(r, E)), [k2, k1]);
            const rx = P(E + ' 가운데 북동연안바다, 남동연안바다를 제외한 해역' + END)[0];
            ok('ⓒ 「부모 가운데 자식1, 자식2를 제외한 …」 → 나열한 자식은 어느 것도 취소로 읽지 않는다(검토 전: 첫 자식이 취소)', !!rx && k2.every((c) => !sc.matchesChild(rx, E, c)));
            //   ⚠안 고친 것: 같은 문장을 「중」으로 쓰면(「부모 중 자식1, 자식2를 제외한 …」) 「부모중자식1」이 자식 정식 이름 그대로라 첫 자식이 여전히 취소로 읽힌다(종전 그대로 — README 「줄여 쓴 묶음 이름」 절).
        }
        ok('ⓓ 괄호 밖에 있는 이름은 앞뒤 괄호의 「제외」에 걸리지 않는다: 「묶음(X 제외), A, 묶음(Y 제외)」 → A 는 취소',
            hits('제주도바깥먼바다(' + SW + ' 제외), ' + IE + ', 제주도남쪽안쪽먼바다(' + IW + ' 제외)' + END, ALL) === [SE, IE].join(','));
    } finally { ZS._forceForTest(false); }
    ok('전환 전 기준: 「제주도바깥먼바다」 해제 = 제주도남쪽바깥먼바다 한 곳', hits('제주도바깥먼바다' + END, ['제주도남쪽바깥먼바다', IW, IE]) === '제주도남쪽바깥먼바다');
}

// [독립 검토 2026-12-06] AI 가 줄임 이름으로 답해도 펼친다(parseNoticeWithAI 뒤처리) — 이 길을 지키는 검사가 없어 묶음표로 되돌려도 통과했다.
//   AI 호출은 가짜로 바꿔 끼운다(실제 호출 없음).
(async () => {
    const ZS = require('../config/zone_split'), baiPath = require.resolve('../services/bulletin_ai'), keep = require.cache[baiPath], log = console.log, warn = console.warn;
    require.cache[baiPath] = { id: baiPath, filename: baiPath, loaded: true, exports: { call: async () => ({ success: true, keyLabel: 'stub',
        text: JSON.stringify({ hasContent: true, events: [{ type: '풍랑', command: '발표', zones: ['제주도바깥먼바다'], tmEf: '2026년 12월 06일 06시 00분' }] }) }) } };
    ZS._forceForTest(true); console.log = () => {}; console.warn = () => {};
    let r = null, err = null;
    try { r = await require('../ai_report_parser').parseNoticeWithAI('제주지방기상청 풍랑주의보 발표: 제주도남서쪽바깥먼바다, 제주도남동쪽바깥먼바다', ''); } catch (e) { err = e; }
    finally { console.log = log; console.warn = warn; ZS._forceForTest(false); if (keep) require.cache[baiPath] = keep; else delete require.cache[baiPath]; }
    if (err) console.log('❌ parseNoticeWithAI 예외:', err && err.message);
    ok('AI 보고서 판독: AI 가 「제주도바깥먼바다」로 답해도 바깥 두 곳으로 펼친다', !!r && Array.isArray(r.data) && r.data.length === 1
        && JSON.stringify(r.data[0].zones.slice().sort()) === JSON.stringify(['제주도남동쪽바깥먼바다', '제주도남서쪽바깥먼바다']));
    console.log(`\n[bulletin_cancel_scanner] ${pass} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
})();
