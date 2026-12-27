package com.seagnal.app.warnwidget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.widget.SeekBar;
import android.widget.TextView;

import com.seagnal.app.R;

/**
 * 특보 위젯 설정 — 제목 줄의 투명도만 고른다(지도는 색을 읽어야 하므로 비치게 하지 않는다).
 * 안드로이드 12 이상은 위젯을 길게 눌러 설정으로 열고, 11 이하는 위젯을 처음 놓을 때 한 번 뜬다.
 *
 * [연계] ← res/xml/warn_widget_info.xml configure / → WarnWidgetStore · WarnWidgetProvider.draw
 */
public class WarnWidgetSettingActivity extends Activity {

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        // 뒤로 가기로 나가도 위젯은 그대로 놓이게
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        setContentView(R.layout.warn_widget_setting);
        SeekBar bar = findViewById(R.id.warn_widget_setting_bar);
        TextView value = findViewById(R.id.warn_widget_setting_value);
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean user) { value.setText(p * 10 + "%"); }
            @Override public void onStartTrackingTouch(SeekBar s) { }
            @Override public void onStopTrackingTouch(SeekBar s) { }
        });
        value.setText(WarnWidgetStore.clear(this, id) + "%");
        bar.setProgress(WarnWidgetStore.clear(this, id) / 10);
        findViewById(R.id.warn_widget_setting_ok).setOnClickListener(v -> {
            WarnWidgetStore.setClear(this, id, bar.getProgress() * 10);
            WarnWidgetProvider.draw(this, id, false);
            finish();
        });
    }
}
