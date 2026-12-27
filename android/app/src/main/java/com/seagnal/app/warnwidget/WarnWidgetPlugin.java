package com.seagnal.app.warnwidget;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 화면이 특보 위젯에 관심해역을 넘기는 길. JS: Capacitor.Plugins.SeagnalWarnWidget
 *   zones({names: '제주도남부앞바다,제주도서부앞바다'}) → 화면을 따로 저장하지 않은 위젯이 이 바다가 모두 보이게 맞춰진다. '' = 전국
 * [연계] ← client/js/warn-widget/warn_widget_sync.js · MainActivity.onCreate registerPlugin / → WarnWidgetProvider.setZones
 */
@CapacitorPlugin(name = "SeagnalWarnWidget")
public class WarnWidgetPlugin extends Plugin {

    @PluginMethod
    public void zones(PluginCall call) {
        WarnWidgetProvider.setZones(getContext(), call.getString("names", ""));
        call.resolve();
    }
}
