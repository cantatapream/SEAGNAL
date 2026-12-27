package com.seagnal.app.tidewidget;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Log;

import com.seagnal.app.R;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

/**
 * 조석 위젯의 특보 자료 — 앱 지도와 같은 서버 자료를 받아 두고, 지점마다 정해 둔 구역의 특보를 골라 준다.
 *
 * [지점 → 구역] res/raw/tide_widget_zones.json : points = {"72":[앞바다 번호, 항구 안쪽 번호(-1 = 없음), 육지 번호(-1 = 없음)]}
 *               2026-12-27 특보구역 도형으로 지점 1,557곳을 미리 계산한 표다. 구역이 개편되거나 지점이 늘면 다시 만들어야 한다.
 * [보관] files/tide_widget/alerts.json : {"seaAt":받은 때,"landAt":받은 때,"sea":{"구역":{"c":지금,"u":다음}},"land":{"L…":{…}}}
 * [못 받으면] 1시간이 지난 자료는 쓰지 않는다 — 받아 보는 2분 동안은 「특보확인중」, 그래도 안 되면 「특보확인못함」. 「특보 없음」과 헷갈리지 않게.
 * [연계] ← TideWidgetJob(받기) · TideWidgetProvider · TideWidgetListService · TideWidgetAlertActivity
 *        → GET /api/weather-alerts(풍랑·바다 태풍) · GET /api/gale-status(강풍·육지 태풍) · TideWidgetWarn(규칙)
 */
final class TideWidgetAlerts {

    private static final long EVERY = 10 * 60000L, OLD = 3600000L, WAIT = 2 * 60000L;
    private static JSONObject zones;   // 지점 → 구역 표(앱에 든 파일이라 바뀌지 않는다)

    private TideWidgetAlerts() { }

    private static AtomicFile file(Context c) { return new AtomicFile(new File(TideWidgetStore.dir(c), "alerts.json")); }

