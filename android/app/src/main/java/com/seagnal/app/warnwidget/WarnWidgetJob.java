package com.seagnal.app.warnwidget;

import android.annotation.SuppressLint;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.seagnal.app.BuildConfig;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayDeque;
import java.util.Locale;

/**
 * 특보 위젯의 뒷일 — 서버에 「특보가 바뀌었나」를 묻고, 바뀌었으면 지도 그림을 새로 만들어 위젯에 넣는다.
 *
 * 그림은 화면에 보이지 않는 웹 화면(client/warn_widget.html?w=…)이 앱과 같은 색칠 부품으로 그려 준다.
 * 색·점선·빗금 규칙을 여기에 또 적지 않으려는 것이다 — 앱의 지도가 바뀌면 위젯도 함께 바뀐다.
 *
 * [차례] ① GET /api/warn-widget/state ② 지문·크기·고정 화면이 그림과 다른 위젯만 하나씩 그리기 ③ 확인 시각 적기
 * [연계] ← WarnWidgetProvider · WarnWidgetMapActivity · LocationAlertMessagingService(신호) / → client/js/warn-widget/warn_widget_run.js
 */
public class WarnWidgetJob extends JobService {

    private static final String TAG = "WarnWidget";
    static final String SERVER = BuildConfig.WARN_WIDGET_SERVER;   // 앱 서버. 시험용 앱(widgettest)만 휴대폰 안의 WidgetTestServer
    private static final int JOB_ID = 74301;
    private static final long PAGE_MS = 90 * 1000L;

    // 아래 셋은 화면 실(main thread)에서만 만진다. 도는 중에 같은 번호로 또 예약하면 안드로이드가 도는 일을 끊으므로, 끝난 뒤 한 번 더 돈다.
    private static boolean running, again, byHand;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ArrayDeque<Integer> todo = new ArrayDeque<>();
    private JobParameters params;
    private WebView web;
    private String sig = "", reason = "";
    private boolean ok;

    /**
     * 확인을 부탁한다(인터넷이 되는 대로 돈다). 위젯이 하나도 없으면 아무것도 하지 않는다.
     * @param hand 사람이 새로 고침을 눌렀나 — 특보가 그대로여도 다시 그리고, 정보 제공 1건으로 센다
     */
    public static void request(Context context, boolean hand) {
        Context c = context.getApplicationContext();
        new Handler(Looper.getMainLooper()).post(() -> {
            if (WarnWidgetProvider.ids(c).length == 0) return;
            byHand |= hand;
            if (running) { again = true; return; }
            schedule(c);
        });
    }

