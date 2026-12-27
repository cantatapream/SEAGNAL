package com.seagnal.app.warnwidget;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import com.seagnal.app.R;

/**
 * 특보 위젯의 구역 정보에서 부이·「기상예보」·「윈디로 보기」를 누르면 홈 화면 위에 뜨는 창.
 * 화면을 덮지 않고 위젯이 놓인 자리에 위젯 크기로 겹쳐 뜬다(사용자 2026-12-27 「전체화면으로 나와야하는거야?」). 바깥을 누르면 닫힌다.
 * 앱 본 화면은 열지 않는다. 내용은 앱의 팝업(기상청 단기·중기예보 · 윈디) 그대로다.
 *
 * 윈디 화면(남의 사이트)이 안에 들어가므로 앱 본체 함수를 웹에 내주지 않는다(addJavascriptInterface 없음).
 * 닫힘은 화면이 seagnal-widget://close 로 옮겨 가려는 것으로 안다.
 *
 * [연계] ← WarnWidgetProvider.openZone(주소를 data 로 준다) / → client/warn_widget_zone.html · js/warn-widget/warn_widget_zone.js
 */
public class WarnWidgetZoneActivity extends Activity {

    private WebView web;
    private View busy, error;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        setContentView(R.layout.warn_widget_zone);
        View root = findViewById(R.id.warn_widget_zone_root);
        root.setOnClickListener(v -> finish());
        root.addOnLayoutChangeListener((v, l, t, r, o, ol, ot, or, ob) -> { if (r - l != or - ol || o - t != ob - ot) v.post(this::place); });
        busy = findViewById(R.id.warn_widget_zone_busy);
        error = findViewById(R.id.warn_widget_zone_error);
        findViewById(R.id.warn_widget_zone_close).setOnClickListener(v -> finish());
        findViewById(R.id.warn_widget_zone_retry).setOnClickListener(v -> load());
        web = findViewById(R.id.warn_widget_zone_web);
        web.setBackgroundColor(0);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setTextZoom(100);   // MainActivity 와 같다
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;   // 안에 든 윈디 화면
                if ("seagnal-widget".equals(r.getUrl().getScheme())) finish();
                else if ("https".equals(r.getUrl().getScheme())) outside(r.getUrl());   // 「새 탭에서 열기」
                return true;
            }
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

    /**
     * 창을 위젯 자리에 맞춘다. 안드로이드는 위젯의 자리를 알려 주지 않고 「누른 단추의 자리」만 알려 준다 → 단추가 위젯 어디에 있는지로 거꾸로 셈한다.
     * 위젯이 작으면 내용이 읽히는 크기(300×300)까지 키우고, 화면 밖으로 나가지 않게 민다. 자리를 못 받으면 가운데.
     * [연계] ← onCreate / WarnWidgetProvider.openZone(spot) · 여백은 res/layout/warn_widget.xml 구역 정보와 같다
     */
    private void place() {
        View root = findViewById(R.id.warn_widget_zone_root), card = findViewById(R.id.warn_widget_zone_card);
        float dp = getResources().getDisplayMetrics().density;
        int[] size = WarnWidgetProvider.mapSize(this, getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID));
        int[] spot = getIntent().getIntArrayExtra("spot"), at = new int[2];
        Rect b = getIntent().getSourceBounds();
        root.getLocationOnScreen(at);
        float w = size[0] * dp, h = (WarnWidgetProvider.HEAD_DP + size[1]) * dp, x = (root.getWidth() - w) / 2, bottom = (root.getHeight() + h) / 2;
        if (b != null && spot != null) {
            float gap = (spot[1] == 2 ? 8 : 6) * dp, side = 22 * dp;   // 단추 사이 · 박스 바깥 여백 8 + 안쪽 여백 14
            w = 2 * side + spot[1] * b.width() + (spot[1] - 1) * gap;
            x = b.left - at[0] - side - spot[0] * (b.width() + gap);
            bottom = b.bottom - at[1] + spot[2] * dp;
        }
        float min = 300 * dp, edge = 8 * dp, wide = Math.min(Math.max(w, min), root.getWidth() - edge), tall = Math.min(Math.max(h, min), root.getHeight() - edge);
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) card.getLayoutParams();
        p.width = Math.round(wide);
        p.height = Math.round(tall);
        p.leftMargin = Math.round(Math.max(0, Math.min(x - (wide - w) / 2, root.getWidth() - wide)));
        p.topMargin = Math.round(Math.max(0, Math.min(bottom - tall, root.getHeight() - tall)));
        card.setLayoutParams(p);
        card.setClipToOutline(true);
        card.setVisibility(View.VISIBLE);
    }

    private void load() {
        error.setVisibility(View.GONE);
        busy.setVisibility(View.VISIBLE);
        web.loadUrl(getIntent().getDataString());
    }

    /** 휴대폰의 인터넷 앱(윈디 앱이 있으면 윈디 앱)으로 연다. */
    private void outside(Uri url) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
        catch (ActivityNotFoundException e) { Toast.makeText(this, "인터넷 앱을 찾지 못했습니다", Toast.LENGTH_SHORT).show(); }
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
}
