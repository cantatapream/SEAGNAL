package com.seagnal.app.widgettest;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.seagnal.app.warnwidget.WarnWidgetPreview;
import com.seagnal.app.warnwidget.WarnWidgetProvider;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** 시험용 앱의 첫 화면 — 특보 위젯을 홈 화면에 놓는 단추와, 관심해역을 골라 보는 단추(쓰던 앱의 설정은 다른 앱이라 읽을 수 없다). [연계] → WarnWidgetProvider */
public class WidgetTestActivity extends Activity {

    /** 앱의 관심해역 목록(client/js/core/config.js SUB_REGION_ZONES)과 같은 이름·차례. */
    private static final String[] ZONES = {
            "울산앞바다", "경북남부앞바다", "경북북부앞바다", "동해남부남쪽안쪽먼바다", "동해남부남쪽바깥먼바다", "동해남부북쪽안쪽먼바다", "동해남부북쪽바깥먼바다",
            "강원북부앞바다", "강원중부앞바다", "강원남부앞바다", "동해중부안쪽먼바다", "동해중부바깥먼바다",
            "인천·경기북부앞바다", "인천·경기남부앞바다", "충남북부앞바다", "충남남부앞바다", "서해중부북쪽안쪽먼바다", "서해중부북쪽바깥먼바다", "서해중부남쪽안쪽먼바다", "서해중부남쪽바깥먼바다",
            "전북북부앞바다", "전북남부앞바다", "전남북부서해앞바다", "전남중부서해앞바다", "전남남부서해앞바다", "서해남부북쪽안쪽먼바다", "서해남부북쪽바깥먼바다", "서해남부남쪽안쪽먼바다", "서해남부남쪽바깥먼바다",
            "부산앞바다", "경남서부남해앞바다", "경남중부남해앞바다", "거제시동부앞바다", "남해동부안쪽먼바다", "남해동부중간먼바다", "남해동부바깥먼바다",
            "전남서부남해앞바다", "전남동부남해앞바다", "남해서부서쪽먼바다", "남해서부동쪽먼바다",
            "제주도북부앞바다", "제주도남부앞바다", "제주도동부앞바다", "제주도서부앞바다", "제주도남서쪽안쪽먼바다", "제주도남동쪽안쪽먼바다", "제주도남서쪽바깥먼바다", "제주도남동쪽바깥먼바다" };

    /** 관심해역 고르기 창. 다 고르거나 하나도 안 고르면 전국(앱과 같다). */
    private static void pickZones(Activity a) {
        SharedPreferences p = a.getSharedPreferences("widget_test", MODE_PRIVATE);
        List<String> was = Arrays.asList(p.getString("zones", "").split(","));
        boolean[] on = new boolean[ZONES.length];
        for (int i = 0; i < on.length; i++) on[i] = was.contains(ZONES[i]);
        new AlertDialog.Builder(a).setTitle("관심해역 고르기")
                .setMultiChoiceItems(ZONES, on, (d, i, checked) -> on[i] = checked)
                .setNeutralButton("모두 지우기", (d, w) -> save(a, p, new ArrayList<>()))
                .setPositiveButton("확인", (d, w) -> {
                    List<String> now = new ArrayList<>();
                    for (int i = 0; i < on.length; i++) if (on[i]) now.add(ZONES[i]);
                    save(a, p, now);
                }).show();
    }

    private static void save(Activity a, SharedPreferences p, List<String> names) {
        String s = names.size() == ZONES.length ? "" : String.join(",", names);
        p.edit().putString("zones", s).apply();
        WarnWidgetProvider.setZones(a, s);
        WarnWidgetPreview.redraw();
        Toast.makeText(a, s.isEmpty() ? "위젯이 전국을 보여 줍니다." : "위젯이 고른 " + names.size() + "곳에 맞춰집니다.", Toast.LENGTH_LONG).show();
    }

    /** 특보 위젯 칸 — 놓기 단추·관심해역 고르기·미리보기. 특보·조석을 함께 넣은 시험용 앱(scripts/android/widget_both/BothTestActivity)도 쓴다. */
    static LinearLayout warnPart(Activity a) {
        LinearLayout box = new LinearLayout(a);
        box.setOrientation(LinearLayout.VERTICAL);
        TextView t = new TextView(a);
        t.setText("「전국 특보현황」 위젯");
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        Button put = new Button(a);
        put.setText("홈 화면에 위젯 놓기");
        put.setOnClickListener(v -> {
            boolean asked = Build.VERSION.SDK_INT >= 26
                    && AppWidgetManager.getInstance(a).requestPinAppWidget(new ComponentName(a, WarnWidgetProvider.class), null, null);
            if (!asked) Toast.makeText(a, "이 홈 화면은 단추로 놓을 수 없습니다. 홈 화면을 길게 눌러 주세요.", Toast.LENGTH_LONG).show();
        });
        Button zones = new Button(a);
        zones.setText("관심해역 고르기");
        zones.setOnClickListener(v -> pickZones(a));
        box.addView(t);
        box.addView(put);
        box.addView(zones);
        box.addView(new WarnWidgetPreview(a));
        return box;
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int gap = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(gap, gap, gap, gap);
        TextView t = new TextView(this);
        t.setText("특보 위젯만 시험하는 앱입니다.\n쓰던 바다날씨 앱에는 영향이 없습니다.\n\n아래 단추가 안 되면 홈 화면 빈 곳을 길게 눌러 위젯 → 「특보위젯 시험」에서 놓으세요.");
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, 0, 0, gap);
        box.addView(t);
        box.addView(warnPart(this));
        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.addView(box);
        setContentView(scroll);
    }
}
