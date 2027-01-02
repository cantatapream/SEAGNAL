/**
 * ============================================================================
 * 파일명: services/weather_alerts_tree.js
 * 역할: 앱이 읽는 특보현황 파일(data/weather_alerts.json)의 「해역 나무」를 만들고 쓴다.
 *       ① 빈 나무 뼈대(동해·서해·남해·제주도 → 해상 → 앞바다·먼바다 → 해역)
 *       ② 해역별 특보 상태 묶음(부모·다가오는 특보·자식) → 나무
 *       ③ 나무 두 그루(직전·지금)를 파일로 쓰기(지난 기록·메타 칸은 디스크 값 보존, 임시 파일 → 이름 바꾸기)
 *
 * [연계]
 *   - 사용하는 파일 : config/zone_split.js(새 구역 이름 — 뼈대의 제주도남서쪽·남동쪽바깥먼바다)
 *   - 나를 쓰는 곳  : services/bulletin_status.js toTree(통보문 기준 나무 — buildZoneTree) ·
 *                     services/bulletin_live.js tick(통보문 기준 나무를 앱 파일에 — writeTrees) ·
 *                     marine_warning_crawler.js(종전 이름 _buildZoneTreeFromSnapshot·_writeWeatherAlertsTrees 등으로 받아 쓴다)
 *   - 쓰는 파일     : data/weather_alerts.json → routes/weather.js GET /api/weather-alerts · services/cache_manager(mtime) 등 이 파일을 읽는 모든 곳
 *   - 서버 API      : 없음(직접 창구 없음)   - 마크업 : 없음
 *   - 옮긴 까닭     : 2027-01-02 MMIS 걷어내기 1단계 — 종전에는 marine_warning_crawler.js 안에 있어 통보문 기준 코드가 그 수집기 파일을
 *                     불러야 했다(사용자 2026-11-18 「mmis와 엮이면 안될 것」 · 2027-01-02 「통보문 기준 수집방식에는 절대 영향을 미치면 안돼」).
 *                     함수 본문은 이름만 바꾸고 그대로 옮겼다(동작 변화 없음). 본문 주석의 「mmis」는 이 코드가 만들어진 때의 설명이다.
 *   - 알아 둘 것    : buildZoneTree 는 칸마다 source:'MARINE_MMIS' 를 적는다(종전 그대로). 통보문 기준은 bulletin_status.toTree 가 'BULLETIN' 으로 바꿔 적는다.
 *   - 검사          : scripts/test_bulletin_no_mmis.js(옮긴 것이 수집기 쪽 이름과 같은 함수인지) · test_bulletin_status · test_bulletin_live · test_zone_split · test_traffic_history
 *
 * [로드 순서] 서버 모듈 — require 시점 부작용 없음(파일은 writeTrees 를 부를 때만 쓴다).
 * ============================================================================
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ZONE_SPLIT = require('../config/zone_split');

/** 앱이 읽는 특보현황 파일. */
const WEATHER_ALERTS_FILE = path.join(__dirname, '..', 'data', 'weather_alerts.json');

