package com.seagnal.app.tidewidget;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/**
 * 조석 위젯의 계산만 모은 곳(안드로이드 화면과 무관 — 그냥 자바로 시험할 수 있다).
 *
 * 시각은 모두 "오늘 한국 0시부터 몇 분"으로 다룬다. 어제는 음수, 내일은 1440 이상.
 *   예: 오늘 12:28 → 748 · 내일 00:15 → 1455
 *
 * [연계] ← TideWidgetProvider(글자·크기 나누기·다음 갱신 시각) · TideWidgetGraph(곡선) · TideWidgetCurrent(정조·최강 이어 붙이기)
 * [시험] local_server/scripts/test_tide_widget.js
 */
final class TideWidgetDay {

    static final int DAY = 1440;
    private static final TimeZone KST = TimeZone.getTimeZone("Asia/Seoul");

    /** 만조(high=true) 또는 간조 한 번. */
    static final class Event {
        final int min; final int level; final boolean high;
        Event(int min, int level, boolean high) { this.min = min; this.level = level; this.high = high; }
    }

    private TideWidgetDay() { }

    private static Calendar cal(long now, int addDays) {
        Calendar c = Calendar.getInstance(KST, Locale.KOREA);
        c.setTimeInMillis(now);
        c.add(Calendar.DAY_OF_MONTH, addDays);
        return c;
    }

