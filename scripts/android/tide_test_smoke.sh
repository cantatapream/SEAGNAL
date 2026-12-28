#!/usr/bin/env bash
# 조석 시험용 앱을 가상 휴대폰에 깔아 지점을 고르고 위젯을 놓은 뒤, 날짜·지역·특보 배지·추가 줄을 눌러 화면을 찍는다(shots/*.png). 사람이 그림을 본다.
# 부르는 곳: .github/workflows/build-apk.yml (tide_test)
set -u
mkdir -p shots
P=com.seagnal.app.tidetest; W=com.seagnal.app.tidewidget
FAIL=0
shot() { adb exec-out screencap -p > "shots/$1.png"; echo "── $1"; }
dump() { adb shell uiautomator dump /sdcard/u.xml >/dev/null 2>&1; adb pull /sdcard/u.xml u.xml >/dev/null 2>&1; }
# 화면에서 글자·설명·부품 이름이 맞는 n번째(0부터) 것의 가운데를 찾는다. 예: find "$3곳 추가" · find tide_widget_day 3
find() {
  dump; python3 - "$1" "${2:-0}" <<'PY'
import html,re,sys
s=open('u.xml',encoding='utf-8').read();hits=[]
for n in re.findall(r'<node [^>]*>',s):
    a={k:html.unescape(v) for k,v in re.findall(r'([\w-]+)="([^"]*)"',n)}
    if any(re.fullmatch(sys.argv[1],a.get(k,'')) for k in('text','content-desc')) or a.get('resource-id','').endswith('/'+sys.argv[1]):
        x1,y1,x2,y2=map(int,re.findall(r'\d+',a['bounds']));hits.append(((x1+x2)//2,(y1+y2)//2))
if len(hits)>int(sys.argv[2]): print(*hits[int(sys.argv[2])])
PY
}
tap() {
  local at; at=$(find "$@")
  if [ -z "$at" ]; then echo "❌ 못 찾음: $*"; FAIL=1; return 1; fi
  echo "누름: $* ($at)"; adb shell input tap $at
}
# 지금 맨 위에 뜬 화면이 이것인가
top() { if adb shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | grep -q "$1"; then echo "✅ 떠 있음: $1"; else echo "❌ 안 떠 있음: $1"; FAIL=1; fi; }
# 지금 화면에 적힌 글자를 로그에 적는다
texts() { dump; python3 -c "import re;s=open('u.xml',encoding='utf-8').read();print('글자:',' | '.join(t for t in re.findall(r' (?:text|content-desc)=\"([^\"]+)\"',s))[:1200])"; }
# 지도 창의 웹 화면 안에서 누른다(왼쪽 위에서 잰 dp)
web() { adb shell input tap $(($1 * DPI / 160 + WX)) $(($2 * DPI / 160 + WY)); }
# 지금 몇 곳을 골라 두었나(「2곳 추가」의 2). 없으면 0
count() { dump; python3 -c "import re;m=re.search(r'\"(\d)곳 추가\"',open('u.xml',encoding='utf-8').read());print(m.group(1) if m else 0)"; }
# 지도에서 묶음 말풍선($1 $2)을 눌러 확대한 뒤, 지점 $3 곳이 잡힐 때까지 둘레를 눌러 한꺼번에 추가한다
pick() {
  local dx dy
  tap '1. 조석 지점 고르기'; sleep 25; shot "2_map_$1"; dump
  read -r WX WY <<<"$(python3 -c "
import re
m=re.search(r'class=\"android.webkit.WebView\"[^>]*bounds=\"\[(\d+),(\d+)\]',open('u.xml',encoding='utf-8').read());print(*(m.groups() if m else (0,0)))")"
  web "$1" "$2"; sleep 4
  local n=0 was
  for dy in 0 -30 30 -60 60 -90 90 -120 120 -150 150; do for dx in 0 60 -60 120 -120; do
    was=$n; web $((205 + dx)) $((330 + dy)); sleep 1
    n=$(count)
    if [ "$n" -lt "$was" ]; then web $((205 + dx)) $((330 + dy)); sleep 1; n=$(count); fi   # 이미 고른 곳을 또 눌러 취소됐다 — 되돌린다
    if [ "$n" = "$3" ]; then shot "2_picked_$1"; texts; adb shell input tap $(find "$3곳 추가"); sleep 12; top TideTestActivity; return; fi
  done; done
  echo "❌ 지점을 못 골랐다"; FAIL=1; shot 2_fail; adb shell input keyevent BACK; sleep 2
}
adb install -r "$1"; adb logcat -c
DPI=$(adb shell wm density | grep -oE '[0-9]+' | tail -1)
adb shell am start -n $P/$W.TideTestActivity; sleep 6; shot 1_app
pick 215 393 2; pick 329 322 1; shot 3_picked_all
# 고르는 화면에서 그 위젯이 보일 때까지 밀고 「홈 화면에 추가」를 누른다. 예: put 5 · 글자형은 put 5 "글자형 "
put() {
  local i y
  adb shell am start -n $P/$W.TideTestActivity >/dev/null; sleep 3
  for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 700 540 2000 200; done; sleep 1
  # 단추가 맨 아래에 조금만 걸쳐 있으면 눌러도 안 먹는다 — 가운데가 화면 아래 끝(2200)보다 위로 올 때까지 민다
  for i in $(seq 16); do y=$(find "${2:-}세로 $1칸.*홈 화면에 추가" | awk '{print $2}'); [ -n "$y" ] && [ "$y" -lt 2200 ] && break; adb shell input swipe 540 1700 540 1000 500; sleep 1; done
  shot "4_choose_${2:+text}$1"; tap "${2:-}세로 $1칸.*홈 화면에 추가"; sleep 5; shot "4_ask_${2:+text}$1"
  tap '(?i)add to home screen|add automatically|add'; sleep 4
  adb shell input keyevent HOME; sleep 15; shot "5_home_${2:+text}$1"
}
put 5; texts
# 바탕이 누름을 스스로 받아야 한다 — 비워 뒀을 때 사용자의 삼성 휴대폰에서 앱이 열렸다(이 가상 휴대폰의 홈 화면은 열지 않아 아래 시험만으로는 못 잡는다)
dump; if grep -oE '<node [^>]*tide_widget_root"[^>]*' u.xml | grep -q 'clickable="true"'; then echo "✅ 바탕이 누름을 받음"; else echo "❌ 바탕이 누름을 안 받음"; FAIL=1; fi
tap tide_widget_graph_top; sleep 4   # 그래프를 눌러도 앱이 열리지 않는다(사용자 2026-12-28)
if adb shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | grep -q TideTestActivity; then echo "❌ 그래프를 누르니 앱이 열림"; FAIL=1; fi
tap tide_widget_day 2; sleep 4; shot 6_day3
tap tide_widget_day 0; sleep 3
tap tide_widget_row_name; sleep 4; shot 7_other_place
# 특보가 없는 날에도 배지와 창을 볼 수 있게 자료를 지어 넣는다(가상 휴대폰 안에서만)
python3 - "$(adb shell date +%s | tr -d '\r')000" <<'PY'
import json,sys
z=json.load(open('android/app/src/main/res/raw/tide_widget_zones.json'));n=int(sys.argv[1])
w=lambda k,l:{"wrnTp":k,"wrnLvl":l,"tmFc":"2026년 12월 27일 10시 00분","tmEf":"2026년 12월 27일 12시 00분","tmCc":"29일 오전(09시~12시)"}
json.dump({"seaAt":n,"landAt":n,"sea":{s:{"c":w("풍랑","주의보"),"u":w("풍랑","경보")} for s in z["sea"]},
 "land":{l[0]:{"kind":"강풍","level":"주의보","efMs":n+7200000,"relMs":0,"clr":"","tmFc":"2026-12-27 10:00:00.0"} for l in z["land"]}},open('alerts.json','w'),ensure_ascii=False)
PY
adb push alerts.json /data/local/tmp/alerts.json >/dev/null; adb shell chmod 644 /data/local/tmp/alerts.json
adb shell "run-as $P cp /data/local/tmp/alerts.json files/tide_widget/alerts.json"
tap tide_widget_day 1; sleep 2; tap tide_widget_day 0; sleep 4; shot 8_badges
tap tide_widget_badge; sleep 4; shot 9_alert; top TideWidgetAlertActivity; texts; adb shell input keyevent BACK; sleep 3
tap tide_widget_row_badge; sleep 4; shot 10_alert_from_list; top TideWidgetAlertActivity; adb shell input keyevent BACK; sleep 3
# 지점이 여럿이면 「추가」 줄이 목록 아래에 숨어 있다 — 목록을 끝까지 올린다
read -r X Y <<<"$(find tide_widget_row_name 1)"
for i in 1 2 3; do [ -n "$X" ] && adb shell input swipe "$X" "$Y" "$X" $((Y - 500)) 300; sleep 1; done
tap tide_widget_more; sleep 8; shot 11_more; top TideWidgetPickActivity; adb shell input keyevent BACK; sleep 3
tap tide_widget_add; sleep 8; top TideWidgetPickActivity; adb shell input keyevent BACK; sleep 3; shot 12_end
put 2; adb shell input swipe 900 1200 100 1200 200; sleep 3; shot 13_small; put 3; adb shell input swipe 900 1200 100 1200 200; sleep 3; shot 14_mid
# 글자 크기를 「크게」로 — 놓인 위젯이 바로 커지나
adb shell am start -n $P/$W.TideTestActivity >/dev/null; sleep 3; for i in 1 2 3 4 5 6 7 8; do adb shell input swipe 540 700 540 2000 200; done; sleep 1
tap '크게'; sleep 3; shot 15_font
adb shell input swipe 540 1700 540 700 500; sleep 2; shot 15_font_preview   # 앱 안의 미리보기도 커졌나
adb shell input keyevent HOME; sleep 4; shot 16_large
# 밤새 잔 휴대폰 흉내 — 통신이 끊긴 채 특보가 3시간 묵었다. 「확인중」이 나오고, 통신이 붙으면 사람이 손대지 않아도 새로 받아야 한다
adb shell svc wifi disable; adb shell svc data disable; sleep 3
python3 -c "
import json;o=json.load(open('alerts.json'));o['seaAt']-=10800000;o['landAt']-=10800000;json.dump(o,open('alerts.json','w'),ensure_ascii=False)"
adb push alerts.json /data/local/tmp/alerts.json >/dev/null; adb shell "run-as $P cp /data/local/tmp/alerts.json files/tide_widget/alerts.json"
tap tide_widget_day 1; sleep 2; tap tide_widget_day 0; sleep 4; shot 17_offline
if [ -n "$(find '.*특보 확인 중.*')" ]; then echo "✅ 통신이 끊긴 동안 「확인중」"; else echo "❌ 「확인중」이 안 나옴"; FAIL=1; fi
adb shell svc wifi enable; adb shell svc data enable; sleep 45; shot 18_online
adb shell "run-as $P cat files/tide_widget/alerts.json" > got.json
if python3 -c "
import json;a=json.load(open('alerts.json'));b=json.load(open('got.json'));exit(0 if min(b['seaAt'],b['landAt'])>a['seaAt']+9000000 else 1)"; then echo "✅ 통신이 붙자 특보를 새로 받음"; else echo "❌ 통신이 붙어도 특보를 안 받음"; FAIL=1; fi
# 글자형 셋 — 홈 화면이 여러 쪽이라 쪽마다 찍는다
for n in 2 3 5; do put $n "글자형 "; done
adb shell input keyevent HOME; sleep 2
for i in 2 3 4 5; do adb shell input swipe 900 1200 100 1200 200; sleep 3; shot "19_text_page$i"; texts; done
adb shell dumpsys appwidget | grep -A2 "id=.*" | grep -E "TideWidget(Provider|Mid|Small|Text|TextMid|TextSmall)[}/ ]" | sort -u
adb shell "run-as $P ls -la files/tide_widget"
adb logcat -d | grep -E " (TideWidget|TideTest|TideTestServer|AndroidRuntime|RemoteViews|AppWidget[A-Za-z]*|Firebase[A-Za-z]*) *:" | tail -80 > shots/log.txt
cat shots/log.txt
grep -qE "FATAL EXCEPTION|미리보기를 못" shots/log.txt && FAIL=1
exit $FAIL
