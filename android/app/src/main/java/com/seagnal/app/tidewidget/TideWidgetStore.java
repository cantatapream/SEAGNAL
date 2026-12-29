package com.seagnal.app.tidewidget;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.lang.ref.SoftReference;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * 조석 위젯이 읽는 자료 보관소 — 앱 화면이 넘겨준 즐겨찾기 지점과 그 조석표를 휴대폰 안에 둔다.
 * 위젯은 이것만 읽는다 → 통신이 안 되는 곳에서도 나온다. 정조·최강 예측만 따로 받는다(TideWidgetCurrent).
 *
 * [보관 모양]
 *   - 설정 파일 seagnal_tide_widget : points = [{"id":72,"name":"서귀포","lat":33.23,"lon":126.57},…] · picked = {"1211":{"on":true,"at":밀리초}}(지도 창에서 고른 것, 앱 화면이 아직 못 본 것) ·
 *                                     w_<위젯 번호> = 그 위젯이 보여 주는 지점 id · d_·a_<위젯 번호> = 고른 날짜와 고른 때 · font = 앱 설정 「글자 크기」(small·medium·large)
 *   - files/tide_widget/<id>.json   : {"at":"20261227","days":{"20261227":{"m":"11물","e":[[346,-11,"l"],[748,299,"h"]],
 *                                     "f":88(조차 %),"s":[456,1054](일출·일몰 분),"n":[1268,613](월출·월몰 분, 없는 날은 null),"p":0.61(달 위상 0=그믐 0.5=보름)}}}
 *
 * [연계] ← TideWidgetPlugin(앱 화면) · TideWidgetPickActivity(지도 창) · TideWidgetProvider(위젯)
 *        ← client/js/tide-widget/tide_widget_sync.js 가 이 모양으로 만든다
 */
final class TideWidgetStore {

    static final class Point {
        final int id; final String name; final double lat; final double lon;
        Point(int id, String name, double lat, double lon) { this.id = id; this.name = name; this.lat = lat; this.lon = lon; }
    }

    /** 위젯 하나가 그릴 때 필요한 것 — 물때 이름, 어제·오늘·내일의 만조·간조, 오늘의 해·달·조차. 모르는 값은 NONE(위상은 NaN). */
    static final class Tide {
        final String mulddae; final List<TideWidgetDay.Event> events;
        final int sunrise, sunset, moonrise, moonset, flow; final double phase;
        Tide(JSONObject day, List<TideWidgetDay.Event> events) {
            this.mulddae = day.optString("m"); this.events = events;
            JSONArray s = day.optJSONArray("s"), n = day.optJSONArray("n");
            sunrise = s == null ? NONE : s.optInt(0, NONE); sunset = s == null ? NONE : s.optInt(1, NONE);
            moonrise = n == null ? NONE : n.optInt(0, NONE); moonset = n == null ? NONE : n.optInt(1, NONE);
            flow = day.optInt("f", NONE); phase = day.optDouble("p");
        }
    }
    static final int NONE = -1;

