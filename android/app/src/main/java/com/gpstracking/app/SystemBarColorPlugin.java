package com.gpstracking.app;

import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Paints the strips behind the status and navigation bars in the app's own
 * theme colour, which the stock plugins cannot do on every Android version.
 *
 * This app targets SDK 36, so on Android 15+ the window is always
 * edge-to-edge: Window.setStatusBarColor is ignored, which is why
 * @capacitor/status-bar's setBackgroundColor does nothing there. What shows
 * behind the bars is instead the WebView's parent, which Capacitor's
 * SystemBars pads by the bar insets -- so its background is what gets
 * coloured. Below 15 the window is not edge-to-edge and the old per-window
 * colours still apply, so both are set.
 *
 * Icon colour (light/dark glyphs) is left to Capacitor's own SystemBars,
 * called from the same place in TypeScript (NativeChrome).
 */
@CapacitorPlugin(name = "SystemBarColor")
public class SystemBarColorPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        String value = call.getString("color");
        int color;
        try {
            color = Color.parseColor(value);
        } catch (IllegalArgumentException | NullPointerException e) {
            call.reject("Not a colour: " + value);
            return;
        }

        getActivity().runOnUiThread(() -> {
            View parent = (View) getBridge().getWebView().getParent();
            parent.setBackgroundColor(color);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                Window window = getActivity().getWindow();
                window.setStatusBarColor(color);
                window.setNavigationBarColor(color);
            }
            call.resolve();
        });
    }
}
