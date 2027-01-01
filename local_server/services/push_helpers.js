/**
 * ============================================================================
 * 파일명: services/push_helpers.js
 * 역할: 푸시 알림 발송을 위한 구역 매칭 및 메시지 생성 헬퍼
 * ============================================================================
 *
 * [설명]
 * 이 파일은 푸시 알림 발송 시 필요한 핵심 로직을 담당합니다.
 * - ZONE_HIERARCHY: 대분류 → 중분류 → 소분류(특보구역) 계층 구조
 * - expandToMinorZones(): 사용자 구독 구역을 소분류로 확장
 * - getMatchedZones(): 사용자 구독 구역과 타겟 구역의 교집합 추출
 * - generateMessage(): 특보 상태별 동적 알림 메시지 생성
 *
 * [연계 파일]
 * - routes/push.js → 커스텀 푸시 발송 시 이 헬퍼들을 사용
 * - app.js (프론트엔드) → SEA_REGIONS + SUB_REGION_ZONES 구조와 일치
 *
 * [초보자를 위한 안내]
 * 해상 특보는 "소분류" 단위(예: 제주도서부앞바다)로 발령됩니다.
 * 하지만 사용자는 "대분류"(예: 제주)나 "중분류"(예: 제주해역)로 구독할 수 있습니다.
 * 이 파일은 사용자가 어떤 단위로 구독했든, 올바른 특보를 받을 수 있도록
 * 구역 계층을 확장하고 교집합을 계산하는 역할을 합니다.
 * ============================================================================
 */

