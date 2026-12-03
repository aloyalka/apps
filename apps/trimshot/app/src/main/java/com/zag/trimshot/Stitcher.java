package com.zag.trimshot;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Rect;

import java.util.ArrayList;
import java.util.List;

/**
 * Joins pictures top to bottom. With smart join on, for each neighbouring pair it finds:
 *  - the header both share at the top (app title bar, status bar) and drops it from the lower picture,
 *  - the footer both share at the bottom (message box, navigation bar) and drops it from the upper picture,
 *  - the strip of content that appears in both (because the screen was scrolled less than a full page)
 *    and keeps it only once.
 * Anything it gets wrong can be fixed afterwards with the cut tool.
 */
final class Stitcher {
    private Stitcher() {}

    private static final int SAMPLES = 64;

    /** All inputs must already be the same width. */
    static Bitmap stitch(List<Bitmap> in, boolean smart) {
        int w = in.get(0).getWidth();
        int n = in.size();
        int[] y0 = new int[n], y1 = new int[n];
        for (int i = 0; i < n; i++) { y0[i] = 0; y1[i] = in.get(i).getHeight(); }

        if (smart && n > 1) {
            int[][][] sig = new int[n][][];
            for (int i = 0; i < n; i++) sig[i] = signature(in.get(i));
            for (int i = 1; i < n; i++) {
                int[][] a = sig[i - 1], b = sig[i];
                int header = sharedTop(a, b);
                int footer = sharedBottom(a, b);
                int aEnd = a.length - footer;
                int overlap = overlap(a, header, aEnd, b, header, b.length - footer);
                y1[i - 1] = Math.min(y1[i - 1], aEnd);
                y0[i] = Math.max(y0[i], header + overlap);
            }
        }

        int total = 0;
        for (int i = 0; i < n; i++) if (y1[i] > y0[i]) total += y1[i] - y0[i];
        Bitmap out = Bitmap.createBitmap(w, Math.max(1, total), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        int y = 0;
        for (int i = 0; i < n; i++) {
            if (y1[i] <= y0[i]) continue;
            int h = y1[i] - y0[i];
            c.drawBitmap(in.get(i), new Rect(0, y0[i], w, y1[i]), new Rect(0, y, w, y + h), null);
            y += h;
        }
        return out;
    }

    /** A few evenly spaced pixels from every row. */
    private static int[][] signature(Bitmap b) {
        int w = b.getWidth(), h = b.getHeight();
        int[][] s = new int[h][SAMPLES];
        int[] row = new int[w];
        for (int y = 0; y < h; y++) {
            b.getPixels(row, 0, w, 0, y, w, 1);
            for (int k = 0; k < SAMPLES; k++) s[y][k] = row[(int) ((k + 0.5f) * w / SAMPLES)];
        }
        return s;
    }

    /** Rows match when nearly all sampled pixels are within a small colour difference (allows JPEG noise). */
    private static boolean same(int[] a, int[] b) {
        int bad = 0;
        for (int k = 0; k < SAMPLES; k++) {
            int p = a[k], q = b[k];
            int dr = Math.abs(((p >> 16) & 255) - ((q >> 16) & 255));
            int dg = Math.abs(((p >> 8) & 255) - ((q >> 8) & 255));
            int db = Math.abs((p & 255) - (q & 255));
            if (dr + dg + db > 36 && ++bad > SAMPLES / 16) return false;
        }
        return true;
    }

    private static boolean plain(int[] r) {
        for (int k = 1; k < SAMPLES; k++) if (r[k] != r[0]) return false;
        return true;
    }

    /** Height of the identical band at the top. The status bar zone may differ (the clock changes). */
    private static int sharedTop(int[][] a, int[][] b) {
        int limit = (int) (Math.min(a.length, b.length) * 0.4);
        int guard = (int) (Math.min(a.length, b.length) * 0.06);
        int end = 0, misses = 0;
        for (int y = 0; y < limit; y++) {
            if (same(a[y], b[y])) { misses = 0; end = y + 1; }
            else if (++misses >= 3 && y >= guard) break;
        }
        return end;
    }

    private static int sharedBottom(int[][] a, int[][] b) {
        int limit = (int) (Math.min(a.length, b.length) * 0.35);
        int guard = (int) (Math.min(a.length, b.length) * 0.04);
        int end = 0, misses = 0;
        for (int k = 0; k < limit; k++) {
            if (same(a[a.length - 1 - k], b[b.length - 1 - k])) { misses = 0; end = k + 1; }
            else if (++misses >= 3 && k >= guard) break;
        }
        return end;
    }

    /**
     * Largest o so that the last o content rows of A equal the first o content rows of B.
     * Bands of plain background are ignored as evidence, so blank gaps can't cause a false match.
     */
    private static int overlap(int[][] a, int aStart, int aEnd, int[][] b, int bStart, int bEnd) {
        int lenA = aEnd - aStart, lenB = bEnd - bStart;
        int max = Math.min(lenA, lenB) - 1;
        int minO = 24;
        for (int o = max; o >= minO; o--) {
            int aFrom = aEnd - o;
            // Quick check on every 16th row before the full one.
            boolean ok = true;
            for (int k = 0; k < o && ok; k += 16) ok = same(a[aFrom + k], b[bStart + k]);
            if (!ok) continue;
            int miss = 0, detail = 0;
            for (int k = 0; k < o; k++) {
                if (!same(a[aFrom + k], b[bStart + k])) { if (++miss > o / 50) break; }
                else if (!plain(a[aFrom + k])) detail++;
            }
            if (miss <= o / 50 && detail >= Math.max(8, o / 10)) return o;
        }
        return 0;
    }

    /** Scales every picture to the same width (the first one's, capped so the result isn't enormous). */
    static List<Bitmap> sameWidth(List<Bitmap> in, int width) {
        ArrayList<Bitmap> out = new ArrayList<>();
        for (Bitmap b : in) {
            if (b.getWidth() == width) { out.add(b); continue; }
            int h = Math.max(1, Math.round((float) b.getHeight() * width / b.getWidth()));
            Bitmap s = Bitmap.createScaledBitmap(b, width, h, true);
            b.recycle();
            out.add(s);
        }
        return out;
    }
}
