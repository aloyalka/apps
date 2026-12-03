package com.zag.trimshot;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/** All settings, plus a little bookkeeping (which screenshots were already handled). */
final class Prefs {
    private Prefs() {}

    static SharedPreferences p(Context c) {
        return c.getSharedPreferences("trimshot", Context.MODE_PRIVATE);
    }

    static boolean enabled(Context c) { return p(c).getBoolean("enabled", true); }
    static void setEnabled(Context c, boolean v) { p(c).edit().putBoolean("enabled", v).apply(); }

    static boolean cropTop(Context c) { return p(c).getBoolean("crop_top", true); }
    static boolean cropBottom(Context c) { return p(c).getBoolean("crop_bottom", true); }
    static boolean landscape(Context c) { return p(c).getBoolean("landscape", false); }
    static boolean trashOriginal(Context c) { return p(c).getBoolean("trash_original", true); }
    static int topAdjust(Context c) { return p(c).getInt("top_adjust", 0); }
    static int bottomAdjust(Context c) { return p(c).getInt("bottom_adjust", 0); }

    static void put(Context c, String key, boolean v) { p(c).edit().putBoolean(key, v).apply(); }
    static void put(Context c, String key, int v) { p(c).edit().putInt(key, v).apply(); }

    // ---- screenshots already looked at (so each is handled once) ----

    static synchronized boolean claim(Context c, long id) {
        String s = p(c).getString("seen", "");
        LinkedHashSet<String> set = new LinkedHashSet<>();
        for (String x : s.split(",")) if (!x.isEmpty()) set.add(x);
        if (!set.add(Long.toString(id))) return false;
        ArrayList<String> list = new ArrayList<>(set);
        if (list.size() > 300) list = new ArrayList<>(list.subList(list.size() - 300, list.size()));
        p(c).edit().putString("seen", String.join(",", list)).commit();
        return true;
    }

    // ---- originals still waiting to go to the trash (Android 11, or no Media management) ----

    static synchronized List<String> pending(Context c) {
        ArrayList<String> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(p(c).getString("pending", "[]"));
            for (int i = 0; i < a.length(); i++) out.add(a.getString(i));
        } catch (Exception ignored) {}
        return out;
    }

    static synchronized void setPending(Context c, List<String> uris) {
        JSONArray a = new JSONArray();
        for (String u : uris) a.put(u);
        p(c).edit().putString("pending", a.toString()).commit();
    }

    static synchronized void addPending(Context c, String uri) {
        List<String> l = pending(c);
        if (!l.contains(uri)) l.add(uri);
        setPending(c, l);
    }

    static synchronized void removePending(Context c, String uri) {
        List<String> l = pending(c);
        if (l.remove(uri)) setPending(c, l);
    }
}
