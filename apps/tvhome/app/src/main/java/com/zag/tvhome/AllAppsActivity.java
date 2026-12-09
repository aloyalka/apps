package com.zag.tvhome;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Every installed app as identical cards: same size, same corners, name underneath.
 * Apps with a proper TV banner fill their card; apps with only a small icon get it centred
 * on a colour taken from the icon itself, so the grid looks even.
 */
public class AllAppsActivity extends Activity {
    private static final int COLUMNS = 5;
    private static final int CARD_W = 156, CARD_H = 88; // dp, 16:9

    private ScrollView scroll;
    private GridLayout grid;
    private TextView count;
    private List<Apps.AppEntry> apps = new ArrayList<>();
    private int lastFocus = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        root.setBackground(Ui.homeBackground());

        scroll = new ScrollView(this);
        scroll.setClipChildren(false);
        scroll.setClipToPadding(false);
        scroll.setPadding(0, dp(30), 0, dp(30));
        root.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        col.setClipChildren(false);
        scroll.addView(col, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        grid = new GridLayout(this);
        grid.setColumnCount(COLUMNS);
        grid.setClipChildren(false);

        // Header lines up with the grid's left edge.
        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.BOTTOM);
        TextView title = Ui.text(this, "All apps", 30, Ui.TEXT, true);
        header.addView(title);
        count = Ui.text(this, "", 15, Ui.TEXT_DIM, false);
        count.setPadding(dp(14), 0, 0, dp(5));
        header.addView(count);
        LinearLayout.LayoutParams hLp = new LinearLayout.LayoutParams(
                COLUMNS * dp(CARD_W + 16), ViewGroup.LayoutParams.WRAP_CONTENT);
        hLp.bottomMargin = dp(12);
        header.setPadding(dp(8), 0, 0, 0);
        col.addView(header, hLp);
        col.addView(grid);

        setContentView(root);
    }

    @Override
    protected void onResume() {
        super.onResume();
        apps = Apps.loadAll(this, true);
        count.setText(apps.size() + " apps");
        grid.removeAllViews();
        for (Apps.AppEntry e : apps) grid.addView(card(e));
        if (grid.getChildCount() > 0) grid.getChildAt(Math.min(lastFocus, grid.getChildCount() - 1)).requestFocus();
    }

    private View card(Apps.AppEntry e) {
        LinearLayout cell = new LinearLayout(this);
        cell.setOrientation(LinearLayout.VERTICAL);
        cell.setGravity(Gravity.CENTER_HORIZONTAL);
        cell.setClipChildren(false);
        GridLayout.LayoutParams cellLp = new GridLayout.LayoutParams();
        cellLp.width = dp(CARD_W);
        cellLp.setMargins(dp(8), dp(8), dp(8), dp(10));
        cell.setLayoutParams(cellLp);

        FrameLayout art = new FrameLayout(this);
        art.setFocusable(true);
        art.setClickable(true);
        art.setClipToOutline(true);
        Drawable pic = e.banner != null ? e.banner : e.icon;
        art.setBackground(Ui.round(this, backdrop(pic), 10));
        ImageView iv = new ImageView(this);
        if (e.banner != null) {
            iv.setImageDrawable(e.banner);
            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
            art.addView(iv, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        } else {
            iv.setImageDrawable(e.icon);
            iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
            art.addView(iv, new FrameLayout.LayoutParams(dp(48), dp(48), Gravity.CENTER));
        }
        art.setContentDescription(e.label);
        art.setTag(e.pkg);
        cell.addView(art, new LinearLayout.LayoutParams(dp(CARD_W), dp(CARD_H)));

        TextView label = Ui.text(this, e.label, 13, Ui.TEXT_DIM, false);
        label.setSingleLine(true);
        label.setEllipsize(TextUtils.TruncateAt.END);
        label.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lLp = new LinearLayout.LayoutParams(dp(CARD_W), ViewGroup.LayoutParams.WRAP_CONTENT);
        lLp.topMargin = dp(8);
        cell.addView(label, lLp);

        art.setOnClickListener(v -> Apps.launch(this, e));
        art.setOnLongClickListener(v -> {
            options(e);
            return true;
        });
        art.setOnFocusChangeListener((v, has) -> {
            cell.animate().scaleX(has ? 1.08f : 1f).scaleY(has ? 1.08f : 1f).setDuration(120).start();
            cell.setTranslationZ(has ? dp(8) : 0);
            art.setForeground(has ? Ui.ring(this, 10) : null);
            label.setTextColor(has ? Ui.TEXT : Ui.TEXT_DIM);
            if (has) lastFocus = grid.indexOfChild(cell);
        });
        return cell;
    }

    /**
     * A calm background for each card, taken from the app's own artwork: the average colour of its
     * solid pixels, darkened so the red home theme and white text still sit well on it.
     */
    private static int backdrop(Drawable d) {
        if (d == null) return Ui.TILE;
        try {
            Bitmap b = Bitmap.createBitmap(12, 12, Bitmap.Config.ARGB_8888);
            Canvas cv = new Canvas(b);
            Drawable copy = d.getConstantState() != null ? d.getConstantState().newDrawable().mutate() : d;
            copy.setBounds(0, 0, 12, 12);
            copy.draw(cv);
            long r = 0, g = 0, bl = 0, n = 0;
            for (int y = 0; y < 12; y++) {
                for (int x = 0; x < 12; x++) {
                    int px = b.getPixel(x, y);
                    if (Color.alpha(px) < 160) continue;
                    r += Color.red(px);
                    g += Color.green(px);
                    bl += Color.blue(px);
                    n++;
                }
            }
            b.recycle();
            if (n == 0) return Ui.TILE;
            float[] hsv = new float[3];
            Color.RGBToHSV((int) (r / n), (int) (g / n), (int) (bl / n), hsv);
            hsv[1] = Math.min(hsv[1], 0.75f);
            hsv[2] = Math.min(Math.max(hsv[2] * 0.55f, 0.16f), 0.38f);
            return Color.HSVToColor(hsv);
        } catch (Exception ex) {
            return Ui.TILE;
        }
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            View f = getCurrentFocus();
            if (f != null && f.getTag() instanceof String) {
                Apps.AppEntry e = Apps.find(apps, (String) f.getTag());
                if (e != null) options(e);
            }
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    private void options(Apps.AppEntry e) {
        List<String> labels = new ArrayList<>();
        List<Runnable> acts = new ArrayList<>();
        labels.add("Open");
        acts.add(() -> Apps.launch(this, e));
        if (Favourites.contains(this, e.pkg)) {
            labels.add("Remove from home");
            acts.add(() -> Favourites.remove(this, e.pkg));
        } else {
            labels.add("Add to home");
            acts.add(() -> {
                Favourites.add(this, e.pkg);
                Util.toast(this, e.label + " added to your home screen");
            });
        }
        labels.add("Force stop / clear cache (app settings)");
        acts.add(() -> Actions.appInfo(this, e.pkg));
        labels.add("Uninstall");
        acts.add(() -> Actions.uninstall(this, e.pkg));
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(e.label)
                .setItems(labels.toArray(new String[0]), (d, which) -> acts.get(which).run())
                .show();
    }

    private int dp(float v) {
        return Util.dp(this, v);
    }
}
