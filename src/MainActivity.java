package app.stationbook.local;

import android.app.Activity;
import android.content.*;
import android.graphics.Insets;
import android.os.*;
import android.view.*;
import android.webkit.*;
import java.io.IOException;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private final Transport http = new Transport();
    private Vault vault;
    private WebView web;
    private static final String ROOT = "https://stationbook.invalid/";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new Vault(this);
        getWindow().setStatusBarColor(0xfff6f7fb);
        getWindow().setNavigationBarColor(0xffffffff);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        if (Build.VERSION.SDK_INT >= 35) {
            web.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets pad = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith(ROOT)) {
                    String name = url.substring(ROOT.length());
                    if (name.matches("index\\.html|ui\\.css|app\\.js|engine\\.js")) {
                        String mime = name.endsWith("html") ? "text/html" : name.endsWith("css") ? "text/css" : "text/javascript";
                        try { return new WebResourceResponse(mime, "UTF-8", getAssets().open(name)); }
                        catch (IOException e) { return new WebResourceResponse(mime, "UTF-8", null); }
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }
        });
        web.addJavascriptInterface(new Bridge(), "Station");
        setContentView(web);
        web.loadUrl(ROOT + "index.html");
    }

    public final class Bridge {
        @JavascriptInterface public String read() {
            try { return vault.load(); } catch (Exception ex) { return "!"; }
        }
        @JavascriptInterface public boolean write(String json) {
            try { vault.save(json); return true; } catch (Exception ex) { return false; }
        }
        @JavascriptInterface public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("站簿", text)));
        }
        @JavascriptInterface public void cancel() { http.cancel(); }
        @JavascriptInterface public void request(int id, String url, String auth, String key, String body, int seconds) {
            int batch = http.generation();
            pool.execute(() -> {
                Transport.Result res = http.run(id, batch, url, auth, key, body, seconds);
                String json = JSONObject.quote(res.body).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
                runOnUiThread(() -> {
                    if (!isDestroyed()) web.evaluateJavascript("window.receive("+id+","+res.code+","+json+")", null);
                });
            });
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("typeof goBack==='function' && goBack()", result -> {
            if (!"true".equals(result)) finish();
        });
    }
    @Override protected void onDestroy() {
        http.close();
        pool.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
