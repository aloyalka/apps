package com.zag.loyalist;

import android.app.Activity;
import android.os.Bundle;
import android.widget.LinearLayout;
import android.widget.Switch;

import org.json.JSONObject;

/** "NBA · All games": alerts for any game worth watching, whoever is playing. */
public class LeagueActivity extends Activity {
    private JSONObject settings;
    private JSONObject lg;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        settings = Store.settings(this);
        lg = settings.optJSONObject("league");
        try {
            if (lg == null) {
                lg = new JSONObject();
                lg.put("on", false);
                lg.put("level", "casual");
                lg.put("m", Store.movesFor(Store.LEAGUE_MOMENTS, "casual"));
                settings.put("league", lg);
            }
        } catch (Exception ignored) {}

        LinearLayout col = Ui.page(this, 0xFFFFFFFF);
        Ui.header(this, col, "NBA · All games", "For nights you don't care who wins, only that it's worth watching.");
        LinearLayout p = Ui.padded(this, col, 20, 8);
        Switch master = Ui.toggleRow(this, p, null, "Alerts for all NBA games", "Turn off to only hear about who you follow", lg.optBoolean("on"));
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        p.addView(panel);
        panel.setAlpha(lg.optBoolean("on") ? 1f : 0.4f);
        master.setOnCheckedChangeListener((v, c) -> {
            try { lg.put("on", c); } catch (Exception ignored) {}
            panel.setAlpha(c ? 1f : 0.4f);
            Store.save(this, settings);
        });
        LevelPanel.draw(this, panel, lg, Store.LEAGUE_MOMENTS, Store.blurbs("nba", "league"), () -> Store.save(this, settings));
        Ui.gap(this, p, 24);
    }
}
