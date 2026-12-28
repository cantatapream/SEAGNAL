package com.seagnal.app.widgettest;

import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.seagnal.app.tidewidget.TideTestActivity;

/**
 * 특보·조석을 함께 시험하는 앱의 첫 화면 — 조석 시험 화면(지점 고르기·글자 크기·세로 2·3·5칸) 맨 위에 글자 크기 단추와 특보 칸을 얹는다.
 * 글자 크기가 맨 위인 까닭: 누르면 그 아래의 특보·조석 미리보기가 모두 바뀐다(사용자 2026-12-28).
 * [연계] ← both.sh 가 빌드할 때만 앱에 넣는다 / → WidgetTestActivity.warnPart · 조석 브랜치의 TideTestActivity
 */
public class BothTestActivity extends TideTestActivity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = (ScrollView) ((ViewGroup) findViewById(android.R.id.content)).getChildAt(0);
        LinearLayout box = (LinearLayout) scroll.getChildAt(0);
        ((TextView) box.getChildAt(0)).setText("「조석·물때」 위젯");
        int at = 0;
        while (!(box.getChildAt(at) instanceof TextView) || !((TextView) box.getChildAt(at)).getText().toString().startsWith("위젯 글자 크기")) at++;
        View name = box.getChildAt(at), sizes = box.getChildAt(at + 1);
        box.removeViews(at, 2);
        box.addView(WidgetTestActivity.warnPart(this), 0);
        box.addView(sizes, 0);
        box.addView(name, 0);
        TextView top = new TextView(this);
        top.setText("특보와 조석 위젯을 시험하는 앱입니다.\n쓰던 바다날씨 앱에는 영향이 없습니다. 그 앱의 관심해역은 넘어오지 않으니 여기서 골라 주세요. 조석 지점은 다섯 곳을 미리 넣어 두었습니다.\n");
        box.addView(top, 0);
    }
}
