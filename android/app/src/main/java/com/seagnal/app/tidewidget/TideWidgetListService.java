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
 * 조석 위젯 아래쪽의 지역 목록(위아래로 밀 수 있다) — 위에 나온 곳을 뺀 나머지 즐겨찾기를 한 줄씩.
 * 줄을 누르면 그 지역이 위로 올라간다. 밀리는 목록은 안드로이드가 줄마다 이 서비스에 물어보는 방식으로만 만들 수 있다.
 *
 * [연계] ← TideWidgetProvider(setRemoteAdapter — 누르면 ACTION_SELECT) · AndroidManifest.xml service
 *        → TideWidgetArt.row(한 줄의 그림) · TideWidgetProvider.input · res/layout/tide_widget_row.xml
 */
public class TideWidgetListService extends RemoteViewsService {

    static final String EXTRA_WIDTH = "width", EXTRA_TEXT = "text";

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent i) {
        return new Rows(getApplicationContext(), i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1), i.getIntExtra(EXTRA_WIDTH, 0), i.getBooleanExtra(EXTRA_TEXT, false));
    }

    static final class Rows implements RemoteViewsFactory {
        private final Context c; private final int widgetId, width; private final boolean text;
        private List<TideWidgetStore.Point> rows = new ArrayList<>();
        private int off; private boolean night; private long now;

        Rows(Context c, int widgetId, int width, boolean text) { this.c = c; this.widgetId = widgetId; this.width = width; this.text = text; }

        @Override public void onDataSetChanged() { load(System.currentTimeMillis()); }
        /** 줄에 넣을 지점을 다시 읽는다. @param at 지금(밀리초) */
        void load(long at) {
            now = at;
            List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
            if (!pts.isEmpty()) night = TideWidgetProvider.night(c, pts.remove(TideWidgetStore.index(c, widgetId, pts)), now);   // 낮·밤은 위에 나온 지역을 따른다
            rows = pts;
            off = TideWidgetStore.day(c, widgetId, now);
        }
        /** 줄 하나 — 줄 전체를 누르면 그 지역, 배지를 누르면 특보 창. */
        @Override public RemoteViews getViewAt(int i) {
            if (i >= rows.size()) return getLoadingView();
            TideWidgetStore.Point pt = rows.get(i);
            TideWidgetArt.In in = TideWidgetProvider.input(c, pt, now, off, text, night);
            float px = TideWidgetProvider.density(c);
            TideWidgetArt.Out art = TideWidgetArt.row(c, in, i == 0, width, px);
            float w = art.art.getWidth() / px, h = art.art.getHeight() / px;
            RemoteViews v = getLoadingView();
            v.setImageViewBitmap(R.id.tide_widget_row_art, art.art);
            v.setOnClickFillInIntent(R.id.tide_widget_row, new Intent().putExtra(TideWidgetProvider.EXTRA_POINT, pt.id));
            StringBuilder say = new StringBuilder(pt.name);
            if (in.t == null) say.append(" 조석표 없음");
            else {
                say.append(' ').append(in.t.mulddae);
                for (TideWidgetDay.Event e : TideWidgetDay.today(in.t.events)) say.append(e.high ? " 만조 " : " 간조 ").append(TideWidgetDay.clock(e.min));
            }
            v.setContentDescription(R.id.tide_widget_row, say);
            v.setViewVisibility(R.id.tide_widget_row_wait, art.badgeRing == null ? View.GONE : View.VISIBLE);
            if (art.badgeRing != null) TideWidgetProvider.place(c, v, R.id.tide_widget_row_wait, art.badgeRing, w, h);
            v.setViewVisibility(R.id.tide_widget_row_hit, art.hits.isEmpty() ? View.GONE : View.VISIBLE);
            for (TideWidgetArt.Hit b : art.hits) {   // 배지 자리 하나뿐이다
                TideWidgetProvider.place(c, v, R.id.tide_widget_row_hit, b.at, w, h);
                v.setContentDescription(R.id.tide_widget_row_badge, b.say);
                v.setOnClickFillInIntent(R.id.tide_widget_row_badge, new Intent().putExtra(TideWidgetProvider.EXTRA_POINT, pt.id).putExtra(TideWidgetProvider.EXTRA_OPEN, TideWidgetProvider.OPEN_ALERT));
            }
            return v;
        }
        @Override public int getCount() { return rows.size(); }
        @Override public long getItemId(int i) { return i < rows.size() ? rows.get(i).id : -1; }
        @Override public boolean hasStableIds() { return true; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public RemoteViews getLoadingView() { return new RemoteViews(c.getPackageName(), R.layout.tide_widget_row); }
        @Override public void onCreate() { }
        @Override public void onDestroy() { }
    }
}
