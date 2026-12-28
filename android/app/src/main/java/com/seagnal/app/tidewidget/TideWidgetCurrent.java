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
 * 정조(흐름이 가장 약한 때)·최강 유속 예측을 우리 서버에서 받아 휴대폰에 둔다.
 * 조석표와 달리 예측이 「지금부터 3일」뿐이라 앱이 미리 넘겨줄 수 없어 위젯이 직접 받는다.
 * 못 받으면 받아 둔 것을 쓰고, 그것도 없으면 위젯에서 정조·최강 표시만 빠진다.
 *
 * [보관] files/tide_widget/<id>.cur.json : {"at":받은 때(밀리초),"days":{"20261227":{"s":[[15,0.1]],"p":[[18,0.7]],"t":23(예측이 있는 마지막 시)}}}
 * [연계] ← TideWidgetProvider · TideWidgetAlerts(get·text) / → GET /api/ocean/khoa-stream-day (local_server/routes/ocean1.js)
 */
final class TideWidgetCurrent {

    static final String SERVER = "https://seagnal-server.fly.dev";
    private static final String API = SERVER + "/api/ocean/khoa-stream-day";
    private static final double FAR_KM = 15;   // 앱 화면(tide_points_layer.js FAR_KM)과 같다 — 예측 칸이 이보다 멀면 보여 주지 않는다
    private static final long EVERY = 3 * 3600000L;

    /** 오늘의 정조 시각들과 하루 중 가장 센 때. peakHour 가 -1 이면 없음. */
    static final class Marks {
        final List<Integer> slack = new ArrayList<>(); final List<double[]> peaks = new ArrayList<>(); int peakHour = -1, last = 23; double peakSpeed;   // peaks = {시, 유속} 모두 · last = 예측이 있는 마지막 시
        boolean any() { return !slack.isEmpty() || peakHour >= 0; }
    }

    private TideWidgetCurrent() { }

    private static AtomicFile file(Context c, int id) { return new AtomicFile(new File(TideWidgetStore.dir(c), id + ".cur.json")); }
    static void forget(Context c, int id) { file(c, id).delete(); }

    private static JSONObject read(Context c, int id) {
        try {
            return new JSONObject(new String(file(c, id).readFully(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return new JSONObject();   // 아직 안 받은 지점
        }
    }

    /** 저장된 [[시,유속],…] → 목록 */
    private static List<double[]> list(JSONObject day, String key) {
        List<double[]> out = new ArrayList<>();
        JSONArray a = day == null ? null : day.optJSONArray(key);
        for (int i = 0; a != null && i < a.length(); i++) out.add(new double[]{a.optJSONArray(i).optDouble(0), a.optJSONArray(i).optDouble(1)});
        return out;
    }

    static Marks marks(Context c, int id, long now) {
        JSONObject days = read(c, id).optJSONObject("days");
        JSONObject day = days == null ? null : days.optJSONObject(TideWidgetDay.key(now, 0));
        Marks m = new Marks();
        for (double[] s : list(day, "s")) m.slack.add((int) s[0]);
        for (double[] p : list(day, "p")) { m.peaks.add(p); if (m.peakHour < 0 || p[1] > m.peakSpeed) { m.peakHour = (int) p[0]; m.peakSpeed = p[1]; } }
        if (day != null) m.last = day.optInt("t", 23);
        return m;
    }

    /** 그날 정조·최강을 보여 줄 수 없는 까닭. 있으면 빈 글. @param off 오늘부터 며칠 뒤 */
    static String why(Context c, int id, long now, int off) {
        JSONObject o = read(c, id), days = o.optJSONObject("days");
        if (days == null) return "정조·최강 예측을 아직 받지 못했습니다";
        if (days.length() == 0) return "조류 예측이 없는 지역입니다";
        if (days.has(TideWidgetDay.key(now, off))) return "";
        return off > 2 ? "정조·최강은 모레까지만 나옵니다" : "정조·최강 예측을 아직 받지 못했습니다";
    }

    /** 다시 받을 때가 됐나 — 받은 지 3시간이 지났거나 받은 적이 없다. */
    static boolean stale(Context c, int id, long now) {
        long at = read(c, id).optLong("at");
        return now - at >= EVERY || at > now;
    }

    /**
     * 오늘·내일·모레 예측을 받아 저장한다(화면 실에서 부르지 않는다). 내일 것까지 받아 두면 자정 뒤 통신이 안 돼도 하루치가 나온다.
     * @return 저장했으면 true. 실패하면 받아 둔 것을 그대로 두고 false — 다음에 다시 그릴 때 또 받는다
     */
    static boolean fetch(Context c, TideWidgetStore.Point pt, long now) {
        try {
            JSONObject old = read(c, pt.id).optJSONObject("days"), days = new JSONObject();
            for (int d = 0; d <= 2; d++) {   // 서버 예측은 72시간 — 온전한 하루가 되는 모레까지
                String key = TideWidgetDay.key(now, d);
                JSONObject r = get(String.format(Locale.US, "%s?lat=%.5f&lon=%.5f&date=%s", API, pt.lat, pt.lon, key), null);
                if (!r.optBoolean("success") || r.isNull("km")) return false;   // 서버가 막 켜져 예측이 아직 없다
                if (r.getDouble("km") > FAR_KM) break;
                JSONArray hours = r.getJSONArray("hours");
                JSONObject was = old == null ? null : old.optJSONObject(key);
                if (hours.length() == 0) { if (was != null) days.put(key, was); continue; }
                int from = hours.getJSONObject(0).getInt("h");
                days.put(key, new JSONObject().put("s", join(was, "s", r.getJSONArray("slack"), from)).put("p", join(was, "p", r.getJSONArray("peak"), from))
                        .put("t", hours.getJSONObject(hours.length() - 1).getInt("h")));
            }
            AtomicFile f = file(c, pt.id);
            FileOutputStream os = f.startWrite();
            try {
                os.write(new JSONObject().put("at", now).put("days", days).toString().getBytes(StandardCharsets.UTF_8));
                f.finishWrite(os);
            } catch (IOException e) {
                f.failWrite(os);
                throw e;
            }
            return true;
        } catch (IOException | JSONException e) {
            Log.i("TideWidget", "정조 예측을 못 받음(다음에 다시): " + e);
            return false;
        }
    }

    private static JSONArray join(JSONObject was, String key, JSONArray fresh, int from) throws JSONException {
        List<double[]> f = new ArrayList<>();
        for (int i = 0; i < fresh.length(); i++) f.add(new double[]{fresh.getJSONObject(i).getInt("h"), fresh.getJSONObject(i).getDouble("s")});
        JSONArray out = new JSONArray();
        for (double[] x : TideWidgetDay.join(list(was, key), f, from)) out.put(new JSONArray().put((int) x[0]).put(x[1]));
        return out;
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
