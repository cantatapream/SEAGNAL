package com.seagnal.app.warnwidget;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.net.Uri;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.seagnal.app.R;

import org.json.JSONArray;
import org.json.JSONException;

/**
 * 특보 위젯의 「지도 화면 맞추기」을 누르면 홈 화면 위에 뜨는 지도 창 — 손가락으로 옮기고 확대·축소한 뒤 「저장」을 누르면
 * 위젯이 그 중심점과 확대 정도로 바뀐다. 앱 본 화면(MainActivity)은 열지 않는다.
 *
 * 지도 칸의 가로세로 비율을 위젯과 같게 띄운다 — 창에서 본 그대로 위젯에 담기게.
 * 다른 주소로는 옮겨 가지 못하게 막는다(window.SeagnalWarnWidget 을 우리 화면만 부르게).
 *
 * [연계] ← WarnWidgetProvider(지도 화면 맞추기) / → client/warn_widget.html · js/warn-widget/warn_widget_run.js · WarnWidgetStore · WarnWidgetJob
 */
public class WarnWidgetMapActivity extends Activity {

    /** 지도 창의 제목 줄과 아래 단추 줄 높이(dp) — client/css/warn_widget.css #ww-head · #ww-bar 와 같다. */
    private static final int HEAD_AND_BAR_DP = 52 + 68;
    /** 가로로 납작한 위젯이어도 구역 팝업이 들어갈 만큼은 띄운다. */
    private static final int MIN_DP = 440;

    private WebView web;
    private View busy, error;
    private int widgetId;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setContentView(R.layout.warn_widget_map);
        busy = findViewById(R.id.warn_widget_map_busy);
        error = findViewById(R.id.warn_widget_map_error);
        findViewById(R.id.warn_widget_map_root).setOnClickListener(v -> finish());   // 창 바깥
        findViewById(R.id.warn_widget_map_close).setOnClickListener(v -> finish());
        findViewById(R.id.warn_widget_map_retry).setOnClickListener(v -> load());

        DisplayMetrics d = getResources().getDisplayMetrics();
        float wide = Math.min(d.widthPixels / d.density - 24, 480), tall = d.heightPixels / d.density - 72;
        int[] s = WarnWidgetProvider.mapSize(this, widgetId);
        View card = findViewById(R.id.warn_widget_map_card);
        card.setClipToOutline(true);
        ViewGroup.LayoutParams p = card.getLayoutParams();
        p.width = Math.round(wide * d.density);
        p.height = Math.round(Math.min(Math.max(wide * s[1] / s[0] + HEAD_AND_BAR_DP, MIN_DP), tall) * d.density);
        card.setLayoutParams(p);

        web = findViewById(R.id.warn_widget_map_web);
        web.setBackgroundColor(0);   // 화면이 뜨기 전에는 뒤의 로딩 표시가 보이게(카드가 같은 남색이다)
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setTextZoom(100);   // MainActivity 와 같다 — 글자 크기로 배치가 깨지지 않게
        web.addJavascriptInterface(new Bridge(), "SeagnalWarnWidget");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(WebView v, String url) { busy.setVisibility(View.GONE); }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) error.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
                if (r.isForMainFrame()) error.setVisibility(View.VISIBLE);
            }
        });
        load();
    }

    private void load() {
        error.setVisibility(View.GONE);
        busy.setVisibility(View.VISIBLE);
        web.loadUrl(Uri.parse(WarnWidgetJob.SERVER + "/warn_widget.html").buildUpon()
                .appendQueryParameter("view", WarnWidgetStore.view(this, widgetId)).appendQueryParameter("zones", WarnWidgetStore.zones(this))
                .appendQueryParameter("font", String.valueOf(WarnWidgetProvider.font(this))).build().toString());
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** 지도 화면이 부르는 함수들(자바스크립트 쪽 실은 화면 실과 다르다 — 화면을 만지는 것은 runOnUiThread). */
    private final class Bridge {
        /** 「저장」. @param json [경도, 위도, 폭 m, 높이 m]. 빈 목록 = 「관심해역」를 누른 그대로 저장 → 고정하지 않고 관심해역을 따라간다 */
        @JavascriptInterface public void pin(String json) throws JSONException {
            JSONArray a = new JSONArray(json);
            WarnWidgetStore.setView(getApplicationContext(), widgetId, a.length() == 0 ? "" : a.getDouble(0) + "," + a.getDouble(1) + "," + a.getInt(2) + "," + a.getInt(3));
            WarnWidgetProvider.busy(getApplicationContext(), widgetId);
            WarnWidgetJob.request(getApplicationContext(), false);
            runOnUiThread(() -> {
                finish();
            });
        }
        /** 창에서 새로 고침을 눌렀다 — 위젯도 함께 확인한다(건수는 창이 이미 셌다). */
        @JavascriptInterface public void refresh() { WarnWidgetJob.request(getApplicationContext(), false); }
        @JavascriptInterface public void close() { runOnUiThread(WarnWidgetMapActivity.this::finish); }
    }
}