/** weather_alerts.json zone tree skeleton — 기존 weather_alerts_crawler.createZoneStructure() 와 동일. */
function createZoneSkeleton() {
    const leaf = (children) => ({ current: null, upcoming: null, history: [], children: children || {} });
    return {
        "동해": {
            "동해남부해상": {
                "동해남부앞바다": {
                    "울산앞바다": leaf({ "울산앞바다중평수구역": null, "울산앞바다중연안바다": null }),
                    "경북남부앞바다": leaf({ "경북남부앞바다중평수구역": null, "경북남부앞바다중연안바다": null }),
                    "경북북부앞바다": leaf({ "경북북부앞바다중연안바다": null })
                },
                "동해남부먼바다": {
                    "동해남부남쪽안쪽먼바다": leaf(),
                    "동해남부남쪽바깥먼바다": leaf(),
                    "동해남부북쪽안쪽먼바다": leaf(),
                    "동해남부북쪽바깥먼바다": leaf()
                }
            },
            "동해중부해상": {
                "동해중부앞바다": {
                    "강원북부앞바다": leaf({ "강원북부앞바다중연안바다": null }),
                    "강원중부앞바다": leaf({ "강원중부앞바다중연안바다": null }),
                    "강원남부앞바다": leaf({ "강원남부앞바다중연안바다": null })
                },
                "동해중부먼바다": {
                    "동해중부안쪽먼바다": leaf({ "울릉도울릉읍연안바다": null, "울릉도서면연안바다": null, "울릉도북면연안바다": null }),
                    "동해중부바깥먼바다": leaf()
                }
            }
        },
        "서해": {
            "서해남부해상": {
                "서해남부앞바다": {
                    "전북북부앞바다": leaf({ "전북북부앞바다중평수구역": null }),
                    "전북남부앞바다": leaf({ "전북남부앞바다중평수구역": null }),
                    "전남북부서해앞바다": leaf({ "전남북부서해앞바다중평수구역": null }),
                    "전남중부서해앞바다": leaf({ "전남중부서해앞바다중먼평수구역": null, "전남중부서해앞바다중앞평수구역": null }),
                    "전남남부서해앞바다": leaf({ "전남남부서해앞바다중평수구역": null })
                },
                "서해남부먼바다": {
                    "서해남부북쪽안쪽먼바다": leaf(),
                    "서해남부북쪽바깥먼바다": leaf(),
                    "서해남부남쪽안쪽먼바다": leaf({ "서해남부남쪽안쪽먼바다중조도부근평수구역": null }),
                    "서해남부남쪽바깥먼바다": leaf()
                }
            },
            "서해중부해상": {
                "서해중부앞바다": {
                    "인천·경기북부앞바다": leaf({ "인천·경기북부앞바다중평수구역": null }),
                    "인천·경기남부앞바다": leaf({ "인천·경기남부앞바다중먼평수구역": null, "인천·경기남부앞바다중북부앞평수구역": null, "인천·경기남부앞바다중남부앞평수구역": null }),
                    "충남북부앞바다": leaf({ "천수만평수구역": null, "안면도서쪽평수구역": null, "당진평수구역": null, "태안·서산북쪽평수구역": null }),
                    "충남남부앞바다": leaf({ "충남남부앞바다중평수구역": null })
                },
                // [구역 개편2 2026-11-28] 서해중부안쪽·바깥 → 북쪽·남쪽 안쪽·바깥 4개(config/zone_split.SPLIT2 — 늘 적용)
                "서해중부먼바다": {
                    "서해중부북쪽안쪽먼바다": leaf(),
                    "서해중부북쪽바깥먼바다": leaf(),
                    "서해중부남쪽안쪽먼바다": leaf(),
                    "서해중부남쪽바깥먼바다": leaf()
                }
            }
        },
        "남해": {
            "남해동부해상": {
                "남해동부앞바다": {
                    "부산앞바다": leaf({ "부산앞바다중동부평수구역": null, "부산앞바다중서부평수구역": null, "부산앞바다중연안바다": null }),
                    "경남서부남해앞바다": leaf({ "경남서부남해앞바다중동부평수구역": null, "경남서부남해앞바다중서부평수구역": null, "경남서부남해앞바다중남부평수구역": null, "경남서부남해앞바다중남해군연안바다": null }),
                    "경남중부남해앞바다": leaf({ "경남중부남해앞바다중평수구역": null, "경남중부남해앞바다중연안바다": null }),
                    "거제시동부앞바다": leaf({ "거제시동부앞바다중연안바다": null })
                },
                // [구역 개편2 2026-11-28] 남해동부 안쪽(넓이 줄어듦)·중간(새로)·바깥
                "남해동부먼바다": {
                    "남해동부안쪽먼바다": leaf(),
                    "남해동부중간먼바다": leaf(),
                    "남해동부바깥먼바다": leaf()
                }
            },
            "남해서부해상": {
                "남해서부앞바다": {
                    "전남서부남해앞바다": leaf({ "전남서부남해앞바다중평수구역": null }),
                    "전남동부남해앞바다": leaf({ "전남동부남해앞바다중서부평수구역": null, "전남동부남해앞바다중동부평수구역": null })
                },
                "남해서부먼바다": {
                    "남해서부서쪽먼바다": leaf({ "남해서부서쪽먼바다중추자도연안바다": null }),
                    "남해서부동쪽먼바다": leaf()
                }
            }
        },
        "제주도": {
            "제주도앞바다": {
                "제주도북부앞바다": leaf({ "제주도북부앞바다중연안바다": null }),
                "제주도동부앞바다": leaf({ "제주도동부앞바다중북동연안바다": null, "제주도동부앞바다중남동연안바다": null, "제주도동부앞바다중우도연안바다": null }),
                "제주도남부앞바다": leaf({ "제주도남부앞바다중연안바다": null }),
                "제주도서부앞바다": leaf({ "제주도서부앞바다중북서연안바다": null, "제주도서부앞바다중남서연안바다": null, "제주도서부앞바다중가파도연안바다": null })
            },
            // 「제주도남쪽바깥먼바다」 잎 1개 → 「남서쪽·남동쪽바깥먼바다」 잎 2개(config/zone_split.js — 2026-11-25 전환, 2026-12-14 부터 늘 적용) — 사용자 확정.
            //   이 뼈대에 없는 이름은 나무에서 조용히 빠지므로(buildZoneTree 의 `if (!leaf) continue`) 화면·통보문 기준 나무가 모두 이 잎을 따른다.
            "제주도먼바다": {
                [ZONE_SPLIT.NEW_WEST]: leaf(), [ZONE_SPLIT.NEW_EAST]: leaf(),
                "제주도남동쪽안쪽먼바다": leaf(),
                "제주도남서쪽안쪽먼바다": leaf()
            }
        }
    };
}

