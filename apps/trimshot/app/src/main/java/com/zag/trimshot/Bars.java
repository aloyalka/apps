package com.zag.trimshot;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Resources;
import android.graphics.Insets;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.DisplayCutout;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;

/**
 * Works out how tall this phone's status bar and navigation bar are, in pixels.
 *
 * Nothing is guessed from the picture. Android reports the bar sizes, and they depend on the phone,
 * its display settings and the navigation mode (buttons give a tall bar, gestures a thin strip).
 * The most reliable reading is taken whenever the TrimShot screen is open ("calibration") and saved,
 * along with the navigation mode and screen size it was taken under. If those have changed since,
 * the bars are read from the system's own size settings instead.
 */
final class Bars {
    int top, bottom, left, right;

    static final int NAV_BUTTONS = 0, NAV_TWO_BUTTON = 1, NAV_GESTURE = 2, NAV_UNKNOWN = -1;

    static int navMode(Context c) {
        try {
            return Settings.Secure.getInt(c.getContentResolver(), "navigation_mode", NAV_UNKNOWN);
        } catch (Throwable t) {
            return NAV_UNKNOWN;
        }
    }

    static String navModeName(int m) {
        switch (m) {
            case NAV_BUTTONS: return "3-button navigation";
            case NAV_TWO_BUTTON: return "2-button navigation";
            case NAV_GESTURE: return "gesture navigation";
            default: return "navigation bar";
        }
    }

    /** Real screen size in the current rotation: {width, height}. */
    static int[] screen(Context c) {
        DisplayManager dm = c.getSystemService(DisplayManager.class);
        Display d = dm.getDisplay(Display.DEFAULT_DISPLAY);
        DisplayMetrics m = new DisplayMetrics();
        d.getRealMetrics(m);
        return new int[]{m.widthPixels, m.heightPixels};
    }

    // ------------------------------------------------------------------ calibration

