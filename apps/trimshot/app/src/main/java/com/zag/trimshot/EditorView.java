package com.zag.trimshot;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;

/**
 * Shows the picture being edited and the selection on top of it.
 *
 * Cut mode: a full-width red band between two draggable lines marks the strip to remove. Dragging a
 * line moves that edge, dragging inside the band moves it, dragging elsewhere scrolls.
 * Hide mode: drag to draw a box; drag inside it to move it, drag a corner to resize.
 * Two fingers always pinch-zoom and pan.
 */
public class EditorView extends View {
    public static final int MODE_CUT = 0, MODE_HIDE = 1;

    interface Listener { void onSelectionChanged(); }

    private Bitmap disp;          // what's drawn (may be a smaller copy of a very big picture)
    private int imgW, imgH;       // real picture size; all selections use these coordinates
    private float scale = 1f, offX, offY, minScale = 0.1f, maxScale = 8f;
    private boolean fitted;
    private int mode = MODE_CUT;

    private float bandTop, bandBot;
    private RectF box;
    private float seamY = -1;
    private Listener listener;

    private final Paint bmpPaint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
    private final Paint bandFill = new Paint(), line = new Paint(Paint.ANTI_ALIAS_FLAG), pill = new Paint(Paint.ANTI_ALIAS_FLAG),
            label = new Paint(Paint.ANTI_ALIAS_FLAG), boxFill = new Paint(), boxLine = new Paint(Paint.ANTI_ALIAS_FLAG),
            seam = new Paint(Paint.ANTI_ALIAS_FLAG), dot = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float dp;

    private static final int NONE = 0, PAN = 1, TOP = 2, BOT = 3, BAND = 4, NEW_BOX = 5, MOVE_BOX = 6,
            C_TL = 7, C_TR = 8, C_BL = 9, C_BR = 10;
    private int drag = NONE;
    private boolean multi;
    private float lastX, lastY, lastFx, lastFy, anchorX, anchorY;
    private final ScaleGestureDetector sgd;