/** zone tree leaf 노드 (current + children 보유) 를 부모 이름 → 노드 Map 으로 수집. */
function collectLeafZonesByName(tree) {
    const out = new Map();
    function walk(node) {
        if (!node || typeof node !== 'object') return;
        for (const [k, v] of Object.entries(node)) {
            if (!v || typeof v !== 'object') continue;
            const isLeaf = Object.prototype.hasOwnProperty.call(v, 'current')
                && Object.prototype.hasOwnProperty.call(v, 'children');
            if (isLeaf) {
                out.set(k, v);
            } else {
                walk(v);
            }
        }
    }
    walk(tree);
    return out;
}

/**
 * [D-6 (A) + Followup] mmis 시간 형식을 우리 시스템 한글 형식으로 변환.
 *   - 일반 시간 ("2026.05.21 06:00") → "2026년 05월 21일 06시 00분"
 *   - 범위형 ("22일 21시 ~ 24시") → "22일 밤(21시~24시)" (시간대 명칭 보강)
 *   - 자연어 ("내일 오전" 등) → 그대로 통과
 *   - 빈 값/null/undefined → ''
 *
 * 시간대 매핑 (시작시각 기준 — 실측 DMDW 본문 + 시각 역산 결과):
 *   0-6시 새벽 / 6-9시 아침 / 9-12시 오전 / 12-15시 낮
 *   15-18시 늦은 오후 / 18-21시 저녁 / 21-24시 밤
 *
 *   변경 (P4):
 *     - "오후" 단독 미관측, "늦은 오후" 가 표준 (Agent A 52건, D 5건)
 *     - "저녁" 18~21시 신규 분기 (Agent A 6건, B/C 시각 역산)
 *     - "밤" 18~24 → 21~24 좁힘 (Agent A/D 본문 일치)
 */
function periodNameByHour(h) {
    if (h >= 21) return '밤';              // 21~24시
    if (h >= 18) return '저녁';             // 18~21시
    if (h >= 15) return '늦은 오후';        // 15~18시
    if (h >= 12) return '낮';               // 12~15시
    if (h >= 9)  return '오전';             // 09~12시
    if (h >= 6)  return '아침';             // 06~09시
    return '새벽';                          // 00~06시
}

