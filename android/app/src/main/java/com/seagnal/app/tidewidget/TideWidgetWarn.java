package com.seagnal.app.tidewidget;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 조석 지점의 특보 배지 규칙만 모은 곳(안드로이드 화면과 무관 — 그냥 자바로 시험할 수 있다).
 *
 * [규칙 — 사용자 확정 2026-12-27]
 *   · 풍랑은 해상 구역, 강풍은 육상 구역, 태풍은 어느 한쪽이라도. 배지는 종류마다 하나, 많아야 둘
 *   · 발효 전이면(예비특보든 발표 뒤 발효 전이든) 「풍랑예비」 — "배지는 발효 전이면 예비라고 붙여줘"
 *   · 바깥 앞바다에만 특보고 항구 안쪽이 빠졌어도 붙인다 — "붙이자"
 *   · 「다가오는 특보」 = 이미 내려진 특보가 바뀐다고 발표된 때만. 배지에는 안 붙이고 누르면 뜨는 창에만 적는다
 *   · 특보 이름과 구역 이름은 띄어 쓰지 않는다
 *
 * [연계] ← TideWidgetAlerts(서버 자료를 이 모양으로) → TideWidgetGraph.badges(그림) · TideWidgetAlertActivity(창)
 * [시험] local_server/scripts/test_tide_widget.js
 */
final class TideWidgetWarn {

    private static final TimeZone KST = TimeZone.getTimeZone("Asia/Seoul");

    /** 특보 하나. kind = 풍랑·강풍·태풍, level = 주의보·경보·예비, issued·effect·clear = 서버가 준 시각 글자(없으면 빈 글자) */
    static final class Warn {
        final String kind, level, zone, issued, effect, clear;
        final boolean active;            // 지금 발효 중
        boolean change, outerOnly;       // 다가오는 특보(바뀜) · 항구 안쪽 바다는 빠짐
        Warn(String kind, String level, String zone, boolean active, String issued, String effect, String clear) {
            this.kind = kind; this.level = level; this.zone = zone; this.active = active;
            this.issued = issued; this.effect = effect; this.clear = clear;
        }
        /** 예: 「풍랑주의보」 · 발효 전이면 「풍랑예비」 · 다가오는 특보는 바뀔 등급 그대로 「풍랑경보」 */
        String name() { return kind + (active || change ? level : "예비"); }
        /** 높을수록 앞선다 — 발효 중 > 발표됐지만 발효 전 > 예비특보, 그 안에서 태풍, 경보 순 */
        int rank() {
            return (active ? 100 : effect.contains("(") ? 0 : 50) + (kind.equals("태풍") ? 10 : 0) + (level.equals("경보") ? 2 : level.equals("주의보") ? 1 : 0);
        }
        private boolean same(Warn o) {
            return kind.equals(o.kind) && level.equals(o.level) && active == o.active && issued.equals(o.issued) && effect.equals(o.effect) && clear.equals(o.clear);
        }
    }

    /** 구역 한 칸 — 지금 것(now)과 그다음 것(next). 둘 다 없을 수 있다. */
    static final class Cell {
        final Warn now, next;
        Cell(Warn now, Warn next) { this.now = now; this.next = next; }
    }

    /** 한 지점의 결과. badges = 배지(최대 둘), lines = 창에 적을 순서(다가오는 특보는 맨 뒤), unknown = 확인 못 한 쪽(없으면 빈 글자) */
    static final class Result {
        final List<Warn> badges = new ArrayList<>(), lines = new ArrayList<>();
        String unknown = "";
        boolean checking;   // unknown 이지만 지금 받아 보는 중
        /** 그릴 배지가 있나 — 받아 보는 중이면 「모름」 배지 대신 물결 고리가 돈다 */
        boolean shown() { return !badges.isEmpty() || !unknown.isEmpty() && !checking; }
    }

    private TideWidgetWarn() { }

