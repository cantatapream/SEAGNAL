package com.seagnal.app.warnwidget;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import com.seagnal.app.R;

/**
 * 특보 위젯의 구역 정보에서 부이·「기상예보」·「윈디로 보기」를 누르면 홈 화면 위에 뜨는 창.
 * 휴대폰 화면 한가운데에 뜨고 뒤의 홈 화면은 어두워지지 않는다(사용자 2026-12-27). 창의 크기·자리는 웹 쪽(warn_widget_zone.html)이 정한다.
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
