/*
 * ============================================================================
 * 파일명: watchdog/twa/src/main/java/com/seagnal/admin/ChromeLauncherActivity.java
 * 역할  : 관리자 앱 아이콘을 누르면 감시자 화면을 띄우는 첫 화면. 구글 라이브러리의 LauncherActivity 그대로인데,
 *         화면을 띄울 브라우저를 휴대폰의 기본 브라우저가 아니라 「크롬」으로 정한다(크롬이 없거나 꺼져 있으면 라이브러리가 고르는 대로).
 *         이 앱에 있는 우리 코드는 이 파일 하나뿐이다.
 * ----------------------------------------------------------------------------
 * [왜 크롬으로 정하나] 2026-12-15 사용자 휴대폰(기본 브라우저가 삼성 인터넷 31)에서 앱 알림이 한 번도 뜨지 않았다.
 *   감시자 기록에 남은 것: 「삼성 인터넷 31 · 관리자 앱 안 · 화면이 본 알림 권한 묻기 전(푸시 묻기 전)」 그리고
 *   「신호를 1번 보냈고 휴대폰이 글을 받으러 온 것은 0번」 뒤 응답 410. 앱의 알림 허용은 켜져 있었다(설정 화면 「허용됨」, 판 1.7).
 *   곧 삼성 인터넷이 이 앱을 띄울 때는 사이트의 알림 권한이 허용으로 바뀌지 않아, 알림 신호를 받자마자 버리고 등록을 끊는다.
 *   이 라이브러리의 「알림 맡기기」(DelegationService)는 크롬을 기준으로 만들어졌다 — 라이브러리 문서의 지원표(2021-01)에도
 *   삼성 인터넷은 전체 화면만 되고 알림 맡기기는 안 된다고 적혀 있다(watchdog/README.md 「어느 브라우저가 띄우나」).
 *   확인: 판 1.8(이 파일이 처음 들어간 판)을 깐 뒤 같은 휴대폰에서 알림이 「SEA:GNAL 관리자」 이름으로 떴다(2026-12-15 23:54 사용자 화면 —
 *   「알림 연결 완료」와 23:54 문의 「💬 관리자와 대화」).
 * ----------------------------------------------------------------------------
 * [연계]
 *  - 사용하는 파일 : 라이브러리 android-browser-helper 2.8.0 의 LauncherActivity · TwaLauncher
 *  - 마크업        : ../../../../AndroidManifest.xml 의 <activity android:name=".ChromeLauncherActivity">(여는 주소·색은 거기 meta-data)
 *                    와 <queries>(안드로이드 11 이상에서 크롬이 깔려 있는지 보려면 필요)
 *  - 나를 쓰는 곳  : 안드로이드(앱 아이콘 · 감시자 주소 링크 · 알림을 눌렀을 때)
 *  - 검사          : local_server/scripts/test_watchdog_twa.js · .github/workflows/watchdog-apk.yml 의 smoke(에뮬레이터에서 켜 본다)
 * [로드 순서] 해당 없음 — 안드로이드가 매니페스트를 보고 띄운다.
 * ============================================================================
 */
package com.seagnal.admin;

import android.content.pm.PackageManager;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

public class ChromeLauncherActivity extends LauncherActivity {
    /** 크롬의 꾸러미 이름(정식 판). 베타·개발자 판은 일부러 넣지 않았다 — 로그인과 알림 등록이 브라우저마다 따로라 하나로 고정한다. */
    private static final String CHROME = "com.android.chrome";

    /**
     * 화면을 띄울 도구를 만든다. 크롬이 깔려 있고 켜져 있으면 크롬으로, 아니면 라이브러리가 고르는 브라우저(기본 브라우저)로.
     * 예: 기본 브라우저가 삼성 인터넷이어도 크롬이 있으면 → 크롬이 주소창 없이 띄운다.
     * @return 화면을 띄울 도구 [연계] ← LauncherActivity.onCreate (라이브러리가 부른다) / → TwaLauncher
     */
    @Override
    protected TwaLauncher createTwaLauncher() {
        return chromeUsable() ? new TwaLauncher(this, CHROME) : super.createTwaLauncher();
    }

    /**
     * 크롬이 깔려 있고 「사용 중지」가 아닌지 본다.
     * @return 쓸 수 있으면 true [연계] ← createTwaLauncher / 매니페스트의 <queries> 가 있어야 안드로이드 11 이상에서 보인다
     */
    private boolean chromeUsable() {
        try {
            return getPackageManager().getApplicationInfo(CHROME, 0).enabled;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }
}