    /**
     * 세 칸을 모아 배지와 창 내용을 정한다. 자료를 못 받은 칸은 null.
     * 예: 앞바다 풍랑주의보 + 항구 안쪽 없음 + 육지 강풍 예비 → 배지 「풍랑주의보」「강풍예비」
     * @param outer 앞바다(부모) 칸 @param inner 항구 안쪽(자식) 칸 @param hasInner 이 지점에 안쪽 칸이 있나 @param land 육지 칸 @param hasLand 육지 구역이 있나
     */
    static Result result(Cell outer, Cell inner, boolean hasInner, Cell land, boolean hasLand) {
        Result r = new Result();
        List<Warn> all = new ArrayList<>(), later = new ArrayList<>();
        boolean seaOk = outer != null && (!hasInner || inner != null);
        if (seaOk) {
            Warn in = hasInner ? inner.now : null, out = outer.now;
            if (out != null && hasInner && in == null) out.outerOnly = true;
            if (out != null && (in == null || in.same(out))) all.add(out);          // 둘이 같으면 앞바다 이름 하나로
            else if (in != null && out == null) all.add(in);
            else if (in != null) { boolean first = in.rank() >= out.rank(); all.add(first ? in : out); all.add(first ? out : in); }
            add(outer, all, later);
        }
        if (hasLand && land != null) {
            if (land.now != null) all.add(land.now);
            add(land, all, later);
        }
        for (Warn w : all) {
            int same = -1;
            for (int i = 0; i < r.badges.size(); i++) if (r.badges.get(i).kind.equals(w.kind)) same = i;
            if (same < 0) r.badges.add(w); else if (w.rank() > r.badges.get(same).rank()) r.badges.set(same, w);
        }
        while (r.badges.size() > 2) {
            int low = 0;
            for (int i = 1; i < r.badges.size(); i++) if (r.badges.get(i).rank() < r.badges.get(low).rank()) low = i;
            r.badges.remove(low);
        }
        r.lines.addAll(all);
        r.lines.addAll(later);
        r.unknown = !seaOk && hasLand && land == null ? "바다와 육지" : !seaOk ? "바다" : hasLand && land == null ? "육지" : "";
        return r;
    }

    /** 다음 것 — 발효 중인 특보의 종류·등급이 바뀐다고 발표됐으면 다가오는 특보, 아니면 따로 적는 예비. */
    private static void add(Cell c, List<Warn> all, List<Warn> later) {
        Warn n = c.next;
        if (n == null) return;
        n.change = c.now != null && c.now.active && !n.level.equals("예비") && !(n.kind.equals(c.now.kind) && n.level.equals(c.now.level));
        (n.change ? later : all).add(n);
    }

    private static final Pattern DATE = Pattern.compile("^(?:(\\d{4})[년-]\\s*)?(?:(\\d{1,2})[월-]\\s*)?(\\d{1,2})일?\\s*(.*)$"),
            CLOCK = Pattern.compile("^(\\d{1,2})(?:시\\s*(\\d{1,2})분|:(\\d{2})).*$"), SPAN = Pattern.compile("^(.*?)\\s*\\((.+)\\)$");

    /**
     * 서버가 준 시각 글자를 읽기 쉽게. 못 읽으면 받은 글자 그대로.
     * 예: "2026년 12월 27일 06시 00분" → "12월 27일(일) 06:00" · "29일 오전(09시~12시)" → "12월 29일(화) 오전⏎09시~12시 사이"
     */
    static String when(String s, long now) {
        Matcher m = DATE.matcher(s == null ? "" : s.trim());
        if (!m.matches()) return s == null ? "" : s;
        Calendar c = Calendar.getInstance(KST, Locale.KOREA);
        c.setTimeInMillis(now);
        int today = c.get(Calendar.DAY_OF_MONTH), day = Integer.parseInt(m.group(3));
        if (m.group(2) != null) {
            if (m.group(1) != null) c.set(Calendar.YEAR, Integer.parseInt(m.group(1)));
            c.set(Calendar.DAY_OF_MONTH, 1);
            c.set(Calendar.MONTH, Integer.parseInt(m.group(2)) - 1);
        } else if (day < today - 7) {   // 달을 안 적은 해제 예고 — 날짜가 한참 앞이면 다음 달
            c.set(Calendar.DAY_OF_MONTH, 1);
            c.add(Calendar.MONTH, 1);
        }
        c.set(Calendar.DAY_OF_MONTH, day);
        String head = (c.get(Calendar.MONTH) + 1) + "월 " + day + "일(" + "일월화수목금토".charAt(c.get(Calendar.DAY_OF_WEEK) - 1) + ")", rest = m.group(4);
        Matcher t = CLOCK.matcher(rest), g = SPAN.matcher(rest);
        if (g.matches()) return (head + " " + g.group(1)).trim() + "\n" + g.group(2) + " 사이";
        if (t.matches()) return head + " " + String.format(Locale.US, "%02d:%s", Integer.parseInt(t.group(1)), t.group(2) != null ? t.group(2) : t.group(3));
        return (head + " " + rest).trim();
    }

    /** 밀리초 → 서버 글자와 같은 꼴. 0(모름)이면 빈 글자. 예: "2026년 12월 27일 06시 00분" */
    static String text(long ms) {
        if (ms <= 0) return "";
        Calendar c = Calendar.getInstance(KST, Locale.KOREA);
        c.setTimeInMillis(ms);
        return String.format(Locale.US, "%d년 %02d월 %02d일 %02d시 %02d분", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1,
                c.get(Calendar.DAY_OF_MONTH), c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE));
    }
}
