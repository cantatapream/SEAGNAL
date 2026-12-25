// [Fix] node-fetch가 package.json에 없을 수 있으므로 Node 18+ 내장 fetch를 우선 사용
let fetch;
try {
    fetch = require('node-fetch');
} catch (_) {
    // Node 18+ 내장 fetch 사용 (global)
    fetch = globalThis.fetch;
}
if (!fetch) {
    console.error('[PushSender] 치명적 오류: fetch를 사용할 수 없습니다. node-fetch 설치 또는 Node 18+ 필요.');
}

const fs = require('fs');
const path = require('path');

const API_URL = 'http://localhost:3001/api/push-custom';
const MAINTENANCE_FILE = path.join(__dirname, 'data', 'maintenance_config.json');
const PENDING_PUSH_FILE = path.join(__dirname, 'data', 'pending_pushes.json');

// ============================================================================
// 격상/격하 판별을 위한 특보 점수 체계 (app.js getAlertScore와 동일)
// ============================================================================
const TYPE_RANK = { '태풍': 100, '풍랑': 10, '강풍': 10, '해일': 10, '호우': 10, '대설': 10, '기타': 0 };
// '예비'는 실질적으로 '주의보(예정)'를 의미하므로 '주의보'와 동일 점수로 취급
// (서로 같은 등급으로 비교되어 불필요한 격상/격하 오판을 방지)
const LVL_RANK = { '경보': 5, '주의보': 2, '예비': 2, '기타': 0, '해제': 0, '': 0 };

function getAlertScore(type, lvl) {
    const tScore = TYPE_RANK[type] || (type && type.includes('태풍') ? 100 : 10);
    const lScore = LVL_RANK[lvl] || 0;
    return tScore + lScore;
}

// ============================================================================
// Pending Push 관리 (발송 실패 시 재시도용)
// ============================================================================
function loadPendingPushes() {
    try {
        if (fs.existsSync(PENDING_PUSH_FILE)) {
            return JSON.parse(fs.readFileSync(PENDING_PUSH_FILE, 'utf8'));
        }
    } catch (_) {}
    return [];
}

/** 발송 대기열 객체를 PENDING_PUSH_FILE 에 동기 저장 (재시작 후에도 보존). */
function savePendingPushes(pending) {
    try {
        fs.writeFileSync(PENDING_PUSH_FILE, JSON.stringify(pending, null, 2), 'utf8');
    } catch (e) {
        console.error('[PushSender] pending 저장 실패:', e.message);
    }
}

/** 발송 완료/실패 정리 후 대기열 파일 삭제 — 다음 사이클에서 깨끗한 상태로 시작. */
function clearPendingPushes() {
    try {
        if (fs.existsSync(PENDING_PUSH_FILE)) {
            fs.unlinkSync(PENDING_PUSH_FILE);
        }
    } catch (_) {}
}

/**
 * 변경 사항(changes)을 분석하여 그룹핑 후 푸시 알림 발송
 * @param {Array} changes - [{ type, zone, prev, curr, currentActive? }, ...]
 * @param {Object} options - { adminToken: string|null } 관리자 테스트 모드 시 해당 토큰으로만 발송
 * @returns {boolean} 발송 성공 여부 (실패 시 false → 크롤러에서 재시도 판단)
 */
