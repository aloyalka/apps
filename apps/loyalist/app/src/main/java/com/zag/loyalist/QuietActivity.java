package com.zag.loyalist;

import android.app.Activity;
import android.app.TimePickerDialog;
import android.os.Bundle;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.Switch;

import org.json.JSONArray;
import org.json.JSONObject;

/** Quiet hours: which moments may wake you, and when. Everything else waits for a morning catch-up. */
public class QuietActivity extends Activity {
    private JSONObject settings;
    private JSONObject q;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        settings = Store.settings(this);
        q = settings.optJSONObject("quiet");
        try {
            if (q == null) {
                q = new JSONObject();
                q.put("on", false);
                q.put("start", "23:00");
                q.put("end", "07:00");
                q.put("allow", new JSONArray());
                settings.put("quiet", q);
            }
        } catch (Exception ignored) {}

        LinearLayout col = Ui.page(this, 0xFFFFFFFF);
        Ui.header(this, col, "While you sleep", "NBA games in India land at night and early morning.");
        LinearLayout p = Ui.padded(this, col, 20, 8);

        Switch sw = Ui.toggleRow(this, p, "Zz", "Quiet hours", "Hold alerts and send one catch-up when you wake", q.optBoolean("on"));
        sw.setOnCheckedChangeListener((v, c) -> { put("on", c); });

        Ui.label(this, p, "From – to");
        LinearLayout times = Ui.row(this);
        p.addView(times);
        Button start = Ui.pill(this, "From " + q.optString("start"), false);
        Button end = Ui.pill(this, "To " + q.optString("end"), false);
        start.setOnClickListener(v -> pickTime("start", start, "From "));
        end.setOnClickListener(v -> pickTime("end", end, "To "));
        Ui.addEqual(this, times, start, 48);
        Ui.addEqual(this, times, end, 48);

        Ui.label(this, p, "Wake me only for");
        JSONArray allow = q.optJSONArray("allow");
        for (String[] a : Store.QUIET_ALLOW) {
            CheckBox cb = new CheckBox(this);
            cb.setText(a[1]);
            cb.setTextSize(16);
            cb.setTextColor(Ui.INK);
            cb.setButtonTintList(android.content.res.ColorStateList.valueOf(Ui.RED));
            cb.setMinHeight(Ui.dp(this, 48));
            cb.setChecked(contains(allow, a[0]));
            cb.setOnCheckedChangeListener((v, c) -> {
                JSONArray cur = q.optJSONArray("allow");
                JSONArray next = new JSONArray();
                for (int i = 0; cur != null && i < cur.length(); i++) if (!a[0].equals(cur.optString(i))) next.put(cur.optString(i));
                if (c) next.put(a[0]);
                put("allow", next);
            });
            p.addView(cb);
        }
        Ui.text(this, p, "Everything else waits, and arrives as one \"While you slept\" message when quiet hours end.", 13, Ui.MUTED, false).setPadding(0, Ui.dp(this, 12), 0, 0);
        Ui.gap(this, p, 24);
    }

    private static boolean contains(JSONArray a, String s) {
        for (int i = 0; a != null && i < a.length(); i++) if (s.equals(a.optString(i))) return true;
        return false;
    }

    private void put(String k, Object v) {
        try { q.put(k, v); } catch (Exception ignored) {}
        Store.save(this, settings);
    }

    private void pickTime(String key, Button btn, String prefix) {
        String[] hm = q.optString(key, "23:00").split(":");
        new TimePickerDialog(this, (view, h, m) -> {
            String t = String.format(java.util.Locale.US, "%02d:%02d", h, m);
            put(key, t);
            btn.setText(prefix + t);
        }, Integer.parseInt(hm[0]), Integer.parseInt(hm[1]), true).show();
    }
}
