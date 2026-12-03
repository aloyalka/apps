package com.zag.trimshot;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

/** Small helpers for building screens in code. */
final class Ui {
    private Ui() {}

    static final int ACCENT = 0xFF0E8C7F, ACCENT_SOFT = 0xFFE3F4F1, TEXT = 0xFF1B1F24, SUB = 0xFF5F6B76,
            CARD = 0xFFFFFFFF, WARN = 0xFFB4561B, OK = 0xFF1E8E3E;

    static int dp(Context c, float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics()));
    }

    static GradientDrawable round(int color, float radiusPx) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radiusPx);
        return g;
    }

    static LinearLayout vbox(Context c) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    static LinearLayout hbox(Context c) {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.HORIZONTAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    static LinearLayout card(Context c) {
        LinearLayout l = vbox(c);
        l.setBackground(round(CARD, dp(c, 18)));
        int p = dp(c, 16);
        l.setPadding(p, p, p, p);
        l.setElevation(dp(c, 1));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.setMargins(0, 0, 0, dp(c, 12));
        l.setLayoutParams(lp);
        return l;
    }

    static TextView text(Context c, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        t.setLineSpacing(0, 1.1f);
        return t;
    }

    static TextView heading(Context c, String s) {
        TextView t = text(c, s, 17, TEXT, true);
        t.setPadding(0, 0, 0, dp(c, 6));
        return t;
    }

    static Button button(Context c, String label, boolean primary, View.OnClickListener l) {
        Button b = new Button(c);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextSize(15);
        b.setStateListAnimator(null);
        int bg = primary ? ACCENT : ACCENT_SOFT;
        b.setTextColor(primary ? Color.WHITE : ACCENT);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33000000), round(bg, dp(c, 12)), null));
        b.setPadding(dp(c, 16), 0, dp(c, 16), 0);
        b.setMinHeight(dp(c, 44));
        b.setMinimumHeight(dp(c, 44));
        b.setOnClickListener(l);
        return b;
    }

    static LinearLayout.LayoutParams lp(int w, int h, float weight) {
        return new LinearLayout.LayoutParams(w, h, weight);
    }

    static View gap(Context c, int dpH) {
        View v = new View(c);
        v.setLayoutParams(new LinearLayout.LayoutParams(1, dp(c, dpH)));
        return v;
    }

    interface Toggle { void on(boolean checked); }

    /** A row with a title, a grey explanation and a switch on the right. */
    static LinearLayout switchRow(Context c, String title, String sub, boolean checked, Toggle t) {
        LinearLayout row = hbox(c);
        row.setPadding(0, dp(c, 8), 0, dp(c, 8));
        LinearLayout texts = vbox(c);
        texts.addView(text(c, title, 15, TEXT, true));
        if (sub != null) texts.addView(text(c, sub, 13, SUB, false));
        row.addView(texts, lp(0, -2, 1));
        Switch sw = new Switch(c);
        sw.setChecked(checked);
        sw.setOnCheckedChangeListener((v, b) -> t.on(b));
        row.addView(sw);
        row.setOnClickListener(v -> sw.toggle());
        return row;
    }
}
