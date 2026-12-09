package com.zag.tvhome;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.Gravity;
import android.widget.TextView;

final class Ui {
    private Ui() {}

    static final int TEXT = 0xFFF1F5F9;
    static final int TEXT_DIM = 0xFFCBD5E1;
    static final int TEXT_FAINT = 0xFF94A3B8;
    static final int INK = 0xFF1C0609;
    static final int PANEL = 0xFF34101A;
    static final int TILE = 0xFF4A141C;

    /** The rich red home background, shared by the home screen and the Home-press cover. */
    static GradientDrawable homeBackground() {
        return new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xFF9B1B24, 0xFF5E0E16, 0xFF26060A});
    }

    /** A white magnifying glass, drawn in code so it looks the same on every Fire TV. */
    static android.graphics.drawable.Drawable searchIcon(Context c) {
        return new android.graphics.drawable.Drawable() {
            private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            @Override public void draw(android.graphics.Canvas cv) {
                android.graphics.Rect b = getBounds();
                float s = Math.min(b.width(), b.height());
                p.setColor(TEXT);
                p.setStyle(android.graphics.Paint.Style.STROKE);
                p.setStrokeWidth(s * 0.11f);
                p.setStrokeCap(android.graphics.Paint.Cap.ROUND);
                float r = s * 0.30f, cx = b.left + s * 0.42f, cy = b.top + s * 0.42f;
                cv.drawCircle(cx, cy, r, p);
                float d = r * 0.7071f;
                cv.drawLine(cx + d, cy + d, b.left + s * 0.88f, b.top + s * 0.88f, p);
            }
            @Override public void setAlpha(int a) { p.setAlpha(a); }
            @Override public void setColorFilter(android.graphics.ColorFilter f) { p.setColorFilter(f); }
            @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
        };
    }

    static GradientDrawable round(Context c, int color, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(color);
        d.setCornerRadius(Util.dp(c, radiusDp));
        return d;
    }

    static GradientDrawable ring(Context c, float radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(0x00000000);
        d.setCornerRadius(Util.dp(c, radiusDp));
        d.setStroke(Util.dp(c, 3), TEXT);
        return d;
    }

    /** A remote-friendly button: white when focused, translucent otherwise. */
    static TextView button(Context c, String text, boolean emphasised, float radiusDp) {
        TextView t = new TextView(c);
        t.setText(text);
        t.setTextSize(16);
        t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        t.setFocusable(true);
        t.setClickable(true);
        t.setGravity(Gravity.CENTER_VERTICAL);
        int h = Util.dp(c, 20), v = Util.dp(c, 11);
        t.setPadding(h, v, h, v);
        StateListDrawable sl = new StateListDrawable();
        sl.addState(new int[]{android.R.attr.state_focused}, round(c, TEXT, radiusDp));
        sl.addState(new int[]{}, round(c, emphasised ? 0x40FFFFFF : 0x1FFFFFFF, radiusDp));
        t.setBackground(sl);
        t.setTextColor(new ColorStateList(
                new int[][]{{android.R.attr.state_focused}, {}},
                new int[]{INK, TEXT}));
        return t;
    }

    static TextView text(Context c, String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }
}
