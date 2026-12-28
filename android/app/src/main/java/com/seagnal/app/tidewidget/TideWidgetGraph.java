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
 * 조석 위젯의 그림 — 「해가 지나는 길」 그래프 · 목록 한 줄의 작은 곡선 · 달 모양 · 특보 배지.
 * 위젯에는 직접 그리는 화면 부품을 못 넣어 그림 한 장으로 만들어 붙인다. 안의 길이는 모두 dp 다(그릴 때 한꺼번에 확대한다).
 *
 * [읽는 법] 하늘 = 낮은 밝게 밤은 어둡게, 점선 = 실제 해의 높이, 바다 = 물 높이 · 빨간 글자·점 = 만조, 파란 글자·점 = 간조(색을 채운 것이 다음에 올 것),
 *           괄호 = 앞선 만조·간조에서 오르내린 높이 · 노란 말풍선 끝 = 지금 · 마름모 = 정조 · 보라 겹화살 = 최강 유속
 * [모양의 기준] 사용자가 고른 시안(2026-12-27 19번째 판, 물결 높이는 28일 21번째 판 「물결을 더 높게」) — 숫자를 바꾸면 시안과 어긋난다.
 * [연계] ← TideWidgetProvider · TideWidgetListService
 */
final class TideWidgetGraph {

    private static final int DAY = TideWidgetDay.DAY, NONE = TideWidgetStore.NONE;
    private static final int EDGE = 0xFF161B2E, WAVE = 0xFF6EA8FF, NOW = 0xFFFFD43B, SUN = 0xFFFFC24D, SLACK = 0xFF7FF0D8, CUR = 0xFFC39BFF;
    private static final int HIGH = 0xFFD61F1F, LOW = 0xFF1457C8, INK = 0xFF0B2A4A, WHITE = 0xFFFFFFFF;
    private static final int[] SKY = {0xFF101A3D, 0xFFD98A6A, 0xFF4F97CD}, SKY_MINI = {0xFF0D1226, 0xFF7A5A6E, 0xFF2C5688};   // 밤 · 해 뜨고 질 때 · 낮

    /** 첫 줄이 차지하는 위쪽 높이(위 여백 8 + 첫 줄 36). 그림을 위젯 전체에 깔 때 비워 두는 하늘. */
    static final int HEAD = 44;

    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TideWidgetStore.Tide t;
    private final float w;
    private double lo, span;
    private float head, side;   // 그림을 위젯 전체에 깔 때만 — 첫 줄이 얹히는 위쪽 높이, 둥근 모서리를 비켜 가는 좌우 여백
    private float yTop, yBottom;   // 가장 높은 물·가장 낮은 물의 자리

    private TideWidgetGraph(Canvas c, TideWidgetStore.Tide t, float w) { this.c = c; this.t = t; this.w = w; }

    private static Bitmap bitmap(float w, float h, float dp) {
        return Bitmap.createBitmap(Math.round(w * dp), Math.round(h * dp), Bitmap.Config.ARGB_8888);
    }

    /**
     * 큰 그래프. @param w,h 크기(dp) @param dp 1dp 의 픽셀 수 @param date 보려는 날의 아무 때 @param now 그날 0시부터 지난 분(오늘이 아니면 -1)
     * @param k 글자 배율 — 그만큼 작은 그림을 그려 통째로 확대한다(글자끼리 비키는 계산이 그대로 맞는다)
     * @param next 다음에 올 만조·간조(색을 채운다) @param head 0 이 아니면 그림을 위젯 전체에 깐다 — 위쪽 이만큼(dp)은 첫 줄이 얹히는 하늘이다
     */
    static Bitmap day(TideWidgetStore.Tide t, TideWidgetStore.Point at, TideWidgetCurrent.Marks marks, int width, int height, float k, float dp, long date, int now, TideWidgetDay.Event next, int head) {
        int w = Math.round(width / k), h = Math.round(height / k);
        Bitmap b = bitmap(width, height, dp);
        Canvas c = new Canvas(b);
        c.scale(dp * width / w, dp * height / h);
        double[] alt = new double[97];
        for (int i = 0; i < 97; i++) alt[i] = TideWidgetDay.sunAltitude(date, i * 15, at.lat, at.lon);
        TideWidgetGraph g = new TideWidgetGraph(c, t, w);
        g.head = head / k;
        c.translate(0, g.head);
        g.drawDay(marks, h - g.head, alt, now, next);
        return b;
    }