    private static JSONObject read(Context c) {
        try {
            return new JSONObject(new String(file(c).readFully(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return new JSONObject();   // 아직 안 받음
        }
    }

    private static synchronized JSONObject zones(Context c) throws IOException, JSONException {
        if (zones == null) {
            try (InputStream in = c.getResources().openRawResource(R.raw.tide_widget_zones)) {
                zones = new JSONObject(TideWidgetCurrent.text(in));
            }
        }
        return zones;
    }

    /** 구역 이름 견주기 — 자료마다 띄어쓰기·가운뎃점이 다르다. */
    private static String key(String name) { return name.replaceAll("[\\s·.]", ""); }

    /** 다시 받을 때가 됐나 — 바다·육지 가운데 먼저 받은 것에서 10분. 못 받은 동안은 계속 참이다. */
    static boolean stale(Context c, long now) {
        JSONObject o = read(c);
        long at = Math.min(o.optLong("seaAt"), o.optLong("landAt"));
        return now - at >= EVERY || at > now;
    }

    /** 받아 달라고 부탁한 때를 적는다. 받을 때까지 처음 부탁한 때가 남는다. @return 처음 부탁한 때 */
    static long ask(Context c, long now) {
        long at = TideWidgetStore.asked(c);
        if (at == 0 || at > now) TideWidgetStore.setAsked(c, at = now);
        return at;
    }
    /** 「확인중」을 「확인못함」으로 바꿔 그릴 때. 확인 중이 아니면 0 */
    static long giveUp(Context c, long now) {
        long at = TideWidgetStore.asked(c);
        return at > 0 && at <= now && now - at < WAIT ? at + WAIT : 0;
    }

    /** 바다·육지 특보를 받아 저장한다(화면 실에서 부르지 않는다). 한쪽만 받아지면 그쪽만 바꾼다. @return 둘 다 받았으면 true */
    static synchronized boolean fetch(Context c, long now) {
        if (!stale(c, now)) return true;   // 기다리는 사이 다른 쪽(위젯·배지 창)이 받았다
        JSONObject o = read(c);
        try {
            try {
                HttpURLConnection[] h = new HttpURLConnection[1];
                JSONObject in = TideWidgetCurrent.get(TideWidgetCurrent.SERVER + "/api/weather-alerts", h), sea = new JSONObject();
                leaves(in.getJSONObject("current"), sea);
                if (!"false".equals(h[0].getHeaderField("X-Data-Fresh")) && sea.length() > 0) o.put("sea", sea).put("seaAt", now);
            } catch (IOException | JSONException e) { Log.i("TideWidget", "바다 특보를 못 받음(다음에 다시): " + e); }
            try {
                JSONObject in = TideWidgetCurrent.get(TideWidgetCurrent.SERVER + "/api/gale-status", null), land = new JSONObject();
                JSONArray a = in.getJSONArray("zones");
                for (int i = 0; i < a.length(); i++) land.put(a.getJSONObject(i).getString("id"), a.getJSONObject(i));
                if (in.optBoolean("fresh")) o.put("land", land).put("landAt", now);
            } catch (IOException | JSONException e) { Log.i("TideWidget", "육지 특보를 못 받음(다음에 다시): " + e); }
            File d = TideWidgetStore.dir(c);
            if (!d.isDirectory() && !d.mkdirs()) return false;
            AtomicFile f = file(c);
            FileOutputStream os = f.startWrite();
            try {
                os.write(o.toString().getBytes(StandardCharsets.UTF_8));
                f.finishWrite(os);
            } catch (IOException e) { f.failWrite(os); }
        } catch (IOException e) { Log.w("TideWidget", "특보 저장 실패", e); }
        if (stale(c, now)) return false;
        TideWidgetStore.setAsked(c, 0);
        return true;
    }

    /** 바다 → 묶음 → 해역으로 겹친 나무를 {해역 이름: {c,u}} 로 편다. 항구 안쪽 바다(children)는 c 한 칸뿐이다. */
    private static void leaves(JSONObject tree, JSONObject out) throws JSONException {
        for (Iterator<String> it = tree.keys(); it.hasNext(); ) {
            String name = it.next();
            JSONObject v = tree.optJSONObject(name);
            if (v == null) continue;
            if (!v.has("current")) { leaves(v, out); continue; }
            out.put(key(name), new JSONObject().put("c", v.optJSONObject("current")).put("u", v.optJSONObject("upcoming")));
            JSONObject kids = v.optJSONObject("children");
            if (kids == null) continue;
            for (Iterator<String> k = kids.keys(); k.hasNext(); ) {
                String kid = k.next();
                out.put(key(kid), new JSONObject().put("c", kids.optJSONObject(kid)));
            }
        }
    }

    /** 이 지점의 지금 특보. */
    static TideWidgetWarn.Result of(Context c, int id, long now) {
        try {
            JSONObject z = zones(c), o = read(c);
            JSONArray p = z.getJSONObject("points").optJSONArray(String.valueOf(id));
            if (p == null) {   // 표를 만든 뒤에 생긴 지점
                TideWidgetWarn.Result r = new TideWidgetWarn.Result();
                r.unknown = "바다와 육지";
                return r;
            }
            JSONObject sea = fresh(o, "sea", now), land = fresh(o, "land", now);
            boolean hasLand = p.getInt(2) >= 0;
            JSONArray lz = hasLand ? z.getJSONArray("land").getJSONArray(p.getInt(2)) : null;
            TideWidgetWarn.Result r = TideWidgetWarn.result(sea(sea, z, p.getInt(0)), p.getInt(1) < 0 ? null : sea(sea, z, p.getInt(1)), p.getInt(1) >= 0,
                    !hasLand || land == null ? null : land(land.optJSONObject(lz.getString(0)), lz.getString(1).replace('.', '·'), now), hasLand);
            r.checking = (sea == null || hasLand && land == null) && giveUp(c, now) > 0;
            return r;
        } catch (IOException | JSONException e) {
            throw new IllegalStateException("특보 구역 표를 못 읽음", e);
        }
    }
    private static JSONObject fresh(JSONObject o, String side, long now) { return now - o.optLong(side + "At") < OLD ? o.optJSONObject(side) : null; }

    /** 바다 한 칸. 자료가 없거나 그 이름을 못 찾으면 null(확인 못 함). kidsOnly = 그 앞바다가 아니라 다른 항구 안쪽의 특보라는 표시 → 없는 것으로 본다. */
    private static TideWidgetWarn.Cell sea(JSONObject sea, JSONObject z, int n) throws JSONException {
        String name = z.getJSONArray("sea").getString(n);
        JSONObject v = sea == null ? null : sea.optJSONObject(key(name));
        if (v == null) return null;
        TideWidgetWarn.Warn now = sea(v.optJSONObject("c"), name, true), next = sea(v.optJSONObject("u"), name, false);
        return now == null ? new TideWidgetWarn.Cell(next, null) : new TideWidgetWarn.Cell(now, next);
    }
    /** @param started 「지금」 칸인가 — 「다음」 칸은 등급이 적혀 있어도 아직 발효 전이다 */
    private static TideWidgetWarn.Warn sea(JSONObject w, String zone, boolean started) {
        if (w == null || w.optBoolean("kidsOnly") || w.optString("wrnTp").isEmpty()) return null;
        String level = w.optString("wrnLvl");
        return new TideWidgetWarn.Warn(w.optString("wrnTp"), level, zone, started && !level.equals("예비"), w.optString("tmFc"), w.optString("tmEf"), w.optString("tmCc"));
    }

    /** 육지 한 칸. 받은 뒤에 발효·해제 시각이 지났으면 휴대폰 시계로 다시 본다. 특보가 없는 구역은 자료에 아예 없다. */
    private static TideWidgetWarn.Cell land(JSONObject w, String zone, long now) {
        if (w == null) return new TideWidgetWarn.Cell(null, null);
        JSONObject next = w.optJSONObject("next");
        boolean over = w.optLong("relMs") > 0 && w.optLong("relMs") <= now, moved = next != null && next.optLong("efMs") <= now;
        if (over || moved) return new TideWidgetWarn.Cell(next == null ? null : land1(next, zone, now), null);
        return new TideWidgetWarn.Cell(land1(w, zone, now), next == null ? null : land1(next, zone, now));
    }
    private static TideWidgetWarn.Warn land1(JSONObject w, String zone, long now) {
        long ef = w.optLong("efMs"), end = w.optLong("relMs");
        // 발효 시각이 0 이면 오래전에 시작해 서버도 발표·발효 때를 모른다
        return new TideWidgetWarn.Warn(w.optString("kind", "강풍"), w.optString("level"), zone, ef <= now,
                ef == 0 ? "" : w.optString("tmFc"), TideWidgetWarn.text(ef), end > 0 ? TideWidgetWarn.text(end) : w.optString("clr"));
    }
}
