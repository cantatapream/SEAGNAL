#!/usr/bin/env bash
# 특보·조석 위젯을 한 앱에서 시험하도록 조석 브랜치를 빌드하는 자리에서만 합친다(어디에도 올리지 않는다).
# 사용자 2026-12-27 「조석앱과 특보앱을 굳이 두개로 나눠서 시험앱을 만들필요가 있겠어?」
# 부르는 곳: .github/workflows/build-apk.yml (widget_test + tide_ref) · 예: bash scripts/android/widget_both/both.sh claude/project-thread-q3tt32
# 두 위젯이 모두 main 에 들어가면 이 폴더는 필요 없다.
set -euo pipefail
git fetch -q --unshallow origin 2>/dev/null || true
git fetch -q origin "$1"
git config user.name ci; git config user.email ci@localhost
if ! git merge --no-edit --no-commit FETCH_HEAD; then
  # 글·작업 차례 파일은 앱에 들어가지 않는다. 그 밖의 파일이 부딪치면 멈춘다
  left=$(git diff --name-only --diff-filter=U | grep -vE '\.md$|^\.github/|^scripts/refactor/' || true)
  [ -z "$left" ] || { echo "합치지 못한 파일: $left"; exit 1; }
fi
A=android/app/src W=$A/widgettest T=$A/tidetest
cp -r $T/java/. $W/java/
mkdir -p $W/assets && cp $T/assets/tide_seed.json $W/assets/   # 처음부터 넣어 두는 조석 지점
cp scripts/android/widget_both/BothTestActivity.java $W/java/com/seagnal/app/widgettest/
sed -i 's/DeviceDefault\.NoActionBar/DeviceDefault.Light.NoActionBar/; s/widgettest\.WidgetTestActivity/widgettest.BothTestActivity/; s#</application>#<provider android:name="com.seagnal.app.tidetest.TideTestServer" android:authorities="${applicationId}.tidetest" android:exported="false" /></application>#' $W/AndroidManifest.xml
sed -i 's/특보위젯 시험/바다위젯 시험/' $W/res/values/strings.xml
sed -i 's/조석위젯 시험/바다위젯 시험/' $W/java/com/seagnal/app/tidewidget/TideTestActivity.java
# 글자 크기 단추 하나로 두 위젯과 첫 화면의 특보 미리보기가 함께 바뀌게
F=$W/java/com/seagnal/app/tidewidget/TideTestActivity.java
sed -i 's/if (TideWidgetStore.setFont(this, one\[0\]))/com.seagnal.app.warnwidget.WarnWidgetProvider.setFont(this, one[0]); com.seagnal.app.warnwidget.WarnWidgetPreview.redraw(); &/' $F
grep -q 'WarnWidgetProvider.setFont' $F || { echo '글자 크기 단추를 잇지 못했다'; exit 1; }
sed -i "/\"WARN_WIDGET_SERVER\", '\"http:/a\            buildConfigField \"String\", \"TIDE_WIDGET_SERVER\", '\"http://127.0.0.1:17432\"'" android/app/build.gradle
D=$W/assets/tidetest; mkdir -p $D && cp client/tide_widget_pick.html $D/
for f in $(grep -oE 'src="[^/"?][^"?]*' $D/tide_widget_pick.html | cut -c6-); do mkdir -p "$D/$(dirname "$f")" && cp "client/$f" "$D/$f"; done
# 가상 휴대폰 점검도 합친 앱으로
sed -i 's/widgettest\.WidgetTestActivity/widgettest.BothTestActivity/' scripts/android/widget_test_smoke.sh
sed -i 's/com\.seagnal\.app\.tidetest/com.seagnal.app.staging/; s#\$P/\$W\.TideTestActivity#$P/com.seagnal.app.widgettest.BothTestActivity#g; s/top TideTestActivity/top BothTestActivity/; s/grep -q TideTestActivity/grep -q BothTestActivity/; s#shots#shots/tide#g' scripts/android/tide_test_smoke.sh
sed -i 's/seq 16/seq 24/' scripts/android/tide_test_smoke.sh   # 특보 칸이 위에 있어 더 내려 가야 한다
sed -i "s/^  tap '1\. 조석 지점 고르기'/  for i in 1 2 3 4 5 6; do [ -n \"\$(find '1. 조석 지점 고르기')\" ] \&\& break; adb shell input swipe 540 1700 540 1000 500; sleep 1; done; tap '1. 조석 지점 고르기'/" scripts/android/tide_test_smoke.sh
