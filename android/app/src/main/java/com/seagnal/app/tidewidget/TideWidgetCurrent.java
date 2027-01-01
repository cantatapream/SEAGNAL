package com.seagnal.app.tidewidget;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 정조(물 방향이 바뀌는 때)·최강 유속 예측을 우리 서버에서 받아 휴대폰에 둔다.
 * 10km 안에 국립해양조사원 조류예보 지점이 있으면 그 예보를 40일치 받아 두고 「제주항 기준」처럼 지점 이름을 적는다. 없으면 1시간 간격 예측으로 고른다.
 * 그 예측은 「지금부터 3일」뿐이라 앱이 미리 넘겨줄 수 없어 위젯이 직접 받는다.
 * 못 받으면 받아 둔 것을 쓰고, 그것도 없으면 위젯에서 정조·최강 표시만 빠진다.
 *
 * [보관] files/tide_widget/<id>.cur.json : {"at":받은 때(밀리초),"days":{"20261227":[0.31,0.25,null,…]},"dirs":{"20261227":[81,140,null,…]}} — 0~23시 유속(m/s)과 흘러가는 방향(도), 모르는 시각은 null
 *        조류예보를 쓰는 지점은 {"at":…,"point":"제주항","days":{"20270101":{"slack":[[447,370,512],…](정조·시작·끝, 분),"peak":[[231,0.19,264],…](분·m/s·도)}}}
 * [연계] ← TideWidgetProvider · TideWidgetAlerts(get·text) / → GET /api/ocean/current-days · khoa-stream-day · khoa-stream-nearest (local_server/routes/ocean1.js) · TideWidgetDay.currents
 */
final class TideWidgetCurrent {

    static final String SERVER = "https://seagnal-server.fly.dev";
    private static final String API = SERVER + "/api/ocean";
    private static final double FAR_KM = 15;   // 앱 화면(tide_points_layer.js FAR_KM)과 같다 — 예측 칸이 이보다 멀면 보여 주지 않는다
    private static final int AHEAD = 40;   // 조류예보를 미리 받아 두는 날 수(서버가 주는 가장 많은 수)
    private static final long EVERY = 3 * 3600000L, WAIT = 2 * 60000L;

    /** 오늘의 정조 시각들(분)과 하루 중 가장 센 때. peak 가 -1 이면 없음. */
    static final class Marks {
        final List<Integer> slack = new ArrayList<>(); final List<int[]> calm = new ArrayList<>(); final List<double[]> peaks = new ArrayList<>(); int last = 23; boolean whole = true, about; String point = "";   // about = 주변 지점 특성으로 어림한 것(「약」을 붙인다) · calm = {정조, 시작, 끝}(분, 조류예보일 때만. 물살이 0.1 m/s 아래로 안 느려지는 정조·어림한 정조는 셋이 같다) · peaks = {분, 유속} 모두 · point = 조류예보 지점 이름(비었으면 1시간 간격 예측이라 최강은 「몇 시」까지만 안다) · last = 예측이 있는 마지막 시 · whole = 0시부터 빠진 시각이 없나
        boolean any() { return !slack.isEmpty() || !peaks.isEmpty(); }
        /** 아직 지나지 않은 최강인가. 1시간 간격 예측이면 그 시각이 끝날 때까지. @param min 지금(분), 오늘이 아니면 -1 */
        boolean ahead(double[] q, int min) { return min < 0 || q[0] + (point.isEmpty() ? 59 : 0) >= min; }
        /** 다음에 올 최강 {분, 유속} 하나. 오늘이 아니면 그날 첫 번째, 다 지났으면 null — 글자형·그래프형이 같이 쓴다 */
        double[] next(int min) { for (double[] q : peaks) if (ahead(q, min)) return q; return null; }
        /** 예: 조류예보 "03:51", 1시간 간격 예측 "3시" */
        String clock(double[] q) { return point.isEmpty() ? (int) q[0] / 60 + "시" : (about ? "약 " : "") + TideWidgetDay.clock((int) q[0]); }
        private void peak(int min, double speed) { peaks.add(new double[]{min, speed}); }
    }

