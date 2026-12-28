#!/usr/bin/env bash
# 위젯 시험용 앱을 가상 휴대폰에 깔아 위젯을 놓고, 지도·구역 정보·창이 뜨는지 화면을 찍는다(shots/*.png). 사람이 그림을 본다.
# 부르는 곳: .github/workflows/build-apk.yml (widget_test)
set -u
mkdir -p shots
P=com.seagnal.app.staging
shot() { adb exec-out screencap -p > "shots/$1.png"; echo "── $1"; }
# 화면에서 글자나 설명이 맞는 것의 가운데를 누른다. 예: tap '홈 화면에 위젯 놓기' · 자리를 %로 고르기: tap warn_widget_map 12 45
tap() {
  grep -q "isn&apos;t responding\|isn't responding" u.xml 2>/dev/null && [ "$1" != Wait ] && tap Wait
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1
  local at; at=$(python3 - "$1" "${2:-50}" "${3:-50}" <<'PY'
import re,sys
s=open('u.xml',encoding='utf-8').read()
for n in re.findall(r'<node [^>]*>',s):
    a=dict(re.findall(r'([\w-]+)="([^"]*)"',n))
    if re.fullmatch(sys.argv[1],a.get('text','')) or re.fullmatch(sys.argv[1],a.get('content-desc','')) or re.search(sys.argv[1]+'$',a.get('resource-id','')):
        x1,y1,x2,y2=map(int,re.findall(r'\d+',a['bounds']));print(x1+(x2-x1)*int(sys.argv[2])//100,y1+(y2-y1)*int(sys.argv[3])//100);break
PY
)
  if [ -z "$at" ]; then echo "못 찾음: $1"; return 1; fi
  echo "누름: $1 ($at)"; adb shell input tap $at
}
# 지금 화면에 적힌 글자를 로그에 적는다
texts() {
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1
  python3 -c "import re;s=open('u.xml',encoding='utf-8').read();print('글자:',' | '.join(t for t in re.findall(r' (?:text|content-desc)=\"([^\"]+)\"',s))[:1500])"
}
# 화면에 보이는 특보 위젯의 폭과 높이를 로그에 적는다. 예: 특보 위젯 폭 97% · 높이 47%
span() {
  adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1
  python3 - <<'PY'
import re
b=[(n,list(map(int,re.findall(r'\d+',re.search(r'bounds="([^"]*)"',n)[1])))) for n in re.findall(r'<node [^>]*>',open('u.xml',encoding='utf-8').read())]
W,H=max(x[1][2] for x in b),max(x[1][3] for x in b)
top=[x[1] for x in b if 'warn_widget_head"' in x[0] or 'warn_widget_title"' in x[0]]; m=[x[1] for x in b if 'warn_widget_map"' in x[0]]
print(f'특보 위젯 폭 {100*(m[0][2]-m[0][0])//W}% · 높이 {100*(m[0][3]-top[0][1])//H}%' if m and top else '특보 위젯이 이 화면에 없다')
PY
}
adb install -r "$1"
# 갓 켠 가상 휴대폰의 홈 앱이 느려 「Pixel Launcher isn't responding」 창이 뜨면 그 뒤의 누름이 모두 막힌다(2026-12-28 22:23 점검이 그래서 실패) → 창을 띄우지 않게 하고 홈이 가라앉기를 기다린다
adb shell settings put global hide_error_dialogs 1; adb shell input keyevent HOME; sleep 30
adb logcat -c
adb shell am start -n $P/com.seagnal.app.widgettest.WidgetTestActivity; sleep 15; shot 1_app
# 글자 크기를 누르면 그 아래 미리보기가 따라 바뀐다(특보·조석을 함께 넣은 앱에만 단추가 있다). 특보 → 조석 차례로 내려 가며 찍는다
down() { adb shell input swipe 540 1800 540 700 800; sleep 2; }
up() { for i in 1 2 3 4 5 6; do adb shell input swipe 540 600 540 2000 150; done; sleep 2; }
for i in 1 2 3 4 5 6; do tap '(✓ )?작게' && break; sleep 10; done
if grep -q '작게' u.xml; then
  for s in 작게 크게 보통; do up; tap "(✓ )?$s"; sleep 15; shot "1_font_${s}_1"; for n in 2 3 4 5; do down; shot "1_font_${s}_$n"; done; done
  up
fi
# 관심해역을 먼저 고르고 위젯을 놓는다 → 첫 지도가 두 바다에 맞춰져야 한다
for i in 1 2 3 4 5 6; do tap '관심해역 고르기' && break; sleep 10; done; sleep 3
tap '울산앞바다'; tap '경북남부앞바다'; shot 1_zones; tap '확인'; sleep 2
# 갓 켠 가상 휴대폰은 느려서 첫 화면이 늦게 뜬다 → 위젯 놓기까지는 여러 번 해 본다
for i in 1 2 3 4 5 6; do tap '홈 화면에 위젯 놓기' && break; sleep 10; adb shell am start -n $P/com.seagnal.app.widgettest.WidgetTestActivity; done; sleep 5; shot 2_ask
for i in 1 2 3 4 5; do tap '(?i)add to home screen|add automatically|add' && break; sleep 5; done; sleep 4
adb shell input keyevent HOME; sleep 5; shot 3_home_first
for i in $(seq 1 12); do sleep 10; adb logcat -d | grep -q "WarnWidget.*실패" && break; adb shell "run-as $P ls files" 2>/dev/null | grep -q "warn_widget_.*png" && break; done
sleep 5
# 홈 앱이 둘째 장에 놓을 때가 있다 → 위젯이 있는 장으로 넘긴다
find_page() { span | grep -q 폭 || { adb shell input swipe 900 1200 100 1200 200; sleep 3; }; }
find_page; shot 4_interest
adb shell am start -n $P/com.seagnal.app.widgettest.WidgetTestActivity; sleep 4; tap '관심해역 고르기'; sleep 3; tap '모두 지우기'; sleep 1
adb shell input keyevent HOME; sleep 2; shot 4_changing; sleep 30; find_page; shot 4_map; span   # 지우면 전국으로 돌아온다
adb shell "run-as $P ls -la files"
span | grep -q 폭 || LOST=1   # 홈 화면에서 위젯을 못 찾으면 끝에서 실패로 끝낸다
tap 'warn_widget_map' 15 45; sleep 5; shot 5_zone; texts   # 가운데는 육지라 서해 쪽을 누른다
# 정보가 열린 채 다른 구역(동해)을 누르면 닫히기만 한다(사용자 2026-12-28)
tap 'warn_widget_map' 88 20; sleep 4; shot 5_other; texts
grep -q 'warn_widget_info_close' u.xml && { echo '다른 구역을 눌렀는데 정보가 닫히지 않았다'; LOST=1; }
tap 'warn_widget_map' 15 45; sleep 4
tap 'warn_widget_buoy1' && { sleep 12; shot 6_buoy; texts; adb shell input keyevent BACK; sleep 3; }
tap 'warn_widget_info_forecast' && { sleep 12; shot 7_forecast; texts; adb shell input keyevent BACK; sleep 3; }
tap 'warn_widget_info_windy' && { sleep 15; shot 8_windy; texts; adb shell input tap 540 180; sleep 3; shot 9_closed; }   # 창 바깥을 누르면 닫힌다
tap 'warn_widget_info_close'; sleep 2
tap 'warn_widget_open' && { sleep 25; shot 9_mapwin; texts; adb shell input swipe 500 1300 700 1500 400; sleep 2; tap '저장'; sleep 1; shot 10_saving; sleep 25; shot 11_pinned; }
tap 'warn_widget_refresh'; sleep 1; shot 12_refreshing; sleep 25; shot 13_refreshed
# (지도 창에서 지도를 끌어 저장한 뒤라 15 45 는 구역 밖일 수 있다 → 끌렸든 아니든 바다인 자리를 누른다)
# 글자를 「크게」로(특보·조석을 함께 넣은 앱에만 단추가 있다)
adb shell am start -n $P/com.seagnal.app.widgettest.WidgetTestActivity; sleep 4
up; tap '크게' && { adb shell input keyevent HOME; sleep 30; find_page; shot 13_large; tap 'warn_widget_map' 32 60; sleep 4; shot 13_large_zone; tap 'warn_widget_buoy1' && { sleep 10; shot 13_large_buoy; adb shell input keyevent BACK; sleep 3; }; tap 'warn_widget_info_close'; }
# 화면 폭이 다른 휴대폰에서도 가로 전체로 놓이나 — 좁은 화면(360dp)·촘촘한 화면(480dp)
wide() {
  adb shell wm density "$1"; sleep 8
  adb shell am start -n $P/com.seagnal.app.widgettest.WidgetTestActivity; sleep 5; tap '홈 화면에 위젯 놓기'; sleep 5
  tap '(?i)add to home screen|add automatically|add'; sleep 4; adb shell input keyevent HOME; sleep 8; shot "$2"; span; adb shell input swipe 900 1200 100 1200 200; sleep 12; shot "${2}_next"; span
}
wide 480 14_narrow; wide 360 15_dense
# 폭이 좁은 위젯(3칸) — 길게 눌러 오른쪽 손잡이를 왼쪽으로 끈다. 배지가 이름 아래로 내려가나
adb shell wm density 540; sleep 10; adb shell input keyevent HOME; sleep 5; find_page
tap 'warn_widget_map' 50 50; sleep 2; tap 'warn_widget_info_close'
at=$(python3 -c "
import re
for n in re.findall(r'<node [^>]*>',open('u.xml',encoding='utf-8').read()):
    if 'warn_widget_map\"' in n:
        x1,y1,x2,y2=map(int,re.findall(r'\d+',re.search(r'bounds=\"([^\"]*)',n)[1]));print((x1+x2)//2,(y1+y2)//2,x2);break")
set -- $at
[ $# = 3 ] && { adb shell input swipe $1 $2 $1 $2 1500; sleep 2; shot 16_resize; adb shell input swipe $(($3-4)) $2 $(($3-260)) $2 1000; sleep 2; adb shell input tap 540 60; sleep 30; shot 16_small; span; tap 'warn_widget_map' 12 70; sleep 4; shot 16_small_zone; texts; }
adb shell wm density reset; sleep 5
adb logcat -d | grep -E "WarnWidget|WidgetTestServer|AndroidRuntime|RemoteViews|AppWidget|chromium.*CONSOLE" | tail -80 > shots/log.txt
cat shots/log.txt
adb shell "run-as $P ls files" | grep -q 'warn_widget_.*png' || { echo '위젯이 놓이지 않았거나 지도를 그리지 못했다'; exit 1; }
[ -z "${LOST:-}" ] || { echo '홈 화면에서 특보 위젯을 찾지 못했다'; exit 1; }
! grep -q "FATAL EXCEPTION" shots/log.txt