async function processAndSendNotifications(changes, options = {}) {
    if (!changes || changes.length === 0) {
        // 신규 변경사항은 없지만 미발송 건이 있으면 재시도
        return await retryPendingPushes();
    }

    // 점검 모드 중 푸시 알림 차단 여부 확인
    try {
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            console.log(`[PushSender] 점검 설정 확인: active=${config.active}, blockPush=${config.blockPush}`);
            if (config.active && config.blockPush !== false) {
                console.log(`[PushSender] 점검 모드 활성화 중 → 푸시 발송 차단 (${changes.length}건 무시)`);
                try { require('./services/push_roll').blocked(changes.length, 'mmis'); } catch (_) { /* 출석부 기록일 뿐 — 발송 판단과 무관 */ }
                return false;
            }
        } else {
            console.log('[PushSender] 점검 설정 파일 없음 → 정상 진행');
        }
    } catch (e) {
        console.log(`[PushSender] 점검 파일 읽기 실패 (정상 진행): ${e.message}`);
    }

    if (options.adminToken) {
        console.log(`[PushSender] 🔧 관리자 테스트 모드 → 관리자 토큰으로만 발송`);
    }
    console.log(`[PushSender] ${changes.length}건의 변경사항 분석 중...`);

    // 1. 그룹핑 컨테이너
    const groups = {};

    for (const change of changes) {
        const { type, zone, prev, curr, childState } = change;

        // A. 발표 (Upcoming Change)
        if (type === 'UPCOMING_CHANGE') {
            if (!curr) {
                continue;
            }

            const typeName = curr.wrnTp;
            const level = curr.wrnLvl;

            const isPreToAdvisory = (prev && prev.wrnLvl === '예비' && curr.wrnLvl === '주의보');

            if (!prev || (prev.wrnLvl !== curr.wrnLvl && !isPreToAdvisory)) {
                const currentActive = change.currentActive;
                if (currentActive && currentActive.wrnLvl) {
                    const curScore = getAlertScore(currentActive.wrnTp, currentActive.wrnLvl);
                    const newScore = getAlertScore(typeName, level);

                    if (curScore !== newScore) {
                        // 종류가 다르면 종류 격상/격하 발표 — 설계 §4.19(mmis_history.design.md) 「풍랑경보→태풍주의보」 형식.
                        //   종전엔 종류를 안 보고 등급 격상으로만 판정해 「📢 태풍 경보→주의보 격상 발표」(이전 종류 빠짐·방향 어색)가 나갔다.
                        //   사용자 확정 2026-11-17: 「📢 풍랑경보→태풍주의보 격상 발표 … 이렇게 되는게 맞아」. 같은 종류면 종전대로 등급 격상/격하.
                        const typeChanged = !!currentActive.wrnTp && currentActive.wrnTp !== typeName;
                        const scenario = typeChanged
                            ? (curScore < newScore ? 'type_upgrade_publish' : 'type_downgrade_publish')
                            : (curScore < newScore ? 'level_upgrade_publish' : 'level_downgrade_publish');
                        addToGroup(groups, scenario, typeName, level, {
                            zones: [zone],
                    childState,
                            tmFc: curr.tmFc,
                            tmEf: curr.tmEf,
                            tmYn: curr.tmYn || curr.tmCc,
                            prevTypeName: currentActive.wrnTp,
                            prevLevel: currentActive.wrnLvl
                        });
                        continue;
                    }
                }

                const scenario = 'publish';
                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: curr.tmFc,
                    tmEf: curr.tmEf,
                    tmYn: curr.tmYn || curr.tmCc
                });
            }
            // 예비 단계 종류 격상/격하 (풍랑예비→태풍예비) — 등급은 둘 다 '예비'라 위 분기를
            //   못 타므로 별도 처리. 점수(종류 포함)로 방향 판정.
            else if (prev.wrnTp !== curr.wrnTp) {
                const prevScore = getAlertScore(prev.wrnTp, prev.wrnLvl);
                const currScore = getAlertScore(typeName, level);
                const scenario = prevScore < currScore ? 'type_upgrade_publish' : 'type_downgrade_publish';
                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: curr.tmFc,
                    tmEf: curr.tmEf,
                    tmYn: curr.tmYn || curr.tmCc,
                    prevTypeName: prev.wrnTp,
                    prevLevel: prev.wrnLvl
                });
            }
            else if (prev.tmEf !== curr.tmEf || isPreToAdvisory) {
                const scenario = 'time_ef_change';
                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: curr.tmFc,
                    tmEf: curr.tmEf,
                    tmYn: curr.tmYn || curr.tmCc
                });
            }
            else {
                // 동일 등급/발효시각이지만 다른 속성(tmYn 등)이 변경된 경우
                console.log(`[PushSender] UPCOMING 필터링: ${zone} (${typeName} ${level}) - 등급/발효시각 동일, 기타 속성 변경`);
            }
        }

        // A-2. 예비특보 취소 (발효 없이 예비가 사라짐) — "✅ {종류} 예비특보 취소"
        else if (type === 'UPCOMING_CANCEL') {
            if (!prev) continue;
            addToGroup(groups, 'prelim_cancel', prev.wrnTp, prev.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: prev.tmFc,
                tmEf: prev.tmEf,
                tmYn: prev.tmYn || prev.tmCc
            });
        }

        // B. 발효/해제/변경 (Current Change)
        else if (type === 'CURRENT_CHANGE') {

            // 1. 해제 (Curr X)
            if (!curr) {
                const scenario = 'release';
                const typeName = prev.wrnTp;
                const level = prev.wrnLvl;

                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: prev.tmFc,
                    tmEf: prev.tmEf,
                    tmYn: prev.tmYn || prev.tmCc
                });
                continue;
            }

            // 2. 신규 발효 (Prev X, Curr O)
            if (!prev) {
                const scenario = 'active';
                const typeName = curr.wrnTp;
                const level = curr.wrnLvl;

                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: curr.tmFc,
                    tmEf: curr.tmEf,
                    tmYn: curr.tmYn || curr.tmCc
                });
                continue;
            }

            // 3. 등급/종류 변경 (격상/격하)
            //   [수정] 등급 문자열만 비교하면 같은 등급의 종류격상(풍랑경보→태풍경보)을 놓쳐
            //   시각변경으로 오분류된다. 종류 변경은 점수(getAlertScore: 태풍>풍랑)로 판정.
            const prevScore = getAlertScore(prev.wrnTp, prev.wrnLvl);
            const currScore = getAlertScore(curr.wrnTp, curr.wrnLvl);
            const typeChanged = prev.wrnTp !== curr.wrnTp;
            if (typeChanged || prev.wrnLvl !== curr.wrnLvl) {
                const typeName = curr.wrnTp;
                const level = curr.wrnLvl;

                const scenario = typeChanged
                    ? (prevScore < currScore ? 'type_upgrade_active' : 'type_downgrade_active')
                    : (prevScore < currScore ? 'level_upgrade_active' : 'level_downgrade_active');
                addToGroup(groups, scenario, typeName, level, {
                    zones: [zone],
                    childState,
                    tmFc: curr.tmFc,
                    tmEf: curr.tmEf,
                    tmYn: curr.tmYn || curr.tmCc,
                    prevTypeName: prev.wrnTp,
                    prevLevel: prev.wrnLvl
                });
            }
            // 4. 시각 변경
            else {
                const typeName = curr.wrnTp;
                const level = curr.wrnLvl;

                if (prev.tmEf !== curr.tmEf) {
                    console.log(`[PushSender] CURRENT 발효시각 변경 감지: ${zone} (${typeName} ${level}) ${prev.tmEf} → ${curr.tmEf}`);
                }

                const prevTmYn = prev.tmYn || prev.tmCc;
                const currTmYn = curr.tmYn || curr.tmCc;
                if (prevTmYn !== currTmYn) {
                    const scenario = 'time_yn_change';

                    addToGroup(groups, scenario, typeName, level, {
                        zones: [zone],
                    childState,
                        tmFc: curr.tmFc,
                        tmEf: curr.tmEf,
                        tmYn: currTmYn
                    });
                }

                if (prev.tmEf === curr.tmEf && prevTmYn === currTmYn) {
                    console.log(`[PushSender] CURRENT 필터링: ${zone} (${typeName} ${level}) - 등급/시각 동일, 기타 속성 변경`);
                }
            }
        }

        // C. 자식 독립 변화 — 부모 블록 불변, 자식만 추가/해제 (부모와 동시 이동 아님)
        //    추가 발효: additional_active / 일부 해제: partial_release
        //    typeName/level/시각은 자식 자신의 데이터(change.curr|prev)에서 — 부모 비종속.
        else if (type === 'CHILD_ADD') {
            if (!curr) continue;
            addToGroup(groups, 'additional_active', curr.wrnTp, curr.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmYn: curr.tmYn || curr.tmCc
            });
        }
        // C-b. 자식 단독 예비 발표 — 부모 발효중인데 자식만 "예비(미발효)"로 새로 등장.
        //   "추가 발효"가 아니라 "발표(예비)". 실제 발효되면 그때 CHILD_ADD(추가 발효)로 전환.
        //   시각은 발효예정(tmEf). curr.wrnLvl 은 '예비' → child_prelim 템플릿이 '주의보 발표'로 표기.
        //   (구독 토글: routes/push.js 가 child_prelim 을 announce + childZones 양쪽에 게이트.)
        else if (type === 'CHILD_PRELIM_ADD') {
            if (!curr) continue;
            addToGroup(groups, 'child_prelim', curr.wrnTp, curr.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmYn: curr.tmYn || curr.tmCc
            });
        }
        else if (type === 'CHILD_RELEASE') {
            if (!prev) continue;
            addToGroup(groups, 'partial_release', prev.wrnTp, prev.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: prev.tmFc,
                tmEf: prev.tmEf,
                tmYn: prev.tmYn || prev.tmCc
            });
        }
        // C-c. 자식 단독 예비 취소 (§7.7.19) — 부모(발효중/예비 생존) 유지 상태에서 자식 예비만 취소.
        //   전용 templateId(child_prelim_cancel) — 부모 prelim_cancel 과 그룹키를 분리해
        //   토글 게이트(childZones)·문구를 자식 전용으로 정확히 적용 (§7.7.15 #3 과 동일 원칙).
        else if (type === 'CHILD_PRELIM_CANCEL') {
            if (!prev) continue;
            addToGroup(groups, 'child_prelim_cancel', prev.wrnTp, prev.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: prev.tmFc,
                tmEf: prev.tmEf,
                tmYn: prev.tmYn || prev.tmCc
            });
        }

        // D. 시각 연장 — 발효예정/해제예정이 더 늦은 시각으로 연장 (기존→변경 후 병기).
        else if (type === 'EF_EXTEND') {
            if (!curr) continue;
            addToGroup(groups, 'ef_extend', curr.wrnTp, curr.wrnLvl, {
                zones: [zone], childState,
                oldTime: change.oldTime, newTime: change.newTime
            });
        }
        else if (type === 'YN_EXTEND') {
            if (!curr) continue;
            addToGroup(groups, 'yn_extend', curr.wrnTp, curr.wrnLvl, {
                zones: [zone], childState,
                oldTime: change.oldTime, newTime: change.newTime
            });
        }
        // 자식 단독 연장 — 부모 불변, 자식만 발효예정/해제예정 연장 (childState.extended 에 대상 자식).
        else if (type === 'CHILD_EF_EXTEND') {
            if (!curr) continue;
            addToGroup(groups, 'ef_extend', curr.wrnTp, curr.wrnLvl, {
                zones: [zone], childState,
                oldTime: change.oldTime, newTime: change.newTime
            });
        }
        else if (type === 'CHILD_YN_EXTEND') {
            if (!curr) continue;
            addToGroup(groups, 'yn_extend', curr.wrnTp, curr.wrnLvl, {
                zones: [zone], childState,
                oldTime: change.oldTime, newTime: change.newTime
            });
        }
        // E. 자식 단독 시각/해제예고 변경 (수정 #3) — 부모 불변, 자식만 발효예정/해제예정 변경.
        //   childState.parentTimeUnchanged + timeChanged 로 buildChildQualifier 가 "(…만 시각 변경)" 생성.
        //   별도 templateId(child_time_ef_change/child_time_yn_change)로 부모 time_*_change 그룹과 분리
        //   (그룹키 충돌 방지) + routes/push.js 의 childZones 게이트를 정확히 거침.
        else if (type === 'CHILD_TIME_EF_CHANGE') {
            if (!curr) continue;
            addToGroup(groups, 'child_time_ef_change', curr.wrnTp, curr.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmYn: curr.tmYn || curr.tmCc
            });
        }
        else if (type === 'CHILD_TIME_YN_CHANGE') {
            if (!curr) continue;
            addToGroup(groups, 'child_time_yn_change', curr.wrnTp, curr.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmYn: curr.tmYn || curr.tmCc
            });
        }
        // F. 해제예고 확정 (§7.7.20) — 정식 해제 통보문으로 해제시각이 확정 등록됐으나 기존
        //   범위와 같은 모멘트라 time_yn_change 로는 잡히지 않는 케이스 전용(영속 dedup 1회).
        else if (type === 'CLR_CONFIRM') {
            if (!curr) continue;
            addToGroup(groups, 'time_yn_confirm', curr.wrnTp, curr.wrnLvl, {
                zones: [zone],
                childState,
                tmFc: curr.tmFc,
                tmEf: curr.tmEf,
                tmYn: change.newTime || curr.tmYn || curr.tmCc
            });
        }
    }

    // 그룹이 비어있는지 확인
    const groupKeys = Object.keys(groups);
    if (groupKeys.length === 0) {
        console.log('[PushSender] 그룹핑 결과 발송할 항목 없음 (모든 변경사항이 필터링됨)');
        return true; // 발송할 것 없음 = 성공으로 간주
    }

    console.log(`[PushSender] ${groupKeys.length}개 그룹 발송 시작: ${groupKeys.join(', ')}`);
    return await _sendGroupList(groupKeys.map((key) => ({ key, group: groups[key] })), options);
}

