package com.seagnal.app.widgetstats;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.os.Bundle;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 「지금 이 휴대폰에 놓인 우리 위젯 목록」을 서버에 알린다 — 관리자 센터 「종합 통계 → 위젯」의 바탕.
 *
 * 목록이 지난번과 다르거나, 같아도 하루가 지났으면 보낸다. 「놓았다/지웠다」를 하나씩 알리지 않고 목록을 통째로 보내므로
 * 한 번 못 보내도 다음 소식에서 맞춰진다. 위젯을 한 번도 놓지 않은 휴대폰은 아무것도 보내지 않는다.
 * 보내는 것: 앱이 쓰는 임의 기기 번호 · 위젯 종류와 크기 · 글자 크기. 위치·조석 지점 이름은 보내지 않는다.
 *
 * 위젯마다의 코드를 모르고도 돈다 — 이 앱이 가진 위젯 본체를 안드로이드에 물어 이름으로 보낸다. 새 위젯은 서버의 이름표만 늘리면 된다.
 *
 * [연계] ← WidgetStatsReceiver(위젯이 바뀌었다는 신호) · WidgetStatsPlugin(앱을 열었을 때)
 *        → POST /api/widget-state (local_server/routes/usage.js → services/widget_installs.js)
 */
public class WidgetStatsJob extends JobService {

    private static final String TAG = "WidgetStats";
    private static final int JOB_ID = 74303;   // 특보 위젯 74301 · 조석 위젯 74302
    private static final String APP_ID = "com.seagnal.app";   // 시험용 앱(이름이 다르다)은 보내지 않는다
    private static final String URL_STATE = "https://seagnal-server.fly.dev/api/widget-state";
    private static final long SETTLE_MS = 30 * 1000L;         // 크기를 끌어서 바꾸는 동안 여러 번 보내지 않게 잠깐 모은다
    private static final long DAY_MS = 20 * 60 * 60 * 1000L;  // 「하루 한 번」 — 24시간으로 두면 매일 조금씩 밀려 하루를 건너뛴다

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widget_stats", Context.MODE_PRIVATE); }

    /** 앱 화면이 넘긴 기기 번호·글자 크기(small·medium·large)를 적어 두고, 보낼 것이 있으면 보낸다. */
    static void device(Context c, String id, String font) {
        prefs(c).edit().putString("id", id).putString("font", font).apply();
        request(c);
    }

    /** 보낼 것이 있으면 부탁한다(인터넷이 되는 대로 돈다). 자주 불러도 된다. */
    static void request(Context c) {
        if (!APP_ID.equals(c.getPackageName()) || prefs(c).getString("id", "").isEmpty()) return;
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (s == null || s.getPendingJob(JOB_ID) != null || due(c) == null) return;
        s.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(c, WidgetStatsJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(SETTLE_MS).build());
    }

    /** 지금 보내야 할 본문. 보낼 것이 없으면 null(같은 내용을 오늘 이미 보냈다 · 놓은 위젯이 없고 그것을 이미 알렸다). */
    static String due(Context c) {
        SharedPreferences p = prefs(c);
        String sent = p.getString("sent", "");
        try {
            JSONArray ws = widgets(c);
            // 위젯이 없는 휴대폰: 있던 것을 지웠을 때만 한 번 알린다
            if (ws.length() == 0 && !p.getBoolean("had", false)) return null;
            Configuration f = c.getResources().getConfiguration();
            String body = new JSONObject().put("font", p.getString("font", "medium"))
                    .put("sw", Math.min(f.screenWidthDp, f.screenHeightDp)).put("sh", Math.max(f.screenWidthDp, f.screenHeightDp))
                    .put("ws", ws).toString();
            long ago = System.currentTimeMillis() - p.getLong("sent_at", 0);
            return body.equals(sent) && ago >= 0 && ago < DAY_MS ? null : body;
        } catch (JSONException e) {
            Log.w(TAG, "위젯 목록을 만들지 못함", e);
            return null;
        }
    }

    /** 이 앱의 위젯 가운데 홈 화면에 놓인 것들. 예: [{"i":7,"c":"WarnWidgetProvider","w":350,"h":452}] */
    private static JSONArray widgets(Context c) throws JSONException {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        JSONArray out = new JSONArray();
        for (AppWidgetProviderInfo info : m.getInstalledProviders()) {
            if (!info.provider.getPackageName().equals(c.getPackageName())) continue;
            String name = info.provider.getClassName();
            for (int id : m.getAppWidgetIds(info.provider)) {
                Bundle o = m.getAppWidgetOptions(id);
                // 세로로 든 화면의 크기 = 가장 좁은 폭 · 가장 높은 높이
                out.put(new JSONObject().put("i", id).put("c", name.substring(name.lastIndexOf('.') + 1))
                        .put("w", o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)).put("h", o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)));
            }
        }
        return out;
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        Context c = getApplicationContext();
        new Thread(() -> {
            boolean again = false;
            String body = due(c);
            if (body != null) {
                try {
                    // 서버가 이 번호를 아직 모르면(ok:false) 적지 않는다 — 다음 신호 때 다시 보낸다
                    if (send(prefs(c).getString("id", ""), body)) {
                        boolean had = new JSONObject(body).getJSONArray("ws").length() > 0;
                        prefs(c).edit().putString("sent", body).putLong("sent_at", System.currentTimeMillis()).putBoolean("had", had).apply();
                    }
                } catch (Exception e) {
                    Log.w(TAG, "위젯 목록 보내기 실패 — 나중에 다시", e);
                    again = true;
                }
            }
            jobFinished(params, again);
        }, "widget-stats").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }   // 통신이 끊겼다 — 다시 붙으면 처음부터

    /** @return 서버가 받았으면 true */
    private static boolean send(String deviceId, String body) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(URL_STATE).openConnection();
        try {
            h.setConnectTimeout(15000);
            h.setReadTimeout(15000);
            h.setRequestMethod("POST");
            h.setRequestProperty("Content-Type", "application/json");
            h.setRequestProperty("X-Device-Id", deviceId);   // 주소에 싣지 않는다(주소는 서버·중간 장비 기록에 남는다)
            h.setDoOutput(true);
            h.getOutputStream().write(body.getBytes("UTF-8"));
            try (InputStream in = h.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[512];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                return new JSONObject(out.toString("UTF-8")).optBoolean("ok");
            }
        } finally {
            h.disconnect();
        }
    }
}
