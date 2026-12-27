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

    /** 날짜 글자. 예: "27일(일)" */
    static String dateLabel(long now) {
        Calendar c = cal(now, 0);
        return c.get(Calendar.DAY_OF_MONTH) + "일(" + "일월화수목금토".charAt(c.get(Calendar.DAY_OF_WEEK) - 1) + ")";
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

    /** 위젯 높이를 나눈 결과(dp). graph 0 = 곡선이 뭉개질 만큼 낮아 오늘 시각을 글자로 쓴다. list 0 = 지역 목록 자리가 없다. */
    static final class Room {
        final int list; final int graph; final boolean key; final boolean foot;
        Room(int list, int graph, boolean key, boolean foot) { this.list = list; this.graph = graph; this.key = key; this.foot = foot; }
    }

    static final int ROW = 43;   // 목록 한 줄(tide_widget_row.xml 42dp + 구분선 1dp)

    /**
     * 위젯 높이를 큰 그래프와 지역 목록에 나눈다. 큰 그래프 쪽이 190dp 아래로 줄지 않는 만큼만 목록에 준다.
     * 목록이 다 안 들어가면 마지막 줄을 반쯤 보이게 끊는다 — 딱 떨어지면 더 있는 줄 모른다.
     * 예: room(452, 4, true) → 목록 172 · room(452, 0, true) → 목록 0 · room(268, 4, true) → 목록 0
     * @param height 위젯 높이 @param rest 큰 그래프에 나온 곳을 뺀 즐겨찾기 수 @param marks 정조·최강이 있나
     */
    static Room room(int height, int rest, boolean marks) {
        int body = height - 50;   // 위 여백 8 · 첫 줄 36 · 아래 여백 6
        int free = body - 190, full = rest * ROW, list = 0;
        if (rest > 0 && free >= ROW) list = full <= free ? full : free < ROW + 20 ? ROW : (free - 20) / ROW * ROW + 20;
        int one = body - list;
        boolean key = marks && one >= 180;
        int graph = one - 36 - 4 - 19 - (key ? 19 : 0);   // 다음 만조 줄 · 사이 · 조차 줄 · 기호 풀이 줄
        if (graph >= 44) return new Room(list, graph, key, true);
        if (graph + 19 >= 44) return new Room(0, graph + 19, false, false);
        return new Room(0, 0, false, one >= 36 + 18 + 19);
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