    /** Called from an on-screen activity with its window insets: the most accurate reading. */
    static void calibrate(Context c, WindowInsets wi) {
        if (wi == null) return;
        int[] s = screen(c);
        boolean portrait = s[1] >= s[0];
        int t, b, l, r;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets st = wi.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars());
            Insets nv = wi.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars());
            t = st.top; b = nv.bottom; l = nv.left; r = nv.right;
        } else {
            t = wi.getStableInsetTop(); b = wi.getStableInsetBottom();
            l = wi.getStableInsetLeft(); r = wi.getStableInsetRight();
        }
        if (t <= 0) return; // window wasn't laid out under the bars; don't trust it
        String k = portrait ? "cal_p_" : "cal_l_";
        Prefs.p(c).edit()
                .putInt(k + "top", t).putInt(k + "bottom", b).putInt(k + "left", l).putInt(k + "right", r)
                .putInt(k + "nav", navMode(c))
                .putInt(k + "w", s[0]).putInt(k + "h", s[1])
                .apply();
    }

    private static Bars fromCalibration(Context c, boolean portrait, int sw, int sh) {
        SharedPreferences p = Prefs.p(c);
        String k = portrait ? "cal_p_" : "cal_l_";
        if (!p.contains(k + "top")) return null;
        if (p.getInt(k + "nav", -9) != navMode(c)) return null;
        if (p.getInt(k + "w", 0) != sw || p.getInt(k + "h", 0) != sh) return null;
        Bars b = new Bars();
        b.top = p.getInt(k + "top", 0); b.bottom = p.getInt(k + "bottom", 0);
        b.left = p.getInt(k + "left", 0); b.right = p.getInt(k + "right", 0);
        return b;
    }

    // ------------------------------------------------------------------ live readings

    /** Android 11+: ask the window manager directly (works from the background service). */
    private static Bars fromWindowManager(Context c) {
        if (Build.VERSION.SDK_INT < 30) return null;
        try {
            DisplayManager dm = c.getSystemService(DisplayManager.class);
            Display d = dm.getDisplay(Display.DEFAULT_DISPLAY);
            Context wc = c.createDisplayContext(d)
                    .createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
            WindowMetrics wm = wc.getSystemService(WindowManager.class).getCurrentWindowMetrics();
            WindowInsets wi = wm.getWindowInsets();
            Insets st = wi.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars());
            Insets nv = wi.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars());
            if (st.top <= 0) return null;
            Bars b = new Bars();
            b.top = st.top; b.bottom = nv.bottom; b.left = nv.left; b.right = nv.right;
            return b;
        } catch (Throwable t) {
            return null;
        }
    }

    private static int dimen(Resources r, String name) {
        int id = r.getIdentifier(name, "dimen", "android");
        return id > 0 ? r.getDimensionPixelSize(id) : 0;
    }

    /** Last resort: the system's own size settings for the bars. */
    private static Bars fromResources(Context c, boolean portrait, boolean currentlyPortrait) {
        Resources r = c.getResources();
        Bars b = new Bars();
        int status = 0;
        if (!portrait) status = dimen(r, "status_bar_height_landscape");
        if (status <= 0) status = dimen(r, "status_bar_height_portrait");
        if (status <= 0) status = dimen(r, "status_bar_height");
        // Phones with a notch or hole-punch make the status bar at least as tall as the cut-out.
        if (Build.VERSION.SDK_INT >= 29 && portrait == currentlyPortrait) {
            try {
                Display d = c.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
                DisplayCutout cut = d.getCutout();
                if (cut != null) status = Math.max(status, cut.getSafeInsetTop());
            } catch (Throwable ignored) {}
        }
        b.top = status;

        boolean hasNavBar = true;
        int show = r.getIdentifier("config_showNavigationBar", "bool", "android");
        if (show > 0) hasNavBar = r.getBoolean(show);
        if (hasNavBar) {
            int mode = navMode(c);
            if (portrait) {
                b.bottom = dimen(r, "navigation_bar_height");
            } else if (mode == NAV_GESTURE) {
                int h = dimen(r, "navigation_bar_height_landscape");
                b.bottom = h > 0 ? h : dimen(r, "navigation_bar_height");
            } else {
                b.right = dimen(r, "navigation_bar_width");
            }
        }
        return b;
    }

    // ------------------------------------------------------------------ for one screenshot

    /**
     * How much to cut from a screenshot of this size, before the user's fine-tuning.
     * Returns null when the picture isn't a plain full-screen screenshot of this phone
     * (a scrolling capture, a cropped one, one from another device), so it is left alone.
     */
    static Bars forScreenshot(Context c, int w, int h) {
        int[] s = screen(c);
        int sShort = Math.min(s[0], s[1]), sLong = Math.max(s[0], s[1]);
        int iShort = Math.min(w, h), iLong = Math.max(w, h);
        float scale;
        if (iShort == sShort && iLong == sLong) {
            scale = 1f;
        } else {
            float a1 = (float) iLong / iShort, a2 = (float) sLong / sShort;
            if (Math.abs(a1 - a2) / a2 > 0.01f) return null; // different shape: not a full-screen shot
            scale = (float) iShort / sShort;                   // phone was set to a lower resolution
        }
        boolean portrait = h >= w;
        boolean currentlyPortrait = s[1] >= s[0];
        int cw = portrait ? sShort : sLong, ch = portrait ? sLong : sShort;

        Bars b = fromCalibration(c, portrait, cw, ch);
        if (b == null && portrait == currentlyPortrait) b = fromWindowManager(c);
        if (b == null) b = fromResources(c, portrait, currentlyPortrait);
        if (scale != 1f) {
            b.top = Math.round(b.top * scale); b.bottom = Math.round(b.bottom * scale);
            b.left = Math.round(b.left * scale); b.right = Math.round(b.right * scale);
        }
        return b;
    }

    /** One-line description for the settings screen. */
    static String describe(Context c) {
        int[] s = screen(c);
        boolean portrait = s[1] >= s[0];
        int w = portrait ? s[0] : s[1], h = portrait ? s[1] : s[0];
        Bars b = forScreenshot(c, w, h);
        if (b == null) return "";
        return "This phone: status bar " + b.top + " px, " + navModeName(navMode(c)) + " " + b.bottom + " px";
    }
}
