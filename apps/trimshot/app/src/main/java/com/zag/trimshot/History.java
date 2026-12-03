package com.zag.trimshot;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/** The list of recent auto-trims, kept for 30 days so each one can be restored. */
final class History {
    private History() {}

    static final long KEEP_MS = 30L * 24 * 60 * 60 * 1000;

    static final String TRASHED = "trashed";   // original is in the system trash
    static final String PENDING = "pending";   // original still in the gallery, waiting for a trash OK
    static final String KEPT = "kept";         // original left alone (setting off, or it couldn't be removed)
    static final String DELETED = "deleted";   // Android 10 and older: original deleted, copy kept in the app
    static final String RESTORED = "restored"; // user put the full screenshot back

    static final class Rec {
        long id;            // = the original's media id
        String orig;        // content uri of the original screenshot
        String trimmed;     // content uri of the trimmed copy
        String name;        // original file name
        String relPath;     // folder of the original (Android 10+), e.g. "DCIM/Screenshots/"
        String legacyPath;  // full file path of the original (Android 9 and older)
        String backup;      // app-private copy of the original (Android 10 and older)
        String mime;
        long time;
        int top, bottom;
        String state;

        JSONObject json() throws Exception {
            JSONObject o = new JSONObject();
            o.put("id", id); o.put("orig", orig); o.put("trimmed", trimmed); o.put("name", name);
            o.put("rel", relPath); o.put("legacy", legacyPath); o.put("backup", backup); o.put("mime", mime);
            o.put("time", time); o.put("top", top); o.put("bottom", bottom); o.put("state", state);
            return o;
        }

        static Rec from(JSONObject o) {
            Rec r = new Rec();
            r.id = o.optLong("id"); r.orig = o.optString("orig", null); r.trimmed = o.optString("trimmed", null);
            r.name = o.optString("name", ""); r.relPath = o.optString("rel", null);
            r.legacyPath = o.optString("legacy", null); r.backup = o.optString("backup", null);
            r.mime = o.optString("mime", "image/png"); r.time = o.optLong("time");
            r.top = o.optInt("top"); r.bottom = o.optInt("bottom"); r.state = o.optString("state", KEPT);
            return r;
        }
    }

    static synchronized List<Rec> all(Context c) {
        ArrayList<Rec> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(Prefs.p(c).getString("history", "[]"));
            for (int i = 0; i < a.length(); i++) out.add(Rec.from(a.getJSONObject(i)));
        } catch (Exception ignored) {}
        return out;
    }

    private static synchronized void save(Context c, List<Rec> list) {
        JSONArray a = new JSONArray();
        try { for (Rec r : list) a.put(r.json()); } catch (Exception ignored) {}
        Prefs.p(c).edit().putString("history", a.toString()).commit();
    }

    static synchronized void add(Context c, Rec r) {
        List<Rec> l = all(c);
        l.add(0, r);
        save(c, l);
    }

    static synchronized Rec get(Context c, long id) {
        for (Rec r : all(c)) if (r.id == id) return r;
        return null;
    }

    static synchronized Rec byOrig(Context c, String uri) {
        for (Rec r : all(c)) if (uri.equals(r.orig)) return r;
        return null;
    }

    static synchronized boolean wasRestored(Context c, String name) {
        if (name == null) return false;
        for (Rec r : all(c)) if (RESTORED.equals(r.state) && name.equals(r.name)) return true;
        return false;
    }

    static synchronized void setState(Context c, long id, String state) {
        List<Rec> l = all(c);
        for (Rec r : l) if (r.id == id) r.state = state;
        save(c, l);
    }

    /** Drops entries older than 30 days (the system trash empties itself on the same schedule). */
    static synchronized void prune(Context c) {
        List<Rec> l = all(c);
        long cutoff = System.currentTimeMillis() - KEEP_MS;
        ArrayList<Rec> keep = new ArrayList<>();
        for (Rec r : l) {
            if (r.time >= cutoff && keep.size() < 200) keep.add(r);
            else if (r.backup != null) new File(r.backup).delete();
        }
        if (keep.size() != l.size()) save(c, keep);
        // Stray backups that no entry points to any more.
        File dir = new File(c.getFilesDir(), "originals");
        File[] files = dir.listFiles();
        if (files != null) for (File f : files) if (f.lastModified() < cutoff) f.delete();
    }
}