/**
 * 발송 묶음들을 차례로 보내고, 실패한 것은 pending 파일에 남긴다(다음 주기 재시도).
 * 예: _sendGroupList([{ key:'publish_풍랑_주의보', group:{ templateId:'publish', typeName:'풍랑', level:'주의보', items:[…] } }], {})
 * @param {Array<{key:string, group:object}>} list  @param {{adminToken?: string, noPending?: boolean}} options  noPending = 실패분을 pending 에 남기지 않는다
 * @returns {Promise<boolean>} 전부 성공했나
 * [연계] ← processAndSendNotifications(MMIS 기준) · sendGroups(통보문 기준) / → sendToApi(/api/push-custom)
 */
async function _sendGroupList(list, options = {}) {
    // 2. 발송 (순차 처리)
    let allSuccess = true;
    const failedPayloads = [];

    for (const { key, group } of list) {

        const payload = {
            templateId: group.templateId,
            typeName: group.typeName,
            level: group.level,
            items: group.items,
            prevTypeName: group.prevTypeName || null,
            prevLevel: group.prevLevel || null
        };

        const success = await sendToApi(payload, options.adminToken || null);
        if (!success) {
            allSuccess = false;
            failedPayloads.push({ payload, key, failedAt: new Date().toISOString() });
        }
    }

    // 실패한 건이 있으면 pending으로 저장
    // [4차 통합검증 2] 관리자 테스트 발송(adminToken)의 실패건은 pending 에 넣지 않는다 —
    //   재시도 경로(retryPendingPushes → sendToApi(payload))가 토큰을 보존하지 않아
    //   테스트 푸시가 전체 사용자 브로드캐스트로 둔갑하던 문제. 테스트 푸시는 재시도 불필요.
    if (failedPayloads.length > 0 && options.adminToken) {
        console.warn(`[PushSender] 관리자 테스트 발송 실패 ${failedPayloads.length}건 — 재시도 없이 폐기 (전체 재발송 둔갑 방지)`);
    } else if (failedPayloads.length > 0 && options.noPending) {
        // [격상 가능성 푸시 2026-12-05] 보관하지 않는다 — 부른 쪽(services/bulletin_escalation_push)이 다음 분에 「아직 보낼 안내인가」부터 다시 판단한다.
        console.warn(`[PushSender] ${failedPayloads.length}건 발송 실패 — 보관하지 않음(부른 쪽이 다시 판단)`);
    } else if (failedPayloads.length > 0) {
        console.error(`[PushSender] ⚠️ ${failedPayloads.length}건 발송 실패 → pending 저장 (다음 크롤링 시 재시도)`);
        const existing = loadPendingPushes();
        // 최대 20건까지만 보관 (오래된 건은 버림)
        const merged = [...failedPayloads, ...existing].slice(0, 20);
        savePendingPushes(merged);
    }

    return allSuccess;
}

