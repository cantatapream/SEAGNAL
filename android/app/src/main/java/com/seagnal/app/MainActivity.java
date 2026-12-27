package com.seagnal.app;

import org.json.JSONObject;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.seagnal.app.voice.SeagnalAssistantPlugin;
import com.seagnal.app.locationalert.LocationPermPlugin;
import com.seagnal.app.update.AppUpdatePlugin;
import com.seagnal.app.tidewidget.TideWidgetPlugin;

/**
 * SEAGNAL Android 앱의 메인 Activity (Capacitor BridgeActivity 확장).
 *
 * [역할]
 *   - WebView 기본 설정 (텍스트 줌 100% 고정, 핀치 줌 활성화)
 *   - 네트워크 오류 시 커스텀 오프라인 페이지 표출
 *   - Capacitor 브릿지 기능 유지 (BridgeWebViewClient 상속)
 *
 * [WebView 정책]
 *   - setTextZoom(100): 시스템 폰트 크기(접근성 설정) 무시 — 모든 사용자에게
 *     동일한 레이아웃 보장. 텍스트 크기는 앱 자체 설정(설정 모달)으로 조정.
 *   - 핀치 줌: 지도/이미지 확대 가능. zoom controls 버튼은 숨김.
 *   - 메인 프레임 로딩 실패 → 다크 테마 오프라인 HTML 로 fallback
 *     (서브 리소스 실패는 Capacitor 기본 처리)
 *
 * [연계]
 *   - capacitor.config.json: server.url 또는 androidScheme 설정
 *   - 웹뷰 안의 JS — capacitor-plugins.js 가 native API 호출
 */
public class MainActivity extends BridgeActivity {

    /**
     * WebView HTTP 캐시 1회 강제 비우기 토큰.
     *
     * [왜 필요한가]
     *   앱은 원격(fly.dev)에서 index2.html/js/css 를 로드한다. 과거 이 응답들에
     *   Cache-Control 헤더가 없어 WebView 가 휴리스틱 캐싱으로 오래 보관 →
     *   서버를 고쳐 배포(no-cache 헤더 부여)해도, 단말에 이미 캐시된 옛
     *   index2.html 은 만료 전까지 재검증조차 하지 않아 수정이 화면에 반영되지
     *   않는 문제가 있었다(시정 뱃지·부이 버튼 잔상 등).
     *
     * [동작]
     *   설치된 빌드의 토큰이 직전 저장값보다 크면, 첫 실행 시 1회만
     *   webView.clearCache(true) 로 누적 캐시를 비운다. 그 뒤 받는 index2.html
     *   은 no-cache 라 이후로는 항상 최신으로 유지된다. 매 실행마다 지우지
     *   않으므로(토큰 동일하면 skip) 이미지·폰트 재다운로드 낭비도 없다.
     *
     *   ⚠️ 서버측 수정을 단말에 강제 반영해야 할 때 이 값을 1 올려 배포한다.
     */
    private static final int WEBVIEW_CACHE_BUST_TOKEN = 8;

    /** 현재 오프라인 에러 페이지가 표시 중인지 여부 — onPageStarted 에서 reset. */
    private boolean isShowingError = false;
    /** 마지막으로 실패한 URL — "다시 시도" 버튼이 이 URL 로 재로드 시도. */
    private String lastFailedUrl = null;

    /**
     * [Phase 2b] 알림 탭 딥링크 extra 키.
     *   네이티브 태풍 반경 알림(LocationAlertNotifier.notify(...,url))이 절대 URL 을 이 키로 싣는다.
     *   killed 상태에서 알림을 누르면 MainActivity 가 cold-start 되는데, 이 URL 을 읽어 WebView 를
     *   해당 통보문/행동요령 화면으로 1회 이동시킨다. (JS localNotificationActionPerformed 는 네이티브
     *   알림 탭을 받지 못하므로, 딥링크가 실제로 동작하려면 여기서 직접 읽어야 한다.)
     */
    private static final String EXTRA_NOTIFICATION_URL = "url";

