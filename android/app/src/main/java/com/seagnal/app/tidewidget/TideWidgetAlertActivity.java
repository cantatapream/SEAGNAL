package com.seagnal.app.tidewidget;

import android.app.Activity;
import android.content.Context;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.util.TypedValue;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import com.seagnal.app.R;

/**
 * 조석 위젯의 특보 배지를 누르면 홈 화면 위에 뜨는 작은 창 — 특보 이름(구역)과 발표·발효·해제 예정 시각.
 * 위젯 안에는 창을 띄울 수 없어 앱 본 화면과 따로 도는 대화 상자로 만든다. 바깥이나 ✕ 를 누르면 닫힌다.
 *
 * [연계] ← TideWidgetProvider(배지) / → TideWidgetAlerts(오래됐으면 바로 받는다) · res/layout/tide_widget_alert.xml · tide_widget_alert_item.xml
 */
public class TideWidgetAlertActivity extends Activity {

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        long now = System.currentTimeMillis();
        boolean old = TideWidgetAlerts.stale(this, now);
        fill(old);
        if (!old) return;
        // 열었을 때 오래된 자료면 바로 받아 창과 위젯을 함께 바꾼다
        Context c = getApplicationContext();
        new Thread(() -> {
            if (TideWidgetAlerts.fetch(c, now)) TideWidgetProvider.refresh(c);
            runOnUiThread(() -> { if (!isDestroyed()) fill(false); });
        }).start();
    }

    /** 창 안의 글자를 모두 앱 설정 「글자 크기」만큼 키운다. */
    private static void enlarge(View v, float k) {
        if (v instanceof ViewGroup) for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) enlarge(((ViewGroup) v).getChildAt(i), k);
        else if (v instanceof TextView) {
            ((TextView) v).setTextSize(TypedValue.COMPLEX_UNIT_PX, ((TextView) v).getTextSize() * k);
            if (v.getLayoutParams().width > 0) v.getLayoutParams().width = Math.round(v.getLayoutParams().width * k);   // 「해제 예정」 칸
        }
    }

    /** @param checking 지금 받는 중인가 — 모르는 쪽을 「확인 못 함」이 아니라 「확인하는 중」으로 적는다 */
    private void fill(boolean checking) {
        show(checking);
        enlarge(findViewById(android.R.id.content), TideWidgetDay.font(TideWidgetStore.font(this), 370) / 1.1f);   // 이 창의 글자는 이미 커서 「작게」가 지금 크기다
    }

    private void show(boolean checking) {
        setContentView(R.layout.tide_widget_alert);
        findViewById(R.id.tide_widget_alert_close).setOnClickListener(v -> finish());
        int id = getIntent().getIntExtra(TideWidgetProvider.EXTRA_POINT, 0);
        for (TideWidgetStore.Point p : TideWidgetStore.points(this)) if (p.id == id) set(findViewById(android.R.id.content), R.id.tide_widget_alert_name, p.name);
        long now = System.currentTimeMillis();
        TideWidgetWarn.Result r = TideWidgetAlerts.of(this, id, now);
        ViewGroup box = findViewById(R.id.tide_widget_alert_box);
        if (checking) findViewById(R.id.tide_widget_alert_wait).setVisibility(View.VISIBLE);
        boolean later = false;
        for (TideWidgetWarn.Warn w : r.lines) {
            View v = item(box);
            if (w.change && !later) { v.findViewById(R.id.tide_widget_alert_later).setVisibility(View.VISIBLE); later = true; }
            SpannableString title = new SpannableString("■ " + w.name() + "(" + w.zone + ")");
            title.setSpan(new ForegroundColorSpan(color(w)), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            set(v, R.id.tide_widget_alert_title, title);
            if (w.outerOnly) note(v, "항구 안쪽 바다는 제외");
            line(v, R.id.tide_widget_alert_issued, TideWidgetWarn.when(w.issued, now), "확인 안 됨");
            set(v, R.id.tide_widget_alert_effect_label, w.active ? "발효" : "발효 예정");
            line(v, R.id.tide_widget_alert_effect, TideWidgetWarn.when(w.effect, now), "확인 안 됨");
            line(v, R.id.tide_widget_alert_clear, TideWidgetWarn.when(w.clear, now), "아직 발표 없음");
        }
        if (r.unknown.isEmpty() && !r.lines.isEmpty()) return;
        View v = item(box);
        set(v, R.id.tide_widget_alert_title, r.unknown.isEmpty() ? "지금 내려진 특보가 없습니다" : r.unknown + (checking ? " 특보를 확인하는 중" : " 특보 확인 못 함"));
        if (!r.unknown.isEmpty() && !checking) note(v, "특보가 없다는 뜻이 아닙니다. 인터넷 연결을 확인하고 앱에서 특보를 봐 주세요.");
        for (int row : new int[]{R.id.tide_widget_alert_issued_row, R.id.tide_widget_alert_effect_row, R.id.tide_widget_alert_clear_row}) v.findViewById(row).setVisibility(View.GONE);
    }

    private static View item(ViewGroup box) {
        View v = LayoutInflater.from(box.getContext()).inflate(R.layout.tide_widget_alert_item, box, false);
        box.addView(v);
        return v;
    }
    private static void set(View v, int id, CharSequence text) { ((TextView) v.findViewById(id)).setText(text); }
    private static void note(View v, String text) {
        set(v, R.id.tide_widget_alert_note, text);
        v.findViewById(R.id.tide_widget_alert_note).setVisibility(View.VISIBLE);
    }
    private static void line(View v, int id, String text, String none) { set(v, id, text.isEmpty() ? none : text); }

    private static int color(TideWidgetWarn.Warn w) { return w.kind.equals("강풍") ? 0xFF22C55E : w.kind.equals("태풍") ? 0xFFDC2626 : 0xFF2F62E6; }
}
