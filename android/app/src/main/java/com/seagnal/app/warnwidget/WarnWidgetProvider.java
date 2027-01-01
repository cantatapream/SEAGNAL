package com.seagnal.app.warnwidget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.AbsoluteSizeSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.LineHeightSpan;
import android.text.style.StyleSpan;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.google.firebase.messaging.FirebaseMessaging;
import com.seagnal.app.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * 홈 화면 「전국 특보현황」 위젯 — 특보 지도 그림 한 장과 확인 시각, 새로 고침 단추.
 *
 * [누르면] 특보 구역 = 위젯 아래쪽에 발표·발효·해제예정(창을 열지 않는다 — 사용자 2026-12-27 「바로 그 위젯 안에서 표시」) ·
 *          그 아래 부이 이름 단추 = 그 부이의 관측 창(WarnWidgetZoneActivity) ·
 *          「기상예보」·「윈디로 보기」 = 그 바다의 예보 창(WarnWidgetZoneActivity) ·
 *          「지도 화면 맞추기」 = 중심점과 확대 정도를 고르는 지도 창(WarnWidgetMapActivity) · 동그란 화살표 = 새로 고침
 *          위젯은 어디를 눌렀는지 알려 주지 않는다 → 지도 위에 보이지 않는 칸을 깔고 칸마다 구역을 정해 둔다(addHits).
 * [새로 고치는 때] 서버가 「특보가 바뀌었다」는 신호를 보낼 때 · 휴대폰을 쓰는 동안 약 10분마다(휴대폰을 깨우지 않는다 — 몇 분 늦을 수 있다) ·
 *                  크기를 바꿀 때 · 화면을 고정할 때 · 새로 고침을 누를 때. 특보·크기·화면이 그대로면 그림은 다시 그리지 않는다.
 * [못 받았을 때] 옛 그림을 두고 「확인 못 함」과 마지막으로 확인한 시각을 적는다 — 「특보 없음」으로 보이지 않게.
 * [크기] 칸 수를 고르지 않는다. 홈 화면이 4칸이든 5칸이든 알려 주는 실제 크기(dp)로 그린다.
 *
 * [연계] → WarnWidgetJob(받고 그리기) · WarnWidgetStore ← AndroidManifest.xml receiver · 서버 services/warn_widget_signal.js(FCM 주제 warn_widget)
 */
