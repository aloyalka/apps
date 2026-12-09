package com.zag.loyalist;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Home: live and upcoming games, the things you follow, and your quiet hours. */
public class MainActivity extends Activity {
    private LinearLayout col;
    private LinearLayout gamesBox;
    private TextView status;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        build();
        loadGames();
        App.refreshConfig(this);
    }

    private void build() {
        col = Ui.page(this, Ui.BG);
        LinearLayout p = Ui.padded(this, col, 20, 16);

        LinearLayout top = Ui.row(this);
        top.addView(Ui.logo(this, 34));
        TextView name = Ui.display(this, null, "Loyalist", 28, Ui.RED);
        name.setPadding(Ui.dp(this, 10), 0, 0, 0);
        top.addView(name);
        p.addView(top);
        status = Ui.text(this, p, App.pushStatus, 13, Ui.MUTED, false);
        status.setPadding(0, Ui.dp(this, 6), 0, 0);

        Ui.label(this, p, "Live & coming up");
        gamesBox = Ui.card(this, p);
        Ui.text(this, gamesBox, "Loading games…", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 8));

        Ui.label(this, p, "Your loyalties");
        JSONObject s = Store.settings(this);
        JSONArray f = s.optJSONArray("follows");
        LinearLayout list = Ui.card(this, p);
        for (String[] sp : Store.SPORTS) {
            String sport = sp[0];
            StringBuilder sum = new StringBuilder();
            for (String[] sec : Store.sections(sport)) {
                int n = 0;
                for (int i = 0; f != null && i < f.length(); i++) {
                    JSONObject o = f.optJSONObject(i);
                    if (o != null && SportActivity.sameSport(o, sport) && sec[0].equals(o.optString("type"))) n++;
                }
                if (n > 0) sum.append(sum.length() > 0 ? " · " : "").append(n).append(" ").append(n == 1 ? SportActivity.typeWord(sec[0]) : sec[1].toLowerCase());
            }
            if ("nba".equals(sport)) {
                JSONObject lg = s.optJSONObject("league");
                if (lg != null && lg.optBoolean("on")) sum.append(sum.length() > 0 ? " · " : "").append("all games");
            }
            String sub = sum.length() > 0 ? sum.toString() : (Store.isLive(sport) ? "Tap to add teams and players" : "Preview · tap to explore");
            followRow(this, list, sp[2], sp[1], sub, Store.isLive(sport) ? null : "Soon",
                    v -> startActivity(new Intent(this, SportActivity.class).putExtra("sport", sport)));
        }

        Ui.label(this, p, "While you sleep");
        LinearLayout q = Ui.card(this, p);
        JSONObject quiet = s.optJSONObject("quiet");
        String qs = quiet != null && quiet.optBoolean("on") ? "Quiet " + quiet.optString("start") + " – " + quiet.optString("end") + ". Only big moments wake you." : "Off: alerts can arrive any time.";
        followRow(this, q, "Zz", "Quiet hours", qs, null, v -> startActivity(new Intent(this, QuietActivity.class)));

        Button test = Ui.button(this, p, "Send me a test alert", false);
        test.setOnClickListener(v -> {
            test.setEnabled(false);
            Store.sync(this);
            JSONObject body = new JSONObject();
            try { body.put("id", Store.deviceId(this)); } catch (Exception ignored) {}
            v.postDelayed(() -> Api.post("/api/test", body, (r, err) -> {
                test.setEnabled(true);
                boolean ok = r != null && r.optBoolean("ok");
                Toast.makeText(this, ok ? "Sent! It should pop up in a moment." : "Couldn't send: " + (err != null ? err : r.optString("error")), Toast.LENGTH_LONG).show();
            }), 1200);
        });
        Ui.gap(this, p, 24);
    }

    static void followRow(Activity a, LinearLayout parent, String ini, String title, String sub, String level, View.OnClickListener click) {
        LinearLayout r = Ui.row(a);
        r.setPadding(0, Ui.dp(a, 10), 0, Ui.dp(a, 10));
        TextView b = Ui.badge(a, ini, true, 40);
        b.setBackground(Ui.round(Ui.TINT, 20, a, 0, 0));
        b.setTextSize(13);
        r.addView(b);
        LinearLayout t = new LinearLayout(a);
        t.setOrientation(LinearLayout.VERTICAL);
        t.setPadding(Ui.dp(a, 12), 0, Ui.dp(a, 8), 0);
        Ui.text(a, t, title, 15, Ui.INK, true);
        Ui.text(a, t, sub, 12, Ui.MUTED, false);
        r.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
        if (level != null) {
            TextView l = Ui.text(a, null, level.toUpperCase(), 11, "Die-hard".equals(level) ? 0xFFFFFFFF : Ui.DEEP, true);
            l.setBackground(Ui.round("Die-hard".equals(level) ? Ui.RED : Ui.TINT, 8, a, 0, 0));
            l.setPadding(Ui.dp(a, 8), Ui.dp(a, 4), Ui.dp(a, 8), Ui.dp(a, 4));
            r.addView(l);
        }
        r.setOnClickListener(click);
        r.setClickable(true);
        r.setMinimumHeight(Ui.dp(a, 56));
        parent.addView(r);
    }

    static String initials(String name) {
        StringBuilder sb = new StringBuilder();
        for (String w : name.trim().split("\\s+")) if (!w.isEmpty() && sb.length() < 3) sb.append(Character.toUpperCase(w.charAt(0)));
        return sb.toString();
    }

    private void loadGames() {
        Api.get("/api/games", (r, err) -> {
            if (status != null) status.setText(App.pushStatus);
            if (gamesBox == null) return;
            gamesBox.removeAllViews();
            JSONArray gs = r == null ? null : r.optJSONArray("games");
            if (gs == null) {
                Ui.text(this, gamesBox, err != null ? "Can't reach the Loyalist server right now." : "No games found.", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 8));
                return;
            }
            Set<Integer> mine = new HashSet<>();
            JSONArray f = Store.settings(this).optJSONArray("follows");
            for (int i = 0; f != null && i < f.length(); i++) {
                JSONObject o = f.optJSONObject(i);
                if (o == null || !SportActivity.sameSport(o, "nba")) continue;
                mine.add(o.optInt("player".equals(o.optString("type")) ? "team" : "id"));
            }
            SimpleDateFormat fmt = new SimpleDateFormat("EEE h:mm a", Locale.getDefault());
            int shown = 0;
            long now = System.currentTimeMillis();
            for (int i = 0; i < gs.length() && shown < 12; i++) {
                JSONObject g = gs.optJSONObject(i);
                int st = g.optInt("status");
                if (st == 3 && g.optLong("start_ts") < now - 4 * 3600_000L) continue;
                boolean follow = mine.contains(g.optInt("home_id")) || mine.contains(g.optInt("away_id"));
                String teams = g.optString("away_name") + " @ " + g.optString("home_name");
                String when;
                if (st == 2) when = "LIVE  " + g.optInt("away_pts") + "–" + g.optInt("home_pts") + " · " + period(g.optInt("period")) + " " + g.optString("clock", "");
                else if (st == 3) when = "Final  " + g.optInt("away_pts") + "–" + g.optInt("home_pts");
                else when = fmt.format(new Date(g.optLong("start_ts")));
                LinearLayout row = Ui.row(this);
                row.setPadding(0, Ui.dp(this, 9), 0, Ui.dp(this, 9));
                LinearLayout t = new LinearLayout(this);
                t.setOrientation(LinearLayout.VERTICAL);
                Ui.text(this, t, teams, 14, Ui.INK, true);
                if (follow) Ui.text(this, t, "You follow this game", 12, Ui.DEEP, true);
                row.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
                TextView w = Ui.text(this, null, when, 13, st == 2 ? Ui.RED : Ui.GREY, st == 2);
                w.setGravity(Gravity.END);
                row.addView(w);
                gamesBox.addView(row);
                shown++;
            }
            if (shown == 0) Ui.text(this, gamesBox, "No NBA games in the next day and a half.", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 8), 0, Ui.dp(this, 8));
        });
    }

    static String period(int p) { return p <= 4 ? "Q" + p : p == 5 ? "OT" : (p - 4) + "OT"; }
}
