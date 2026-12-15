package com.nexuscrm.saas;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private long lastBackPressMs = 0L;
    private View rootContentView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        // Edge-to-Edge real compatible con Android 10–16 (API 29–36)
        WindowCompat.setDecorFitsSystemWindows(window, false);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }

        rootContentView = findViewById(android.R.id.content);

        // Detectar modo oscuro inicial del sistema para evitar destellos al arrancar
        int nightFlags = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean initialDark = (nightFlags == Configuration.UI_MODE_NIGHT_YES);
        applySystemBarAppearance(initialDark ? "#090d16" : "#f8fafc", initialDark);

        // Verificación inteligente de barras superior (status bar + notch/cámara),
        // barra inferior (gestos / 3 botones) y teclado virtual (IME) en cada móvil
        if (rootContentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(rootContentView, (view, windowInsets) -> {
                Insets barsAndCutout = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

                int top = Math.max(0, barsAndCutout.top);
                int left = Math.max(0, barsAndCutout.left);
                int right = Math.max(0, barsAndCutout.right);
                int bottom = Math.max(barsAndCutout.bottom, imeInsets.bottom);

                view.setPadding(left, top, right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(rootContentView);
        }

        // Puente JS nativo para sincronizar color de barras superior/inferior con el tema del CRM
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.addJavascriptInterface(new SystemBarsJsBridge(), "NexusAndroidBridge");
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        }

        // Gestos móviles nativos de Android: gesto "Atrás" desde los bordes laterales
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
                if (webView == null) {
                    handleExitConfirmation();
                    return;
                }

                webView.evaluateJavascript(
                    "(function(){ try { return typeof window.__nexusHandleAndroidBack === 'function' ? window.__nexusHandleAndroidBack() : 'none'; } catch(e){ return 'none'; } })()",
                    result -> {
                        String cleaned = (result == null) ? "none" : result.replace("\"", "").trim();
                        if ("handled".equals(cleaned)) {
                            return;
                        }
                        if ("none".equals(cleaned) && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        handleExitConfirmation();
                    }
                );
            }
        });
    }

    private void handleExitConfirmation() {
        long now = System.currentTimeMillis();
        if (now - lastBackPressMs < 2000) {
            moveTaskToBack(true);
        } else {
            lastBackPressMs = now;
            Toast.makeText(this, "Desliza o pulsa atrás nuevamente para salir", Toast.LENGTH_SHORT).show();
        }
    }

    private void applySystemBarAppearance(String bgHex, boolean isDark) {
        int parsedColor;
        try {
            parsedColor = Color.parseColor(bgHex);
        } catch (Exception e) {
            parsedColor = isDark ? Color.parseColor("#090d16") : Color.parseColor("#f8fafc");
        }

        Window window = getWindow();
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);

        if (rootContentView != null) {
            rootContentView.setBackgroundColor(parsedColor);
        }

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private class SystemBarsJsBridge {
        @JavascriptInterface
        public void syncSystemBars(String bgHex, boolean isDark) {
            runOnUiThread(() -> applySystemBarAppearance(bgHex, isDark));
        }
    }
}
