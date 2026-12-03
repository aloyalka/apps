package com.zag.trimshot;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Home screen: setup checklist, trim settings, tools, and recent trims. */
public class MainActivity extends Activity {
    private static final int REQ_PHOTOS = 10, REQ_NOTIF = 11;

    private LinearLayout root;
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        root = Ui.vbox(this);
        int p = Ui.dp(this, 16);
        root.setPadding(p, p, p, Ui.dp(this, 32));
        scroll.addView(root);
        setContentView(scroll);
        Notifs.channels(this);
    }

    @Override
    protected void onResume() {
        super.onResume();
        View decor = getWindow().getDecorView();
        decor.post(() -> {
            WindowInsets wi = decor.getRootWindowInsets();
            Bars.calibrate(this, wi);
            build();
        });
        build();
        TrimService.start(this);
    }

    @Override
    protected void onDestroy() {
        io.shutdownNow();
        super.onDestroy();
    }

    // ------------------------------------------------------------------ permissions

    private String photoPerm() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    private boolean granted(String perm) {
        return checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean partialPhotoAccess() {
        return Build.VERSION.SDK_INT >= 34 && !granted(Manifest.permission.READ_MEDIA_IMAGES)
                && granted("android.permission.READ_MEDIA_VISUAL_USER_SELECTED");
    }

    private boolean notificationsOk() {
        return Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS);
    }

    private boolean batteryOk() {
        PowerManager pm = getSystemService(PowerManager.class);
        return pm.isIgnoringBatteryOptimizations(getPackageName());
    }

    private void askPhotos() {
        boolean askedBefore = Prefs.p(this).getBoolean("asked_photos", false);
        if (partialPhotoAccess() || (askedBefore && !shouldShowRequestPermissionRationale(photoPerm()))) {
            openAppSettings();
            return;
        }
        Prefs.put(this, "asked_photos", true);
        ArrayList<String> perms = new ArrayList<>();
        perms.add(photoPerm());
        if (Build.VERSION.SDK_INT <= 29) perms.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        requestPermissions(perms.toArray(new String[0]), REQ_PHOTOS);
    }

    private void askNotifications() {
        boolean askedBefore = Prefs.p(this).getBoolean("asked_notif", false);
        if (askedBefore && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            safeStart(i);
            return;
        }
        Prefs.put(this, "asked_notif", true);
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
    }

    private void openAppSettings() {
        safeStart(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    private void safeStart(Intent i) {
        try { startActivity(i); } catch (Throwable t) { openAppSettingsFallback(); }
    }

    private void openAppSettingsFallback() {
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        } catch (Throwable ignored) {}
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        build();
        TrimService.start(this);
    }

    // ------------------------------------------------------------------ screen

    private void build() {
        root.removeAllViews();

        TextView title = Ui.text(this, "TrimShot", 28, Ui.TEXT, true);
        root.addView(title);
        TextView tag = Ui.text(this, "Smart screenshots: bars trimmed automatically, plus cut, hide and stitch tools.", 14, Ui.SUB, false);
        tag.setPadding(0, Ui.dp(this, 2), 0, Ui.dp(this, 16));
        root.addView(tag);

        buildSetup();
        buildPending();
        buildTrimSettings();
        buildTools();
        buildRecent();
    }

    private void addStep(LinearLayout card, String title, String why, String button, Runnable action) {
        LinearLayout row = Ui.hbox(this);
        row.setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 8));
        LinearLayout texts = Ui.vbox(this);
        texts.addView(Ui.text(this, title, 15, Ui.TEXT, true));
        texts.addView(Ui.text(this, why, 13, Ui.SUB, false));
        row.addView(texts, Ui.lp(0, -2, 1));
        Button b = Ui.button(this, button, true, v -> action.run());
        LinearLayout.LayoutParams lp = Ui.lp(-2, Ui.dp(this, 40), 0);
        lp.setMargins(Ui.dp(this, 10), 0, 0, 0);
        row.addView(b, lp);
        card.addView(row);
    }

    private void buildSetup() {
        LinearLayout card = Ui.card(this);
        card.addView(Ui.heading(this, "Setup"));
        int missing = 0;
        if (!granted(photoPerm())) {
            missing++;
            addStep(card, partialPhotoAccess() ? "Allow all photos" : "Photo access",
                    partialPhotoAccess() ? "TrimShot only sees selected photos. Choose \"Allow all\" so it can see new screenshots."
                            : "Needed to see new screenshots as they are taken.",
                    "Allow", this::askPhotos);
        }
        if (!notificationsOk()) {
            missing++;
            addStep(card, "Notifications", "Shows each trimmed screenshot with Restore full, Edit and Share.", "Allow", this::askNotifications);
        }
        if (Build.VERSION.SDK_INT >= 31 && !MediaStore.canManageMedia(this)) {
            missing++;
            addStep(card, "Media management", "Lets TrimShot move originals to the trash without asking you each time.", "Allow",
                    () -> safeStart(new Intent(Settings.ACTION_REQUEST_MANAGE_MEDIA, Uri.parse("package:" + getPackageName()))));
        }
        if (Build.VERSION.SDK_INT >= 31 && !Settings.canDrawOverlays(this)) {
            missing++;
            addStep(card, "Display over other apps", "Android only lets the trash step run while you're in another app with this on. TrimShot never draws anything on your screen.",
                    "Allow", () -> safeStart(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))));
        }
        if (!batteryOk()) {
            missing++;
            addStep(card, "Keep running in the background", "Stops Android from closing TrimShot to save battery. It uses almost none.",
                    "Allow", () -> safeStart(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
        }
        if (missing == 0) {
            card.removeAllViews();
            LinearLayout row = Ui.hbox(this);
            TextView ok = Ui.text(this, "✓", 20, Ui.OK, true);
            ok.setPadding(0, 0, Ui.dp(this, 10), 0);
            row.addView(ok);
            String note = Build.VERSION.SDK_INT == 30
                    ? "All set. On Android 11 you'll get one tap to OK sending originals to the trash."
                    : "All set. New screenshots are trimmed automatically.";
            row.addView(Ui.text(this, note, 15, Ui.TEXT, false), Ui.lp(0, -2, 1));
            card.addView(row);
        }
        root.addView(card);
    }

    private void buildPending() {
        List<String> pending = Prefs.pending(this);
        if (pending.isEmpty()) return;
        LinearLayout card = Ui.card(this);
        int n = pending.size();
        card.addView(Ui.heading(this, n == 1 ? "1 original waiting for the trash" : n + " originals waiting for the trash"));
        card.addView(Ui.text(this, "Android needs your OK to move these. They stay restorable from the trash for 30 days.", 13, Ui.SUB, false));
        card.addView(Ui.gap(this, 10));
        card.addView(Ui.button(this, "Move to trash now", true,
                v -> startActivity(new Intent(this, TrashActivity.class).setAction(TrashActivity.ACTION_TRASH_PENDING))));
        root.addView(card);
    }

    private void buildTrimSettings() {
        LinearLayout card = Ui.card(this);
        card.addView(Ui.heading(this, "Auto-trim"));
        card.addView(Ui.switchRow(this, "Trim new screenshots", "Runs quietly in the background", Prefs.enabled(this), on -> {
            Prefs.setEnabled(this, on);
            if (on) TrimService.start(this); else TrimService.stop(this);
        }));
        card.addView(Ui.switchRow(this, "Cut the top bar", "Time, battery and notification icons", Prefs.cropTop(this),
                on -> Prefs.put(this, "crop_top", on)));
        card.addView(Ui.switchRow(this, "Cut the bottom bar", "Navigation buttons or gesture handle", Prefs.cropBottom(this),
                on -> Prefs.put(this, "crop_bottom", on)));

        String detected = Bars.describe(this);
        if (!detected.isEmpty()) {
            TextView d = Ui.text(this, detected + ". Sizes come from Android, so they adjust if you change navigation mode.", 12, Ui.SUB, false);
            d.setPadding(0, Ui.dp(this, 2), 0, Ui.dp(this, 6));
            card.addView(d);
        }

        card.addView(adjustRow("Top fine-tune", "top_adjust"));
        card.addView(adjustRow("Bottom fine-tune", "bottom_adjust"));

        card.addView(Ui.switchRow(this, "Also trim landscape screenshots", "Off by default: most landscape apps hide the bars already",
                Prefs.landscape(this), on -> Prefs.put(this, "landscape", on)));
        card.addView(Ui.switchRow(this, "Move the original to the trash",
                "Restorable for 30 days, from the notification, the list below, or your phone's trash",
                Prefs.trashOriginal(this), on -> Prefs.put(this, "trash_original", on)));
        root.addView(card);
    }

    private LinearLayout adjustRow(String label, String key) {
        LinearLayout row = Ui.hbox(this);
        row.setPadding(0, Ui.dp(this, 6), 0, Ui.dp(this, 6));
        LinearLayout texts = Ui.vbox(this);
        texts.addView(Ui.text(this, label, 15, Ui.TEXT, true));
        texts.addView(Ui.text(this, "Extra pixels to cut (+) or keep (−)", 13, Ui.SUB, false));
        row.addView(texts, Ui.lp(0, -2, 1));
        TextView val = Ui.text(this, "", 15, Ui.TEXT, true);
        val.setGravity(Gravity.CENTER);
        val.setMinWidth(Ui.dp(this, 64));
        Runnable show = () -> {
            int v = Prefs.p(this).getInt(key, 0);
            val.setText((v > 0 ? "+" : "") + v + " px");
        };
        show.run();
        Button minus = Ui.button(this, "−", false, v -> {
            Prefs.put(this, key, Math.max(-60, Prefs.p(this).getInt(key, 0) - 2));
            show.run();
        });
        Button plus = Ui.button(this, "+", false, v -> {
            Prefs.put(this, key, Math.min(150, Prefs.p(this).getInt(key, 0) + 2));
            show.run();
        });
        row.addView(minus, Ui.lp(Ui.dp(this, 44), Ui.dp(this, 40), 0));
        row.addView(val);
        row.addView(plus, Ui.lp(Ui.dp(this, 44), Ui.dp(this, 40), 0));
        return row;
    }

    private void buildTools() {
        LinearLayout card = Ui.card(this);
        card.addView(Ui.heading(this, "Tools"));
        addTool(card, "Cut out a section", "Remove a full-width strip from the middle of any picture and join the rest",
                () -> startActivity(new Intent(this, EditorActivity.class).putExtra(EditorActivity.EXTRA_MODE, EditorView.MODE_CUT)));
        addTool(card, "Hide part of a picture", "Blur or black out names, numbers or faces",
                () -> startActivity(new Intent(this, EditorActivity.class).putExtra(EditorActivity.EXTRA_MODE, EditorView.MODE_HIDE)));
        addTool(card, "Stitch screenshots", "Join several screenshots into one long picture, removing repeated parts",
                () -> startActivity(new Intent(this, StitchActivity.class)));
        TextView tip = Ui.text(this, "Tip: you can also Share any picture from your gallery to TrimShot.", 12, Ui.SUB, false);
        tip.setPadding(0, Ui.dp(this, 8), 0, 0);
        card.addView(tip);
        root.addView(card);
    }

    private void addTool(LinearLayout card, String title, String sub, Runnable r) {
        LinearLayout row = Ui.vbox(this);
        row.setBackground(Ui.round(Ui.ACCENT_SOFT, Ui.dp(this, 14)));
        int p = Ui.dp(this, 14);
        row.setPadding(p, Ui.dp(this, 12), p, Ui.dp(this, 12));
        row.addView(Ui.text(this, title, 16, Ui.ACCENT, true));
        row.addView(Ui.text(this, sub, 13, Ui.SUB, false));
        row.setOnClickListener(v -> r.run());
        LinearLayout.LayoutParams lp = Ui.lp(-1, -2, 0);
        lp.setMargins(0, 0, 0, Ui.dp(this, 8));
        card.addView(row, lp);
    }

    private void buildRecent() {
        List<History.Rec> recs = History.all(this);
        LinearLayout card = Ui.card(this);
        card.addView(Ui.heading(this, "Recent trims"));
        if (recs.isEmpty()) {
            card.addView(Ui.text(this, "Take a screenshot and it will show up here, with a button to restore the full version for 30 days.", 13, Ui.SUB, false));
            root.addView(card);
            return;
        }
        int shown = 0;
        for (History.Rec r : recs) {
            if (shown++ >= 30) break;
            card.addView(recentRow(r));
        }
        root.addView(card);
    }

    private View recentRow(History.Rec r) {
        LinearLayout row = Ui.hbox(this);
        row.setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 8));
        row.setGravity(Gravity.TOP);

        ImageView img = new ImageView(this);
        img.setScaleType(ImageView.ScaleType.CENTER_CROP);
        img.setBackground(Ui.round(0xFFE6EAEE, Ui.dp(this, 8)));
        img.setClipToOutline(true);
        row.addView(img, Ui.lp(Ui.dp(this, 54), Ui.dp(this, 96), 0));
        boolean restored = History.RESTORED.equals(r.state);
        Uri shownUri = Uri.parse(restored ? r.orig : r.trimmed);
        io.execute(() -> {
            Bitmap t = MediaUtil.thumb(getContentResolver(), shownUri, Ui.dp(this, 120));
            if (t != null) runOnUiThread(() -> img.setImageBitmap(t));
        });

        LinearLayout texts = Ui.vbox(this);
        texts.setPadding(Ui.dp(this, 12), 0, 0, 0);
        texts.addView(Ui.text(this, DateUtils.getRelativeTimeSpanString(r.time, System.currentTimeMillis(),
                DateUtils.MINUTE_IN_MILLIS).toString(), 15, Ui.TEXT, true));
        String cut = (r.top > 0 ? r.top + " px top" : "") + (r.top > 0 && r.bottom > 0 ? " · " : "") + (r.bottom > 0 ? r.bottom + " px bottom" : "");
        String state;
        switch (r.state) {
            case History.TRASHED: state = "Original in trash"; break;
            case History.PENDING: state = "Original waiting for trash"; break;
            case History.DELETED: state = "Original kept by TrimShot"; break;
            case History.RESTORED: state = "Full version restored"; break;
            default: state = "Original kept in gallery"; break;
        }
        texts.addView(Ui.text(this, restored ? state : "Cut " + cut + "\n" + state, 13, Ui.SUB, false));

        LinearLayout buttons = Ui.hbox(this);
        buttons.setPadding(0, Ui.dp(this, 8), 0, 0);
        if (!restored) {
            buttons.addView(small("Restore full", () -> startActivity(new Intent(this, TrashActivity.class)
                    .setAction(TrashActivity.ACTION_RESTORE).putExtra(TrashActivity.EXTRA_ID, r.id))));
        }
        buttons.addView(small("Edit", () -> startActivity(new Intent(this, EditorActivity.class)
                .setAction(Intent.ACTION_EDIT).setDataAndType(shownUri, "image/*"))));
        buttons.addView(small("Share", () -> {
            try { startActivity(Notifs.shareIntent(shownUri, r.mime)); } catch (Throwable ignored) {}
        }));
        texts.addView(buttons);
        row.addView(texts, Ui.lp(0, -2, 1));
        return row;
    }

    private Button small(String label, Runnable r) {
        Button b = Ui.button(this, label, false, v -> r.run());
        b.setTextSize(13);
        b.setPadding(Ui.dp(this, 10), 0, Ui.dp(this, 10), 0);
        LinearLayout.LayoutParams lp = Ui.lp(-2, Ui.dp(this, 34), 0);
        lp.setMargins(0, 0, Ui.dp(this, 6), 0);
        b.setLayoutParams(lp);
        b.setMinHeight(Ui.dp(this, 34));
        b.setMinimumHeight(Ui.dp(this, 34));
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        return b;
    }
}