    private TideWidgetStore() { }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("seagnal_tide_widget", Context.MODE_PRIVATE);
    }
    static File dir(Context c) { return new File(c.getFilesDir(), "tide_widget"); }
    private static AtomicFile file(Context c, int id) { return new AtomicFile(new File(dir(c), id + ".json")); }

    /** 읽어 둔 조석표(약 60KB) — 한 번 그리는 동안에도 여러 번 찾아서, 누를 때마다 다시 풀면 느리다. save 가 비운다 */
    private static final Map<Integer, SoftReference<JSONObject>> READ = new HashMap<>();
    private static synchronized JSONObject readPoint(Context c, int id) {
        SoftReference<JSONObject> r = READ.get(id);
        JSONObject o = r == null ? null : r.get();
        if (o != null) return o;
        try {
            o = new JSONObject(new String(file(c, id).readFully(), StandardCharsets.UTF_8));
            READ.put(id, new SoftReference<>(o));
            return o;
        } catch (IOException | JSONException e) {
            return null;   // 아직 안 받은 지점
        }
    }

    static List<Point> points(Context c) {
        List<Point> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(prefs(c).getString("points", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                out.add(new Point(o.getInt("id"), o.getString("name"), o.optDouble("lat"), o.optDouble("lon")));
            }
        } catch (JSONException e) {
            out.clear();
        }
        return out;
    }

    /** 앱 설정 「글자 크기」. 앱을 아직 안 열었으면 앱의 기본값과 같은 medium(보통). */
    /** 특보를 받아 달라고 처음 부탁한 때(받고 나면 0) — TideWidgetAlerts.ask */
    static long asked(Context c) { return prefs(c).getLong("asked", 0); }
    static void setAsked(Context c, long at) { prefs(c).edit().putLong("asked", at).apply(); }
    /** 정조·최강을 받기 시작한 때(다 받거나 실패하면 0) — TideWidgetCurrent.waiting */
    static long waiting(Context c) { return prefs(c).getLong("waiting", 0); }
    static void setWaiting(Context c, long at) { prefs(c).edit().putLong("waiting", at).apply(); }
    static String font(Context c) { return prefs(c).getString("font", "medium"); }
    /** @return 바뀌었으면 true(위젯을 다시 그린다) */
    static boolean setFont(Context c, String size) {
        if (size == null || size.equals(font(c))) return false;
        return prefs(c).edit().putString("font", size).commit();
    }

    /** 앱 화면에 알려 줄 현재 상태(JSON 글자). 예: {"widgets":1,"order":[72],"saved":{"72":"20261227"},"picked":{}} */
    static synchronized String state(Context c, int widgets) throws JSONException {
        JSONArray order = new JSONArray();
        JSONObject saved = new JSONObject();
        for (Point p : points(c)) {
            order.put(p.id);
            JSONObject o = readPoint(c, p.id);
            if (o != null) saved.put(String.valueOf(p.id), o.optString("at"));
        }
        return new JSONObject().put("widgets", widgets).put("order", order).put("saved", saved)
                .put("picked", new JSONObject(prefs(c).getString("picked", "{}"))).toString();
    }

    /**
     * 즐겨찾기 목록과 새로 받은 조석표를 저장한다. 목록에서 빠진 지점의 파일은 지운다.
     * @param json {"points":[{id,name}…],"data":{"72":{at,days}},"picked":state 에서 받은 그대로}
     * @param fromApp 앱 화면이 부른 것인가 — 그렇다면 지도 창에서 고른 것을 이미 반영했으므로 그 표시를 지운다.
     *                자료를 받는 사이 지도 창에서 또 골랐으면(picked 가 달라졌으면) 저장하지 않는다 — 옛 목록이 방금 고른 지점을 지운다.
     */
    static synchronized void save(Context c, String json, boolean fromApp) throws JSONException, IOException {
        JSONObject in = new JSONObject(json);
        if (fromApp && !in.getJSONObject("picked").toString().equals(new JSONObject(prefs(c).getString("picked", "{}")).toString())) {
            throw new IOException("그 사이 지도 창에서 고른 것이 있음 — 다음에 다시 맞춘다");
        }
        JSONArray points = in.getJSONArray("points");
        JSONObject data = in.getJSONObject("data");
        File d = dir(c);
        if (!d.isDirectory() && !d.mkdirs()) throw new IOException("폴더를 못 만듦");
        READ.clear();
        for (Iterator<String> it = data.keys(); it.hasNext(); ) {
            String id = it.next();
            AtomicFile f = file(c, Integer.parseInt(id));
            FileOutputStream os = f.startWrite();
            try {
                os.write(data.getJSONObject(id).toString().getBytes(StandardCharsets.UTF_8));
                f.finishWrite(os);
            } catch (IOException e) {
                f.failWrite(os);
                throw e;
            }
        }
        List<Integer> keep = new ArrayList<>();
        for (int i = 0; i < points.length(); i++) keep.add(points.getJSONObject(i).getInt("id"));
        for (Point old : points(c)) if (!keep.contains(old.id)) { file(c, old.id).delete(); TideWidgetCurrent.forget(c, old.id); }
        SharedPreferences.Editor e = prefs(c).edit().putString("points", points.toString());
        if (fromApp) e.remove("picked");
        if (!e.commit()) throw new IOException("목록을 못 저장함");
    }

    /** 지도 창에서 넣거나 뺀 지점을 적어 둔다 — 앱 화면이 다음에 켜질 때 자기 즐겨찾기에 맞춘다. */
    static synchronized void picked(Context c, int id, boolean on) throws JSONException {
        JSONObject o = new JSONObject(prefs(c).getString("picked", "{}"))
                .put(String.valueOf(id), new JSONObject().put("on", on).put("at", System.currentTimeMillis()));
        prefs(c).edit().putString("picked", o.toString()).commit();
    }

    /** 이 위젯이 보여 줄 지점의 순번. 고른 지점이 즐겨찾기에서 빠졌으면 첫 지점. */
    static int index(Context c, int widgetId, List<Point> points) {
        int id = prefs(c).getInt("w_" + widgetId, -1);
        for (int i = 0; i < points.size(); i++) if (points.get(i).id == id) return i;
        return 0;
    }
    static void select(Context c, int widgetId, int pointId) {
        prefs(c).edit().putInt("w_" + widgetId, pointId).commit();
    }
    static void forget(Context c, int widgetId) { prefs(c).edit().remove("w_" + widgetId).remove("d_" + widgetId).remove("a_" + widgetId).apply(); }

    static final long BACK_MS = 15 * 60000L;   // 다른 날짜를 보다가 이만큼 손대지 않으면 오늘로 돌아온다 — 없으면: 며칠 뒤 물때를 오늘 것으로 읽는다

    /** 날짜 띠에서 고른 날. @param off 오늘부터 며칠 뒤 */
    static void selectDay(Context c, int widgetId, int off, long now) {
        prefs(c).edit().putInt("d_" + widgetId, TideWidgetDay.dayNumber(now) + off).putLong("a_" + widgetId, now).commit();
    }
    /** 이 위젯이 보여 줄 날(오늘부터 며칠 뒤). 안 골랐거나 15분이 지났으면 0. */
    static int day(Context c, int widgetId, long now) {
        long idle = now - prefs(c).getLong("a_" + widgetId, 0);
        return idle < 0 || idle >= BACK_MS ? 0 : Math.max(0, prefs(c).getInt("d_" + widgetId, 0) - TideWidgetDay.dayNumber(now));
    }

    /** 오늘부터 며칠 뒤까지 조석표가 있나. */
    static int lastDay(Context c, int pointId, long now) {
        JSONObject o = readPoint(c, pointId), days = o == null ? null : o.optJSONObject("days");
        int n = 0;
        while (days != null && days.has(TideWidgetDay.key(now, n + 1))) n++;
        return n;
    }

    /** 그날과 앞뒤 하루의 조석. 그날 자료가 없으면 null(위젯이 「자료 없음」을 그대로 말한다). @param now 보려는 날의 아무 때 */
    static Tide tide(Context c, int pointId, long now) {
        JSONObject o = readPoint(c, pointId);
        JSONObject days = o == null ? null : o.optJSONObject("days");
        JSONObject today = days == null ? null : days.optJSONObject(TideWidgetDay.key(now, 0));
        if (today == null) return null;
        List<TideWidgetDay.Event> ev = new ArrayList<>();
        for (int d = -1; d <= 1; d++) {
            JSONObject day = days.optJSONObject(TideWidgetDay.key(now, d));
            JSONArray a = day == null ? null : day.optJSONArray("e");
            for (int i = 0; a != null && i < a.length(); i++) {
                JSONArray x = a.optJSONArray(i);
                if (x != null) ev.add(new TideWidgetDay.Event(d * TideWidgetDay.DAY + x.optInt(0), x.optInt(1), "h".equals(x.optString(2))));
            }
        }
        return new Tide(today, ev);
    }
}
