package com.zag.trimshot;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Mid-section cut and hide (blur / black box) for any picture.
 * Every change is a step that can be undone; the result is always saved as a new picture.
 */
public class EditorActivity extends Activity {
    static final String EXTRA_MODE = "mode";
    private static final int REQ_PICK = 1;

    /** Hand-off from the stitcher (too big to pass in an Intent). */
    static Bitmap handoff;
    static String handoffName;

    private static final int OP_CUT = 0, OP_BLACK = 1, OP_BLUR = 2;

    private static final class Op {
        final int type, a, b; final Rect r;
        Op(int type, int a, int b, Rect r) { this.type = type; this.a = a; this.b = b; this.r = r; }
    }

    private Bitmap original, current;
    private final ArrayList<Op> ops = new ArrayList<>();
    private String baseName = "image";
    private boolean jpeg;
    private boolean savedSinceChange = true;

    private EditorView view;
    private TextView title, hint;
    private Button undo, save, cutTab, hideTab;
    private LinearLayout cutActions, hideActions;
    private Button cutBtn, blurBtn, blackBtn;
    private FrameLayout busy;
    private final ExecutorService work = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        buildUi();
        int mode = getIntent().getIntExtra(EXTRA_MODE, EditorView.MODE_CUT);
        setMode(mode);

