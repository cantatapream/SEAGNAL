package com.seagnal.app.tidewidget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 조석 위젯의 그림 — 낮밤 곡선(큰 그래프) · 목록 한 줄의 작은 곡선 · 달 모양.
 * 위젯에는 직접 그리는 화면 부품을 못 넣어 그림 한 장으로 만들어 붙인다. 안의 길이는 모두 dp 다(그릴 때 한꺼번에 확대한다).
 *
 * [읽는 법] 밝은 바탕 = 낮, 어두운 바탕 = 밤 · 위 노란 글자 = 일출·일몰 · 붉은 글자 = 만조 · 푸른 글자 = 간조 ·
 *           노란 점선 = 지금 · 마름모 = 정조 · 보라 겹화살 = 최강 유속 · 아래 흰 줄 = 달이 떠 있는 때
 * [연계] ← TideWidgetProvider · TideWidgetListService
 */
final class TideWidgetGraph {

    private static final int DAY = TideWidgetDay.DAY, NONE = TideWidgetStore.NONE;
    private static final int EDGE = 0xFF161B2E, WAVE = 0xFF6EA8FF, NOW = 0xFFFFD43B, SUN = 0xFFFFC24D, SLACK = 0xFF7FF0D8, CUR = 0xFFC39BFF;
    private static final int HIGH = 0xFFFF9A9A, LOW = 0xFF8FBCFF, NIGHT = 0xFF0D1226, NOON = 0xFF2C5688, DUSK = 0xFF7A5A6E, MOON = 0xFFE6E9F5;

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TideWidgetStore.Tide t;
    private final float w;
    private double lo, span;
    private float yTop, yBottom;   // 가장 높은 물·가장 낮은 물의 자리

    private TideWidgetGraph(Canvas c, TideWidgetStore.Tide t, float w) { this.c = c; this.t = t; this.w = w; }

    private static Bitmap bitmap(float w, float h, float dp) {
        return Bitmap.createBitmap(Math.round(w * dp), Math.round(h * dp), Bitmap.Config.ARGB_8888);
    }

    /** 큰 그래프. @param w,h 크기(dp) @param dp 1dp 의 픽셀 수 @param now 오늘 0시부터 지난 분 */
    static Bitmap day(TideWidgetStore.Tide t, TideWidgetCurrent.Marks marks, int w, int h, float dp, int now) {
        Bitmap b = bitmap(w, h, dp);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        new TideWidgetGraph(c, t, w).drawDay(marks, h, now);
        return b;
    }

    /** 목록 한 줄의 작은 곡선. */
    static Bitmap mini(TideWidgetStore.Tide t, int w, int h, float dp, int now) {
        Bitmap b = bitmap(w, h, dp);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        TideWidgetGraph g = new TideWidgetGraph(c, t, w);
        Path clip = new Path();
        clip.addRoundRect(new RectF(0, 0, w, h), 6, 6, Path.Direction.CW);
        c.clipPath(clip);
        g.sky(0, h, 0);
        g.scale(4, h - 4);
        g.wave(h, 1.8f);
        g.dot(now, 3, NOW);
        return b;
    }

    /** 오늘 달 모양 — 밝은 쪽만 밝게. @param phase 0 = 그믐, 0.25 = 상현, 0.5 = 보름, 0.75 = 하현 */
    static Bitmap moon(double phase, int size, float dp) {
        Bitmap b = bitmap(size, size, dp);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float m = size / 2f, r = m - 1, k = (float) Math.cos(2 * Math.PI * phase), rx = Math.max(.01f, Math.abs(k) * r);
        boolean wax = phase < .5;   // 차오르는 달은 오른쪽이 밝다
        p.setColor(0xFF4A5480);
        c.drawCircle(m, m, r, p);
        Path lit = new Path();
        lit.arcTo(new RectF(m - r, m - r, m + r, m + r), 270, wax ? 180 : -180, true);
        lit.arcTo(new RectF(m - rx, m - r, m + rx, m + r), 90, (k > 0) == wax ? -180 : 180);
        lit.close();
        p.setColor(0xFFF2EFDC);
        c.drawPath(lit, p);
        return b;
    }

