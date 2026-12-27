package com.seagnal.app.tidewidget;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 화면이 조석 위젯에 즐겨찾기를 넘기는 길. JS: Capacitor.Plugins.SeagnalTideWidget
 *   state()      → {json: '{"widgets":1,"order":[72],"saved":{…},"picked":{…}}'}
 *   save({json}) → 목록·조석표 저장 뒤 위젯을 다시 그린다
 *   font({size})  → 앱 설정 「글자 크기」(small·medium·large)를 위젯이 따라간다
 * [연계] ← client/js/tide-widget/tide_widget_sync.js · MainActivity.onCreate registerPlugin / → TideWidgetStore
 */
@CapacitorPlugin(name = "SeagnalTideWidget")
public class TideWidgetPlugin extends Plugin {

    @PluginMethod
    public void state(PluginCall call) {
        try {
            TideWidgetProvider.refresh(getContext());   // 앱을 강제로 멈추면 갱신 예약이 지워진다 — 앱을 열면 다시 건다
            JSObject o = new JSObject();
            o.put("json", TideWidgetStore.state(getContext(), TideWidgetProvider.ids(getContext()).length));
            call.resolve(o);
        } catch (Exception e) {
            call.reject("위젯 상태를 못 읽음", e);
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        try {
            TideWidgetStore.save(getContext(), call.getString("json", ""), true);
            TideWidgetProvider.refresh(getContext());
            call.resolve();
        } catch (Exception e) {
            call.reject("위젯에 저장 실패", e);
        }
    }

    @PluginMethod
    public void font(PluginCall call) {
        if (TideWidgetStore.setFont(getContext(), call.getString("size"))) TideWidgetProvider.refresh(getContext());
        call.resolve();
    }
}