        if (handoff != null) {
            Bitmap bmp = handoff;
            handoff = null;
            baseName = handoffName == null ? "Stitched" : handoffName;
            jpeg = false;
            savedSinceChange = false;
            start(bmp);
            return;
        }
        Uri uri = getIntent().getData();
        if (uri == null && Intent.ACTION_SEND.equals(getIntent().getAction())) {
            uri = getIntent().getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri != null) load(uri);
        else pick();
    }

    @Override
    protected void onDestroy() {
        work.shutdownNow();
        super.onDestroy();
    }

    // ------------------------------------------------------------------ UI

    private void buildUi() {
        int bg = 0xFF111417, panel = 0xFF1B2025;
        LinearLayout root = Ui.vbox(this);
        root.setBackgroundColor(bg);

        LinearLayout bar = Ui.hbox(this);
        int p = Ui.dp(this, 8);
        bar.setPadding(p, p, p, p);
        Button back = darkButton("✕", v -> onBackPressed());
        bar.addView(back, Ui.lp(Ui.dp(this, 44), Ui.dp(this, 40), 0));
        title = Ui.text(this, "", 17, Color.WHITE, true);
        title.setPadding(Ui.dp(this, 10), 0, 0, 0);
        bar.addView(title, Ui.lp(0, -2, 1));
        undo = darkButton("Undo", v -> undo());
        bar.addView(undo, Ui.lp(-2, Ui.dp(this, 40), 0));
        save = Ui.button(this, "Save", true, v -> save());
        LinearLayout.LayoutParams slp = Ui.lp(-2, Ui.dp(this, 40), 0);
        slp.setMargins(Ui.dp(this, 8), 0, 0, 0);
        bar.addView(save, slp);
        root.addView(bar);

        FrameLayout stage = new FrameLayout(this);
        view = new EditorView(this);
        view.setListener(this::refresh);
        stage.addView(view, new FrameLayout.LayoutParams(-1, -1));
        busy = new FrameLayout(this);
        busy.setBackgroundColor(0x99000000);
        ProgressBar spin = new ProgressBar(this);
        busy.addView(spin, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        busy.setClickable(true);
        busy.setVisibility(View.GONE);
        stage.addView(busy, new FrameLayout.LayoutParams(-1, -1));
        root.addView(stage, Ui.lp(-1, 0, 1));

        LinearLayout bottom = Ui.vbox(this);
        bottom.setBackgroundColor(panel);
        int q = Ui.dp(this, 12);
        bottom.setPadding(q, q, q, q);

        LinearLayout tabs = Ui.hbox(this);
        cutTab = darkButton("Cut a section", v -> setMode(EditorView.MODE_CUT));
        hideTab = darkButton("Hide part", v -> setMode(EditorView.MODE_HIDE));
        LinearLayout.LayoutParams t1 = Ui.lp(0, Ui.dp(this, 40), 1);
        t1.setMargins(0, 0, Ui.dp(this, 6), 0);
        tabs.addView(cutTab, t1);
        tabs.addView(hideTab, Ui.lp(0, Ui.dp(this, 40), 1));
        bottom.addView(tabs);

        hint = Ui.text(this, "", 13, 0xFFB8C2CC, false);
        hint.setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 10));
        bottom.addView(hint);

        cutActions = Ui.hbox(this);
        cutBtn = Ui.button(this, "Cut this strip", true, v -> applyCut());
        cutActions.addView(cutBtn, Ui.lp(0, Ui.dp(this, 46), 1));
        bottom.addView(cutActions);

        hideActions = Ui.hbox(this);
        blurBtn = Ui.button(this, "Blur it", true, v -> applyHide(OP_BLUR));
        blackBtn = Ui.button(this, "Black it out", true, v -> applyHide(OP_BLACK));
        LinearLayout.LayoutParams h1 = Ui.lp(0, Ui.dp(this, 46), 1);
        h1.setMargins(0, 0, Ui.dp(this, 6), 0);
        hideActions.addView(blurBtn, h1);
        hideActions.addView(blackBtn, Ui.lp(0, Ui.dp(this, 46), 1));
        bottom.addView(hideActions);

        root.addView(bottom);
        setContentView(root);
    }

    private Button darkButton(String label, View.OnClickListener l) {
        Button b = Ui.button(this, label, false, l);
        b.setTextColor(Color.WHITE);
        b.setBackground(Ui.round(0xFF2A3138, Ui.dp(this, 12)));
        return b;
    }

    private void setMode(int m) {
        view.setMode(m);
        boolean cut = m == EditorView.MODE_CUT;
        cutTab.setBackground(Ui.round(cut ? Ui.ACCENT : 0xFF2A3138, Ui.dp(this, 12)));
        hideTab.setBackground(Ui.round(!cut ? Ui.ACCENT : 0xFF2A3138, Ui.dp(this, 12)));
        cutActions.setVisibility(cut ? View.VISIBLE : View.GONE);
        hideActions.setVisibility(cut ? View.GONE : View.VISIBLE);
        refresh();
    }

    private void refresh() {
        if (title == null) return;
        boolean cut = view.getMode() == EditorView.MODE_CUT;
        title.setText(cut ? "Cut a section" : "Hide part");
        if (current == null) {
            hint.setText("Loading…");
        } else if (cut) {
            int[] b = view.band();
            hint.setText("Drag the red lines to cover the part to remove. It's always the full width, and everything below moves up to close the gap. Pinch to zoom.");
            cutBtn.setText("Cut this strip (" + (b[1] - b[0]) + " px)");
        } else {
            hint.setText(view.box() == null ? "Drag on the picture to draw a box over what to hide."
                    : "Drag the box or its corners to adjust, then choose how to hide it.");
        }
        boolean hasBox = view.box() != null;
        blurBtn.setEnabled(hasBox);
        blackBtn.setEnabled(hasBox);
        blurBtn.setAlpha(hasBox ? 1f : 0.4f);
        blackBtn.setAlpha(hasBox ? 1f : 0.4f);
        undo.setEnabled(!ops.isEmpty());
        undo.setAlpha(ops.isEmpty() ? 0.4f : 1f);
        save.setEnabled(current != null);
    }

    private void setBusy(boolean b) { busy.setVisibility(b ? View.VISIBLE : View.GONE); }

    // ------------------------------------------------------------------ loading

    private void pick() {
        Intent i;
        if (Build.VERSION.SDK_INT >= 33) {
            i = new Intent(MediaStore.ACTION_PICK_IMAGES);
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("image/*");
        }
        try {
            startActivityForResult(i, REQ_PICK);
        } catch (Throwable t) {
            Intent g = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*");
            try { startActivityForResult(g, REQ_PICK); } catch (Throwable t2) { finish(); }
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_PICK) {
            if (res == RESULT_OK && data != null && data.getData() != null) load(data.getData());
            else finish();
        }
    }

    private void load(Uri uri) {
        setBusy(true);
        String mime = getContentResolver().getType(uri);
        jpeg = mime != null && mime.contains("jpeg");
        work.execute(() -> {
            try {
                String name = MediaUtil.displayName(getContentResolver(), uri);
                Bitmap b = MediaUtil.load(getContentResolver(), uri, 30_000_000L);
                runOnUiThread(() -> {
                    baseName = MediaUtil.baseName(name);
                    start(b);
                });
            } catch (Throwable t) {
                runOnUiThread(() -> {
                    Toast.makeText(this, "Couldn't open that picture", Toast.LENGTH_LONG).show();
                    finish();
                });
            }
        });
    }

    private void start(Bitmap b) {
        original = b;
        current = b.copy(Bitmap.Config.ARGB_8888, true);
        ops.clear();
        view.setImage(current, false);
        setBusy(false);
        refresh();
    }

    // ------------------------------------------------------------------ edits

    private void applyCut() {
        if (current == null) return;
        int[] b = view.band();
        if (b[1] - b[0] < 1) return;
        if (b[1] - b[0] >= current.getHeight()) {
            Toast.makeText(this, "That would remove the whole picture", Toast.LENGTH_SHORT).show();
            return;
        }
        Op op = new Op(OP_CUT, b[0], b[1], null);
        Bitmap next = apply(current, op);
        ops.add(op);
        current = next;
        savedSinceChange = false;
        view.setImage(current, true);
        view.setSeam(b[0]);
        view.bandAfterCut(b[0]);
        refresh();
    }

    private void applyHide(int type) {
        Rect r = view.box();
        if (current == null || r == null) return;
        Op op = new Op(type, 0, 0, r);
        current = apply(current, op);
        ops.add(op);
        savedSinceChange = false;
        view.clearBox();
        view.setImage(current, true);
        refresh();
    }

    private void undo() {
        if (ops.isEmpty()) return;
        ops.remove(ops.size() - 1);
        Bitmap b = original.copy(Bitmap.Config.ARGB_8888, true);
        for (Op op : ops) b = apply(b, op);
        current = b;
        savedSinceChange = ops.isEmpty();
        view.setSeam(-1);
        view.setImage(current, true);
        refresh();
    }

    /** Applies one step. Cuts return a new bitmap; hides change it in place. */
    private static Bitmap apply(Bitmap src, Op op) {
        if (op.type == OP_CUT) return cut(src, op.a, op.b);
        if (op.type == OP_BLACK) {
            Canvas c = new Canvas(src);
            Paint p = new Paint();
            p.setColor(Color.BLACK);
            c.drawRect(op.r, p);
            return src;
        }
        blur(src, op.r);
        return src;
    }

    /** Removes rows y0..y1 across the full width and joins the part below onto the part above. */
    static Bitmap cut(Bitmap src, int y0, int y1) {
        int w = src.getWidth(), h = src.getHeight();
        y0 = Math.max(0, Math.min(h, y0));
        y1 = Math.max(y0, Math.min(h, y1));
        Bitmap out = Bitmap.createBitmap(w, h - (y1 - y0), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        if (y0 > 0) c.drawBitmap(src, new Rect(0, 0, w, y0), new Rect(0, 0, w, y0), null);
        if (y1 < h) c.drawBitmap(src, new Rect(0, y1, w, h), new Rect(0, y0, w, y0 + (h - y1)), null);
        return out;
    }

    /** Heavy blur: shrink the area to a few blocks, then stretch it back smoothly. Text becomes unreadable. */
    static void blur(Bitmap b, Rect r) {
        int w = r.width(), h = r.height();
        if (w < 2 || h < 2) return;
        Bitmap sub = Bitmap.createBitmap(b, r.left, r.top, w, h);
        int block = Math.max(16, Math.min(w, h) / 6);
        int tw = Math.max(1, w / block), th = Math.max(1, h / block);
        Bitmap small = sub;
        int cw = w, ch = h;
        while (cw / 2 >= tw && ch / 2 >= th && cw > 1 && ch > 1) { // halve repeatedly so every pixel is averaged
            cw = Math.max(tw, cw / 2);
            ch = Math.max(th, ch / 2);
            Bitmap s = Bitmap.createScaledBitmap(small, cw, ch, true);
            if (small != sub) small.recycle();
            small = s;
        }
        if (cw != tw || ch != th) {
            Bitmap s = Bitmap.createScaledBitmap(small, tw, th, true);
            if (small != sub) small.recycle();
            small = s;
        }
        Bitmap mid = Bitmap.createScaledBitmap(small, Math.max(2, tw * 4), Math.max(2, th * 4), true);
        Bitmap back = Bitmap.createScaledBitmap(mid, w, h, true);
        Paint p = new Paint(Paint.FILTER_BITMAP_FLAG);
        new Canvas(b).drawBitmap(back, r.left, r.top, p);
        if (small != sub) small.recycle();
        mid.recycle();
        back.recycle();
        sub.recycle();
    }

    // ------------------------------------------------------------------ saving

    private void save() {
        if (current == null) return;
        if (ops.isEmpty() && savedSinceChange) {
            Toast.makeText(this, "Nothing changed yet", Toast.LENGTH_SHORT).show();
            return;
        }
        setBusy(true);
        Bitmap toSave = current;
        String name = baseName + (baseName.startsWith("Stitched") ? "" : "_edited");
        work.execute(() -> {
            try {
                Uri uri = MediaUtil.saveEdited(this, toSave, name, jpeg);
                runOnUiThread(() -> {
                    setBusy(false);
                    savedSinceChange = true;
                    new AlertDialog.Builder(this)
                            .setTitle("Saved")
                            .setMessage("Saved as a new picture in Pictures/TrimShot. Your original is unchanged.")
                            .setPositiveButton("Share", (d, w) -> {
                                try { startActivity(Notifs.shareIntent(uri, jpeg ? "image/jpeg" : "image/png")); } catch (Throwable ignored) {}
                            })
                            .setNeutralButton("Keep editing", null)
                            .setNegativeButton("Done", (d, w) -> finish())
                            .show();
                });
            } catch (Throwable t) {
                runOnUiThread(() -> {
                    setBusy(false);
                    Toast.makeText(this, "Couldn't save: " + t.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (current != null && !savedSinceChange) {
            new AlertDialog.Builder(this)
                    .setTitle("Discard changes?")
                    .setMessage("Your edits haven't been saved.")
                    .setPositiveButton("Discard", (d, w) -> finish())
                    .setNegativeButton("Keep editing", null)
                    .show();
            return;
        }
        super.onBackPressed();
    }
}
