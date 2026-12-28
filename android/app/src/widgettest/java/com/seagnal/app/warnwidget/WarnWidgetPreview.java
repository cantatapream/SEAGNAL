package com.seagnal.app.warnwidget;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.MotionEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import com.seagnal.app.R;

import java.lang.ref.WeakReference;

/**
 * 시험용 앱 첫 화면의 특보 위젯 미리보기 — 홈 화면에 놓는 것과 같은 코드로 그려서, 글자 크기를 바꾸면 그대로 따라 바뀐다
 * (사용자 2026-12-28 「글자크기를 누르먄 아래있는 화면들도 그 크기에 맞춰서 뱐화하도럭」). 보기만 하는 것이라 눌러도 아무 일이 없다.
 * 위젯과 같은 패키지에 둔 까닭: 그리는 함수가 패키지 안에서만 열린다.
 * [연계] ← WidgetTestActivity.warnPart · both.sh(글자 크기 단추) / → WarnWidgetProvider.view · WarnWidgetJob.page
 */
public class WarnWidgetPreview extends FrameLayout {

    private static final int ID = AppWidgetManager.INVALID_APPWIDGET_ID;   // 놓이지 않은 위젯
    private static WeakReference<WarnWidgetPreview> shown = new WeakReference<>(null);
    private final int wide, tall;
    private WebView web;
    private Bitmap map;

    public WarnWidgetPreview(Activity a) {
        super(a);
        DisplayMetrics d = getResources().getDisplayMetrics();
        wide = Math.round(d.widthPixels / d.density) - 48;   // 첫 화면의 양옆 여백 24dp 씩
        tall = wide * 783 / 505;   // 사용자가 정한 처음 크기(가로 전체×6칸)의 비율
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        shown = new WeakReference<>(this);
        load();
    }

    /** 글자 크기나 관심해역이 바뀌었다. */
    public static void redraw() { WarnWidgetPreview p = shown.get(); if (p != null) p.load(); }

    /** 제목 줄은 바로, 지도는 그림이 오는 대로 바꾼다(홈 화면의 위젯과 같은 차례). */
    @SuppressLint("SetJavaScriptEnabled")
    private void load() {
        WarnWidgetProvider.PREVIEW.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, wide);
        WarnWidgetProvider.PREVIEW.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, tall);
        show(true);
        close();
        int[] s = WarnWidgetProvider.mapSize(getContext(), ID);
        float dp = getResources().getDisplayMetrics().density;
        WebView w = web = new WebView(getContext());
        w.getSettings().setJavaScriptEnabled(true);
        w.getSettings().setDomStorageEnabled(true);
        w.getSettings().setTextZoom(100);
        w.addJavascriptInterface(new Object() {
            @JavascriptInterface public void picture(String dataUrl, String hits) {
                byte[] body = Base64.decode(dataUrl.substring(dataUrl.indexOf(',') + 1), Base64.DEFAULT);
                done(BitmapFactory.decodeByteArray(body, 0, body.length));
            }
            @JavascriptInterface public void fail(String why) { done(null); }
            private void done(Bitmap b) {
                post(() -> {
                    if (web != w) return;   // 그사이 다시 그리기 시작했다
                    close();
                    if (b != null) map = b;
                    // 놓인 위젯이 없으면 기준 시각을 적을 것이 없다 → 방금 받은 시각으로
                    if (WarnWidgetProvider.ids(getContext()).length == 0) WarnWidgetStore.checked(getContext(), b != null);
                    show(false);
                });
            }
        }, "SeagnalWarnWidget");
        w.layout(0, 0, Math.round(s[0] * dp), Math.round(s[1] * dp));
        w.loadUrl(WarnWidgetJob.page(getContext(), ID).build().toString());
    }

    private void show(boolean busy) {
        RemoteViews v = WarnWidgetProvider.view(getContext(), ID, busy);
        if (map != null) {
            v.setImageViewBitmap(R.id.warn_widget_map, map);
            v.setViewVisibility(R.id.warn_widget_message, View.GONE);
            v.setViewVisibility(R.id.warn_widget_busy, busy ? View.VISIBLE : View.GONE);
        }
        float dp = getResources().getDisplayMetrics().density;
        removeAllViews();
        addView(v.apply(getContext(), this), new LayoutParams(Math.round(wide * dp), Math.round(tall * dp)));
    }

    private void close() { if (web != null) web.destroy(); web = null; }

    @Override protected void onDetachedFromWindow() { super.onDetachedFromWindow(); close(); }
    @Override public boolean onInterceptTouchEvent(MotionEvent e) { return true; }
}
