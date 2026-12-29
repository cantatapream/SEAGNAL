package com.seagnal.app.tidewidget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.AbsoluteSizeSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.Log;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.seagnal.app.R;

import java.util.ArrayList;
import java.util.List;

/**
 * 홈 화면 조석 위젯 — 위에는 고른 지역 하나(이름·특보 배지·물때·달 모양·일주일 날짜 띠·「해가 지나는 길」 그래프), 아래에는 나머지 즐겨찾기 목록.
 * 모양은 사용자가 고른 시안(2026-12-27, 19번째 판)이다.
 *
 * [누르면] 목록의 줄·위쪽 지역 단추 = 그 지역을 크게(앱을 열지 않는다) · 날짜 = 그날 조석(15분 뒤 오늘로 돌아온다) ·
 *          특보 배지 = 발표·발효·해제 창(TideWidgetAlertActivity) · ＋ 와 목록 맨 아래 줄 = 지도만 있는 창(TideWidgetPickActivity)
 *          나머지(그래프·시각 칸·빈 곳)는 아무 일도 없다(사용자 2026-12-28 18:20 카드). 앱이 열리는 것은 「오늘 조석표가 없습니다. 앱을 열면…」 글을 누를 때뿐이다
 * [다시 그리는 때] 앱·지도 창이 자료를 넘겨줄 때 · 크기를 바꿀 때 · 30분마다(tide_widget_info.xml) ·
 *                  다음 만조/간조가 지난 뒤·자정·15분마다(알람 — 휴대폰을 깨우지 않고, 몇 분 늦을 수 있다)
 * [크기] 고르는 화면에는 그래프형과 글자형이 세로 5·3·2칸씩 여섯 나온다(KINDS). 지역 목록은 5칸 위젯에만 있다 — 칸이 높은 휴대폰에서는 3칸도 목록이 들어갈 만큼 높아 줄이 잘려 나왔다. 놓은 뒤 크기를 바꾸면 그래프도 따라 바뀐다 — 홈 화면이 4칸이든 5칸이든 알려 주는 실제 크기(dp)에 맞춰 나눈다(TideWidgetDay.room).
 *        낮으면 목록이 빠지고 이름 자리에 지역 단추가 나온다. 세로 2칸은 그래프를 위젯 전체에 깔고 날짜를 첫 줄의 ‹ › 로 하루씩 넘긴다
 *        (사용자 2026-12-28 13:29 「이것도 좋은것같아 2칸을 남긴다면 부분」). 앱이 위젯의 칸 수를 바꾸는 것은 안드로이드가 허락하지 않는다.
 * [테두리·바탕] res/drawable/tide_widget_bg.xml 한 곳에서만 정한다.
 *
 * [연계] → TideWidgetJob(특보·정조 받기) · TideWidgetStore(자료) · TideWidgetCurrent(정조·최강) · TideWidgetAlerts(특보) · TideWidgetDay(계산) · TideWidgetGraph(그림) · TideWidgetTable(글자형 그림) · TideWidgetListService(목록)
 *        ← AndroidManifest.xml receiver · TideWidgetPlugin/TideWidgetPickActivity.refresh
 */
