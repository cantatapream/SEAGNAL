package com.seagnal.app.tidetest;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.util.Log;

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
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 조석 시험용 앱 안에서만 도는 작은 서버 — ＋ 지도 창을 운영 서버에 올리기 전에도 휴대폰에서 위젯을 써 보게 한다.
 *
 * 지도 창 화면 파일(앱에 담아 둔 assets/tidetest)은 여기서 주고, 조석표·지도 그림과 나머지 파일은 운영 서버에서 받아 넘긴다(읽기만).
 * ContentProvider 인 까닭: 앱이 어떤 까닭으로 깨어나든(위젯 갱신·창 열기) 다른 것보다 먼저 켜진다.
 * [연계] ← build.gradle tidetest 의 TIDE_WIDGET_SERVER / → 운영 서버(읽기만)
 */
public class TideTestServer extends ContentProvider {

    private static final String TAG = "TideTestServer", LIVE = "https://seagnal-server.fly.dev";
    private static final int PORT = 17432;
    private static final String SEED = "[72,1,67,158,346]";   // assets/tide_seed.json 의 지점들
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
            if (!"GET".equals(first[0])) { send(s, 200, "application/json", null, "{\"ok\":true}".getBytes()); return; }
            try (InputStream file = getContext().getAssets().open("tidetest" + path)) {
                byte[] body = all(file);
                // 미리 넣은 지점(TideTestActivity.seed)을 지도 창의 즐겨찾기에도 — 없으면: ＋ 로 하나를 더하는 순간 다섯 곳이 사라진다
                if (path.endsWith("/tide_widget_pick.html")) body = new String(body, "UTF-8").replaceFirst("<head>", "<head><script>localStorage.seagnal_tide_fav_v1||(localStorage.seagnal_tide_fav_v1='" + SEED + "')</script>").getBytes("UTF-8");
                send(s, 200, path.endsWith(".html") ? "text/html; charset=utf-8" : path.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8", null, body);
                return;
            } catch (FileNotFoundException e) { /* 담아 두지 않은 파일은 운영 서버에서 */ }
            HttpURLConnection h = live(first[1]);
            int code = h.getResponseCode();
            InputStream body = code < 400 ? h.getInputStream() : h.getErrorStream();
            send(s, code, h.getContentType(), h.getHeaderField("Cache-Control"), body == null ? new byte[0] : all(body));
        } catch (Exception e) { Log.w(TAG, "응답 실패", e); }
    }

    private static HttpURLConnection live(String path) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(LIVE + path).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(20000);
        return h;
    }

    private static void send(Socket s, int code, String type, String cache, byte[] body) throws IOException {
        OutputStream out = s.getOutputStream();
        out.write(("HTTP/1.1 " + code + " .\r\nContent-Type: " + type + (cache == null ? "" : "\r\nCache-Control: " + cache) + "\r\nContent-Length: " + body.length + "\r\nConnection: close\r\n\r\n").getBytes("UTF-8"));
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
