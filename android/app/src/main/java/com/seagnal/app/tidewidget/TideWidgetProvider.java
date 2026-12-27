package com.seagnal.app.tidewidget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.Log;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.seagnal.app.R;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 홈 화면 조석 위젯 — 위에는 고른 지역 하나를 크게(물때·달 모양·다음 만조/간조·낮밤 곡선·정조·최강), 아래에는 나머지 즐겨찾기 목록.
 *
 * [누르면] 목록의 줄 = 그 지역을 크게(앱을 열지 않는다) · 「3/5 ›」 = 다음 지역(위젯이 낮아 목록이 없을 때만) ·
 *          ＋ = 지도만 있는 창(TideWidgetPickActivity) · 나머지 = 앱 열기
 * [다시 그리는 때] 앱·지도 창이 자료를 넘겨줄 때 · 크기를 바꿀 때 · 30분마다(tide_widget_info.xml) ·
 *                  다음 만조/간조가 지난 뒤·자정·15분마다(알람 — 휴대폰을 깨우지 않고, 몇 분 늦을 수 있다)
 * [크기] 칸 수를 고르지 않는다. 홈 화면이 4칸이든 5칸이든 알려 주는 실제 크기(dp)와 즐겨찾기 수에 맞춰 나눈다(TideWidgetDay.room).
 *        앱이 위젯의 칸 수를 바꾸는 것은 안드로이드가 허락하지 않는다.
 * [테두리·바탕] res/drawable/tide_widget_bg.xml 한 곳에서만 정한다.
 *
 * [연계] → TideWidgetStore(자료) · TideWidgetCurrent(정조·최강) · TideWidgetDay(계산) · TideWidgetGraph(그림) · TideWidgetListService(목록)
 *        ← AndroidManifest.xml receiver · TideWidgetPlugin/TideWidgetPickActivity.refresh
 */
