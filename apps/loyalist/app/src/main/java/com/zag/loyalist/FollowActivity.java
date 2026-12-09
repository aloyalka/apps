package com.zag.loyalist;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** Settings for one team or player you follow. */
public class FollowActivity extends Activity {
    private JSONObject settings;
    private JSONObject f;
    private int index;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        index = getIntent().getIntExtra("index", -1);
        settings = Store.settings(this);
        JSONArray follows = settings.optJSONArray("follows");
        f = follows == null ? null : follows.optJSONObject(index);
        if (f == null) { finish(); return; }
        String type = f.optString("type");
        String sport = f.optString("sport", "nba");
        boolean live = Store.isLive(sport);
        boolean nbaTeam = live && "team".equals(type);

        LinearLayout col = Ui.page(this, 0xFFFFFFFF);
        String sub = live ? ("player".equals(type) ? "NBA · " + f.optString("teamName", "") : "NBA team")
                : Store.sportName(sport) + " · " + SportActivity.typeWord(type) + " · preview";
        Ui.header(this, col, f.optString("name"), sub);
        LinearLayout p = Ui.padded(this, col, 20, 4);
        if (!live) {
            TextView note = Ui.text(this, p, "Live alerts for " + Store.sportName(sport).toLowerCase() + " are coming soon. Your choices are saved for when they start.", 13, Ui.DEEP, false);
            note.setBackground(Ui.round(Ui.TINT, 12, this, 0, 0));
            note.setPadding(Ui.dp(this, 14), Ui.dp(this, 10), Ui.dp(this, 14), Ui.dp(this, 10));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = Ui.dp(this, 14);
            note.setLayoutParams(lp);
        }

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        p.addView(panel);
        LevelPanel.draw(this, panel, f, Store.momentsFor(sport, type), Store.blurbs(sport, type), this::save);

        Ui.label(this, p, live ? "Reminder before tip-off" : "Reminder before it starts");
        Ui.text(this, p, "Separate from the alert when it starts. Choose Off if you don't want one.", 13, Ui.GREY, false);
        LinearLayout chips = Ui.row(this);
        p.addView(chips);
        drawRemind(chips);

        if (nbaTeam) {
            Ui.label(this, p, "How close is close?");
            Ui.text(this, p, "Pick a feel. We'll do the maths.", 13, Ui.GREY, false);
            LinearLayout closeBox = new LinearLayout(this);
            closeBox.setOrientation(LinearLayout.VERTICAL);
            p.addView(closeBox);
            drawClose(closeBox);
        }

        Ui.gap(this, p, 16);
        Button remove = Ui.button(this, p, "Stop following", false);
        remove.setOnClickListener(v -> new AlertDialog.Builder(this)
                .setMessage("Stop following " + f.optString("name") + "?")
                .setPositiveButton("Stop following", (d, w) -> {
                    JSONArray old = settings.optJSONArray("follows");
                    JSONArray now = new JSONArray();
                    for (int i = 0; old != null && i < old.length(); i++) if (i != index) now.put(old.optJSONObject(i));
                    try { settings.put("follows", now); } catch (Exception ignored) {}
                    Store.save(this, settings);
                    finish();
                })
                .setNegativeButton("Cancel", null).show());
        Ui.gap(this, p, 24);
    }

    private void save() { Store.save(this, settings); }

    private void drawRemind(LinearLayout chips) {
        chips.removeAllViews();
        int cur = f.optInt("remind", 15);
        int[] opts = {0, 5, 15, 30, 60};
        for (int m : opts) {
            Button b = Ui.pill(this, m == 0 ? "Off" : m == 60 ? "1 hr" : m + " min", m == cur);
            b.setOnClickListener(v -> {
                try { f.put("remind", m); } catch (Exception ignored) {}
                save();
                drawRemind(chips);
            });
            Ui.addEqual(this, chips, b, 44);
        }
    }

    private void drawClose(LinearLayout box) {
        box.removeAllViews();
        String cur = f.optString("close", "tight");
        String[][] opts = {
                {"nailbiter", "Nail-biter", "Within 3 pts, final 2 min", "1 in 6 games"},
                {"tight", "Tight", "Within 5 pts, final 3 min", "1 in 3 games"},
                {"competitive", "Competitive", "Within 8 pts, final 5 min", "1 in 2 games"},
        };
        for (String[] o : opts) {
            boolean sel = o[0].equals(cur);
            LinearLayout r = Ui.row(this);
            r.setBackground(Ui.round(sel ? Ui.TINT : 0xFFFFFFFF, 14, this, sel ? 2 : 1, sel ? Ui.RED : 0xFFE8E0E1));
            r.setPadding(Ui.dp(this, 14), Ui.dp(this, 10), Ui.dp(this, 14), Ui.dp(this, 10));
            LinearLayout t = new LinearLayout(this);
            t.setOrientation(LinearLayout.VERTICAL);
            Ui.display(this, t, o[1], 19, sel ? Ui.RED : Ui.INK);
            Ui.text(this, t, o[2], 12, Ui.GREY, false);
            r.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
            TextView fr = Ui.text(this, null, o[3], 12, sel ? Ui.DEEP : Ui.MUTED, true);
            r.addView(fr);
            r.setOnClickListener(v -> {
                try { f.put("close", o[0]); } catch (Exception ignored) {}
                save();
                drawClose(box);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = Ui.dp(this, 8);
            box.addView(r, lp);
        }
    }
}