    private TideWidgetCurrent() { }

    private static AtomicFile file(Context c, int id) { return new AtomicFile(new File(TideWidgetStore.dir(c), id + ".cur.json")); }
    static void forget(Context c, int id) { file(c, id).delete(); }

    private static JSONObject read(Context c, int id) {
        try {
            JSONObject o = new JSONObject(new String(file(c, id).readFully(), StandardCharsets.UTF_8));
            return o.has("dirs") || o.has("point") ? o : new JSONObject();   // 방향 없이 받아 둔 옛 파일은 안 받은 것으로 친다
        } catch (IOException | JSONException e) {
            return new JSONObject();   // 아직 안 받은 지점
        }
    }

    /** 그날 0~23시 유속(m/s) 또는 방향(도). 모르는 시각은 NaN. */
    private static double[] speeds(JSONObject days, String key) {
        double[] v = new double[24];
        JSONArray a = days == null ? null : days.optJSONArray(key);
        for (int h = 0; h < 24; h++) v[h] = a == null ? Double.NaN : a.optDouble(h);
        return v;
    }

    /** 그날의 정조·최강. 앞뒤 날의 유속까지 이어서 고른다 — 없으면: 자정 앞뒤(22~1시)의 정조가 앞뒤를 몰라 빠진다. */
    static Marks marks(Context c, int id, long now) {
        JSONObject o = read(c, id);
        if (o.has("point")) return forecast(o, TideWidgetDay.key(now, 0));
        double[] v = new double[72], deg = new double[72];
        for (int d = 0; d < 3; d++) {
            System.arraycopy(speeds(o.optJSONObject("days"), TideWidgetDay.key(now, d - 1)), 0, v, d * 24, 24);
            System.arraycopy(speeds(o.optJSONObject("dirs"), TideWidgetDay.key(now, d - 1)), 0, deg, d * 24, 24);
        }
        Marks m = new Marks();
        for (int t : TideWidgetDay.turns(v, deg)) if (t >= TideWidgetDay.DAY && t < 2 * TideWidgetDay.DAY) m.slack.add(t - TideWidgetDay.DAY);
        for (double[] e : TideWidgetDay.currents(v)) {
            int h = (int) e[0] - 24;
            if (h < 0 || h > 23 || e[2] == 0) continue;
            m.peak(h * 60, e[1]);
        }
        for (m.last = 23; m.last > 0 && Double.isNaN(v[24 + m.last]); ) m.last--;
        for (int h = 0; h <= m.last; h++) m.whole &= !Double.isNaN(v[24 + h]);
        return m;
    }

    /** 받아 둔 조류예보에서 그날 것 */
    private static Marks forecast(JSONObject o, String key) {
        Marks m = new Marks();
        m.point = o.optString("point"); m.about = o.optBoolean("about");
        JSONObject day = o.optJSONObject("days") == null ? null : o.optJSONObject("days").optJSONObject(key);
        JSONArray slack = day == null ? null : day.optJSONArray("slack"), peak = day == null ? null : day.optJSONArray("peak");
        for (int i = 0; slack != null && i < slack.length(); i++) { JSONArray q = slack.optJSONArray(i); if (q == null) continue; m.slack.add(q.optInt(0)); m.calm.add(new int[]{q.optInt(0), q.optInt(1, q.optInt(0)), q.optInt(2, q.optInt(0))}); }
        for (int i = 0; peak != null && i < peak.length(); i++) { JSONArray q = peak.optJSONArray(i); if (q != null) m.peak(q.optInt(0), q.optDouble(1)); }
        return m;
    }

    /** 그날 정조·최강을 보여 줄 수 없는 까닭. 있으면 빈 글. @param off 오늘부터 며칠 뒤 */
    static String why(Context c, int id, long now, int off) {
        JSONObject o = read(c, id), days = o.optJSONObject("days");
        if (days == null) return "정조·최강 예측을 아직 받지 못했습니다";
        if (days.length() == 0) return "조류 예측이 없는 지역입니다";
        if (days.has(TideWidgetDay.key(now, off))) return "";
        return off > 2 && !o.has("point") ? "정조·최강은 모레까지만 나옵니다" : "정조·최강 예측을 아직 받지 못했습니다";
    }