    public EditorView(Context c) {
        super(c);
        dp = c.getResources().getDisplayMetrics().density;
        bandFill.setColor(0x66FF3B30);
        line.setColor(0xFFFF453A);
        line.setStrokeWidth(2.5f * dp);
        pill.setColor(0xFFFF453A);
        label.setColor(0xFFFFFFFF);
        label.setTextSize(13 * dp);
        label.setTextAlign(Paint.Align.CENTER);
        label.setFakeBoldText(true);
        boxFill.setColor(0x77000000);
        boxLine.setColor(0xFF2DD4BF);
        boxLine.setStyle(Paint.Style.STROKE);
        boxLine.setStrokeWidth(2 * dp);
        dot.setColor(0xFF2DD4BF);
        seam.setColor(0xFF2DD4BF);
        seam.setStyle(Paint.Style.STROKE);
        seam.setStrokeWidth(1.5f * dp);
        seam.setPathEffect(new DashPathEffect(new float[]{8 * dp, 6 * dp}, 0));
        sgd = new ScaleGestureDetector(c, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector d) {
                float ns = Math.max(minScale, Math.min(maxScale, scale * d.getScaleFactor()));
                float f = ns / scale;
                offX = d.getFocusX() - (d.getFocusX() - offX) * f;
                offY = d.getFocusY() - (d.getFocusY() - offY) * f;
                scale = ns;
                clamp();
                invalidate();
                return true;
            }
        });
    }

    void setListener(Listener l) { listener = l; }

    /** Shows a new picture. keepView keeps the current zoom and scroll (used after a cut). */
    void setImage(Bitmap full, boolean keepView) {
        imgW = full.getWidth();
        imgH = full.getHeight();
        long limit = 60L * 1024 * 1024; // drawing very big bitmaps crashes; show a smaller copy
        if ((long) imgW * imgH * 4 > limit) {
            float f = (float) Math.sqrt((double) limit / ((long) imgW * imgH * 4));
            disp = Bitmap.createScaledBitmap(full, Math.max(1, (int) (imgW * f)), Math.max(1, (int) (imgH * f)), true);
        } else {
            disp = full;
        }
        if (!keepView) fitted = false;
        if (getWidth() > 0) {
            if (!fitted) fit(); else { updateLimits(); clamp(); }
        }
        if (bandBot <= bandTop || bandBot > imgH) resetBand();
        if (box != null) box.intersect(0, 0, imgW, imgH);
        invalidate();
    }

    void setMode(int m) {
        mode = m;
        drag = NONE;
        if (m == MODE_CUT && (bandBot <= bandTop || bandBot > imgH)) resetBand();
        invalidate();
        changed();
    }

    int getMode() { return mode; }

    /** Selected strip in picture pixels: {top, bottom}. */
    int[] band() { return new int[]{Math.round(bandTop), Math.round(bandBot)}; }

    Rect box() {
        if (box == null) return null;
        Rect r = new Rect(Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom));
        if (!r.intersect(0, 0, imgW, imgH) || r.width() < 2 || r.height() < 2) return null;
        return r;
    }

    void clearBox() { box = null; invalidate(); changed(); }

    void setSeam(float y) { seamY = y; invalidate(); }

    /** Places a fresh band in the middle of what's currently visible. */
    void resetBand() {
        if (imgH == 0) return;
        float v0 = Math.max(0, iy(0)), v1 = Math.min(imgH, iy(getHeight() > 0 ? getHeight() : imgH));
        if (v1 - v0 < 8) { v0 = 0; v1 = imgH; }
        float h = v1 - v0;
        bandTop = v0 + h * 0.38f;
        bandBot = v0 + h * 0.62f;
        changed();
    }

    /** After a cut at y: put a small band just below the join, ready for the next one. */
    void bandAfterCut(float y) {
        float vis = Math.min(imgH, (getHeight() > 0 ? getHeight() : imgH) / scale);
        bandTop = Math.max(0, Math.min(y, imgH - 8));
        bandBot = Math.min(imgH, bandTop + Math.max(24, vis * 0.15f));
        changed();
    }

    private void changed() { if (listener != null) listener.onSelectionChanged(); }

    // ------------------------------------------------------------------ geometry

    private float ix(float vx) { return (vx - offX) / scale; }
    private float iy(float vy) { return (vy - offY) / scale; }
    private float vx(float ix) { return offX + ix * scale; }
    private float vy(float iy) { return offY + iy * scale; }

    private void updateLimits() {
        float vw = getWidth(), vh = getHeight();
        float fitWhole = Math.min(vw / imgW, vh / imgH);
        float fitWidth = vw / imgW;
        minScale = Math.min(fitWhole, fitWidth) * 0.9f;
        maxScale = Math.max(fitWidth * 6, fitWhole * 2);
    }

    private void fit() {
        if (imgW == 0 || getWidth() == 0) return;
        updateLimits();
        float vw = getWidth(), vh = getHeight();
        float fitWhole = Math.min(vw / imgW, vh / imgH);
        float fitWidth = vw / imgW;
        // Show the whole picture unless that makes it a thin sliver (long stitched images).
        scale = imgW * fitWhole >= vw * 0.55f ? fitWhole : fitWidth;
        offX = (vw - imgW * scale) / 2;
        offY = 0;
        clamp();
        fitted = true;
    }

    private void clamp() {
        float vw = getWidth(), vh = getHeight();
        float cw = imgW * scale, ch = imgH * scale;
        offX = cw <= vw ? (vw - cw) / 2 : Math.max(vw - cw, Math.min(0, offX));
        offY = ch <= vh ? (vh - ch) / 2 : Math.max(vh - ch, Math.min(0, offY));
    }

    @Override
    protected void onSizeChanged(int w, int h, int ow, int oh) {
        super.onSizeChanged(w, h, ow, oh);
        if (imgW > 0) {
            boolean first = !fitted;
            if (first) fit(); else { updateLimits(); clamp(); }
            if (first) resetBand();
        }
    }

    // ------------------------------------------------------------------ drawing

    @Override
    protected void onDraw(Canvas c) {
        if (disp == null) return;
        RectF dst = new RectF(offX, offY, offX + imgW * scale, offY + imgH * scale);
        c.drawBitmap(disp, null, dst, bmpPaint);

        if (seamY >= 0) c.drawLine(dst.left, vy(seamY), dst.right, vy(seamY), seam);

        if (mode == MODE_CUT) {
            float t = vy(bandTop), b = vy(bandBot);
            c.drawRect(dst.left, t, dst.right, b, bandFill);
            c.drawLine(0, t, getWidth(), t, line);
            c.drawLine(0, b, getWidth(), b, line);
            drawHandle(c, t, true);
            drawHandle(c, b, false);
            int px = Math.round(bandBot) - Math.round(bandTop);
            if (b - t > 34 * dp) c.drawText("Remove " + px + " px", getWidth() / 2f, (t + b) / 2 + 5 * dp, label);
        } else if (box != null) {
            RectF v = new RectF(vx(box.left), vy(box.top), vx(box.right), vy(box.bottom));
            c.drawRect(v, boxFill);
            c.drawRect(v, boxLine);
            float r = 6 * dp;
            c.drawCircle(v.left, v.top, r, dot);
            c.drawCircle(v.right, v.top, r, dot);
            c.drawCircle(v.left, v.bottom, r, dot);
            c.drawCircle(v.right, v.bottom, r, dot);
        }
    }

    private void drawHandle(Canvas c, float y, boolean top) {
        float w = 56 * dp, h = 22 * dp, cx = getWidth() / 2f;
        // Sit the grip outside the band so the label stays readable.
        float cy = top ? y - h / 2 + 1 * dp : y + h / 2 - 1 * dp;
        RectF r = new RectF(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2);
        c.drawRoundRect(r, h / 2, h / 2, pill);
        float gy = cy, gw = 18 * dp;
        Paint g = new Paint(Paint.ANTI_ALIAS_FLAG);
        g.setColor(0xFFFFFFFF);
        g.setStrokeWidth(2 * dp);
        c.drawLine(cx - gw / 2, gy - 3 * dp, cx + gw / 2, gy - 3 * dp, g);
        c.drawLine(cx - gw / 2, gy + 3 * dp, cx + gw / 2, gy + 3 * dp, g);
    }

    // ------------------------------------------------------------------ touch

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (disp == null) return false;
        sgd.onTouchEvent(e);
        int a = e.getActionMasked();
        float x = e.getX(), y = e.getY();
        switch (a) {
            case MotionEvent.ACTION_DOWN:
                getParent().requestDisallowInterceptTouchEvent(true);
                multi = false;
                lastX = x; lastY = y;
                drag = hit(x, y);
                if (drag == NEW_BOX) { anchorX = clampX(ix(x)); anchorY = clampY(iy(y)); box = null; }
                return true;
            case MotionEvent.ACTION_POINTER_DOWN:
                if (drag == NEW_BOX && box != null && (box.width() < 4 || box.height() < 4)) box = null;
                multi = true;
                drag = PAN;
                lastFx = focusX(e); lastFy = focusY(e);
                return true;
            case MotionEvent.ACTION_MOVE:
                if (multi) {
                    if (e.getPointerCount() > 1) {
                        float fx = focusX(e), fy = focusY(e);
                        offX += fx - lastFx; offY += fy - lastFy;
                        lastFx = fx; lastFy = fy;
                        clamp();
                        invalidate();
                    }
                    return true;
                }
                move(x, y, x - lastX, y - lastY);
                lastX = x; lastY = y;
                invalidate();
                return true;
            case MotionEvent.ACTION_POINTER_UP:
                // Keep ignoring the remaining finger until everything lifts, so nothing jumps.
                lastFx = focusX(e); lastFy = focusY(e);
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (box != null && (box.width() * scale < 12 * dp || box.height() * scale < 12 * dp) && drag == NEW_BOX) box = null;
                drag = NONE;
                removeCallbacks(autoScroll);
                changed();
                invalidate();
                return true;
        }
        return true;
    }

    private float focusX(MotionEvent e) {
        float s = 0; int n = 0;
        for (int i = 0; i < e.getPointerCount(); i++) {
            if (e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && i == e.getActionIndex()) continue;
            s += e.getX(i); n++;
        }
        return n == 0 ? 0 : s / n;
    }

    private float focusY(MotionEvent e) {
        float s = 0; int n = 0;
        for (int i = 0; i < e.getPointerCount(); i++) {
            if (e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && i == e.getActionIndex()) continue;
            s += e.getY(i); n++;
        }
        return n == 0 ? 0 : s / n;
    }

    private int hit(float x, float y) {
        float r = 26 * dp;
        if (mode == MODE_CUT) {
            float t = vy(bandTop), b = vy(bandBot);
            // The grips sit just outside the band, so give each line extra reach on its outer side.
            float dt = y < t ? Math.max(0, t - y - 22 * dp) : y - t;
            float db = y > b ? Math.max(0, y - b - 22 * dp) : b - y;
            if (Math.min(dt, db) <= r) {
                if (dt < db) return TOP;
                if (db < dt) return BOT;
                return y < (t + b) / 2 ? TOP : BOT;
            }
            if (y > t && y < b) return BAND;
            return PAN;
        }
        if (box != null) {
            float l = vx(box.left), t = vy(box.top), rr = vx(box.right), b = vy(box.bottom);
            if (near(x, y, l, t, r)) return C_TL;
            if (near(x, y, rr, t, r)) return C_TR;
            if (near(x, y, l, b, r)) return C_BL;
            if (near(x, y, rr, b, r)) return C_BR;
            if (x > l && x < rr && y > t && y < b) return MOVE_BOX;
        }
        return NEW_BOX;
    }

    private static boolean near(float x, float y, float px, float py, float r) {
        return Math.abs(x - px) <= r && Math.abs(y - py) <= r;
    }

    private float clampX(float v) { return Math.max(0, Math.min(imgW, v)); }
    private float clampY(float v) { return Math.max(0, Math.min(imgH, v)); }

    private void move(float x, float y, float dx, float dy) {
        float minBand = Math.max(1, 6 * dp / scale);
        float di = dy / scale;
        switch (drag) {
            case PAN:
                offX += dx; offY += dy;
                clamp();
                break;
            case TOP:
                bandTop = Math.max(0, Math.min(bandBot - minBand, bandTop + di));
                break;
            case BOT:
                bandBot = Math.min(imgH, Math.max(bandTop + minBand, bandBot + di));
                break;
            case BAND: {
                float h = bandBot - bandTop;
                float nt = Math.max(0, Math.min(imgH - h, bandTop + di));
                bandTop = nt; bandBot = nt + h;
                break;
            }
            case NEW_BOX: {
                float cx = clampX(ix(x)), cy = clampY(iy(y));
                box = new RectF(Math.min(anchorX, cx), Math.min(anchorY, cy), Math.max(anchorX, cx), Math.max(anchorY, cy));
                break;
            }
            case MOVE_BOX: {
                float ddx = dx / scale;
                float mx = Math.max(-box.left, Math.min(imgW - box.right, ddx));
                float my = Math.max(-box.top, Math.min(imgH - box.bottom, di));
                box.offset(mx, my);
                break;
            }
            case C_TL: box.left = clampX(Math.min(box.right - 4, box.left + dx / scale)); box.top = clampY(Math.min(box.bottom - 4, box.top + di)); break;
            case C_TR: box.right = clampX(Math.max(box.left + 4, box.right + dx / scale)); box.top = clampY(Math.min(box.bottom - 4, box.top + di)); break;
            case C_BL: box.left = clampX(Math.min(box.right - 4, box.left + dx / scale)); box.bottom = clampY(Math.max(box.top + 4, box.bottom + di)); break;
            case C_BR: box.right = clampX(Math.max(box.left + 4, box.right + dx / scale)); box.bottom = clampY(Math.max(box.top + 4, box.bottom + di)); break;
        }
        if (drag != PAN) {
            removeCallbacks(autoScroll);
            if (y < 48 * dp || y > getHeight() - 48 * dp) postOnAnimation(autoScroll);
        }
        changed();
    }

    /** While a line or box is held near the top/bottom edge, keep scrolling so it can travel further. */
    private final Runnable autoScroll = new Runnable() {
        @Override
        public void run() {
            if (drag == NONE || drag == PAN || multi) return;
            float edge = 48 * dp, speed = 0;
            if (lastY < edge) speed = 10 * dp * (1 - lastY / edge);
            else if (lastY > getHeight() - edge) speed = -10 * dp * (1 - (getHeight() - lastY) / edge);
            if (speed == 0) return;
            float before = offY;
            offY += speed;
            clamp();
            float moved = offY - before;
            if (moved == 0) return;
            // Keep the held edge under the finger: the picture moved by `moved`, so the edge moves the other way.
            move(lastX, lastY, 0, -moved); // re-posts this while still at the edge
            invalidate();
        }
    };
}
