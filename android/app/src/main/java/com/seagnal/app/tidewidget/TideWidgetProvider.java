package com.seagnal.app.tidewidget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import com.seagnal.app.R;

import java.util.ArrayList;
import java.util.List;

/**
 * 홈 화면 조석 위젯 — 위에는 고른 지역 하나(이름·특보 배지·물때·달 모양·일주일 날짜 띠·그래프 또는 만조와 간조 칸), 5칸은 아래에 나머지 즐겨찾기 목록.
 * 모양은 사용자가 고른 낮·밤 시안(2026-12-29 14:46)이고, 그림은 모두 TideWidgetArt 가 한 장으로 그린다. 여기서는 자료를 모으고 누르는 자리를 얹는다.
 *
 * [누르면] 목록의 줄 = 그 지역을 크게(앱을 열지 않는다) · 지역 이름과 「>」 = 다음 지역 · 날짜 = 그날 조석(15분 뒤 오늘로 돌아온다) ·
 *          특보 배지 = 발표·발효·해제 창(TideWidgetAlertActivity) · ＋ 와 맨 아래 단추 = 지도만 있는 창(TideWidgetPickActivity)
 *          날짜와 지역을 누르면 새로 그릴 때까지 위젯이 어두워지고 물결 고리가 돈다(busy)
 *          나머지(그래프·시각 칸·빈 곳)는 아무 일도 없다(사용자 2026-12-28 18:20 카드). 앱이 열리는 것은 「오늘 조석표가 없습니다. 앱을 열면…」 글을 누를 때뿐이다
 * [낮·밤] 보고 있는 지역의 일출~일몰은 낮, 나머지는 밤 디자인(사용자 2026-12-29 14:34 「낮시간대 자동으로 변화하는것으로」)
 * [다시 그리는 때] 앱·지도 창이 자료를 넘겨줄 때 · 크기를 바꿀 때 · 30분마다(tide_widget_info.xml) ·
 *                  다음 만조/간조·일출·일몰이 지난 뒤·자정·15분마다(알람 — 휴대폰을 깨우지 않고, 몇 분 늦을 수 있다)
 * [크기] 고르는 화면에는 그래프형과 글자형이 세로 5·3·2칸씩 여섯 나온다(KINDS). 지역 목록은 5칸 위젯에만 있다. 놓은 뒤 크기를 바꾸면 따라 바뀐다 —
 *        홈 화면이 알려 주는 실제 크기(dp)에 맞춰 나눈다(TideWidgetDay.room). 앱이 위젯의 칸 수를 바꾸는 것은 안드로이드가 허락하지 않는다.
 *
 * [연계] → TideWidgetArt(그림) · TideWidgetJob(특보·정조 받기) · TideWidgetStore(자료) · TideWidgetCurrent(정조·최강) · TideWidgetAlerts(특보) · TideWidgetDay(계산) · TideWidgetListService(목록)
 *        ← AndroidManifest.xml receiver · TideWidgetPlugin/TideWidgetPickActivity.refresh
 */
public class TideWidgetProvider extends AppWidgetProvider {

    private static final String TAG = "TideWidget";
    private static final String ACTION_SELECT = "com.seagnal.app.tidewidget.SELECT";
    private static final String ACTION_TICK = "com.seagnal.app.tidewidget.TICK";
    private static final String ACTION_NONE = "com.seagnal.app.tidewidget.NONE";   // 누를 것이 없는 곳 — 받아도 아무것도 하지 않는다
    private static final String ACTION_DAY = "com.seagnal.app.tidewidget.DAY";
    static final String EXTRA_POINT = "point", EXTRA_OPEN = "open", OPEN_PICK = "pick", OPEN_ALERT = "alert";
    private static final String EXTRA_DAY = "day";