public class TideWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "TideWidget";
    private static final String ACTION_SELECT = "com.seagnal.app.tidewidget.SELECT";
    private static final String ACTION_TICK = "com.seagnal.app.tidewidget.TICK";
    static final String EXTRA_POINT = "point";
    private static final AtomicBoolean FETCHING = new AtomicBoolean();

    /** 지금 홈 화면에 놓인 조석 위젯 번호들. */
    static int[] ids(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, TideWidgetProvider.class));
    }

    /** 놓인 조석 위젯을 모두 다시 그리게 한다(앱·지도 창에서 부른다). 신호로 보내야 정조 예측도 그 길에서 받는다. */
    static void refresh(Context c) {
        if (ids(c).length > 0) c.sendBroadcast(new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { drawAll(c); }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { drawAll(c); }

    @Override
    public void onDeleted(Context c, int[] ids) { for (int id : ids) TideWidgetStore.forget(c, id); }

    @Override
    public void onDisabled(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(tick(c));
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (ACTION_SELECT.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID || !i.hasExtra(EXTRA_POINT)) return;
            TideWidgetStore.select(c, id, i.getIntExtra(EXTRA_POINT, 0));
            drawAll(c);
        } else if (ACTION_TICK.equals(i.getAction())) {
            drawAll(c);
        } else {
            super.onReceive(c, i);
        }
        fetchCurrent(c);
    }

    /** 크게 나온 지역의 정조·최강 예측이 오래됐으면 받아서 다시 그린다. 먼저 그리고 나중에 받으므로 통신이 느려도 위젯은 바로 바뀐다. */
    private void fetchCurrent(Context context) {
        Context c = context.getApplicationContext();
        long now = System.currentTimeMillis();
        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c), need = new ArrayList<>();
        if (pts.isEmpty()) return;
        for (int id : ids(c)) {
            TideWidgetStore.Point pt = pts.get(TideWidgetStore.index(c, id, pts));
            if (!need.contains(pt) && TideWidgetCurrent.stale(c, pt.id, now)) need.add(pt);
        }
        if (need.isEmpty() || !FETCHING.compareAndSet(false, true)) return;
        PendingResult done = goAsync();
        new Thread(() -> {
            boolean got = false;
            try {
                // 신호 하나에 한 곳만 받는다(10초 제한). 위젯이 여럿이면 새로 그리라는 신호가 다음 곳을 받는다
                got = TideWidgetCurrent.fetch(c, need.get(0), now);
            } finally {
                FETCHING.set(false);
                if (got) refresh(c);
                done.finish();
            }
        }).start();
    }

    /** 그린 결과 — 화면, 지역 목록이 있나, 다음에 다시 그려야 할 때(밀리초). */
    static final class Drawn {
        final RemoteViews v; boolean list; long next = Long.MAX_VALUE;
        Drawn(RemoteViews v) { this.v = v; }
    }

    /** 갱신 예약은 위젯 모두가 하나를 함께 쓴다 → 늘 전부 그려 가장 이른 때로 잡는다. */
    private static void drawAll(Context c) {
        int[] ids = ids(c);
        if (ids.length == 0) return;
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        long now = System.currentTimeMillis(), at = TideWidgetDay.nextRefresh(now, null);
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

    /** 위젯 하나를 그린다. @param width,height 위젯 크기(dp) */
    static Drawn draw(Context c, int id, int width, int height, long now) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget);
        Drawn out = new Drawn(v);
        v.setOnClickPendingIntent(R.id.tide_widget_root, openApp(c));
        v.setOnClickPendingIntent(R.id.tide_widget_add, openPick(c, id));

        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
        if (pts.isEmpty()) {
            message(v, "조석", "＋ 를 눌러 조석 지점을 추가해 주세요");
            return out;
        }
        int n = TideWidgetStore.index(c, id, pts), min = TideWidgetDay.minuteOfDay(now);
        TideWidgetStore.Point pt = pts.get(n);
        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, now);
        TideWidgetDay.Event next = t == null ? null : TideWidgetDay.next(t.events, min);
        TideWidgetCurrent.Marks marks = TideWidgetCurrent.marks(c, pt.id, now);
        TideWidgetDay.Room room = TideWidgetDay.room(height, pts.size() - 1, marks.any());
        out.list = next != null && room.list > 0;

        // 목록이 없으면 위의 단추로 다음 지역에 간다
        show(v, R.id.tide_widget_next, pts.size() > 1 && !out.list);
        v.setTextViewText(R.id.tide_widget_next, (n + 1) + "/" + pts.size() + " ›");
        v.setOnClickPendingIntent(R.id.tide_widget_next, select(c, id, pts.get((n + 1) % pts.size()).id));
        if (next == null) {
            message(v, pt.name, "오늘 조석표가 없습니다. 앱을 열면 새로 받습니다");
            return out;
        }
        out.next = TideWidgetDay.nextRefresh(now, next);

        boolean wide = width >= 290;
        show(v, R.id.tide_widget_message, false);
        show(v, R.id.tide_widget_next_row, true);
        show(v, R.id.tide_widget_date, width >= 250);
        show(v, R.id.tide_widget_next_level, width >= 220);
        v.setTextViewText(R.id.tide_widget_name, pt.name);
        v.setTextViewText(R.id.tide_widget_mul, t.mulddae);
        boolean moon = !Double.isNaN(t.phase) && width >= 230;   // 더 좁으면 지역 이름이 「…」만 남는다
        show(v, R.id.tide_widget_moon, moon);
        if (moon) v.setImageViewBitmap(R.id.tide_widget_moon, TideWidgetGraph.moon(t.phase, 18, density(c)));
        v.setTextViewText(R.id.tide_widget_next_label, (next.min >= TideWidgetDay.DAY ? "내일 " : "다음 ") + (next.high ? "만조" : "간조"));
        v.setTextViewText(R.id.tide_widget_next_time, TideWidgetDay.clock(next.min));
        v.setTextViewText(R.id.tide_widget_next_level, next.level + "cm");
        v.setTextViewText(R.id.tide_widget_date, TideWidgetDay.dateLabel(now));

        int wDp = width - 28;   // 좌우 여백
        StringBuilder times = new StringBuilder();
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) {
            if (times.length() > 0) times.append("  ");
            times.append(e.high ? "만 " : "간 ").append(TideWidgetDay.clock(e.min));
        }
        show(v, R.id.tide_widget_times, room.graph == 0);
        show(v, R.id.tide_widget_graph, room.graph > 0 && !out.list);
        show(v, R.id.tide_widget_graph_top, out.list);
        if (room.graph > 0) {
            int view = out.list ? R.id.tide_widget_graph_top : R.id.tide_widget_graph;
            v.setImageViewBitmap(view, TideWidgetGraph.day(t, marks, Math.min(wDp, 600), Math.min(room.graph, 500), density(c), min));
            v.setContentDescription(view, "오늘 " + times);
        } else {
            v.setTextViewText(R.id.tide_widget_times, times);
            // 하루 네 번이면 12dp 글자로 약 191dp — 좁으면 글자를 줄여 마지막 시각이 소리 없이 빠지지 않게 한다
            v.setTextViewTextSize(R.id.tide_widget_times, TypedValue.COMPLEX_UNIT_DIP, Math.min(12f, 12f * wDp / 205f));
        }

        show(v, R.id.tide_widget_key, room.key);
        v.setTextViewText(R.id.tide_widget_key_slack, styled("[◆] 정조" + (wide ? " 흐름이 가장 약한 때" : ""), 0xFF7FF0D8));
        v.setTextViewText(R.id.tide_widget_key_peak, styled("[»] 최강" + (wide ? " 가장 센 때" : ""), 0xFFC39BFF));
        show(v, R.id.tide_widget_foot, room.foot);
        v.setTextViewText(R.id.tide_widget_flow, t.flow == TideWidgetStore.NONE ? ""
                : styled("조차 [" + t.flow + "%]" + (wide ? " " + TideWidgetDay.flowWord(t.flow) : ""), 0xFFFFFFFF));
        v.setTextViewText(R.id.tide_widget_moon_time, styled(
                (t.moonrise == TideWidgetStore.NONE ? "" : "월출 [" + TideWidgetDay.clock(t.moonrise) + "]")
                + (t.moonset == TideWidgetStore.NONE ? "" : " 월몰 [" + TideWidgetDay.clock(t.moonset) + "]"), 0xFFFFFFFF));

        show(v, R.id.tide_widget_list, out.list);
        if (out.list) {
            v.setRemoteAdapter(R.id.tide_widget_list, new Intent(c, TideWidgetListService.class)
                    .setData(Uri.parse("tidewidget://list/" + id + "/" + wide))
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(TideWidgetListService.EXTRA_WIDE, wide));
            // 줄마다 다른 지역 번호를 끼워 넣어야 해서 바꿀 수 있는(MUTABLE) 것으로 만든다 — 받는 곳은 이 클래스로 못박혀 있다
            v.setPendingIntentTemplate(R.id.tide_widget_list, PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://row/" + id)),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)));
        }
        return out;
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

    private static void show(RemoteViews v, int view, boolean on) { v.setViewVisibility(view, on ? View.VISIBLE : View.GONE); }

    /** 조석표 대신 안내 글만 보여 준다. */
    private static void message(RemoteViews v, String name, String text) {
        v.setTextViewText(R.id.tide_widget_name, name);
        v.setTextViewText(R.id.tide_widget_mul, "");
        v.setTextViewText(R.id.tide_widget_message, text);
        show(v, R.id.tide_widget_message, true);
        for (int part : new int[]{R.id.tide_widget_moon, R.id.tide_widget_next_row, R.id.tide_widget_times, R.id.tide_widget_graph,
                R.id.tide_widget_graph_top, R.id.tide_widget_key, R.id.tide_widget_foot, R.id.tide_widget_list}) show(v, part, false);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK), FLAGS);
    }
    private static Intent selectIntent(Context c, int id) {
        return new Intent(c, TideWidgetProvider.class).setAction(ACTION_SELECT).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
    }
    /** 위젯마다 주소(data)를 다르게 준다 — 같으면 안드로이드가 하나로 보고 마지막 것만 남긴다. */
    private static PendingIntent select(Context c, int id, int point) {
        return PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://next/" + id)).putExtra(EXTRA_POINT, point), FLAGS);
    }
    private static PendingIntent openPick(Context c, int id) {
        Intent i = new Intent(c, TideWidgetPickActivity.class).setData(Uri.parse("tidewidget://pick/" + id))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(c, 0, i, FLAGS);
    }
    private static PendingIntent openApp(Context c) {
        return PendingIntent.getActivity(c, 0, c.getPackageManager().getLaunchIntentForPackage(c.getPackageName()), FLAGS);
    }
}
