package com.seagnal.app.tidewidget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 글자형 조석 위젯의 가운데 그림 — 만조·간조 카드와 정조·최강 유속 칸. 그래프형처럼 그림 한 장으로 만들어 붙인다.
 *
 * [읽는 법] 회색 카드 = 지나간 만조·간조, 흰 카드 = 다음에 올 것 · 정조·최강은 남은 시각만, 다 지나면 「오늘은 끝」 · ▲▼ = 앞선 것에서 오르내린 높이(cm)
 * [모양의 기준] 사용자가 고른 시안(2026-12-28 「1-2안」과 그 뒤 수정) — 길이 단위 u 는 위젯 폭의 1/100 이다.
 * [연계] ← TideWidgetProvider(가운데 그림) · TideWidgetListService(목록 한 줄의 시각들)
 */
final class TideWidgetTable {

    private static final int WHITE = 0xFFFFFFFF, DIM = 0xFFB9C3DD, PAST = 0xFF8B8F99, HIGH = 0xFFFF9A9A, LOW = 0xFF8FBCFF;
    private static final int SLACK = 0xFF7FF0D8, PEAK = 0xFFC9A6FF;

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG);   // 뒤의 둘이 없으면: 글자 폭이 반올림돼 「줄여서 맞춘」 글이 칸 밖으로 넘친다
    private static final float K = 1.1f;   // 자리를 나누고 글자를 칸에 맞추는 기준 배율 = 「크게」
    private final float u, r;   // r = 「크게」에 견준 글자 크기(font)

    private TideWidgetTable(Canvas c, float u, float r) { this.c = c; this.u = u; this.r = r; }

    /**
     * 앱 설정 「글자 크기」 → 「크게」에 견준 비율. 글자형은 글자가 칸을 채워 배율만 바꾸면 셋이 거의 같았다
     * → 「크게」로 칸에 맞춘 다음 이만큼 줄인다(사용자 2026-12-28 22:40 「차이가 나도록 하자」).
     */
    static float font(String size) { return "small".equals(size) ? .72f : "large".equals(size) ? 1 : .86f; }
    /** 글자형 위젯의 첫 줄·날짜 띠·목록 글자 배율(그래프형은 TideWidgetDay.font). 예: font("large", 505) → 1.8 · font("medium", 505) → 1.55 */
    static float font(String size, int width) { return Math.max(1, TideWidgetDay.font("large", width) * font(size)); }
    /** 칸에 맞춘 글자를 고른 크기로 줄인다. 9dp 아래로는 더 줄이지 않는다. */
    private float z(float size) { return Math.max(Math.min(size, 9), size * r); }

    /** 정조·최강을 받는 중 — 칸 자리에 테두리만 그린다. 물결 고리는 TideWidgetProvider.waiting 이 그 위에서 돌린다 */
    static final String WAIT = "WAIT";
    /** 그 칸에서 고리가 돌 자리. @return {왼쪽에 비울 폭, 고리의 가운데 높이}(dp) */
    static float[] waitAt(int width, int height, boolean big) {
        float u = width / 94.4f;
        return big ? new float[]{0, height - low(u, height) / 2} : new float[]{left(u, width) + 1.3f * u, (height + 1.4f * u) / 2};
    }
    private static float low(float u, float h) { return Math.min(14 * u * K, h * .34f); }   // 정조·최강 칸의 높이
    private static float left(float u, float w) { return (w - 1.3f * u) * 1.12f / 2.12f; }   // 세로 2칸에서 만조·간조 카드의 폭

    /**
     * 가운데 그림. @param width,height 크기(dp) @param dp 1dp 의 픽셀 수 @param now 그날 0시부터 지난 분(오늘이 아니면 -1)
     * @param r 글자 크기(font) @param why 정조·최강을 못 보여 주는 까닭(없으면 빈 글) @param big 세로 3·5칸 — 물 높이를 함께 쓰고 정조·최강을 카드 아래에 둔다. 아니면 카드 오른쪽에
     */
    static Bitmap day(TideWidgetStore.Tide t, TideWidgetCurrent.Marks marks, String why, int width, int height, float r, float dp, int now, boolean big) {
        Bitmap b = Bitmap.createBitmap(Math.round(width * dp), Math.round(height * dp), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        new TideWidgetTable(c, width / 94.4f, r).draw(t, marks, why, width, height, now, big);
        return b;
    }

    private void draw(TideWidgetStore.Tide t, TideWidgetCurrent.Marks marks, String why, float w, float h, int now, boolean big) {
        float gap = 1.3f * u, top = 1.4f * u;
        // 예측이 하루를 다 채우지 못한 날(모레, 또는 오래 못 받은 날) — 없는 시각을 「정조가 없다」로 읽지 않게 알린다
        String part = why.isEmpty() && marks.last < 23 ? (marks.last + 1) + "시부터는 아직 예측이 없습니다" : "";
        float note = part.isEmpty() ? 0 : 5.2f * u * K;
        if (!big) {
            float left = left(u, w), x = left + gap;
            tiles(t, now, 0, top, left, h - top, false);
            if (!why.isEmpty()) {
                border(x, top, w - x, h - top, 0xFF46507A);
                if (!why.equals(WAIT)) wrap(why, x, top, w - x, h - top, z(3.9f * u * K));
                return;
            }
            float each = (h - top - note - gap) / 2;
            box(true, marks, now, x, top, w - x, each, 4);
            box(false, marks, now, x, top + each + gap, w - x, each, 4);
            if (note > 0) fit(part, x + (w - x) / 2, h - 1.1f * u, z(3 * u * K), w - x, DIM, false);
            return;
        }
        boolean wait = why.equals(WAIT);
        float low = why.isEmpty() || wait ? low(u, h) : 0;
        if (!why.isEmpty() && !wait) note = 6 * u * K;
        tiles(t, now, 0, top, w, h - top - note - (low > 0 ? low + gap : 0), true);
        if (wait) border(0, h - low, w, low, 0xFF46507A);
        else if (low > 0) {
            box(true, marks, now, 0, h - note - low, (w - gap) / 2, low, 4.5f);
            box(false, marks, now, (w + gap) / 2, h - note - low, (w - gap) / 2, low, 4.5f);
        }
        if (note > 0) fit(why.isEmpty() ? part : why, w / 2, h - (why.isEmpty() ? .9f : 2) * u, z(3.6f * u * K), w, DIM, false);
    }

    /** 고른 날의 만조·간조를 모두 카드로. 세 번뿐인 날은 첫 카드를 두 칸 폭으로 놓는다. */
    private void tiles(TideWidgetStore.Tide t, int now, float x, float y, float w, float h, boolean big) {
        List<TideWidgetDay.Event> all = TideWidgetDay.today(t.events);
        TideWidgetDay.Event next = now < 0 ? null : TideWidgetDay.next(all, now);
        float gap = 1.3f * u, half = (w - gap) / 2;
        int rows = Math.max(1, (all.size() + 1) / 2), at = 0;
        float high = (h - gap * (rows - 1)) / rows;
        for (TideWidgetDay.Event e : all) {
            boolean wide = all.size() % 2 == 1 && at == 0, on = e == next, past = now >= 0 && e.min <= now;
            float left = x + (at % 2) * (half + gap), up = y + at / 2 * (high + gap), width = wide ? w : half;
            fill(left, up, width, high, on ? WHITE : past ? 0xFF2A2C33 : 0xFF212842);
            Integer d = TideWidgetDay.diff(t.events, e);
            String kind = e.high ? "만조" : "간조", rest = (big ? " " + e.level + "cm" : "") + (d == null ? "" : (d < 0 ? " ▼" : " ▲") + Math.abs(d));
            float small = z(Math.min(3.7f * u * K, high * .24f)), size = z(Math.min((big ? 9 : 6.4f) * u * K, high * .43f));
            float space = Math.min(.9f * u, high * .05f), line = up + (high - small - size - space) / 2 + small * .86f, mid = left + width / 2;
            float all1 = measure(kind, small, false) + measure(rest, small, false);
            if (all1 > width - 1.6f * u) { small *= (width - 1.6f * u) / all1; all1 = width - 1.6f * u; }
            text(kind, mid - all1 / 2, line, small, past ? PAST : on ? (e.high ? 0xFFC81E1E : 0xFF1452CC) : e.high ? HIGH : LOW, on);
            text(rest, mid - all1 / 2 + measure(kind, small, on), line, small, past ? PAST : on ? 0xFF46506C : DIM, false);
            fit(TideWidgetDay.clock(e.min), mid, line + space + size * .92f, size, width - 2 * u, past ? PAST : on ? 0xFF161B2E : WHITE, !past);
            at += wide ? 2 : 1;
        }
    }

    /** 정조 칸 또는 최강 유속 칸. 두 칸의 크기는 늘 같다. @param size 시각 글자 크기(u) */
    private void box(boolean slack, TideWidgetCurrent.Marks marks, int now, float x, float y, float w, float h, float size) {
        border(x, y, w, h, slack ? 0xFF3F8F83 : 0xFF8264B8);
        float small = z(Math.min(3.2f * u, h / 3.9f)), left = x + 1.6f * u, mid = y + h / 2;
        if (slack) text("정조", left, mid + small * .36f, small, SLACK, true);
        else {
            text("최강", left, mid - small * .2f, small, PEAK, true);
            text("유속", left, mid + small * .92f, small, PEAK, true);
        }
        List<String[]> cells = new ArrayList<>();
        if (slack) for (int s : marks.slack) { if (now < 0 || s * 60 + 59 >= now) cells.add(new String[]{hour(s), ""}); }
        else for (double[] q : marks.peaks) if (now < 0 || (int) q[0] * 60 + 59 >= now) cells.add(new String[]{hour((int) q[0]), String.format(Locale.US, " %.1fm/s", q[1])});
        if (cells.isEmpty()) {
            // 아침 시각을 못 받아 모르면 「없음」이라 하지 않는다
            boolean none = marks.whole && (slack ? marks.slack.isEmpty() : marks.peaks.isEmpty());
            fit(now < 0 || none ? "없음" : "오늘은 끝", x + w / 2, mid + z(size * u * K) * .33f, z(3.9f * u * K), w - 18 * u, DIM, false);
            return;
        }
        // 정조는 늘 한 줄, 최강 유속은 둘까지 위아래·셋부터 두 칸씩. 칸 한가운데에 놓되 이름표에 닿으면 이름표 오른쪽 자리의 가운데에 (사용자 2026-12-28 17:53)
        float from = left + measure("최강", small, true) + 1.2f * u, room = x + w - from - 1.1f * u, s = size * u * K;
        int cols = slack ? cells.size() : cells.size() < 3 ? 1 : 2, rows = (cells.size() + cols - 1) / cols;
        for (int pass = 0; pass < 2; pass++) {   // 먼저 재어 보고 넘치면 그만큼 줄인다
            float[] at = new float[cols + 1];   // 세로줄마다 왼쪽 끝
            for (int j = 0; j < cols; j++) {
                float wide = 0;
                for (int i = j; i < cells.size(); i += cols) wide = Math.max(wide, measure(cells.get(i)[0], s, true) + measure(cells.get(i)[1], s, false));
                at[j + 1] = at[j] + wide + s * .42f;
            }
            float need = at[cols] - s * .42f, start = x + (w - need) / 2;
            if (start < from) start = from + (room - need) / 2;
            if (pass == 0) { s = z(s * Math.min(1, Math.min(room / need, (h - 1.2f * u) / (rows * s * 1.24f)))); continue; }
            for (int i = 0; i < cells.size(); i++) {
                float cx = start + at[i % cols], cy = mid + (i / cols - (rows - 1) / 2f) * s * 1.24f + s * .36f;
                text(cells.get(i)[0], cx, cy, s, WHITE, true);
                text(cells.get(i)[1], cx + measure(cells.get(i)[0], s, true), cy, s, DIM, false);
            }
        }
    }
    private static String hour(int h) { return (h < 10 ? "0" : "") + h + "시"; }

    /** 목록 한 줄의 만조·간조 시각 넷(지난 것은 회색). 글자가 커도 시각 사이는 칸의 1/6 만큼 띄운다. */
    static Bitmap times(TideWidgetStore.Tide t, int width, int height, float size, float dp, int now) {
        Bitmap b = Bitmap.createBitmap(Math.round(width * dp), Math.round(height * dp), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        TideWidgetTable d = new TideWidgetTable(c, 1, 1);
        int i = 0;
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) {
            boolean past = now >= 0 && e.min <= now;
            d.fit(TideWidgetDay.clock(e.min), width * (i++ + .5f) / 4, height / 2f + size * .36f, size, width / 4f * .84f, past ? PAST : e.high ? HIGH : LOW, !past);
        }
        return b;
    }

    private void set(float size, boolean bold) { p.setTextSize(size); p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT); }
    private float measure(String s, float size, boolean bold) { set(size, bold); return p.measureText(s); }
    private void text(String s, float x, float y, float size, int color, boolean bold) {
        set(size, bold);
        p.setStyle(Paint.Style.FILL); p.setColor(color);
        c.drawText(s, x, y, p);
    }
    /** 가운데 맞춤. 폭을 넘으면 그만큼 줄인다. */
    private void fit(String s, float mid, float y, float size, float width, int color, boolean bold) {
        float w = measure(s, size, bold);
        if (w > width) { size *= width / w; w = width; }
        text(s, mid - w / 2, y, size, color, bold);
    }
    /** 긴 안내 글을 빈칸에서 나눠 여러 줄로. */
    private void wrap(String s, float x, float y, float w, float h, float size) {
        List<String> lines = new ArrayList<>();
        for (String word : s.split(" ")) {
            int n = lines.size() - 1;
            if (n >= 0 && measure(lines.get(n) + " " + word, size, false) <= w - 4 * u) lines.set(n, lines.get(n) + " " + word); else lines.add(word);
        }
        float at = y + h / 2 - (lines.size() - 1) * size * .68f + size * .36f;
        for (String l : lines) { fit(l, x + w / 2, at, size, w - 2 * u, DIM, false); at += size * 1.36f; }
    }
    private void fill(float x, float y, float w, float h, int color) {
        p.setStyle(Paint.Style.FILL); p.setColor(color);
        c.drawRoundRect(new RectF(x, y, x + w, y + h), 2.4f * u, 2.4f * u, p);
    }
    private void border(float x, float y, float w, float h, int color) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1); p.setColor(color);
        c.drawRoundRect(new RectF(x + .5f, y + .5f, x + w - .5f, y + h - .5f), 2.4f * u, 2.4f * u, p);
    }
}
