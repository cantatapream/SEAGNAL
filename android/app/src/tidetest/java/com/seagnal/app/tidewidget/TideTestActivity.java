package com.seagnal.app.tidewidget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.seagnal.app.R;

import org.json.JSONException;

import java.io.IOException;
import java.io.InputStream;

/**
 * 조석 시험용 앱의 첫 화면 — ① 지점 고르기(위젯의 ＋ 와 같은 지도 창) ② 그래프형·글자형, 세로 2·3·5칸 위젯을 미리보기로 골라 홈 화면에 추가.
 * 쓰던 앱과 다른 앱이라 그 앱의 즐겨찾기를 읽을 수 없어 여기서 따로 고른다(처음에는 다섯 곳이 들어 있다 — assets/tide_seed.json).
 * 위젯과 같은 패키지에 둔 까닭: 보관소(TideWidgetStore)가 패키지 안에서만 열린다.
 * [연계] → TideWidgetPickActivity · TideWidgetProvider · TideWidgetStore
 */
public class TideTestActivity extends Activity {

    private TextView picked;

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
    }

    /** 위젯 한 가지 — 이름, 미리보기 그림, 「홈 화면에 추가」 단추. */
    private void kind(LinearLayout box, Class<?> widget, int preview, String name) {
        TextView t = text(box, name);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        ImageView v = new ImageView(this);
        v.setImageResource(preview);
        v.setAdjustViewBounds(true);
        box.addView(v, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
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
