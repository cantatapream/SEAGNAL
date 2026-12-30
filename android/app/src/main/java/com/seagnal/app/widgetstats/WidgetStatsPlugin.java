package com.seagnal.app.widgetstats;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 화면이 위젯 통계에 기기 번호와 글자 크기를 넘기는 길. JS: Capacitor.Plugins.SeagnalWidgetStats.device({id: 'dev_…', font: 'medium'})
 * 위젯은 앱 화면의 저장소를 못 읽는다 — 앱을 열 때 받아 적어 두고, 그 뒤로는 앱을 안 열어도 보낸다.
 * [연계] ← client/js/shared/utils/app_events.js widgetDevice · MainActivity.onCreate registerPlugin / → WidgetStatsJob
 */
@CapacitorPlugin(name = "SeagnalWidgetStats")
public class WidgetStatsPlugin extends Plugin {
    @PluginMethod
    public void device(PluginCall call) {
        WidgetStatsJob.device(getContext(), call.getString("id", ""), call.getString("font", "medium"));
        call.resolve();
    }
}
