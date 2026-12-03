package com.zag.trimshot;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Pick and order pictures, then join them into one long picture and open it in the editor. */
public class StitchActivity extends Activity {
    private static final int REQ_PICK = 1, MAX = 15;

    private static final class Item {
        final Uri uri; final long date; Bitmap thumb;
        Item(Uri u, long d) { uri = u; date = d; }
    }

    private final ArrayList<Item> items = new ArrayList<>();
    private LinearLayout list;
    private boolean smart = true;
    private FrameLayout busy;
    private Button stitchBtn;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        buildUi();
        Intent i = getIntent();
        if (Intent.ACTION_SEND_MULTIPLE.equals(i.getAction())) {
            ArrayList<Uri> uris = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (uris != null) add(uris);
        } else {
            pick();
        }
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        super.onDestroy();
    }

    private void buildUi() {
        FrameLayout frame = new FrameLayout(this);
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = Ui.vbox(this);
        int p = Ui.dp(this, 16);
        root.setPadding(p, p, p, Ui.dp(this, 32));
        root.addView(Ui.text(this, "Stitch screenshots", 26, Ui.TEXT, true));
        TextView sub = Ui.text(this, "Pictures are joined top to bottom in this order. Use the arrows to reorder.", 14, Ui.SUB, false);
        sub.setPadding(0, Ui.dp(this, 2), 0, Ui.dp(this, 14));
        root.addView(sub);

        LinearLayout card = Ui.card(this);
        list = Ui.vbox(this);
        card.addView(list);
        card.addView(Ui.gap(this, 6));
        card.addView(Ui.button(this, "Add pictures", false, v -> pick()));
        root.addView(card);

        LinearLayout opts = Ui.card(this);
        opts.addView(Ui.switchRow(this, "Smart join",
                "Removes the repeated top bar and bottom bar between pictures, and any part that appears in both because you scrolled less than a full screen",
                true, on -> smart = on));
        root.addView(opts);

        stitchBtn = Ui.button(this, "Stitch", true, v -> stitch());
        root.addView(stitchBtn, Ui.lp(-1, Ui.dp(this, 50), 0));
        TextView after = Ui.text(this, "The result opens in the cut tool, so you can tidy any join before saving.", 12, Ui.SUB, false);
        after.setPadding(0, Ui.dp(this, 8), 0, 0);
        root.addView(after);

        scroll.addView(root);
        frame.addView(scroll);
        busy = new FrameLayout(this);
        busy.setBackgroundColor(0x88FFFFFF);
        busy.addView(new ProgressBar(this), new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        busy.setClickable(true);
        busy.setVisibility(View.GONE);
        frame.addView(busy, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        render();
    }

    private void pick() {
        Intent i;
        if (Build.VERSION.SDK_INT >= 33) {
            i = new Intent(MediaStore.ACTION_PICK_IMAGES);
            int limit = Math.min(MAX, MediaStore.getPickImagesMaxLimit());
            i.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, limit);
        } else {
            i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("image/*");
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        try {
            startActivityForResult(i, REQ_PICK);
        } catch (Throwable t) {
            Toast.makeText(this, "No picture picker found", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req != REQ_PICK) return;
        if (res != RESULT_OK || data == null) {
            if (items.isEmpty()) finish();
            return;
        }
        ArrayList<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        else if (data.getData() != null) uris.add(data.getData());
        add(uris);
    }

    private void add(List<Uri> uris) {
        ArrayList<Item> fresh = new ArrayList<>();
        for (Uri u : uris) {
            if (u == null) continue;
            if (items.size() + fresh.size() >= MAX) {
                Toast.makeText(this, "Up to " + MAX + " pictures at a time", Toast.LENGTH_SHORT).show();
                break;
            }
            fresh.add(new Item(u, dateOf(u)));
        }
        // Oldest first: the natural order for a chat that was scrolled down while taking screenshots.
        boolean allDated = true;
        for (Item it : fresh) if (it.date <= 0) allDated = false;
        if (allDated) Collections.sort(fresh, (x, y) -> Long.compare(x.date, y.date));
        items.addAll(fresh);
        render();
        for (Item it : fresh) {
            io.execute(() -> {
                Bitmap t = MediaUtil.thumb(getContentResolver(), it.uri, Ui.dp(this, 110));
                runOnUiThread(() -> { it.thumb = t; render(); });
            });
        }
    }

    private long dateOf(Uri u) {
        try (Cursor c = getContentResolver().query(u, null, null, null, null)) {
            if (c == null || !c.moveToFirst()) return 0;
            for (String col : new String[]{"datetaken", "last_modified", "date_modified"}) {
                int i = c.getColumnIndex(col);
                if (i >= 0 && !c.isNull(i)) {
                    long v = c.getLong(i);
                    return col.equals("date_modified") ? v * 1000 : v;
                }
            }
        } catch (Throwable ignored) {}
        return 0;
    }

    private void render() {
        list.removeAllViews();
        if (items.isEmpty()) {
            list.addView(Ui.text(this, "No pictures yet.", 14, Ui.SUB, false));
        }
        for (int i = 0; i < items.size(); i++) {
            final int idx = i;
            Item it = items.get(i);
            LinearLayout row = Ui.hbox(this);
            row.setPadding(0, Ui.dp(this, 6), 0, Ui.dp(this, 6));
            TextView num = Ui.text(this, (i + 1) + ".", 15, Ui.TEXT, true);
            num.setMinWidth(Ui.dp(this, 26));
            row.addView(num);
            ImageView img = new ImageView(this);
            img.setScaleType(ImageView.ScaleType.CENTER_CROP);
            img.setBackground(Ui.round(0xFFE6EAEE, Ui.dp(this, 8)));
            img.setClipToOutline(true);
            if (it.thumb != null) img.setImageBitmap(it.thumb);
            row.addView(img, Ui.lp(Ui.dp(this, 46), Ui.dp(this, 82), 0));
            TextView when = Ui.text(this, it.date > 0 ? DateFormat.format("d MMM, h:mm:ss a", it.date).toString() : "", 13, Ui.SUB, false);
            when.setPadding(Ui.dp(this, 10), 0, 0, 0);
            row.addView(when, Ui.lp(0, -2, 1));
            row.addView(icon("↑", i > 0, () -> swap(idx, idx - 1)));
            row.addView(icon("↓", i < items.size() - 1, () -> swap(idx, idx + 1)));
            row.addView(icon("✕", true, () -> { items.remove(idx); render(); }));
            list.addView(row);
        }
        if (stitchBtn != null) {
            stitchBtn.setEnabled(items.size() >= 2);
            stitchBtn.setAlpha(items.size() >= 2 ? 1f : 0.4f);
        }
    }

    private Button icon(String s, boolean enabled, Runnable r) {
        Button b = Ui.button(this, s, false, v -> r.run());
        b.setPadding(0, 0, 0, 0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setEnabled(enabled);
        b.setAlpha(enabled ? 1f : 0.3f);
        LinearLayout.LayoutParams lp = Ui.lp(Ui.dp(this, 40), Ui.dp(this, 40), 0);
        lp.setMargins(Ui.dp(this, 4), 0, 0, 0);
        b.setLayoutParams(lp);
        return b;
    }

    private void swap(int a, int b) {
        Collections.swap(items, a, b);
        render();
    }

    private void stitch() {
        if (items.size() < 2) return;
        busy.setVisibility(View.VISIBLE);
        ArrayList<Uri> uris = new ArrayList<>();
        for (Item it : items) uris.add(it.uri);
        boolean smartJoin = smart;
        io.execute(() -> {
            try {
                // Pick an output width so the result stays under ~45 megapixels.
                int[][] sizes = new int[uris.size()][2];
                for (int i = 0; i < uris.size(); i++) {
                    BitmapFactory.Options o = new BitmapFactory.Options();
                    o.inJustDecodeBounds = true;
                    try (InputStream in = getContentResolver().openInputStream(uris.get(i))) { BitmapFactory.decodeStream(in, null, o); }
                    if (o.outWidth <= 0) throw new Exception("Couldn't read picture " + (i + 1));
                    sizes[i][0] = o.outWidth; sizes[i][1] = o.outHeight;
                }
                int width = Math.min(sizes[0][0], 1440);
                double totalH = 0;
                for (int[] s : sizes) totalH += (double) s[1] * width / s[0];
                double maxPx = 45_000_000d;
                if (totalH * width > maxPx) width = (int) Math.max(360, Math.sqrt(maxPx * width / totalH));

                ArrayList<Bitmap> bmps = new ArrayList<>();
                for (Uri u : uris) {
                    long cap = (long) width * width * 6L; // plenty for a tall screenshot at the output width
                    bmps.add(MediaUtil.load(getContentResolver(), u, Math.max(cap, 4_000_000L)));
                }
                List<Bitmap> same = Stitcher.sameWidth(bmps, width);
                Bitmap out = Stitcher.stitch(same, smartJoin);
                for (Bitmap b : same) b.recycle();
                runOnUiThread(() -> {
                    busy.setVisibility(View.GONE);
                    EditorActivity.handoff = out;
                    EditorActivity.handoffName = "Stitched_" + DateFormat.format("yyyyMMdd_HHmmss", System.currentTimeMillis());
                    startActivity(new Intent(this, EditorActivity.class).putExtra(EditorActivity.EXTRA_MODE, EditorView.MODE_CUT));
                });
            } catch (Throwable t) {
                runOnUiThread(() -> {
                    busy.setVisibility(View.GONE);
                    String m = t instanceof OutOfMemoryError ? "Too big to stitch. Try fewer pictures." : "Couldn't stitch: " + t.getMessage();
                    Toast.makeText(this, m, Toast.LENGTH_LONG).show();
                });
            }
        });
    }
}