/**
 * [통보문 기준 — 2026-11-30] 이미 묶인 발송 묶음(services/bulletin_push.diffToGroups 의 groups)을 보낸다.
 *   MMIS 기준(processAndSendNotifications)과 같은 길을 탄다 — 점검 모드면 보내지 않고, 실패분은 pending 에 남겨 다음 주기에 다시 보낸다.
 *   묶음이 없으면 pending 재시도만 한다(통보문 기준일 때는 MMIS 크롤러가 이 일을 하지 않는다).
 * 예: sendGroups([{ templateId:'release', typeName:'풍랑', level:'주의보', items:[{ zones:['울산앞바다'], childState:{…} }] }]) → true
 * @param {Array<object>} groupList  @param {{adminToken?: string}} [options]
 * @returns {Promise<boolean>}
 * [연계] ← services/bulletin_live.tick / → _sendGroupList → sendToApi
 */
async function sendGroups(groupList, options = {}) {
    if (!groupList || groupList.length === 0) return await retryPendingPushes();
    if (isPushBlocked()) {
        console.log(`[PushSender] 점검 모드 활성화 중 → 통보문 기준 푸시 발송 차단 (${groupList.length}묶음 무시)`);
        try { require('./services/push_roll').blocked(groupList.length, 'bulletin'); } catch (_) { /* 출석부 기록일 뿐 — 발송 판단과 무관 */ }
        return false;
    }
    console.log(`[PushSender] 통보문 기준 ${groupList.length}개 그룹 발송 시작: ${groupList.map((g) => g.templateId).join(', ')}`);
    return await _sendGroupList(groupList.map((g) => ({ key: `${g.templateId}_${g.typeName}_${g.level}`, group: g })), options);
}