function normalizeWarnTime(t) {
    if (!t) return '';
    const s = String(t).trim();

    // 범위형 변환: "22일 21시 ~ 24시" → "22일 밤(21시~24시)"
    //   (옛 시스템 표시 형식 호환 — 사용자 앱 utils.js 의 시간대 분기 호출용)
    const rangeMatch = s.match(/^(\d+)일\s*(\d+)시\s*[~∼]\s*(\d+)시$/);
    if (rangeMatch) {
        const day = rangeMatch[1];
        const startH = parseInt(rangeMatch[2], 10);
        const endH = parseInt(rangeMatch[3], 10);
        const period = periodNameByHour(startH);
        const startStr = String(startH).padStart(2, '0');
        const endStr = String(endH).padStart(2, '0');
        return `${day}일 ${period}(${startStr}시~${endStr}시)`;
    }

    // 연도 포함 범위형 (warn/ready 발효예정 형식): "2026.06.02 23~23시" → "2026년 06월 02일 밤(23시~23시)"
    const ymdRange = s.match(/^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{1,2})\s*[~∼]\s*(\d{1,2})시$/);
    if (ymdRange) {
        const [, Y, M, D, sh, eh] = ymdRange;
        const period = periodNameByHour(parseInt(sh, 10));
        return `${Y}년 ${M}월 ${D}일 ${period}(${String(sh).padStart(2, '0')}시~${String(eh).padStart(2, '0')}시)`;
    }

    // 이미 시간대 명칭 있는 범위형 → 그대로 통과
    if (/[~∼]/.test(s)) return s;

    // 일반 시간 변환: "2026.05.21 06:00" → "2026년 05월 21일 06시 00분"
    // [레거시] 분=58/59 는 KMA 범위코드 → 해당 6시간 블록 범위로 복원
    //   예: "2026.06.01 05:58" → "2026년 06월 01일 00시~06시"
    const m = s.match(/^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2})$/);
    if (m) {
        const [, Y, M, D, h, mn] = m;
        const hh = parseInt(h, 10), mm = parseInt(mn, 10);
        // [KMA 레거시 범위코드] 정확시각은 통상 분 일의자리가 0(00/10/.../50). 분=58/59 는
        //   실제 시각이 아니라 시간대 범위 코드 → 해당 6시간 블록 범위로 복원 (main 기존 처리 채택).
        if (mm === 58 || mm === 59) {
            const block = (hh >= 18) ? '18시~24시' : (hh >= 12) ? '12시~18시'
                        : (hh >= 9) ? '09시~12시' : (hh >= 6) ? '06시~09시' : '00시~06시';
            return `${Y}년 ${M}월 ${D}일 ${block}`;
        }
        return `${Y}년 ${M}월 ${D}일 ${h}시 ${mn}분`;
    }

    return s;
}

/**
 * StateSnapshot → 기존 zone tree 형식 변환.
 *
 *   - skeleton 의 leaf zone 들을 순회 → snapshot.parents / snapshot.children 으로부터
 *     current / upcoming / children 값을 채운다.
 *   - 예비 (wrnLvlNm = '예비') → upcoming. 정식 (주의보/경보) → current.
 *   - history 는 손대지 않음 (skeleton 의 [] 그대로 — 호출자가 디스크값 머지).
 *   - 자식: skeleton 의 children 객체에 등록된 자식만 채운다 (skeleton 외 자식은 무시).
 *
 * @param {StateSnapshot} snap
 * @returns {Object} zone tree (동/서/남/제주 4 sea)
 */
