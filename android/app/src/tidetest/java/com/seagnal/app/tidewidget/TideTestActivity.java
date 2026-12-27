package com.seagnal.app.tidewidget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 조석 시험용 앱의 첫 화면 — ① 지점 고르기(위젯의 ＋ 와 같은 지도 창) ② 홈 화면에 위젯 놓기.
 * 쓰던 앱과 다른 앱이라 그 앱의 즐겨찾기를 읽을 수 없어 여기서 따로 고른다.
 * 위젯과 같은 패키지에 둔 까닭: 보관소(TideWidgetStore)가 패키지 안에서만 열린다.
 * [연계] → TideWidgetPickActivity · TideWidgetProvider · TideWidgetStore
 */
public class TideTestActivity extends Activity {

    private TextView picked;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(gap, gap, gap, gap);
        text(box, "「조석·물때」 위젯만 시험하는 앱입니다.\n쓰던 바다날씨 앱에는 영향이 없습니다.\n그 앱의 즐겨찾기는 여기로 넘어오지 않으니\n지점을 새로 골라 주세요.");
        button(box, "1. 조석 지점 고르기", v -> startActivity(new Intent(this, TideWidgetPickActivity.class)));
        picked = text(box, "");
        button(box, "2. 홈 화면에 위젯 추가", v -> {
            boolean asked = Build.VERSION.SDK_INT >= 26
                    && AppWidgetManager.getInstance(this).requestPinAppWidget(new ComponentName(this, TideWidgetProvider.class), null, null);
            if (!asked) Toast.makeText(this, "이 홈 화면은 단추로 놓을 수 없습니다. 아래 안내대로 놓아 주세요.", Toast.LENGTH_LONG).show();
        });
        text(box, "단추가 안 되면 홈 화면 빈 곳을 길게 눌러\n위젯 → 「조석위젯 시험」에서 끌어다 놓으세요.\n놓은 뒤 위젯을 길게 누르면 크기를 바꿀 수 있습니다.");
        setContentView(box);
    }

    /** 지도 창에서 돌아올 때마다 고른 지점을 다시 적는다. */
    @Override
    protected void onResume() {
        super.onResume();
        StringBuilder s = new StringBuilder();
        for (TideWidgetStore.Point p : TideWidgetStore.points(this)) s.append(s.length() == 0 ? "고른 지점: " : ", ").append(p.name);
        picked.setText(s.length() == 0 ? "아직 고른 지점이 없습니다" : s);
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
    private void button(LinearLayout box, String s, View.OnClickListener on) {
        Button b = new Button(this);
        b.setText(s);
        b.setTextSize(17);
        b.setOnClickListener(on);
        box.addView(b);
    }
}
