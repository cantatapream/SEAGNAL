'use strict';
/**
 * ============================================================================
 * 파일명: local_server/services/warn_widget_signal.js
 * 역할  : 안드로이드 홈 화면 「전국 특보현황」 위젯에게 「특보가 바뀌었다」를 알린다.
 *         ① state() — 지금 특보를 짧은 지문(sig) 하나로 줄여 준다. 휴대폰은 약 10분마다 이것만 받아 보고 달라졌을 때만 지도를 다시 그린다.
 *         ② tick()  — 매분 지문을 견줘 바뀌었으면 위젯을 놓은 휴대폰들에 소리 없는 신호를 한 번 보낸다(알림은 뜨지 않는다).
 * 사용자 원문(2026-12-27): 「특보 관련해서는 10분마다 5분마다 한 번씩 새로 고침할 수 있도록 되고 위젯이」
 * ----------------------------------------------------------------------------
 * [자료가 오래됐을 때] 특보현황 파일은 매분 새로 쓰인다. 10분 넘게 안 쓰였거나 육지 특보를 못 받는 중이면 fresh:false —
 *   위젯은 「확인 못 함」을 적는다. 「못 받음」이 「특보 없음」으로 보이면 안 된다. 이때는 신호도 보내지 않는다.
 * [누구에게] 기기 번호를 모으지 않는다 — 위젯을 놓은 휴대폰이 스스로 FCM 주제 'warn_widget' 에 든다. 보내는 것은 지문뿐이다.
 * [연계]
 *  - 사용하는 파일 : data/weather_alerts.json · services/gale_status(snapshot) · services/location_alert_dispatch(extractActiveWarnings) ·
 *                   services/buoy_history(latest — 구역 정보의 부이 단추에 적을 파고) · services/firebase_admin_lazy · push_sender(isPushBlocked — 점검 중에는 미룬다)
 *  - 저장          : data/warn_widget_sig.json { sig } — 서버를 다시 켜도 같은 상황을 또 알리지 않게
 *  - 서버 API      : routes/weather.js GET /api/warn-widget/state
 *  - 나를 쓰는 곳  : scheduler.js(매분) · 받는 쪽 android …/warnwidget/WarnWidgetSync.java · 검사 scripts/test_warn_widget.js
 * [로드 순서] 없음(서버 모듈)
 * ============================================================================
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA = path.join(__dirname, '..', 'data');
const TOPIC = 'warn_widget';
const BUOY_MS = 3 * 3600 * 1000;   // 부이는 매시간 받는다. 단추에는 관측 시각을 적을 자리가 없어, 이보다 오래된 값은 지금 값처럼 보이지 않게 뺀다
const STALE_MS = 10 * 60 * 1000;   // bulletin_status·gale_status 의 「10분 넘게 못 받음」과 같은 기준

/**
 * 위젯에 드러나는 것(구역·종류·단계·발효 전/중 + 구역을 눌렀을 때 나오는 발효·해제 시각)을 모아 지문을 만든다.
 * 예: signature([{zone:'부산앞바다',warnType:'풍랑',level:'주의보',event:'active'}], []) → 'a1b2c3d4e5f6'
 * @param {Array<object>} sea - extractActiveWarnings 결과  @param {Array<object>} land - gale_status.snapshot().zones  @returns {string}
 * [연계] ← state
 */
function signature(sea, land) {
    const rows = sea.map((w) => ['바다', w.zone, w.warnType, w.level, w.event, w.efTime, w.ynTime].join(':'))
        .concat(land.map((z) => ['육지', z.id, z.kind, z.level, !!z.upcoming, z.efMs, z.relMs, z.clr, JSON.stringify(z.next || '')].join(':')));
    return crypto.createHash('sha1').update(rows.sort().join('|')).digest('hex').slice(0, 12);
}

/**
 * 만든다. 검사에서는 파일 자리·시계·보내기를 바꿔 끼운다.
 * 예: createSignal({ dir: tmp, now: () => 0, send: async (m) => sent.push(m), gale: () => ({fresh:true, zones:[]}), blocked: () => false })
 * @returns {{state: function(): object, tick: function(): Promise<string>}}
 * [연계] ← module.exports(실제) · test_warn_widget
 */
function createSignal({
    dir = DATA,
    now = () => Date.now(),
    gale = () => require('./gale_status').snapshot(),
    buoys = () => require('./buoy_history').latest(BUOY_MS),
    blocked = () => require('../push_sender').isPushBlocked(),
    send = (m) => {
        const admin = require('./firebase_admin_lazy').getAdmin();
        if (!admin || !admin.apps.length) throw new Error('firebase 미구성');
        return admin.messaging().send(m);
    },
} = {}) {
    const ALERTS = path.join(dir, 'weather_alerts.json'), SIG = path.join(dir, 'warn_widget_sig.json');

    /** 지금 상태. 예: → { fresh:true, at:1798349488000, sig:'a1b2c3d4e5f6', buoys:{ '22101':[1.7,8.2] } } (at = 특보현황을 마지막으로 쓴 때 · buoys = 부이 번호마다 [유의파고, 풍속] — 지문에는 넣지 않는다. 파고가 바뀌었다고 지도를 다시 그리지 않게) */
    function state() {
        const at = Math.round(fs.statSync(ALERTS).mtimeMs), land = gale();
        const fresh = now() - at < STALE_MS && !!land.fresh;
        if (!fresh) return { fresh, at, sig: '' };
        const { extractActiveWarnings } = require('./location_alert_dispatch');
        return { fresh, at, sig: signature(extractActiveWarnings(JSON.parse(fs.readFileSync(ALERTS, 'utf8'))), land.zones), buoys: buoys() };
    }

    /** 매분 한 번. 바뀌었으면 신호를 보낸다. 못 보내면 지문을 적지 않아 다음 분에 다시 보낸다. @returns {Promise<string>} 무엇을 했나 */
    async function tick() {
        const s = state();
        if (!s.fresh) return 'stale';
        let last = null;
        try { last = JSON.parse(fs.readFileSync(SIG, 'utf8')).sig; } catch (_) { /* 처음 켠 때 — 아래에서 기준만 적는다 */ }
        if (last === s.sig) return 'same';
        if (last !== null) {
            if (blocked()) return 'blocked';
            // 특보가 연달아 바뀌면 마지막 것만 남긴다(collapseKey). 1시간 안에 못 받은 휴대폰은 10분 확인이 대신한다.
            await send({ topic: TOPIC, data: { type: TOPIC, sig: s.sig }, android: { priority: 'high', collapseKey: TOPIC, ttl: 3600 * 1000 } });
        }
        fs.writeFileSync(SIG + '.tmp', JSON.stringify({ sig: s.sig }));
        fs.renameSync(SIG + '.tmp', SIG);
        return last === null ? 'baseline' : 'sent';
    }
    return { state, tick };
}

module.exports = Object.assign(createSignal(), { createSignal, signature, TOPIC });
