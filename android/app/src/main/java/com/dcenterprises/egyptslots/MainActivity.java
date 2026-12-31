package com.dcenterprises.egyptslots;

import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private CasinoConfigRepository configRepository;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (configRepository == null) {
            configRepository = new DefaultCasinoConfigRepository(this);
        }

        // Attach a minimal native bridge so the web UI can confirm-exit only after
        // the user explicitly taps "Yes, Exit Game" in the exit confirmation modal.
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new NativeBackBridge(), "EgyptSlotsAndroid");
        }

        // Route hardware / gesture / soft-key Android Back presses into the web app's
        // step-by-step back stack instead of abruptly closing the game during checkout.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.post(() -> webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('egyptslots:android-back'));",
                        null
                    ));
                } else {
                    finish();
                }
            }
        });
    }

    private final class NativeBackBridge {
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finish());
        }
    }

    public CasinoConfigRepository getConfigRepository() {
        if (configRepository == null) {
            configRepository = new DefaultCasinoConfigRepository(this);
        }
        return configRepository;
    }

    public void setConfigRepositoryForTesting(CasinoConfigRepository customRepository) {
        this.configRepository = customRepository;
    }
}
