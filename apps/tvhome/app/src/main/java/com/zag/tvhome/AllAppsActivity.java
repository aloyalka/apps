package com.zag.tvhome;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.graphics.drawable.StateListDrawable;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/** Every installed app as a simple A–Z list: small icon on the left, name beside it, letter headings. */
public class AllAppsActivity extends Activity {
    private static final int LIST_W = 620; // dp

    private LinearLayout list;
    private TextView count;
    private List<Apps.AppEntry> apps = new ArrayList<>();
    private String lastFocusPkg;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FrameLayout root = new FrameLayout(this);
        root.setBackground(Ui.homeBackground());

        ScrollView scroll = new ScrollView(this);
        scroll.setClipToPadding(false);
        scroll.setPadding(0, dp(30), 0, dp(40));
        root.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);
        scroll.addView(col, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.BOTTOM);
        header.addView(Ui.text(this, "All apps", 30, Ui.TEXT, true));
        count = Ui.text(this, "", 15, Ui.TEXT_DIM, false);
        count.setPadding(dp(14), 0, 0, dp(5));
        header.addView(count);
        LinearLayout.LayoutParams hLp = new LinearLayout.LayoutParams(dp(LIST_W), ViewGroup.LayoutParams.WRAP_CONTENT);
        hLp.bottomMargin = dp(10);
        col.addView(header, hLp);

        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        col.addView(list, new LinearLayout.LayoutParams(dp(LIST_W), ViewGroup.LayoutParams.WRAP_CONTENT));

        setContentView(root);
    }

    @Override
    protected void onResume() {
        super.onResume();
        rebuild();
    }

    private void rebuild() {
        apps = Apps.loadAll(this, true);
        count.setText(apps.size() + " apps");
        list.removeAllViews();
        String letter = null;
        View first = null, refocus = null;
        for (Apps.AppEntry e : apps) {
            String l = initial(e.label);
            if (!l.equals(letter)) {
                boolean firstHeading = letter == null;
                letter = l;
                TextView h = Ui.text(this, l, 14, Ui.TEXT_FAINT, true);
                h.setPadding(dp(16), dp(firstHeading ? 0 : 14), 0, dp(4));
                list.addView(h);
            }
            View row = row(e);
            list.addView(row);
            if (first == null) first = row;
            if (e.pkg.equals(lastFocusPkg)) refocus = row;
        }
        View target = refocus != null ? refocus : first;
        if (target != null) target.requestFocus();
    }

    private static String initial(String label) {
        if (label == null || label.isEmpty()) return "#";
        char ch = Character.toUpperCase(label.charAt(0));
        return Character.isLetter(ch) ? String.valueOf(ch) : "#";
    }

    private View row(Apps.AppEntry e) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.setFocusable(true);
        r.setClickable(true);
        r.setPadding(dp(16), dp(8), dp(16), dp(8));
        StateListDrawable bg = new StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, Ui.round(this, Ui.TEXT, 10));
        bg.addState(new int[]{}, Ui.round(this, 0x00000000, 10));
        r.setBackground(bg);
        r.setTag(e.pkg);
        r.setContentDescription(e.label);

        ImageView icon = new ImageView(this);
        icon.setImageDrawable(e.icon != null ? e.icon : e.banner);
        icon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        r.addView(icon, new LinearLayout.LayoutParams(dp(32), dp(32)));

        TextView name = Ui.text(this, e.label, 17, Ui.TEXT, false);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        name.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{Ui.INK, Ui.TEXT}));
        name.setDuplicateParentStateEnabled(true);
        LinearLayout.LayoutParams nLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        nLp.leftMargin = dp(16);
        r.addView(name, nLp);

        if (Favourites.contains(this, e.pkg)) {
            TextView onHome = Ui.text(this, "On home", 13, Ui.TEXT_DIM, false);
            onHome.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{0xFF6B6B6B, Ui.TEXT_DIM}));
            onHome.setDuplicateParentStateEnabled(true);
            r.addView(onHome);
        }

        r.setOnClickListener(v -> Apps.launch(this, e));
        r.setOnLongClickListener(v -> {
            options(e);
            return true;
        });
        r.setOnFocusChangeListener((v, has) -> {
            if (has) lastFocusPkg = e.pkg;
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        r.setLayoutParams(lp);
        return r;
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
            acts.add(() -> {
                Favourites.remove(this, e.pkg);
                rebuild();
            });
        } else {
            labels.add("Add to home");
            acts.add(() -> {
                Favourites.add(this, e.pkg);
                Util.toast(this, e.label + " added to your home screen");
                rebuild();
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