    /** 지금 지나간 시각을 채우고 있는 지점(없으면 0) — 그래프 왼쪽에서 물결 고리가 돈다 */
    static volatile int filling;

    /** 그날 정조·최강이 아직 없고 지금 받아 보는 중인가. @param off 오늘부터 며칠 뒤 */
    static boolean waiting(Context c, int id, long now, int off) {
        if (off > 2 || giveUp(c, now) == 0) return false;
        JSONObject days = read(c, id).optJSONObject("days");
        return days == null || days.length() > 0 && stale(c, id, now) && !days.has(TideWidgetDay.key(now, off));
    }
    /** 기다리는 표시를 거둘 때. 받는 중이 아니면 0 — 통신이 안 될 때 고리가 끝없이 돌지 않게 2분까지만 돈다 */
    static long giveUp(Context c, long now) {
        long at = TideWidgetStore.waiting(c);
        return at > 0 && at <= now && now - at < WAIT ? at + WAIT : 0;
    }

    /** 다시 받을 때가 됐나 — 받은 지 3시간이 지났거나 받은 적이 없다. */
    static boolean stale(Context c, int id, long now) {
        JSONObject o = read(c, id);
        long at = o.optLong("at");
        return now - at >= (o.has("point") ? 8 * EVERY : EVERY) || at > now;   // 조류예보는 해마다 한 번 나오므로 하루에 한 번이면 된다
    }

    /**
     * 오늘·내일·모레 예측을 받아 저장한다(화면 실에서 부르지 않는다). 내일 것까지 받아 두면 자정 뒤 통신이 안 돼도 하루치가 나온다.
     * 하루치 창구는 오늘 것을 「지금 이후」만 준다 → 지나간 시각은 먼저 받아 둔 것을 쓰고, 처음 보는 지점이면 한 시각씩 따로 받아 채운다
     * (사용자 2026-12-28 15:30 「그래프에 정조 포인트가 없는건 시간이 지나서인가?」).
     * @return 저장했으면 true. 실패하면 받아 둔 것을 그대로 두고 false — 다음에 다시 그릴 때 또 받는다
     */
    static boolean fetch(Context c, TideWidgetStore.Point pt, long now) {
        JSONObject was = read(c, pt.id);
        try {   // 10km 안에 조류예보 지점이 있으면 그것을 쓴다(사용자 2027-01-01 「10km로 하자」)
            JSONObject r = get(String.format(Locale.US, "%s/current-days?lat=%.5f&lon=%.5f&from=%s&days=%d", API, pt.lat, pt.lon, TideWidgetDay.key(now, 0), AHEAD), null);
            if (r.optBoolean("success") && !r.isNull("point")) {
                write(c, pt.id, new JSONObject().put("at", now).put("point", r.getString("point")).put("about", r.optBoolean("about")).put("days", r.getJSONObject("days")));
                return true;
            }
            if (!r.optBoolean("success")) return false;
            if (was.has("point")) was = new JSONObject();   // 가까운 예보 지점이 없어졌다(다음 해 치가 아직 없다)
        } catch (IOException | JSONException e) {
            Log.i("TideWidget", "조류예보를 못 받음: " + e);
            if (was.has("point")) return false;   // 받아 둔 예보가 있으면 그대로 쓴다
        }
        try {
            JSONObject old = was.optJSONObject("days"), oldDirs = was.optJSONObject("dirs"), days = new JSONObject(), dirs = new JSONObject();
            String today = TideWidgetDay.key(now, 0), before = TideWidgetDay.key(now, -1);
            for (int d = 0; d <= 2; d++) {   // 서버 예측은 72시간 — 모레는 앞부분만 온다
                String key = TideWidgetDay.key(now, d);
                JSONObject r = get(String.format(Locale.US, "%s/khoa-stream-day?lat=%.5f&lon=%.5f&date=%s", API, pt.lat, pt.lon, key), null);
                if (!r.optBoolean("success") || r.isNull("km")) return false;   // 서버가 막 켜져 예측이 아직 없다
                if (r.getDouble("km") > FAR_KM) break;
                double[] v = speeds(old, key), deg = speeds(oldDirs, key);
                JSONArray hours = r.getJSONArray("hours");
                for (int i = 0; i < hours.length(); i++) {
                    JSONObject one = hours.getJSONObject(i);
                    v[one.getInt("h")] = one.getDouble("s"); deg[one.getInt("h")] = one.optDouble("d");
                }
                put(days, key, v); put(dirs, key, deg);
            }
            if (days.has(today) && old != null && old.has(before)) { days.put(before, old.get(before)); dirs.put(before, oldDirs.opt(before)); }   // 자정 앞뒤를 잇는 데 쓴다
            save(c, pt.id, now, days, dirs);
            double[] v = speeds(days, today), deg = speeds(dirs, today);
            boolean more = false;
            for (int h = 0; days.has(today) && h < TideWidgetDay.minuteOfDay(now) / 60; h++) {
                if (!Double.isNaN(v[h])) continue;
                if (!more) { filling = pt.id; TideWidgetProvider.refresh(c); }   // 지금 이후 것부터 먼저 보인다
                more = true;
                try {
                    JSONObject r = get(String.format(Locale.US, "%s/khoa-stream-nearest?lat=%.5f&lon=%.5f&date=%s&hour=%02d", API, pt.lat, pt.lon, today, h), null);
                    if (r.optBoolean("success") && !r.isNull("crsp")) v[h] = r.getDouble("crsp") / 100;   // cm/s → m/s
                    deg[h] = Double.isNaN(v[h]) ? Double.NaN : r.optDouble("crdir");
                } catch (IOException | JSONException e) {
                    Log.i("TideWidget", h + "시 유속을 못 받음(3시간 뒤 다시): " + e);
                }
            }
            if (more) { put(days, today, v); put(dirs, today, deg); save(c, pt.id, now, days, dirs); }
            return true;
        } catch (IOException | JSONException e) {
            Log.i("TideWidget", "정조 예측을 못 받음(다음에 다시): " + e);
            return false;
        } finally {
            filling = 0;
        }
    }

