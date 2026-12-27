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
 * 조석 위젯 아래쪽의 지역 목록(위아래로 밀 수 있다). 큰 그래프에 나온 곳을 뺀 나머지 즐겨찾기를 한 줄씩 보여 준다.
 * 줄을 누르면 그 지역이 큰 그래프로 올라간다. 밀리는 목록은 안드로이드가 줄마다 이 서비스에 물어보는 방식으로만 만들 수 있다.
 *
 * [연계] ← TideWidgetProvider(setRemoteAdapter — 줄을 누르면 ACTION_SELECT) · AndroidManifest.xml service
 *        → TideWidgetStore · TideWidgetGraph.mini · res/layout/tide_widget_row.xml
 */
public class TideWidgetListService extends RemoteViewsService {

    static final String EXTRA_WIDE = "wide";

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent i) {
        return new Rows(getApplicationContext(), i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1), i.getBooleanExtra(EXTRA_WIDE, true));
    }

    /** 줄 하나를 그린다. @param wide 위젯이 넓으면 곡선도 넓게 */
    static RemoteViews row(Context c, TideWidgetStore.Point pt, long now, boolean wide) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget_row);
        v.setTextViewText(R.id.tide_widget_row_name, pt.name);
        v.setOnClickFillInIntent(R.id.tide_widget_row, new Intent().putExtra(TideWidgetProvider.EXTRA_POINT, pt.id));
        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, now);
        int min = TideWidgetDay.minuteOfDay(now);
        TideWidgetDay.Event next = t == null ? null : TideWidgetDay.next(t.events, min);
        v.setViewVisibility(R.id.tide_widget_row_graph, next == null ? View.GONE : View.VISIBLE);
        v.setTextViewText(R.id.tide_widget_row_mul, next == null ? "" : t.mulddae);
        v.setTextViewText(R.id.tide_widget_row_kind, next == null ? "조석표 없음" : next.high ? "만조" : "간조");
        v.setTextColor(R.id.tide_widget_row_kind, next == null ? 0xFFB9C3DD : next.high ? 0xFFFF9A9A : 0xFF8FBCFF);
        v.setTextViewText(R.id.tide_widget_row_time, next == null ? "" : TideWidgetDay.clock(next.min));
        if (next != null) v.setImageViewBitmap(R.id.tide_widget_row_graph, TideWidgetGraph.mini(t, wide ? 86 : 56, 28, TideWidgetProvider.density(c), min));
        return v;
    }

    private static final class Rows implements RemoteViewsFactory {
        private final Context c; private final int widgetId; private final boolean wide;
        private List<TideWidgetStore.Point> rows = new ArrayList<>();

        Rows(Context c, int widgetId, boolean wide) { this.c = c; this.widgetId = widgetId; this.wide = wide; }

        @Override public void onDataSetChanged() {
            List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
            if (!pts.isEmpty()) pts.remove(TideWidgetStore.index(c, widgetId, pts));
            rows = pts;
        }
        @Override public RemoteViews getViewAt(int i) { return i < rows.size() ? row(c, rows.get(i), System.currentTimeMillis(), wide) : null; }
        @Override public int getCount() { return rows.size(); }
        @Override public long getItemId(int i) { return i < rows.size() ? rows.get(i).id : i; }
        @Override public boolean hasStableIds() { return true; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public RemoteViews getLoadingView() { return new RemoteViews(c.getPackageName(), R.layout.tide_widget_row); }
        @Override public void onCreate() { }
        @Override public void onDestroy() { }
    }
}