    private static void schedule(Context c) {
        JobInfo.Builder b = new JobInfo.Builder(JOB_ID, new ComponentName(c, WarnWidgetJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
        if (byHand && Build.VERSION.SDK_INT >= 31) b.setExpedited(true);   // 누른 것은 미루지 않고 바로
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        // 하루 몫을 다 쓰면 거절된다(RESULT_FAILURE) → 보통 일로 다시 부탁한다
        if (s != null && s.schedule(b.build()) != JobScheduler.RESULT_SUCCESS && byHand && Build.VERSION.SDK_INT >= 31) s.schedule(b.setExpedited(false).build());
    }

    @Override
    public boolean onStartJob(JobParameters p) {
        params = p;
        running = true;
        boolean hand = byHand;
        byHand = false;
        new Thread(() -> {
            JSONObject state = null;
            try { state = fetchState(); } catch (Exception e) { Log.w(TAG, "특보 확인 실패", e); }
            JSONObject s = state;
            main.post(() -> plan(s, hand));
        }, "warn-widget").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters p) {
        params = null;
        closeWeb();
        running = false;
        WarnWidgetProvider.drawAll(this, false);   // 끊겼는데 「불러오는 중」이 남지 않게
        return true;   // 다 못 했으면 나중에 다시
    }

    private static JSONObject fetchState() throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(SERVER + "/api/warn-widget/state").openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(15000);
        try (InputStream in = h.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new JSONObject(out.toString("UTF-8"));
        } finally {
            h.disconnect();
        }
    }

    /** 다시 그릴 위젯을 고른다. */
    private void plan(JSONObject state, boolean hand) {
        if (params == null) return;
        ok = state != null && state.optBoolean("fresh");
        if (ok) {
            sig = state.optString("sig");
            WarnWidgetStore.setBuoys(this, state.optJSONObject("buoys"));
            for (int id : WarnWidgetProvider.ids(this)) {
                String old = WarnWidgetStore.drawn(this, id);
                if (!hand && old.equals(key(id))) continue;
                todo.add(id);
                // 처음 그리는 것·크기나 화면만 바뀐 것은 세지 않는다
                if (!old.isEmpty() && !old.startsWith(sig + "|")) reason = "update";
            }
            if (hand) reason = "refresh";
        }
        next();
    }

    private String key(int id) {
        int[] s = WarnWidgetProvider.mapSize(this, id);
        String view = WarnWidgetStore.view(this, id);
        return sig + "|" + s[0] + "x" + s[1] + "|" + (view.isEmpty() ? WarnWidgetStore.zones(this) : view) + "|" + WarnWidgetProvider.font(this, id);
    }

    private void next() {
        closeWeb();
        if (params == null) return;
        Integer id = todo.poll();
        if (id != null) { render(id); return; }
        WarnWidgetStore.checked(this, ok);
        WarnWidgetProvider.drawAll(this, false);
        JobParameters p = params;
        params = null;
        running = false;
        jobFinished(p, false);
        if (again) { again = false; schedule(getApplicationContext()); }
    }

    /** 지도 그림을 만드는 웹 화면의 주소. [연계] ← render · 시험용 앱의 WarnWidgetPreview */
    static Uri.Builder page(Context c, int id) {
        int[] s = WarnWidgetProvider.mapSize(c, id);
        return Uri.parse(SERVER + "/warn_widget.html").buildUpon()
                .appendQueryParameter("w", String.valueOf(s[0])).appendQueryParameter("h", String.valueOf(s[1]))
                .appendQueryParameter("px", String.format(Locale.US, "%.3f", WarnWidgetProvider.scale(c, s)))
                .appendQueryParameter("view", WarnWidgetStore.view(c, id)).appendQueryParameter("zones", WarnWidgetStore.zones(c))
                .appendQueryParameter("font", String.valueOf(WarnWidgetProvider.font(c, id)));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void render(int id) {
        int[] s = WarnWidgetProvider.mapSize(this, id);
        String key = key(id);
        Uri.Builder u = page(this, id);
        if (!reason.isEmpty()) u.appendQueryParameter("count", reason);
        reason = "";   // 위젯이 여럿이어도 휴대폰마다 1건

        WebView w;
        try { w = new WebView(this); }
        catch (RuntimeException e) { Log.w(TAG, "웹 화면을 만들지 못함", e); ok = false; todo.clear(); next(); return; }   // 웹뷰 업데이트 중 등
        web = w;
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setDomStorageEnabled(true);
        w.getSettings().setTextZoom(100);
        w.addJavascriptInterface(new Object() {
            @JavascriptInterface public void picture(String dataUrl, String hits) {
                boolean saved = false;
                try {
                    save(WarnWidgetStore.hitsFile(WarnWidgetJob.this, id), hits.getBytes("UTF-8"));
                    save(WarnWidgetStore.picture(WarnWidgetJob.this, id), Base64.decode(dataUrl.substring(dataUrl.indexOf(',') + 1), Base64.DEFAULT));
                    saved = true;
                } catch (IOException | RuntimeException e) { Log.w(TAG, "그림 저장 실패", e); }
                boolean good = saved;
                main.post(() -> done(w, id, good ? key : null));
            }
            @JavascriptInterface public void fail(String why) {
                Log.w(TAG, "그림 만들기 실패: " + why);
                main.post(() -> done(w, id, null));
            }
        }, "SeagnalWarnWidget");
        // 웹 화면이 부른 자리에서 그 웹 화면을 없애면 앱이 죽을 수 있다 → 돌아간 뒤에 없앤다(main.post)
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) main.post(() -> done(v, id, null)); }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) main.post(() -> done(v, id, null)); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { main.post(() -> done(v, id, null)); return true; }
        });
        float dp = getResources().getDisplayMetrics().density;
        w.layout(0, 0, Math.round(s[0] * dp), Math.round(s[1] * dp));
        w.loadUrl(u.build().toString());
        main.postDelayed(() -> done(w, id, null), PAGE_MS);
    }

    /** 위젯 하나의 그림이 끝났다. @param key 그린 내용(실패면 null — 다음 확인 때 다시 그린다) */
    private void done(WebView w, int id, String key) {
        if (web != w) return;   // 이미 끝난 웹 화면의 늦은 답
        if (key != null) WarnWidgetStore.setDrawn(this, id, key); else ok = false;
        next();
    }

    private void closeWeb() {
        if (web != null) web.destroy();
        web = null;
    }

    /** 다 쓴 뒤 이름을 바꿔 넣는다 — 쓰는 도중의 반쪽 그림이 위젯에 나오지 않게. */
    private static void save(File to, byte[] body) throws IOException {
        File tmp = new File(to.getPath() + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(body); }
        if (!tmp.renameTo(to)) throw new IOException("이름 바꾸기 실패");
    }

    /** 위젯 안에서 구역을 누른 것을 정보 제공 건수에 센다(앱·지도 창과 같은 창구). 못 보내면 그만둔다 — 건수 때문에 다시 시도하지 않는다. */
    static void countZone(String deviceId) {
        try {
            HttpURLConnection h = (HttpURLConnection) new URL(SERVER + "/api/usage").openConnection();
            h.setConnectTimeout(5000);
            h.setReadTimeout(5000);
            h.setRequestMethod("POST");
            h.setRequestProperty("Content-Type", "application/json");
            h.setDoOutput(true);
            h.getOutputStream().write(new JSONObject().put("deviceId", deviceId).put("feature", "widget.warn_zone").toString().getBytes("UTF-8"));
            h.getResponseCode();
            h.disconnect();
        } catch (Exception e) {
            Log.w(TAG, "건수 보내기 실패", e);
        }
    }
}
