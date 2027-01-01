package com.seagnal.app.widgettest;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 시험용 앱 안에서만 도는 작은 서버 — 위젯의 서버 쪽 코드를 운영 서버에 올리기 전에도 휴대폰에서 위젯을 써 보게 한다.
 *
 * 위젯 화면 파일(앱에 담아 둔 assets/widgettest)은 여기서 주고, 특보·예보·부이 자료와 나머지 파일은 운영 서버에서 받아 넘긴다.
 * 운영 서버에 아직 없는 /api/warn-widget/state 는 운영의 특보·부이 자료로 여기서 만든다.
 * 건수(/api/usage)는 운영에 보내지 않는다 — 시험이 통계에 섞이지 않게.
 *
 * ContentProvider 인 까닭: 앱이 어떤 까닭으로 깨어나든(위젯 갱신·창 열기) 다른 것보다 먼저 켜진다.
 * [연계] ← build.gradle widgettest 의 WARN_WIDGET_SERVER / → 운영 서버(읽기만)
 */
public class WidgetTestServer extends ContentProvider {

    private static final String TAG = "WidgetTestServer", LIVE = "https://seagnal-server.fly.dev";
    private static final int PORT = 17431;
    private final ExecutorService pool = Executors.newCachedThreadPool();

    @Override
    public boolean onCreate() {
        pool.execute(() -> {
            try (ServerSocket s = new ServerSocket(PORT, 50, InetAddress.getByName("127.0.0.1"))) {
                while (true) {
                    Socket c = s.accept();
                    pool.execute(() -> answer(c));
                }
            } catch (IOException e) { Log.e(TAG, "열지 못함", e); }
        });
        return true;
    }

    private void answer(Socket c) {
        try (Socket s = c) {
            s.setSoTimeout(15000);
            InputStream in = s.getInputStream();
            String[] first = line(in).split(" ");
            int size = 0;
            for (String h; !(h = line(in)).isEmpty(); ) if (h.toLowerCase(Locale.ROOT).startsWith("content-length:")) size = Integer.parseInt(h.substring(15).trim());
            for (int i = 0; i < size && in.read() >= 0; i++) { /* 보낸 내용은 쓰지 않는다 */ }
            if (first.length < 2 || !first[1].startsWith("/")) return;
            String path = first[1].split("\\?")[0];
            if (!"GET".equals(first[0])) { send(s, 200, "application/json", "{\"ok\":true}".getBytes()); return; }
            if (path.equals("/api/warn-widget/state")) { send(s, 200, "application/json", state().getBytes("UTF-8")); return; }
            try (InputStream file = getContext().getAssets().open("widgettest" + path)) {
                send(s, 200, path.endsWith(".html") ? "text/html; charset=utf-8" : path.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", all(file));
                return;
            } catch (FileNotFoundException e) { /* 담아 두지 않은 파일은 운영 서버에서 */ }
            HttpURLConnection h = live(first[1]);
            int code = h.getResponseCode();
            InputStream body = code < 400 ? h.getInputStream() : h.getErrorStream();
            send(s, code, h.getContentType(), body == null ? new byte[0] : all(body));
        } catch (Exception e) { Log.w(TAG, "응답 실패", e); }
    }

    /** 운영 서버의 services/warn_widget_signal.js state() 와 같은 꼴. */
    private static String state() throws Exception {
        JSONObject gale = json("/api/gale-status"), buoys = new JSONObject();
        String now = String.valueOf(json("/api/weather-alerts").getJSONObject("current")) + gale.optJSONArray("zones");
        SimpleDateFormat f = new SimpleDateFormat("yyyy.MM.dd HH:mm:ss", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        String old = f.format(new Date(System.currentTimeMillis() - 3 * 3600 * 1000L));
        String[][] lists = { { "/api/marine-buoys", "ws_1" }, { "/api/marine-wh-buoys", "" }, { "/api/marine-lh-buoys", "ws" } };
        for (String[] l : lists) {
            JSONArray rows = json(l[0]).optJSONArray("data");
            for (int i = 0; rows != null && i < rows.length(); i++) {
                JSONObject r = rows.getJSONObject(i);
                Object wave = num(r, "sig_wh"), wind = num(r, l[1]);
                if (r.optString("obs_tm").compareTo(old) < 0 || (wave == JSONObject.NULL && wind == JSONObject.NULL)) continue;
                buoys.put(r.optString("stn_id"), new JSONArray().put(wave).put(wind));
            }
        }
        return new JSONObject().put("fresh", gale.optBoolean("fresh")).put("at", System.currentTimeMillis())
                .put("sig", Integer.toHexString(now.hashCode())).put("buoys", buoys).toString();
    }

    private static Object num(JSONObject r, String key) {
        double v = r.optDouble(key, -99);
        return v <= -99 ? JSONObject.NULL : v;
    }

    private static JSONObject json(String path) throws Exception { return new JSONObject(new String(all(live(path).getInputStream()), "UTF-8")); }

    private static HttpURLConnection live(String path) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(LIVE + path).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(20000);
        return h;
    }

    private static void send(Socket s, int code, String type, byte[] body) throws IOException {
        OutputStream out = s.getOutputStream();
        out.write(("HTTP/1.1 " + code + " .\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
        out.write(body);
        out.flush();
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        for (int ch; (ch = in.read()) >= 0 && ch != '\n'; ) if (ch != '\r') b.append((char) ch);
        return b.toString();
    }

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        return out.toByteArray();
    }

    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