    /** 지역 목록이 있는 종류(세로 5칸)인가 — 3칸·2칸으로 고른 위젯은 높아도 그래프만 키운다. @returns 목록을 넣을지 */
    private static boolean places(Context c, int id) {
        String kind = kind(c, id);
        return !kind.endsWith("Mid") && !kind.endsWith("Small");
    }
    /** 이 위젯의 종류(클래스 이름). 예: "com.seagnal.app.tidewidget.TideWidgetTextMid" */
    private static String kind(Context c, int id) {
        if (id < 0) return KINDS[-1 - id].getName();   // 앱 화면 안의 미리보기
        android.appwidget.AppWidgetProviderInfo info = AppWidgetManager.getInstance(c).getAppWidgetInfo(id);
        return info == null ? "" : info.provider.getClassName();
    }

    /** 세로 2칸 모양인가(그래프형은 날짜 띠가 없다) — 2칸으로 고른 위젯(크게 늘리면 3칸 모양), 또는 다른 종류를 2칸만큼 줄였을 때. */
    private static boolean full(Context c, int id, int height) {
        return height < (kind(c, id).endsWith("Small") ? 300 : 200);
    }

    /** 고를 수 있는 위젯 종류 — 그래프형과 글자형, 각각 세로 5·3·2칸. */
    static final Class<?>[] KINDS = {TideWidgetProvider.class, TideWidgetMid.class, TideWidgetSmall.class,
            TideWidgetText.class, TideWidgetTextMid.class, TideWidgetTextSmall.class};