    /** 목록 한 줄의 작은 곡선. @param now 오늘이 아니면 -1 */
    static Bitmap mini(TideWidgetStore.Tide t, int w, int h, float dp, int now) {
        Bitmap b = bitmap(w, h, dp);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        TideWidgetGraph g = new TideWidgetGraph(c, t, w);
        Path clip = new Path();
        clip.addRoundRect(new RectF(0, 0, w, h), 6, 6, Path.Direction.CW);
        c.clipPath(clip);
        g.sky(h, SKY_MINI);
        g.scale(4, h - 4);
        g.wave(h, 1.8f, WAVE, new LinearGradient(0, 4, 0, h, 0xCC3B6FD0, 0x263B6FD0, Shader.TileMode.CLAMP));
        if (now >= 0) g.dot(now, 3, NOW);
        return b;
    }

    /** 오늘 달 모양 — 밝은 쪽만 밝게. @param phase 0 = 그믐, 0.25 = 상현, 0.5 = 보름, 0.75 = 하현 */
    static Bitmap moon(double phase, int size, float dp) {
        Bitmap b = bitmap(size, size, dp);
        Canvas c = new Canvas(b);
        c.scale(dp, dp);
        moon(c, size / 2f, size / 2f, size / 2f - 1, phase, 0xFFF2EFDC, 0xFF4A5480);
        return b;
    }
    private static void moon(Canvas c, float x, float y, float r, double phase, int light, int dark) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float k = (float) Math.cos(2 * Math.PI * phase), rx = Math.max(.01f, Math.abs(k) * r);
        boolean wax = phase < .5;   // 차오르는 달은 오른쪽이 밝다
        p.setColor(dark);
        c.drawCircle(x, y, r, p);
        Path lit = new Path();
        lit.arcTo(new RectF(x - r, y - r, x + r, y + r), 270, wax ? 180 : -180, true);
        lit.arcTo(new RectF(x - rx, y - r, x + rx, y + r), 90, (k > 0) == wax ? -180 : 180);
        lit.close();
        p.setColor(light);
        c.drawPath(lit, p);
    }

    /**
     * 특보 배지 묶음 한 장 — 하나면 가운데, 둘이면 작게 위아래. 묶음 전체가 단추 하나라 높이는 늘 첫 줄 높이(36dp)다.
     * 발효 중 = 색을 채움(경보는 빨간 테두리) · 예비 = 옅은 바탕에 점선 · 확인 중·확인 못 함 = 회색 점선
     * @param k 글자 배율(둘이면 첫 줄 높이 36dp 안에 드는 1.2 까지)
     * @param small 목록 줄이나 좁은 위젯이면 조금 작게
     */
    static Bitmap badges(TideWidgetWarn.Result r, boolean small, float k, float dp) {
        List<TideWidgetWarn.Warn> list = new ArrayList<>(r.badges);
        if (!r.unknown.isEmpty() && list.size() < 2) list.add(null);
        boolean two = list.size() > 1;
        float size = two ? 9.5f : small ? 10.5f : 12, high = two ? 14 : small ? 18 : 22, pad = two ? 4 : small ? 3.5f : 5, w = 0;
        if (two) k = Math.min(k, 1.2f);
        float h = 36 / k;
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTypeface(Typeface.DEFAULT_BOLD); p.setTextSize(size); p.setLetterSpacing(-.03f);
        for (TideWidgetWarn.Warn x : list) w = Math.max(w, p.measureText(badge(r, x)) + pad * 2);
        Bitmap b = bitmap(w * k, 36, dp);
        Canvas c = new Canvas(b);
        c.scale(dp * k, dp * k);
        float y = (h - high * list.size() - (two ? 2 : 0)) / 2;
        for (TideWidgetWarn.Warn x : list) {
            boolean on = x != null && x.active;
            int color = x == null ? 0xFF8B9BC4 : color(x);
            RectF box = new RectF(.75f, y + .75f, w - .75f, y + high - .75f);
            p.setStyle(Paint.Style.FILL); p.setColor(on ? color : (color & 0xFFFFFF) | 0x33000000);
            c.drawRoundRect(on ? new RectF(0, y, w, y + high) : box, 5, 5, p);
            if (!on || x.level.equals("경보")) {
                p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.5f);
                p.setColor(on ? 0xFFFF5A5A : x == null ? 0xFF8B9BC4 : x.kind.equals("강풍") ? 0xFF5FDC8F : x.kind.equals("태풍") ? 0xFFFF8A8A : 0xFF8FB0FF);
                if (!on) p.setPathEffect(new DashPathEffect(new float[]{3, 2}, 0));
                c.drawRoundRect(box, 4.5f, 4.5f, p);
                p.setPathEffect(null);
            }
            p.setStyle(Paint.Style.FILL); p.setColor(on && x.kind.equals("강풍") ? 0xFF06240F : WHITE); p.setTextAlign(Paint.Align.CENTER);
            c.drawText(badge(r, x), w / 2, y + high / 2 + size * .36f, p);
            y += high + 2;
        }
        return b;
    }
    /** 앱 지도와 같은 색 — 강풍 초록, 태풍 빨강, 풍랑 파랑 */
    static int color(TideWidgetWarn.Warn w) { return w.kind.equals("강풍") ? 0xFF22C55E : w.kind.equals("태풍") ? 0xFFDC2626 : 0xFF2F62E6; }
    static String badge(TideWidgetWarn.Result r, TideWidgetWarn.Warn w) { return w != null ? w.name() : r.checking ? "특보확인중" : "특보확인못함"; }

    /** 이미 자리를 잡은 것들 — 글자가 서로 덮지 않게 본다. */
    private final List<RectF> taken = new ArrayList<>();
    private void take(float x, float y, float w, float h) { taken.add(new RectF(x, y, x + w, y + h)); }
    private boolean hit(float x, float y, float w, float h) {
        for (RectF q : taken) if (x < q.right && x + w > q.left && y < q.bottom && y + h > q.top) return true;
        return false;
    }
    /** 후보 자리 {x,y} 가운데 처음 비어 있는 곳. 다 찼으면 첫 후보. */
    private float[] pick(List<float[]> spots, float w, float h) {
        for (float[] s : spots) if (!hit(s[0], s[1], w, h)) return s;
        return spots.get(0);
    }

    private void drawDay(TideWidgetCurrent.Marks marks, float h, double[] alt, int now, TideWidgetDay.Event next) {
        boolean full = head > 0;   // 위젯 전체에 깐 그림 — 정조·최강 시각도 그림 안 바닥에 쓴다
        side = full ? 8 : 0;
        float floor = full && marks.any() ? 17 : 0;
        boolean two = !full && h >= 118 && marks.peakHour >= 0 && !marks.slack.isEmpty();   // 정조와 최강을 두 줄로 나눌 자리가 있나
        float bottom = h - (full || !marks.any() ? 0 : two ? 30 : 15);
        boolean low = full || bottom < 118, sun = t.sunrise != NONE && t.sunset != NONE;
        float horizon = bottom * (low ? .5f : .45f);
        c.save();
        Path clip = new Path();
        clip.addRoundRect(new RectF(0, -head, w, bottom), full ? 24 * head / HEAD : 10, full ? 24 * head / HEAD : 10, Path.Direction.CW);
        c.clipPath(clip);
        sky(bottom, SKY);
        boolean up = sun && now >= t.sunrise && now <= t.sunset;
        float sunY = 0, sunX = now < 0 ? 0 : x(now);
        if (sun) {
            double max = 1;
            for (double a : alt) max = Math.max(max, a);
            float rise = horizon - (low ? 9 : 20);
            Path arc = new Path();
            arc.moveTo(x(t.sunrise), horizon);
            for (int m = (t.sunrise / 15 + 1) * 15; m < t.sunset; m += 15) arc.lineTo(x(m), horizon - (float) (Math.max(0, alt[m / 15]) / max * rise));
            arc.lineTo(x(t.sunset), horizon);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.6f); p.setStrokeCap(Paint.Cap.ROUND); p.setColor(0xFFFFE29A);
            p.setPathEffect(new DashPathEffect(new float[]{2, 4}, 0));
            c.drawPath(arc, p);
            p.setPathEffect(null); p.setStrokeCap(Paint.Cap.BUTT);
            if (up) {
                int i = Math.min(95, now / 15);
                sunY = horizon - (float) (Math.max(0, alt[i] + (alt[i + 1] - alt[i]) * (now / 15f - i)) / max * rise);
                p.setStyle(Paint.Style.FILL);
                p.setColor(0x4DFFD97A); c.drawCircle(sunX, sunY, 12, p);
                p.setColor(0xFFFFD97A); c.drawCircle(sunX, sunY, 7, p);
                take(sunX - 9, sunY - 9, 18, 18);
            }
            for (int m : new int[]{t.sunrise, t.sunset}) take(clamp(x(m), 26) - 26, 1, 52, 14);
        }
        float moonX = clamp(sunX, 9);
        if (now >= 0 && !up && moonIsUp(now) && !hit(moonX - 7, low ? 5 : 19, 14, 14)) moon(c, moonX, low ? 12 : 26, 7, t.phase, 0xFFF4F1DD, 0x30FFFFFF);
        scale(low ? Math.min(full ? 52 : 38, bottom * .55f) : 54, bottom - (low ? 8 + floor : 26));
        wave(bottom, 2, 0xFFA9D8FF, null);
        if (full) {   // 첫 줄 글자가 밝은 하늘에서도 읽히게
            p.setStyle(Paint.Style.FILL); p.setColor(0xFF000000);
            p.setShader(new LinearGradient(0, -head, 0, 0, new int[]{0xE60C1330, 0xA60C1330, 0x000C1330}, new float[]{0, .75f, 1}, Shader.TileMode.CLAMP));
            c.drawRect(0, -head, w, 0, p);
            p.setShader(null);
        }
        c.restore();

        if (sun) for (int m : new int[]{t.sunrise, t.sunset}) {
            float x = clamp(x(m), 26);
            sun(x - 18, 8);
            text(TideWidgetDay.clock(m), x + 5, 12, 0xFFFFE29A, INK, Paint.Align.CENTER);
        }
        for (int s : marks.slack) mark(s * 60, bottom - floor, SLACK, true);
        if (marks.peakHour >= 0) mark(marks.peakHour * 60, bottom - floor, CUR, false);
        // 「지금」 말풍선이 먼저 자리를 잡고 만조·간조 글자가 비켜 간다. 그리기는 맨 위에 — 글자 뒤에 숨지 않게
        double level = now < 0 ? Double.NaN : TideWidgetDay.levelAt(t.events, now);
        float[] bubble = Double.isNaN(level) ? null : bubble(x(now), y(level));
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) {   // 점을 모두 먼저 — 글자 위에 점이 얹히지 않게
            p.setStyle(Paint.Style.FILL); p.setColor(WHITE); c.drawCircle(x(e.min), y(e.level), 4.75f, p);
            p.setColor(e.high ? HIGH : LOW); c.drawCircle(x(e.min), y(e.level), 3.25f, p);
        }
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) label(e, now >= 0 && e == next, low, bottom - floor);
        if (bubble != null) now(bubble[0], bubble[1], x(now), y(level));
        lanes(marks, full ? bottom - 16 : bottom, two);
    }

    private static final float BUBBLE_W = 33, BUBBLE_H = 15;
    private float[] bubble(float x, float y) {
        float top = y - 10 - BUBBLE_H;
        List<float[]> spots = new ArrayList<>();
        for (float d : new float[]{-BUBBLE_W / 2, -6, 6 - BUBBLE_W}) {
            float left = Math.min(Math.max(x + d, 1), w - BUBBLE_W - 1);
            if (left - 1 <= x && x <= left + BUBBLE_W + 1) spots.add(new float[]{left, top});
        }
        float[] at = spots.isEmpty() ? new float[]{x < w / 2 ? 1 : w - BUBBLE_W - 1, top} : pick(spots, BUBBLE_W, BUBBLE_H);
        take(at[0], at[1], BUBBLE_W, BUBBLE_H);
        take(x - 6, y - 11, 12, 11);
        return at;
    }
    /** 말풍선과 역삼각형을 사이 선 없이 한 덩어리로 — 끝이 곡선 위 지금 자리를 집는다. */
    private void now(float x, float y, float tipX, float tipY) {
        float r = x + BUBBLE_W, b = y + BUBBLE_H, neck = Math.min(Math.max(tipX, x + 10.5f), r - 10.5f);
        Path q = new Path();
        q.moveTo(x + 5, y); q.lineTo(r - 5, y); q.quadTo(r, y, r, y + 5); q.lineTo(r, b - 5); q.quadTo(r, b, r - 5, b);
        q.lineTo(neck + 5.5f, b); q.lineTo(tipX, tipY); q.lineTo(neck - 5.5f, b);
        q.lineTo(x + 5, b); q.quadTo(x, b, x, b - 5); q.lineTo(x, y + 5); q.quadTo(x, y, x + 5, y); q.close();
        p.setStyle(Paint.Style.FILL); p.setColor(NOW); c.drawPath(q, p);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.2f); p.setStrokeJoin(Paint.Join.ROUND); p.setColor(INK); c.drawPath(q, p);
        plain("지금", x + BUBBLE_W / 2, y + 11.7f, 11.5f, EDGE, Paint.Align.CENTER);
    }

    /** 만조·간조 하나 의 글자 「12:28 (▲310)」. 겹치면 가까운 옆자리로, 그래도 안 되면 위아래를 바꾼다. */
    private void label(TideWidgetDay.Event e, boolean on, boolean low, float bottom) {
        Integer d = TideWidgetDay.diff(t.events, e);
        String time = TideWidgetDay.clock(e.min), diff = d == null ? "" : " (" + (d > 0 ? "▲" : "▼") + Math.abs(d) + ")";
        p.setTypeface(Typeface.DEFAULT_BOLD); p.setTextSize(11.5f);
        float tw = p.measureText(time);
        p.setTypeface(Typeface.DEFAULT); p.setTextSize(10.5f);
        float width = tw + p.measureText(diff) + 8, high = 16, cx = x(e.min), y = y(e.level);
        float above = Math.max(y - 8 - high, low ? 13 : 15), below = Math.min(y + 8, bottom - high - 1);
        boolean first = e.high || low;
        List<float[]> spots = new ArrayList<>();
        for (float yy : new float[]{first ? above : below, first ? below : above})
            for (int k : new int[]{0, 14, -14, 26, -26, 40, -40, 54, -54}) spots.add(new float[]{Math.min(Math.max(cx - width / 2 + k, 1), w - width - 1), yy});
        for (int k : new int[]{72, -72, 90, -90}) spots.add(new float[]{Math.min(Math.max(cx - width / 2 + k, 1), w - width - 1), first ? above : below});
        float[] at = pick(spots, width, high);
        take(at[0], at[1], width + 2, high);
        int color = e.high ? HIGH : LOW;
        RectF box = new RectF(at[0], at[1], at[0] + width, at[1] + high);
        p.setStyle(Paint.Style.FILL); p.setColor(on ? color : 0xEDFFFFFF);
        c.drawRoundRect(box, 5, 5, p);
        if (on) { p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.2f); p.setColor(WHITE); c.drawRoundRect(box, 5, 5, p); }
        plain(time, at[0] + 4, at[1] + 12, 11.5f, on ? WHITE : color, Paint.Align.LEFT);
        p.setTypeface(Typeface.DEFAULT); p.setTextSize(10.5f);
        c.drawText(diff, at[0] + 4 + tw, at[1] + 12, p);
    }

    /** 지금 달이 떠 있나. 월출이 월몰보다 늦은 날은 자정을 걸친다. */
    private boolean moonIsUp(int now) {
        int r = t.moonrise, s = t.moonset;
        if (Double.isNaN(t.phase) || (r == NONE && s == NONE)) return false;
        if (r != NONE && s != NONE) return r < s ? now >= r && now <= s : now <= s || now >= r;
        return r != NONE ? now >= r : now <= s;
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

    /** 낮은 밝게, 밤은 어둡게. 해가 뜨고 지는 앞뒤 45분은 서서히 바뀐다. @param color {밤, 해 뜨고 질 때, 낮} */
    private void sky(float bottom, int[] color) {
        p.setStyle(Paint.Style.FILL);
        p.setColor(color[0]);
        if (t.sunrise != NONE && t.sunset != NONE) {
            float a = t.sunrise / (float) DAY, b = t.sunset / (float) DAY, d = 45f / DAY;
            p.setShader(new LinearGradient(0, 0, w, 0, new int[]{color[0], color[1], color[2], color[2], color[1], color[0]},
                    new float[]{a - d, a, a + d, b - d, b, b + d}, Shader.TileMode.CLAMP));
        }
        c.drawRect(0, -head, w, bottom, p);
        p.setShader(null);
    }

    /** 물 높이 곡선과 그 아래. @param fill 없으면(null) 바다색 */
    private void wave(float base, float stroke, int color, Shader fill) {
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
        p.setColor(0xFF0F4C81);
        p.setShader(fill);
        c.drawPath(area, p);
        p.setShader(null);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(stroke); p.setColor(color);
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
            // 한 줄에 다 안 들어가는 좁은 위젯이면 최강 글자만 뺀다(곡선 위 점은 남는다)
            if (two || first.size() * 45 + peak.width <= w - 2 * side) (two ? second : first).add(peak);
        }
        lane(first, y + 8);
        lane(second, y + 23);
    }
    private void lane(List<Label> row, float y) {
        row.sort((a, b) -> Float.compare(a.x, b.x));
        float end = side;
        for (Label l : row) { l.x = Math.max(end, l.x); end = l.x + l.width + 1; }
        end = w - side;
        for (int i = row.size() - 1; i >= 0; i--) { Label l = row.get(i); l.x = Math.min(l.x, end - l.width); end = l.x - 1; }
        for (Label l : row) {
            if (l.slack) diamond(l.x + 5, y, 4, SLACK); else rush(l.x + 6, y);
            text(l.text, l.x + (l.slack ? 11 : 13), y + 4, l.slack ? SLACK : CUR, EDGE, Paint.Align.LEFT);
        }
    }
    private void rush(float x, float y) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2); p.setColor(CUR);
        Path a = new Path();
        for (float dx : new float[]{-3.2f, .8f}) { a.moveTo(x + dx, y - 3.2f); a.lineTo(x + dx + 3.2f, y); a.lineTo(x + dx, y + 3.2f); }
        c.drawPath(a, p);
    }

    /** 점선이 글자를 지나가도 읽히게 테두리(edge)를 먼저 그린다. */
    private void text(String s, float x, float y, int color, int edge, Paint.Align align) {
        p.setTextAlign(align); p.setTextSize(11.5f); p.setTypeface(Typeface.DEFAULT_BOLD);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(3); p.setStrokeJoin(Paint.Join.ROUND); p.setColor(edge);
        c.drawText(s, x, y, p);
        plain(s, x, y, 11.5f, color, align);
    }
    private void plain(String s, float x, float y, float size, int color, Paint.Align align) {
        p.setTextAlign(align); p.setTextSize(size); p.setTypeface(Typeface.DEFAULT_BOLD); p.setStyle(Paint.Style.FILL); p.setColor(color);
        c.drawText(s, x, y, p);
    }
}
