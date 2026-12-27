package com.seagnal.app.widgettest;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.seagnal.app.warnwidget.WarnWidgetProvider;

/** 시험용 앱의 첫 화면 — 특보 위젯을 홈 화면에 놓는 단추 하나. [연계] → WarnWidgetProvider */
public class WidgetTestActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(gap, gap, gap, gap);
        TextView t = new TextView(this);
        t.setText("「전국 특보현황」 위젯만 시험하는 앱입니다.\n쓰던 바다날씨 앱에는 영향이 없습니다.\n\n아래 단추가 안 되면 홈 화면 빈 곳을 길게 눌러 위젯 → 「특보위젯 시험」에서 놓으세요.");
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 0, 0, gap);
        Button put = new Button(this);
        put.setText("홈 화면에 위젯 놓기");
        put.setOnClickListener(v -> {
            boolean asked = Build.VERSION.SDK_INT >= 26
                    && AppWidgetManager.getInstance(this).requestPinAppWidget(new ComponentName(this, WarnWidgetProvider.class), null, null);
            if (!asked) Toast.makeText(this, "이 홈 화면은 단추로 놓을 수 없습니다. 홈 화면을 길게 눌러 주세요.", Toast.LENGTH_LONG).show();
        });
        box.addView(t);
        box.addView(put);
        setContentView(box);
    }
}