    /**
     * Capacitor 브릿지 초기화 전에 커스텀 플러그인을 등록한다.
     * (음성 비서 네이티브 서비스 제어용 SeagnalAssistant 플러그인)
     */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SeagnalAssistantPlugin.class);
        registerPlugin(LocationPermPlugin.class);   // 위치 '항상 허용' 네이티브 권한 요청
        registerPlugin(AppUpdatePlugin.class);      // 앱 안 업데이트(Play 유연형) — JS: Capacitor.Plugins.SeagnalAppUpdate
        registerPlugin(TideWidgetPlugin.class);     // 홈 화면 조석 위젯에 즐겨찾기 넘기기 — JS: Capacitor.Plugins.SeagnalTideWidget
        super.onCreate(savedInstanceState);
    }

    /**
     * Activity 시작 시점 hook — WebView 가 준비된 직후 폰트 줌/핀치 줌 설정 +
     * 커스텀 WebViewClient 등록.
     */
    @Override
    public void onStart() {
        super.onStart();
        WebView webView = getBridge().getWebView();
        if (webView != null) {
            // [캐시 버스트] 새 빌드 설치 후 첫 실행 시에만 누적 WebView 캐시 1회 제거.
            //   (원격 로드 앱이라, 옛 무헤더 캐시에 갇혀 서버 수정이 반영 안 되는
            //    문제를 끊어준다. 이후엔 서버의 no-cache 헤더로 최신 유지.)
            try {
                SharedPreferences prefs = getSharedPreferences("seagnal_app", Context.MODE_PRIVATE);
                if (prefs.getInt("webview_cache_bust_token", 0) < WEBVIEW_CACHE_BUST_TOKEN) {
                    webView.clearCache(true);
                    prefs.edit().putInt("webview_cache_bust_token", WEBVIEW_CACHE_BUST_TOKEN).apply();
                }
            } catch (Exception e) { /* 캐시 제거 실패는 비치명적 */ }

            // 시스템 폰트 크기 설정을 무시하고 100%로 고정
            WebSettings settings = webView.getSettings();
            settings.setTextZoom(100);

            // 핀치 줌(두 손가락 확대/축소) 활성화
            settings.setSupportZoom(true);
            settings.setBuiltInZoomControls(true);
            settings.setDisplayZoomControls(false); // +/- 버튼 숨김

            // BridgeWebViewClient를 상속하여 Capacitor 브릿지 기능을 유지하면서
            // 네트워크 에러 감지 기능 추가
            webView.setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    // 메인 프레임 로딩 에러만 커스텀 처리 (이미지, CSS 등 서브리소스 에러는 Capacitor 기본 처리)
                    if (request.isForMainFrame()) {
                        isShowingError = true;
                        lastFailedUrl = request.getUrl().toString();
                        view.loadDataWithBaseURL(null, getOfflineErrorHtml(lastFailedUrl), "text/html", "UTF-8", null);
                    } else {
                        super.onReceivedError(view, request, error);
                    }
                }

                @Override
                public void onPageStarted(WebView view, String url, Bitmap favicon) {
                    // 에러 페이지의 자체 로딩은 무시
                    if (url == null || url.equals("about:blank")) return;
                    isShowingError = false;
                    super.onPageStarted(view, url, favicon);
                }
            });

            // [음성 비서 삭제 2026-11-19, 사용자 지시] WebView 의 마이크 권한 요청을 허용하던 WebChromeClient 를 지웠다.
            //   Capacitor 기본 BridgeWebChromeClient 가 그대로 쓰인다(파일 선택 등 기본 동작 유지).

            // [Phase 2b] 알림 탭 딥링크 — cold-start 시 런치 인텐트에 url 이 있으면 그 화면으로 이동.
            //   (위 WebView 설정/캐시버스트 로직과 독립. url 이 없으면 아무것도 하지 않아 기본 홈 로드 유지.)
            handleNotificationDeepLink(getIntent(), false);
        }
    }

    /**
     * [Phase 2b] 앱이 이미 떠 있을 때(SINGLE_TOP) 알림을 다시 탭하면 새 인텐트가 여기로 온다.
     *   같은 딥링크 처리 경로로 WebView 를 이동. 기존 동작에는 영향 없음.
     */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent); // getIntent() 가 최신 인텐트를 반환하도록 갱신
        handleNotificationDeepLink(intent, true);
    }

    /**
     * [Phase 2b] 알림 인텐트의 딥링크 URL(extra "url" 또는 data Uri)을 읽어 그 화면을 1회 연다.
     *   - 완전 방어적: url 없음/빈문자/WebView null/예외 → 아무 동작 없이 기본 앱 열기로 폴백(크래시 금지).
     *   - 처리 후 extra 를 제거해 onStart 재진입(화면 회전/복귀) 시 재이동을 막는다.
     *   - 캐시버스트/오프라인 폴백 로직과 무관.
     *
     * [2026-12-13 사용자 「앱이 켜져 있는 상태에서 그 푸시 알림을 눌렀을 때 앱이 재시작되는 게 아니라 그 화면으로 바로 넘어가지게」]
     *   종전: 앱이 켜져 있어도(onNewIntent) webView.loadUrl(url) — 화면을 통째로 다시 불러와 "재시작"처럼 보였다.
     *   지금: 앱이 켜져 있으면(warm=true) 페이지의 js/push/push_open.js(window.SeagnalPushOpen.open)에 맡긴다 —
     *         지금 화면 위에서 그 화면만 연다. 그 함수가 없는 화면(오프라인 안내 화면 등)이면 종전처럼 주소로 이동한다.
     *         서버 푸시(FCM)는 앱 화면 쪽(capacitor-plugins.js pushNotificationActionPerformed)도 같은 주소로 부르지만,
     *         push_open.js 가 3초 안에 같은 주소는 한 번만 연다.
     *         앱이 꺼져 있었으면(warm=false) 종전처럼 loadUrl.
     *   상대경로(예 "/?assistant=ocean&layer=typhoon" — 서버 태풍 푸시)는 종전에 무시돼 첫 화면만 열렸다 → 서버 주소를 붙여 연다.
     *   [연계] client/js/push/push_open.js · client/capacitor-plugins.js · locationalert/LocationAlertNotifier.notify
     */
    private void handleNotificationDeepLink(Intent intent, boolean warm) {
        if (intent == null) return;
        try {
            String url = intent.getStringExtra(EXTRA_NOTIFICATION_URL);
            if (TextUtils.isEmpty(url)) {
                // extra 가 없으면 data Uri 폴백(notify 가 둘 다 싣지만 방어적으로 확인).
                Uri data = intent.getData();
                if (data != null) url = data.toString();
            }
            if (TextUtils.isEmpty(url)) return;             // 일반 실행 → 기본 홈 유지
            if (url.startsWith("/")) {
                String base = getBridge() != null ? getBridge().getServerUrl() : null;
                if (TextUtils.isEmpty(base)) return;
                url = (base.endsWith("/") ? base.substring(0, base.length() - 1) : base) + url;
            }
            if (!url.startsWith("http")) return;            // 절대 URL 만 연다

            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView == null) return;

            final String target = url;
            // 한 번만 이동하도록 extra/ data 소비.
            intent.removeExtra(EXTRA_NOTIFICATION_URL);
            intent.setData(null);

            if (warm) {
                final String js = "(function(u){try{if(window.SeagnalPushOpen&&window.SeagnalPushOpen.open){window.SeagnalPushOpen.open(u);return;}}catch(e){}location.href=u;})("
                        + JSONObject.quote(target) + ");";
                webView.post(new Runnable() {
                    @Override public void run() {
                        try { webView.evaluateJavascript(js, null); }
                        catch (Throwable t) { try { webView.loadUrl(target); } catch (Throwable ignore) { /* 기본 앱 열기로 폴백 */ } }
                    }
                });
                return;
            }

            webView.post(new Runnable() {
                @Override public void run() {
                    try { webView.loadUrl(target); } catch (Throwable ignore) { /* 기본 앱 열기로 폴백 */ }
                }
            });
        } catch (Throwable ignore) {
            // 어떤 실패도 기본 앱 열기로 폴백(절대 크래시 금지).
        }
    }

    /**
     * 네트워크 연결 상태 확인
     */
    private boolean isNetworkAvailable() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null) {
            NetworkInfo activeNetwork = cm.getActiveNetworkInfo();
            return activeNetwork != null && activeNetwork.isConnected();
        }
        return false;
    }

    /**
     * 오프라인 에러 페이지 HTML
     * 앱의 다크 테마(#080a0f ~ #1c2640)에 맞춘 디자인
     */
    private String getOfflineErrorHtml(String retryUrl) {
        // XSS 방지를 위해 URL에서 위험 문자 이스케이프
        String safeUrl = retryUrl.replace("\\", "\\\\").replace("'", "\\'").replace("\"", "&quot;");
        return "<!DOCTYPE html>" +
            "<html lang='ko'>" +
            "<head>" +
            "<meta charset='UTF-8'>" +
            "<meta name='viewport' content='width=device-width, initial-scale=1.0'>" +
            "<style>" +
            "* { margin: 0; padding: 0; box-sizing: border-box; }" +
            "body {" +
            "  font-family: 'Inter', 'Noto Sans KR', sans-serif;" +
            "  background: linear-gradient(180deg, #080a0f 0%, #111525 50%, #080a0f 100%);" +
            "  color: #ffffff;" +
            "  display: flex;" +
            "  align-items: center;" +
            "  justify-content: center;" +
            "  min-height: 100vh;" +
            "  text-align: center;" +
            "  padding: 24px;" +
            "}" +
            ".error-container {" +
            "  max-width: 340px;" +
            "}" +
            ".error-icon {" +
            "  width: 80px;" +
            "  height: 80px;" +
            "  margin: 0 auto 28px;" +
            "  border-radius: 50%;" +
            "  background: rgba(255, 82, 82, 0.12);" +
            "  display: flex;" +
            "  align-items: center;" +
            "  justify-content: center;" +
            "}" +
            ".error-icon svg {" +
            "  width: 40px;" +
            "  height: 40px;" +
            "  stroke: #ff5252;" +
            "  fill: none;" +
            "  stroke-width: 2;" +
            "  stroke-linecap: round;" +
            "  stroke-linejoin: round;" +
            "}" +
            ".error-title {" +
            "  font-size: 1.3rem;" +
            "  font-weight: 700;" +
            "  margin-bottom: 12px;" +
            "  color: #ffffff;" +
            "}" +
            ".error-message {" +
            "  font-size: 0.95rem;" +
            "  color: #94a3b8;" +
            "  line-height: 1.6;" +
            "  margin-bottom: 32px;" +
            "}" +
            ".retry-button {" +
            "  display: inline-flex;" +
            "  align-items: center;" +
            "  gap: 8px;" +
            "  padding: 14px 32px;" +
            "  background: #448aff;" +
            "  color: #ffffff;" +
            "  border: none;" +
            "  border-radius: 12px;" +
            "  font-size: 1rem;" +
            "  font-weight: 600;" +
            "  cursor: pointer;" +
            "  transition: background 0.2s;" +
            "  -webkit-tap-highlight-color: transparent;" +
            "}" +
            ".retry-button:active {" +
            "  background: #2962ff;" +
            "}" +
            ".retry-button svg {" +
            "  width: 18px;" +
            "  height: 18px;" +
            "  stroke: #ffffff;" +
            "  fill: none;" +
            "  stroke-width: 2;" +
            "  stroke-linecap: round;" +
            "  stroke-linejoin: round;" +
            "}" +
            "</style>" +
            "</head>" +
            "<body>" +
            "<div class='error-container'>" +
            "  <div class='error-icon'>" +
            "    <svg viewBox='0 0 24 24'>" +
            "      <line x1='1' y1='1' x2='23' y2='23'/>" +
            "      <path d='M16.72 11.06A10.94 10.94 0 0 1 19 12.55'/>" +
            "      <path d='M5 12.55a10.94 10.94 0 0 1 5.17-2.39'/>" +
            "      <path d='M10.71 5.05A16 16 0 0 1 22.56 9'/>" +
            "      <path d='M1.42 9a15.91 15.91 0 0 1 4.7-2.88'/>" +
            "      <path d='M8.53 16.11a6 6 0 0 1 6.95 0'/>" +
            "      <line x1='12' y1='20' x2='12.01' y2='20'/>" +
            "    </svg>" +
            "  </div>" +
            "  <h1 class='error-title'>인터넷에 연결할 수 없습니다</h1>" +
            "  <p class='error-message'>" +
            "    네트워크 연결 상태를 확인한 후<br>다시 시도해 주세요." +
            "  </p>" +
            "  <button class='retry-button' onclick=\"window.location.href='" + safeUrl + "'\">" +
            "    <svg viewBox='0 0 24 24'>" +
            "      <polyline points='23 4 23 10 17 10'/>" +
            "      <path d='M20.49 15a9 9 0 1 1-2.12-9.36L23 10'/>" +
            "    </svg>" +
            "    다시 시도" +
            "  </button>" +
            "</div>" +
            "</body>" +
            "</html>";
    }
}
