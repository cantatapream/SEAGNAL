package com.seagnal.app.tidewidget;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.seagnal.app.BuildConfig;
import com.seagnal.app.R;

/**
 * 조석 위젯의 [＋]를 누르면 홈 화면 위에 뜨는 「지도만 있는 창」. 앱 본 화면(MainActivity)은 열지 않는다.
 *
 * 지도는 우리 서버의 tide_widget_pick.html 이다 — 앱 화면과 같은 주소라 즐겨찾기 저장소(localStorage)를 함께 쓴다.
 * (시험용 앱 tidetest 만 앱 안의 작은 서버를 가리킨다 — build.gradle TIDE_WIDGET_SERVER)
 * 다른 주소로는 옮겨 가지 못하게 막는다(window.SeagnalTideWidgetPick 을 우리 화면만 부르게).
 *
 * [연계] ← TideWidgetProvider(＋) / → client/tide_widget_pick.html · js/tide-widget/tide_widget_pick.js · TideWidgetStore
 */
public class TideWidgetPickActivity extends Activity {

    private static final String TAG = "TideWidget";
    private static final String URL = BuildConfig.TIDE_WIDGET_SERVER + "/tide_widget_pick.html";

    private WebView web;
    private View error, loading;
    private int widgetId;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setContentView(R.layout.tide_widget_pick);
        error = findViewById(R.id.tide_widget_pick_error);
        loading = findViewById(R.id.tide_widget_pick_loading);
        // 화면 끝까지 그리는 휴대폰에서 아래 단추가 내비게이션 막대에 가리지 않게
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.tide_widget_pick_root), (v, in) -> {
            Insets s = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(s.left, s.top, s.right, 0);
            findViewById(R.id.tide_widget_pick_sheet).setPadding(0, 0, 0, s.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        findViewById(R.id.tide_widget_pick_root).setOnClickListener(v -> finish());   // 창 바깥(어두운 곳)
        findViewById(R.id.tide_widget_pick_close).setOnClickListener(v -> finish());
        findViewById(R.id.tide_widget_pick_retry).setOnClickListener(v -> load());

        web = findViewById(R.id.tide_widget_pick_web);
        web.setBackgroundColor(0xFF161B2E);   // 화면이 오기 전에 하얗게 비지 않게
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);   // MainActivity 와 같다 — 글자 크기로 배치가 깨지지 않게
        web.addJavascriptInterface(new Bridge(), "SeagnalTideWidgetPick");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) failed();
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
                if (r.isForMainFrame()) failed();
            }
        });
        load();
    }

    private void load() {
        error.setVisibility(View.GONE);
        loading.setVisibility(View.VISIBLE);
        web.loadUrl(URL);
    }

    private void failed() {
        loading.setVisibility(View.GONE);
        error.setVisibility(View.VISIBLE);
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
        @JavascriptInterface public String state() throws Exception {
            return TideWidgetStore.state(getApplicationContext(), TideWidgetProvider.ids(getApplicationContext()).length);
        }
        @JavascriptInterface public boolean save(String json) {
            try {
                TideWidgetStore.save(getApplicationContext(), json, false);
                TideWidgetProvider.refresh(getApplicationContext());
                return true;
            } catch (Exception e) {
                Log.w(TAG, "지점 저장 실패", e);
                return false;
            }
        }
        /** 앱 설정 「글자 크기」 — 지도 창의 글자도 따라간다. 예: "large" */
        @JavascriptInterface public String font() { return TideWidgetStore.font(getApplicationContext()); }
        @JavascriptInterface public void picked(int id, boolean on) throws Exception {
            TideWidgetStore.picked(getApplicationContext(), id, on);
        }
        /** 지도와 지점이 다 나왔다 — 물결 고리를 거둔다. */
        @JavascriptInterface public void ready() { runOnUiThread(() -> loading.setVisibility(View.GONE)); }
        /** 추가한 지점을 이 위젯에 띄우고 창을 닫는다. 빼기만 했으면 0 — 띄울 곳은 그대로 둔다. */
        @JavascriptInterface public void done(int id) {
            if (id != 0 && widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) TideWidgetStore.select(getApplicationContext(), widgetId, id);
            TideWidgetProvider.refresh(getApplicationContext());
            runOnUiThread(TideWidgetPickActivity.this::finish);
        }
    }
}
