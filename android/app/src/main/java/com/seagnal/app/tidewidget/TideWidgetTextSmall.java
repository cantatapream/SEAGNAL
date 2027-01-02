package com.seagnal.app.tidewidget;

/**
 * 글자형 세로 2칸 조석 위젯 — 위젯 고르는 화면에 따로 나오게 하는 이름표일 뿐이다. 그리기와 누르기는 모두 TideWidgetProvider 가 한다.
 * 이름이 TideWidgetText 로 시작하면 글자형으로 그린다(TideWidgetProvider.kind).
 * [연계] ← AndroidManifest.xml receiver · res/xml/tide_widget_info_text_small.xml(처음 놓이는 크기) · TideWidgetProvider.KINDS
 */
public class TideWidgetTextSmall extends TideWidgetProvider { }