/**
 * 미발송 건 재시도
 */
/** [4차 통합검증 3] 점검모드(blockPush) 여부 — §7.7.23 보류실이 (c) 확정 발사를 미루는 데 사용.
 *  (점검 중 발사하면 processChanges 가 false 를 반환하며 보류만 소진돼 확정 취소가 유실됐음) */
function isPushBlocked() {
    try {
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            return !!(config.active && config.blockPush !== false);
        }
    } catch (_) {}
    return false;
}

async function retryPendingPushes() {
    const pending = loadPendingPushes();
    if (pending.length === 0) return true;

    console.log(`[PushSender] 미발송 ${pending.length}건 재시도 중...`);

    // 점검 모드 확인
    try {
        if (fs.existsSync(MAINTENANCE_FILE)) {
            const config = JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
            if (config.active && config.blockPush !== false) {
                console.log('[PushSender] 점검 모드 → 재시도 보류');
                try { require('./services/push_roll').blocked(pending.length, 'retry'); } catch (_) { /* 출석부 기록일 뿐 — 발송 판단과 무관 */ }
                return false;
            }
        }
    } catch (_) {}

    const stillPending = [];
    for (const item of pending) {
        // 24시간 이상 지난 건은 폐기
        const age = Date.now() - new Date(item.failedAt).getTime();
        if (age > 24 * 60 * 60 * 1000) {
            console.log(`[PushSender] 만료된 pending 폐기: ${item.key} (${Math.round(age/3600000)}시간 경과)`);
            try { require('./services/push_roll').dropped(item); } catch (_) { /* 출석부 기록일 뿐 — 버리는 판단과 무관 */ }
            continue;
        }

        const success = await sendToApi(item.payload);
        if (!success) {
            stillPending.push(item);
        } else {
            console.log(`[PushSender] 재시도 성공: ${item.key}`);
        }
    }

    if (stillPending.length > 0) {
        savePendingPushes(stillPending);
        return false;
    } else {
        clearPendingPushes();
        return true;
    }
}

