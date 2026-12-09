package com.zag.loyalist;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** One sport: its teams, players and tournaments you follow, plus "All games" for the NBA. */
public class SportActivity extends Activity {
    private String sport;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        sport = getIntent().getStringExtra("sport");
        if (sport == null) sport = "nba";
    }

    @Override
    protected void onResume() {
        super.onResume();
        build();
    }

    static boolean sameSport(JSONObject f, String sport) {
        String s = f.optString("sport", "nba");
        return s.equals(sport);
    }

    static String typeWord(String type) {
        return "team".equals(type) ? "team" : "player".equals(type) ? "player" : "tournament";
    }

    private void build() {
        LinearLayout col = Ui.page(this, Ui.BG);
        boolean live = Store.isLive(sport);
        Ui.header(this, col, Store.sportName(sport), live ? "NBA" : "Preview · live alerts coming soon");
        LinearLayout p = Ui.padded(this, col, 20, 4);
        if (!live) {
            TextView note = Ui.text(this, p, "Set this up now to see how it works. Alerts for " + Store.sportName(sport).toLowerCase()
                    + " start once its live data is connected.", 13, Ui.DEEP, false);
            note.setBackground(Ui.round(Ui.TINT, 12, this, 0, 0));
            note.setPadding(Ui.dp(this, 14), Ui.dp(this, 10), Ui.dp(this, 14), Ui.dp(this, 10));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
            lp.topMargin = Ui.dp(this, 14);
            note.setLayoutParams(lp);
        }

        JSONObject s = Store.settings(this);
        JSONArray follows = s.optJSONArray("follows");
        for (String[] sec : Store.sections(sport)) {
            String type = sec[0];
            Ui.label(this, p, sec[1]);
            LinearLayout card = Ui.card(this, p);
            int count = 0;
            for (int i = 0; follows != null && i < follows.length(); i++) {
                JSONObject f = follows.optJSONObject(i);
                if (f == null || !sameSport(f, sport) || !type.equals(f.optString("type"))) continue;
                Object[][] ms = Store.momentsFor(sport, type);
                String lvl = Store.isCustom(ms, f) ? "Custom" : Store.LEVEL_NAMES[Store.levelIndex(f.optString("level"))];
                String sub = (f.optString("teamName", f.optString("sub", "")).isEmpty() ? "" : f.optString("teamName", f.optString("sub", "")) + " · ")
                        + Store.rateText(Store.weekly(ms, f.optJSONObject("m")));
                final int idx = i;
                MainActivity.followRow(this, card, MainActivity.initials(f.optString("name")), f.optString("name"), sub, lvl,
                        v -> startActivity(new Intent(this, FollowActivity.class).putExtra("index", idx)));
                count++;
            }
            if (count == 0) Ui.text(this, card, "None yet.", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 10));
            Button add = Ui.button(this, p, "+  Add a " + typeWord(type), false);
            add.setOnClickListener(v -> startActivity(new Intent(this, PickActivity.class).putExtra("sport", sport).putExtra("type", type)));
        }

        if ("nba".equals(sport)) {
            Ui.label(this, p, "All games");
            LinearLayout card = Ui.card(this, p);
            JSONObject lg = s.optJSONObject("league");
            boolean on = lg != null && lg.optBoolean("on");
            String lvl = !on ? "Off" : Store.isCustom(Store.LEAGUE_MOMENTS, lg) ? "Custom" : Store.LEVEL_NAMES[Store.levelIndex(lg.optString("level"))];
            MainActivity.followRow(this, card, "ALL", "NBA · All games",
                    on ? Store.rateText(Store.weekly(Store.LEAGUE_MOMENTS, lg.optJSONObject("m"))) : "Close games anywhere in the league", lvl,
                    v -> startActivity(new Intent(this, LeagueActivity.class)));
        }
        Ui.gap(this, p, 24);
    }
}
