package com.zag.loyalist;

import android.app.Activity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

import org.json.JSONObject;

/** The loyalty dial (Casual → Die-hard), the noise meter and the list of moment switches. */
final class LevelPanel {
    private LevelPanel() {}

    interface Changed { void changed(); }

    static void draw(Activity a, LinearLayout box, JSONObject o, Object[][] moments, String[] blurbs, Changed onChange) {
        box.removeAllViews();
        Ui.label(a, box, "How loyal are you?");
        LinearLayout seg = Ui.row(a);
        seg.setBackground(Ui.round(0xFFF6F1F2, 16, a, 0, 0));
        seg.setPadding(Ui.dp(a, 3), Ui.dp(a, 4), Ui.dp(a, 3), Ui.dp(a, 4));
        int cur = Store.levelIndex(o.optString("level", "fan"));
        boolean custom = Store.isCustom(moments, o);
        for (int i = 0; i < Store.LEVELS.length; i++) {
            final int li = i;
            Button b = Ui.pill(a, Store.LEVEL_NAMES[i], i == cur && !custom);
            if (!(i == cur && !custom)) b.setBackground(null);
            b.setTypeface(Ui.DISPLAY);
            b.setTextSize(15);
            b.setOnClickListener(v -> {
                try {
                    o.put("level", Store.LEVELS[li]);
                    o.put("m", Store.movesFor(moments, Store.LEVELS[li]));
                } catch (Exception ignored) {}
                onChange.changed();
                draw(a, box, o, moments, blurbs, onChange);
            });
            Ui.addEqual(a, seg, b, 44);
        }
        box.addView(seg);
        TextView blurb = Ui.text(a, box, custom ? "Your own mix of moments." : blurbs[cur], 14, Ui.GREY, false);
        blurb.setPadding(0, Ui.dp(a, 10), 0, Ui.dp(a, 10));
        JSONObject m = o.optJSONObject("m");
        Ui.meter(a, box, Store.weekly(moments, m));

        Ui.label(a, box, custom ? "Moments · customised" : "Moments");
        for (Object[] x : moments) {
            String key = (String) x[0];
            Switch sw = Ui.toggleRow(a, box, (String) x[1], (String) x[2], (String) x[3], m != null && m.optBoolean(key));
            sw.setOnCheckedChangeListener((v, checked) -> {
                try {
                    JSONObject mm = o.optJSONObject("m");
                    if (mm == null) { mm = new JSONObject(); o.put("m", mm); }
                    mm.put(key, checked);
                } catch (Exception ignored) {}
                onChange.changed();
                box.post(() -> draw(a, box, o, moments, blurbs, onChange));
            });
        }
    }
}
