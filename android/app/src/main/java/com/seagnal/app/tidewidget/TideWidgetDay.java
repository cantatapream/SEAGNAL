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
 * [연계] ← TideWidgetProvider(다음 갱신 시각·낮과 밤) · TideWidgetArt(높이 나누기·곡선·남은 시간) · TideWidgetCurrent(정조·최강 고르기)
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
     * 앱 설정 「글자 크기」 → 특보 창(TideWidgetAlertActivity)의 글자 배율. 위젯 글자의 배율은 TideWidgetArt 가 정한다. 처음 시안 크기(1.0)는 실제 휴대폰에서 작았다(사용자 2026-12-27 23:47 「텍스트 크기가 많이 작은 것 같은데」)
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

    /** 위젯 높이를 나눈 결과(시안 단위 — 폭 505 기준). 0 이나 false 는 그 줄을 뺀 것이다. */
    static final class Room {
        float head, main, flow, key, speed, facts, list; boolean week, places;   // main 그래프 또는 만조·간조 칸 · flow 정조·최강 한 줄 · key 기호 풀이 · speed 정조·최강 두 칸(글자형) · list 목록 줄이 쓸 수 있는 높이
    }
    private static final float WEEK = 47, MORE = 43;   // 날짜 띠와 그 아래 간격 · 목록 아래 「추가」 단추와 그 위 간격

    /**
     * 위젯 높이를 나눈다. 낮으면 덜 중요한 줄부터 뺀다(조차·해와 달 → 정조·최강 → 날짜 띠).
     * 목록 자리는 즐겨찾기 수와 상관없이 같다 — 지역을 빼도 그래프 크기가 그대로다(사용자 2026-12-27 「그래프의 크기는 유지하되 …」). 네 곳이 넘을 때만 마지막 줄이 반쯤 보이게 끊는다.
     * 예: room(649, false, false, true, 4) → 그래프 203 · 목록 180 / room(244, true, false, false, 4) → 그래프 149, 날짜 띠 없음(첫 줄의 ‹ › 로 넘긴다)
     * @param h 위젯 높이(시안 단위) @param flat 세로 2칸 모양 @param text 글자형 @param places 지역 목록이 있는 종류 @param others 목록에 나올 지점 수
     */
    static Room room(float h, boolean flat, boolean text, boolean places, int others) {
        Room r = new Room();
        r.head = flat ? 50 : 59;
        r.week = text || !flat;
        if (places && !flat) {
            r.facts = 37;
            if (text) r.speed = 57; else { r.flow = 40; r.key = 26; }
            float rest = h - 14 - r.head - WEEK - r.facts - (text ? r.speed + 8 : r.flow + r.key) - MORE;
            for (float list : new float[]{others > 4 ? 157 : 180, 157, 112, 67, 45}) if (rest - list >= 170) {
                r.places = true; r.main = Math.min(290, rest - list); r.list = rest - r.main;
                return r;
            }
            r.key = 0;   // 목록이 들어갈 높이가 아니다 — 세로 3칸처럼
        }
        if (flat) { if (!text) r.flow = 36; }
        else { r.facts = 31; if (text) r.speed = 46; else r.flow = 40; }
        for (int step = 0; ; step++) {
            r.main = h - (flat ? 9 : 10) - r.head - (r.week ? WEEK : 0) - r.facts - (r.speed > 0 ? r.speed + 8 : 0) - r.flow;
            if (step == 0 && r.main < 125) r.facts = 0;
            else if (step == 1 && r.main < 90) r.flow = r.speed = 0;
            else if (step == 2 && r.main < 80) r.week = false;
            else if (step > 2) break;
        }
        r.main = Math.max(40, r.main);
        return r;
    }

    /** 남은 시간을 어림해서 — 위젯은 15분쯤마다 다시 그려져 분까지 적으면 틀린다. 예: about(281) → "약 5시간 후" · about(100) → "약 1시간 30분 후" · about(8) → "곧" */
    static String about(int min) {
        if (min <= 10) return "곧";
        if (min < 55) return "약 " + Math.round(min / 10f) * 10 + "분 후";
        int half = min >= 180 ? Math.round(min / 60f) * 2 : Math.round(min / 30f);
        return "약 " + half / 2 + "시간" + (half % 2 == 1 ? " 30분" : "") + " 후";
    }

    /** 지금이 밤인가 — 일출 전이거나 일몰부터. 일출·일몰을 모르면 해의 높이로 가른다. @param rise,set 오늘의 일출·일몰(분), 모르면 음수 */
    static boolean night(long now, int rise, int set, double lat, double lon) {
        int min = minuteOfDay(now);
        return rise < 0 || set < 0 ? sunAltitude(now, min, lat, lon) < -.8 : min < rise || min >= set;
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
     * 정조 — 물이 흐르는 방향이 반대로 바뀌는 때(사용자 2027-01-01 23:06 「방향이 바뀌는 때로 고치기」).
     * 약해지는 때(currents)로 고르면 조금 무렵에는 오르내림이 작아 정조가 통째로 빠졌다(부산 2027-01-01 04시·09시 40분).
     * 물이 주로 오가는 길을 찾아 그 길을 따라 본 유속이 +와 - 를 넘나드는 때를 두 시각 사이에서 비례로 잡는다. 한쪽으로만 흐르면 없다.
     * @param v,deg 시각 순 유속과 흘러가는 방향(도). 모르는 시각은 NaN @returns 첫 칸부터 몇 분 뒤인가(10분 단위, 1시간 간격 예측이라 어림이다)
     */
    static List<Integer> turns(double[] v, double[] deg) {
        int n = v.length, known = 0;
        double[] x = new double[n], y = new double[n], along = new double[n];
        double mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
        for (int i = 0; i < n; i++) {
            x[i] = v[i] * Math.sin(Math.toRadians(deg[i])); y[i] = v[i] * Math.cos(Math.toRadians(deg[i]));
            if (!Double.isNaN(x[i])) { mx += x[i]; my += y[i]; known++; }
        }
        mx /= known; my /= known;
        for (int i = 0; i < n; i++) if (!Double.isNaN(x[i])) { xx += (x[i] - mx) * (x[i] - mx); yy += (y[i] - my) * (y[i] - my); xy += (x[i] - mx) * (y[i] - my); }
        double way = Math.atan2(2 * xy, xx - yy) / 2;
        for (int i = 0; i < n; i++) along[i] = x[i] * Math.cos(way) + y[i] * Math.sin(way);
        List<Integer> out = new ArrayList<>();
        for (int from = 0, to; from < n; from = to + 1) {
            for (to = from; to < n && !Double.isNaN(along[to]); ) to++;   // from..to-1 이 이어진 덩어리
            List<Integer> at = new ArrayList<>();   // 이 칸과 다음 칸 사이에서 바뀐다
            for (int i = from; i + 1 < to; i++) if (along[i] < 0 != along[i + 1] < 0) at.add(i);
            while (true) {   // 잠깐 살짝 넘어갔다 돌아온 것은 흔들림이다 — 작은 것부터 앞뒤를 함께 지운다
                int small = -1;
                double low = TURN;
                for (int k = 0; k + 1 < at.size(); k++) {
                    double most = 0;
                    for (int i = at.get(k) + 1; i <= at.get(k + 1); i++) most = Math.max(most, Math.abs(along[i]));
                    if (most < low - 1e-9) { low = most; small = k; }   // 1e-9: 같은 크기일 때 계산 끝자리 차이로 서버와 위젯이 다른 것을 지우지 않게
                }
                if (small < 0) break;
                at.remove(small); at.remove(small);
            }
            for (int i : at) out.add((int) Math.round((i + along[i] / (along[i] - along[i + 1])) * 6) * 10);
        }
        return out;
    }
    private static final double TURN = .02;   // 반대쪽 흐름이 이만큼도 안 되면 바뀐 것으로 세지 않는다(m/s, 예측 값의 눈금이 0.01)

    /**
     * 다음에 위젯을 다시 그릴 때(밀리초) — 다음 만조·간조가 지난 직후, 일출·일몰(낮·밤 디자인이 바뀐다), 자정, 15분 뒤 중 가장 이른 때.
     * 안드로이드가 몇 분 늦게 울릴 수 있다(정확한 알람은 따로 권한이 필요해 쓰지 않는다).
     * 없으면: 12:28 이 지났는데도 다음 갱신(30분 간격)까지 「다음 만조 12:28」로 남는다.
     * @param sun 오늘의 일출·일몰(분). 지났거나 모르는 것은 무시한다
     */
    static long nextRefresh(long now, Event next, int... sun) {
        int cur = minuteOfDay(now);
        int at = Math.min(cur + 15, DAY);
        if (next != null) at = Math.min(at, next.min);
        for (int m : sun) if (m > cur) at = Math.min(at, m);
        long minuteStart = now - Math.floorMod(now, 60000L);
        return minuteStart + (at - cur) * 60000L + 1000L;
    }
}