/**
 * 같은 (template, type, level) 알림을 한 그룹에 모아 묶음 발송 효율화.
 * key = 'templateId_typeName_level' 로 중복 검출 → groups[key].items 에 push.
 */
function addToGroup(groups, templateId, typeName, level, itemData) {
    // 종류 격상/격하(type_*)는 제목에 「이전 종류+등급」이 들어가 묶음의 첫 해역 값으로 찍힌다 — 이전 값이 다르면 따로 묶는다.
    //   2026-11-17 적대검증: 「풍랑 예비→태풍 예비」 해역과 「풍랑경보 중 태풍 예비 처음」 해역이 한 묶음이 되어 풍랑경보 해역 사용자가 「풍랑주의보→태풍주의보」를 받았다.
    //   (등급 격상/격하 level_* 의 같은 묶음 문제는 이전부터 있던 것 — 사용자 판단 대기라 그대로 둔다)
    const key = `${templateId}_${typeName}_${level}` + (templateId.startsWith('type_') ? `_${itemData.prevTypeName || ''}${itemData.prevLevel || ''}` : '');

    if (!groups[key]) {
        groups[key] = {
            templateId,
            typeName,
            level,
            items: [],
            prevTypeName: itemData.prevTypeName || null,
            prevLevel: itemData.prevLevel || null
        };
    }
    groups[key].items.push(itemData);
}

