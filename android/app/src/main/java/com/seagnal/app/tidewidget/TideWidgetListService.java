package com.seagnal.app.tidewidget;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import com.seagnal.app.R;

import java.util.ArrayList;
import java.util.List;

/**
 * 조석 위젯 아래쪽의 지역 목록(위아래로 밀 수 있다). 큰 그래프에 나온 곳을 뺀 나머지 즐겨찾기를 한 줄씩, 맨 아래에 「＋ 즐겨찾기 지역을 추가하세요」.
 * 줄을 누르면 그 지역이 큰 그래프로 올라간다. 밀리는 목록은 안드로이드가 줄마다 이 서비스에 물어보는 방식으로만 만들 수 있다.
 *
 * [연계] ← TideWidgetProvider(setRemoteAdapter — 누르면 ACTION_SELECT) · AndroidManifest.xml service
 *        → TideWidgetStore · TideWidgetAlerts · TideWidgetGraph.mini·badges · res/layout/tide_widget_row.xml · tide_widget_more.xml
 */
public class TideWidgetListService extends RemoteViewsService {

    static final String EXTRA_WIDE = "wide", EXTRA_HEIGHT = "height";

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent i) {
        return new Rows(getApplicationContext(), i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1), i.getBooleanExtra(EXTRA_WIDE, true), i.getIntExtra(EXTRA_HEIGHT, 0));
    }

    /** 줄 하나를 그린다. @param off 오늘부터 며칠 뒤를 보나(0 이 아니면 그날 첫 만조, 특보 배지 없음) @param wide 위젯이 넓으면 곡선도 넓게 */
    static RemoteViews row(Context c, TideWidgetStore.Point pt, long now, int off, boolean wide) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget_row);
        v.setTextViewText(R.id.tide_widget_row_name, pt.name);
        v.setOnClickFillInIntent(R.id.tide_widget_row, new Intent().putExtra(TideWidgetProvider.EXTRA_POINT, pt.id));
        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, now + off * 86400000L);
        int min = off == 0 ? TideWidgetDay.minuteOfDay(now) : -1;
        TideWidgetDay.Event next = t == null ? null : TideWidgetDay.next(t.events, min);
        if (off > 0 && next != null && !next.high) next = TideWidgetDay.next(t.events, next.min);
        TideWidgetWarn.Result warn = off > 0 ? new TideWidgetWarn.Result() : TideWidgetAlerts.of(c, pt.id, now);
        v.setViewVisibility(R.id.tide_widget_row_badge, warn.any() ? View.VISIBLE : View.GONE);
        if (warn.any()) {
            v.setImageViewBitmap(R.id.tide_widget_row_badge, TideWidgetGraph.badges(warn, true, TideWidgetProvider.density(c)));
            v.setContentDescription(R.id.tide_widget_row_badge, TideWidgetProvider.describe(warn));
            v.setOnClickFillInIntent(R.id.tide_widget_row_badge, new Intent().putExtra(TideWidgetProvider.EXTRA_POINT, pt.id).putExtra(TideWidgetProvider.EXTRA_OPEN, TideWidgetProvider.OPEN_ALERT));
        }
        int graph = next == null ? 0 : wide ? (warn.any() ? 54 : 86) : warn.any() ? 0 : 56;
        v.setViewVisibility(R.id.tide_widget_row_graph, graph == 0 ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.tide_widget_row_mul, next == null ? "" : t.mulddae);
        v.setTextViewText(R.id.tide_widget_row_kind, next == null ? "조석표 없음" : next.high ? "만조" : "간조");
        v.setTextColor(R.id.tide_widget_row_kind, next == null ? 0xFFB9C3DD : next.high ? 0xFFFF9A9A : 0xFF8FBCFF);
        v.setTextViewText(R.id.tide_widget_row_time, next == null ? "" : TideWidgetDay.clock(next.min));
        if (graph > 0) v.setImageViewBitmap(R.id.tide_widget_row_graph, TideWidgetGraph.mini(t, graph, 28, TideWidgetProvider.density(c), min));
        return v;
    }

    /** 맨 아래 「추가하세요」 줄. @param height 이 줄이 채울 높이(dp) — 즐겨찾기가 적으면 빈자리만큼 커진다 */
    static RemoteViews more(Context c, int height) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget_more);
        int pad = Math.round(Math.max(0, (Math.min(height, 81) - TideWidgetDay.ROW) / 2f - 10) * c.getResources().getDisplayMetrics().density);
        v.setViewPadding(R.id.tide_widget_more_text, 0, pad, 0, pad);
        v.setOnClickFillInIntent(R.id.tide_widget_more, new Intent().putExtra(TideWidgetProvider.EXTRA_OPEN, TideWidgetProvider.OPEN_PICK));
        return v;
    }

    private static final class Rows implements RemoteViewsFactory {
        private final Context c; private final int widgetId, height; private final boolean wide;
        private List<TideWidgetStore.Point> rows = new ArrayList<>();
        private int off;

        Rows(Context c, int widgetId, boolean wide, int height) { this.c = c; this.widgetId = widgetId; this.wide = wide; this.height = height; }

        @Override public void onDataSetChanged() {
            List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
            if (!pts.isEmpty()) pts.remove(TideWidgetStore.index(c, widgetId, pts));
            rows = pts;
            off = TideWidgetStore.day(c, widgetId, System.currentTimeMillis());
        }
        @Override public RemoteViews getViewAt(int i) {
            return i < rows.size() ? row(c, rows.get(i), System.currentTimeMillis(), off, wide) : more(c, height - rows.size() * TideWidgetDay.ROW);
        }
        @Override public int getCount() { return rows.size() + 1; }
        @Override public long getItemId(int i) { return i < rows.size() ? rows.get(i).id : -1; }
        @Override public boolean hasStableIds() { return true; }
        @Override public int getViewTypeCount() { return 2; }
        @Override public RemoteViews getLoadingView() { return new RemoteViews(c.getPackageName(), R.layout.tide_widget_row); }
        @Override public void onCreate() { }
        @Override public void onDestroy() { }
    }
}