function buildZoneTree(snap) {
    const tree = createZoneSkeleton();
    if (!snap) return tree;
    const leafByName = collectLeafZonesByName(tree);

    // 부모 발효 채우기
    // [legacy 호환] 사용자 앱 (js/data.js, ocean_warn_active*.js) 이 옛 dmdw 구조 가정:
    //   - wrnTp 가 한글 "풍랑" (mmis 는 "V" 코드)
    //   - wrnLvl 이 한글 "주의보" (mmis 는 "2" 코드)
    //   - tmCc 가 해제예고 (mmis 는 clrNtcTm)
    // 다운스트림 영향 최소화 위해 본 빌더가 옛 구조로 변환 + 신규 필드 병기.
    const toBlock = (info) => ({
        wrnTp: info.wrnTpNm || info.wrnTp || '',       // 한글 우선 (data.js:269 호환)
        wrnTpNm: info.wrnTpNm || '',
        // [B] 발효중 공존 격상/격하 예비는 wrnLvlReal(실제 등급, 예: 경보)로 "다가오는 특보" 표출.
        //   render.js 가 upcoming.wrnLvl 의 경보/주의보/예비를 모두 처리하므로 안전. 평상시 동일.
        wrnLvl: info.wrnLvlReal || info.wrnLvlNm || info.wrnLvl || '',    // 한글 우선
        wrnLvlNm: info.wrnLvlReal || info.wrnLvlNm || '',
        tmFc: normalizeWarnTime(info.tmFc),
        // [표시 = 확정값] 비교/푸시용 info.tmEf 를 그대로 표출. info.tmEf 는 (a)정확시각이
        //   오면 그 시각, (b)범위형만 오면 범위, (c)정확값을 본 뒤엔 그 정확값으로 고정(held),
        //   (d):58/59 코드는 normalizeWarnTime 이 범위로 변환 — 즉 "확정 시각이 나오면 그 시각,
        //   아직 예측(범위)이면 범위" 가 자연스럽게 표출됨. (이전 *Disp 범위 sticky 는 확정 시각을
        //   가려 발효시각이 안 갱신되던 문제가 있어 폐지.)
        tmEf: normalizeWarnTime(info.tmEf),
        tmYn: normalizeWarnTime(info.tmYn),
        tmCc: normalizeWarnTime(info.clrNtcTm),        // 옛 tmCc = mmis clrNtcTm
        clrNtcTm: normalizeWarnTime(info.clrNtcTm),    // 신규 필드 (양 형식 모두 지원)
        source: 'MARINE_MMIS'
    });
    for (const [parentName, info] of snap.parents) {
        const leaf = leafByName.get(parentName);
        if (!leaf) continue;
        if (!info || !info.wrnLvlNm) continue;
        if (info.wrnLvlNm === '예비') {
            leaf.upcoming = toBlock(info);
        } else if (info.wrnLvlNm !== '해제') {
            leaf.current = toBlock(info);
        }
    }
    // [B] 발효중 해역에 공존하는 "다가오는(예비)" 특보 → leaf.upcoming 병렬 표출.
    //   parents 가 이미 예비여서 upcoming 이 찬 경우는 덮어쓰지 않음.
    if (snap.upcomings) {
        for (const [parentName, info] of snap.upcomings) {
            const leaf = leafByName.get(parentName);
            if (!leaf || leaf.upcoming) continue;
            if (!info || !info.wrnLvlNm || info.wrnLvlNm === '해제') continue;
            leaf.upcoming = toBlock(info);
        }
    }

    // 자식 발효 채우기 — [원칙] 모든 자식 표출 필드는 자식 자신의 데이터에만 기인.
    //   warn-sasc/list·ready·latest 가 자식별 tm_fc/tm_ef/tm_yn/clr_ntc_tm 을 개별
    //   제공하므로(부모 warn/* 와 동일 스키마) 부모값으로 fallback 하지 않는다.
    //   (과거 [D-6 (B)] 는 "자식 응답에 시간 필드 없음" 가정으로 부모 fallback 했으나
    //    실측 결과 자식이 개별 제공함이 확인되어 제거 — 종속 표출 금지.)
    //   자식 고유 데이터가 없으면 빈 값(미표시)이 올바른 표출.
    for (const [parentName, childMap] of snap.children) {
        const leaf = leafByName.get(parentName);
        if (!leaf || !leaf.children) continue;
        for (const [childName, info] of childMap) {
            if (!Object.prototype.hasOwnProperty.call(leaf.children, childName)) continue;
            if (!info || !info.wrnLvlNm) continue;
            // [자식 예비 보존] 자식 '예비'를 그대로 표출한다. (과거엔 "푸시 dedup 정책"이라 적힌
            //   채 '주의보'로 강제 정규화했으나, 실제 푸시 diff/dedup 은 StateSnapshot(snap.children)
            //   으로만 동작하고 이 트리(weather_alerts.json)는 화면 표출 전용이라 dedup 과 무관함을
            //   라이브 grep + 시뮬로 확인. 정규화를 제거하면 프론트(js/data.js processSingleAlert)가
            //   level==='예비'를 1순위로 '발표(예비)' 표출 → 시간추정(childEfNotYet) 보정에 의존하지
            //   않아 더 견고. 실제 발효 시 snapshot 이 '주의보'가 되어 트리도 자동 전환.)
            const lvlNm = info.wrnLvlNm;
            leaf.children[childName] = {
                source: 'MARINE_MMIS',
                wrnTp: info.wrnTpNm || info.wrnTp || '',  // 한글 우선
                wrnTpNm: info.wrnTpNm || '',
                wrnLvl: lvlNm || info.wrnLvl || '',    // 한글 우선
                wrnLvlNm: lvlNm,
                tmFc: normalizeWarnTime(info.tmFc),
                tmEf: normalizeWarnTime(info.tmEf),       // [표시 = 확정값] 부모와 동일 정책
                tmYn: normalizeWarnTime(info.tmYn),
                tmCc: normalizeWarnTime(info.clrNtcTm),
                clrNtcTm: normalizeWarnTime(info.clrNtcTm)
            };
        }
    }
    return tree;
}