    /** 한국 날짜 열쇠. 예: (2026-12-27 11:50 KST, 1) → "20261228" */
    static String key(long now, int addDays) {
        Calendar c = cal(now, addDays);
        return String.format(Locale.US, "%04d%02d%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    /** 오늘 한국 0시부터 지난 분. 예: 11:50 KST → 710 */
    static int minuteOfDay(long now) {
        Calendar c = cal(now, 0);
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE);
    }

    /** 요일(0 = 일요일)과 날짜. 예: (2026-12-27, 0) → {0, 27} */
    static int[] dayOf(long now, int addDays) {
        Calendar c = cal(now, addDays);
        return new int[]{c.get(Calendar.DAY_OF_WEEK) - 1, c.get(Calendar.DAY_OF_MONTH)};
    }

    /** 한국 날짜를 세는 번호(하루에 1씩 커진다). 고른 날짜를 자정이 지나도 같은 날로 붙들어 두려고 쓴다. */
    static int dayNumber(long now) { return (int) Math.floorDiv(now + 9 * 3600000L, 86400000L); }

    /**
     * 그 시각 해의 높이(도, 지평선 아래는 음수) — 앱 화면이 쓰는 SunCalc.getPosition 과 같은 식.
     * 예: 서귀포 2026-12-27 정오 → 약 33도
     * @param min 그날 한국 0시부터 지난 분
     */
    static double sunAltitude(long now, int min, double lat, double lon) {
        double rad = Math.PI / 180, d = (dayNumber(now) - 9 / 24.0 + min / (double) DAY) - 0.5 + 2440588 - 2451545;
        double m = rad * (357.5291 + 0.98560028 * d);
        double l = m + rad * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m)) + rad * 102.9372 + Math.PI, e = rad * 23.4397;
        double dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l));
        double h = rad * (280.16 + 360.9856235 * d) + rad * lon - ra;
        return Math.asin(Math.sin(rad * lat) * Math.sin(dec) + Math.cos(rad * lat) * Math.cos(dec) * Math.cos(h)) / rad;
    }

    /** 분 → 시계 글자. 내일 것도 시계로 쓴다. 예: 748 → "12:28" · 1455 → "00:15" */
    static String clock(int min) {
        int m = ((min % DAY) + DAY) % DAY;
        return String.format(Locale.US, "%02d:%02d", m / 60, m % 60);
    }

    /** 지금 다음에 오는 만조·간조. 없으면 null. 꼭 그 분이면 이미 지난 것으로 본다. */
    static Event next(List<Event> events, int now) {
        for (Event e : events) if (e.min > now) return e;
        return null;
    }

    /** 오늘(0~1439분) 것만. */
    static List<Event> today(List<Event> events) {
        List<Event> out = new ArrayList<>();
        for (Event e : events) if (e.min >= 0 && e.min < DAY) out.add(e);
        return out;
    }

    /** 그 시각의 물 높이(만조와 간조 사이를 물결 모양으로 잇는다). 앞뒤 자료가 없으면 NaN. */
    static double levelAt(List<Event> events, int min) {
        for (int i = 0; i + 1 < events.size(); i++) {
            Event a = events.get(i), b = events.get(i + 1);
            if (a.min <= min && min <= b.min && b.min > a.min) {
                return (a.level + b.level) / 2.0
                        + (a.level - b.level) / 2.0 * Math.cos(Math.PI * (min - a.min) / (b.min - a.min));
            }
        }
        return Double.NaN;
    }

    /** 조차 % 를 앱 화면과 같은 말로. 예: 88 → "사리 쪽" · 50 → "중간" · 20 → "조금 쪽" */
    static String flowWord(int flow) { return flow >= 67 ? "사리 쪽" : flow <= 33 ? "조금 쪽" : "중간"; }

    /** 앞선 만조·간조에서 오르내린 높이. 앞의 것을 모르면 null. 예: 간조 -11 다음 만조 299 → 310 */
    static Integer diff(List<Event> events, Event e) {
        int i = events.indexOf(e);
        return i > 0 ? e.level - events.get(i - 1).level : null;
    }

    /** 위젯 높이를 나눈 결과(dp). nav = 날짜 띠, list 0 = 지역 목록 자리가 없다(지역은 위쪽 단추로 바꾼다). */
    static final class Room {
        final int nav, list, graph; final boolean key, foot;
        Room(int nav, int list, int graph, boolean key, boolean foot) { this.nav = nav; this.list = list; this.graph = graph; this.key = key; this.foot = foot; }
    }

    static final int ROW = 43;   // 목록 한 줄(tide_widget_row.xml 42dp + 구분선 1dp)
    static final int NAV = 44, NAV_SLIM = 32;   // 날짜 띠(tide_widget.xml 의 두 줄과 같아야 한다)

    /**
     * 위젯 높이를 날짜 띠·그래프·지역 목록에 나눈다. 목록 자리는 즐겨찾기 수와 상관없이 늘 같다 — 지역을 빼도 그래프 크기가 그대로다
     * (사용자 2026-12-27 「그래프의 크기는 유지하되 아래 하단의 리스트에 즐겨찾기 지역을 추가하세요」).
     * 목록은 마지막 줄이 반쯤 보이게 끊는다 — 딱 떨어지면 더 있는 줄 모른다.
     * 예: room(452, true, true) → 날짜 띠 44 · 목록 149 · 그래프 165 / room(176, true, true) → 날짜 띠 32 · 목록 0 · 그래프 94
     * @param height 위젯 높이 @param marks 정조·최강이 있나 @param places 지역 목록이 있는 종류(세로 5칸)인가
     */
    static Room room(int height, boolean marks, boolean places) {
        int body = height - 50;   // 위 여백 8 · 첫 줄 36 · 아래 여백 6
        int nav = body < 150 ? NAV_SLIM : NAV;
        if (body - nav < 44) return new Room(0, 0, Math.max(44, body), false, false);   // 아주 낮으면 그래프만
        int rest = body - nav, free = rest - 190, list = !places || free < ROW ? 0 : free < ROW + 20 ? ROW : (free - 20) / ROW * ROW + 20;
        int one = rest - list, lines = (marks && one >= 160 ? 1 : 0) + (one >= 125 ? 1 : 0);
        return new Room(nav, list, one - (lines > 0 ? 6 : 0) - lines * 19, marks && one >= 160, one >= 125);
    }

    /**
     * 정조·최강 예측을 이어 붙인다. 서버는 오늘 것을 「지금 이후」만 주므로 새로 받은 것으로 통째로 바꾸면 지나간 정조가 사라진다.
     * 예: 예전 [2시, 10시, 15시] + 14시부터 새로 받은 [15시, 22시] → [2시, 10시, 15시, 22시]
     * @param old,fresh {시, 유속} 들 @param from 새로 받은 자료의 첫 시(그 칸은 앞을 몰라 정조·최강인지 서버도 판단하지 않는다)
     */
    static List<double[]> join(List<double[]> old, List<double[]> fresh, int from) {
        List<double[]> out = new ArrayList<>();
        for (double[] x : old) if (x[0] <= from) out.add(x);
        for (double[] x : fresh) if (x[0] > from) out.add(x);
        return out;
    }

    /**
     * 다음에 위젯을 다시 그릴 때(밀리초) — 다음 만조·간조가 지난 직후, 자정, 15분 뒤 중 가장 이른 때.
     * 안드로이드가 몇 분 늦게 울릴 수 있다(정확한 알람은 따로 권한이 필요해 쓰지 않는다).
     * 없으면: 12:28 이 지났는데도 다음 갱신(30분 간격)까지 「다음 만조 12:28」로 남는다.
     */
    static long nextRefresh(long now, Event next) {
        int cur = minuteOfDay(now);
        int at = Math.min(cur + 15, DAY);
        if (next != null) at = Math.min(at, next.min);
        long minuteStart = now - Math.floorMod(now, 60000L);
        return minuteStart + (at - cur) * 60000L + 1000L;
    }
}