    /** 아는 시각이 하나라도 있으면 넣는다(모르는 시각은 null). */
    private static void put(JSONObject days, String key, double[] v) throws JSONException {
        JSONArray a = new JSONArray();
        boolean any = false;
        for (double x : v) { any |= !Double.isNaN(x); a.put(Double.isNaN(x) ? JSONObject.NULL : (Object) x); }
        if (any) days.put(key, a);
    }

    private static void save(Context c, int id, long now, JSONObject days, JSONObject dirs) throws IOException, JSONException {
        write(c, id, new JSONObject().put("at", now).put("days", days).put("dirs", dirs));
    }
    /** 받은 것을 통째로 적는다. 시험용 앱은 담아 온 예보를 이것으로 넣는다(서버에 조류예보 창구가 올라가기 전에도 보이게) */
    static void write(Context c, int id, JSONObject o) throws IOException {
        AtomicFile f = file(c, id);
        FileOutputStream os = f.startWrite();
        try {
            os.write(o.toString().getBytes(StandardCharsets.UTF_8));
            f.finishWrite(os);
        } catch (IOException e) {
            f.failWrite(os);
            throw e;
        }
    }

    /** @param opened 응답 머리글을 봐야 하면 한 칸짜리 배열(연결을 담아 준다), 아니면 null */
    static JSONObject get(String url, HttpURLConnection[] opened) throws IOException, JSONException {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        if (opened != null) opened[0] = h;
        try {
            h.setConnectTimeout(10000); h.setReadTimeout(10000);
            if (h.getResponseCode() != 200) throw new IOException("응답 " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) { return new JSONObject(text(in)); }
        } finally {
            h.disconnect();
        }
    }

    static String text(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n);
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }
}
