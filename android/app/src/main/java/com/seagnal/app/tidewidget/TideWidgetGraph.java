package com.seagnal.app.tidewidget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.util.List;

/**
 * 오늘 하루의 물 높이 곡선 그림. 위젯에는 직접 그리는 화면 부품을 못 넣어 그림 한 장으로 만들어 붙인다.
 * 노란 점선·점 = 지금, 붉은 글자 = 만조 시각, 푸른 글자 = 간조 시각.
 * [연계] ← TideWidgetProvider
 */
final class TideWidgetGraph {

    private TideWidgetGraph() { }

    /** @param w,h 그림 크기(픽셀) @param dp 1dp 의 픽셀 수 @param now 오늘 0시부터 지난 분 */
    static Bitmap draw(List<TideWidgetDay.Event> events, int w, int h, float dp, int now) {
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        double lo = Double.MAX_VALUE, hi = -Double.MAX_VALUE;
        for (TideWidgetDay.Event e : events) { lo = Math.min(lo, e.level); hi = Math.max(hi, e.level); }
        double span = Math.max(1, hi - lo);
        float top = 17 * dp, bottom = h - 17 * dp;   // 위아래에 시각 글자 자리

        Path line = new Path();
        float first = -1, last = 0;
        for (int m = 0; m <= TideWidgetDay.DAY; m += 10) {
            double v = TideWidgetDay.levelAt(events, m);
            if (Double.isNaN(v)) continue;
            float x = w * m / (float) TideWidgetDay.DAY, y = y(v, lo, span, top, bottom);
            if (first < 0) { line.moveTo(x, y); first = x; } else line.lineTo(x, y);
            last = x;
        }
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        if (first >= 0) {
            Path area = new Path(line);
            area.lineTo(last, h); area.lineTo(first, h); area.close();
            p.setShader(new LinearGradient(0, top, 0, h, 0xCC3B6FD0, 0x0D3B6FD0, Shader.TileMode.CLAMP));
            c.drawPath(area, p);
            p.setShader(null);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(2.5f * dp); p.setColor(0xFF6EA8FF);
            c.drawPath(line, p);
        }

        float nx = w * now / (float) TideWidgetDay.DAY;
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(dp); p.setColor(0xFFFFD43B);
        p.setPathEffect(new DashPathEffect(new float[]{3 * dp, 3 * dp}, 0));
        c.drawLine(nx, 0, nx, h, p);
        p.setPathEffect(null);
        double nv = TideWidgetDay.levelAt(events, now);
        if (!Double.isNaN(nv)) {
            p.setStyle(Paint.Style.FILL);
            c.drawCircle(nx, y(nv, lo, span, top, bottom), 4.5f * dp, p);
        }

        p.setStyle(Paint.Style.FILL); p.setTextAlign(Paint.Align.CENTER);
        p.setTextSize(12 * dp); p.setTypeface(Typeface.DEFAULT_BOLD);
        for (TideWidgetDay.Event e : TideWidgetDay.today(events)) {
            float x = Math.min(Math.max(w * e.min / (float) TideWidgetDay.DAY, 18 * dp), w - 18 * dp);
            float y = y(e.level, lo, span, top, bottom) + (e.high ? -6 * dp : 14 * dp);
            // 지금 점선이 글자를 지나가도 읽히게 바탕색 테두리를 먼저 그린다
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(3 * dp); p.setColor(0xFF161B2E);
            c.drawText(TideWidgetDay.clock(e.min), x, y, p);
            p.setStyle(Paint.Style.FILL); p.setColor(e.high ? 0xFFFF9A9A : 0xFF7FB2FF);
            c.drawText(TideWidgetDay.clock(e.min), x, y, p);
        }
        return bmp;
    }

    private static float y(double v, double lo, double span, float top, float bottom) {
        return (float) (bottom - (v - lo) / span * (bottom - top));
    }
}
