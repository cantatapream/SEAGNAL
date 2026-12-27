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
 * [연계] ← TideWidgetProvider(글자·다음 갱신 시각) · TideWidgetGraph(곡선)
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
