package com.zag.loyalist;

import android.app.Activity;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/** Small helpers that build Loyalist's red-and-white screens in code. */
public final class Ui {
    private Ui() {}

    public static final int RED = 0xFFD7182A, DEEP = 0xFFA50F1E, TINT = 0xFFFDEDEF, INK = 0xFF16161A,
            GREY = 0xFF4A4A52, MUTED = 0xFF6B6B73, LINE = 0xFFEFE6E7, BG = 0xFFFAF7F7;
    public static final Typeface DISPLAY = Typeface.create("sans-serif-condensed", Typeface.BOLD);

    public static int dp(Context c, float v) { return Math.round(v * c.getResources().getDisplayMetrics().density); }

    public static GradientDrawable round(int fill, float radiusDp, Context c, int stroke, int strokeColor) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(fill);
        g.setCornerRadius(dp(c, radiusDp));
        if (stroke > 0) g.setStroke(dp(c, stroke), strokeColor);
        return g;
    }

    /** A scrolling page; returns the column to add content to. */
    public static LinearLayout page(Activity a, int bg) {
        ScrollView sv = new ScrollView(a);
        sv.setBackgroundColor(bg);
        sv.setFillViewport(true);
        LinearLayout col = new LinearLayout(a);
        col.setOrientation(LinearLayout.VERTICAL);
        sv.addView(col, new ViewGroup.LayoutParams(-1, -2));
        a.setContentView(sv);
        return col;
    }

    public static LinearLayout padded(Context c, LinearLayout parent, int h, int v) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(c, h), dp(c, v), dp(c, h), dp(c, v));
        parent.addView(l, new LinearLayout.LayoutParams(-1, -2));
        return l;
    }

    public static TextView text(Context c, ViewGroup parent, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        if (parent != null) parent.addView(t);
        return t;
    }

    public static TextView display(Context c, ViewGroup parent, String s, float sp, int color) {
        TextView t = text(c, parent, s.toUpperCase(), sp, color, false);
        t.setTypeface(DISPLAY);
        t.setLetterSpacing(0.02f);
        return t;
    }

    public static TextView label(Context c, ViewGroup parent, String s) {
        TextView t = text(c, parent, s.toUpperCase(), 12, MUTED, true);
        t.setLetterSpacing(0.08f);
        t.setPadding(0, dp(c, 18), 0, dp(c, 8));
        return t;
    }

    public static void gap(Context c, ViewGroup parent, int h) {
        View v = new View(c);
        parent.addView(v, new LinearLayout.LayoutParams(1, dp(c, h)));
    }

    public static void divider(Context c, ViewGroup parent) {
        View v = new View(c);
        v.setBackgroundColor(LINE);
        parent.addView(v, new LinearLayout.LayoutParams(-1, dp(c, 1)));
    }

    /** Red header with a back button, a title and an optional line under it. */
    public static LinearLayout header(Activity a, LinearLayout parent, String title, String sub) {
        LinearLayout h = new LinearLayout(a);
        h.setOrientation(LinearLayout.VERTICAL);
        h.setBackgroundColor(RED);
        h.setPadding(dp(a, 8), dp(a, 8), dp(a, 20), dp(a, 18));
        Button back = new Button(a);
        back.setText("‹  Back");
        back.setAllCaps(false);
        back.setTextColor(Color.WHITE);
        back.setTextSize(16);
        back.setBackground(null);
        back.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        back.setOnClickListener(v -> a.finish());
        h.addView(back, new LinearLayout.LayoutParams(-2, dp(a, 48)));
        TextView t = display(a, h, title, 32, Color.WHITE);
        t.setPadding(dp(a, 12), 0, 0, 0);
        if (sub != null) {
            TextView s = text(a, h, sub, 14, 0xFFFFE3E6, false);
            s.setPadding(dp(a, 12), dp(a, 4), 0, 0);
        }
        parent.addView(h, new LinearLayout.LayoutParams(-1, -2));
        return h;
    }

    public static Button button(Context c, ViewGroup parent, String s, boolean primary) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setTextColor(primary ? Color.WHITE : RED);
        b.setBackground(primary ? round(RED, 16, c, 0, 0) : round(Color.WHITE, 16, c, 2, RED));
        b.setStateListAnimator(null);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(c, 52));
        lp.topMargin = dp(c, 8);
        if (parent != null) parent.addView(b, lp);
        return b;
    }

    /** A pill used in segmented pickers and chip rows. */
    public static Button pill(Context c, String s, boolean selected) {
        Button b = new Button(c);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(14);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setPadding(dp(c, 4), 0, dp(c, 4), 0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setStateListAnimator(null);
        b.setTextColor(selected ? Color.WHITE : INK);
        b.setBackground(selected ? round(RED, 12, c, 0, 0) : round(Color.WHITE, 12, c, 1, 0xFFE2D9DA));
        return b;
    }

    public static LinearLayout row(Context c) {
        LinearLayout r = new LinearLayout(c);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        return r;
    }

    /** Equal-width buttons in one row. */
    public static void addEqual(Context c, LinearLayout row, View v, int heightDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(c, heightDp), 1);
        lp.setMargins(dp(c, 3), 0, dp(c, 3), 0);
        row.addView(v, lp);
    }

    /** Round badge with a few letters (initials, "30", "OT"...). */
    public static TextView badge(Context c, String s, boolean on, int sizeDp) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setGravity(Gravity.CENTER);
        t.setTypeface(DISPLAY);
        t.setTextSize(15);
        t.setTextColor(on ? RED : 0xFF8A8A92);
        t.setBackground(round(on ? TINT : 0xFFF4F2F2, 12, c, 0, 0));
        t.setLayoutParams(new LinearLayout.LayoutParams(dp(c, sizeDp), dp(c, sizeDp)));
        return t;
    }

    /** A row with a badge, a name, a description and an on/off switch. */
    public static Switch toggleRow(Context c, ViewGroup parent, String tag, String name, String desc, boolean on) {
        LinearLayout r = row(c);
        r.setPadding(0, dp(c, 6), 0, dp(c, 6));
        if (tag != null) {
            r.addView(badge(c, tag, on, 40));
            View sp = new View(c);
            r.addView(sp, new LinearLayout.LayoutParams(dp(c, 12), 1));
        }
        LinearLayout txt = new LinearLayout(c);
        txt.setOrientation(LinearLayout.VERTICAL);
        text(c, txt, name, 15, INK, true);
        if (desc != null) text(c, txt, desc, 12, MUTED, false);
        r.addView(txt, new LinearLayout.LayoutParams(0, -2, 1));
        Switch sw = new Switch(c);
        sw.setChecked(on);
        sw.setThumbTintList(new ColorStateList(new int[][]{{android.R.attr.state_checked}, {}}, new int[]{Color.WHITE, Color.WHITE}));
        sw.setTrackTintList(new ColorStateList(new int[][]{{android.R.attr.state_checked}, {}}, new int[]{RED, 0xFFD9D3D4}));
        sw.setMinimumHeight(dp(c, 44));
        r.addView(sw);
        parent.addView(r, new LinearLayout.LayoutParams(-1, -2));
        divider(c, parent);
        return sw;
    }

    /** White rounded card on the page. */
    public static LinearLayout card(Context c, ViewGroup parent) {
        LinearLayout k = new LinearLayout(c);
        k.setOrientation(LinearLayout.VERTICAL);
        k.setBackground(round(Color.WHITE, 18, c, 1, 0xFFF0E7E8));
        k.setPadding(dp(c, 16), dp(c, 10), dp(c, 16), dp(c, 10));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(c, 4);
        parent.addView(k, lp);
        return k;
    }

    /** The red noise meter: "Noise level: Balanced · ≈ 3 a week". */
    public static void meter(Context c, ViewGroup parent, double perWeek) {
        LinearLayout box = new LinearLayout(c);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackground(round(Color.WHITE, 14, c, 1, LINE));
        box.setPadding(dp(c, 14), dp(c, 10), dp(c, 14), dp(c, 12));
        LinearLayout r = row(c);
        TextView a = text(c, null, "Noise level: " + Store.noiseText(perWeek), 13, GREY, true);
        r.addView(a, new LinearLayout.LayoutParams(0, -2, 1));
        TextView b = text(c, null, Store.rateText(perWeek), 18, INK, false);
        b.setTypeface(DISPLAY);
        r.addView(b);
        box.addView(r);
        FrameLayout track = new FrameLayout(c);
        track.setBackground(round(0xFFF3E4E6, 4, c, 0, 0));
        View fill = new View(c);
        fill.setBackground(round(RED, 4, c, 0, 0));
        track.addView(fill, new FrameLayout.LayoutParams(0, -1));
        LinearLayout.LayoutParams tl = new LinearLayout.LayoutParams(-1, dp(c, 8));
        tl.topMargin = dp(c, 8);
        box.addView(track, tl);
        track.post(() -> {
            float f = (float) Math.max(0.04, Math.min(1, perWeek / 18));
            fill.getLayoutParams().width = Math.round(track.getWidth() * f);
            fill.requestLayout();
        });
        parent.addView(box, new LinearLayout.LayoutParams(-1, -2));
    }

    public static ImageView logo(Context c, int sizeDp) {
        ImageView iv = new ImageView(c);
        iv.setImageResource(R.mipmap.ic_launcher);
        iv.setLayoutParams(new LinearLayout.LayoutParams(dp(c, sizeDp), dp(c, sizeDp)));
        return iv;
    }
}
