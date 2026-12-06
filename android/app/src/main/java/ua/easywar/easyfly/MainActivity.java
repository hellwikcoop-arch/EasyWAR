package ua.easywar.easyfly;

// EasyFLY для Android: WebView з офлайн-сторінкою assets/EasyFLY.html (ios/EasyFLY/Web, npm run build:easyfly-ios).
// Мережі немає: у маніфесті нема дозволу INTERNET, а WebView відкриває лише file:///android_asset,
// blob: і data:. Дані — зашифроване сховище сторінки (IndexedDB/localStorage WebView у теці застосунку).
// Вибір файлу (.easyfly) — системний вибір документів; «Копія у файл…» — системне «Зберегти як».

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    static final String PAGE = "file:///android_asset/EasyFLY.html";
    private static final int PICK_FILE = 1;
    private static final int SAVE_FILE = 2;
    private static final int BG = Color.rgb(0x14, 0x14, 0x14);

    private WebView webView;
    private ValueCallback<Uri[]> pendingPick;
    private byte[] pendingSave;

    /** Дозволені адреси: лише вбудована сторінка та її blob:/data:. Усе інше — заборонено. */
    static boolean isAllowed(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(java.util.Locale.ROOT);
        return u.startsWith("file:///android_asset/") || u.startsWith("blob:") || u.startsWith("data:")
                || u.equals("about:blank");
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Window window = getWindow();
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Android 15 малює під системними панелями: відступаємо на їхню висоту (і клавіатуру).
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true); // сторінка — лише вбудований файл; мережі немає
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);           // лише для file:///android_asset
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setBlockNetworkLoads(true);         // друга лінія оборони, крім відсутнього дозволу INTERNET
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (android.os.Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(false); // не звертатися до Google
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        webView.addJavascriptInterface(new Bridge(), "EasyFLYAndroid");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isAllowed(request.getUrl().toString());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (isAllowed(request.getUrl().toString())) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null,
                        new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.evaluateJavascript(SAVE_HOOK, null);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // Система вивантажила сторінку: відкриваємо знову (дані в сховищі, замок попросить фразу).
                recreate();
                return true;
            }
        });
        webView.setWebChromeClient(new Chrome());
        webView.setDownloadListener((url, ua, disposition, mime, length) ->
                toast("Збереження з цієї адреси не підтримується."));

        // Завжди вантажимо сторінку наново. restoreState() після перестворення активності (поворот,
        // зміна шрифту, вивантаження системою) лишав WebView порожнім, бо збережена історія могла
        // бути неповною (знайдено регресійним прогоном у CI). Дані живуть у сховищі сторінки,
        // замок просто попросить фразу.
        webView.loadUrl(PAGE);
    }

    /**
     * Сторінка зберігає копію через <a download href="blob:..."> (src/mobile/easyfly/main.js, download()).
     * WebView таких посилань не вміє: перехоплюємо клік, читаємо blob і віддаємо байти застосунку.
     */
    static final String SAVE_HOOK = "(function(){if(window.__efAndroidSave)return;window.__efAndroidSave=1;"
            + "var orig=HTMLAnchorElement.prototype.click;"
            + "HTMLAnchorElement.prototype.click=function(){var h=this.href||'';"
            + "if(this.hasAttribute('download')&&(h.indexOf('blob:')===0||h.indexOf('data:')===0)){"
            + "var name=this.getAttribute('download')||'EasyFLY.easyfly';"
            + "fetch(h).then(function(r){return r.arrayBuffer();}).then(function(buf){"
            + "var b=new Uint8Array(buf),s='',i,n=0x8000;for(i=0;i<b.length;i+=n){s+=String.fromCharCode.apply(null,b.subarray(i,i+n));}"
            + "EasyFLYAndroid.saveFile(name,btoa(s));}).catch(function(e){EasyFLYAndroid.saveFailed(String(e));});return;}"
            + "return orig.call(this);};})();";

    final class Bridge {
        @JavascriptInterface
        public void saveFile(String name, String base64) {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            runOnUiThread(() -> {
                pendingSave = bytes;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/octet-stream");
                intent.putExtra(Intent.EXTRA_TITLE, safeName(name));
                try {
                    startActivityForResult(intent, SAVE_FILE);
                } catch (Exception e) {
                    pendingSave = null;
                    toast("Немає застосунку для збереження файлів.");
                }
            });
        }

        @JavascriptInterface
        public void saveFailed(String message) {
            runOnUiThread(() -> toast("Не вдалося підготувати файл: " + message));
        }
    }

    static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", "_").trim();
        return n.isEmpty() ? "EasyFLY.easyfly" : n;
    }

    final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingPick != null) pendingPick.onReceiveValue(null);
            pendingPick = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*"); // .easyfly не має MIME-типу в Android: фільтр розширення робить сторінка
            try {
                startActivityForResult(intent, PICK_FILE);
            } catch (Exception e) {
                pendingPick = null;
                toast("Немає застосунку для вибору файлів.");
                return false;
            }
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(message).setCancelable(false)
                    .setPositiveButton("Гаразд", (d, w) -> result.confirm()).show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(message).setCancelable(false)
                    .setNegativeButton("Скасувати", (d, w) -> result.cancel())
                    .setPositiveButton("Так", (d, w) -> result.confirm()).show();
            return true;
        }

        @Override
        public boolean onJsPrompt(WebView view, String url, String message, String def, JsPromptResult result) {
            EditText input = new EditText(MainActivity.this);
            input.setText(def);
            new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input).setCancelable(false)
                    .setNegativeButton("Скасувати", (d, w) -> result.cancel())
                    .setPositiveButton("Гаразд", (d, w) -> result.confirm(input.getText().toString())).show();
            return true;
        }
    }

    @Override
    protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request, code, data);
        if (request == PICK_FILE) {
            Uri[] picked = (code == RESULT_OK && data != null && data.getData() != null)
                    ? new Uri[]{data.getData()} : null;
            if (pendingPick != null) pendingPick.onReceiveValue(picked);
            pendingPick = null;
        } else if (request == SAVE_FILE) {
            byte[] bytes = pendingSave;
            pendingSave = null;
            if (code != RESULT_OK || data == null || data.getData() == null || bytes == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (out == null) throw new java.io.IOException("немає доступу");
                out.write(bytes);
                toast("Копію збережено.");
            } catch (Exception e) {
                toast("Не вдалося зберегти: " + e.getMessage());
            }
        }
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show();
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause(); // сторінка бачить «у фоні» і веде відлік автозамка
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
