package com.seagnal.app.tidewidget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.RemoteViews;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.seagnal.app.R;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 조석 시험용 앱의 첫 화면 — ① 지점 고르기(위젯의 ＋ 와 같은 지도 창) ② 그래프형·글자형, 세로 2·3·5칸 위젯을 미리보기로 골라 홈 화면에 추가.
 * 쓰던 앱과 다른 앱이라 그 앱의 즐겨찾기를 읽을 수 없어 여기서 따로 고른다(처음에는 다섯 곳이 들어 있다 — assets/tide_seed.json).
 * 미리보기는 그림이 아니라 진짜 위젯을 그린 것이라 글자 크기를 누르면 함께 바뀐다(사용자 2026-12-28 22:11 「글자크기를 누르먄 아래있는 화면들도 그 크기에 맞춰서」).
 * 위젯과 같은 패키지에 둔 까닭: 보관소(TideWidgetStore)가 패키지 안에서만 열린다.
 * [연계] → TideWidgetPickActivity · TideWidgetProvider.draw·preview · TideWidgetListService.Rows · TideWidgetStore
 */
public class TideTestActivity extends Activity {

    private TextView picked;
    private final FrameLayout[] shown = new FrameLayout[TideWidgetProvider.KINDS.length];
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private final Runnable draw = this::draw;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        seed();
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(gap, gap, gap, gap);
        text(box, "「조석·물때」 위젯만 시험하는 앱입니다.\n쓰던 바다날씨 앱에는 영향이 없습니다.\n그 앱의 즐겨찾기는 여기로 넘어오지 않으니\n지점 다섯 곳을 미리 넣어 두었습니다. ＋ 로 바꿀 수 있습니다.");
        button(box, "1. 조석 지점 고르기", v -> startActivity(new Intent(this, TideWidgetPickActivity.class)));
        picked = text(box, "");
        text(box, "위젯 글자 크기\n(실제 앱에서는 설정의 「글자 크기」를 따라갑니다)");
        LinearLayout sizes = new LinearLayout(this);
        sizes.setGravity(Gravity.CENTER);
        String[][] all = {{"small", "작게"}, {"medium", "보통"}, {"large", "크게"}};
        Button[] font = new Button[all.length];
        for (int i = 0; i < all.length; i++) {
            String[] one = all[i];
            font[i] = button(sizes, one[1], v -> {
                if (TideWidgetStore.setFont(this, one[0])) TideWidgetProvider.refresh(this);
                for (int j = 0; j < all.length; j++) font[j].setText((all[j][0].equals(TideWidgetStore.font(this)) ? "✓ " : "") + all[j][1]);
            });
            if (one[0].equals(TideWidgetStore.font(this))) font[i].setText("✓ " + one[1]);
        }
        box.addView(sizes);
        text(box, "2. 추가할 위젯을 고르세요");
        title(box, "그래프형");
        kind(box, TideWidgetSmall.class, R.drawable.tide_widget_preview_small, "세로 2칸 — 그래프를 가득");
        kind(box, TideWidgetMid.class, R.drawable.tide_widget_preview_mid, "세로 3칸 — 큰 그래프, 조차·월출·월몰");
        kind(box, TideWidgetProvider.class, R.drawable.tide_widget_preview, "세로 5칸 — 그래프와 즐겨찾기 목록");
        title(box, "글자형");
        kind(box, TideWidgetTextSmall.class, R.drawable.tide_widget_preview_text_small, "글자형 세로 2칸 — 만조·간조, 정조, 최강 유속");
        kind(box, TideWidgetTextMid.class, R.drawable.tide_widget_preview_text_mid, "글자형 세로 3칸 — 큰 글자, 물 높이·조차·일출·일몰");
        kind(box, TideWidgetText.class, R.drawable.tide_widget_preview_text, "글자형 세로 5칸 — 다른 즐겨찾기 지역의 시각까지");
        text(box, "단추가 안 되면 홈 화면 빈 곳을 길게 눌러\n위젯 → 「조석위젯 시험」에서 여섯 가지 가운데 골라 놓으세요.\n놓은 뒤 위젯을 길게 누르면 크기를 바꿀 수 있습니다.");
        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.addView(box);
        setContentView(scroll);
    }

    /**
     * 처음 켤 때 지점 다섯 곳을 넣어 둔다(사용자 2026-12-28 13:55 「조석 개소는 임의로 5개정도 즐겨찾기 추가된 상태로 반영해줘」).
     * 줄포는 조류 예측이 없는 곳이다. 한 번만 넣는다 — 지점을 다 빼도 다시 생기지 않는다.
     */
    private void seed() {
        SharedPreferences p = getSharedPreferences("tidetest", MODE_PRIVATE);
        if (p.getBoolean("seeded", false)) return;
        try (InputStream in = getAssets().open("tide_seed.json")) {
            if (TideWidgetStore.points(this).isEmpty()) TideWidgetStore.save(this, TideWidgetCurrent.text(in), false);
            try (InputStream cur = getAssets().open("current_seed.json")) {
                JSONObject all = new JSONObject(TideWidgetCurrent.text(cur));
                for (TideWidgetStore.Point q : TideWidgetStore.points(this)) if (all.has("" + q.id)) TideWidgetCurrent.write(this, q.id, all.getJSONObject("" + q.id).put("at", System.currentTimeMillis()));
            }
            p.edit().putBoolean("seeded", true).apply();
        } catch (IOException | JSONException e) { Log.e("TideTest", "처음 지점을 못 넣음", e); }
    }

    /** 지도 창에서 돌아올 때마다 고른 지점을 다시 적는다. */
    @Override
    protected void onResume() {
        super.onResume();
        StringBuilder s = new StringBuilder();
        for (TideWidgetStore.Point p : TideWidgetStore.points(this)) s.append(s.length() == 0 ? "고른 지점: " : ", ").append(p.name);
        picked.setText(s.length() == 0 ? "아직 고른 지점이 없습니다" : s);
        TideWidgetProvider.preview = () -> { ui.removeCallbacks(draw); ui.post(draw); };   // 글자 크기를 바꾸거나 특보·유속을 새로 받으면 불린다
        TideWidgetJob.request(this);
        draw();
    }

    @Override
    protected void onPause() {
        super.onPause();
        TideWidgetProvider.preview = null;
        ui.removeCallbacks(draw);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        work.shutdown();
    }

    /** 미리보기 여섯 개를 지금 글자 크기로 다시 그린다. 그림 만들기는 뒤에서, 화면에 붙이기만 화면 실에서 한다. */
    private void draw() {
        ui.removeCallbacks(draw);
        ui.postDelayed(draw, 125000);   // 못 받은 채 2분이 지나면 물결 고리를 거둔다
        for (int i = 0; i < shown.length; i++) {
            int id = -1 - i, width = width(), height = height(TideWidgetProvider.KINDS[i]);
            boolean text = TideWidgetProvider.KINDS[i].getSimpleName().contains("Text");
            FrameLayout f = shown[i];
            work.execute(() -> {
                try {
                    TideWidgetProvider.Drawn w = TideWidgetProvider.draw(this, id, width, height, System.currentTimeMillis());
                    List<RemoteViews> rows = new ArrayList<>();
                    if (w.list) {
                        TideWidgetListService.Rows r = new TideWidgetListService.Rows(this, id, width, text);
                        r.onDataSetChanged();
                        for (int n = 0; n < r.getCount(); n++) rows.add(r.getViewAt(n));
                    }
                    ui.post(() -> put(f, w.v, rows));
                } catch (RuntimeException e) { Log.e("TideTest", "미리보기를 못 그림 " + id, e); }
            });
        }
    }
    private void put(FrameLayout f, RemoteViews v, List<RemoteViews> rows) {
        if (isDestroyed()) return;
        try {
            View one = v.apply(this, f);
            // 목록은 홈 화면에 놓인 위젯에서만 저절로 채워진다 → 여기서는 같은 줄을 직접 넣는다
            ((ListView) one.findViewById(R.id.tide_widget_list)).setAdapter(new BaseAdapter() {
                @Override public int getCount() { return rows.size(); }
                @Override public Object getItem(int i) { return rows.get(i); }
                @Override public long getItemId(int i) { return i; }
                @Override public View getView(int i, View old, ViewGroup g) { return rows.get(i).apply(TideTestActivity.this, g); }
            });
            f.removeAllViews();
            f.addView(one);
        } catch (RuntimeException e) { Log.e("TideTest", "미리보기를 못 붙임", e); }   // 고정 그림이 그대로 남는다
    }
    /** 미리보기 크기(dp) — 가로는 화면에서 양옆 여백을 뺀 폭, 세로는 실제로 놓인 크기에서 얻은 비율(폭 330 에서 194·268·452, 505 에서 244·379·649). */
    private int width() { return getResources().getConfiguration().screenWidthDp - 48; }
    private int height(Class<?> widget) {
        String n = widget.getSimpleName();
        float more = (width() - 330) / 175f;
        return Math.round(n.endsWith("Small") ? 194 + 50 * more : n.endsWith("Mid") ? 268 + 111 * more : 452 + 197 * more);
    }

    /** 위젯 한 가지 — 이름, 미리보기, 「홈 화면에 추가」 단추. @param preview 미리보기를 그리기 전(또는 못 그렸을 때) 보이는 그림 */
    private void kind(LinearLayout box, Class<?> widget, int preview, String name) {
        TextView t = text(box, name);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        ImageView v = new ImageView(this);
        v.setImageResource(preview);
        v.setAdjustViewBounds(true);
        FrameLayout f = new FrameLayout(this) {
            @Override public boolean onInterceptTouchEvent(MotionEvent e) { return true; }   // 미리보기 안의 단추는 눌리지 않는다. 화면 밀기는 된다
        };
        f.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        f.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        f.addView(v);
        shown[Arrays.asList(TideWidgetProvider.KINDS).indexOf(widget)] = f;
        box.addView(f, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Math.round(height(widget) * getResources().getDisplayMetrics().density)));
        button(box, "홈 화면에 추가", b -> {
            boolean asked = Build.VERSION.SDK_INT >= 26
                    && AppWidgetManager.getInstance(this).requestPinAppWidget(new ComponentName(this, widget), null, null);
            if (!asked) Toast.makeText(this, "이 홈 화면은 단추로 놓을 수 없습니다. 맨 아래 안내대로 놓아 주세요.", Toast.LENGTH_LONG).show();
        }).setContentDescription(name + " 홈 화면에 추가");
    }

    private void title(LinearLayout box, String s) {
        TextView t = text(box, s);
        t.setTextSize(20);
        t.setTypeface(Typeface.DEFAULT_BOLD);
    }
    private TextView text(LinearLayout box, String s) {
        TextView t = new TextView(this);
        int gap = Math.round(14 * getResources().getDisplayMetrics().density);
        t.setText(s);
        t.setTextSize(16);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, gap, 0, gap);
        box.addView(t);
        return t;
    }
    private Button button(LinearLayout box, String s, View.OnClickListener on) {
        Button b = new Button(this);
        b.setText(s);
        b.setTextSize(17);
        b.setOnClickListener(on);
        box.addView(b);
        return b;
    }
}
