package com.zag.trimshot;

import android.app.ActivityOptions;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.Locale;

/** Finds new screenshots, trims them, and sends the originals to the trash. Runs off the main thread. */
final class Trimmer {
    private Trimmer() {}

    private static final String TAG = "TrimShot";

    /** Looks at pictures added in the last 90 seconds and handles any new screenshots. */
    static void scanRecent(Context c) {
        if (!Prefs.enabled(c)) return;
        ContentResolver cr = c.getContentResolver();
        String pathCol = Build.VERSION.SDK_INT >= 29 ? MediaStore.MediaColumns.RELATIVE_PATH : MediaStore.MediaColumns.DATA;
        String[] proj = {
                MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.MIME_TYPE,
                pathCol, "bucket_display_name", "datetaken"
        };
        long since = System.currentTimeMillis() / 1000 - 90;
        try (Cursor cur = cr.query(MediaUtil.IMAGES, proj, MediaStore.MediaColumns.DATE_ADDED + ">=?",
                new String[]{Long.toString(since)}, MediaStore.MediaColumns.DATE_ADDED + " DESC")) {
            if (cur == null) return;
            int n = 0;
            while (cur.moveToNext() && n++ < 10) {
                long id = cur.getLong(0);
                String name = cur.getString(1);
                String mime = cur.getString(2);
                String path = cur.getString(3);
                String bucket = cur.getString(4);
                long taken = cur.isNull(5) ? System.currentTimeMillis() : cur.getLong(5);
                if (!isScreenshot(name, path, bucket)) continue;
                if (History.wasRestored(c, name)) continue; // a full screenshot the user put back
                if (!Prefs.claim(c, id)) continue;
                try {
                    process(c, id, name, mime, path, taken);
                } catch (Throwable t) {
                    Log.w(TAG, "Couldn't trim " + name, t);
                }
            }
        } catch (SecurityException e) {
            Log.w(TAG, "No photo access", e);
        }
    }

    static boolean isScreenshot(String name, String path, String bucket) {
        String n = name == null ? "" : name.toLowerCase(Locale.ROOT);
        String p = path == null ? "" : path.toLowerCase(Locale.ROOT);
        String b = bucket == null ? "" : bucket.toLowerCase(Locale.ROOT);
        if (p.contains("trimshot") || n.contains("_trim")) return false; // our own output
        return p.contains("screenshot") || b.contains("screenshot");
    }