public class TideWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "TideWidget";
    private static final String ACTION_SELECT = "com.seagnal.app.tidewidget.SELECT";
    private static final String ACTION_TICK = "com.seagnal.app.tidewidget.TICK";
    private static final String ACTION_NONE = "com.seagnal.app.tidewidget.NONE";   // 누를 것이 없는 곳 — 받아도 아무것도 하지 않는다
    private static final String ACTION_DAY = "com.seagnal.app.tidewidget.DAY";
    static final String EXTRA_POINT = "point", EXTRA_OPEN = "open", OPEN_PICK = "pick", OPEN_ALERT = "alert";
    private static final String EXTRA_DAY = "day";

    /** 지역 목록이 있는 종류(세로 5칸)인가 — 3칸·2칸으로 고른 위젯은 높아도 그래프만 키운다. @returns 목록을 넣을지 */
    private static boolean places(Context c, int id) {
        String kind = kind(c, id);
        return !kind.endsWith("Mid") && !kind.endsWith("Small");
    }
    /** 이 위젯의 종류(클래스 이름). 예: "com.seagnal.app.tidewidget.TideWidgetTextMid" */
    private static String kind(Context c, int id) {
        if (id < 0) return KINDS[-1 - id].getName();   // 앱 화면 안의 미리보기
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(c).getAppWidgetInfo(id);
        return info == null ? "" : info.provider.getClassName();
    }

    /** 세로 2칸 모양인가(그래프형은 그래프를 위젯 전체에 깐다) — 2칸으로 고른 위젯(크게 늘리면 3칸 모양), 또는 다른 종류를 2칸만큼 줄였을 때. */
    private static boolean full(Context c, int id, int height) {
        return height < (kind(c, id).endsWith("Small") ? 300 : 200);
    }

    /** 고를 수 있는 위젯 종류 — 그래프형과 글자형, 각각 세로 5·3·2칸. */
    static final Class<?>[] KINDS = {TideWidgetProvider.class, TideWidgetMid.class, TideWidgetSmall.class,
            TideWidgetText.class, TideWidgetTextMid.class, TideWidgetTextSmall.class};

    /** 지금 홈 화면에 놓인 조석 위젯 번호들(종류를 가리지 않는다). */
    static int[] ids(Context c) {
        List<Integer> all = new ArrayList<>();
        for (Class<?> k : KINDS) for (int id : AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, k))) all.add(id);
        int[] out = new int[all.size()];
        for (int i = 0; i < out.length; i++) out[i] = all.get(i);
        return out;
    }

    /**
     * 앱 화면 안에 띄운 미리보기를 다시 그리는 일. 화면이 떠 있는 동안만 있다(지금은 시험용 앱의 첫 화면만 쓴다).
     * 미리보기의 위젯 번호는 -1 부터 -6 까지 — KINDS 의 순서.
     */
    static volatile Runnable preview;

    /** 놓인 조석 위젯을 모두 다시 그리게 한다(앱·지도 창에서 부른다). 신호로 보내야 정조 예측도 그 길에서 받는다. */
    static void refresh(Context c) {
        Runnable p = preview;
        if (p != null) p.run();
        if (ids(c).length > 0) c.sendBroadcast(new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { drawAll(c); changed(c); }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { drawAll(c); changed(c); }

    @Override
    public void onDeleted(Context c, int[] ids) { for (int id : ids) TideWidgetStore.forget(c, id); changed(c); }

    /** 놓거나 지우거나 크기를 바꿨다고 위젯 통계(widgetstats/WidgetStatsReceiver)에 알린다. 받는 쪽이 없는 앱에서는 아무 일도 없다. */
    private static void changed(Context c) { c.sendBroadcast(new Intent("com.seagnal.app.WIDGET_CHANGED").setPackage(c.getPackageName())); }

    @Override
    public void onDisabled(Context c) {
        if (ids(c).length > 0) return;   // 다른 크기의 위젯이 남아 있다
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(tick(c));
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (ACTION_NONE.equals(i.getAction())) return;
        TideWidgetJob.request(c);   // 그리기보다 먼저 — 오래된 특보 자리에 물결 고리가 돌게
        if (ACTION_SELECT.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
            // 목록 안에서 누른 것은 모두 여기로 온다(안드로이드가 목록 하나에 신호 하나만 허락한다) — 창을 여는 것은 여기서 연다
            String open = i.getStringExtra(EXTRA_OPEN);
            if (open != null) { c.startActivity(open.equals(OPEN_PICK) ? pickIntent(c, id) : alertIntent(c, i.getIntExtra(EXTRA_POINT, 0))); return; }
            if (!i.hasExtra(EXTRA_POINT)) return;
            long now = System.currentTimeMillis();
            TideWidgetStore.select(c, id, i.getIntExtra(EXTRA_POINT, 0));
            TideWidgetStore.selectDay(c, id, TideWidgetStore.day(c, id, now), now);   // 보던 날짜는 그대로
            drawAll(c);
        } else if (ACTION_DAY.equals(i.getAction())) {
            TideWidgetStore.selectDay(c, i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0), i.getIntExtra(EXTRA_DAY, 0), System.currentTimeMillis());
            drawAll(c);
        } else if (ACTION_TICK.equals(i.getAction())) {
            drawAll(c);
        } else {
            super.onReceive(c, i);
        }
    }

    /** 그린 결과 — 화면, 지역 목록이 있나, 다음에 다시 그려야 할 때(밀리초). */
    static final class Drawn {
        final RemoteViews v; boolean list; int listHeight; long next = Long.MAX_VALUE;
        Drawn(RemoteViews v) { this.v = v; }
    }

    /** 갱신 예약은 위젯 모두가 하나를 함께 쓴다 → 늘 전부 그려 가장 이른 때로 잡는다. */
    static synchronized void drawAll(Context c) {
        Runnable p = preview;
        if (p != null) p.run();
        int[] ids = ids(c);
        if (ids.length == 0) return;
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        long now = System.currentTimeMillis(), at = TideWidgetDay.nextRefresh(now, null), giveUp = TideWidgetAlerts.giveUp(c, now);
        if (giveUp > 0) at = Math.min(at, giveUp + 1000);
        giveUp = TideWidgetCurrent.giveUp(c, now);
        if (giveUp > 0) at = Math.min(at, giveUp + 1000);
        for (int id : ids) {
            try {
                Bundle o = m.getAppWidgetOptions(id);
                // 세로 화면에서 위젯의 실제 크기 = 최소 너비 × 최대 높이(안드로이드가 알려 주는 값). 못 받으면 가장 작은 크기로 본다.
                Drawn w = draw(c, id, Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), 200),
                        Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT), 110), now);
                m.updateAppWidget(id, w.v);
                if (w.list) m.notifyAppWidgetViewDataChanged(id, R.id.tide_widget_list);
                at = Math.min(at, w.next);
            } catch (RuntimeException e) {
                Log.w(TAG, "위젯 " + id + " 그리기 실패", e);
            }
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, at, tick(c));
    }

    /** 위젯에 넘길 수 있는 그림 크기에 한도가 있어 화면이 아주 촘촘한 휴대폰도 3배까지만 그린다. */
    static float density(Context c) { return Math.min(c.getResources().getDisplayMetrics().density, 3f); }

    /** 위젯 글자 배율. @param text 글자형인가 */
    static float font(Context c, boolean text, int width) { return text ? TideWidgetTable.font(TideWidgetStore.font(c), width) : TideWidgetDay.font(TideWidgetStore.font(c), width); }

    /** 위젯 하나를 그린다. @param width,height 위젯 크기(dp) */
    static Drawn draw(Context c, int id, int width, int height, long now) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget);
        Drawn out = new Drawn(v);
        // 누를 것이 없는 곳(그래프·시각 칸·빈 곳)에는 「아무 일도 안 하는 누름」을 달아 둔다. 비워 두면 누름이 홈 화면 앱으로 넘어가고,
        // 삼성 홈 화면은 그때 앱을 연다(사용자 2026-12-28 19:19 「아직도 앱으로 들어가지는 문제가 있는데」)
        v.setOnClickPendingIntent(R.id.tide_widget_root, PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_NONE), FLAGS));
        show(v, R.id.tide_widget_loading, false);
        boolean text = kind(c, id).contains(".TideWidgetText");
        size(v, R.id.tide_widget_wait_text, 14 * font(c, text, width));
        v.setOnClickPendingIntent(R.id.tide_widget_add, activity(c, pickIntent(c, id)));

        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
        if (pts.isEmpty()) {
            message(v, "조석", "＋ 를 눌러 조석 지점을 추가해 주세요");
            return out;
        }
        int off = TideWidgetStore.day(c, id, now), min = off == 0 ? TideWidgetDay.minuteOfDay(now) : -1;   // 다른 날을 볼 때는 「지금」이 없다
        long date = now + off * 86400000L;
        TideWidgetStore.Point pt = pts.get(TideWidgetStore.index(c, id, pts));
        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, date);
        TideWidgetDay.Event next = t == null ? null : TideWidgetDay.next(t.events, min);
        if (next == null) {
            if (off == 0) v.setOnClickPendingIntent(R.id.tide_widget_message, openApp(c));   // 앱이 열리는 곳은 여기뿐이다
            message(v, pt.name, off > 0 ? "이 날의 조석표가 없습니다" : "오늘 조석표가 없습니다. 앱을 열면 새로 받습니다");
            return out;
        }
        out.next = off > 0 ? now + TideWidgetStore.BACK_MS + 1000 : TideWidgetDay.nextRefresh(now, next);
        TideWidgetCurrent.Marks marks = TideWidgetCurrent.marks(c, pt.id, date);
        float k = font(c, text, width), less = text ? TideWidgetTable.font(TideWidgetStore.font(c)) : 1, top = Math.min(k, 1.5f * less), seen = width / k;   // seen = 글자가 커진 만큼 좁아진 폭 — 무엇을 줄여 쓸지는 이것으로 정한다
        // 두 줄 날짜 띠는 1.2 배까지 44dp 에 들어간다. 그보다 크면 띠를 높인다(안드로이드 12 부터 된다 — 그 아래는 글자를 1.2 배에서 멈춘다)
        int tall = Build.VERSION.SDK_INT >= 31 ? Math.round(TideWidgetDay.NAV * Math.max(1, k / 1.2f)) : TideWidgetDay.NAV;
        if (Build.VERSION.SDK_INT >= 31) v.setViewLayoutHeight(R.id.tide_widget_week, tall, TypedValue.COMPLEX_UNIT_DIP);
        int slim = Build.VERSION.SDK_INT >= 31 ? TideWidgetDay.slim(width) : TideWidgetDay.NAV_SLIM;
        if (Build.VERSION.SDK_INT >= 31) v.setViewLayoutHeight(R.id.tide_widget_week_slim, slim, TypedValue.COMPLEX_UNIT_DIP);
        boolean flat = full(c, id, height), full = flat && !text;
        TideWidgetDay.Room room = text ? TideWidgetDay.textRoom(height, width, !flat, places(c, id), Math.round(19 * Math.max(1, k * .95f)), pts.size() - 1) : full ? new TideWidgetDay.Room(0, 0, height - TideWidgetGraph.HEAD, false, false) : TideWidgetDay.room(height, marks.any(), places(c, id), Math.round(19 * Math.max(1, k * .95f)), tall, slim);
        if (!text && room.graph < 62) marks = new TideWidgetCurrent.Marks();   // 아주 낮으면 그래프가 뭉개지지 않게 정조·최강을 뺀다
        out.list = room.list > 0;
        out.listHeight = room.list;
        boolean wide = seen >= 285, mid = seen >= 240;
        show(v, R.id.tide_widget_message, false);

        // 첫 줄. 특보는 늘 「지금」 것이라 다른 날을 볼 때는 숨긴다
        TideWidgetWarn.Result warn = off > 0 ? new TideWidgetWarn.Result() : TideWidgetAlerts.of(c, pt.id, now);
        float badge = 0;
        show(v, R.id.tide_widget_badge_wait, warn.checking);   // 받는 동안은 배지 자리에서 물결 고리가 돈다
        if (warn.checking) {
            badge = 36;
            v.setContentDescription(R.id.tide_widget_badge_wait, describe(warn));
            v.setOnClickPendingIntent(R.id.tide_widget_badge_wait, activity(c, alertIntent(c, pt.id)));
        }
        show(v, R.id.tide_widget_badge, warn.shown());
        if (warn.shown()) {
            Bitmap b = TideWidgetGraph.badges(warn, !mid, k, density(c));
            badge += b.getWidth() / density(c) + 4;
            v.setImageViewBitmap(R.id.tide_widget_badge, b);
            v.setContentDescription(R.id.tide_widget_badge, describe(warn));
            v.setOnClickPendingIntent(R.id.tide_widget_badge, activity(c, alertIntent(c, pt.id)));
        }
        show(v, R.id.tide_widget_today, off >= 7 && !full);   // 날짜 띠의 첫 장에는 「오늘」이 보인다
        v.setOnClickPendingIntent(R.id.tide_widget_today, day(c, id, 0));
        show(v, R.id.tide_widget_name, out.list && !text);
        show(v, R.id.tide_widget_chips, !out.list || text);
        boolean moon = !Double.isNaN(t.phase);   // 어느 크기·날짜든, 배지가 있어도 (사용자 2026-12-28 18:21 「월상이 … 누락되지 않도록」)
        float mul = mid || !(warn.checking || warn.shown()) ? 17 : 15;
        float left = width - 28 - 36 - badge - (moon ? 23 : 0) - (off >= 7 && !full ? 24 + 38 * k : 0) - 6 - TideWidgetDay.textWidth(t.mulddae, mul * top);   // 첫 줄에서 이름이 쓸 수 있는 폭
        v.setTextViewText(R.id.tide_widget_name, pt.name);
        size(v, R.id.tide_widget_name, 17 * TideWidgetDay.fit(pt.name, 17, left, top));
        int last = TideWidgetStore.lastDay(c, pt.id, now);
        if (full || text) head(c, v, id, pts, pt, off, last, now, left, top, full, big(width));
        else if (!out.list) chips(c, v, id, pts, pt, left, k);
        v.setTextViewText(R.id.tide_widget_mul, t.mulddae);
        size(v, R.id.tide_widget_mul, mul * top);
        size(v, R.id.tide_widget_today, 12.5f * k);
        show(v, R.id.tide_widget_moon, moon);
        if (moon) v.setImageViewBitmap(R.id.tide_widget_moon, TideWidgetGraph.moon(t.phase, 18, density(c)));

        show(v, R.id.tide_widget_week, room.nav > slim);
        show(v, R.id.tide_widget_week_slim, room.nav == slim);
        if (room.nav > 0) week(c, v, id, off, last, now, room.nav == slim, width, room.nav == slim ? Math.min(k, Math.max(1, width / 300f) * less) : Math.min(k, 1.2f * tall / TideWidgetDay.NAV));

        show(v, R.id.tide_widget_graph_full, full);
        show(v, R.id.tide_widget_graph, !full && !out.list);
        show(v, R.id.tide_widget_graph_top, out.list);
        int view = full ? R.id.tide_widget_graph_full : out.list ? R.id.tide_widget_graph_top : R.id.tide_widget_graph;
        boolean wait = TideWidgetCurrent.waiting(c, pt.id, now, off), fill = !text && !wait && off == 0 && TideWidgetCurrent.filling == pt.id;
        String why = !text ? "" : wait ? TideWidgetTable.WAIT : TideWidgetCurrent.why(c, pt.id, now, off);
        waiting(c, v, text, wait || fill, text ? TideWidgetTable.waitAt(Math.min(width - 28, 600), room.graph, !flat) : new float[]{ringX(t.events, fill ? min : 1440, Math.min(full ? width : width - 28, 600)) - (full ? 14 : 0), room.graph - 34},
                full ? 0 : 44 + room.nav, full ? height - room.graph : 0);
        v.setImageViewBitmap(view, text ? TideWidgetTable.day(t, marks, why, Math.min(width - 28, 600), room.graph, less, density(c), min, !flat) : TideWidgetGraph.day(t, pt, marks, Math.min(full ? width : width - 28, 600), full ? height : Math.min(room.graph, 500),
                Math.max(1, Math.min(TideWidgetDay.graphFont(TideWidgetStore.font(c), width), room.graph / (full ? 105f : out.list ? marks.any() ? 98f : 80f : marks.any() ? 118f : 100f))), density(c), date, min, next, full ? TideWidgetGraph.HEAD : 0));
        StringBuilder times = new StringBuilder(TideWidgetDay.dayOf(date, 0)[1] + "일");
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) times.append(e.high ? " 만조 " : " 간조 ").append(TideWidgetDay.clock(e.min));
        if (text) {   // 글자를 그림으로 넣었으니 소리로도 읽히게
            for (int s : marks.slack) if (min < 0 || s * 60 + 59 >= min) times.append(" 정조 ").append(s).append("시");
            for (double[] q : marks.peaks) if (min < 0 || (int) q[0] * 60 + 59 >= min) times.append(" 최강 ").append((int) q[0]).append("시 ").append(q[1]).append("m/s");
            times.append(' ').append(wait ? "정조·최강 불러오는 중" : why);
        }
        v.setContentDescription(view, times);

        show(v, R.id.tide_widget_key, room.key);
        v.setTextViewText(R.id.tide_widget_key_slack, styled("[◆] 정조" + (wide ? " 흐름이 가장 약한 때" : mid ? " 흐름 약한 때" : ""), 0xFF7FF0D8));
        v.setTextViewText(R.id.tide_widget_key_peak, styled("[»] 최강" + (wide ? " 가장 센 때" : mid ? " 센 때" : ""), 0xFFC39BFF));
        show(v, R.id.tide_widget_foot, room.foot);
        v.setTextViewText(R.id.tide_widget_flow, t.flow == TideWidgetStore.NONE ? ""
                : styled("조차 [" + t.flow + "%]" + (mid && !text ? " " + TideWidgetDay.flowWord(t.flow) : ""), 0xFFFFFFFF));
        v.setTextViewText(R.id.tide_widget_moon_time, text ? styled(t.sunrise == TideWidgetStore.NONE || t.sunset == TideWidgetStore.NONE ? ""
                : "일출 [" + TideWidgetDay.clock(t.sunrise) + "] 일몰 [" + TideWidgetDay.clock(t.sunset) + "]", 0xFFFFFFFF) : styled(
                (t.moonrise == TideWidgetStore.NONE ? "" : "월출 [" + TideWidgetDay.clock(t.moonrise) + "]")
                + (t.moonset == TideWidgetStore.NONE ? "" : " 월몰 [" + TideWidgetDay.clock(t.moonset) + "]"), 0xFFFFFFFF));

        for (int small : new int[]{R.id.tide_widget_key_slack, R.id.tide_widget_key_peak, R.id.tide_widget_flow, R.id.tide_widget_moon_time}) size(v, small, 12 * k);

        show(v, R.id.tide_widget_list, out.list);
        if (out.list) {
            v.setRemoteAdapter(R.id.tide_widget_list, new Intent(c, TideWidgetListService.class)
                    .setData(Uri.parse("tidewidget://list/" + id + "/" + width + "/" + room.list + "/" + text))
                    .putExtra(TideWidgetListService.EXTRA_TEXT, text)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(TideWidgetListService.EXTRA_WIDTH, width)
                    .putExtra(TideWidgetListService.EXTRA_HEIGHT, room.list));
            // 줄마다 다른 지역 번호를 끼워 넣어야 해서 바꿀 수 있는(MUTABLE) 것으로 만든다 — 받는 곳은 이 클래스로 못박혀 있다
            v.setPendingIntentTemplate(R.id.tide_widget_list, PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://row/" + id)),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)));
        }
        return out;
    }

    /** 그래프 안에서 고리가 돌 자리 — 만조 아래의 넓은 바다(간조 시각표가 덮지 않는 곳). 가운데에 가까운 만조를 고른다. @param before 이 시각(분) 앞에서만 @return 왼쪽에서부터의 폭(dp) */
    private static float ringX(List<TideWidgetDay.Event> events, int before, int width) {
        float x = before < 1440 ? before / 2f : 720, best = 1e9f;
        for (TideWidgetDay.Event e : TideWidgetDay.today(events)) if (e.high && e.min < before && Math.abs(e.min - 720) < best) { best = Math.abs(e.min - 720); x = e.min; }
        return Math.max(34, Math.min(width - 34, x / 1440 * width));
    }

    /**
     * 정조·최강을 받는 동안(지나간 시각을 채우는 동안에도) 그 자리에서 도는 물결 고리.
     * @param text 글자형인가 — 칸 가운데에 「정조·최강」과 함께, 그래프형은 고리만
     * @param at 그림 안의 {글자형은 왼쪽에 비울 폭 · 그래프형은 고리의 가운데, 고리의 가운데 높이}(dp) @param top 그림이 시작하는 높이(dp) @param head 그림 안에서 첫 줄이 덮는 높이(dp)
     */
    private static void waiting(Context c, RemoteViews v, boolean text, boolean on, float[] at, int top, int head) {
        show(v, R.id.tide_widget_wait, on);
        if (!on) return;
        float px = c.getResources().getDisplayMetrics().density, ring = c.getResources().getDimension(R.dimen.tide_widget_spin_slot);
        show(v, R.id.tide_widget_wait_text, text);
        v.setInt(R.id.tide_widget_wait, "setGravity", android.view.Gravity.TOP | (text ? android.view.Gravity.CENTER_HORIZONTAL : android.view.Gravity.LEFT));
        v.setViewPadding(R.id.tide_widget_wait, Math.round((14 + at[0]) * px - (text ? 0 : ring / 2)), Math.round((top + head + at[1]) * px - ring / 2), text ? Math.round(14 * px) : 0, 0);
    }

    /** 배지를 소리로 읽어 주는 글. 예: "풍랑주의보 강풍예비 자세히 보기" */
    static String describe(TideWidgetWarn.Result r) {
        StringBuilder b = new StringBuilder();
        for (TideWidgetWarn.Warn w : r.badges) b.append(w.name()).append(' ');
        return b.append(r.unknown.isEmpty() ? "" : r.unknown + (r.checking ? " 특보 확인 중 " : " 특보 확인 못 함 ")).append("자세히 보기").toString();
    }

    /** 낮은 위젯의 지역 단추. 폭에 들어가는 만큼 묶고, 남으면 고른 지역의 알약에 다음 지역 단추가 붙는다. @param width 단추들이 쓸 수 있는 폭(dp) @param k 글자 배율 */
    private static void chips(Context c, RemoteViews v, int id, List<TideWidgetStore.Point> pts, TideWidgetStore.Point on, float width, float k) {
        List<List<TideWidgetStore.Point>> groups = new ArrayList<>();
        int here = 0;
        float used = 0, room = pts.size() > 1 ? width - PILL : width;   // 알약 안 단추 자리를 먼저 뺀다
        for (TideWidgetStore.Point p : pts) {
            float w = 16 + TideWidgetDay.textWidth(p.name, (p == on ? NAME : 14) * k);
            if (groups.isEmpty() || used + w > room) { groups.add(new ArrayList<>()); used = 0; }
            groups.get(groups.size() - 1).add(p);
            used += w;
            if (p == on) here = groups.size() - 1;
        }
        v.removeAllViews(R.id.tide_widget_chips);
        for (TideWidgetStore.Point p : groups.get(here)) {
            float base = p == on ? NAME : 14, size = base * TideWidgetDay.fit(p.name, base, room - 16, k);
            if (p == on) pill(c, v, id, pts, on, size, false, groups.size() > 1); else chip(c, v, id, p.name, p.id, size);
        }
    }
    private static final int NAME = 18;   // 고른 지역 이름의 글자 크기 (사용자 2026-12-29 12:20 「지역명 텍스트가 좀더커야하는데」)
    private static final int PILL = 36;   // 알약이 이름만 있는 단추보다 넓은 만큼
    /** 고른 지역 이름과 「다음 지역」 단추를 한 알약으로 — 어디를 눌러도 다음 지역으로 간다. @param tight 자리가 모자라면 8dp 좁게 @param next 넘길 지역이 있나 — 없으면 이름만 */
    private static void pill(Context c, RemoteViews v, int id, List<TideWidgetStore.Point> pts, TideWidgetStore.Point on, float size, boolean tight, boolean next) {
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_pill);
        b.setTextViewText(R.id.tide_widget_pill_name, on.name);
        size(b, R.id.tide_widget_pill_name, Math.min(28, size));   // 28 = 36dp 알약에 위아래가 잘리지 않는 가장 큰 글자
        b.setViewPadding(R.id.tide_widget_pill_name, px(c, tight ? 7 : 12), 0, px(c, !next ? 12 : tight ? 4 : 7), 0);
        show(b, R.id.tide_widget_pill_next, next);
        b.setContentDescription(R.id.tide_widget_pill, next ? on.name + ", 다음 지역 보기" : on.name);
        b.setOnClickPendingIntent(R.id.tide_widget_pill, select(c, id, next ? pts.get((pts.indexOf(on) + 1) % pts.size()).id : on.id));
        v.addView(R.id.tide_widget_chips, b);
    }

    /**
     * 그래프형 세로 2칸의 첫 줄 — 지역 알약 · ‹ 오늘 ›. 날짜 띠가 없어 날짜는 하루씩 넘긴다. 글자형은 날짜 띠가 있어 알약만 쓴다(turns = false).
     * 폭이 모자라면 요일을 빼고 글자를 조금 줄인다. 그래도 모자란 아주 좁은 위젯에서는 날짜 넘기기를 뺀다. @param left 쓸 수 있는 폭(dp) @param last 조석표가 있는 마지막 날 @param big 넓은 위젯에서 단추를 키우는 배율
     */
    private static void head(Context c, RemoteViews v, int id, List<TideWidgetStore.Point> pts, TideWidgetStore.Point on, int off, int last, long now, float left, float k, boolean turns, float big) {
        int[] at = TideWidgetDay.dayOf(now, off);
        String day = off == 0 ? "오늘" : at[1] + "일", full = off == 0 ? day : day + " " + "일월화수목금토".charAt(at[0]);
        boolean many = pts.size() > 1;
        float date = 13 * Math.min(k, 1.2f), room = left - 16 - (many ? PILL : 0), name = TideWidgetDay.textWidth(on.name, NAME * k);
        float dates = 2 * ARROW + 16;   // 날짜 글자를 뺀 나머지 폭
        if (room - dates - TideWidgetDay.textWidth(full, date) >= name) day = full;   // 요일은 자리가 남을 때만
        if (room - dates - TideWidgetDay.textWidth(day, date) < name) { date = 12; dates -= 6; }
        boolean tight = turns && date == 12, days = turns && room + (many && tight ? 8 : 0) - dates - TideWidgetDay.textWidth(day, date) >= TideWidgetDay.textWidth(on.name, 11);
        if (days) room -= dates + TideWidgetDay.textWidth(day, date) - (many && tight ? 8 : 0);
        v.removeAllViews(R.id.tide_widget_chips);
        float size = Math.max(11, Math.min(NAME * k, NAME * k * room / name));
        pill(c, v, id, pts, on, size, days && tight, many);
        // 날짜 단추는 남는 폭만큼 키우고 알약과 띄운다 (사용자 2026-12-28 21:28 「버튼이 너무 작은것 같아서 좀더 영역을 크게」)
        float spare = Math.max(0, room - name), gap = many ? Math.min(14, spare * .2f) : 0, wide = ARROW + Math.min(44 * big - ARROW, (spare - gap) / 2);
        if (!days) return;
        if (gap > 0) {
            RemoteViews s = new RemoteViews(c.getPackageName(), R.layout.tide_widget_chip);
            s.setViewPadding(R.id.tide_widget_chip, px(c, gap), 0, 0, 0);
            v.addView(R.id.tide_widget_chips, s);
        }
        turn(c, v, id, "‹", off > 0, off - 1, "전날", wide, big);
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_chip);
        b.setTextViewText(R.id.tide_widget_chip, styled("[" + day + "]", off == 0 ? 0xFF161B2E : 0xFFFFFFFF));
        size(b, R.id.tide_widget_chip, date);
        if (off == 0) b.setInt(R.id.tide_widget_chip, "setBackgroundResource", R.drawable.tide_widget_on);
        else b.setOnClickPendingIntent(R.id.tide_widget_chip, day(c, id, 0));   // 날짜를 누르면 오늘로
        pad(c, b, tight ? 5 : 8);
        v.addView(R.id.tide_widget_chips, b);
        turn(c, v, id, "›", off < last, off + 1, "다음 날", wide, big);
    }
    private static final int ARROW = 22;   // 하루씩 넘기는 화살표 하나의 가장 좁은 폭
    /** 넓은(화면이 촘촘한) 위젯에서 단추를 키우는 배율. 예: big(330) → 1 / big(505) → 1.36 */
    private static float big(int width) { return Math.max(1, Math.min(1.4f, width / 370f)); }
    /** ‹ › 단추의 글자 크기·바탕·폭. @param wide 단추 폭(dp) @param can 누를 수 있나 — 없으면 바탕 없이 */
    private static void button(Context c, RemoteViews b, int view, float wide, float big, boolean can) {
        size(b, view, 22 * big);
        if (can) b.setInt(view, "setBackgroundResource", R.drawable.tide_widget_btn_slim);
        int px = px(c, (wide - 8 * big) / 2);   // 8 = 22dp 화살표 글자의 폭
        b.setViewPadding(view, px, 0, px, px(c, 5));
    }
    private static void turn(Context c, RemoteViews v, int id, String text, boolean can, int off, String say, float wide, float big) {
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_arrow);
        b.setTextViewText(R.id.tide_widget_arrow, styled("[" + text + "]", can ? 0xFFFFFFFF : 0x40FFFFFF));
        button(c, b, R.id.tide_widget_arrow, wide, big, can);
        if (can) {
            b.setContentDescription(R.id.tide_widget_arrow, say);
            b.setOnClickPendingIntent(R.id.tide_widget_arrow, day(c, id, off));
        }
        v.addView(R.id.tide_widget_chips, b);
    }
    private static void chip(Context c, RemoteViews v, int id, String text, int point, float size) {
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_chip);
        b.setTextViewText(R.id.tide_widget_chip, text);
        size(b, R.id.tide_widget_chip, size);
        b.setOnClickPendingIntent(R.id.tide_widget_chip, select(c, id, point));
        v.addView(R.id.tide_widget_chips, b);
    }
    private static void pad(Context c, RemoteViews chip, int dp) {
        chip.setViewPadding(R.id.tide_widget_chip, px(c, dp), 0, px(c, dp), 0);
    }
    private static int px(Context c, float dp) { return Math.round(dp * c.getResources().getDisplayMetrics().density); }

    /** 일주일 날짜 띠. ‹ › 는 일주일씩. 조석표가 있는 날까지만 나온다. @param slim 낮은 위젯 — 요일과 날짜를 한 줄에 @param width 위젯 폭(dp) */
    private static void week(Context c, RemoteViews v, int id, int off, int last, long now, boolean slim, int width, float k) {
        int row = slim ? R.id.tide_widget_week_slim : R.id.tide_widget_week, first = off / 7 * 7;
        float px = c.getResources().getDisplayMetrics().density;
        v.removeAllViews(row);
        if (first > 0) arrow(c, v, row, id, "‹", first - 7, "앞 일주일", width);   // 넘길 것이 없는 쪽은 자리를 비우지 않고 날짜에 준다
        for (int d = first; d < first + 7; d++) {
            int[] at = TideWidgetDay.dayOf(now, d);
            String day = d == 0 ? "오늘" : String.valueOf("일월화수목금토".charAt(at[0]));
            boolean on = d == off;
            SpannableStringBuilder s = new SpannableStringBuilder(d > last ? "" : slim && width < 290 ? "" : day + (!slim ? "\n" : d == 0 ? "" : " "));
            s.setSpan(new AbsoluteSizeSpan(Math.round((!slim ? 11 : d == 0 ? 9 : 10) * k * px), false), 0, s.length(), Spanned.SPAN_INCLUSIVE_EXCLUSIVE);
            s.setSpan(new ForegroundColorSpan(on ? 0xFF161B2E : at[0] == 0 ? 0xFFFF9A9A : at[0] == 6 ? 0xFF8FBCFF : 0xFFB9C3DD), 0, s.length(), Spanned.SPAN_INCLUSIVE_EXCLUSIVE);
            int n = s.length();
            if (d <= last) s.append(String.valueOf(at[1]));
            s.setSpan(new StyleSpan(Typeface.BOLD), n, s.length(), Spanned.SPAN_INCLUSIVE_EXCLUSIVE);
            s.setSpan(new ForegroundColorSpan(on ? 0xFF161B2E : 0xFFFFFFFF), n, s.length(), Spanned.SPAN_INCLUSIVE_EXCLUSIVE);
            s.setSpan(new AbsoluteSizeSpan(Math.round((slim ? 13 : 15) * k * px), false), n, s.length(), Spanned.SPAN_INCLUSIVE_EXCLUSIVE);
            cell(c, v, row, id, s, d <= last ? d : -1, on);
        }
        if (first + 7 <= last) arrow(c, v, row, id, "›", first + 7, "다음 일주일", width);
    }
    private static void cell(Context c, RemoteViews v, int row, int id, CharSequence text, int off, boolean on) {
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_day);
        b.setTextViewText(R.id.tide_widget_day, text);
        if (on) b.setInt(R.id.tide_widget_day, "setBackgroundResource", R.drawable.tide_widget_on);
        if (off >= 0 && text.length() > 0) b.setOnClickPendingIntent(R.id.tide_widget_day, day(c, id, off));
        v.addView(row, b);
    }

    private static void arrow(Context c, RemoteViews v, int row, int id, String text, int off, String say, int width) {
        RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_arrow);
        b.setTextViewText(R.id.tide_widget_arrow, text);
        b.setContentDescription(R.id.tide_widget_arrow, say);
        button(c, b, R.id.tide_widget_arrow, 34 * Math.max(1, Math.min(1.55f, width / 330f)), big(width), true);
        b.setOnClickPendingIntent(R.id.tide_widget_arrow, day(c, id, off));
        v.addView(row, b);
    }

    /** 대괄호 안만 굵게·색을 넣는다. 예: styled("조차 [88%] 사리 쪽", 흰색) */
    private static CharSequence styled(String s, int color) {
        SpannableStringBuilder b = new SpannableStringBuilder(s);
        for (int i; (i = b.toString().indexOf('[')) >= 0; ) {
            int e = b.toString().indexOf(']') - 1;
            b.delete(i, i + 1).delete(e, e + 1);
            b.setSpan(new StyleSpan(Typeface.BOLD), i, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            b.setSpan(new ForegroundColorSpan(color), i, e, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        return b;
    }

    static void size(RemoteViews v, int view, float dp) { v.setTextViewTextSize(view, TypedValue.COMPLEX_UNIT_DIP, dp); }
    private static void show(RemoteViews v, int view, boolean on) { v.setViewVisibility(view, on ? View.VISIBLE : View.GONE); }

    /** 조석표 대신 안내 글만 보여 준다. */
    private static void message(RemoteViews v, String name, String text) {
        v.setTextViewText(R.id.tide_widget_name, name);
        v.setTextViewText(R.id.tide_widget_mul, "");
        v.setTextViewText(R.id.tide_widget_message, text);
        show(v, R.id.tide_widget_message, true);
        for (int ring : new int[]{R.id.tide_widget_loading, R.id.tide_widget_wait, R.id.tide_widget_badge_wait}) show(v, ring, false);
        show(v, R.id.tide_widget_name, true);
        for (int part : new int[]{R.id.tide_widget_graph_full, R.id.tide_widget_chips, R.id.tide_widget_today, R.id.tide_widget_badge, R.id.tide_widget_moon, R.id.tide_widget_week,
                R.id.tide_widget_week_slim, R.id.tide_widget_graph, R.id.tide_widget_graph_top, R.id.tide_widget_key, R.id.tide_widget_foot, R.id.tide_widget_list}) show(v, part, false);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK), FLAGS);
    }
    private static Intent selectIntent(Context c, int id) {
        return new Intent(c, TideWidgetProvider.class).setAction(ACTION_SELECT).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
    }
    /** 누르는 곳마다 주소(data)를 다르게 준다 — 같으면 안드로이드가 하나로 보고 마지막 것만 남긴다. */
    private static PendingIntent select(Context c, int id, int point) {
        return PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://go/" + id + "/" + point)).putExtra(EXTRA_POINT, point), FLAGS);
    }
    private static PendingIntent day(Context c, int id, int off) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_DAY).setData(Uri.parse("tidewidget://day/" + id + "/" + off))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(EXTRA_DAY, off), FLAGS);
    }
    private static Intent pickIntent(Context c, int id) {
        return new Intent(c, TideWidgetPickActivity.class).setData(Uri.parse("tidewidget://pick/" + id))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }
    private static Intent alertIntent(Context c, int point) {
        return new Intent(c, TideWidgetAlertActivity.class).setData(Uri.parse("tidewidget://alert/" + point)).putExtra(EXTRA_POINT, point)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }
    private static PendingIntent activity(Context c, Intent i) { return PendingIntent.getActivity(c, 0, i, FLAGS); }
    private static PendingIntent openApp(Context c) { return activity(c, c.getPackageManager().getLaunchIntentForPackage(c.getPackageName())); }
}
