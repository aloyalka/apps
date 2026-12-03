package com.zag.trimshot;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

final class MediaUtil {
    private MediaUtil() {}

    static final Uri IMAGES = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;

    /** Full-size, editable bitmap. Pictures bigger than maxPixels are scaled down on load. */
    static Bitmap load(ContentResolver cr, Uri uri, long maxPixels) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = cr.openInputStream(uri)) { BitmapFactory.decodeStream(in, null, o); }
        if (o.outWidth <= 0 || o.outHeight <= 0) throw new IOException("Not a picture");
        int sample = 1;
        while ((long) (o.outWidth / sample) * (o.outHeight / sample) > maxPixels) sample *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = sample;
        o2.inMutable = true;
        o2.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap b;
        try (InputStream in = cr.openInputStream(uri)) { b = BitmapFactory.decodeStream(in, null, o2); }
        if (b == null) throw new IOException("Couldn't read the picture");
        if (!b.isMutable() || b.getConfig() != Bitmap.Config.ARGB_8888) {
            Bitmap m = b.copy(Bitmap.Config.ARGB_8888, true);
            b.recycle();
            b = m;
        }
        return b;
    }

    /** Small preview, roughly maxSide pixels on its longest side. */
    static Bitmap thumb(ContentResolver cr, Uri uri, int maxSide) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            try (InputStream in = cr.openInputStream(uri)) { BitmapFactory.decodeStream(in, null, o); }
            int sample = 1;
            while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= maxSide) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            try (InputStream in = cr.openInputStream(uri)) { return BitmapFactory.decodeStream(in, null, o2); }
        } catch (Throwable t) {
            return null;
        }
    }

    static String displayName(ContentResolver cr, Uri uri) {
        try (Cursor c = cr.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Throwable ignored) {}
        String p = uri.getLastPathSegment();
        return p == null ? "image" : p;
    }

    static String baseName(String name) {
        if (name == null) return "image";
        int dot = name.lastIndexOf('.');
        String b = dot > 0 ? name.substring(0, dot) : name;
        b = b.replaceAll("[\\\\/:*?\"<>|]", "_");
        return b.isEmpty() ? "image" : b;
    }

    /**
     * Saves a picture to the gallery.
     * @param relPath Android 10+: folder such as "Pictures/TrimShot/" or "DCIM/Screenshots/"
     * @param legacyDir Android 9 and older: folder to write into
     */
    static Uri save(Context c, Bitmap bmp, String baseName, boolean jpeg, long dateTakenMs,
                    String relPath, File legacyDir) throws IOException {
        ContentResolver cr = c.getContentResolver();
        String mime = jpeg ? "image/jpeg" : "image/png";
        String name = baseName + (jpeg ? ".jpg" : ".png");
        Bitmap.CompressFormat fmt = jpeg ? Bitmap.CompressFormat.JPEG : Bitmap.CompressFormat.PNG;
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put("datetaken", dateTakenMs);
        v.put(MediaStore.MediaColumns.DATE_ADDED, System.currentTimeMillis() / 1000);
        v.put(MediaStore.MediaColumns.DATE_MODIFIED, System.currentTimeMillis() / 1000);

        if (Build.VERSION.SDK_INT >= 29) {
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, relPath);
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = cr.insert(IMAGES, v);
            if (uri == null) throw new IOException("The gallery refused the new picture");
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null || !bmp.compress(fmt, 95, out)) throw new IOException("Couldn't write the picture");
            } catch (IOException e) {
                cr.delete(uri, null, null);
                throw e;
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            return uri;
        }

        if (!legacyDir.exists() && !legacyDir.mkdirs()) throw new IOException("Couldn't create " + legacyDir);
        File f = new File(legacyDir, name);
        for (int i = 1; f.exists(); i++) f = new File(legacyDir, baseName + " (" + i + ")" + (jpeg ? ".jpg" : ".png"));
        try (FileOutputStream out = new FileOutputStream(f)) {
            if (!bmp.compress(fmt, 95, out)) throw new IOException("Couldn't write the picture");
        }
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
        v.put(MediaStore.MediaColumns.DATA, f.getAbsolutePath());
        Uri uri = cr.insert(IMAGES, v);
        if (uri == null) {
            MediaScannerConnection.scanFile(c, new String[]{f.getAbsolutePath()}, new String[]{mime}, null);
            throw new IOException("Saved, but the gallery hasn't picked it up yet");
        }
        return uri;
    }

    /** Where edited pictures go: Pictures/TrimShot. */
    static Uri saveEdited(Context c, Bitmap bmp, String baseName, boolean jpeg) throws IOException {
        File legacy = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "TrimShot");
        return save(c, bmp, baseName, jpeg, System.currentTimeMillis(), "Pictures/TrimShot/", legacy);
    }

    /** Android 11+: is this item in the trash (or gone altogether)? */
    static boolean isTrashedOrGone(ContentResolver cr, Uri uri) {
        if (Build.VERSION.SDK_INT < 30) return false;
        Bundle q = new Bundle();
        q.putInt(MediaStore.QUERY_ARG_MATCH_TRASHED, MediaStore.MATCH_INCLUDE);
        try (Cursor c = cr.query(uri, new String[]{MediaStore.MediaColumns.IS_TRASHED}, q, null)) {
            if (c == null || !c.moveToFirst()) return true;
            return c.getInt(0) == 1;
        } catch (Throwable t) {
            return false;
        }
    }

    /** Does this item still exist and show in the gallery (not trashed)? */
    static boolean exists(ContentResolver cr, Uri uri) {
        try (Cursor c = cr.query(uri, new String[]{MediaStore.MediaColumns._ID}, null, null, null)) {
            return c != null && c.moveToFirst();
        } catch (Throwable t) {
            return false;
        }
    }
}
