package com.seagnal.app.tidewidget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.seagnal.app.R;

import java.util.List;

/**
 * 홈 화면 조석 위젯 — 즐겨찾기한 조석 지점의 물때·다음 만조/간조·오늘 물 높이 곡선.
 *
 * [누르면] ‹ › = 즐겨찾기 지점 넘기기(앱을 열지 않는다) · ＋ = 지도만 있는 창(TideWidgetPickActivity) · 나머지 = 앱 열기
 * [다시 그리는 때] 앱·지도 창이 자료를 넘겨줄 때 · 크기를 바꿀 때 · 30분마다(tide_widget_info.xml) ·
 *                  다음 만조/간조가 지난 뒤·자정·15분마다(알람 — 휴대폰을 깨우지 않고, 몇 분 늦을 수 있다)
 * [크기] 칸 수를 고르지 않는다. 홈 화면이 4칸이든 5칸이든 알려 주는 실제 크기(dp)에 맞춰 그린다.
 * [테두리·바탕] res/drawable/tide_widget_bg.xml 한 곳에서만 정한다.
 *
 * [연계] → TideWidgetStore(자료) · TideWidgetDay(계산) · TideWidgetGraph(곡선)
 *        ← AndroidManifest.xml receiver · TideWidgetPlugin/TideWidgetPickActivity.refresh
 */
