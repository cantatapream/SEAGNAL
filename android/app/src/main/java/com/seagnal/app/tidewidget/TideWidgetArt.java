package com.seagnal.app.tidewidget;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import com.seagnal.app.R;

import java.lang.ref.SoftReference;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 조석 위젯의 그림 — 위젯 한 장을 통째로 그린다(바다 사진 바탕, 유리 같은 칸, 글자, 물결 그래프). 목록의 줄도 한 줄씩 여기서 그린다.
 * 누르는 자리는 그림이 아니라 Out.hits 로 돌려준다 → TideWidgetProvider 가 그 위에 투명한 단추를 얹는다.
 *
 * [모양의 기준] 사용자가 고른 시안(2026-12-29 14:46 「좋아 apk에 반영해보자」, https://claude.ai/artifact/U8rsv9XuVJ4xLNhJNw9BJF). 숫자는 시안의 폭 505 를 기준으로 한 길이다.
 *   낮과 밤 = 보고 있는 지역의 일출부터 일몰까지가 낮 · 특보 배지 = 발효 중은 실선, 발효 전은 점선 · 글자형은 오늘 것이 다 지나면 다음 날 첫 만조·간조를 「다음 날」 표시와 함께
 * [폭이 다를 때] 505dp 보다 좁으면 글자는 폭보다 덜 줄인다(scale). 넘치는 글자는 칸에 맞춰 줄어든다(text 의 room).
 * [연계] ← TideWidgetProvider(위젯 전체) · TideWidgetListService(목록 한 줄) · 그림 res/drawable-nodpi/tide_widget_day·night·light.webp
 */
final class TideWidgetArt {

    private static final int DAY = TideWidgetDay.DAY, NONE = TideWidgetStore.NONE, WHITE = 0xFFFFFFFF;
    static final float ROW = 45;

    /** 무엇을 그릴지. */
    static final class In {
        TideWidgetStore.Point pt; TideWidgetStore.Tide t; TideWidgetCurrent.Marks marks; TideWidgetWarn.Result warn;
        String why = "", font = "medium";   // why = 정조·최강을 못 보여 주는 까닭
        boolean night, text, flat, places, many, wait;   // text 글자형 · flat 세로 2칸 · places 지역 목록이 있는 종류 · many 넘길 지역이 있나 · wait 정조·최강을 받는 중
        int off, last, min, others;   // off 며칠 뒤 · last 조석표가 있는 마지막 날 · min 지금(오늘이 아니면 -1) · others 목록에 나올 지점 수
        long now;
    }
    /** 누르는 자리(dp). go = "next"·"badge"·"add"·"day" */
    static final class Hit {
        final String go, say; final int day; final RectF at;
        Hit(String go, int day, String say, RectF at) { this.go = go; this.day = day; this.say = say; this.at = at; }
    }
    static final class Out {
        Bitmap art; final List<Hit> hits = new ArrayList<>();
        RectF list, clock, ring, badgeRing;   // 목록 · 시계 글자 · 정조와 최강을 받는 고리 · 특보를 받는 고리가 놓일 자리(dp). 없으면 null
        float clockSize;
    }

    private final Context x;
    private final Canvas c;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG | Paint.LINEAR_TEXT_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float w, h, s, f;   // w·h 시안 단위의 크기 · s 시안 1 이 몇 dp 인가 · f 앱 설정 「글자 크기」 배율
    private final boolean night;
    private Bitmap blur;
    private int shadow;   // 글자 그림자 색(0 이면 없음)

    private TideWidgetArt(Context x, Canvas c, float w, float h, float s, String font, boolean night) {
        this.x = x; this.c = c; this.w = w; this.h = h; this.s = s; this.night = night;
        f = "small".equals(font) ? .86f : "large".equals(font) ? 1.14f : 1;
    }

    /** 시안의 1 이 몇 dp 인가. 좁은 위젯에서 글자까지 폭만큼 줄이면 못 읽는다. 예: scale(505) → 1 · scale(340) → 0.79 */
    static float scale(int width) { float r = width / 505f; return r < 1 ? (float) Math.pow(r, .6) : Math.min(r, 1.5f); }

    // ── 위젯 전체 ─────────────────────────────────────────────

    /** @param width,height 위젯 크기(dp) @param dp 1dp 의 픽셀 수 */
    static Out widget(Context x, In in, int width, int height, float dp) {
        Out out = new Out();
        out.art = Bitmap.createBitmap(Math.round(width * dp), Math.round(height * dp), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out.art);
        float s = scale(width);
        c.scale(dp * s, dp * s);
        new TideWidgetArt(x, c, width / s, height / s, s, in.font, in.night).draw(in, out);
        return out;
    }

    /** 아직 보여 줄 조석이 없을 때 — 바탕과 이름, ＋ 만. */
    static Out empty(Context x, String name, boolean night, int width, int height, float dp) {
        Out out = new Out();
        out.art = Bitmap.createBitmap(Math.round(width * dp), Math.round(height * dp), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out.art);
        float s = scale(width);
        c.scale(dp * s, dp * s);
        TideWidgetArt a = new TideWidgetArt(x, c, width / s, height / s, s, "medium", night);
        a.back();
        a.text(name, 14, 29, 24, WHITE, true, -1, a.w - 90);
        a.plus(29, out);
        return out;
    }

    private void draw(In in, Out out) {
        back();
        TideWidgetDay.Room r = TideWidgetDay.room(h, in.flat, in.text, in.places, in.others);
        head(in, out, r.head / 2);
        float y = r.head;
        if (r.week) { week(in, out, y); y += 47; }
        if (in.text) y = cards(in, out, y, r); else y = graph(in, out, y, r);
        if (r.facts > 0) { facts(in, y + r.facts / 2); y += r.facts; }
        if (!r.places) return;
        float rows = Math.min(r.list, in.others * ROW);   // 지역이 적으면 줄어든 자리만큼 아래 단추가 커진다 — 그래프 크기는 그대로
        if (rows > 0) {
            RectF box = new RectF(14, y, w - 14, y + rows);
            panel(box, 17);
            out.list = dp(box);
            y += rows + 7;
        }
        RectF more = new RectF(14, y, w - 14, y + r.list - rows + 36);
        panel(more, 13);
        text("＋　즐겨찾기 지역 추가", w / 2, more.centerY(), 15, 0xFFECF8FF, false, 0, w - 60);
        hit(out, "add", 0, "즐겨찾기 지역 추가", more);
    }

    private RectF dp(RectF r) { return new RectF(r.left * s, r.top * s, r.right * s, r.bottom * s); }
    private void hit(Out out, String go, int day, String say, RectF at) { out.hits.add(new Hit(go, day, say, dp(at))); }

    /** 첫 줄 — 지역 이름 「>」 · 시계(또는 ‹ 오늘 ›) · 특보 배지 · 물때 · 달 · ＋ */
    private void head(In in, Out out, float y) {
        shadow = 0xFF051728;
        plus(y, out);
        float right = w - 14 - 32 - 9;
        if (!Double.isNaN(in.t.phase)) { moon(right - 9, y, 9, in.t.phase); right -= 27; }
        text(in.t.mulddae, right, y, 19, night ? 0xFFCAD7FF : 0xFFFFE4A3, true, 1, 90);
        right -= Math.min(90, measure(in.t.mulddae, 19, true)) + 9;
        if (in.warn.checking) {
            out.badgeRing = dp(new RectF(right - 32 / s, y - 16 / s, right, y + 16 / s));
            hit(out, "badge", 0, TideWidgetProvider.describe(in.warn), new RectF(right - 32 / s, 0, right, 2 * y));
            right -= 32 / s + 9;
        }
        if (in.warn.shown()) {
            float wide = badges(in.warn, right, y, 11.5f, 13);
            hit(out, "badge", 0, TideWidgetProvider.describe(in.warn), new RectF(right - wide - 4, 0, right + 4, 2 * y));
            right -= wide + 9;
        }
        float arrow = in.many ? 23 : 0, room = right - 14 - arrow, name = measure(in.pt.name, 24, true);
        String day = in.off == 0 ? "오늘 " + TideWidgetDay.dayOf(in.now, 0)[1] : date(in.now, in.off);
        float label = measure(day, 14, false), extra = in.flat && !in.text ? label + 48 : in.off == 0 ? measure("00:00", 14, false) + 12 : in.off >= 7 ? measure("오늘로", 14, true) + 30 : 0;
        boolean fits = room - extra >= name * (in.flat && !in.text ? .5f : .75f);
        if (fits) room -= extra;
        text(in.pt.name, 14, y, 24, WHITE, true, -1, room);
        float at = 14 + Math.min(name, room);
        if (in.many) {   // 「>」 는 이름 글자 높이만큼 크게, 세로 가운데를 이름에 맞춘다(사용자 2026-12-29 14:44)
            Path q = new Path();
            q.moveTo(at + 11.5f, y - 9.5f); q.lineTo(at + 20.5f, y); q.lineTo(at + 11.5f, y + 9.5f);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(3.4f); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeJoin(Paint.Join.ROUND); p.setColor(0xFFD8EFFF);
            p.setShadowLayer(2, 0, 1, shadow);
            c.drawPath(q, p);
            p.clearShadowLayer(); p.setStrokeCap(Paint.Cap.BUTT);
            at += 23;
            hit(out, "next", 0, in.pt.name + ", 다음 지역 보기", new RectF(0, 0, at + 5, 2 * y));
        }
        at += 9;
        if (fits && in.flat && !in.text) {   // 세로 2칸 그래프형은 날짜 띠가 없어 하루씩 넘긴다
            float gap = 10 + Math.min(12, Math.max(0, room - name) / 5), mid = at + 6 + gap, end = mid + label + gap;
            text("‹", at, y, 18, in.off > 0 ? 0xFFDCEEFE : 0x60DCEEFE, false, -1, 20);
            text(day, mid, y, 14, 0xFFDCEEFE, false, -1, label);
            text("›", end, y, 18, in.off < in.last ? 0xFFDCEEFE : 0x60DCEEFE, false, -1, 20);
            if (in.off > 0) hit(out, "day", in.off - 1, "전날", new RectF(at - 4, 0, mid + 8, 2 * y));
            if (in.off > 0) hit(out, "day", 0, "오늘로", new RectF(mid + 8, 0, mid + label - 8, 2 * y));
            if (in.off < in.last) hit(out, "day", in.off + 1, "다음 날", new RectF(mid + label - 8, 0, Math.min(right + 5, end + 36), 2 * y));
        } else if (fits && in.off == 0) {   // 시계는 휴대폰의 시계 부품이 그린다 — 그림에 넣으면 최대 15분 늦다
            out.clock = dp(new RectF(at, 0, right + 9, 2 * y));
            out.clockSize = 14 * f * s;
        } else if (fits && in.off >= 7) {
            RectF box = new RectF(at + 2, y - 14, at + extra - 8, y + 14);
            panel(box, 10);
            text("오늘로", box.centerX(), y, 14, WHITE, true, 0, box.width() - 8);
            hit(out, "day", 0, "오늘로", new RectF(at, 0, box.right + 4, 2 * y));
        }
        shadow = 0;
    }
    /** 예: 이틀 뒤 → "12/30" */
    private static String date(long now, int off) { String k = TideWidgetDay.key(now, off); return Integer.parseInt(k.substring(4, 6)) + "/" + Integer.parseInt(k.substring(6)); }

    private void plus(float y, Out out) {
        RectF box = new RectF(w - 46, y - 16, w - 14, y + 16);
        panel(box, 12);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.8f); p.setColor(WHITE);
        c.drawLine(w - 36, y, w - 24, y, p); c.drawLine(w - 30, y - 6, w - 30, y + 6, p);
        hit(out, "add", 0, "조석 지점 편집", new RectF(w - 52, 0, w, 2 * y));
    }

    /** 특보 배지 묶음. 하나면 가운데, 둘이면 위아래. @param right 오른쪽 끝 @param two,one 둘일 때와 하나일 때의 글자 크기 @return 묶음의 폭 */
    private float badges(TideWidgetWarn.Result r, float right, float y, float two, float one) {
        List<TideWidgetWarn.Warn> list = new ArrayList<>(r.badges);
        if (!r.unknown.isEmpty() && !r.checking && list.size() < 2) list.add(null);
        boolean pair = list.size() > 1;
        float size = pair ? two : one, high = (pair ? 19.5f : 23) * size / (pair ? 11.5f : 13), gap = 2.5f, wide = 0, keep = Math.min(f, pair ? 1.04f : 1.1f) / f;   // 배지는 첫 줄 높이 안에 있어야 한다
        for (TideWidgetWarn.Warn q : list) wide = Math.max(wide, measure(name(q), size * keep, true) + 15);
        float top = y - (high * list.size() + (pair ? gap : 0)) / 2;
        int was = shadow; shadow = 0;
        for (TideWidgetWarn.Warn q : list) {
            RectF box = new RectF(right - wide + .5f, top + .5f, right - .5f, top + high - .5f);
            int[] k = q == null ? new int[]{0xCC2A3650, 0xFFD5DEEE, 0xFF9FB0CC} : q.kind.equals("강풍") ? new int[]{0xCE083732, 0xFF95FFDA, 0xFF7EFBCE}
                    : q.kind.equals("태풍") ? new int[]{0xE0701B26, 0xFFFFDCDC, 0xFFFF9D9D} : new int[]{0xFF124D89, 0xFFD5F3FF, 0xFFA0DFFF};
            p.setStyle(Paint.Style.FILL); p.setColor(k[0]); c.drawRoundRect(box, 7, 7, p);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.1f); p.setColor(k[2]);
            if (q == null || !q.active) p.setPathEffect(new DashPathEffect(new float[]{3, 2}, 0));   // 점선은 발효 전에만(사용자 2026-12-29 14:20)
            c.drawRoundRect(box, 7, 7, p);
            p.setPathEffect(null);
            text(name(q), box.centerX(), box.centerY(), size * keep, k[1], true, 0, wide);
            top += high + gap;
        }
        shadow = was;
        return wide;
    }
    private static String name(TideWidgetWarn.Warn q) { return q == null ? "특보확인못함" : q.name(); }

    /** 일주일 날짜 띠. */
    private void week(In in, Out out, float y) {
        RectF box = new RectF(14, y, w - 14, y + 39);
        panel(box, 15);
        int first = Math.min(in.off / 7 * 7, Math.max(0, in.last - 6));
        float at = 19, end = w - 14 - 5;
        if (first > 0) { key(out, "‹", at, y, first - 1, "앞 일주일"); at += 36; }
        boolean more = first + 7 <= in.last;
        if (more || in.off > 0) { key(out, more ? "›" : "↺", end - 32, y, more ? first + 7 : 0, more ? "다음 일주일" : "오늘로"); end -= 32; }
        float one = (end - at) / 7.26f;
        for (int d = first; d < first + 7 && d <= in.last; d++) {
            boolean on = d == in.off;
            int[] on1 = TideWidgetDay.dayOf(in.now, d);
            float wide = on ? one * 1.26f : one;
            RectF cell = new RectF(at, y + 4, at + wide, y + 35);
            if (on) {
                p.setStyle(Paint.Style.FILL);
                p.setShader(night ? css(cell, 155, "edf5ff", 0, "a6bbff", 1) : css(cell, 145, "fff1c9", 0, "ffc765", 1));
                p.setShadowLayer(6, 0, 1, night ? 0x57A0BCFF : 0x3BFFA537);
                c.drawRoundRect(cell, 10, 10, p);
                p.clearShadowLayer(); p.setShader(null);
            }
            String day = d == 0 ? "오늘" : String.valueOf("일월화수목금토".charAt(on1[0])), num = String.valueOf(on1[1]);
            float a = measure(day, 14, on), b = measure(num, 17, true), k = Math.min(1, (wide - 5) / (a + b + 4)), left = cell.centerX() - (a + b + 4) * k / 2;
            text(day, left, cell.centerY(), 14 * k, on ? 0xFF132033 : on1[0] == 0 ? 0xFFFFB7AC : on1[0] == 6 ? 0xFF9FDCFF : 0xFFDEEFFF, on, -1, 99);
            text(num, left + (a + 4) * k, cell.centerY(), 17 * k, on ? 0xFF132033 : WHITE, true, -1, 99);
            hit(out, "day", d, on1[1] + "일 " + "일월화수목금토".charAt(on1[0]) + "요일" + (on ? ", 보는 중" : ""), new RectF(at, y - 2, at + wide, y + 42));
            at += wide;
        }
    }
    private void key(Out out, String sign, float x, float y, int day, String say) {
        p.setStyle(Paint.Style.FILL); p.setColor(0x22C2EAFF);
        c.drawRoundRect(new RectF(x, y + 5, x + 32, y + 34), 11, 11, p);
        text(sign, x + 16, y + 18.5f, 21 / f, WHITE, false, 0, 30);
        hit(out, "day", day, say, new RectF(x - 4, y - 2, x + 36, y + 42));
    }

    /** 조차와 해·달이 뜨고 지는 때. */
    private void facts(In in, float y) {
        shadow = 0xFF001026;
        int ink = night ? 0xFFD1E6F6 : WHITE;
        boolean rise = in.text ? in.t.sunrise != NONE : in.t.moonrise != NONE, set = in.text ? in.t.sunset != NONE : in.t.moonset != NONE;
        String a = in.text ? "일출 " : "월출 ", b = in.text ? "일몰 " : "월몰 ";
        float at = w - 18;
        if (set) at -= pair(b, TideWidgetDay.clock(in.text ? in.t.sunset : in.t.moonset), at, y, ink, 1) + 14;
        if (rise) at -= pair(a, TideWidgetDay.clock(in.text ? in.t.sunrise : in.t.moonrise), at, y, ink, 1) + 14;
        if (in.t.flow != NONE) {
            float wide = pair("조차 ", in.t.flow + "%", 18, y, ink, -1);
            if (18 + wide + measure(" · 사리 쪽", 14, false) < at) text(" · " + TideWidgetDay.flowWord(in.t.flow), 18 + wide, y, 14, ink, false, -1, 99);
        }
        shadow = 0;
    }
    /** 보통 글자 + 굵은 글자. @param side -1 = at 이 왼쪽 끝, 1 = 오른쪽 끝 @return 폭 */
    private float pair(String a, String b, float at, float y, int ink, int side) {
        float wa = measure(a, 14, false), wb = measure(b, 14, true);
        if (side > 0) at -= wa + wb;
        text(a, at, y, 14, ink, false, -1, 200);
        text(b, at + wa, y, 14, WHITE, true, -1, 200);
        return wa + wb;
    }

    // ── 글자형 ────────────────────────────────────────────────

    /** 다음 만조·간조(크게), 그날의 나머지 카드, 정조·최강 유속 칸. @return 다음 줄이 시작하는 높이 */
    private float cards(In in, Out out, float y, TideWidgetDay.Room r) {
        List<TideWidgetDay.Event> rest = TideWidgetDay.today(in.t.events);
        TideWidgetDay.Event next = in.off > 0 ? null : TideWidgetDay.next(in.t.events, in.min);
        rest.remove(next);
        float side = in.flat ? Math.max(150, w * .355f) : 0, gap = in.flat ? 6 : 7, high = r.main, wide = w - 28;
        if (next != null) {
            float top = in.flat ? (high - gap) * .477f : (high - gap) * .539f;
            next(in, next, new RectF(14, y, w - 14 - (in.flat ? side + 11 : 0), y + top), in.flat);
            int n = Math.max(1, rest.size());
            float one = (wide - gap * (n - 1)) / n;
            for (int i = 0; i < rest.size(); i++) card(in.t, rest.get(i), new RectF(14 + i * (one + gap), y + top + gap, 14 + i * (one + gap) + one, y + high), in.flat);
            if (in.flat) { speed(in, out, new RectF(w - 14 - side, y, w - 14, y + top), true); return y + high; }
        } else {   // 다른 날을 볼 때 — 네 칸을 같은 크기로
            float half = (wide - (in.flat ? side + 11 : 0) - gap) / 2;
            int lines = Math.max(1, (rest.size() + 1) / 2), at = 0;
            float tall = (high - gap * (lines - 1)) / lines;
            for (TideWidgetDay.Event e : rest) {
                boolean full = rest.size() % 2 == 1 && at == 0;
                float left = 14 + at % 2 * (half + gap), top = y + at / 2 * (tall + gap);
                card(in.t, e, new RectF(left, top, left + (full ? 2 * half + gap : half), top + tall), in.flat);
                at += full ? 2 : 1;
            }
            if (in.flat) { speed(in, out, new RectF(w - 14 - side, y, w - 14, y + high), true); return y + high; }
        }
        if (r.speed == 0) return y + high;
        y += high + 8;
        speed(in, out, new RectF(14, y, w - 14, y + r.speed), false);
        return y + r.speed;
    }

    /** 다음에 올 것 — 바다 사진을 깐 큰 칸. */
    private void next(In in, TideWidgetDay.Event e, RectF box, boolean flat) {
        float rad = flat ? 14 : 18, pad = flat ? 12 : 20, small = flat ? 12 : 16, y = box.centerY(), line = (flat ? 9 : 13.5f) * Math.min(f, box.height() / 60);
        p.setStyle(Paint.Style.FILL);
        p.setShader(cover(scene(night), box, .5f)); c.drawRoundRect(box, rad, rad, p);
        p.setShader(night ? css(box, 100, "050c29d4", 0, "17275544", .6f, "080832b3", 1) : css(box, 100, "023258e8", 0, "02558961", .6f, "022d4baa", 1)); c.drawRoundRect(box, rad, rad, p);
        p.setShader(null);
        if (!night) { p.setColor(0x27001933); c.drawRoundRect(box, rad, rad, p); }
        edge(box, rad, 0x6EA3EDFF, 0xBACEFAFF);
        shadow = 0xAA000000;
        boolean later = e.min >= DAY;
        int ink = night ? 0xFFCAD7FF : 0xFFA7FAFF;
        String kind = e.high ? "만조" : "간조", left = TideWidgetDay.about(e.min - in.min), level = e.level + " cm", diff = diff(in.t, e, " ") + " cm";
        int[] day = TideWidgetDay.dayOf(in.now, 1);
        if (later && !flat) left = day[1] + "일(" + "일월화수목금토".charAt(day[0]) + ") · " + left;
        float room = box.width() - 2 * pad, big = Math.min(flat ? 30 : 47, box.height() * .5f);
        float leftMost = room - measure("00:00", big * .72f, true) - Math.max(measure(level, flat ? 17 : 24, true), measure(diff, small, false)) - 16;
        float a = box.left + pad, first;
        if (later) {   // 다음 날 것임을 알리는 표시(사용자 2026-12-29 14:41 「다음날이라는게 표시가 되어야할 것 같고」)
            float tag = measure("다음 날", small * .92f, true) + (flat ? 10 : 16), k = Math.min(1, leftMost / (tag + 7 + measure(kind, small, true)));
            RectF mark = new RectF(a, y - line - small * .78f * k * f, a + tag * k, y - line + small * .78f * k * f);
            p.setStyle(Paint.Style.FILL); p.setColor(0xFFFFE3A1); c.drawRoundRect(mark, flat ? 6 : 8, flat ? 6 : 8, p);
            shadow = 0;
            text("다음 날", mark.centerX(), mark.centerY(), small * .92f * k, 0xFF14233F, true, 0, mark.width());
            shadow = 0xAA000000;
            text(kind, mark.right + 6 * k, y - line, small * k, ink, true, -1, 90);
            first = (tag + 6) * k + measure(kind, small * k, true);
        } else first = text("다음 " + kind, a, y - line, small, ink, true, -1, leftMost);
        first = Math.max(first, text(left, a, y + line, small, WHITE, false, -1, leftMost));
        float r = box.right - pad, last = Math.max(text(level, r, y - line, flat ? 17 : 24, night ? 0xFFCAD7FF : WHITE, true, 1, room / 3), text(diff, r, y + line, small, WHITE, false, 1, room / 3));
        float from = a + first + 8, to = r - last - 8;
        if (night) { p.setShadowLayer(14, 0, 0, 0x9984CEFF); shadow = 0x9984CEFF; }
        text(TideWidgetDay.clock(e.min), (from + to) / 2, y, big, WHITE, true, 0, to - from);
        p.clearShadowLayer();
        shadow = 0;
    }

    private void card(TideWidgetStore.Tide t, TideWidgetDay.Event e, RectF box, boolean flat) {
        panel(box, Math.min(16, box.height() / 3));
        float k = Math.min(1, box.height() / 66), y = box.centerY(), size = (box.width() < 130 ? 12 : 14) * k, room = box.width() - 10;
        String a = (e.high ? "만조 " : "간조 ") + e.level + "cm", b = diff(t, e, "");
        float gap = box.width() < 130 ? 3 : 7, wa = measure(a, size, false), wb = measure(b, size * .92f, false), all = wa + (b.isEmpty() ? 0 : gap + wb), fit = Math.min(1, room / all), left = box.centerX() - all * fit / 2, up = 16 * k * Math.min(f, 1.05f);
        text(a, left, y - up, size * fit, 0xFFE6F4FF, false, -1, 300);
        text(b, left + (wa + gap) * fit, y - up, size * .92f * fit, e.high ? 0xFFFFC1A9 : 0xFF89E2FF, false, -1, 300);
        text(TideWidgetDay.clock(e.min), box.centerX(), y + 12 * k, (flat ? 24 : 27) * k, WHITE, true, 0, room);
    }

    /** 오늘 지금이거나 다음에 올 정조 하나를 시작·끝과 함께. 예: "15:00 (14:11~15:57)". 시작·끝을 모르거나 없는 정조는 시각만, 어림한 것은 "약 15:00". 다른 날이거나 모르면 빈 글 */
    private static String calm(In in) {
        for (int[] q : in.marks.calm) if (in.min >= 0 && (q[1] == q[2] ? q[0] + 30 : q[2]) >= in.min) return (in.marks.about ? "약 " : "") + TideWidgetDay.clock(q[0]) + (q[1] == q[2] ? "" : " (" + span(q) + ")");
        return "";
    }
    private static String span(int[] q) { return TideWidgetDay.clock((q[1] + DAY) % DAY) + "~" + TideWidgetDay.clock(q[2] % DAY); }

    /** 정조와 최강 유속 — 남은 것만. 다 지나면 「오늘은 끝」. @param flat 한 칸 안에 두 줄로(세로 2칸) */
    private void speed(In in, Out out, RectF box, boolean flat) {
        if (in.wait || !in.why.isEmpty()) {
            if (flat) dark(box); else panel(box, 16);
            if (in.wait) {
                float d = Math.min(box.height() - 2, 56), t = measure("정조·최강", 15, true), left = box.centerX() - (d + 10 + t) / 2;
                out.ring = dp(new RectF(left, box.centerY() - d / 2, left + d, box.centerY() + d / 2));
                text("정조·최강", left + d + 10, box.centerY(), 15, WHITE, true, -1, t);
            } else lines(in.why, box, flat ? 13 : 15);
            return;
        }
        StringBuilder slack = new StringBuilder(calm(in));
        if (slack.length() == 0) for (int q : in.marks.slack) if (in.min < 0 || q + 30 >= in.min) slack.append(slack.length() > 0 ? " · " : in.marks.about ? "약 " : "").append(TideWidgetDay.clock(q));
        double[] top = in.marks.next(in.min);
        String peak = top == null ? "" : in.marks.clock(top) + String.format(Locale.US, "  %.1f m/s", top[1]);
        // 아침 시각을 못 받아 모르면 「없음」이라 하지 않는다
        String a = slack.length() > 0 ? slack.toString() : in.min < 0 || in.marks.whole && in.marks.slack.isEmpty() ? "없음" : "오늘은 끝", b = !peak.isEmpty() ? peak : in.min < 0 || in.marks.whole && in.marks.peaks.isEmpty() ? "없음" : "오늘은 끝";
        // 예측이 하루를 다 채우지 못한 날(모레) — 없는 시각을 「정조가 없다」로 읽지 않게 알린다
        String part = in.marks.last < 23 ? (in.marks.last + 1) + "시부터는 아직 예측이 없습니다" : "";
        String from = flat || in.marks.point.isEmpty() ? "" : in.marks.about ? "주변 예보 지점으로 어림" : in.marks.point + " 기준";   // 어느 지점의 조류예보인지(세로 2칸은 자리가 없다)
        if (!from.isEmpty()) part = from;
        float mid = (box.left + box.right) / 2, low = part.isEmpty() ? 0 : flat ? Math.min(20, box.height() / 3) : 17;
        if (flat) {
            dark(box);
            float each = (box.height() - low) / 2;
            a = fold(a, 13, 14, box.width());
            float cut = a.indexOf('\n') < 0 ? each : each * 1.25f;   // 정조가 두 줄이면 그만큼 더 준다
            say("◆ 정조 예측", a, new RectF(box.left, box.top, box.right, box.top + cut), 13, 14, false);
            say("» 최강 유속", b, new RectF(box.left, box.top + cut, box.right, box.top + 2 * each), 13, 14, true);
        } else {
            RectF l = new RectF(box.left, box.top, mid - 3.5f, box.bottom), r = new RectF(mid + 3.5f, box.top, box.right, box.bottom);
            panel(l, 16); panel(r, 16);
            a = fold(a, 15, 16, l.width());
            boolean two = !from.isEmpty() && a.indexOf('\n') >= 0;   // 정조가 두 줄이면 왼쪽 칸을 다 쓰고 지점 이름은 오른쪽에만 적는다
            l.bottom -= two ? 0 : low; r.bottom -= low;
            say("◆ 정조 예측", a, l, 15, 16, false);
            say("» 최강 유속", b, r, 15, 16, true);
            if (low > 0) { if (!two) text(part, l.centerX(), box.bottom - 13, 11, 0xFFD1E6F6, false, 0, l.width() - 14); text(from.isEmpty() ? part : in.marks.about ? from : two ? from + " 조류예보" : "국립해양조사원 조류예보", r.centerX(), box.bottom - 13, 11, 0xFFD1E6F6, false, 0, r.width() - 14); }
            return;
        }
        if (low > 0) text(part, mid, box.bottom - low * .6f, 11, 0xFFD1E6F6, false, 0, box.width() - 14);
    }
    private void say(String label, String value, RectF box, float small, float size, boolean peak) {
        int cut = value.indexOf('\n');
        float a = measure(label, small, true), b = cut < 0 ? measure(value, size, true) : Math.max(measure(value.substring(0, cut), size, true), measure(value.substring(cut + 1), size, true)), gap = small == 13 ? 5 : 10, k = Math.min(1, (box.width() - 14) / (a + b + gap));
        if (cut >= 0) k = Math.min(k, (box.height() - 4) / (2.4f * size * f));
        if (cut >= 0 && value.charAt(cut + 1) == '(') {   // 정조 하나 — 윗줄 「정조 예측 02:46」, 아랫줄 「(02:06~03:33)」. 나란히 두면 글자가 최강 유속보다 작아진다
            float up = measure(value.substring(0, cut), size, true), all = a + gap + up;
            k = Math.min(1, Math.min((box.width() - 14) / Math.max(all, measure(value.substring(cut + 1), size, true)), (box.height() - 4) / (2.4f * size * f)));
            float at = box.centerX() - all * k / 2, y = .6f * size * k * f;
            text(label, at, box.centerY() - y, small * k, night ? 0xFF74EFDC : 0xFFA8FFF1, true, -1, 300);
            text(value.substring(0, cut), at + (a + gap) * k, box.centerY() - y, size * k, WHITE, true, -1, 300);
            text(value.substring(cut + 1), box.centerX(), box.centerY() + y, size * k, WHITE, true, 0, 300);
            return;
        }
        float left = box.centerX() - (a + b + gap) * k / 2;
        text(label, left, box.centerY(), small * k, peak ? night ? 0xFFD6AFFF : 0xFFF4D8FF : night ? 0xFF74EFDC : 0xFFA8FFF1, true, -1, 300);
        if (cut < 0) { text(value, left + (a + gap) * k, box.centerY(), size * k, WHITE, true, -1, 300); return; }
        text(value.substring(0, cut), left + (a + gap) * k, box.centerY() - .6f * size * k * f, size * k, WHITE, true, -1, 300);
        text(value.substring(cut + 1), left + (a + gap) * k, box.centerY() + .6f * size * k * f, size * k, WHITE, true, -1, 300);
    }
    /** 정조가 여럿이라 한 줄에 넣으면 글자가 작아질 때 두 줄로 나눈다. 예: "03:30 · 10:30 · 13:20 · 23:30" → "03:30 · 10:30\n13:20 · 23:30". 하나뿐이면 시작~끝을 아랫줄로: "02:46\n(02:06~03:33)" */
    private String fold(String value, float small, float size, float wide) {
        String[] q = value.split(" · ");
        if (measure("◆ 정조 예측", small, true) + measure(value, size, true) + 10 <= (wide - 14) * 1.1f) return value;
        if (q.length < 3) return value.replace(" (", "\n(");
        StringBuilder b = new StringBuilder(q[0]);
        for (int i = 1; i < q.length; i++) b.append(i == (q.length + 1) / 2 ? "\n" : " · ").append(q[i]);
        return b.toString();
    }
    private void dark(RectF box) {
        p.setStyle(Paint.Style.FILL); p.setColor(0xCB01182C); c.drawRoundRect(box, 14, 14, p);
        edge(box, 14, 0x55BEFAFF, 0x55BEFAFF);
    }
    /** 긴 안내 글을 빈칸에서 나눠 두 줄까지. */
    private void lines(String s, RectF box, float size) {
        float room = box.width() - 16;
        int cut = -1;
        if (measure(s, size, false) > room) for (int i = 0; i < s.length(); i++) if (s.charAt(i) == ' ' && (cut < 0 || Math.abs(i - s.length() / 2) < Math.abs(cut - s.length() / 2))) cut = i;
        if (cut < 0) { text(s, box.centerX(), box.centerY(), size, WHITE, false, 0, room); return; }
        text(s.substring(0, cut), box.centerX(), box.centerY() - size * .7f * f, size, WHITE, false, 0, room);
        text(s.substring(cut + 1), box.centerX(), box.centerY() + size * .7f * f, size, WHITE, false, 0, room);
    }

    /** 앞선 만조·간조에서 오르내린 높이. 예: "▲158" */
    private static String diff(TideWidgetStore.Tide t, TideWidgetDay.Event e, String gap) {
        Integer d = TideWidgetDay.diff(t.events, e);
        return d == null ? "" : (d < 0 ? "▼" : "▲") + gap + Math.abs(d);
    }

    // ── 그래프형 ──────────────────────────────────────────────

    private float graph(In in, Out out, float y, TideWidgetDay.Room r) {
        RectF box = new RectF(14, y, w - 14, y + r.main);
        float dp = out.art.getWidth() / w;
        Bitmap b = Bitmap.createBitmap(Math.round(box.width() * dp), Math.round(box.height() * dp), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(b);
        k.scale(dp, dp);
        new TideWidgetArt(x, k, box.width(), box.height(), s, in.font, night).sea(in);
        BitmapShader sh = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        Matrix m = new Matrix();
        m.setScale(1 / dp, 1 / dp); m.postTranslate(box.left, box.top);
        sh.setLocalMatrix(m);
        p.setStyle(Paint.Style.FILL); p.setShader(sh); c.drawRoundRect(box, 17, 17, p); p.setShader(null);
        edge(box, 17, 0x48CCFFFF, 0x48CCFFFF);
        if (in.wait) {   // 만조 아래의 넓은 바다에서 고리가 돈다
            float at = box.centerX(), best = 1e9f;
            for (TideWidgetDay.Event e : TideWidgetDay.today(in.t.events)) if (e.high && Math.abs(e.min - 720) < best) { best = Math.abs(e.min - 720); at = box.left + e.min * box.width() / DAY; }
            at = Math.max(box.left + 40, Math.min(box.right - 40, at));
            float d = Math.min(56, box.height() * .4f);
            out.ring = dp(new RectF(at - d / 2, box.bottom - d - 6, at + d / 2, box.bottom - 6));
        }
        if (r.flow == 0) return box.bottom;
        y = box.bottom + 6;
        RectF row = new RectF(14, y, w - 14, y + r.flow - 6);
        panel(row, 12);
        flow(in, row, in.flat ? 14 : 15);
        y = row.bottom;
        if (r.key > 0) {
            float cy = y + r.key / 2;
            shadow = 0xFF001026;
            float left = text("◆ 정조 예측　물 방향이 바뀌는 때", 18, cy, 13, night ? 0xFF6CF1DD : 0xFFA8FFF1, false, -1, w / 2 - 22);
            text(in.marks.point.isEmpty() ? "» 최강　흐름이 가장 센 때" : in.marks.about ? "주변 예보 지점으로 어림" : in.marks.point + " 기준 조류예보", w - 18, cy, 13, night ? 0xFFD8B6FF : 0xFFF4D8FF, false, 1, w - 46 - left);
            shadow = 0;
            y += r.key;
        }
        return y;
    }

    /** 그래프 아래 정조·최강 시각 한 줄. */
    private void flow(In in, RectF row, float size) {
        if (!in.marks.any()) { text(in.wait ? "정조·최강 불러오는 중" : in.why.isEmpty() ? "정조·최강이 없는 날입니다" : in.why, row.centerX(), row.centerY(), size, WHITE, false, 0, row.width() - 20); return; }
        StringBuilder q = new StringBuilder(calm(in));
        if (q.length() == 0 && in.min >= 0 && !in.marks.calm.isEmpty()) q.append("오늘은 끝");   // 정조가 다 지났다(글자형과 같게)
        if (q.length() == 0) for (int v : in.marks.slack) q.append(q.length() > 0 ? "　" : in.marks.about ? "약 " : "").append(TideWidgetDay.clock(v));
        double[] top = in.marks.next(in.min);   // 글자형과 같은 「다음에 올 최강」(사용자 2027-01-02 「맞추는것으로 하고」)
        String slack = q.length() == 0 ? "—" : q.toString(), peak = top != null ? in.marks.clock(top) + String.format(Locale.US, "　%.1f m/s", top[1]) : in.min < 0 || in.marks.whole && in.marks.peaks.isEmpty() ? "—" : "오늘은 끝";
        float a = measure("◆ 정조 예측", size, true), b = measure(slack, size, false), d = measure("» 최강", size, true) + 10, e = measure(peak, size, false), room = row.width() - 18, k = Math.min(1, (room - 24) / (a + b + d + e)), gap = (room - (a + b + d + e) * k) / 3, at = row.left + 9, y = row.centerY();
        text("◆ 정조 예측", at, y, size * k, night ? 0xFF6CF1DD : 0xFFA8FFF1, true, -1, 200); at += a * k + gap;
        text(slack, at, y, size * k, 0xFFEFF8FF, false, -1, 400); at += b * k + gap;
        p.setStyle(Paint.Style.FILL); p.setColor(0x44FFFFFF); c.drawRect(at, y - 10, at + 1, y + 10, p);
        text("» 최강", at + 10 * k, y, size * k, night ? 0xFFD8B6FF : 0xFFF4D8FF, true, -1, 200); at += d * k + gap;
        text(peak, at, y, size * k, 0xFFEFF8FF, false, -1, 300);
    }

    private double lo, span;
    private List<TideWidgetDay.Event> events;
    private float px(int min) { return 5 + min * (w - 10) / DAY; }
    private float py(double level) { float top = Math.min(83, h * .5f); return (float) (h - 30 - (level - lo) * (h - 30 - top) / span); }
    private float wave(float x) { double v = TideWidgetDay.levelAt(events, Math.round(Math.min(DAY, Math.max(0, DAY * (x - 5) / (w - 10))))); return Double.isNaN(v) ? h : py(v); }

    private int seed = 38;
    private float rand() { seed = seed * 1664525 + 1013904223; return (seed & 0xFFFFFFFFL) / 4294967296f; }

    /** 물결 그래프 — 사진의 하늘과 물속을 물 높이 곡선에 맞춰 잇는다. 이 그림의 폭·높이가 w·h 다. */
    private void sea(In in) {
        events = in.t.events;
        lo = Double.MAX_VALUE; double hi = -Double.MAX_VALUE;
        Path curve = new Path();
        float start = -1, end = 0;
        for (int i = 0; i <= DAY; i += 5) { double v = TideWidgetDay.levelAt(events, i); if (!Double.isNaN(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
        span = Math.max(1, hi - lo);
        for (int i = 0; i <= DAY; i += 5) {
            double v = TideWidgetDay.levelAt(events, i);
            if (Double.isNaN(v)) continue;
            if (start < 0) { curve.moveTo(px(i), py(v)); start = px(i); } else curve.lineTo(px(i), py(v));
            end = px(i);
        }
        Bitmap pic = scene(night);
        int iw = pic.getWidth(), ih = pic.getHeight();
        float q = Math.max(1, h / 196);   // 그림이 시안보다 높으면 사진도 그만큼 늘인다
        p.setStyle(Paint.Style.FILL); p.setColor(WHITE);
        c.drawBitmap(pic, new Rect(0, 0, iw, Math.round(ih * .48f)), new RectF(0, 0, w, 169 * q), p);
        p.setShader(css(new RectF(0, 0, w, h), 90, "010c274c", 0, "061e432a", .22f, "9c48210b", .33f, "1f90d60a", .49f, "ffa27505", .65f, "cb581a12", .74f, "06193b36", .87f, "020d2850", 1));
        c.drawRect(0, 0, w, h, p); p.setShader(null);
        for (int i = 0; i < 100; i++) { float x = rand() * w; if (night && (x < w * .283f || x > w * .77f)) dot(x, rand() * 76, .15f + rand() * .6f, 0x99FFFFFF); }
        if (start >= 0) water(pic, iw, ih, q, curve, start, end);
        p.setColor(night ? 0x36090638 : 0x2800142C); p.setStyle(Paint.Style.FILL);
        c.drawRect(0, 0, w, h, p);
        marks(in);
    }

    private void water(Bitmap pic, int iw, int ih, float q, Path curve, float start, float end) {
        Path rim = new Path(), under = new Path(curve);
        for (float x = 0; x <= w; x += .5f) {
            float top = wave(x) - 10 - 2 * (float) Math.sin(x * .04) - .7f * (float) Math.sin(x * .7) - .35f * (float) Math.sin(x * 3);
            if (x == 0) rim.moveTo(x, top); else rim.lineTo(x, top);
        }
        rim.lineTo(w, h); rim.lineTo(0, h); rim.close();
        under.lineTo(end, h); under.lineTo(start, h); under.close();
        Rect from = new Rect(); RectF to = new RectF();
        c.save(); c.clipPath(rim);
        from.set(0, Math.round(.53f * ih), iw, ih); to.set(0, 67 * q, w, 210 * q); c.drawBitmap(pic, from, to, p);
        for (float x = 0; x < w; x += .5f) {
            float y = wave(x); int sx = Math.min(iw - 2, (int) (x / w * iw));
            from.set(sx, Math.round(ih * .445f), sx + 2, Math.round(ih * .555f)); to.set(x, y - 15, x + .7f, y + 5);
            c.drawBitmap(pic, from, to, p);
        }
        c.save(); c.clipPath(under);
        for (float x = 0; x < w; x += .5f) {
            float y = wave(x); int sx = Math.min(iw - 2, (int) (x / w * iw));
            from.set(sx, Math.round(ih * .526f), sx + 2, ih); to.set(x, y - 1, x + .7f, y + Math.max(87, h - y + 15));
            c.drawBitmap(pic, from, to, p);
        }
        p.setShader(css(new RectF(0, Math.min(82, h * .5f), w, h), 180, "04dfff30", 0, "0073971a", .74f, "00132bba", 1));
        c.drawRect(0, 0, w, h, p); p.setShader(null);
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SCREEN));
        Path ray = new Path();
        for (int i = 0; i < 140; i++) {
            float x = rand() * w, a = rand() * 5, b = x + (x - w * .6f) * .35f - 22;
            ray.rewind(); ray.moveTo(x, 65); ray.lineTo(x + a, 65); ray.lineTo(b + a * 3, 210 * q); ray.lineTo(b, 210 * q); ray.close();
            p.setColor((int) (rand() * 14) << 24 | 0x63EFFF); c.drawPath(ray, p);
        }
        for (int i = 0; i < 360; i++) dot(rand() * w, rand() * h, rand() * .7f, 0x77CDFFFF);
        p.setXfermode(null);
        c.restore();
        for (int i = 0; i < 1100; i++) {
            float x = rand() * w, y = wave(x) - rand() * 10;
            p.setColor((int) (rand() * 173) << 24 | 0xE0FFFF);
            c.drawRect(x, y, x + rand() * 2 + .25f, y + .2f + rand() * .45f, p);
        }
        c.restore();
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.5f); p.setColor(0xFF8CF7FF); p.setShadowLayer(8, 0, 0, 0xFF26EAFF); c.drawPath(curve, p); p.clearShadowLayer();
        p.setStrokeWidth(.65f); p.setColor(0xFFF5FFFF); c.drawPath(curve, p);
    }

    private final List<RectF> taken = new ArrayList<>();
    private boolean free(RectF r) { for (RectF q : taken) if (RectF.intersects(q, r)) return false; return true; }

    /** 해가 지나는 길 · 일출과 일몰 · 정조와 최강 · 「지금」 · 만조와 간조. */
    private void marks(In in) {
        TideWidgetStore.Tide t = in.t;
        boolean sun = t.sunrise != NONE && t.sunset != NONE;
        float now = in.min < 0 ? 0 : px(in.min);
        if (sun) {
            Path arc = new Path();
            arc.moveTo(px(t.sunrise), 63); arc.quadTo((px(t.sunrise) + px(t.sunset)) / 2, -25, px(t.sunset), 63);
            dash(arc, night ? 0xAA9DA8D4 : 0xFFFFF9C2, 1.5f, 3, 4);
            if (in.min >= t.sunrise && in.min <= t.sunset) {
                float k = (in.min - t.sunrise) / (float) Math.max(1, t.sunset - t.sunrise), y = 63 - 176 * k * (1 - k);
                p.setStyle(Paint.Style.FILL);
                p.setShader(new RadialGradient(now, y, 43, new int[]{0xFFFFFDD3, 0xFFFFFDD3, 0x88FFC466, 0x00FFAD32}, new float[]{0, .07f, .33f, 1}, Shader.TileMode.CLAMP));
                c.drawCircle(now, y, 43, p); p.setShader(null);
                dot(now, y, 15, 0x55FFDF72); dot(now, y, 9, 0xFFFFFBD1);
            }
            for (int m : new int[]{t.sunrise, t.sunset}) {
                String at = TideWidgetDay.clock(m);
                float wide = measure(at, 14, true) + 30, mid = w * (m == t.sunrise ? .302f : .767f);
                RectF box = new RectF(mid - wide / 2, 5, mid + wide / 2, 27);
                p.setStyle(Paint.Style.FILL); p.setColor(0xBB10273F); c.drawRoundRect(box, 7, 7, p);
                sunIcon(box.left + 13, 16);
                text(at, box.left + 23, 16, 14, 0xFFFFE6AC, true, -1, 99);
                taken.add(box);
            }
        }
        for (int[] q : in.marks.calm) {   // 정조의 시작~끝 — 물속에 옅은 띠
            if (q[1] == q[2]) continue;
            Path band = new Path();
            float a = Math.max(0, px(q[1])), b = Math.min(w, px(q[2]));
            band.moveTo(a, h);
            for (float x = a; x < b; x += 2) band.lineTo(x, wave(x));
            band.lineTo(b, wave(b)); band.lineTo(b, h); band.close();
            p.setStyle(Paint.Style.FILL); p.setColor(0x4064FFE7); c.drawPath(band, p);
        }
        List<Integer> mins = new ArrayList<>(in.marks.slack);
        double[] top = in.marks.next(in.min);
        if (top != null) mins.add(0, (int) top[0]);
        for (int i = 0; i < mins.size(); i++) {
            int m = mins.get(i), color = i == 0 && top != null ? 0xFFD9A7FF : 0xFF64FFE7;
            double v = TideWidgetDay.levelAt(events, m);
            if (Double.isNaN(v)) continue;
            float x = px(m), y = py(v);
            Path line = new Path(), box = new Path();
            line.moveTo(x, y); line.lineTo(x, h); dash(line, color, 1.5f, 3, 3);
            box.moveTo(x, y - 5.6f); box.lineTo(x + 5.6f, y); box.lineTo(x, y + 5.6f); box.lineTo(x - 5.6f, y); box.close();
            p.setStyle(Paint.Style.FILL); p.setColor(color); c.drawPath(box, p);
        }
        double level = in.min < 0 ? Double.NaN : TideWidgetDay.levelAt(events, in.min);
        if (!Double.isNaN(level)) {
            float y = py(level), wide = measure("지금", 14, true) + 14, mid = Math.max(wide / 2 + 3, Math.min(w - wide / 2 - 3, now + wide / 2 - 8));
            p.setStyle(Paint.Style.FILL); p.setColor(night ? 0xFFC2DFFF : 0xFFFFDF79); c.drawRect(now - 1, 54, now + 1, y, p);
            dot(now, y, 6, WHITE); dot(now, y, 4, night ? 0xFF75ADFF : 0xFFFFAF1D);
            RectF box = new RectF(mid - wide / 2, 40, mid + wide / 2, 62);
            p.setColor(night ? 0xFFBED4FF : 0xFFFFDF86); c.drawRoundRect(box, 7, 7, p);
            text("지금", mid, 51, 14, 0xFF172234, true, 0, wide);
            taken.add(box);
            taken.add(new RectF(now - 2, 54, now + 2, y));
        }
        TideWidgetDay.Event next = in.min < 0 ? null : TideWidgetDay.next(events, in.min);
        for (TideWidgetDay.Event e : TideWidgetDay.today(events)) {
            float x = px(e.min), y = py(e.level);
            dot(x, y, 5, WHITE); dot(x, y, 3.5f, e.high ? 0xFFFF865F : 0xFF2797DF);
            String at = TideWidgetDay.clock(e.min) + " " + diff(t, e, "");
            float wide = Math.min(w / 2, measure(at, 15, true) + 12);
            RectF box = null, one = null;
            // 자리가 겹치면 옆으로, 그래도 안 되면 위아래를 바꾼다
            for (float cy : new float[]{e.high ? y - 28 : h - 14, e.high ? h - 14 : y - 24}) for (int d = 0; d <= 130 && box == null; d += 6) for (int g : new int[]{1, -1}) {
                float mid = Math.max(wide / 2 + 3, Math.min(w - wide / 2 - 3, x + g * d));
                RectF r = new RectF(mid - wide / 2, cy - 11, mid + wide / 2, cy + 11);
                if (one == null) one = r;
                if (box == null && free(r)) box = r;
            }
            if (box == null) box = one;
            taken.add(box);
            boolean on = e == next;
            p.setStyle(Paint.Style.FILL); p.setColor(on ? 0xFFA6EEFF : 0xF506162E); c.drawRoundRect(box, 7, 7, p);
            text(at, box.centerX(), box.centerY(), 15, on ? 0xFF062543 : e.high ? 0xFFFFB3A0 : 0xFF8EDCFF, true, 0, wide - 6);
        }
    }

    private void dash(Path line, int color, float stroke, float on, float off) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(stroke); p.setColor(color); p.setPathEffect(new DashPathEffect(new float[]{on, off}, 0));
        c.drawPath(line, p);
        p.setPathEffect(null);
    }
    private void dot(float x, float y, float r, int color) { p.setStyle(Paint.Style.FILL); p.setColor(color); c.drawCircle(x, y, r, p); }
    private void sunIcon(float x, float y) {
        dot(x, y, 3, 0xFFFFC24D);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.3f);
        for (int a = 0; a < 8; a++) {
            float cos = (float) Math.cos(a * Math.PI / 4), sin = (float) Math.sin(a * Math.PI / 4);
            c.drawLine(x + cos * 4.6f, y + sin * 4.6f, x + cos * 6, y + sin * 6, p);
        }
    }
    /** 달 모양 — 밝은 쪽만 밝게. @param phase 0 = 그믐, 0.25 = 상현, 0.5 = 보름, 0.75 = 하현 */
    private void moon(float x, float y, float r, double phase) {
        float k = (float) Math.cos(2 * Math.PI * phase), rx = Math.max(.01f, Math.abs(k) * r);
        boolean wax = phase < .5;   // 차오르는 달은 오른쪽이 밝다
        dot(x, y, r, 0xFF4A5480);
        Path lit = new Path();
        lit.arcTo(new RectF(x - r, y - r, x + r, y + r), 270, wax ? 180 : -180, true);
        lit.arcTo(new RectF(x - rx, y - r, x + rx, y + r), 90, (k > 0) == wax ? -180 : 180);
        lit.close();
        p.setColor(0xFFF2EFDC); c.drawPath(lit, p);
    }

    // ── 목록 한 줄 ────────────────────────────────────────────

    /** @param out 배지 자리(hits)와 고리 자리(badgeRing)를 받는다 @param first 맨 윗줄이면 위 금을 긋지 않는다 */
    static Out row(Context x, In in, boolean first, int width, float dp) {
        float s = scale(width), w = width / s - 28;
        Out out = new Out();
        out.art = Bitmap.createBitmap(Math.round(w * s * dp), Math.round(ROW * s * dp), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out.art);
        c.scale(dp * s, dp * s);
        new TideWidgetArt(x, c, w, ROW, s, in.font, in.night).row(in, out, first);
        return out;
    }
    private void row(In in, Out out, boolean first) {
        float y = ROW / 2, right = w - 13;
        if (!first) { p.setStyle(Paint.Style.FILL); p.setColor(0x33BDEAFA); c.drawRect(13, 0, right, 1, p); }
        if (in.t == null) { text(in.pt.name, 13, y, 17, WHITE, true, -1, w / 2); text("조석표 없음", right, y, 15, 0xFFBDCDE1, false, 1, w / 2); return; }
        TideWidgetDay.Event next = TideWidgetDay.next(in.t.events, in.min);
        if (in.text) {
            float one = Math.min(70, w * .155f), size = 17 * Math.min(1, one * .88f / measure("00:00", 17, false));
            right -= 4 * one;
            int i = 0;
            for (TideWidgetDay.Event e : TideWidgetDay.today(in.t.events)) text(TideWidgetDay.clock(e.min), right + one * i++ + 8, y, size, in.off == 0 && e == next ? e.high ? 0xFFFFB6A7 : 0xFF88D6FF : 0xFFBDCDE1, false, -1, one);
        } else {
            if (in.off > 0 && next != null && !next.high) next = TideWidgetDay.next(in.t.events, next.min);
            if (next != null) {
                right -= text(TideWidgetDay.clock(next.min), right, y, 17, WHITE, true, 1, 90) + 9;
                right -= text((next.min >= DAY ? "다음 날 " : "") + (next.high ? "만조" : "간조"), right, y, 16, next.high ? 0xFFFFB6A7 : 0xFF88D6FF, false, 1, 130) + 9;
            }
            boolean busy = in.warn.checking || in.warn.shown();
            float mini = Math.min(70, right - 13 - measure(in.t.mulddae, 16, true) - 10 - Math.min(110, measure(in.pt.name, 17, true)) - (busy ? 90 : 10));
            if (mini >= 34) { mini(in, new RectF(right - mini, y - 13, right, y + 13)); right -= mini + 9; }
        }
        right -= text(in.t.mulddae, right, y, 16, night ? 0xFFCAD7FF : 0xFFFFDF9F, true, 1, 80) + 9;
        if (!in.text && in.warn.checking) {
            out.badgeRing = dp(new RectF(right - 28 / s, y - 14 / s, right, y + 14 / s));
            hit(out, "badge", 0, TideWidgetProvider.describe(in.warn), new RectF(right - 28 / s, 0, right, ROW));
            right -= 28 / s + 9;
        }
        if (!in.text && in.warn.shown()) {
            float wide = badges(in.warn, right, y, 10.8f, 12);
            hit(out, "badge", 0, TideWidgetProvider.describe(in.warn), new RectF(right - wide - 4, 0, right + 4, ROW));
            right -= wide + 9;
        }
        text(in.pt.name, 13, y, 17, WHITE, true, -1, right - 13);
    }
    private void mini(In in, RectF box) {
        c.save(); c.translate(box.left, box.top);
        float wide = box.width(), high = box.height();
        Path clip = new Path(), line = new Path();
        clip.addRoundRect(new RectF(0, 0, wide, high), 6, 6, Path.Direction.CW);
        c.clipPath(clip);
        int dark = 0xFF0D1226, dusk = 0xFF7A5A6E, day = 0xFF2C5688;
        p.setStyle(Paint.Style.FILL); p.setColor(dark);
        if (in.t.sunrise != NONE && in.t.sunset != NONE) {
            float a = in.t.sunrise / (float) DAY, b = in.t.sunset / (float) DAY, d = 45f / DAY;
            p.setShader(new LinearGradient(0, 0, wide, 0, new int[]{dark, dusk, day, day, dusk, dark}, new float[]{a - d, a, a + d, b - d, b, b + d}, Shader.TileMode.CLAMP));
        }
        c.drawRect(0, 0, wide, high, p); p.setShader(null);
        double min = Double.MAX_VALUE, max = -Double.MAX_VALUE;
        for (TideWidgetDay.Event e : in.t.events) { min = Math.min(min, e.level); max = Math.max(max, e.level); }
        double all = Math.max(1, max - min);
        float from = -1, to = 0;
        for (int m = 0; m <= DAY; m += 10) {
            double v = TideWidgetDay.levelAt(in.t.events, m);
            if (Double.isNaN(v)) continue;
            float x = m * wide / DAY, y = (float) (high - 4 - (v - min) / all * (high - 8));
            if (from < 0) { line.moveTo(x, y); from = x; } else line.lineTo(x, y);
            to = x;
        }
        if (from >= 0) {
            Path area = new Path(line);
            area.lineTo(to, high); area.lineTo(from, high); area.close();
            p.setShader(new LinearGradient(0, 4, 0, high, 0xCC3B6FD0, 0x263B6FD0, Shader.TileMode.CLAMP)); p.setColor(WHITE); c.drawPath(area, p); p.setShader(null);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1.8f); p.setColor(0xFF6EA8FF); c.drawPath(line, p);
        }
        double v = in.off > 0 ? Double.NaN : TideWidgetDay.levelAt(in.t.events, in.min);
        if (!Double.isNaN(v)) { float x = in.min * wide / DAY, y = (float) (high - 4 - (v - min) / all * (high - 8)); dot(x, y, 4, 0xFF161B2E); dot(x, y, 3, 0xFFFFD43B); }
        c.restore();
    }

    // ── 바탕과 칸 ─────────────────────────────────────────────

    /** 위젯 전체의 바다 사진. */
    private void back() {
        RectF all = new RectF(0, 0, w, h), top = new RectF(0, 0, w, 146);
        p.setStyle(Paint.Style.FILL);
        p.setShader(cover(scene(night), all, .5f)); c.drawRect(all, p);
        p.setShader(night ? css(all, 170, "070d23df", 0, "10113577", .53f, "070f25cc", 1) : css(all, 177, "00599590", 0, "0b79a7a1", .32f, "004c70b3", .63f, "013650d1", 1)); c.drawRect(all, p);
        p.setShader(null);
        if (!night) { p.setColor(0x29001933); c.drawRect(all, p); }
        // 위쪽 띠 — 낮은 구름, 밤은 등대. 아래로 갈수록 바탕에 녹는다
        Paint layer = new Paint();
        if (night) {
            ColorMatrix m = new ColorMatrix(), k = new ColorMatrix();
            m.setSaturation(.86f); k.setScale(.83f, .83f, .83f, 1); m.postConcat(k);
            layer.setColorFilter(new ColorMatrixColorFilter(m));
        }
        c.saveLayer(top, layer);
        if (night) {
            Bitmap b = picture(R.drawable.tide_widget_light, 2);
            p.setColor(0xFF102944); c.drawRect(top, p);
            c.drawBitmap(b, null, new RectF(w - 650, -10, w - 230, 158), p);
            // 등대 그림의 오른쪽 끝(w - 230)에서 다 녹게 — 폭의 비율로 재면 좁은 위젯에서 그림 끝이 네모나게 잘려 보인다
            p.setShader(css(top, 90, "0a1c34ff", .02f, "0a1c3400", (w - 344) / w, "10294400", (w - 303) / w, "102944ff", (w - 232) / w)); c.drawRect(top, p);
            p.setShader(css(top, 0, "102944ff", 0, "10294400", .54f)); c.drawRect(top, p);
        } else {
            p.setShader(cover(scene(false), top, .17f)); c.drawRect(top, p);
            p.setShader(css(top, 90, "0055889c", 0, "1e73a646", .49f, "033c69ad", 1)); c.drawRect(top, p);
            p.setShader(null); p.setColor(0x28001933); c.drawRect(top, p);
        }
        p.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
        p.setShader(css(top, 180, "000000ff", 0, "000000ff", .66f, "00000000", 1)); c.drawRect(top, p);
        p.setXfermode(null); p.setShader(null);
        c.restore();
        soften();
        edge(all, 27 / s, 0x58B5EDFF, 0x90EFFFFF);
    }

    /** 유리 칸 뒤에 비칠 흐린 바탕 — 작게 줄여 두고 늘려 쓴다. */
    private void soften() {
        blur = Bitmap.createBitmap(Math.max(2, Math.round(w / 9)), Math.max(2, Math.round(h / 9)), Bitmap.Config.ARGB_8888);
        Canvas k = new Canvas(blur);
        k.scale(blur.getWidth() / w, blur.getHeight() / h);
        Bitmap pic = small(night);   // 이미 줄여 둔 사진이라 거칠어지지 않는다
        RectF all = new RectF(0, 0, w, h);
        Paint q = new Paint(Paint.FILTER_BITMAP_FLAG);
        q.setShader(cover(pic, all, .5f)); k.drawRect(all, q);
        q.setShader(night ? css(all, 170, "070d23df", 0, "10113577", .53f, "070f25cc", 1) : css(all, 177, "00599590", 0, "0b79a7a1", .32f, "004c70b3", .63f, "013650d1", 1)); k.drawRect(all, q);
        q.setShader(null);
        if (!night) { q.setColor(0x29001933); k.drawRect(all, q); }
        // 유리의 짙은 색 — 칸마다 큰 그림에 거르면 느려서 작은 그림에 한 번만
        Bitmap plain = blur;
        blur = Bitmap.createBitmap(plain.getWidth(), plain.getHeight(), Bitmap.Config.ARGB_8888);
        ColorMatrix m = new ColorMatrix(); m.setSaturation(1.45f);
        q = new Paint(); q.setColorFilter(new ColorMatrixColorFilter(m));
        new Canvas(blur).drawBitmap(plain, 0, 0, q);
    }

    /** 유리 같은 칸. */
    private void panel(RectF box, float r) {
        if (blur != null) {
            BitmapShader sh = new BitmapShader(blur, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            Matrix m = new Matrix();
            m.setScale(w / blur.getWidth(), h / blur.getHeight());
            sh.setLocalMatrix(m);
            p.setStyle(Paint.Style.FILL); p.setColor(WHITE); p.setShader(sh);
            c.drawRoundRect(box, r, r, p);
            p.setShader(null);
        }
        p.setStyle(Paint.Style.FILL); p.setColor(night ? 0xA1090F2C : 0xAA002C49); c.drawRoundRect(box, r, r, p);
        p.setColor(WHITE); p.setShader(night ? css(box, 160, "9ea0ff23", 0, "292d7321", 1) : css(box, 160, "c5f7ff2a", 0, "01567925", 1)); c.drawRoundRect(box, r, r, p);
        p.setShader(null);
        edge(box, r, 0x30D1F6FF, 0x70E6FCFF);
    }
    /** 칸의 가는 테두리 — 위쪽이 더 밝다. */
    private void edge(RectF box, float r, int side, int top) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(1); p.setColor(WHITE);
        p.setShader(new LinearGradient(0, box.top, 0, box.top + Math.min(box.height(), 2 * r), top, side, Shader.TileMode.CLAMP));
        c.drawRoundRect(new RectF(box.left + .5f, box.top + .5f, box.right - .5f, box.bottom - .5f), r, r, p);
        p.setShader(null);
    }

    /** CSS 의 linear-gradient 와 같은 띠. @param v 색("rrggbb" 또는 "rrggbbaa")과 자리(0~1)를 번갈아 */
    private static LinearGradient css(RectF b, float deg, Object... v) {
        int n = v.length / 2;
        int[] color = new int[n]; float[] at = new float[n];
        for (int i = 0; i < n; i++) {
            String q = (String) v[2 * i];
            long k = Long.parseLong(q, 16);
            color[i] = q.length() == 6 ? (int) (0xFF000000L | k) : (int) ((k & 0xFF) << 24 | k >> 8);
            at[i] = ((Number) v[2 * i + 1]).floatValue();
        }
        double a = Math.toRadians(deg), half = (Math.abs(b.width() * Math.sin(a)) + Math.abs(b.height() * Math.cos(a))) / 2;
        float dx = (float) (Math.sin(a) * half), dy = (float) (-Math.cos(a) * half);
        return new LinearGradient(b.centerX() - dx, b.centerY() - dy, b.centerX() + dx, b.centerY() + dy, color, at, Shader.TileMode.CLAMP);
    }
    /** 사진을 자리에 꽉 차게. @param up 위아래로 남는 것 가운데 위쪽에서 잘라 낼 비율 */
    private static BitmapShader cover(Bitmap b, RectF box, float up) {
        BitmapShader sh = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
        float k = Math.max(box.width() / b.getWidth(), box.height() / b.getHeight());
        Matrix m = new Matrix();
        m.setScale(k, k);
        m.postTranslate(box.left + (box.width() - b.getWidth() * k) / 2, box.top + (box.height() - b.getHeight() * k) * up);
        sh.setLocalMatrix(m);
        return sh;
    }

    private static final SoftReference<?>[] KEEP = new SoftReference<?>[5];   // 사진은 위젯 여섯을 잇달아 그릴 때 다시 풀지 않게 둔다
    private Bitmap scene(boolean night) { return picture(night ? R.drawable.tide_widget_night : R.drawable.tide_widget_day, night ? 1 : 0); }
    private Bitmap picture(int id, int slot) {
        synchronized (KEEP) {
            Bitmap b = KEEP[slot] == null ? null : (Bitmap) KEEP[slot].get();
            if (b == null) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inScaled = false;
                b = BitmapFactory.decodeResource(x.getResources(), id, o);
                KEEP[slot] = new SoftReference<>(b);
            }
            return b;
        }
    }
    /** 흐린 바탕을 만들 때 쓰는 아주 작은 사진(반씩 줄여 고르게 섞는다). */
    private Bitmap small(boolean night) {
        synchronized (KEEP) {
            int slot = night ? 4 : 3;
            Bitmap b = KEEP[slot] == null ? null : (Bitmap) KEEP[slot].get();
            if (b == null) {
                b = scene(night);
                while (b.getWidth() > 120) b = Bitmap.createScaledBitmap(b, b.getWidth() / 2, b.getHeight() / 2, true);
                KEEP[slot] = new SoftReference<>(b);
            }
            return b;
        }
    }

    // ── 글자 ──────────────────────────────────────────────────

    private float measure(String t, float size, boolean bold) {
        p.setTextSize(size * f); p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        return p.measureText(t);
    }
    /**
     * 글자 한 줄. 자리보다 길면 그만큼 줄인다. @param y 글자의 세로 가운데 @param size 앱 설정 「보통」일 때의 크기
     * @param side -1 = x 가 왼쪽 끝, 0 = 가운데, 1 = 오른쪽 끝 @param room 쓸 수 있는 폭 @return 차지한 폭
     */
    private float text(String t, float x, float y, float size, int color, boolean bold, int side, float room) {
        float wide = measure(t, size, bold);
        if (wide > room && wide > 0) { size *= Math.max(.3f, room / wide); wide = measure(t, size, bold); }
        p.setStyle(Paint.Style.FILL); p.setColor(color);
        if (shadow != 0) p.setShadowLayer(3, 0, 1, shadow);
        c.drawText(t, side < 0 ? x : side == 0 ? x - wide / 2 : x - wide, y + size * f * .355f, p);
        if (shadow != 0) p.clearShadowLayer();
        return wide;
    }
}