    private void drawDay(TideWidgetCurrent.Marks marks, int h, int now) {
        boolean two = h >= 120 && marks.peakHour >= 0 && !marks.slack.isEmpty();   // 정조와 최강을 두 줄로 나눌 자리가 있나
        float top = 14, bottom = h - (!marks.any() ? 0 : two ? 30 : 15), pad = Math.min(16, (bottom - top) * .16f);
        sky(top, bottom, 8);
        scale(top + pad, bottom - pad);
        for (int m : new int[]{t.sunrise, t.sunset}) if (m != NONE) line(x(m), top, bottom, 0xA6FFC24D, 1, false);
        wave(bottom, 2.5f);
        moonUp(bottom - 2);
        for (int s : marks.slack) mark(s * 60, bottom, SLACK, true);
        if (marks.peakHour >= 0) mark(marks.peakHour * 60, bottom, CUR, false);
        line(x(now), top, bottom, NOW, 1.3f, true);
        dot(now, 4.5f, NOW);
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) {
            float y = e.high ? Math.max(y(e.level) - 5, top + 11) : Math.min(y(e.level) + 13, bottom - 3);
            text(TideWidgetDay.clock(e.min), clamp(x(e.min), 17), y, e.high ? HIGH : LOW, Paint.Align.CENTER);
        }
        for (int m : new int[]{t.sunrise, t.sunset}) {
            if (m == NONE) continue;
            float x = clamp(x(m), 25);
            sun(x - 18, 6.5f);
            text(TideWidgetDay.clock(m), x + 5, 10.5f, SUN, Paint.Align.CENTER);
        }
        lanes(marks, bottom, two);
    }

    private float x(int min) { return w * min / DAY; }
    private float clamp(float x, float r) { return Math.min(Math.max(x, r), w - r); }
    private float y(double level) { return (float) (yBottom - (level - lo) / span * (yBottom - yTop)); }

    private void scale(float top, float bottom) {
        double hi = -Double.MAX_VALUE;
        lo = Double.MAX_VALUE;
        for (TideWidgetDay.Event e : t.events) { lo = Math.min(lo, e.level); hi = Math.max(hi, e.level); }
        span = Math.max(1, hi - lo);
        yTop = top; yBottom = bottom;
    }

    /** 낮은 밝게, 밤은 어둡게. 해가 뜨고 지는 앞뒤 45분은 서서히 바뀐다. */
    private void sky(float top, float bottom, float radius) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(NIGHT);
        if (t.sunrise != NONE && t.sunset != NONE) {
            float a = t.sunrise / (float) DAY, b = t.sunset / (float) DAY, d = 45f / DAY;
            p.setShader(new LinearGradient(0, 0, w, 0, new int[]{NIGHT, DUSK, NOON, NOON, DUSK, NIGHT},
                    new float[]{a - d, a, a + d, b - d, b, b + d}, Shader.TileMode.CLAMP));
        }
        c.drawRoundRect(new RectF(0, top, w, bottom), radius, radius, p);
        p.setShader(null);
    }

    private void wave(float base, float stroke) {
        Path line = new Path();
        float first = -1, last = 0;
        for (int m = 0; m <= DAY; m += 10) {
            double v = TideWidgetDay.levelAt(t.events, m);
            if (Double.isNaN(v)) continue;
            if (first < 0) { line.moveTo(x(m), y(v)); first = x(m); } else line.lineTo(x(m), y(v));
            last = x(m);
        }
        if (first < 0) return;
        Path area = new Path(line);
        area.lineTo(last, base); area.lineTo(first, base); area.close();
        p.setStyle(Paint.Style.FILL);
        p.setColor(0xFF000000);   // 그림자칠(shader)은 붓의 투명도를 따라간다 — 앞에서 쓴 색의 투명도가 남지 않게
        p.setShader(new LinearGradient(0, yTop, 0, base, 0xCC3B6FD0, 0x263B6FD0, Shader.TileMode.CLAMP));
        c.drawPath(area, p);
        p.setShader(null);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(stroke); p.setColor(WAVE);
        c.drawPath(line, p);
    }

    private void line(float x, float y0, float y1, int color, float stroke, boolean dash) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(stroke); p.setColor(color);
        if (dash) p.setPathEffect(new DashPathEffect(new float[]{3, 3}, 0));
        c.drawLine(x, y0, x, y1, p);
        p.setPathEffect(null);
    }

    /** 곡선 위의 점(바탕색 테두리). 앞뒤 자료가 없는 때면 그리지 않는다. */
    private void dot(int min, float r, int color) {
        double v = TideWidgetDay.levelAt(t.events, min);
        if (Double.isNaN(v)) return;
        p.setStyle(Paint.Style.FILL); p.setColor(EDGE);
        c.drawCircle(x(min), y(v), r + 1, p);
        p.setColor(color);
        c.drawCircle(x(min), y(v), r, p);
    }

    /** 정조·최강 때를 곡선에 찍고 아래 글자 줄까지 점선을 내린다. */
    private void mark(int min, float bottom, int color, boolean slack) {
        double v = TideWidgetDay.levelAt(t.events, min);
        if (Double.isNaN(v)) return;
        line(x(min), y(v), bottom, (color & 0xFFFFFF) | 0xB3000000, 1, true);
        if (slack) { diamond(x(min), y(v), 4.6f, EDGE); diamond(x(min), y(v), 3.6f, color); } else dot(min, 3.4f, color);
    }

    private void diamond(float x, float y, float r, int color) {
        Path d = new Path();
        d.moveTo(x, y - r); d.lineTo(x + r, y); d.lineTo(x, y + r); d.lineTo(x - r, y); d.close();
        p.setStyle(Paint.Style.FILL); p.setColor(color);
        c.drawPath(d, p);
    }

    private void sun(float x, float y) {
        p.setStyle(Paint.Style.FILL); p.setColor(SUN);
        c.drawCircle(x, y, 3, p);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.3f);
        for (int a = 0; a < 8; a++) {
            float cos = (float) Math.cos(a * Math.PI / 4), sin = (float) Math.sin(a * Math.PI / 4);
            c.drawLine(x + cos * 4.6f, y + sin * 4.6f, x + cos * 6, y + sin * 6, p);
        }
    }

    /** 달이 떠 있는 동안. 월출이 월몰보다 늦은 날은 자정을 걸쳐 두 토막이다. */
    private void moonUp(float y) {
        int r = t.moonrise, s = t.moonset;
        if (r == NONE && s == NONE) return;
        if (r != NONE && s != NONE && r < s) { bar(r, s, y); return; }
        if (s != NONE) bar(0, s, y);
        if (r != NONE) bar(r, DAY, y);
    }
    private void bar(int a, int b, float y) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2.5f); p.setColor(MOON);
        c.drawLine(x(a) + 1, y, x(b) - 1, y, p);
    }

    /** 그래프 아래 글자 한 칸. x = 왼쪽 끝 */
    private static final class Label {
        float x; final float width; final String text; final boolean slack;
        Label(float center, float width, String text, boolean slack) { this.x = center - width / 2; this.width = width; this.text = text; this.slack = slack; }
    }

    /** 정조·최강 시각을 그 자리 아래에 쓴다. 겹치면 옆으로 비켜 놓는다(정확한 자리는 점선이 가리킨다). */
    private void lanes(TideWidgetCurrent.Marks marks, float y, boolean two) {
        List<Label> first = new ArrayList<>(), second = new ArrayList<>();
        for (int s : marks.slack) first.add(new Label(x(s * 60), 44, TideWidgetDay.clock(s * 60), true));
        if (marks.peakHour >= 0) {
            boolean speed = two || marks.slack.isEmpty();
            Label peak = new Label(x(marks.peakHour * 60), speed ? 88 : 46, TideWidgetDay.clock(marks.peakHour * 60)
                    + (speed ? String.format(Locale.US, " %.1fm/s", marks.peakSpeed) : ""), false);
            (two ? second : first).add(peak);
        }
        lane(first, y + 8);
        lane(second, y + 23);
    }
    private void lane(List<Label> row, float y) {
        row.sort((a, b) -> Float.compare(a.x, b.x));
        float end = 0;
        for (Label l : row) { l.x = Math.max(end, l.x); end = l.x + l.width + 1; }
        end = w;
        for (int i = row.size() - 1; i >= 0; i--) { Label l = row.get(i); l.x = Math.min(l.x, end - l.width); end = l.x - 1; }
        for (Label l : row) {
            if (l.slack) diamond(l.x + 5, y, 4, SLACK); else rush(l.x + 6, y);
            text(l.text, l.x + (l.slack ? 11 : 13), y + 4, l.slack ? SLACK : CUR, Paint.Align.LEFT);
        }
    }
    private void rush(float x, float y) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2); p.setColor(CUR);
        Path a = new Path();
        for (float dx : new float[]{-3.2f, .8f}) { a.moveTo(x + dx, y - 3.2f); a.lineTo(x + dx + 3.2f, y); a.lineTo(x + dx, y + 3.2f); }
        c.drawPath(a, p);
    }

    /** 점선이 글자를 지나가도 읽히게 바탕색 테두리를 먼저 그린다. */
    private void text(String s, float x, float y, int color, Paint.Align align) {
        p.setTextAlign(align); p.setTextSize(11.5f); p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(3); p.setStrokeJoin(Paint.Join.ROUND); p.setColor(EDGE);
        c.drawText(s, x, y, p);
        p.setStyle(Paint.Style.FILL); p.setColor(color);
        c.drawText(s, x, y, p);
    }
}