public class WarnWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "WarnWidget";
    private static final String TOPIC = "warn_widget";
    private static final String ACTION_TICK = "com.seagnal.app.warnwidget.TICK";
    private static final String ACTION_REFRESH = "com.seagnal.app.warnwidget.REFRESH";
    private static final String ACTION_ZONE = "com.seagnal.app.warnwidget.ZONE";
    private static final String EXTRA_ZONE = "zone";
    /** 누름 칸의 너비 — 칸 1·2·4·8·16·32개짜리. 너비를 코드로 정하는 것은 안드로이드 12부터라 모양 파일을 나눠 둔다. */
    private static final int[] CELLS = { R.layout.warn_widget_cell1, R.layout.warn_widget_cell2, R.layout.warn_widget_cell4,
            R.layout.warn_widget_cell8, R.layout.warn_widget_cell16, R.layout.warn_widget_cell32 };
    private static final long TICK_MS = 10 * 60 * 1000L;
    /** 이보다 오래 확인하지 못했으면 실패 기록이 없어도 「확인 못 함」(인터넷이 끊겨 확인을 시작조차 못 한 때). */
    private static final long OLD_MS = 90 * 60 * 1000L;
    /** 제목 줄 높이(배율 1) — res/layout/warn_widget.xml 의 처음 값과 같다. 실제 높이는 headDp. */
    private static final int HEAD_DP = 52;
    /** 특보 이름 배지 높이 — 구역 이름 글자 높이와 같게. res/layout/warn_widget.xml 과 같다. */
    private static final int BADGE_DP = 18;
    /** 부이 단추 — 한 줄에 넷, 두 줄까지(한 바다에 많아야 6곳). 모양은 res/layout/warn_widget_buoy.xml. */
    private static final int[] BUOYS = { R.id.warn_widget_buoy1, R.id.warn_widget_buoy2, R.id.warn_widget_buoy3, R.id.warn_widget_buoy4,
            R.id.warn_widget_buoy5, R.id.warn_widget_buoy6 };

    /** 지금 홈 화면에 놓인 특보 위젯 번호들. */
    static int[] ids(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, WarnWidgetProvider.class));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        // 처음 놓을 때 · 휴대폰을 다시 켰을 때 · 앱을 업데이트했을 때 · 30분마다. 다시 켜면 알람이 지워지므로 여기서 다시 건다.
        try { FirebaseMessaging.getInstance().subscribeToTopic(TOPIC); }
        catch (RuntimeException e) { Log.w(TAG, "신호 받기 등록 실패 — 10분 확인만으로 돈다", e); }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.setInexactRepeating(AlarmManager.RTC, System.currentTimeMillis() + TICK_MS, TICK_MS, broadcast(c, ACTION_TICK));
        drawAll(c, false);
        WarnWidgetJob.request(c, false);
        changed(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) {
        draw(c, id, false);
        WarnWidgetJob.request(c, false);
        changed(c);
    }

    @Override
    public void onDeleted(Context c, int[] ids) { for (int id : ids) WarnWidgetStore.forget(c, id); changed(c); }

    /** 놓은 위젯이 바뀌었다고 위젯 통계에 알린다. 받는 쪽이 없으면 아무 일도 없다. [연계] → widgetstats/WidgetStatsReceiver(PR #1868) */
    private static void changed(Context c) { c.sendBroadcast(new Intent("com.seagnal.app.WIDGET_CHANGED").setPackage(c.getPackageName())); }

    @Override
    public void onDisabled(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(broadcast(c, ACTION_TICK));
        try { FirebaseMessaging.getInstance().unsubscribeFromTopic(TOPIC); }
        catch (RuntimeException e) { Log.w(TAG, "신호 받기 해제 실패", e); }
    }

    @Override
    public void onReceive(Context c, Intent i) {
        boolean byHand = ACTION_REFRESH.equals(i.getAction());
        if (byHand || ACTION_TICK.equals(i.getAction())) {
            if (byHand) busy(c, ids(c)); else drawAll(c, false);
            WarnWidgetJob.request(c, byHand);
            return;
        }
        if (ACTION_ZONE.equals(i.getAction())) {
            showZone(c, i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID), i.getIntExtra(EXTRA_ZONE, -1));
            return;
        }
        super.onReceive(c, i);
    }

    /**
     * 앱에서 고른 관심해역이 바뀌었다 — 화면을 따로 저장하지 않은 위젯만 그 바다에 맞춰 다시 그린다.
     * 예: setZones(c, "제주도남부앞바다,제주도서부앞바다") · setZones(c, "") → 전국
     * [연계] ← WarnWidgetPlugin(앱) · 시험용 앱 WidgetTestActivity / → WarnWidgetJob
     */
    public static void setZones(Context c, String names) {
        if (names.equals(WarnWidgetStore.zones(c))) return;
        WarnWidgetStore.setZones(c, names);
        for (int id : ids(c)) if (WarnWidgetStore.view(c, id).isEmpty()) busy(c, id);
        WarnWidgetJob.request(c, false);
    }

    /** 앱 설정 「글자 크기」가 바뀌었다 — 글자는 바로, 지도 위 이름은 그림을 새로 받는 대로 바뀐다. @param size small·medium·large [연계] ← WarnWidgetPlugin(앱) · 시험용 앱 */
    public static void setFont(Context c, String size) {
        if (size == null || size.equals(WarnWidgetStore.font(c))) return;
        WarnWidgetStore.setFont(c, size);
        busy(c, ids(c));
        WarnWidgetJob.request(c, false);
    }

    /** 앱이 이 휴대폰에서 쓰는 기준 글자(px) — client/js/core/app_init.js FontSizeManager.apply 와 같은 셈. 예: 폭 411dp·보통 → 17 */
    static int rem(Context c) { String f = WarnWidgetStore.font(c); return baseRem(c) + ("small".equals(f) ? 0 : "large".equals(f) ? 4 : 2); }
    private static int baseRem(Context c) {
        int w = c.getResources().getConfiguration().smallestScreenWidthDp;
        return w < 360 ? 13 : w < 400 ? 14 : w < 431 ? 15 : 16;
    }
    /** 글자 배율 — 「작게」가 1(앱 지도 글자와 같은 규칙, MapFont). 예: 폭 411dp 에서 보통 1.13 · 크게 1.27 */
    static float font(Context c) { return rem(c) / (float) baseRem(c); }

    /**
     * 위젯 글자를 더 키우는 배율 — 화면을 촘촘하게 쓰는 휴대폰은 같은 가로 전체도 500dp 가 넘어, 같은 dp 의 글자가 눈에 작다(조석 위젯 TideWidgetDay.font 와 같은 기준 370).
     * 사용자 2026-12-28 「특보현황은 글짜크기 설정해놓은것을 안따라가는거니?」 — 그 휴대폰에서 이 위젯만 이 보정이 없었다. 예: 폭 367 → 1 · 폭 505 → 1.36
     */
    static float zoom(Context c, int id) { return Math.max(1, width(c, id) / 370f); }
    /** 위젯 안 글자 배율 = 앱 설정 「글자 크기」 × 폭 보정. 1.8 을 넘지 않는다. 예: 폭 505·보통 → 1.54 */
    static float font(Context c, int id) { return Math.min(1.8f, font(c) * zoom(c, id)); }
    /** 높이가 정해진 자리(부이 단추 44dp)에 글자 두 줄이 들어가는 끝 배율. */
    private static final float TWO_LINES = 1.4f;
    /** 제목 줄 안의 배율. 1.5 를 넘으면 제목 줄이 지도를 너무 가린다. */
    private static float headScale(Context c, int id) { return Math.min(1.5f, font(c, id)); }
    /** 제목 줄 높이(dp) — 글자 배율을 따라 커진다. 예: 폭 367·작게 → 52 · 폭 505·보통 → 78 */
    private static int headDp(Context c, int id) { return Math.round(HEAD_DP * headScale(c, id)); }

    /** 놓인 위젯을 모두 다시 그린다. @param busy 새로 고치는 중 표시 */
    static void drawAll(Context c, boolean busy) { for (int id : ids(c)) draw(c, id, busy); }

    /**
     * 「불러오는 중」 표시를 켠다(끄는 것은 WarnWidgetJob 이 끝날 때 — 성공이든 실패든).
     * 인터넷이 끊겨 있으면 확인이 시작되지 않아 표시가 계속 돌게 되므로, 켜지 않고 「확인 못 함」으로 적는다. 연결되면 부탁해 둔 확인이 돈다.
     * [연계] ← 새로 고침 · WarnWidgetMapActivity 「저장」
     */
    static void busy(Context c, int... ids) {
        ConnectivityManager net = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        if (net != null && net.getActiveNetwork() == null) { WarnWidgetStore.checked(c, false); drawAll(c, false); return; }
        for (int id : ids) draw(c, id, true);
    }

    /** 홈 화면에 놓지 않고 앱 화면에 보여 주는 위젯(번호 0)의 크기. [연계] ← 시험용 앱의 WarnWidgetPreview */
    static final Bundle PREVIEW = new Bundle();
    private static Bundle options(Context c, int id) { return id == AppWidgetManager.INVALID_APPWIDGET_ID ? PREVIEW : AppWidgetManager.getInstance(c).getAppWidgetOptions(id); }

    /**
     * 위젯의 가로 크기(dp). 못 받으면 처음 크기로 본다. 예: 가로 전체 → 367
     * [연계] zoom()·mapSize() 가 함께 쓴다. zoom() 이 mapSize() 를 부르면 안 된다 — mapSize() 는 제목 줄 높이를, 제목 줄 높이는 zoom() 을 불러 끝없이 돈다(2026-12-28 14번째 시험용 앱에서 지도가 안 나온 까닭).
     */
    private static int width(Context c, int id) {
        int w = options(c, id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        return w > 0 ? Math.max(w, 120) : 340;
    }

    /** 위젯 안에서 지도가 차지하는 크기(dp). 세로 화면의 실제 크기 = 최소 너비 × 최대 높이. 못 받으면 처음 크기로 본다. */
    static int[] mapSize(Context c, int id) {
        int h = options(c, id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new int[] { width(c, id), h > 0 ? Math.max(h - headDp(c, id), 80) : 340 };
    }

    /** 그림의 선명도(dp 하나에 몇 점). 위젯에 넘길 수 있는 그림 크기에 한도(화면의 1.5배)가 있어 화면 크기를 넘지 않게 한다. */
    static float scale(Context c, int[] size) {
        DisplayMetrics d = c.getResources().getDisplayMetrics();
        return (float) Math.min(Math.min(d.density, 3f), Math.sqrt((double) d.widthPixels * d.heightPixels / size[0] / size[1]));
    }

    static void draw(Context c, int id, boolean busy) {
        RemoteViews v = view(c, id, busy);
        try { AppWidgetManager.getInstance(c).updateAppWidget(id, v); }
        catch (RuntimeException e) { Log.w(TAG, "위젯 " + id + " 표시 실패", e); }
    }

    /** 위젯 하나의 화면. @param busy 새로 고치는 중 표시 [연계] ← draw · 시험용 앱의 WarnWidgetPreview */
    static RemoteViews view(Context c, int id, boolean busy) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.warn_widget);
        v.setOnClickPendingIntent(R.id.warn_widget_open, openMap(c, id));
        v.setOnClickPendingIntent(R.id.warn_widget_refresh, broadcast(c, ACTION_REFRESH));
        // 누를 것이 없는 자리(제목 줄의 빈 곳)를 비워 두면 누름이 홈 화면 앱으로 넘어가 우리 앱이 열린다(조석 위젯에서 사용자 삼성 휴대폰 확인 2026-12-28) → 제목과 같게 「정보 닫기」
        v.setOnClickPendingIntent(android.R.id.background, zone(c, id, -1));
        v.setInt(R.id.warn_widget_head, "setImageAlpha", 255 * (100 - WarnWidgetStore.clear(c, id)) / 100);

        long at = WarnWidgetStore.okAt(c);
        boolean bad = WarnWidgetStore.failed(c) || (at > 0 && System.currentTimeMillis() - at > OLD_MS);
// 제목 아래 기준 일시 「12.27.(일) 16:05 기준」
        String when = busy ? "확인 중" : bad ? "확인 못 함" + (at > 0 ? " · " + basis(at, "MM.dd. HH:mm") : "") : at > 0 ? basis(at, "MM.dd.(E) HH:mm 기준") : "";
        head(c, id, v, when);
        dp(v, R.id.warn_widget_message, 14 * headScale(c, id));
        v.setTextViewText(R.id.warn_widget_time, when);
        v.setTextColor(R.id.warn_widget_time, bad && !busy ? 0xFFFFD54F : 0xFFB6C2D6);

        Bitmap map = BitmapFactory.decodeFile(WarnWidgetStore.picture(c, id).getPath());
        v.setViewVisibility(R.id.warn_widget_message, map == null ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.warn_widget_message, bad ? "특보를 불러오지 못했습니다.\n인터넷 연결을 확인하고 새로 고침을 눌러 주세요." : "");
        v.setViewVisibility(R.id.warn_widget_busy, busy || (map == null && !bad) ? View.VISIBLE : View.GONE);
        if (map != null) v.setImageViewBitmap(R.id.warn_widget_map, Build.VERSION.SDK_INT < 31 ? roundBottom(c, map) : map);
        if (map != null) addHits(c, id, v);
        return v;
    }

    /**
     * 제목 줄의 높이·글자·단추 크기. 단추 = 부이 단추와 같은 바탕, 높이 35 (× 배율).
     * 폭이 모자라면 차례로: 「지도 화면 맞추기」 → 「지도 맞추기」 → 조금 작게 → 그림만 → 그림만 작게. 높이는 그대로 둔다(지도 그림의 크기가 달라지지 않게).
     */
    private static void head(Context c, int id, RemoteViews v, String when) {
        float base = headScale(c, id), wide = mapSize(c, id)[0], k = base;
        String name = "";
        for (Object[] step : new Object[][] { { "지도 화면 맞추기", 1f }, { "지도 맞추기", 1f }, { "지도 맞추기", .94f }, { "지도 맞추기", .88f }, { "", 1f }, { "", .9f }, { "", .8f } }) {
            name = (String) step[0];
            k = base * (Float) step[1];
            float words = Math.max(textWidth("전국 특보현황", 16.5f * k, true), textWidth(when, 11.5f * k, false));
            float button = 9 + 18 + 9 + (name.isEmpty() ? 0 : 5);
            if (23 * base + words + (button + 7 + 38) * k + 14 + textWidth(name, 12.5f * k, true) <= wide) break;   // 양옆 여백 · 글자 · 단추 둘과 그 사이 · 틈
        }
        float d = c.getResources().getDisplayMetrics().density, u = k * d;
        v.setViewPadding(R.id.warn_widget_head_tall, 0, Math.round(headDp(c, id) * d), 0, 0);
        v.setViewPadding(R.id.warn_widget_head_row, Math.round(13 * base * d), 0, Math.round(10 * base * d), 0);
        dp(v, R.id.warn_widget_title, 16.5f * k);
        dp(v, R.id.warn_widget_time, 11.5f * k);
        dp(v, R.id.warn_widget_open_text, 12.5f * k);
        v.setTextViewText(R.id.warn_widget_open_text, name);
        v.setViewVisibility(R.id.warn_widget_open_text, name.isEmpty() ? View.GONE : View.VISIBLE);
        // 단추 높이 35 = 그림 + 위아래 여백. 아래 턱(3dp)만큼 그림을 올린다
        int lip = Math.round(1.5f * d);
        v.setImageViewBitmap(R.id.warn_widget_open_icon, icon(c, R.drawable.warn_widget_open, 18 * u));
        v.setViewPadding(R.id.warn_widget_open, Math.round(9 * u), Math.round(8.5f * u) - lip, Math.round(9 * u), Math.round(8.5f * u) + lip);
        v.setImageViewBitmap(R.id.warn_widget_refresh, icon(c, R.drawable.warn_widget_refresh, 20 * u));
        v.setViewPadding(R.id.warn_widget_refresh, Math.round(9 * u), Math.round(7.5f * u) - lip, Math.round(9 * u), Math.round(7.5f * u) + lip);
    }

    /** 선 그림을 그 크기(px)의 그림으로. 위젯은 그림 칸의 크기를 코드로 못 바꾼다. */
    private static Bitmap icon(Context c, int drawable, float px) {
        int s = Math.max(1, Math.round(px));
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Drawable d = c.getDrawable(drawable);
        d.setBounds(0, 0, s, s);
        d.draw(new Canvas(b));
        return b;
    }

    /** 지도 위에 누름 칸을 깐다. 같은 구역이 이어지는 칸은 하나로 묶고, 같은 구역은 같은 누름(PendingIntent)을 쓴다. */
    private static void addHits(Context c, int id, RemoteViews v) {
        JSONObject h = WarnWidgetStore.hits(c, id);
        JSONArray rows = h == null ? null : h.optJSONArray("rows");
        v.removeAllViews(R.id.warn_widget_hits);
        WarnWidgetStore.setOpen(c, id, false);
        v.setViewVisibility(R.id.warn_widget_info, View.GONE);
        v.setOnClickPendingIntent(R.id.warn_widget_info_close, zone(c, id, -1));
        v.setOnClickPendingIntent(R.id.warn_widget_title, zone(c, id, -1));
        v.setOnClickPendingIntent(R.id.warn_widget_time, zone(c, id, -1));
        for (int r = 0; rows != null && r < rows.length(); r++) {
            RemoteViews line = new RemoteViews(c.getPackageName(), R.layout.warn_widget_row);
            JSONArray runs = rows.optJSONArray(r);
            for (int k = 0; k < runs.length(); k++) {
                JSONArray run = runs.optJSONArray(k);
                PendingIntent tap = zone(c, id, run.optInt(0));
                for (int bit = CELLS.length - 1, left = run.optInt(1); bit >= 0; bit--) {
                    if ((left & 1 << bit) == 0) continue;
                    RemoteViews cell = new RemoteViews(c.getPackageName(), CELLS[bit]);
                    cell.setOnClickPendingIntent(R.id.warn_widget_cell, tap);
                    line.addView(R.id.warn_widget_row, cell);
                }
            }
            v.addView(R.id.warn_widget_hits, line);
        }
    }

    /** 누른 구역의 시각 정보를 위젯 아래쪽에 편다. 펴져 있을 때 바깥(지도·제목)이나 닫기 단추를 누르면 접는다. 홈 화면의 위젯 밖은 누른 것을 알 수 없다. */
    private void showZone(Context c, int id, int no) {
        JSONObject h = WarnWidgetStore.hits(c, id);
        if (WarnWidgetStore.open(c, id)) no = -1;   // 정보가 펴져 있으면 바깥 어디를 눌러도 닫기만 한다(앱의 특보 팝업과 같은 규칙)
        WarnWidgetStore.setOpen(c, id, no >= 0);
        JSONObject z = h == null || no < 0 ? null : h.optJSONArray("zones").optJSONObject(no);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.warn_widget);
        v.setViewVisibility(R.id.warn_widget_info, z == null ? View.GONE : View.VISIBLE);
        if (z != null) {
            v.setTextViewText(R.id.warn_widget_info_name, z.optString("name"));
            Bitmap badge = badge(h, z);
            boolean under = badgeUnder(c, id, z.optString("name"), badge);
            fitName(c, id, v, z.optString("name"), under ? null : badge);
            v.setViewVisibility(R.id.warn_widget_info_badge, badge == null || under ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.warn_widget_info_badge_under, under ? View.VISIBLE : View.GONE);
            int spot = under ? R.id.warn_widget_info_badge_under : R.id.warn_widget_info_badge;
            if (badge != null) v.setImageViewBitmap(spot, badge);
            v.setContentDescription(spot, z.optString("badge"));
            v.setTextViewText(R.id.warn_widget_info_text, colored(z.optString("text")));
            v.setViewVisibility(R.id.warn_widget_info_up, z.optString("up").isEmpty() ? View.GONE : View.VISIBLE);
            v.setTextViewText(R.id.warn_widget_info_up_text, colored(z.optString("up")));
            // 육지 구역은 해상 예보·부이가 없어 단추도 없다. 낮은 위젯에 다 안 들어가면 부이 → 예보 단추 차례로 뺀다. 시각 정보가 먼저다
            String sea = z.optString("sea");
            JSONArray buoys = z.optJSONArray("buoys");
            int rows = buoys == null ? 0 : (Math.min(buoys.length(), BUOYS.length) + 3) / 4;
            // 글자를 크게 한 탓에 단추가 빠지게 되면, 다 들어갈 때까지 글만 조금씩 줄인다(「작게」보다 작아지지는 않는다). 「작게」로도 안 들어가는 단추를 위해 줄이지는 않는다
            float k = font(c, id), wide = mapSize(c, id)[0] - 16 - 28;
            float full = mapSize(c, id)[1] - 16 - 44 - 10 - (under ? BADGE_DP + 6 : 0) - (sea.isEmpty() ? 0 : 55);   // 박스 바깥 여백 · 이름 줄 · 아래 여백 · 이름 아래로 내린 배지 · 예보 단추
            float buoyRoom = rows > 0 && full - infoHeight(z, 1, wide) >= 3 + 54 * rows ? 3 + 54 * rows : 0;
            while (k > 1 && full - infoHeight(z, k, wide) < buoyRoom) k = Math.max(1, k - .04f);
            float room = full - infoHeight(z, k, wide);
            dp(v, R.id.warn_widget_info_text, 13 * k);
            dp(v, R.id.warn_widget_info_up_text, 13 * k);
            float button = (mapSize(c, id)[0] - 16 - 14 - 14 - 8) / 2f - 8 - 23;   // 단추 하나의 폭에서 양옆 4 · 앞의 그림과 틈
            dp(v, R.id.warn_widget_info_forecast_text, Math.min(14 * font(c, id), button / textWidth("기상예보", 1, true)));
            dp(v, R.id.warn_widget_info_windy_text, Math.min(14 * font(c, id), button / textWidth("윈디로 보기", 1, true)));
            v.setViewVisibility(R.id.warn_widget_info_buttons, sea.isEmpty() || room < 0 ? View.GONE : View.VISIBLE);
            boolean some = rows > 0 && room >= 3 + 54 * rows;
            v.setViewVisibility(R.id.warn_widget_info_buoys, some ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.warn_widget_info_buoys2, rows > 1 ? View.VISIBLE : View.GONE);
            if (some) showBuoys(c, id, v, sea, buoys);
            v.setOnClickPendingIntent(R.id.warn_widget_info_forecast, openZone(c, "forecast", sea, ""));
            v.setOnClickPendingIntent(R.id.warn_widget_info_windy, openZone(c, "windy", sea, ""));
        }
        AppWidgetManager.getInstance(c).partiallyUpdateAppWidget(id, v);
        if (z == null) return;
        PendingResult hold = goAsync();
        new Thread(() -> {
            try { WarnWidgetJob.countZone(h.optString("deviceId")); } finally { hold.finish(); }
        }, "warn-widget-count").start();
    }

    /** 구역 정보의 글(지금 특보 + 중간선 아래 다가오는 특보)이 차지하는 높이(dp). */
    private static float infoHeight(JSONObject z, float k, float wide) {
        return textHeight(z.optString("text"), k, wide) + (z.optString("up").isEmpty() ? 0 : 25 + textHeight(z.optString("up"), k, wide));
    }

    /** 글이 차지하는 높이(dp) — 글자 13 에 줄 간격까지 넉넉히 한 줄 20(글자 배율 k 만큼 커진다). 폭 wide 를 넘는 줄은 접힌 줄까지 센다. */
    private static float textHeight(String text, float k, float wide) {
        int lines = 0;
        for (String line : text.split("\n")) lines += Math.max(1, (int) Math.ceil(textWidth(line, 13 * k, line.startsWith("•")) / wide));
        return 20 * k * lines;
    }

    /** 글자 크기(dp). */
    private static void dp(RemoteViews v, int view, float size) { v.setTextViewTextSize(view, TypedValue.COMPLEX_UNIT_DIP, size); }

    /**
     * 부이 단추 — 이름 아래 파고(파고를 재지 않는 등표는 풍속). 칸이 좁으면 글자를 줄이고, 값이 너무 작아지면 「파고」를 떼고 숫자만 적는다.
     * 예: 「덕적도 / 파고 1.7m」 · 좁으면 「덕적도 / 1.7m」 · 3시간 안의 관측이 없거나 휴대폰이 확인을 못 하고 있으면 이름만 빨간 글자
     * (사용자 2026-12-28 「값 없음이 표출되는 게 아니라 부위의 이름이 빨간색 텍스트로」). 확인을 못 하는 것은 위젯 맨 위 기준 시각 자리에 「확인 못 함」으로 적힌다
     */
    private static void showBuoys(Context c, int id, RemoteViews v, String sea, JSONArray buoys) {
        JSONObject now = WarnWidgetStore.buoys(c);
        boolean bad = WarnWidgetStore.failed(c) || System.currentTimeMillis() - WarnWidgetStore.okAt(c) > OLD_MS;
        float room = (mapSize(c, id)[0] - 16 - 14 - 8) / 4f - 6 - 6;   // 박스 바깥 여백 · 안쪽 여백 · 단추 사이 · 단추 안쪽 여백
        float big = Math.min(TWO_LINES, font(c, id));
        for (int k = 0; k < BUOYS.length; k++) {
            JSONObject b = buoys.optJSONObject(k);
            v.setViewVisibility(BUOYS[k], b == null ? View.INVISIBLE : View.VISIBLE);
            if (b == null) continue;
            String name = b.optString("name"), kind = "", value = "";
            JSONArray seen = now.optJSONArray(b.optString("id"));
            if (bad) seen = null;   // 낡은 값을 지금 값처럼 보이지 않게
            if (seen != null && !seen.isNull(0)) { kind = "파고 "; value = String.format(Locale.US, "%.1fm", seen.optDouble(0)); }
            else if (seen != null && !seen.isNull(1)) { kind = "풍속 "; value = String.format(Locale.US, "%.1fm/s", seen.optDouble(1)); }
            if (room / textWidth(kind + value, 1, false) < 10 * big) kind = "";
            boolean none = value.isEmpty();
            SpannableString s = new SpannableString(none ? name : name + "\n" + kind + value);
            int cut = name.length();
            s.setSpan(new StyleSpan(Typeface.BOLD), 0, cut, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            int top = size(13 * big, room, name, true);
            s.setSpan(new AbsoluteSizeSpan(top, true), 0, cut, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            if (none) s.setSpan(new ForegroundColorSpan(0xFFFF6B6B), 0, cut, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            else {
                int low = size(11 * big, room, kind + value, false);
                s.setSpan(new AbsoluteSizeSpan(low, true), cut + 1, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                lineHeight(c, s, 0, cut + 1, top * 1.2f);
                lineHeight(c, s, cut + 1, s.length(), low * 1.2f);
                s.setSpan(new ForegroundColorSpan(0xFFA5E3FF), cut + 1, s.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            v.setTextViewText(BUOYS[k], s);
            v.setContentDescription(BUOYS[k], none ? name + " 관측값 없음" : s);   // 색으로만 알리는 것을 화면 읽어 주기에도
            v.setOnClickPendingIntent(BUOYS[k], openZone(c, "buoy", sea, b.optString("id")));
        }
    }

    /** 줄 높이를 글꼴과 상관없이 정한다 — 삼성 글꼴은 줄이 높아 이름과 수치가 벌어지고 단추 끝에 닿았다(2026-12-28 사용자 화면). 안드로이드 10부터(그 아래는 이 표시를 위젯에 못 넘긴다). */
    private static void lineHeight(Context c, SpannableString s, int from, int to, float dp) {
        if (Build.VERSION.SDK_INT < 29) return;
        int px = Math.round(dp * c.getResources().getDisplayMetrics().density);
        s.setSpan(new LineHeightSpan.Standard(px), from, to, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    /** 칸에 들어가는 가장 큰 글자 크기(dp, max 이하). 예: size(13, 60, "오륙도 등표", true) → 11 */
    private static int size(float max, float room, String text, boolean bold) { return (int) Math.min(max, room / textWidth(text, 1, bold)); }

    /** 앱 팝업과 같은 글자색 — 「다가오는 특보」 하늘색 · 「• 풍랑경보 발표」처럼 특보 이름을 적은 줄은 경보 빨강, 그 밖 노랑. */
    private static CharSequence colored(String text) {
        SpannableString s = new SpannableString(text);
        int at = 0;
        for (String line : text.split("\n")) {
            boolean title = line.equals("다가오는 특보");
            if (title || line.startsWith("•")) {
                s.setSpan(new ForegroundColorSpan(title ? 0xFF7DD3FC : line.contains("경보") ? 0xFFFF8A80 : 0xFFFFD54F), at, at + line.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                s.setSpan(new StyleSpan(Typeface.BOLD), at, at + line.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            at += line.length() + 1;
        }
        return s;
    }

    /** 특보 이름 배지 그림 — 색·무늬는 지도를 그린 쪽(warn_widget_run.js W.badge)이 앱의 구역 색 그대로 만들어 준다. 없으면 null. */
    private static Bitmap badge(JSONObject hits, JSONObject zone) {
        JSONArray all = hits.optJSONArray("badges");
        String url = all == null ? "" : all.optString(zone.optInt("pic", -1));
        if (url.isEmpty()) return null;
        byte[] png = Base64.decode(url.substring(url.indexOf(',') + 1), Base64.DEFAULT);
        return BitmapFactory.decodeByteArray(png, 0, png.length);
    }

    /** 배지를 이름 아래로 내릴까 — 배지 옆 자리에 이름이 13dp 두 줄로도 다 안 들어갈 만큼 위젯이 좁을 때. 예: 5칸 홈 화면의 3칸 너비에서 「제주도남서쪽바깥먼바다」 */
    private static boolean badgeUnder(Context c, int id, String name, Bitmap badge) {
        if (badge == null) return false;
        float room = mapSize(c, id)[0] - 16 - 14 - 48 - 6 - BADGE_DP * badge.getWidth() / (float) badge.getHeight();
        return room * 1.7f < textWidth(name, 13, true);   // 두 줄은 낱말 자리에서 나뉘어 꽉 차지 않는다 → 2 대신 1.7
    }

    /**
     * 구역 이름 글자 크기 — 18dp(×글자 배율)가 기본이고, 배지·닫기 단추와 한 줄에 안 들어가면 13dp 까지 줄인다. 그래도 넘치면 이름이 두 줄이 된다.
     * 예: 4칸 너비의 「제주도남서쪽바깥먼바다」 → 한 줄 / 3칸 너비면 작아지거나 두 줄
     */
    private static void fitName(Context c, int id, RemoteViews v, String name, Bitmap badge) {
        float room = mapSize(c, id)[0] - 16 - 14 - 48;   // 바깥 여백 · 왼쪽 안쪽 여백 · 닫기 단추
        float k = font(c, id), shape = badge == null ? 0 : badge.getWidth() / (float) badge.getHeight();
        // 배지도 이름과 함께 커진다(안드로이드 12 부터 — 그 전에는 위젯 그림의 높이를 바꿀 수 없다). 둘이 한 줄에 안 들어가면 배지는 원래 크기로
        float tall = BADGE_DP * (Build.VERSION.SDK_INT >= 31 && room - 6 - BADGE_DP * k * shape - 2 >= textWidth(name, 13 * k, true) ? k : 1);
        if (badge != null && Build.VERSION.SDK_INT >= 31) v.setViewLayoutHeight(R.id.warn_widget_info_badge, tall, TypedValue.COMPLEX_UNIT_DIP);
        if (badge != null) room -= 6 + tall * shape;
        float size = Math.max(13, Math.min(18 * k, (room - 2) / textWidth(name, 1, true)));
        v.setTextViewTextSize(R.id.warn_widget_info_name, TypedValue.COMPLEX_UNIT_DIP, size);
        v.setInt(R.id.warn_widget_info_name, "setMaxWidth", Math.round(room * c.getResources().getDisplayMetrics().density));
    }

    /** 안드로이드 11 이하는 위젯을 둥글게 잘라 주지 않는다 → 그림의 아래 두 모서리를 미리 둥글게 한다. */
    private static Bitmap roundBottom(Context c, Bitmap b) {
        Bitmap out = Bitmap.createBitmap(b.getWidth(), b.getHeight(), Bitmap.Config.ARGB_8888);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        float r = c.getResources().getDimension(R.dimen.warn_widget_radius);
        new Canvas(out).drawRoundRect(0, -2 * r, b.getWidth(), b.getHeight(), r, r, p);
        return out;
    }

    /** 글자가 차지하는 너비(dp). */
    private static float textWidth(String text, float size, boolean bold) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        p.setTextSize(100);
        return p.measureText(text) * size / 100;
    }

    /** 마지막으로 확인한 때(한국 시각). 예: basis(at, "MM.dd.(E) HH:mm 기준") → 「12.27.(일) 16:05 기준」 */
    private static String basis(long at, String pattern) {
        SimpleDateFormat f = new SimpleDateFormat(pattern, Locale.KOREA);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        return f.format(new Date(at));
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent broadcast(Context c, String action) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, WarnWidgetProvider.class).setAction(action), FLAGS);
    }
    private static PendingIntent zone(Context c, int id, int no) {
        Intent i = new Intent(c, WarnWidgetProvider.class).setAction(ACTION_ZONE).setData(Uri.parse("warnwidget://zone/" + id + "/" + no))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(EXTRA_ZONE, no);
        return PendingIntent.getBroadcast(c, 0, i, FLAGS);
    }
    /** 그 바다의 예보 창. @param show "forecast"(기상청 단기·중기예보)·"windy"·"buoy"(부이 관측) @param sea 앱이 쓰는 구역 이름 @param buoy 부이 번호("buoy" 일 때만) */
    private static PendingIntent openZone(Context c, String show, String sea, String buoy) {
        Uri page = Uri.parse(WarnWidgetJob.SERVER + "/warn_widget_zone.html").buildUpon().appendQueryParameter("show", show).appendQueryParameter("zone", sea).appendQueryParameter("buoy", buoy)
                .appendQueryParameter("rem", String.valueOf(rem(c))).appendQueryParameter("font", String.valueOf(font(c))).build();
        Intent i = new Intent(c, WarnWidgetZoneActivity.class).setData(page).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(c, 0, i, FLAGS);
    }
    /** 위젯마다 주소(data)를 다르게 준다 — 같으면 안드로이드가 하나로 보고 마지막 것만 남긴다. */
    private static PendingIntent openMap(Context c, int id) {
        Intent i = new Intent(c, WarnWidgetMapActivity.class).setData(Uri.parse("warnwidget://map/" + id))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(c, 0, i, FLAGS);
    }
}