public class TideWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "TideWidget";
    private static final String ACTION_STEP = "com.seagnal.app.tidewidget.STEP";
    private static final String ACTION_TICK = "com.seagnal.app.tidewidget.TICK";
    private static final String EXTRA_STEP = "step";

    /** 지금 홈 화면에 놓인 조석 위젯 번호들. */
    static int[] ids(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, TideWidgetProvider.class));
    }

    /** 놓인 조석 위젯을 모두 다시 그린다. */
    static void refresh(Context c) {
        int[] ids = ids(c);
        if (ids.length > 0) drawAll(c, ids);   // 갱신 예약은 위젯 모두가 하나를 함께 쓴다 → 늘 전부 그려 가장 이른 때로 잡는다
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { refresh(c); }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { refresh(c); }

    @Override
    public void onDeleted(Context c, int[] ids) { for (int id : ids) TideWidgetStore.forget(c, id); }

    @Override
    public void onDisabled(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(tick(c));
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (ACTION_TICK.equals(i.getAction())) { refresh(c); return; }
        if (ACTION_STEP.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID || pts.isEmpty()) return;
            int n = Math.floorMod(TideWidgetStore.index(c, id, pts) + i.getIntExtra(EXTRA_STEP, 1), pts.size());
            TideWidgetStore.select(c, id, pts.get(n).id);
            refresh(c);
            return;
        }
        super.onReceive(c, i);
    }

    private static void drawAll(Context c, int[] ids) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        long now = System.currentTimeMillis(), at = TideWidgetDay.nextRefresh(now, null);
        for (int id : ids) {
            try {
                at = Math.min(at, draw(c, m, id, now));
            } catch (RuntimeException e) {
                Log.w(TAG, "위젯 " + id + " 그리기 실패", e);
            }
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, at, tick(c));
    }

    /** 위젯 하나를 그린다. @return 다음에 다시 그려야 할 때(밀리초) */
    private static long draw(Context c, AppWidgetManager m, int id, long now) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget);
        v.setOnClickPendingIntent(R.id.tide_widget_root, openApp(c));
        v.setOnClickPendingIntent(R.id.tide_widget_add, openPick(c, id));
        v.setOnClickPendingIntent(R.id.tide_widget_prev, step(c, id, -1));
        v.setOnClickPendingIntent(R.id.tide_widget_next, step(c, id, 1));

        // 세로 화면에서 위젯의 실제 크기 = 최소 너비 × 최대 높이(안드로이드가 알려 주는 값). 못 받으면 가장 작은 크기로 본다.
        Bundle o = m.getAppWidgetOptions(id);
        int width = Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), 200);
        int height = Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT), 110);

        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
        boolean many = pts.size() > 1, roomy = width >= 300;   // 좁으면 ‹ 와 「1/2」를 빼 이름 자리를 남긴다(› 만으로 한 바퀴 돈다)
        show(v, R.id.tide_widget_prev, many && roomy);
        show(v, R.id.tide_widget_count, many && roomy);
        show(v, R.id.tide_widget_next, many);
        show(v, R.id.tide_widget_date, width >= 250);
        show(v, R.id.tide_widget_next_level, width >= 220);
        if (pts.isEmpty()) {
            v.setTextViewText(R.id.tide_widget_name, "조석");
            message(v, "＋ 를 눌러 조석 지점을 추가해 주세요");
            m.updateAppWidget(id, v);
            return Long.MAX_VALUE;
        }
        int n = TideWidgetStore.index(c, id, pts);
        TideWidgetStore.Point pt = pts.get(n);
        v.setTextViewText(R.id.tide_widget_name, pt.name);
        v.setTextViewText(R.id.tide_widget_count, (n + 1) + "/" + pts.size());

        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, now);
        TideWidgetDay.Event next = t == null ? null : TideWidgetDay.next(t.events, TideWidgetDay.minuteOfDay(now));
        if (next == null) {
            message(v, "오늘 조석표가 없습니다. 앱을 열면 새로 받습니다");
            m.updateAppWidget(id, v);
            return Long.MAX_VALUE;
        }
        v.setViewVisibility(R.id.tide_widget_message, View.GONE);
        v.setViewVisibility(R.id.tide_widget_next_row, View.VISIBLE);
        v.setTextViewText(R.id.tide_widget_mul, t.mulddae);
        v.setTextViewText(R.id.tide_widget_next_label, (next.min >= TideWidgetDay.DAY ? "내일 " : "다음 ") + (next.high ? "만조" : "간조"));
        v.setTextViewText(R.id.tide_widget_next_time, TideWidgetDay.clock(next.min));
        v.setTextViewText(R.id.tide_widget_next_level, next.level + "cm");
        v.setTextViewText(R.id.tide_widget_date, TideWidgetDay.dateLabel(now));

        int wDp = width - 28, hDp = height - 84;   // 좌우 여백 · 위 두 줄과 여백
        boolean graph = hDp >= 48;   // 이보다 낮으면 곡선이 뭉개진다 — 대신 오늘 시각을 글자 한 줄로
        v.setViewVisibility(R.id.tide_widget_graph, graph ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.tide_widget_times, graph ? View.GONE : View.VISIBLE);
        StringBuilder times = new StringBuilder();
        for (TideWidgetDay.Event e : TideWidgetDay.today(t.events)) {
            if (times.length() > 0) times.append("  ");
            times.append(e.high ? "만 " : "간 ").append(TideWidgetDay.clock(e.min));
        }
        if (graph) {
            float dp = Math.min(c.getResources().getDisplayMetrics().density, 3f);   // 위젯에 넘길 수 있는 그림 크기에 한도가 있다
            v.setImageViewBitmap(R.id.tide_widget_graph, TideWidgetGraph.draw(t.events,
                    Math.round(Math.min(wDp, 600) * dp), Math.round(Math.min(hDp, 220) * dp), dp, TideWidgetDay.minuteOfDay(now)));
            v.setContentDescription(R.id.tide_widget_graph, "오늘 " + times);
        } else {
            v.setTextViewText(R.id.tide_widget_times, times);
            // 하루 네 번이면 12dp 글자로 약 191dp — 좁으면 글자를 줄여 마지막 시각이 소리 없이 빠지지 않게 한다
            v.setTextViewTextSize(R.id.tide_widget_times, TypedValue.COMPLEX_UNIT_DIP, Math.min(12f, 12f * wDp / 205f));
        }
        m.updateAppWidget(id, v);
        return TideWidgetDay.nextRefresh(now, next);
    }

    private static void show(RemoteViews v, int view, boolean on) { v.setViewVisibility(view, on ? View.VISIBLE : View.GONE); }

    private static void message(RemoteViews v, String text) {
        v.setTextViewText(R.id.tide_widget_mul, "");
        v.setTextViewText(R.id.tide_widget_message, text);
        v.setViewVisibility(R.id.tide_widget_message, View.VISIBLE);
        v.setViewVisibility(R.id.tide_widget_next_row, View.GONE);
        v.setViewVisibility(R.id.tide_widget_graph, View.GONE);
        v.setViewVisibility(R.id.tide_widget_times, View.GONE);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK), FLAGS);
    }
    /** 위젯·방향마다 주소(data)를 다르게 준다 — 같으면 안드로이드가 하나로 보고 마지막 것만 남긴다. */
    private static PendingIntent step(Context c, int id, int step) {
        Intent i = new Intent(c, TideWidgetProvider.class).setAction(ACTION_STEP)
                .setData(Uri.parse("tidewidget://step/" + id + "/" + step))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(EXTRA_STEP, step);
        return PendingIntent.getBroadcast(c, 0, i, FLAGS);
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