/**
 * 이미 만든 나무 두 그루(previous·current)를 weather_alerts.json 꼴로 쓴다 — 위 함수의 쓰기 부분(메타·history 보존, atomic).
 * 예: writeTrees(bulletinStatus.toTree(prevZones, t0), bulletinStatus.toTree(zones, t1))  // 통보문 기준 나무를 앱이 읽는 파일에
 * @param {object} newPrevious  @param {object} newCurrent  @param {string} [file] 기본 weather_alerts.json
 * [연계] ← _writeWeatherAlertsJson(MMIS 기준) · services/bulletin_live.tick(통보문 기준) / → routes/weather.js GET /api/weather-alerts 등 이 파일을 읽는 모든 곳
 */
function writeTrees(newPrevious, newCurrent, file) {
    const _FILE = file || WEATHER_ALERTS_FILE, _TMP = _FILE + '.tmp';
    try {
        const dir = path.dirname(_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        // 1) 디스크 read — 메타 + history 보존용
        let disk = null;
        try {
            if (fs.existsSync(_FILE)) {
                disk = JSON.parse(fs.readFileSync(_FILE, 'utf8'));
            }
        } catch (e) {
            // 깨진 파일이면 새로 생성
            console.warn('[weather_alerts_tree] weather_alerts.json 읽기 실패 — 새 파일 생성:', e && e.message);
            disk = null;
        }

        // 3) 기존 디스크의 history / 메타 보존
        if (disk && typeof disk === 'object') {
            // history 머지 — leaf 노드 history 만 디스크에서 가져옴
            const oldCurrLeafs = disk.current ? collectLeafZonesByName(disk.current) : new Map();
            const oldPrevLeafs = disk.previous ? collectLeafZonesByName(disk.previous) : new Map();
            for (const [name, leaf] of collectLeafZonesByName(newCurrent)) {
                const old = oldCurrLeafs.get(name);
                if (old && Array.isArray(old.history)) leaf.history = old.history;
            }
            for (const [name, leaf] of collectLeafZonesByName(newPrevious)) {
                const old = oldPrevLeafs.get(name);
                if (old && Array.isArray(old.history)) leaf.history = old.history;
            }
        }

        const merged = {
            updatedAt: new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }),
            lastReportId: (disk && disk.lastReportId) || null,
            processedReportIds: (disk && Array.isArray(disk.processedReportIds)) ? disk.processedReportIds : [],
            pendingRetries: (disk && disk.pendingRetries && typeof disk.pendingRetries === 'object') ? disk.pendingRetries : {},
            oneTimeBulletinWindowOverride: (disk && Object.prototype.hasOwnProperty.call(disk, 'oneTimeBulletinWindowOverride'))
                ? disk.oneTimeBulletinWindowOverride : null,
            previous: newPrevious,
            current: newCurrent
        };

        fs.writeFileSync(_TMP, JSON.stringify(merged, null, 2), 'utf8');
        fs.renameSync(_TMP, _FILE);
    } catch (e) {
        console.warn('[weather_alerts_tree] weather_alerts.json 저장 실패 (무시):', e && e.message);
    }
}

module.exports = { WEATHER_ALERTS_FILE, createZoneSkeleton, collectLeafZonesByName, normalizeWarnTime, buildZoneTree, writeTrees };
