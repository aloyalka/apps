package com.zag.loyalist;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

/** "Who do you love?" Search NBA teams and players and pick one to follow. */
public class PickActivity extends Activity {
    private JSONObject catalog;
    private boolean players = false;
    private String sport = "nba";
    private String type = "team";
    private LinearLayout results;
    private EditText search;
    private Button tabTeams, tabPlayers;
    private LinearLayout tabs;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        sport = getIntent().getStringExtra("sport") == null ? "nba" : getIntent().getStringExtra("sport");
        type = getIntent().getStringExtra("type") == null ? "team" : getIntent().getStringExtra("type");
        players = "player".equals(type);
        LinearLayout col = Ui.page(this, 0xFFFFFFFF);
        Ui.header(this, col, "Who do you love?", Store.sportName(sport) + " · pick a " + SportActivity.typeWord(type)
                + (Store.isLive(sport) ? "" : " (preview)"));
        LinearLayout p = Ui.padded(this, col, 20, 14);

        search = new EditText(this);
        search.setHint("Search " + SportActivity.typeWord(type) + "s");
        search.setSingleLine(true);
        search.setTextSize(16);
        search.setBackground(Ui.round(0xFFF6F3F3, 14, this, 1, 0xFFECE4E5));
        search.setPadding(Ui.dp(this, 14), 0, Ui.dp(this, 14), 0);
        p.addView(search, new LinearLayout.LayoutParams(-1, Ui.dp(this, 50)));
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) {}
            public void afterTextChanged(Editable e) { render(); }
        });

        tabs = Ui.row(this);
        tabs.setPadding(0, Ui.dp(this, 12), 0, Ui.dp(this, 4));
        p.addView(tabs);
        if (Store.isLive(sport)) drawTabs();

        results = new LinearLayout(this);
        results.setOrientation(LinearLayout.VERTICAL);
        p.addView(results);

        if (!Store.isLive(sport)) {
            try {
                JSONObject cat = new JSONObject();
                JSONArray arr = new JSONArray();
                for (String[] x : Store.previewCatalog(sport, type)) arr.put(new JSONObject().put("id", x[0]).put("name", x[1]).put("sub", x[2]));
                cat.put(players ? "players" : "teams", arr);
                catalog = cat;
            } catch (Exception ignored) {}
            render();
            return;
        }
        String cached = Store.get(this, "catalog");
        if (cached != null) { try { catalog = new JSONObject(cached); } catch (Exception ignored) {} }
        render();
        Api.get("/api/catalog", (r, err) -> {
            if (r != null && r.optJSONArray("teams") != null && r.optJSONArray("teams").length() > 0) {
                catalog = r;
                Store.put(this, "catalog", r.toString());
                render();
            } else if (catalog == null) {
                results.removeAllViews();
                Ui.text(this, results, "Can't load teams yet. Check your connection and try again.", 14, Ui.MUTED, false);
            }
        });
    }

    private void drawTabs() {
        tabs.removeAllViews();
        tabTeams = Ui.pill(this, "Teams", !players);
        tabPlayers = Ui.pill(this, "Players", players);
        tabTeams.setOnClickListener(v -> { players = false; type = "team"; drawTabs(); render(); });
        tabPlayers.setOnClickListener(v -> { players = true; type = "player"; drawTabs(); render(); });
        Ui.addEqual(this, tabs, tabTeams, 44);
        Ui.addEqual(this, tabs, tabPlayers, 44);
    }

    private void render() {
        if (catalog == null) {
            results.removeAllViews();
            Ui.text(this, results, "Loading…", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 12), 0, 0);
            return;
        }
        results.removeAllViews();
        String q = search.getText().toString().trim().toLowerCase();
        JSONArray list = catalog.optJSONArray(players ? "players" : "teams");
        JSONArray follows = Store.settings(this).optJSONArray("follows");
        int shown = 0;
        for (int i = 0; list != null && i < list.length() && shown < 60; i++) {
            JSONObject o = list.optJSONObject(i);
            String name = o.optString("name");
            String extra = o.optString("sub", "") + " " + (players ? o.optString("teamName", "") : o.optString("nickname", "") + " " + o.optString("code", ""));
            if (!q.isEmpty() && !(name.toLowerCase().contains(q) || extra.toLowerCase().contains(q))) continue;
            if (players && q.isEmpty() && shown >= 40) break;
            int existing = indexOf(follows, sport, type, o.optString("id"));
            LinearLayout r = Ui.row(this);
            r.setPadding(0, Ui.dp(this, 10), 0, Ui.dp(this, 10));
            r.setMinimumHeight(Ui.dp(this, 56));
            TextView b = Ui.badge(this, players || !Store.isLive(sport) ? MainActivity.initials(name) : o.optString("code"), existing >= 0, 42);
            b.setBackground(Ui.round(existing >= 0 ? Ui.RED : 0xFFF1ECEC, 21, this, 0, 0));
            b.setTextColor(existing >= 0 ? 0xFFFFFFFF : Ui.GREY);
            r.addView(b);
            LinearLayout t = new LinearLayout(this);
            t.setOrientation(LinearLayout.VERTICAL);
            t.setPadding(Ui.dp(this, 12), 0, 0, 0);
            TextView nm = Ui.text(this, t, name, 15, Ui.INK, true);
            if (o.optInt("pop") > 0) {
                android.text.SpannableString sp = new android.text.SpannableString("★  " + name);
                sp.setSpan(new android.text.style.ForegroundColorSpan(Ui.RED), 0, 1, 0);
                nm.setText(sp);
            }
            String sub = !Store.isLive(sport) ? o.optString("sub") : players ? o.optString("teamName", "NBA") : "NBA";
            Ui.text(this, t, sub + (existing >= 0 ? " · following" : ""), 12, existing >= 0 ? Ui.DEEP : Ui.MUTED, existing >= 0);
            r.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
            r.setOnClickListener(v -> pick(o));
            results.addView(r);
            Ui.divider(this, results);
            shown++;
        }
        if (shown == 0) Ui.text(this, results, players && (list == null || list.length() == 0) ? "Player list isn't loaded on the server yet." : "No matches.", 14, Ui.MUTED, false).setPadding(0, Ui.dp(this, 12), 0, 0);
    }

    static int indexOf(JSONArray follows, String sport, String type, String id) {
        for (int i = 0; follows != null && i < follows.length(); i++) {
            JSONObject f = follows.optJSONObject(i);
            if (f != null && SportActivity.sameSport(f, sport) && type.equals(f.optString("type")) && id.equals(f.optString("id"))) return i;
        }
        return -1;
    }

    private void pick(JSONObject o) {
        try {
            JSONObject s = Store.settings(this);
            JSONArray follows = s.optJSONArray("follows");
            if (follows == null) { follows = new JSONArray(); s.put("follows", follows); }
            int idx = indexOf(follows, sport, type, o.optString("id"));
            if (idx < 0) {
                JSONObject f = new JSONObject();
                f.put("sport", sport);
                f.put("type", type);
                if (Store.isLive(sport)) f.put("id", o.optInt("id")); else f.put("id", o.optString("id"));
                f.put("name", o.optString("name"));
                f.put("level", "fan");
                f.put("m", Store.movesFor(Store.momentsFor(sport, type), "fan"));
                f.put("remind", 15);
                if (!Store.isLive(sport)) {
                    f.put("sub", o.optString("sub"));
                } else if (players) {
                    f.put("team", o.optInt("team"));
                    f.put("teamName", o.optString("teamName"));
                } else {
                    f.put("short", o.optString("nickname"));
                    f.put("close", "tight");
                }
                follows.put(f);
                idx = follows.length() - 1;
                Store.save(this, s);
            }
            startActivity(new Intent(this, FollowActivity.class).putExtra("index", idx));
            finish();
        } catch (Exception ignored) {
        }
    }
}
