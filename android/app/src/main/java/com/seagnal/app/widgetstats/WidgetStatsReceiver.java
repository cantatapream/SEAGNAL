package com.seagnal.app.widgetstats;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 「위젯을 놓았다·지웠다·크기를 바꿨다」는 신호를 받는다. 앱 안에서만 오가는 신호다(exported=false).
 *
 * 위젯 본체는 onUpdate·onDeleted·onAppWidgetOptionsChanged 에서 이 한 줄만 부르면 된다:
 *   c.sendBroadcast(new Intent("com.seagnal.app.WIDGET_CHANGED").setPackage(c.getPackageName()));
 * onUpdate 는 30분마다도 불리므로 「하루 한 번」 소식도 이 신호로 나간다.
 *
 * [연계] ← 위젯 본체들(warnwidget · tidewidget) / → WidgetStatsJob
 */
public class WidgetStatsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) { WidgetStatsJob.request(c); }
}