    /** 지금 홈 화면에 놓인 조석 위젯 번호들(종류를 가리지 않는다). */
    static int[] ids(Context c) {
        List<Integer> all = new ArrayList<>();
        for (Class<?> k : KINDS) for (int id : AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, k))) all.add(id);
        int[] out = new int[all.size()];
        for (int i = 0; i < out.length; i++) out[i] = all.get(i);
        return out;
    }

    /**
     * 앱 화면 안에 띄운 미리보기를 다시 그리는 일. 화면이 떠 있는 동안만 있다(지금은 시험용 앱의 첫 화면만 쓴다).
     * 미리보기의 위젯 번호는 -1 부터 -6 까지 — KINDS 의 순서.
     */
    static volatile Runnable preview;

    /** 놓인 조석 위젯을 모두 다시 그리게 한다(앱·지도 창에서 부른다). 신호로 보내야 정조 예측도 그 길에서 받는다. */
    static void refresh(Context c) {
        Runnable p = preview;
        if (p != null) p.run();
        if (ids(c).length > 0) c.sendBroadcast(new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { drawAll(c); changed(c); }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { drawAll(c); changed(c); }

    @Override
    public void onDeleted(Context c, int[] ids) { for (int id : ids) TideWidgetStore.forget(c, id); changed(c); }

    /** 놓거나 지우거나 크기를 바꿨다고 위젯 통계(widgetstats/WidgetStatsReceiver)에 알린다. 받는 쪽이 없는 앱에서는 아무 일도 없다. */
    private static void changed(Context c) { c.sendBroadcast(new Intent("com.seagnal.app.WIDGET_CHANGED").setPackage(c.getPackageName())); }

    @Override
    public void onDisabled(Context c) {
        if (ids(c).length > 0) return;   // 다른 크기의 위젯이 남아 있다
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(tick(c));
    }

    @Override
    public void onReceive(Context c, Intent i) {
        if (ACTION_NONE.equals(i.getAction())) return;
        if ((ACTION_SELECT.equals(i.getAction()) || ACTION_DAY.equals(i.getAction())) && !i.hasExtra(EXTRA_OPEN)) busy(c, i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0), true);
        TideWidgetJob.request(c);   // 그리기보다 먼저 — 오래된 특보 자리에 물결 고리가 돌게
        if (ACTION_SELECT.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
            // 목록 안에서 누른 것은 모두 여기로 온다(안드로이드가 목록 하나에 신호 하나만 허락한다) — 창을 여는 것은 여기서 연다
            String open = i.getStringExtra(EXTRA_OPEN);
            if (open != null) { c.startActivity(open.equals(OPEN_PICK) ? pickIntent(c, id) : alertIntent(c, i.getIntExtra(EXTRA_POINT, 0))); return; }
            if (!i.hasExtra(EXTRA_POINT)) return;
            long now = System.currentTimeMillis();
            TideWidgetStore.select(c, id, i.getIntExtra(EXTRA_POINT, 0));
            TideWidgetStore.selectDay(c, id, TideWidgetStore.day(c, id, now), now);   // 보던 날짜는 그대로
            drawAll(c, id);
        } else if (ACTION_DAY.equals(i.getAction())) {
            int id = i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0);
            TideWidgetStore.selectDay(c, id, i.getIntExtra(EXTRA_DAY, 0), System.currentTimeMillis());
            drawAll(c, id);
        } else if (ACTION_TICK.equals(i.getAction())) {
            drawAll(c);
        } else {
            super.onReceive(c, i);
        }
    }

    /**
     * 날짜·지역을 누른 위젯을 새로 그릴 때까지 어둡게 하고 가운데에 물결 고리를 띄운다
     * (사용자 2026-12-29 20:29 「가운데 로딩스피너라도 띄우고 배경을 어둡게」). 다 그리면 draw 가 거둔다. @param on 띄울지 거둘지
     */
    private static void busy(Context c, int id, boolean on) {
        if (id <= 0) return;   // 앱 화면 안의 미리보기
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget);
        show(v, R.id.tide_widget_loading, on);
        AppWidgetManager.getInstance(c).partiallyUpdateAppWidget(id, v);
    }

    /** 그린 결과 — 화면, 지역 목록이 있나, 다음에 다시 그려야 할 때(밀리초). */
    static final class Drawn {
        final RemoteViews v; boolean list; long next = Long.MAX_VALUE;
        Drawn(RemoteViews v) { this.v = v; }
    }

    /** 갱신 예약은 위젯 모두가 하나를 함께 쓴다 → 늘 전부 그려 가장 이른 때로 잡는다. */
    static void drawAll(Context c) { drawAll(c, 0); }
    /** @param first 먼저 그릴 위젯(방금 누른 것) — 없으면: 여러 개 놓았을 때 다른 위젯을 다 그린 뒤에야 바뀐다 */
    private static synchronized void drawAll(Context c, int first) {
        Runnable p = preview;
        if (p != null) p.run();
        int[] ids = ids(c);
        if (ids.length == 0) return;
        for (int k = 1; k < ids.length; k++) if (ids[k] == first) { ids[k] = ids[0]; ids[0] = first; }
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        long now = System.currentTimeMillis(), at = TideWidgetDay.nextRefresh(now, null), giveUp = TideWidgetAlerts.giveUp(c, now);
        if (giveUp > 0) at = Math.min(at, giveUp + 1000);
        giveUp = TideWidgetCurrent.giveUp(c, now);
        if (giveUp > 0) at = Math.min(at, giveUp + 1000);
        for (int id : ids) {
            try {
                Bundle o = m.getAppWidgetOptions(id);
                // 세로 화면에서 위젯의 실제 크기 = 최소 너비 × 최대 높이(안드로이드가 알려 주는 값). 못 받으면 가장 작은 크기로 본다.
                Drawn w = draw(c, id, Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), 200),
                        Math.max(o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT), 110), now);
                m.updateAppWidget(id, w.v);
                if (w.list) m.notifyAppWidgetViewDataChanged(id, R.id.tide_widget_list);
                at = Math.min(at, w.next);
            } catch (RuntimeException e) {
                Log.w(TAG, "위젯 " + id + " 그리기 실패", e);
                busy(c, id, false);
            }
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, at, tick(c));
    }

    /** 위젯에 넘길 수 있는 그림 크기에 한도가 있어 화면이 아주 촘촘한 휴대폰도 3배까지만 그린다. */
    static float density(Context c) { return Math.min(c.getResources().getDisplayMetrics().density, 3f); }

    /** 그 지점을 그릴 거리를 모은다 — 위젯과 목록의 줄이 함께 쓴다. 그날 조석표가 없으면 t 가 null. @param off 오늘부터 며칠 뒤 @param night 밤 디자인으로 */
    static TideWidgetArt.In input(Context c, TideWidgetStore.Point pt, long now, int off, boolean text, boolean night) {
        TideWidgetArt.In in = new TideWidgetArt.In();
        in.pt = pt; in.now = now; in.off = off; in.text = text; in.night = night;
        in.min = off == 0 ? TideWidgetDay.minuteOfDay(now) : -1;   // 다른 날을 볼 때는 「지금」이 없다
        in.t = TideWidgetStore.tide(c, pt.id, now + off * 86400000L);
        if (in.t != null && TideWidgetDay.next(in.t.events, in.min) == null) in.t = null;
        in.warn = off > 0 ? new TideWidgetWarn.Result() : TideWidgetAlerts.of(c, pt.id, now);   // 특보는 늘 「지금」 것이라 다른 날을 볼 때는 숨긴다
        in.font = TideWidgetStore.font(c);
        return in;
    }

    /** 그 지점이 지금 밤인가 — 다른 날짜를 보고 있어도 지금으로 가른다. */
    static boolean night(Context c, TideWidgetStore.Point pt, long now) {
        TideWidgetStore.Tide t = TideWidgetStore.tide(c, pt.id, now);
        return TideWidgetDay.night(now, t == null ? -1 : t.sunrise, t == null ? -1 : t.sunset, pt.lat, pt.lon);
    }

    /** 위젯 하나를 그린다 — 그림 한 장(TideWidgetArt)을 깔고 그 위에 누르는 자리·시계·물결 고리·목록을 얹는다. @param width,height 위젯 크기(dp) */
    static Drawn draw(Context c, int id, int width, int height, long now) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.tide_widget);
        Drawn out = new Drawn(v);
        // 누를 것이 없는 곳(그래프·시각 칸·빈 곳)에는 「아무 일도 안 하는 누름」을 달아 둔다. 비워 두면 누름이 홈 화면 앱으로 넘어가고,
        // 삼성 홈 화면은 그때 앱을 연다(사용자 2026-12-28 19:19 「아직도 앱으로 들어가지는 문제가 있는데」)
        v.setOnClickPendingIntent(R.id.tide_widget_root, PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_NONE), FLAGS));
        show(v, R.id.tide_widget_loading, false);

        List<TideWidgetStore.Point> pts = TideWidgetStore.points(c);
        if (pts.isEmpty()) {
            // 고른 곳이 없으니 낮·밤은 서울 해로 가른다
            message(c, v, id, "조석", "＋ 를 눌러 조석 지점을 추가해 주세요", TideWidgetDay.night(now, -1, -1, 37.57, 126.98), width, height);
            return out;
        }
        int off = TideWidgetStore.day(c, id, now), at = TideWidgetStore.index(c, id, pts);
        TideWidgetStore.Point pt = pts.get(at);
        boolean night = night(c, pt, now);
        TideWidgetArt.In in = input(c, pt, now, off, kind(c, id).contains(".TideWidgetText"), night);
        if (in.t == null) {
            if (off == 0) v.setOnClickPendingIntent(R.id.tide_widget_message, openApp(c));   // 앱이 열리는 곳은 여기뿐이다
            message(c, v, id, pt.name, off > 0 ? "이 날의 조석표가 없습니다" : "오늘 조석표가 없습니다. 앱을 열면 새로 받습니다", night, width, height);
            return out;
        }
        TideWidgetStore.Tide today = off == 0 ? in.t : TideWidgetStore.tide(c, pt.id, now);
        out.next = TideWidgetDay.nextRefresh(now, off == 0 ? TideWidgetDay.next(in.t.events, in.min) : null, today == null ? -1 : today.sunrise, today == null ? -1 : today.sunset);
        in.flat = full(c, id, height); in.places = places(c, id); in.many = pts.size() > 1; in.others = pts.size() - 1;
        in.last = TideWidgetStore.lastDay(c, pt.id, now);
        in.marks = TideWidgetCurrent.marks(c, pt.id, now + off * 86400000L);
        boolean wait = TideWidgetCurrent.waiting(c, pt.id, now, off);
        in.why = wait ? "" : TideWidgetCurrent.why(c, pt.id, now, off);
        in.wait = wait || !in.text && off == 0 && TideWidgetCurrent.filling == pt.id;   // 그래프형은 지나간 시각을 채우는 동안에도

        TideWidgetArt.Out art = TideWidgetArt.widget(c, in, width, height, density(c));
        v.setImageViewBitmap(R.id.tide_widget_art, art.art);
        v.setContentDescription(R.id.tide_widget_art, say(in, wait));
        hits(c, v, id, art, pt.id, pts.get((at + 1) % pts.size()).id);
        show(v, R.id.tide_widget_clock_box, art.clock != null);
        if (art.clock != null) {
            place(c, v, R.id.tide_widget_clock_box, art.clock, width, height);
            v.setTextViewTextSize(R.id.tide_widget_clock, TypedValue.COMPLEX_UNIT_DIP, art.clockSize);
        }
        ring(c, v, R.id.tide_widget_wait, art.ring, width, height);
        ring(c, v, R.id.tide_widget_badge_wait, art.badgeRing, width, height);
        out.list = art.list != null;
        show(v, R.id.tide_widget_list_box, out.list);
        if (out.list) {
            place(c, v, R.id.tide_widget_list_box, art.list, width, height);
            v.setRemoteAdapter(R.id.tide_widget_list, new Intent(c, TideWidgetListService.class)
                    .setData(Uri.parse("tidewidget://list/" + id + "/" + width + "/" + in.text))
                    .putExtra(TideWidgetListService.EXTRA_TEXT, in.text)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(TideWidgetListService.EXTRA_WIDTH, width));
            // 줄마다 다른 지역 번호를 끼워 넣어야 해서 바꿀 수 있는(MUTABLE) 것으로 만든다 — 받는 곳은 이 클래스로 못박혀 있다
            v.setPendingIntentTemplate(R.id.tide_widget_list, PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://row/" + id)),
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)));
        }
        return out;
    }

    /** 그림을 소리로도 읽히게. 예: "28일 만조 00:15 … 정조 3시 …" */
    private static String say(TideWidgetArt.In in, boolean wait) {
        StringBuilder b = new StringBuilder(TideWidgetDay.dayOf(in.now, in.off)[1] + "일 " + in.t.mulddae);
        for (TideWidgetDay.Event e : TideWidgetDay.today(in.t.events)) b.append(e.high ? " 만조 " : " 간조 ").append(TideWidgetDay.clock(e.min));
        TideWidgetDay.Event next = in.off > 0 ? null : TideWidgetDay.next(in.t.events, in.min);
        if (next != null && next.min >= TideWidgetDay.DAY) b.append(" 다음 날 ").append(next.high ? "만조 " : "간조 ").append(TideWidgetDay.clock(next.min));
        for (int s : in.marks.slack) if (in.min < 0 || s + 30 >= in.min) b.append(" 정조 ").append(TideWidgetDay.clock(s));
        for (double[] q : in.marks.peaks) if (in.marks.ahead(q, in.min)) b.append(" 최강 ").append(in.marks.clock(q)).append(' ').append(q[1]).append("m/s");
        if (!in.marks.point.isEmpty()) b.append(' ').append(in.marks.about ? "주변 예보 지점으로 어림" : in.marks.point + " 기준");
        return b.append(' ').append(wait ? "정조·최강 불러오는 중" : in.why).toString();
    }

    /** 부품을 담은 상자의 안쪽 여백으로 부품의 자리를 정한다 — 안드로이드 11 까지는 위젯 부품의 자리를 바꾸는 다른 방법이 없다. @param at 자리(dp) */
    static void place(Context c, RemoteViews v, int box, RectF at, float width, float height) {
        float px = c.getResources().getDisplayMetrics().density;
        v.setViewPadding(box, Math.round(at.left * px), Math.round(at.top * px), Math.max(0, Math.round((width - at.right) * px)), Math.max(0, Math.round((height - at.bottom) * px)));
    }
    /** 기다리는 동안 도는 물결 고리. @param at 자리(dp), 돌지 않으면 null */
    private static void ring(Context c, RemoteViews v, int box, RectF at, int width, int height) {
        show(v, box, at != null);
        if (at != null) place(c, v, box, at, width, height);
    }
    /** 그림 위에 투명한 단추를 얹는다. @param point,next 보고 있는 지점과 다음 지점 */
    private static void hits(Context c, RemoteViews v, int id, TideWidgetArt.Out art, int point, int next) {
        v.removeAllViews(R.id.tide_widget_hits);
        float px = density(c), width = art.art.getWidth() / px, height = art.art.getHeight() / px;
        for (TideWidgetArt.Hit h : art.hits) {
            RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.tide_widget_hit);
            place(c, b, R.id.tide_widget_hit_box, h.at, width, height);
            b.setContentDescription(R.id.tide_widget_hit, h.say);
            b.setOnClickPendingIntent(R.id.tide_widget_hit, h.go.equals("next") ? select(c, id, next) : h.go.equals("day") ? day(c, id, h.day)
                    : activity(c, h.go.equals("add") ? pickIntent(c, id) : alertIntent(c, point)));
            v.addView(R.id.tide_widget_hits, b);
        }
    }

    /** 배지를 소리로 읽어 주는 글. 예: "풍랑주의보 강풍예비 자세히 보기" */
    static String describe(TideWidgetWarn.Result r) {
        StringBuilder b = new StringBuilder();
        for (TideWidgetWarn.Warn w : r.badges) b.append(w.name()).append(' ');
        return b.append(r.unknown.isEmpty() ? "" : r.unknown + (r.checking ? " 특보 확인 중 " : " 특보 확인 못 함 ")).append("자세히 보기").toString();
    }

    private static void show(RemoteViews v, int view, boolean on) { v.setViewVisibility(view, on ? View.VISIBLE : View.GONE); }

    /** 조석표 대신 안내 글만 보여 준다. */
    private static void message(Context c, RemoteViews v, int id, String name, String text, boolean night, int width, int height) {
        TideWidgetArt.Out art = TideWidgetArt.empty(c, name, night, width, height, density(c));
        v.setImageViewBitmap(R.id.tide_widget_art, art.art);
        v.setContentDescription(R.id.tide_widget_art, name);
        hits(c, v, id, art, 0, 0);
        v.setTextViewText(R.id.tide_widget_message, text);
        show(v, R.id.tide_widget_message, true);
        for (int part : new int[]{R.id.tide_widget_clock_box, R.id.tide_widget_wait, R.id.tide_widget_badge_wait, R.id.tide_widget_list_box}) show(v, part, false);
    }

    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent tick(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_TICK), FLAGS);
    }
    private static Intent selectIntent(Context c, int id) {
        return new Intent(c, TideWidgetProvider.class).setAction(ACTION_SELECT).addFlags(Intent.FLAG_RECEIVER_FOREGROUND).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
    }
    // FLAG_RECEIVER_FOREGROUND = 사람이 눌러 기다리는 신호라 미루지 말라는 표시
    /** 누르는 곳마다 주소(data)를 다르게 준다 — 같으면 안드로이드가 하나로 보고 마지막 것만 남긴다. */
    private static PendingIntent select(Context c, int id, int point) {
        return PendingIntent.getBroadcast(c, 0, selectIntent(c, id).setData(Uri.parse("tidewidget://go/" + id + "/" + point)).putExtra(EXTRA_POINT, point), FLAGS);
    }
    private static PendingIntent day(Context c, int id, int off) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, TideWidgetProvider.class).setAction(ACTION_DAY).addFlags(Intent.FLAG_RECEIVER_FOREGROUND).setData(Uri.parse("tidewidget://day/" + id + "/" + off))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra(EXTRA_DAY, off), FLAGS);
    }
    private static Intent pickIntent(Context c, int id) {
        return new Intent(c, TideWidgetPickActivity.class).setData(Uri.parse("tidewidget://pick/" + id))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }
    private static Intent alertIntent(Context c, int point) {
        return new Intent(c, TideWidgetAlertActivity.class).setData(Uri.parse("tidewidget://alert/" + point)).putExtra(EXTRA_POINT, point)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
    }
    private static PendingIntent activity(Context c, Intent i) { return PendingIntent.getActivity(c, 0, i, FLAGS); }
    private static PendingIntent openApp(Context c) { return activity(c, c.getPackageManager().getLaunchIntentForPackage(c.getPackageName())); }
}