    private static void process(Context c, long id, String name, String mime, String path, long taken) throws Exception {
        ContentResolver cr = c.getContentResolver();
        Uri orig = ContentUris.withAppendedId(MediaUtil.IMAGES, id);

        Bitmap src = null;
        for (int i = 0; i < 5 && src == null; i++) {
            try {
                src = MediaUtil.load(cr, orig, 40_000_000L);
            } catch (IOException e) {
                Thread.sleep(400); // the screenshot may still be being written
            }
        }
        if (src == null) return;
        int w = src.getWidth(), h = src.getHeight();

        Bars bars = Bars.forScreenshot(c, w, h);
        if (bars == null) { src.recycle(); return; }
        boolean landscape = w > h;
        if (landscape && !Prefs.landscape(c)) { src.recycle(); return; }

        int top = 0, bottom = 0, left = 0, right = 0;
        if (Prefs.cropTop(c) && bars.top > 0) top = bars.top + Prefs.topAdjust(c);
        if (Prefs.cropBottom(c)) {
            if (bars.bottom > 0) bottom = bars.bottom + Prefs.bottomAdjust(c);
            left = bars.left;
            right = bars.right;
        }
        top = clamp(top, 0, h / 3);
        bottom = clamp(bottom, 0, h / 3);
        left = clamp(left, 0, w / 4);
        right = clamp(right, 0, w / 4);
        if (top + bottom + left + right == 0) { src.recycle(); return; }

        Bitmap out = Bitmap.createBitmap(src, left, top, w - left - right, h - top - bottom);
        boolean jpeg = mime != null && mime.contains("jpeg");
        String base = MediaUtil.baseName(name) + "_trim";
        String rel = null;
        File legacyDir = null;
        if (Build.VERSION.SDK_INT >= 29) rel = path == null || path.isEmpty() ? "Pictures/Screenshots/" : path;
        else legacyDir = path == null ? null : new File(path).getParentFile();
        if (legacyDir == null && Build.VERSION.SDK_INT < 29) return;
        Uri trimmed = MediaUtil.save(c, out, base, jpeg, taken, rel, legacyDir);

        History.Rec r = new History.Rec();
        r.id = id;
        r.orig = orig.toString();
        r.trimmed = trimmed.toString();
        r.name = name;
        r.relPath = rel;
        r.legacyPath = Build.VERSION.SDK_INT < 29 ? path : null;
        r.mime = mime;
        r.time = System.currentTimeMillis();
        r.top = top;
        r.bottom = bottom;
        r.state = History.KEPT;
        History.add(c, r);

        if (Prefs.trashOriginal(c)) {
            String state = removeOriginal(c, r);
            History.setState(c, id, state);
            r.state = state;
        }

        Bitmap preview = Bitmap.createScaledBitmap(out, Math.max(1, out.getWidth() / 2), Math.max(1, out.getHeight() / 2), true);
        Notifs.trimmed(c, r, preview);
        if (out != src) out.recycle();
        src.recycle();
        History.prune(c);
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    // ------------------------------------------------------------------ the original

    static boolean canTrashSilently(Context c) {
        return Build.VERSION.SDK_INT >= 31 && MediaStore.canManageMedia(c);
    }

    static boolean canStartFromBackground(Context c) {
        return Settings.canDrawOverlays(c);
    }

    /** Options that let a PendingIntent we send open its screen while another app is in front. */
    static Bundle backgroundStart() {
        ActivityOptions o = ActivityOptions.makeBasic();
        if (Build.VERSION.SDK_INT >= 34) {
            o.setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
        }
        return o.toBundle();
    }

    /** Moves the original screenshot out of the gallery. Returns the History state it ended up in. */
    private static String removeOriginal(Context c, History.Rec r) {
        ContentResolver cr = c.getContentResolver();
        Uri orig = Uri.parse(r.orig);

        if (Build.VERSION.SDK_INT >= 30) {
            if (canTrashSilently(c) && canStartFromBackground(c)) {
                try {
                    PendingIntent pi = MediaStore.createTrashRequest(cr, Collections.singletonList(orig), true);
                    pi.send(c, 0, null, null, null, null, backgroundStart());
                    for (int i = 0; i < 12; i++) {
                        Thread.sleep(250);
                        if (MediaUtil.isTrashedOrGone(cr, orig)) return History.TRASHED;
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "Silent trash failed", t);
                }
            }
            // Couldn't do it silently: queue it and ask with one tap.
            Prefs.addPending(c, r.orig);
            Notifs.pending(c);
            return History.PENDING;
        }

        // Android 10 and older have no trash: keep a private copy for 30 days, then delete.
        File dir = new File(c.getFilesDir(), "originals");
        dir.mkdirs();
        File backup = new File(dir, r.id + "_" + r.name);
        try {
            try (InputStream in = cr.openInputStream(orig); OutputStream out = new FileOutputStream(backup)) {
                copy(in, out);
            }
            if (cr.delete(orig, null, null) > 0) {
                r.backup = backup.getAbsolutePath();
                updateBackup(c, r.id, r.backup);
                return History.DELETED;
            }
        } catch (Throwable t) {
            Log.w(TAG, "Couldn't delete original", t);
        }
        backup.delete();
        return History.KEPT;
    }

    private static void updateBackup(Context c, long id, String path) {
        // History.add already stored the record; rewrite it with the backup path.
        java.util.List<History.Rec> all = History.all(c);
        for (History.Rec x : all) if (x.id == id) x.backup = path;
        try {
            org.json.JSONArray a = new org.json.JSONArray();
            for (History.Rec x : all) a.put(x.json());
            Prefs.p(c).edit().putString("history", a.toString()).commit();
        } catch (Exception ignored) {}
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        if (in == null || out == null) throw new IOException("Stream unavailable");
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    /** Android 10 and older: put a deleted original back into the gallery from the private copy. */
    static boolean restoreBackup(Context c, History.Rec r) {
        if (r.backup == null) return false;
        File f = new File(r.backup);
        if (!f.exists()) return false;
        ContentResolver cr = c.getContentResolver();
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, r.name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, r.mime == null ? "image/png" : r.mime);
            if (Build.VERSION.SDK_INT >= 29) {
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, r.relPath);
                Uri u = cr.insert(MediaUtil.IMAGES, v);
                if (u == null) return false;
                try (InputStream in = new FileInputStream(f); OutputStream out = cr.openOutputStream(u)) {
                    copy(in, out);
                }
            } else {
                File dest = new File(r.legacyPath);
                try (InputStream in = new FileInputStream(f); OutputStream out = new FileOutputStream(dest)) {
                    copy(in, out);
                }
                v.put(MediaStore.MediaColumns.DATA, dest.getAbsolutePath());
                cr.insert(MediaUtil.IMAGES, v);
            }
            f.delete();
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "Restore failed", t);
            return false;
        }
    }
}
