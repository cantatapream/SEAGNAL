package com.seagnal.app.warnwidget;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;

/**
 * 특보 위젯이 휴대폰에 기억해 두는 것 — 위젯마다 고정한 화면·머리 투명도·그려 둔 그림, 그리고 마지막으로 확인한 때.
 *
 * [연계] ← WarnWidgetProvider · WarnWidgetJob · WarnWidgetMapActivity · WarnWidgetSettingActivity
 */
final class WarnWidgetStore {

    private WarnWidgetStore() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("warn_widget", Context.MODE_PRIVATE); }

    /** 고정한 화면 「경도,위도,폭m,높이m」. 고정하지 않았으면 "" = 관심해역(없으면 전국). */
    static String view(Context c, int id) { return prefs(c).getString("view_" + id, ""); }
    static void setView(Context c, int id, String view) { prefs(c).edit().putString("view_" + id, view).apply(); }

    /** 앱에서 고른 관심해역(쉼표로 이은 구역 이름). 안 골랐으면 "" = 전국. 위젯마다가 아니라 휴대폰에 하나다. */
    static String zones(Context c) { return prefs(c).getString("zones", ""); }
    static void setZones(Context c, String names) { prefs(c).edit().putString("zones", names).apply(); }

    /** 앱 설정 「글자 크기」(small·medium·large). 앱을 아직 안 열었으면 앱의 기본값과 같은 medium(보통). */
    static String font(Context c) { return prefs(c).getString("font", "medium"); }
    static void setFont(Context c, String size) { prefs(c).edit().putString("font", size).apply(); }

    /** 머리(제목 줄) 투명도 0(진함)~100(완전히 비침). */
    static int clear(Context c, int id) { return prefs(c).getInt("clear_" + id, 0); }
    static void setClear(Context c, int id, int percent) { prefs(c).edit().putInt("clear_" + id, percent).apply(); }

    /** 구역 정보가 펴져 있나. */
    static boolean open(Context c, int id) { return prefs(c).getBoolean("open_" + id, false); }
    static void setOpen(Context c, int id, boolean on) { prefs(c).edit().putBoolean("open_" + id, on).apply(); }

    /** 지금 그림이 어떤 특보·크기·화면으로 그린 것인지. 같으면 다시 그리지 않는다. */
    static String drawn(Context c, int id) { return prefs(c).getString("drawn_" + id, ""); }
    static void setDrawn(Context c, int id, String key) { prefs(c).edit().putString("drawn_" + id, key).apply(); }
    static File picture(Context c, int id) { return new File(c.getFilesDir(), "warn_widget_" + id + ".png"); }

    /** 그림과 짝인 누름 칸·구역 글 {rows, zones, deviceId} — warn_widget_run.js W.hits 가 만든다. 없으면 null. */
    static JSONObject hits(Context c, int id) {
        try (FileInputStream in = new FileInputStream(hitsFile(c, id))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new JSONObject(out.toString("UTF-8"));
        } catch (IOException | JSONException e) {
            return null;
        }
    }
    static File hitsFile(Context c, int id) { return new File(c.getFilesDir(), "warn_widget_" + id + ".json"); }

    /** 마지막으로 제대로 확인한 때(ms) · 그 뒤의 확인이 실패했나. */
    static long okAt(Context c) { return prefs(c).getLong("ok_at", 0); }
    static boolean failed(Context c) { return prefs(c).getBoolean("failed", false); }
    static void checked(Context c, boolean ok) {
        SharedPreferences.Editor e = prefs(c).edit().putBoolean("failed", !ok);
        if (ok) e.putLong("ok_at", System.currentTimeMillis());
        e.apply();
    }

    /** 부이 번호마다 [유의파고, 풍속] — 확인할 때마다 새로 받은 것. 예: {"22101":[1.7,8.2]} */
    static JSONObject buoys(Context c) {
        try { return new JSONObject(prefs(c).getString("buoys", "{}")); } catch (JSONException e) { return new JSONObject(); }
    }
    static void setBuoys(Context c, JSONObject buoys) { prefs(c).edit().putString("buoys", buoys == null ? "{}" : buoys.toString()).apply(); }

    /** 위젯을 지웠을 때 그 위젯의 것을 모두 지운다. */
    static void forget(Context c, int id) {
        prefs(c).edit().remove("view_" + id).remove("clear_" + id).remove("drawn_" + id).remove("open_" + id).apply();
        picture(c, id).delete();
        hitsFile(c, id).delete();
    }
}
