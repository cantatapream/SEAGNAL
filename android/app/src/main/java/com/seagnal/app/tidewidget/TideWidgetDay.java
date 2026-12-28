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
 * [연계] ← TideWidgetProvider(글자·크기 나누기·다음 갱신 시각) · TideWidgetGraph(곡선) · TideWidgetCurrent(정조·최강 고르기)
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

    /**
     * 앱 설정 「글자 크기」 → 위젯 글자 배율. 처음 시안 크기(1.0)는 실제 휴대폰에서 작았다(사용자 2026-12-27 23:47 「텍스트 크기가 많이 작은 것 같은데」)
     * → 「작게」도 1.1 배에서 시작하고 앱 화면과 비슷한 비율로 커진다. 폭이 좁으면 첫 줄이 겹치지 않는 데까지만.
     * 휴대폰 화면 설정에 따라 같은 4칸도 500dp 가 넘는다(사용자 휴대폰 사진에서 약 505dp) — 그만큼 글자가 눈에 작아지므로 폭에 맞춰 더 키운다.
     * 예: font("medium", 317) → 1.25 · font("medium", 505) → 1.71 · font("large", 246) → 1.07
     */
    static float font(String size, int width) { return Math.min(1.8f, graphFont(size, width)); }   // 1.8 = 목록 한 줄(42dp)에 글자가 들어가는 끝
    /** 그래프 안 글자의 배율 — 1.8 에서 막지 않는다. 없으면: 폭 505dp 인 휴대폰에서 「크게」가 「보통」과 거의 같다(1.71 → 1.80). 예: graphFont("large", 505) → 1.91 */
    static float graphFont(String size, int width) {
        float k = "small".equals(size) ? 1.1f : "large".equals(size) ? 1.4f : 1.25f;
        return Math.max(1, Math.min(k * Math.max(1, width / 370f), width / 230f));
    }
    /** 글이 자리에 들어가는 가장 큰 배율(1~k). 한글은 글자 크기만큼, 영문·숫자는 0.6 만큼 폭을 쓴다. @param size 배율 1 일 때 글자 크기 @param room 자리(dp) */
    static float fit(String text, float size, float room, float k) {
        return Math.max(1, Math.min(k, room / textWidth(text, size)));
    }
    static float textWidth(String text, float size) {
        float w = 0;
        for (char ch : text.toCharArray()) w += ch > 255 ? size : size * .6f;
        return Math.max(1, w);
    }

    /** 위젯 높이를 나눈 결과(dp). nav = 날짜 띠, list 0 = 지역 목록 자리가 없다(지역은 위쪽 단추로 바꾼다). */
    static final class Room {
        final int nav, list, graph; final boolean key, foot;
        Room(int nav, int list, int graph, boolean key, boolean foot) { this.nav = nav; this.list = list; this.graph = graph; this.key = key; this.foot = foot; }
    }

    static final int ROW = 43;   // 목록 한 줄(tide_widget_row.xml 42dp + 구분선 1dp)
    static final int NAV = 44, NAV_SLIM = 32;   // 날짜 띠(tide_widget.xml 의 두 줄과 같아야 한다)
    /** 한 줄 날짜 띠의 높이 — 폭 370dp 를 넘으면 그만큼 높인다(촘촘한 화면에서 ‹ › 가 누르기 어려웠다. 사용자 2026-12-28 21:28). 예: slim(330) → 32 / slim(505) → 40 */
    static int slim(int width) { return Math.round(NAV_SLIM * Math.max(1, Math.min(1.25f, width / 370f))); }

    /**
     * 위젯 높이를 날짜 띠·그래프·지역 목록에 나눈다. 목록 자리는 즐겨찾기 수와 상관없이 늘 같다 — 지역을 빼도 그래프 크기가 그대로다
     * (사용자 2026-12-27 「그래프의 크기는 유지하되 아래 하단의 리스트에 즐겨찾기 지역을 추가하세요」).
     * 목록은 마지막 줄이 반쯤 보이게 끊는다 — 딱 떨어지면 더 있는 줄 모른다.
     * 예: room(452, true, true) → 날짜 띠 44 · 목록 149 · 그래프 165 / room(268, true, false) → 날짜 띠 32 · 목록 0 · 그래프 161(기호 풀이 줄은 뺌)
     * @param line 그래프 아래 글자 한 줄의 높이(배율 1 이면 19) @param week 두 줄 날짜 띠의 높이(보통 NAV) @param slim 한 줄 날짜 띠의 높이
     * @param height 위젯 높이 @param marks 정조·최강이 있나 @param places 지역 목록이 있는 종류(세로 5칸)인가
     */
    static Room room(int height, boolean marks, boolean places, int line, int week, int slim) {
        int body = height - 50;   // 위 여백 8 · 첫 줄 36 · 아래 여백 6
        float k = line / 18f;   // 글자 배율(줄 높이 = 19 × 배율 × .95)
        int big = Math.round(190 * Math.max(1, line / 22f));   // 목록 위에 남겨 두는 자리(그래프와 그 아래 글자 두 줄)
        // 3칸의 그래프도 5칸만큼 커야 한다(사용자 2026-12-28 13:20 「그래프도 세로 5칸에 표시된 그래프 크기 정도는 되어야해」) — 모자라면 날짜 띠를 한 줄로 줄이고 기호 풀이 줄을 뺀다
        boolean tight = body < 150 || (places ? body - week < 125 * k && body - week - big < ROW : body - week - 6 - (marks ? 2 : 1) * line < 165 * line / 19f);
        int nav = tight ? slim : week;
        if (body - nav < 44) return new Room(0, 0, Math.max(44, body), false, false);   // 아주 낮으면 그래프만
        int rest = body - nav, free = rest - big, list = !places || free < ROW ? 0 : free < ROW + 20 ? ROW : (free - 20) / ROW * ROW + 20;
        int one = rest - list;
        // 기호 풀이 줄은 그래프 글자가 함께 커질 자리가 남을 때만 — 없으면: 「크게」로 할수록 시각 글자가 오히려 작아진다
        boolean key = marks && (places || !tight) && one >= 160 && one - 6 - 2 * line >= 98 * Math.min(1.35f, line / 19f);
        boolean foot = one >= 125 && (list > 0 || one - 6 - line >= 125 * k);   // 조차·월출 줄도 그래프가 넉넉할 때만
        int lines = (key ? 1 : 0) + (foot ? 1 : 0);
        return new Room(nav, list, one - (lines > 0 ? 6 : 0) - lines * line, key, foot);
    }

    /**
     * 글자형 위젯의 높이 나누기 — 날짜 띠는 늘 한 줄, 목록은 네 줄 반까지. 카드가 폭에 견줘 납작해지지 않게 먼저 자리를 준다.
     * 다른 지점이 넷 이하면 맨 아래 「추가하세요」 줄까지 온전히 보이게 맞춘다. 더 많으면 반쯤 보이게 끊어 더 있다고 알린다.
     * 예: textRoom(649, 505, true, true, 31, 4) → 목록 215 · 가운데 그림 307
     * @param foot 조차·일출 줄이 있나(세로 3·5칸) @param places 지역 목록이 있는 종류(세로 5칸)인가 @param line 그 줄의 높이 @param others 목록에 나올 지점 수
     */
    static Room textRoom(int height, int width, boolean foot, boolean places, int line, int others) {
        int slim = slim(width), rest = height - 50 - slim - (foot ? line + 6 : 0), free = rest - Math.round(width * .46f), all = (others + 1) * ROW;
        int list = !foot || !places || free < ROW ? 0 : others <= 4 && all <= free ? all : free < ROW + 20 ? ROW : Math.min(4, (free - 20) / ROW) * ROW + 20;
        return new Room(slim, list, Math.max(44, rest - list), false, foot);
    }

    /**
     * 1시간 간격 유속에서 정조와 가장 센 때를 고른다 — 서버의 services/tidal_current_day.js currentEvents 와 같은 규칙이다(시험이 둘을 맞대어 본다).
     * 서버 것을 그대로 못 쓰는 까닭: 서버는 하루씩 끊어 보고 오늘 것은 「지금 이후」만 봐서 지나간 것과 자정 앞뒤 것이 빠진다.
     * @param v 시각 순 유속. 모르는 시각은 NaN(그 앞뒤를 이어 보지 않는다) @returns {몇 번째 칸, 유속, 0 = 정조 · 1 = 가장 센 때} 들
     */
    static List<double[]> currents(double[] v) {
        List<double[]> out = new ArrayList<>();
        for (int from = 0, to; from < v.length; from = to + 1) {
            for (to = from; to < v.length && !Double.isNaN(v[to]); ) to++;   // from..to-1 이 이어진 덩어리
            List<double[]> ex = new ArrayList<>();
            for (int i = from + 1; i < to - 1; i++) {
                int j = i;
                while (j + 1 < to - 1 && v[j + 1] == v[i]) j++;   // 같은 값이 이어지면 첫 칸
                if (v[i] < v[i - 1] && v[i] < v[j + 1]) ex.add(new double[]{i, v[i], 0});
                else if (v[i] > v[i - 1] && v[i] > v[j + 1]) ex.add(new double[]{i, v[i], 1});
                i = j;
            }
            while (true) {   // 차이가 작은 이웃 쌍은 흔들림이다 — 작은 것부터 함께 지운다
                int at = -1;
                double low = Double.MAX_VALUE;
                for (int i = 0; i + 1 < ex.size(); i++) {
                    double d = Math.abs(ex.get(i)[1] - ex.get(i + 1)[1]);
                    if (d < low) { low = d; at = i; }
                }
                if (at < 0 || low >= SWING) break;
                ex.remove(at); ex.remove(at);
            }
            if (ex.size() == 1) {   // 하나만 남으면 덩어리 어느 쪽으로든 그만큼은 오르내려야 한다
                double most = 0;
                for (int i = from; i < to; i++) most = Math.max(most, ex.get(0)[2] == 1 ? ex.get(0)[1] - v[i] : v[i] - ex.get(0)[1]);
                if (most < SWING) ex.clear();
            }
            out.addAll(ex);
        }
        return out;
    }
    private static final double SWING = .05 - 1e-9;   // 이보다 작은 오르내림은 세지 않는다(m/s)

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
