package app.quietrooms;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView room;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xff10101b);
        getWindow().setNavigationBarColor(0xff10101b);
        room = new WebView(this);
        room.setBackgroundColor(0xff10101b);
        room.getSettings().setJavaScriptEnabled(true);
        room.getSettings().setDomStorageEnabled(true);
        room.getSettings().setAllowFileAccess(false);
        room.getSettings().setAllowContentAccess(false);
        room.addJavascriptInterface(new ClipboardBridge(), "QuietRoomNative");
        room.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!"https".equals(request.getUrl().getScheme()) || !HOST.equals(request.getUrl().getHost())) {
                    return missing();
                }
                String path = request.getUrl().getPath();
                String type;
                switch (path) {
                    case "/index.html": type = "text/html"; break;
                    case "/style.css": type = "text/css"; break;
                    case "/app.js": type = "text/javascript"; break;
                    case "/dusk.webp": type = "image/webp"; break;
                    case "/sounds/brown-noise.mp3":
                    case "/sounds/rain.mp3":
                    case "/sounds/fireplace.mp3":
                    case "/sounds/wind-lake.mp3": type = "audio/mpeg"; break;
                    default: return missing();
                }
                try {
                    return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open("web" + path));
                } catch (IOException ignored) {
                    return missing();
                }
            }
        });
        setContentView(room);
        room.loadUrl("https://" + HOST + "/index.html?native=1");
    }

    @Override
    protected void onDestroy() {
        setContentView(new android.widget.FrameLayout(this));
        room.destroy();
        super.onDestroy();
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    public final class ClipboardBridge {
        @JavascriptInterface
        public void copyText(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    getSystemService(ClipboardManager.class)
                            .setPrimaryClip(ClipData.newPlainText("Quiet Room mix", text));
                }
            });
        }
    }
}