/**
 * @param {Object} payload - 발송 데이터
 * @param {string|null} adminToken - 관리자 테스트 모드 시 해당 FCM 토큰으로만 발송
 * @returns {boolean} 발송 성공 여부
 */
async function sendToApi(payload, adminToken = null) {
    if (!fetch) {
        console.error('[PushSender] fetch 사용 불가 → 발송 실패');
        return false;
    }

    try {
        console.log(`[PushSender] API 호출: ${API_URL} (${payload.templateId} ${payload.typeName} ${payload.level})`);
        const response = await fetch(API_URL, {
            method: 'POST',
            // 내부 열쇠 — /api/push-custom 은 관리자 또는 서버 자신만 받는다(services/internal_push_auth.js, 2026-11-20).
            headers: Object.assign({ 'Content-Type': 'application/json' }, require('./services/internal_push_auth').internalHeaders()),
            body: JSON.stringify({
                isManualGroupSend: true,
                type: 'auto',
                payload: payload,
                adminToken: adminToken || undefined
            })
        });

        if (!response.ok) {
            const txt = await response.text();
            console.error(`[PushSender] 서버 응답 오류 ${response.status}: ${txt}`);
            return false;
        }

        const result = await response.json();
        console.log(`[PushSender] ✅ 발송 성공: [${payload.templateId}] ${payload.typeName} ${payload.level} (${payload.items.length}개 구역, ${result.successCount || 0}명 발송)`);
        return true;
    } catch (error) {
        console.error(`[PushSender] ❌ API 통신 오류: ${error.message}`);
        return false;
    }
}

module.exports = {
    processChanges: processAndSendNotifications,
    retryPendingPushes
    ,isPushBlocked
    ,sendGroups
};