// ============================================================================
// [푸시 표시 시각 포맷터] 프론트 js/utils.js formatWarningTime 과 같은 골격이나,
//   푸시 메시지는 트레이에 남아 나중에 열람될 수 있어 (오늘)/(내일) 라벨이
//   틀려질 수 있으므로 **상대일자 라벨은 붙이지 않는다** (앱 팝업과의 의도적 차이).
//   "M월 D일 H시" / "M월 D일 Hs시~He시"
//   - 분·초 제거(시단위). 끝 0시→24시. 범위 3h/6h 보존, degenerate만 6h 블록 스냅.
//   ※ 라벨 외 규칙은 utils.formatWarningTime 과 동일 — 변경 시 양쪽 동기화.
// ============================================================================
function formatWarnTimeKST(tmEf) {
    if (!tmEf || String(tmEf).trim() === '' || tmEf === '0' || tmEf === '000000000000') return '정보 없음';
    let s = String(tmEf).replace(/&#40;/g, '(').replace(/&#41;/g, ')').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim();
    // [푸시 전용] 상대일자 라벨 미사용 (열람 시점에 따라 부정확해질 수 있음)
    const dateLabel = (y, mo, d) => `${mo}월 ${d}일`;
    const fmtRange = (sh, eh) => {
        sh = ((sh % 24) + 24) % 24;
        eh = (eh === 0 || eh === 24) ? 24 : ((eh % 24) + 24) % 24;
        if (sh === eh) { const bs = Math.floor(sh / 6) * 6; sh = bs; eh = bs + 6; }
        return `${String(sh).padStart(2, '0')}시~${String(eh).padStart(2, '0')}시`;
    };
    const fmtExact = (hh, mm) => `${String(hh).padStart(2, '0')}시` + (mm ? ` ${String(mm).padStart(2, '0')}분` : '');
    let Y = null, Mo = null, D = null, rest = null, m;
    if (m = s.match(/^(\d{4})\s*[-.\/년]\s*(\d{1,2})\s*[-.\/월]\s*(\d{1,2})\s*일?\s*(.*)$/)) {
        Y = +m[1]; Mo = +m[2]; D = +m[3]; rest = m[4].trim();
    } else if (/^\d{12}$/.test(s)) {
        Y = +s.slice(0, 4); Mo = +s.slice(4, 6); D = +s.slice(6, 8);
        const hh = +s.slice(8, 10), mm = +s.slice(10, 12);
        if (mm === 58 || mm === 59) {
            rest = (hh >= 18) ? '18~24시' : (hh >= 12) ? '12~18시' : (hh >= 9) ? '09~12시' : (hh >= 6) ? '06~09시' : '00~06시';
        } else { rest = `${s.slice(8, 10)}:${s.slice(10, 12)}`; }
    } else if (m = s.match(/^(\d{1,2})\s*일\s*(.*)$/)) {
        D = +m[1]; rest = m[2].trim();
        // [해제예고 등 '일'만 있는 값] 가장 가까운 미래 날짜로 연/월 추론 → 월 표기 부여 (푸시는 상대일자 라벨 미사용)
        const _n = new Date(Date.now() + 9 * 3600000);
        let _y = _n.getUTCFullYear(), _mo = _n.getUTCMonth() + 1;
        if (D < _n.getUTCDate()) { _mo++; if (_mo > 12) { _mo = 1; _y++; } }
        Y = _y; Mo = _mo;
    } else { rest = s; }
    let timeStr = '';
    if (rest) {
        let rm;
        if (rm = rest.match(/(\d{1,2})\s*시?\s*[~∼]\s*(\d{1,2})\s*시/)) {
            timeStr = fmtRange(parseInt(rm[1], 10), parseInt(rm[2], 10));
        } else if (rm = rest.match(/(\d{1,2}):(\d{2})/)) {
            const _hh = parseInt(rm[1], 10), _mm = parseInt(rm[2], 10);
            // [레거시] 58/59분 = KMA 범위코드 → 해당 6시간 블록 범위로 복원 (점·대시 형식 보강)
            if (_mm === 58 || _mm === 59) {
                timeStr = (_hh >= 18) ? '18시~24시' : (_hh >= 12) ? '12시~18시'
                        : (_hh >= 9) ? '09시~12시' : (_hh >= 6) ? '06시~09시' : '00시~06시';
            } else {
                timeStr = fmtExact(_hh, _mm);
            }
        } else if (rm = rest.match(/(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/)) {
            const _hh = parseInt(rm[1], 10), _mm = rm[2] ? parseInt(rm[2], 10) : 0;
            // [레거시] 58/59분 = KMA 범위코드 → 해당 6시간 블록 범위로 복원 (한글 형식 보강)
            if (_mm === 58 || _mm === 59) {
                timeStr = (_hh >= 18) ? '18시~24시' : (_hh >= 12) ? '12시~18시'
                        : (_hh >= 9) ? '09시~12시' : (_hh >= 6) ? '06시~09시' : '00시~06시';
            } else {
                timeStr = fmtExact(_hh, _mm);
            }
        } else { timeStr = rest; }
    }
    if (Mo && D) { if (D === 0 || Mo === 0) return '정보 없음'; return `${dateLabel(Y, Mo, D)}${timeStr ? ' ' + timeStr : ''}`.trim(); }
    if (D) return `${D}일${timeStr ? ' ' + timeStr : ''}`.trim();
    return timeStr || s;
}

// ============================================================================
// [ZONE_HIERARCHY] 대분류 → 중분류 → 소분류(특보구역) 계층 구조
// 앱의 SEA_REGIONS + SUB_REGION_ZONES 구조와 완전 일치시킴
// ============================================================================
const ZONE_SPLIT = require('../config/zone_split');   // 2026-11-26 구역 분할(제주 바깥먼바다 → 둘)
const ZONE_HIERARCHY = {
    // 대분류: 동해
    '동해': {
        '동해중부해상': [
            '강원북부앞바다', '강원중부앞바다', '강원남부앞바다',
            '동해중부안쪽먼바다', '동해중부바깥먼바다'
        ],
        '동해남부해상': [
            '울산앞바다', '경북남부앞바다', '경북북부앞바다',
            '동해남부남쪽안쪽먼바다', '동해남부남쪽바깥먼바다',
            '동해남부북쪽안쪽먼바다', '동해남부북쪽바깥먼바다'
        ]
    },
    // 대분류: 서해
    '서해': {
        '서해중부해상': [
            '인천·경기북부앞바다', '인천·경기남부앞바다',
            '충남북부앞바다', '충남남부앞바다',
            '서해중부북쪽안쪽먼바다', '서해중부북쪽바깥먼바다', '서해중부남쪽안쪽먼바다', '서해중부남쪽바깥먼바다'
        ],
        '서해남부해상': [
            '전북북부앞바다', '전북남부앞바다',
            '전남북부서해앞바다', '전남중부서해앞바다', '전남남부서해앞바다',
            '서해남부북쪽안쪽먼바다', '서해남부북쪽바깥먼바다',
            '서해남부남쪽안쪽먼바다', '서해남부남쪽바깥먼바다'
        ]
    },
    // 대분류: 남해
    '남해': {
        '남해서부해상': [
            '전남서부남해앞바다', '전남동부남해앞바다',
            '남해서부서쪽먼바다', '남해서부동쪽먼바다'
        ],
        '남해동부해상': [
            '부산앞바다', '경남서부남해앞바다', '경남중부남해앞바다', '거제시동부앞바다',
            '남해동부안쪽먼바다', '남해동부중간먼바다', '남해동부바깥먼바다'
        ]
    },
    // 대분류: 제주
    '제주': {
        // [구역 분할 2026-11-26] 전환 뒤 옛 「제주도남쪽바깥먼바다」 자리에 남서쪽·남동쪽바깥 둘(config/zone_split.js). 읽을 때마다 지금 기준으로 답한다.
        get '제주해역'() {
            return ZONE_SPLIT.splitNames([
                '제주도북부앞바다', '제주도남부앞바다', '제주도동부앞바다', '제주도서부앞바다',
                '제주도남서쪽안쪽먼바다', '제주도남동쪽안쪽먼바다', '제주도남쪽바깥먼바다'
            ]);
        }
    }
};

// ============================================================================
// 헬퍼 함수들
// ============================================================================

/**
 * 사용자 구독 목록(대/중/소 혼재)을 모두 소분류(특보구역)로 확장합니다.
 * @param {string[]} userZones - 사용자가 구독한 구역 목록
 * @returns {string[]} 소분류 구역 목록
 */
function expandToMinorZones(userZones) {
    if (!userZones || userZones.length === 0) return [];

    const minorZones = new Set();

    userZones.forEach(uz => {
        // 1. 대분류인지 확인
        if (ZONE_HIERARCHY[uz]) {
            Object.values(ZONE_HIERARCHY[uz]).forEach(minors => {
                minors.forEach(m => minorZones.add(m));
            });
            return;
        }

        // 2. 중분류인지 확인
        for (const major of Object.keys(ZONE_HIERARCHY)) {
            if (ZONE_HIERARCHY[major][uz]) {
                ZONE_HIERARCHY[major][uz].forEach(m => minorZones.add(m));
                return;
            }
        }

        // 3. 소분류(이미 최소 단위)인 경우 그대로 추가
        minorZones.add(uz);
    });

    // [구역 분할 2026-11-26] 기기가 옛 이름으로 구독해 둔 채면(앱을 다시 열기 전) 전환 뒤 새 두 구역 구독으로 본다 —
    //   없으면: 옛 구독자가 구독자 통계 어느 칸에도 안 세어지고, 관리자 직접 발송(안내 푸시) 대상에서 빠진다.
    return ZONE_SPLIT.splitNames(minorZones);
}

/**
 * 사용자 구독 구역과 타겟 구역의 교집합(실제 보낼 구역들)을 추출합니다.
 * @param {string[]} userZones - 사용자 구독 구역
 * @param {Object[]} targetItems - 타겟 아이템 배열 (각 item에 zones 배열 포함)
 * @param {Object} opts - 옵션 (target: 'all'이면 필터 없이 전체 반환)
 * @returns {Object[]} 필터링된 아이템 배열
 */
function getMatchedZones(userZones, targetItems, opts = {}) {
    // 모든해역 설정인 경우 필터링 없이 전체 반환
    if (opts.target === 'all') return targetItems;

    // 사용자가 아무것도 구독 안했으면 전체 수신 (기존 정책 유지)
    if (!userZones || userZones.length === 0) return targetItems;

    // 사용자 구독 목록을 소분류(특보구역)로 확장
    const expandedUserZones = expandToMinorZones(userZones);
    if (expandedUserZones.length === 0) return [];

    // 교집합 찾기 (Items 구조 유지)
    const filteredItems = [];

    targetItems.forEach(item => {
        const intersection = item.zones.filter(tz =>
            expandedUserZones.includes(tz)
        );

        if (intersection.length > 0) {
            filteredItems.push({
                ...item,
                zones: intersection
            });
        }
    });

    return filteredItems;
}

/**
 * 동적 메시지 생성기 (5가지+ 시나리오 적용)
 * @param {Object} filteredPayload - 필터링된 페이로드
 * @returns {{ title: string, body: string }}
 */
function generateMessage(filteredPayload) {
    const { templateId, typeName, level, prevLevel, prevTypeName, showChildZones } = filteredPayload;
    // [통보문 기준 2026-12-09] 딸린 구역만 바뀐 줄(childState.childOnly — services/bulletin_push 가 만든 묶음에만 있다)은
    //   「딸린 구역 알림」을 끈 사람에게 보내지 않는다. 그런 줄만 있던 묶음이면 빈 글 → 라우트가 미발송.
    //   없으면: 부모는 그대로인데 「ㅇ경북남부앞바다」만 적힌 「경보→주의보 격하」가 끈 사람에게 나가 부모 전체가 바뀐 것으로 읽힌다.
    //   MMIS 기준 묶음에는 childOnly 가 없어 아래 걸러 내기가 아무 일도 하지 않는다.
    let items = filteredPayload.items;
    if (!showChildZones && Array.isArray(items) && items.some(it => it && it.childState && it.childState.childOnly === true)) {
        items = items.filter(it => !(it && it.childState && it.childState.childOnly === true));
        if (items.length === 0) return { title: '', body: '' };
    }

    let genTitle = '';
    let genBody = '';

    // [작업2b] 자식 한정사 — 사용자가 "특정관리해역 푸시 허용"(options.childZones) 켰을 때만.
    //   각 item 의 childState(부모별 자식 active/all)를 zone 키로 모아두고,
    //   본문 렌더링 시 부모명 옆에 buildChildQualifier 로 "(연안바다 포함)" 등을 붙인다.
    //   토글 OFF 또는 childState 없음 → 부모명 그대로 (기존 동작).
    const childStateByZone = {};
    (items || []).forEach(it => {
        if (it && it.childState && Array.isArray(it.zones)) {
            it.zones.forEach(z => { childStateByZone[z] = it.childState; });
        }
    });
    // [구역 개편2 2026-11-28] 푸시 글에 보이는 이름만 「전남…」 → 「전남광주…」(코드·구독 열쇠는 그대로 — config/zone_split.displayName)
    const shown = (zone) => ZONE_SPLIT.displayName(zone);
    // [통보문 기준 2026-12-09] 줄마다 미리 지어 온 괄호(childState.note — services/bulletin_push.zoneNote·soloNote).
    //   해역 이름만으로 찾으면(위 childStateByZone) 같은 부모가 한 묶음에 두 줄로 들어올 때 뒤 줄의 괄호가 앞 줄을 덮는다
    //   (07시 「(평수구역만)」 + 09시 「(연안바다 포함·평수구역 제외)」 — 같은 「격하 발표」 묶음). 그래서 「그 줄의 시각 + 해역」으로 찾는다.
    //   MMIS 기준 묶음에는 note 가 없어 종전대로 buildChildQualifier 가 괄호를 짓는다.
    const slotOf = (it) => (templateId === 'ef_extend' || templateId === 'yn_extend') ? (it.oldTime || '') + '||' + (it.newTime || '')
        : TIME_KEY_BY_EVENT[templateId] ? (it[TIME_KEY_BY_EVENT[templateId]] || '미정') : '';
    const noteByLine = {};
    (items || []).forEach(it => {
        if (it && it.childState && typeof it.childState.note === 'string' && Array.isArray(it.zones)) {
            it.zones.forEach(z => { noteByLine[slotOf(it) + '\n' + z] = it.childState.note; });
        }
    });
    const decorateZone = (zone, slot) => {
        if (!showChildZones) return shown(zone);
        const note = noteByLine[slot + '\n' + zone];
        if (note !== undefined) return shown(zone) + note;
        const cs = childStateByZone[zone];
        if (!cs) return shown(zone);
        const qual = buildChildQualifier(zone, cs, templateId);   // 함수 선언 호이스팅
        return shown(zone) + (qual || '');
    };

    // 시각 포맷 헬퍼: D일 HH:mm 또는 D일 범위시간 형식으로 변환
    // [표시 포맷] 프론트 utils.js formatWarningTime 과 동일 규칙:
    //   월 포함 + 상대일자 라벨(오늘/내일/모레/글피/그글피) + 시단위(분·초 제거)
    //   + 범위 3h/6h 보존, degenerate(시작==끝, 예비)만 6시간 블록 스냅, 끝 0시→24시.
    const fmt = (str) => {
        if (!str) return '미정';
        return formatWarnTimeKST(str);
    };

    // 시각별 그룹핑 헬퍼
    const groupByTime = (items, timeKey) => {
        const groups = {};
        items.forEach(item => {
            const timeVal = item[timeKey] || '미정';
            if (!groups[timeVal]) {
                groups[timeVal] = [];
            }
            item.zones.forEach(z => {
                if (!groups[timeVal].includes(z)) {
                    groups[timeVal].push(z);
                }
            });
        });
        return groups;
    };

    // 그룹핑된 데이터를 메시지로 변환
    const formatGroupedMessage = (groups, timeLabel) => {
        return Object.entries(groups).map(([time, zones]) => {
            const zStr = zones.map(z => decorateZone(z, time)).join(', ');
            const formattedTime = fmt(time);
            return `ㅇ${zStr}\n   - ${timeLabel} : ${formattedTime}`;
        }).join('\n');
    };

    // '예비' 등급은 실질적으로 '주의보'를 의미하므로 명칭 보정
    let effectiveLevel = level;
    if (level === '예비') {
        effectiveLevel = '주의보';
    }

    const fullTitle = `${typeName}${effectiveLevel ? ' ' + effectiveLevel : ''}`.trim();

    // 1. 발표 (예비특보)
    if (templateId === 'publish') {
        genTitle = `📢 ${fullTitle} 발표`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 2. 발효 (현재 발효)
    else if (templateId === 'active') {
        genTitle = `🚨 ${fullTitle} 발효`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 3. 해제 (특보 종료)
    else if (templateId === 'release') {
        genTitle = `✅ ${fullTitle} 해제`;
        const allZones = [];
        items.forEach(i => i.zones.forEach(z => { if (!allZones.includes(z)) allZones.push(z); }));
        genBody = `ㅇ${allZones.map(z => decorateZone(z, '')).join(', ')}`;
    }
    // 4. 격상 발표
    else if (templateId === 'level_upgrade_publish') {
        const prevLvl = prevLevel || '주의보';
        genTitle = `📢 ${typeName} ${prevLvl}→${effectiveLevel} 격상 발표`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 5. 격상 발효
    else if (templateId === 'level_upgrade_active') {
        const prevLvl = prevLevel || '주의보';
        genTitle = `🚨 ${typeName} ${prevLvl}→${effectiveLevel} 격상 발효`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 6. 격하 발표
    else if (templateId === 'level_downgrade_publish') {
        const prevLvl = prevLevel || '경보';
        genTitle = `📢 ${typeName} ${prevLvl}→${effectiveLevel} 격하 발표`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 7. 격하 발효
    else if (templateId === 'level_downgrade_active') {
        const prevLvl = prevLevel || '경보';
        genTitle = `🚨 ${typeName} ${prevLvl}→${effectiveLevel} 격하 발효`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 7-b. 종류 격상/격하 (풍랑→태풍 등) — 이전/이후 모두 종류+등급 병기. buildAdminTitle 과 동일 양식.
    //   예: "풍랑경보→태풍경보 격상 발효". 예비 등급은 주의보로 명칭 보정(effPrev/effectiveLevel).
    else if (templateId === 'type_upgrade_publish' || templateId === 'type_upgrade_active'
          || templateId === 'type_downgrade_publish' || templateId === 'type_downgrade_active') {
        const effPrev = prevLevel === '예비' ? '주의보' : (prevLevel || '');
        const from = `${prevTypeName || ''}${effPrev}`;
        const to = `${typeName}${effectiveLevel}`;
        const isPublish = templateId.endsWith('_publish');
        const isUp = templateId.startsWith('type_upgrade');
        const emoji = isUp ? (isPublish ? '📢' : '🚨') : (isPublish ? '📢' : '🔻');
        genTitle = `${emoji} ${from}→${to} ${isUp ? '격상' : '격하'} ${isPublish ? '발표' : '발효'}`;
        const grouped = groupByTime(items, isPublish ? 'tmEf' : 'tmYn');
        genBody = formatGroupedMessage(grouped, isPublish ? '발효예정' : '해제예정');
    }
    // 8. 발효시각 변경
    else if (templateId === 'time_ef_change') {
        genTitle = `🕐 발효시각 변경`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 9. 해제시각 변경
    else if (templateId === 'time_yn_change') {
        genTitle = `🕐 해제시각 변경`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 9-a2. 해제예고 확정 (§7.7.20) — 정식 해제 통보문이 해제시각을 확정 등록.
    //   기존 해제예정 범위와 같은 모멘트라 time_yn_change diff 로는 잡히지 않는 케이스 전용 1회 안내.
    //   제목/본문은 기존 time_yn_change("🕐 해제시각 변경")와 동일 형식 — 사용자에겐 같은 성격
    //   (해제시각 변경/등록)의 알림이므로 표기 일관 유지(사용자 확인 반영). templateId 만 분리
    //   (영속 dedup·게이트 용도).
    else if (templateId === 'time_yn_confirm') {
        genTitle = `🕐 해제시각 변경`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 9-b. 자식 단독 발효시각 변경 (수정 #3) — 부모 불변, 자식만 발효예정(tmEf) 변경.
    //   한정사 "(…만 시각 변경)" 는 decorateZone(buildChildQualifier)가 생성.
    //   [방어] childZones OFF 사용자는 부모 시각이 안 변해 부모명만 남으면 오해되므로 빈 본문 → 미발송.
    //   (route 의 childZones 게이트가 1차 차단, 여기 빈본문은 2중 안전망.)
    else if (templateId === 'child_time_ef_change') {
        if (!showChildZones) return { title: '', body: '' };
        genTitle = `🕐 발효시각 변경`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 9-c. 자식 단독 해제시각 변경 (수정 #3) — 부모 불변, 자식만 해제예정(tmYn/clrNtcTm) 변경.
    else if (templateId === 'child_time_yn_change') {
        if (!showChildZones) return { title: '', body: '' };
        genTitle = `🕐 해제시각 변경`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 10. 추가 발효 (자식 독립 — 부모 발효중 상태에서 자식만 추가)
    //   본문 부모명 옆 한정사 "(북서연안바다 추가 발효)" 는 decorateZone(buildChildQualifier)가 생성.
    else if (templateId === 'additional_active') {
        genTitle = `📢 ${fullTitle} 추가 발효`;
        const grouped = groupByTime(items, 'tmYn');
        genBody = formatGroupedMessage(grouped, '해제예정');
    }
    // 10-b. 자식 단독 예비 발표 (부모 발효중 + 자식만 "예비/미발효" 등장)
    //   "추가 발효"가 아니라 "발표". 부모명 옆 한정사 "(가파도연안바다 발표 예정)" 는 decorateZone 생성.
    //   시각은 발효예정(tmEf). 실제 발효되면 그때 additional_active("추가 발효")로 전환된다.
    //   (effectiveLevel 보정으로 fullTitle 은 "풍랑 주의보" — 부모 예비 발표와 동일 표기 규칙.)
    else if (templateId === 'child_prelim') {
        genTitle = `📢 ${fullTitle} 추가 발표`;
        const grouped = groupByTime(items, 'tmEf');
        genBody = formatGroupedMessage(grouped, '발효예정');
    }
    // 11. 일부 해제 (자식 독립 — 부모 유지 상태에서 자식만 해제)
    //   한정사 "(가파도연안바다만 해제)" 는 decorateZone 가 생성.
    else if (templateId === 'partial_release') {
        genTitle = `✅ ${fullTitle} 일부 해제`;
        const allZones = [];
        items.forEach(i => i.zones.forEach(z => { if (!allZones.includes(z)) allZones.push(z); }));
        genBody = `ㅇ${allZones.map(z => decorateZone(z, '')).join(', ')}`;
    }
    // 12. 발효 예정시각 연장 / 13. 해제 예정시각 연장 (기존 → 변경 후 병기)
    //   같은 (기존,변경후) 쌍의 해역끼리 한 ㅇ 블록으로 묶고, 쌍이 다르면 블록을 나눔.
    else if (templateId === 'ef_extend' || templateId === 'yn_extend') {
        const label = templateId === 'ef_extend' ? '발효 예정시각 연장' : '해제 예정시각 연장';
        genTitle = `🕐 ${fullTitle} ${label}`;
        // childZones OFF 사용자: 자식 단독 연장(childState.extended)은 부모명만 나가 오해되므로 제외.
        let extItems = items || [];
        if (!showChildZones) {
            extItems = extItems.filter(it =>
                !(it.childState && Array.isArray(it.childState.extended) && it.childState.extended.length > 0));
        }
        if (extItems.length === 0) {
            return { title: '', body: '' };   // 보낼 내용 없음 → 라우트에서 미발송
        }
        // (oldTime, newTime) 쌍별 그룹핑
        const groups = {};
        extItems.forEach(it => {
            const key = (it.oldTime || '') + '||' + (it.newTime || '');
            if (!groups[key]) groups[key] = { oldTime: it.oldTime, newTime: it.newTime, zones: [] };
            (it.zones || []).forEach(z => { if (!groups[key].zones.includes(z)) groups[key].zones.push(z); });
        });
        genBody = Object.entries(groups).map(([key, g]) => {
            const zStr = g.zones.map(z => decorateZone(z, key)).join(', ');
            return `ㅇ${zStr}\n   - 기존 : ${fmt(g.oldTime)}\n   - 변경 후 : ${fmt(g.newTime)}`;
        }).join('\n');
    }
    // 14. 예비특보 취소 (발효 없이 예비특보가 소멸 — S10)
    //   사용자 경로(generateMessage)에 prelim_cancel 전용 제목이 없어 Fallback("📢 …알림")으로
    //   나가던 문제 수정. (관리자 경로 buildAdminTitle 에만 있던 "✅ 예비특보 취소" 문구를 사용자에도 적용)
    //   prelim_cancel 은 시간 없음(EVENT_TIME_FIELD=null), 자식 한정사도 없음(buildChildQualifier '').
    else if (templateId === 'prelim_cancel') {
        genTitle = `✅ ${typeName || '특보'} 예비특보 취소`;   // typeName 누락 방어(관리자 buildAdminTitle 과 동일 폴백)
        const allZones = [];
        items.forEach(i => i.zones.forEach(z => { if (!allZones.includes(z)) allZones.push(z); }));
        genBody = `ㅇ${allZones.map(z => decorateZone(z, '')).join(', ')}`;
    }
    // 14-b. 자식 단독 예비 취소 (§7.7.19) — 부모(발효중/예비 생존) 유지 + 자식 예비만 취소.
    //   제목은 부모 prelim_cancel 과 동일 문구(사용자 학습 유지), 본문 한정사 "(…만 취소)" 는
    //   buildChildQualifier 가 생성 — 부모가 아직 살아있으므로 "부모 해제" 오해 방지에 필수.
    //   [방어] childZones OFF 사용자는 한정사 없이 부모명만 남아 오해되므로 빈 본문 → 미발송
    //   (route 의 childZones 게이트가 1차 차단, 여기 빈본문은 2중 안전망 — child_time_* 와 동일).
    else if (templateId === 'child_prelim_cancel') {
        if (!showChildZones) return { title: '', body: '' };
        genTitle = `✅ ${typeName || '특보'} 예비특보 취소`;
        const allZones = [];
        items.forEach(i => i.zones.forEach(z => { if (!allZones.includes(z)) allZones.push(z); }));
        genBody = `ㅇ${allZones.map(z => decorateZone(z, '')).join(', ')}`;
    }
    // 14-c. 예고한 시간이 발표 없이 지남(2026-12-31 — 통보문 기준 묶음에만 있다, services/bulletin_push ④).
    //   사용자: 「여기에 어떤 해역의 예고시간이 지났는지를 명시해야할 것 같아」 — 해역과 예고시간을 적고, 취소로 읽히지 않게 끝줄을 단다.
    else if (templateId === 'prelim_lapsed' || templateId === 'child_prelim_lapsed') {
        if (templateId === 'child_prelim_lapsed' && !showChildZones) return { title: '', body: '' };   // 자식만의 소식 — 14-b 와 같은 까닭
        genTitle = `⏱ ${typeName || '특보'} 예비특보 시간 지남`;
        genBody = Object.entries(groupByTime(items, 'tmEf')).map(([time, zones]) => `ㅇ${zones.map(z => decorateZone(z, time)).join(', ')}\n   - 예고시간 : ${fmt(time)}`).join('\n')
            + '\n※ 특보 발표 없이 예고시간이 지났습니다. 이후 발표될 수 있습니다.';
    }
    // [격상 가능성 2026-12-05] 「풍랑경보·태풍특보로 변경될 가능성」 안내 — services/bulletin_escalation_push 가 만든 묶음.
    //   사용자 확정 문구: 제목 「🔺 풍랑 경보 격상 가능성」(내용이 바뀐 안내는 뒤에 「(시점 변경)」) · 「   - 예상시점 : …」(없으면 「정보 없음」) ·
    //   끝줄 「※ 기상청 통보문 기준 · 발효 여부와 시점은 바뀔 수 있음」(날씨해설이면 「기상청 단기 해상 전망 기준」, 태풍은 「태풍 진로에 따라 매우 유동적」).
    //   items = [{ zones, escWhen:'12월 8일 새벽(00시~06시)'|'', escSource:'통보문'|'단기전망'|'초단기전망' }] — 한 묶음의 출처는 하나다.
    else if (templateId === 'escalation' || templateId === 'escalation_change') {
        const typhoon = typeName === '태풍';
        genTitle = `🔺 ${typhoon ? '태풍 특보' : '풍랑 경보'} 격상 가능성` + (templateId === 'escalation_change' ? ' (시점 변경)' : '');
        const byWhen = new Map();
        (items || []).forEach((it) => { const w = String(it.escWhen || '').trim() || '정보 없음'; if (!byWhen.has(w)) byWhen.set(w, []); (it.zones || []).forEach((z) => { if (!byWhen.get(w).includes(z)) byWhen.get(w).push(z); }); });
        const src = ((items || [])[0] || {}).escSource;
        const from = src === '초단기전망' ? '기상청 초단기 해상 전망 기준' : src === '단기전망' ? '기상청 단기 해상 전망 기준' : '기상청 통보문 기준';
        genBody = [...byWhen].map(([w, zs]) => `ㅇ${zs.map(shown).join(', ')}\n   - 예상시점 : ${w}`).join('\n')
            + `\n※ ${from} · ${typhoon ? '태풍 진로에 따라 매우 유동적' : '발효 여부와 시점은 바뀔 수 있음'}`;
    }
    // Fallback
    else {
        genTitle = `📢 ${fullTitle} 알림`;
        genBody = items.map(i => i.zones.map(shown).join(', ')).join('\n');
    }

    return { title: genTitle, body: genBody };
}

// ============================================================================
// [v7] 관리자용 자식 정보 통합 푸시 (PARENT_PUSH_WITH_CHILDREN.md)
// ============================================================================
//
// 본 블록은 "부모 푸시 + 자식 정보 통합 (관리자 시범 적용)" 기능을 담당합니다.
//
// 핵심 설계 — Agent B 차별화 시각:
//   - 클래스 기반 (PushBuilder, PushSplitter) — 상태(시간 라벨, 부모/자식 정보,
//     누적 문자열) 를 메서드 단위로 캡슐화
//   - 단계별 try/catch — 외부에서 들어온 데이터 변형 (children 누락 등) 에 강건
//   - 테이블 기반 dispatch — eventType → handler 매핑 (switch/if-else 체인 회피)
//
// 일반 사용자 푸시 흐름 (push_sender.js / generateMessage 기존 분기) 는
// **변화 없음**. 본 블록은 audience='admin' 일 때만 활성화됩니다.
// ============================================================================

/** 부모 → 자식 타입 분류 (28 부모) — ZONE_MAPPING.md 의 그룹 정의 */
const PARENT_CHILD_TYPE = {
    // (A) 연안바다만
    '강원북부앞바다': 'connection',
    '강원중부앞바다': 'connection',
    '강원남부앞바다': 'connection',
    '경북북부앞바다': 'connection',
    '거제시동부앞바다': 'connection',
    '제주도북부앞바다': 'connection',
    '제주도남부앞바다': 'connection',
    '동해중부안쪽먼바다': 'connection',
    '남해서부서쪽먼바다': 'connection',
    '제주도동부앞바다': 'connection',
    '제주도서부앞바다': 'connection',

    // (B) 평수구역만
    '인천·경기북부앞바다': 'pyeongsu',
    '인천·경기남부앞바다': 'pyeongsu',
    '전북북부앞바다': 'pyeongsu',
    '전북남부앞바다': 'pyeongsu',
    '전남북부서해앞바다': 'pyeongsu',
    '전남중부서해앞바다': 'pyeongsu',
    '전남남부서해앞바다': 'pyeongsu',
    '전남서부남해앞바다': 'pyeongsu',
    '전남동부남해앞바다': 'pyeongsu',
    '충남북부앞바다': 'pyeongsu',
    '충남남부앞바다': 'pyeongsu',
    '서해남부남쪽안쪽먼바다': 'pyeongsu',

    // (C) 둘 다
    '울산앞바다': 'both',
    '경북남부앞바다': 'both',
    '경남중부남해앞바다': 'both',
    '부산앞바다': 'both',

    // [Followup Major-1] 경남서부남해앞바다 — mappings.js 의 자식 4종:
    //   '경남서부남해앞바다중동부평수구역', '경남서부남해앞바다중서부평수구역',
    //   '경남서부남해앞바다중남부평수구역', '경남서부남해앞바다중남해군연안바다'
    //  → 평수구역 3 + 연안바다 1 → 'both'
    '경남서부남해앞바다': 'both'
};

/** 자식 타입 → 라벨 */
const TYPE_LABEL = {
    connection: '연안바다',
    pyeongsu: '평수구역',
    both: '평수구역/연안바다'
};

/** 시간 라벨 매핑 — 본문 줄에 들어가는 prefix */
const TIME_LABEL_BY_EVENT = {
    publish: '발효예정',
    active: '해제예정',
    additional_active: '해제예정',
    child_prelim: '발효예정',     // 자식 단독 예비 발표 — 발효예정 시각(tmEf)
    prelim_cancel: null,        // 시간 없음
    child_prelim_cancel: null,  // 시간 없음 (§7.7.19 자식 단독 예비 취소)
    partial_release: null,      // 시간 없음
    release: null,              // 시간 없음
    level_upgrade_publish: '발효예정',
    level_upgrade_active: '해제예정',
    level_downgrade_publish: '발효예정',
    level_downgrade_active: '해제예정',
    type_upgrade_publish: '발효예정',
    type_upgrade_active: '해제예정',
    type_downgrade_publish: '발효예정',
    type_downgrade_active: '해제예정',
    time_ef_change: '발효예정',
    time_yn_change: '해제예정',
    time_yn_confirm: '해제예정',        // §7.7.20 — 해제예고 확정 (정식 해제 통보문)
    child_time_ef_change: '발효예정',   // 수정 #3 — 자식 단독 발효시각 변경
    child_time_yn_change: '해제예정'    // 수정 #3 — 자식 단독 해제시각 변경
};

/** 시간 키 — items 안의 어느 필드를 시간으로 쓰는가 */
const TIME_KEY_BY_EVENT = {
    publish: 'tmEf',
    active: 'tmYn',
    additional_active: 'tmYn',
    child_prelim: 'tmEf',        // 자식 단독 예비 발표 — 발효예정(tmEf)
    prelim_lapsed: 'tmEf',       // 예고시간 지남 — 그 예고시간(예비 시간창)
    child_prelim_lapsed: 'tmEf',
    level_upgrade_publish: 'tmEf',
    level_upgrade_active: 'tmYn',
    level_downgrade_publish: 'tmEf',
    level_downgrade_active: 'tmYn',
    type_upgrade_publish: 'tmEf',
    type_upgrade_active: 'tmYn',
    type_downgrade_publish: 'tmEf',
    type_downgrade_active: 'tmYn',
    time_ef_change: 'tmEf',
    time_yn_change: 'tmYn',
    time_yn_confirm: 'tmYn',        // §7.7.20 — 해제예고 확정
    child_time_ef_change: 'tmEf',   // 수정 #3 — 자식 단독 발효시각 변경
    child_time_yn_change: 'tmYn'    // 수정 #3 — 자식 단독 해제시각 변경
};

/**
 * [Synthesis Q] 자식 풀네임에서 부모명+'중' prefix 제거 (Agent C C1 흡수).
 *
 * 예: '제주도서부앞바다중북서연안바다' → '북서연안바다'
 *     '천수만평수구역' → '천수만평수구역' (prefix 없음 → 그대로)
 *
 * SPEC §2 의 "자식 풀네임 사용" 은 mappings.js 의 정식 식별자 기준이며,
 * 본문 표기 시에는 사용자 가독성을 위해 부모명 접두사를 제거한 short name 사용.
 */
function _stripParentPrefix(parent, child) {
    if (!parent || !child) return child || '';
    const pfx = parent + '중';
    return child.startsWith(pfx) ? child.substring(pfx.length) : child;
}

/**
 * 자식 한정사 빌더 — 부모 한 줄의 괄호 부분을 구성.
 *
 * @param {string} parent      — 부모 zone 이름 (예: '제주도서부앞바다')
 * @param {Object} childState  — 자식 발효 상태 정보
 *     {
 *       active:   string[],   // 현재 발효 중인 자식 fullName 들
 *       all:      string[],   // 부모 산하 모든 자식 fullName 들 (mappings 기반)
 *       added:    string[],   // 이번 사이클에 새로 추가된 자식 (additional_active)
 *       released: string[],   // 해제된 자식 (partial_release)
 *       allReleased: boolean  // 모든 자식이 한꺼번에 해제
 *     }
 * @param {string} eventType   — 이벤트 종류 (publish/active/release/...)
 * @returns {string}           — `(연안바다 포함)` / `(가파도연안바다만 해제)` 등.
 *                                 한정사가 필요 없으면 '' 반환.
 */
/** 시각 문자열에서 YYYYMMDD 8자리만 추출 (형식 혼재 흡수). 못 뽑으면 ''. */
function _ymdOf(timeStr) {
    const digits = String(timeStr || '').replace(/[^0-9]/g, '');
    return digits.length >= 8 ? digits.slice(0, 8) : '';
}

/** 범위형·시간대명 표기인가 (= 정확한 단일 시각이 아닌가). */
function _isRangeLike(timeStr) {
    const s = String(timeStr || '');
    return s.indexOf('~') !== -1 || s.indexOf('∼') !== -1 || s.indexOf('(') !== -1
        || /(오전|오후|새벽|밤|저녁|아침|낮)/.test(s);
}

/** 정확한 단일 시각이면 YYYYMMDDHHmm(12자리) 키, 아니면 ''(범위형·불완전). */
function _exactKeyOf(timeStr) {
    if (_isRangeLike(timeStr)) return '';
    const digits = String(timeStr || '').replace(/[^0-9]/g, '');
    return digits.length >= 12 ? digits.slice(0, 12) : '';
}

/**
 * [§7.7.26] "이번 특보에 해당하는 자식"만 남긴다.
 *
 * childState.active 는 "그 부모 아래 스냅샷에 존재하는 자식 전부"라, 이번 특보와 무관한
 * 자식(다른 날 발효 예정인 예비 등)까지 들어있다. 그대로 세면 "모든 … 포함" 같은 거짓
 * 단정이 나간다(2026-08-08 경북남부앞바다 실사고 — 8/9 예비인 평수구역을 8/8 주의보
 * 발효 알림에 "포함"으로 집계).
 *
 * 두 가지로 거른다 — 둘 다 "명백할 때만" 빼는 보수적 판정이다.
 *   ① 발효 계열 알림(tmYn 계열 = 이미 효력 발생)에서 아직 '예비'인 자식은 제외.
 *      발효되지 않은 자식을 "발효 포함"으로 세지 않는다.
 *   ② 자식 발효시각의 *날짜*가 부모와 다르면 제외 — 별개 특보다.
 *      같은 날 안의 시각 차이는 거르지 않는다(과대 제외 방지).
 *
 * meta 가 없으면(구 스냅샷·S-matrix 시뮬 경로) 종전과 100% 동일하게 전량 집계한다.
 *
 * @param {Object} safe       childState (meta/parentEfUpcoming/parentEfActive 포함 가능)
 * @param {string[]} active   현재 자식 fullName 배열
 * @param {string} eventType  이벤트 종류 (TIME_KEY_BY_EVENT 로 예비/발효 단계 판정)
 * @returns {string[]}        이번 특보에 해당하는 자식만
 */
function _relevantChildren(safe, active, eventType) {
    const meta = safe && safe.meta;
    if (!meta || typeof meta !== 'object') return active;   // 하위호환 — 종전 동작
    // TIME_KEY_BY_EVENT 단일 출처: tmEf 계열 = 아직 효력 전(예비/발표), tmYn 계열 = 이미 효력 발생.
    const isUpcomingStage = TIME_KEY_BY_EVENT[eventType] === 'tmEf';
    const parentEf = isUpcomingStage
        ? (safe.parentEfUpcoming || safe.parentEfActive || '')
        : (safe.parentEfActive || safe.parentEfUpcoming || '');
    const parentYmd = _ymdOf(parentEf);
    // 1단계 — ①등급 + ②날짜. 둘 다 "명백한" 판정이라 결과가 비어도 그대로 쓴다
    //   (전원 제외 = "이번 특보엔 자식 없음" 이 사실이므로 "미발표/미발효" 단정이 옳다).
    const coarse = active.filter((cn) => {
        const m = meta[cn];
        if (!m) return true;                                  // 메타 없는 자식 → 종전대로 포함
        // [C1] MMIS 가 실제로 주지 않은 자식(디바운스 carry 등 스냅샷 잔존분)은 집계 제외.
        //   meta.live 가 없는 구 스냅샷은 undefined → 검사 건너뜀(하위호환).
        if (m.live === false) return false;
        if (!isUpcomingStage && m.lvl === '예비') return false;   // ② 발효 알림 + 예비 자식
        // [2026-08-09] ②·②' 는 **예비 자식에만** 적용한다.
        //   이미 발효중인 자식은 "지금 효력이 있다"는 사실 자체가 이번 특보 소속의 근거이고,
        //   그 tmEf 는 과거값이라 소속 판정의 근거가 못 된다. 실제로 MMIS 는 발효중 자식에
        //   낡은 tmEf 를 주기도 한다 — 경북북부앞바다중연안바다 실측(8/8 발효중인데 tmEf=5/21,
        //   MMIS 원본 확인). 이걸 날짜 규칙에 태우면 "(연안바다 미발효)" 라는 거짓 단정이 나간다.
        if (m.lvl !== '예비') return true;
        const childYmd = _ymdOf(m.tmEf);
        if (parentYmd && childYmd && childYmd !== parentYmd) return false;   // ② 다른 날 = 별개 특보
        return true;
    });
    // 2단계 — ②' 같은 날 안의 시각 대조. **양쪽 모두 정확시각일 때만** 적용한다.
    //   한쪽이라도 범위형이면(같은 특보인데 부모=정확·자식=범위 인 경우가 흔하다) 건너뛴다 —
    //   문자열이 달라 멀쩡한 자식을 지우는 오제외를 막기 위함.
    const parentExact = _exactKeyOf(parentEf);
    if (!parentExact) return coarse;
    const fine = coarse.filter((cn) => {
        const m = meta[cn];
        if (!m) return true;
        if (m.lvl !== '예비') return true;                     // 발효중 자식은 시각 대조 비대상(위 ②와 동일 사유)
        const childExact = _exactKeyOf(m.tmEf);
        if (!childExact) return true;                         // 자식이 범위형 → 날짜 판정에 맡김
        return childExact === parentExact;
    });
    // 시각 대조만으로 전원이 빠지면 판정을 신뢰하지 않는다 — 거짓 "미발표/미발효" 단정 방지.
    //   (①②로 이미 걸러진 게 아니라 미세 시각차로만 비었다는 뜻이므로 1단계 결과로 되돌린다.)
    return fine.length > 0 ? fine : coarse;
}

function buildChildQualifier(parent, childState, eventType) {
    try {
        const ptype = PARENT_CHILD_TYPE[parent];
        // [버그수정] 자식(연안바다/평수구역)이 아예 없는 부모(먼바다 등 — 매트릭스 미등록)는
        //   한정사를 붙이지 않는다. 과거엔 label 이 '연안바다' 로 fallback 되어
        //   자식 없는 동해남부북쪽바깥먼바다에도 "(연안바다 미발효)" 가 붙던 버그.
        if (!ptype) return '';
        const label = TYPE_LABEL[ptype] || '연안바다';
        const safe = childState || {};
        const all = Array.isArray(safe.all) ? safe.all : [];
        // [§7.7.26] 스냅샷의 자식 전부가 아니라 "이번 특보에 해당하는 자식"만 집계한다.
        //   meta 미동봉 경로는 _relevantChildren 이 원본을 그대로 돌려주어 종전 동작 유지.
        const active = _relevantChildren(safe, Array.isArray(safe.active) ? safe.active : [], eventType);
        const added = Array.isArray(safe.added) ? safe.added : [];
        const released = Array.isArray(safe.released) ? safe.released : [];

        // [2026-07-18 실사고] 자식 정보 '미상' 게이트 — 부모가 GAP 보강(ef/list·warn/latest)으로만
        //   먼저 알려진 전이 창에서는 자식 목록이 빈 것이 "미발표 확정"이 아니라 "아직 안 옴"이다
        //   (7/18 05:12 "(평수구역 미발표)" 발송 2분 뒤 자식 4곳 합류 실측 — 오표기).
        //   미상이면 어떤 단정 한정사("미발표/미발효/격상 없음")도 붙이지 않는다 — 모르면 침묵.
        //   자식이 하나라도 확인되면(active>0) 이 게이트는 통과하지 않으므로 기존 표기 전부 불변.
        if (safe.unknown === true && active.length === 0 && added.length === 0 && released.length === 0) {
            return '';
        }

        // 부모+자식 동시 해제: 부모명만, 한정사 없음 (S13)
        if (eventType === 'release') return '';

        // 예비특보 취소: 부모명만 (S10)
        if (eventType === 'prelim_cancel') return '';

        // 자식 단독 예비 취소 (§7.7.19) — 취소된 예비 자식만 "(북동연안바다만 취소)".
        //   부모는 여전히 발효중/예비 생존이므로 "부모 해제" 오해 방지를 위해 한정사 필수.
        if (eventType === 'child_prelim_cancel') {
            if (released.length > 0) {
                const shown = released.map(c => _stripParentPrefix(parent, c));
                return `(${shown.join(', ')}만 취소)`;
            }
            return '';
        }

        // 자식만 해제 (S11, S12) — partial_release
        if (eventType === 'partial_release') {
            if (safe.allReleased || released.length === all.length && all.length > 0) {
                return `(모든 ${label} 해제)`;
            }
            if (released.length > 0) {
                const shown = released.map(c => _stripParentPrefix(parent, c));
                return `(${shown.join(', ')}만 해제)`;
            }
            return '';
        }

        // 시각 연장 (ef_extend, yn_extend): 자식 단독 연장이면 연장된 자식만 나열.
        //   childState.extended 가 있으면 그 자식들만 "(가파도연안바다)" 형태.
        //   없으면(부모 동반 연장) 아래 일반 로직으로 → "(모든 연안바다 포함)" 등.
        if (eventType === 'ef_extend' || eventType === 'yn_extend') {
            const extended = Array.isArray(safe.extended) ? safe.extended : [];
            if (extended.length > 0) {
                const shown = extended.map(c => _stripParentPrefix(parent, c));
                return `(${shown.join(', ')})`;
            }
        }

        // 추가 발효 (S8, S9): 자식만 추가
        if (eventType === 'additional_active') {
            if (added.length > 0) {
                const shown = added.map(c => _stripParentPrefix(parent, c));
                return `(${shown.join(', ')} 추가 발효)`;
            }
            return '';
        }

        // [자식 단독 예비 발표] child_prelim: 발표(예비)된 자식만 "(가파도연안바다)" 로 나열.
        //   [수정 #1] 제목이 "📢 …주의보 발표"(이미 '발표')·통보문도 "…발표"인데 한정사가 "발표 예정"이면
        //   '발표(이미 함)'+'발표 예정(아직)' 모순. 실제 '예정'인 것은 발효이며 발효예정 시각은 본문 라벨로
        //   별도 표시되므로, 한정사는 자식명만 단순·명확히 표기.
        if (eventType === 'child_prelim') {
            if (added.length > 0) {
                const shown = added.map(c => _stripParentPrefix(parent, c));
                return `(${shown.join(', ')} 추가 발표)`;
            }
            return '';
        }

        // 등급/종류 격상·격하 — 자식 동반 X 시 "(X 격상/격하 없음)" (S15/S17/S19/S21)
        const isLevelChange =
            eventType === 'level_upgrade_publish' || eventType === 'level_upgrade_active' ||
            eventType === 'level_downgrade_publish' || eventType === 'level_downgrade_active' ||
            eventType === 'type_upgrade_publish' || eventType === 'type_upgrade_active' ||
            eventType === 'type_downgrade_publish' || eventType === 'type_downgrade_active';
        const isDown =
            eventType === 'level_downgrade_publish' || eventType === 'level_downgrade_active' ||
            eventType === 'type_downgrade_publish' || eventType === 'type_downgrade_active';
        if (isLevelChange && active.length === 0) {
            return `(${label} ${isDown ? '격하' : '격상'} 없음)`;
        }

        // 자식만 시각 변경 (S24/S25, 수정 #3 S-CHILD-TIMECH)
        //   사용자 경로는 child_time_ef_change/child_time_yn_change(부모 불변 전용 신규 templateId),
        //   admin 비활성 경로는 time_ef_change/time_yn_change + parentTimeUnchanged. 둘 다 동일 한정사.
        //   변경된 자식만 한정해 나열(timeChanged 있으면 그 집합, 없으면 active 전체) — "(가파도연안바다만 시각 변경)".
        if ((eventType === 'time_ef_change' || eventType === 'time_yn_change' ||
             eventType === 'child_time_ef_change' || eventType === 'child_time_yn_change') &&
            safe.parentTimeUnchanged === true && active.length > 0) {
            const changed = Array.isArray(safe.timeChanged) && safe.timeChanged.length > 0
                ? safe.timeChanged.filter(c => active.includes(c))
                : active;
            const names = (changed.length > 0 ? changed : active).map(c => _stripParentPrefix(parent, c));
            return `(${names.join(', ')}만 시각 변경)`;
        }

        // ----- 발표/발효/시각변경/격상격하 — 자식 발효 매트릭스 -----
        // 부모만, 자식 미포함
        //   [수정 #2] 단계에 따라 "미발표"(예비/발효예정 단계)·"미발효"(효력/발효 단계)를 구분.
        //   단계 판정은 TIME_KEY_BY_EVENT(단일 출처): tmEf(발효예정) 계열이면 아직 효력 전 → "미발표",
        //   tmYn(해제예정) 계열이면 이미 효력 발생 → "미발효". (격상격하·자식포함 분기는 위에서 이미
        //   return 되므로, 이 분기에 도달하는 eventType 은 publish/active/time_ef_change/time_yn_change 뿐이다.)
        //   · publish(tmEf)·time_ef_change(tmEf) → 미발표   · active(tmYn)·time_yn_change(tmYn) → 미발효
        if (active.length === 0) {
            const stageWord = TIME_KEY_BY_EVENT[eventType] === 'tmEf' ? '미발표' : '미발효';
            return `(${label} ${stageWord})`;
        }

        // 부모 + 모든 자식
        if (all.length > 0 && active.length === all.length) {
            // 자식 1개짜리 부모는 "(평수구역 포함)" 형태 (S3)
            if (all.length === 1) {
                return `(${label} 포함)`;
            }
            return `(모든 ${label} 포함)`;
        }

        // 부모 + 자식 일부 (자식 이름 나열)
        if (active.length > 0) {
            const shown = active.map(c => _stripParentPrefix(parent, c));
            return `(${shown.join(', ')} 포함)`;
        }

        return '';
    } catch (err) {
        console.warn('[push_helpers] buildChildQualifier 실패 — 빈 한정사로 폴백:', err && err.message);
        return '';
    }
}

/**
 * PushBuilder — 한 시간 그룹의 본문 (부모 줄 묶음) 을 만든다.
 *
 *   사용 예:
 *     const b = new PushBuilder(eventType);
 *     b.addParent({ name, qualifier, time });
 *     b.addParent(...)
 *     const lines = b.renderLines();   // 시간 라벨 1줄 + 부모 줄 N
 */
class PushBuilder {
    constructor(eventType) {
        this.eventType = eventType;
        this.timeLabel = TIME_LABEL_BY_EVENT[eventType] || null;
        this.parents = [];  // { name, qualifier, time }
    }

    addParent({ name, qualifier, time }) {
        this.parents.push({ name, qualifier: qualifier || '', time: time || '' });
    }

    /**
     * 같은 시간(time) 끼리 묶어 렌더링.
     * 반환: 시간 그룹별 본문 string[] (각 그룹 안엔 부모줄들 + 시간 라벨 1줄)
     */
    renderTimeGroups(fmtFn) {
        // [작업2c] 사용자 푸시 양식 통일 — 부모를 ㅇ 줄마다 나누지 않고
        //   단일 ㅇ 아래 ", " 로 결합한다 (자식 한정사는 각 부모 옆 괄호로 유지).
        //   예: ㅇ제주도서부앞바다(연안바다 포함), 인천·경기북부앞바다(평수구역 포함)
        if (this.timeLabel === null) {
            // 시간 라벨 없는 이벤트 (해제/예비취소 등) — 부모들을 콤마결합 1줄
            const joined = this.parents.map(p => `${p.name}${p.qualifier}`).join(', ');
            return [`ㅇ${joined}`];
        }
        // 시간별 그룹화 (삽입 순서 유지)
        const groups = new Map();
        for (const p of this.parents) {
            const key = p.time || '미정';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(`${p.name}${p.qualifier}`);
        }
        const bodies = [];
        for (const [time, entries] of groups) {
            const body = [
                `ㅇ${entries.join(', ')}`,
                `   - ${this.timeLabel} : ${fmtFn(time)}`
            ].join('\n');
            bodies.push(body);
        }
        return bodies;
    }
}

/**
 * PushSplitter — Greedy first-fit 분할 (v7 알고리즘).
 *
 *   사용 예:
 *     const s = new PushSplitter({ effectiveMax: 165 });
 *     for (body of groupBodies) s.feed(body);
 *     const pushes = s.flush();        // string[] — 각 1건 푸시 본문
 */
class PushSplitter {
    constructor(opts = {}) {
        this.MAX_BODY = opts.maxBody || 200;
        // 제목 + (n/N) 등 안전 마진. spec §7 의 EFFECTIVE_MAX=165 기본.
        this.EFFECTIVE_MAX = opts.effectiveMax || 165;
        this.current = '';
        this.pushes = [];
    }

    /** 한 시간 그룹 본문을 받아 누적. greedy first-fit. */
    feed(groupBody) {
        if (!groupBody) return;
        const sep = this.current ? 1 : 0; // '\n'
        const projected = this.current.length + sep + groupBody.length;
        if (projected <= this.EFFECTIVE_MAX) {
            this.current = this.current ? (this.current + '\n' + groupBody) : groupBody;
            return;
        }
        // 못 들어감 → 현재 버퍼 확정 후 새로 시도
        if (this.current) {
            this.pushes.push(this.current);
            this.current = '';
        }
        if (groupBody.length > this.EFFECTIVE_MAX) {
            // 한 시간 그룹 단독으로 한도 초과 → 줄(부모) 단위 분할
            const lines = groupBody.split('\n');
            // 시간 라벨 줄(첫 글자가 공백) 추출 — 매 청크에 반복 부착
            const timeLine = lines.find(l => l.startsWith('   - ')) || '';
            const parentLines = lines.filter(l => !l.startsWith('   - '));
            let buf = [];
            let bufLen = 0;
            const flushBuf = () => {
                if (buf.length === 0) return;
                const body = (timeLine ? buf.concat(timeLine) : buf).join('\n');
                this.pushes.push(body);
                buf = [];
                bufLen = 0;
            };
            for (const pl of parentLines) {
                const projLen = bufLen + (buf.length ? 1 : 0) + pl.length
                                + (timeLine ? 1 + timeLine.length : 0);
                if (buf.length > 0 && projLen > this.EFFECTIVE_MAX) {
                    flushBuf();
                }
                buf.push(pl);
                bufLen += (buf.length === 1 ? 0 : 1) + pl.length;
            }
            flushBuf();
        } else {
            this.current = groupBody;
        }
    }

    flush() {
        if (this.current) {
            this.pushes.push(this.current);
            this.current = '';
        }
        return this.pushes.slice();
    }
}

/**
 * 시각 포맷 — generateMessage 안의 fmt() 와 동일 규칙. 모듈 외부 사용 가능하도록 노출.
 */
function fmtTime(str) {
    if (!str) return '미정';
    // [표시 포맷 통일] 관리자 분할 푸시(buildSplitPushes)도 사용자 푸시와 동일 규칙 적용:
    //   "M월 D일(라벨) H시 / Hs시~He시" (월·시단위·상대일자·범위 보정).
    return formatWarnTimeKST(str);
}

/**
 * 제목 빌더 — 관리자 푸시 제목 (이벤트별 이모지 + 종류/등급).
 * 사용자 푸시 제목 형식과 호환 (CHILD_TITLE_SUFFIX 미부착).
 *
 * @param {Object} payload
 *     {
 *       eventType, typeName, level, prevLevel, prevTypeName
 *     }
 */
function buildAdminTitle(payload) {
    const { eventType, typeName, level, prevLevel, prevTypeName } = payload || {};
    const effLevel = level === '예비' ? '주의보' : (level || '');
    const effPrev = prevLevel === '예비' ? '주의보' : (prevLevel || '');
    const tp = typeName || '특보';
    const full = `${tp}${effLevel ? ' ' + effLevel : ''}`.trim();

    // 이벤트별 제목 핸들러 — 테이블 dispatch
    const TITLE_DISPATCH = {
        publish:            () => `📢 ${full} 발표`,
        active:             () => `🚨 ${full} 발효`,
        additional_active:  () => `📢 ${full} 추가 발효`,
        prelim_cancel:      () => `✅ ${tp} 예비특보 취소`,
        partial_release:    () => `✅ ${full} 일부 해제`,
        release:            () => `✅ ${full} 해제`,
        level_upgrade_publish:   () => `📢 ${tp} ${effPrev || '주의보'}→${effLevel} 격상 발표`,
        level_upgrade_active:    () => `🚨 ${tp} ${effPrev || '주의보'}→${effLevel} 격상 발효`,
        level_downgrade_publish: () => `📢 ${tp} ${effPrev || '경보'}→${effLevel} 격하 발표`,
        level_downgrade_active:  () => `🔻 ${tp} ${effPrev || '경보'}→${effLevel} 격하 발효`,
        // 종류 격상/격하 — spec 예시 형식: "풍랑경보→태풍주의보 격상 발효" (이전/이후 모두 종류+등급 공백 없이)
        type_upgrade_publish:   () => `📢 ${(prevTypeName || '') + (effPrev || '')}→${tp + effLevel} 격상 발표`,
        type_upgrade_active:    () => `🚨 ${(prevTypeName || '') + (effPrev || '')}→${tp + effLevel} 격상 발효`,
        type_downgrade_publish: () => `📢 ${(prevTypeName || '') + (effPrev || '')}→${tp + effLevel} 격하 발표`,
        type_downgrade_active:  () => `🔻 ${(prevTypeName || '') + (effPrev || '')}→${tp + effLevel} 격하 발효`,
        time_ef_change:     () => `🕐 발효시각 변경`,
        time_yn_change:     () => `🕐 해제시각 변경`,
        // 수정 #3 — 자식 단독 시각 변경 (부모 불변). 한정사 "(…만 시각 변경)" 동반.
        child_time_ef_change: () => `🕐 발효시각 변경`,
        child_time_yn_change: () => `🕐 해제시각 변경`
    };
    const fn = TITLE_DISPATCH[eventType];
    return fn ? fn() : `📢 ${full} 알림`;
}

/**
 * 분할 푸시 빌더 — 자식 정보 포함, v7 알고리즘 적용.
 *
 * @param {string} eventType
 * @param {Array<{ parent, childState, time }>} parentEntries
 *     - parent: 부모 zone 이름
 *     - childState: buildChildQualifier 의 두 번째 인자
 *     - time: tmEf/tmYn (이벤트에 따라 다름)
 * @param {Object} opts
 *     - typeName, level, prevLevel, prevTypeName  (제목 구성용)
 *     - audience: 'admin'|'user' (기본 'admin')
 *     - maxBody, effectiveMax (분할 한도)
 * @returns {Array<{ title, body }>}
 */
function buildSplitPushes(eventType, parentEntries, opts = {}) {
    const audience = opts.audience || 'admin';

    // user 경로는 본 함수 사용 안 함 (사용자는 기존 generateMessage 그대로)
    if (audience !== 'admin') {
        console.warn('[push_helpers] buildSplitPushes 는 audience=admin 전용. fallback.');
    }

    const effMax = opts.effectiveMax || 165;

    // [Followup Major-2] 부모 한 줄 boundary 분할
    //   한 부모의 자식 한정사가 너무 길어 단일 줄로 effMax 초과 시,
    //   같은 부모를 여러 줄로 쪼개 표시한다 (자식 set 분할).
    //   예: ㅇX앞바다(자식1, 자식2, 자식3 포함)
    //       ㅇX앞바다(자식4, 자식5 포함)
    const expandedEntries = [];
    for (const e of (parentEntries || [])) {
        const qual = buildChildQualifier(e.parent, e.childState, eventType);
        const fullLine = `ㅇ${e.parent}${qual}`;
        if (fullLine.length <= effMax) {
            expandedEntries.push({ parent: e.parent, qualifier: qual, time: e.time });
            continue;
        }
        // 한 줄이 너무 길다 — 자식 active 를 분할해 같은 부모를 N 줄로.
        // 자식 set 변화/시각변경 이벤트가 아닌 일반 매트릭스에서만 적용
        //   (qualifier 형식이 '(자식1, 자식2 포함)' 류일 때).
        const cs = e.childState || {};
        const active = Array.isArray(cs.active) ? cs.active.slice() : [];
        if (active.length <= 1) {
            // 분할 불가 — 그대로 둠 (PushSplitter 가 따로 부담)
            expandedEntries.push({ parent: e.parent, qualifier: qual, time: e.time });
            continue;
        }
        // 절반씩 분할 — 각 청크에 대해 임시 childState 로 한정사 재생성
        // 분할 후에도 너무 길면 더 잘게 분할 (재귀적으로 절반씩).
        const chunkChildState = (childrenSubset) => Object.assign({}, cs, { active: childrenSubset });
        const tryLine = (subset) => {
            const q = buildChildQualifier(e.parent, chunkChildState(subset), eventType);
            return { qual: q, line: `ㅇ${e.parent}${q}`, subset };
        };
        // 이분탐색이 아닌 균등 분할: 1/2, 1/3, 1/4 … 모든 청크가 effMax 이내가 될 때까지.
        let parts = 1;
        let chunks = [active.slice()];
        let fitOk = false;
        while (parts <= active.length) {
            parts++;
            const sz = Math.ceil(active.length / parts);
            chunks = [];
            for (let i = 0; i < active.length; i += sz) chunks.push(active.slice(i, i + sz));
            // 모든 청크가 effMax 이내인지 확인
            const allOk = chunks.every(ch => tryLine(ch).line.length <= effMax);
            if (allOk) { fitOk = true; break; }
            if (parts >= active.length) break;
        }
        if (!fitOk) {
            // 최종 폴백 — 자식 1개씩 분할 (모두 effMax 초과해도 그대로 발송)
            chunks = active.map(c => [c]);
        }
        for (const ch of chunks) {
            const { qual: q2 } = tryLine(ch);
            expandedEntries.push({ parent: e.parent, qualifier: q2, time: e.time });
        }
    }

    // 1) PushBuilder 로 부모 줄 → 시간 그룹 본문 변환
    const builder = new PushBuilder(eventType);
    for (const ex of expandedEntries) {
        builder.addParent({ name: ZONE_SPLIT.displayName(ex.parent), qualifier: ex.qualifier, time: ex.time });   // 관리자 알림 글도 보이는 이름(「전남광주…」 — 2026-11-28)
    }
    const groupBodies = builder.renderTimeGroups(fmtTime);

    // 2) PushSplitter 로 200자 한도 분할
    const splitter = new PushSplitter({
        maxBody: opts.maxBody || 200,
        effectiveMax: opts.effectiveMax || 165
    });
    for (const gb of groupBodies) splitter.feed(gb);
    const bodies = splitter.flush();

    // 3) 제목 + (n/N) 부착
    const baseTitle = buildAdminTitle({
        eventType,
        typeName: opts.typeName,
        level: opts.level,
        prevLevel: opts.prevLevel,
        prevTypeName: opts.prevTypeName
    });
    const N = bodies.length;
    return bodies.map((body, i) => ({
        title: N > 1 ? `${baseTitle} (${i + 1}/${N})` : baseTitle,
        body
    }));
}

/**
 * 긴 본문을 ㅇ(부모) 블록 경계에서 분할 — 사용자 푸시용 (n/N) 페이지네이션.
 *   기존 PushSplitter 와 동일한 165자 한도/(n/N) 규칙. ㅇ 블록은 쪼개지 않음.
 *   @returns {{title, body}[]}
 */
/** [2026-07-13 실사고 보강] 한 블록(한 시간그룹)이 단독으로 한도를 넘는 경우 —
 *  해역 목록을 쉼표 단위로 쪼개 여러 블록으로 나누고, 시각 줄("- 발효예정 : …")은
 *  각 조각에 복제한다. 자식 한정사 괄호 안의 쉼표("(북동연안바다, 우도연안바다 포함)")
 *  는 괄호 깊이 추적으로 보호. 단일 해역이 스스로 큰 경우는 그대로 둔다(폴백). */
function _splitOversizedBlock(block, EFF) {
    if (block.length <= EFF || !block.startsWith('ㅇ')) return [block];
    const nl = block.indexOf('\n');
    const head = nl === -1 ? block : block.slice(0, nl);   // 'ㅇ해역1(한정사), 해역2, …'
    const tail = nl === -1 ? '' : block.slice(nl);          // '\n   - 발효예정 : …' (여러 줄 가능)
    const zones = [];
    let cur = '', depth = 0;
    for (const ch of head.slice(1)) {
        if (ch === '(') depth++;
        else if (ch === ')') depth = Math.max(0, depth - 1);
        if (ch === ',' && depth === 0) { if (cur.trim()) zones.push(cur.trim()); cur = ''; }
        else cur += ch;
    }
    if (cur.trim()) zones.push(cur.trim());
    if (zones.length <= 1) return [block];
    const lenOf = (arr) => ('ㅇ' + arr.join(', ') + tail).length;
    const chunks = [];
    let buf = [];
    for (const z of zones) {
        if (buf.length && lenOf(buf.concat(z)) > EFF) { chunks.push(buf); buf = [z]; }
        else buf.push(z);
    }
    if (buf.length) chunks.push(buf);
    return chunks.map(c => 'ㅇ' + c.join(', ') + tail);
}

function paginateByZoneBlocks(baseTitle, body, opts = {}) {
    const EFF = opts.effectiveMax || 165;
    if (!body) return [{ title: baseTitle, body: '' }];
    // ㅇ 로 시작하는 줄을 블록 시작으로 — 블록 = ㅇ줄 + 뒤따르는 비-ㅇ줄
    const lines = body.split('\n');
    let blocks = [];
    let cur = null;
    for (const ln of lines) {
        if (ln.startsWith('ㅇ')) { if (cur) blocks.push(cur); cur = ln; }
        else { cur = cur == null ? ln : cur + '\n' + ln; }
    }
    if (cur != null) blocks.push(cur);
    // [실사고 보강] 단독 초과 블록은 해역 단위로 선분할 (시각 줄 복제)
    blocks = blocks.flatMap(b => _splitOversizedBlock(b, EFF));
    // greedy 패킹
    const pages = [];
    let buf = '';
    for (const b of blocks) {
        const proj = buf ? buf.length + 1 + b.length : b.length;
        if (buf && proj > EFF) { pages.push(buf); buf = b; }
        else buf = buf ? buf + '\n' + b : b;
    }
    if (buf) pages.push(buf);
    const N = pages.length;
    return pages.map((pg, i) => ({
        title: N > 1 ? `${baseTitle} (${i + 1}/${N})` : baseTitle,
        body: pg
    }));
}

module.exports = {
    ZONE_HIERARCHY,
    expandToMinorZones,
    getMatchedZones,
    generateMessage,
    paginateByZoneBlocks,
    // v7 신규 — 관리자 자식 정보 통합 푸시
    PARENT_CHILD_TYPE,
    TYPE_LABEL,
    TIME_LABEL_BY_EVENT,
    TIME_KEY_BY_EVENT,
    buildChildQualifier,
    _relevantChildren,   // §7.7.26 테스트 노출 (자식 정합 필터)
    buildAdminTitle,
    buildSplitPushes,
    fmtTime,
    formatWarnTimeKST,
    PushBuilder,
    PushSplitter
};
