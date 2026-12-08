package com.zag.loyalist;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.TimeZone;
import java.util.UUID;

/** Everything the app remembers: device id, Firebase token, and the user's alert settings. */
public final class Store {
    private Store() {}

    public static final String[] LEVELS = {"casual", "fan", "loyalist", "diehard"};
    public static final String[] LEVEL_NAMES = {"Casual", "Fan", "Loyalist", "Die-hard"};

    /** key, badge, name, description, levels it is on in, alerts per week. */
    public static final Object[][] PLAYER_MOMENTS = {
            {"tip", "GO", "Tip-off", "When his team's game is about to start", "fan loyalist diehard", 3.5},
            {"heat", "20", "Heating Up", "20+ points by half-time", "loyalist diehard", 1.2},
            {"burn", "30", "On a Burner", "30+ points, game still on", "fan loyalist diehard", 0.8},
            {"scorch", "40", "Scorcher", "40+ points", "casual fan loyalist diehard", 0.2},
            {"hist", "50", "Historic", "50+ points", "casual fan loyalist diehard", 0.05},
            {"splash", "3PT", "Splash Zone", "6+ threes and still firing", "loyalist diehard", 0.6},
            {"checkin", "Q", "Quarter Check-ins", "His line at every break", "diehard", 10.0},
    };
    public static final Object[][] TEAM_MOMENTS = {
            {"tip", "GO", "Tip-off reminder", "Before every game", "fan loyalist diehard", 3.5},
            {"close", "!", "Tight finish", "When it's close late (set below)", "fan loyalist diehard", 1.2},
            {"ot", "OT", "Overtime", "Tied at the end of the 4th", "casual fan loyalist diehard", 0.2},
            {"comeback", "CB", "Comeback", "Were down 15+, now within 5", "loyalist diehard", 0.3},
            {"final", "F", "Final score", "The result when it ends", "diehard", 3.5},
    };
    public static final Object[][] LEAGUE_MOMENTS = {
            {"ot", "OT", "Overtime", "Any game tied after the 4th · ~2 a week", "casual fan loyalist diehard", 2.0},
            {"historic", "50", "Historic Night", "Someone scores 50 · needs the Pro data plan", "casual fan loyalist diehard", 0.3},
            {"upset", "UP", "Upset Alert", "A bottom-5 team leads a top-5 team late · ~1 a week", "fan loyalist diehard", 1.0},
            {"buzzer", "3s", "Buzzer-Beater Territory", "Within 3 pts, final 30 sec · ~4 a week", "fan loyalist diehard", 4.0},
            {"comeback", "CB", "Comeback", "A 20-point lead is gone · ~1 a week", "loyalist diehard", 1.0},
            {"clutch", "5", "Clutch Time", "Within 5 pts, final 3 min · ~2 a night", "diehard", 14.0},
    };
    public static final String[][] LEVEL_BLURBS = {
            {"Only the nights people will talk about tomorrow.", "Every game he plays, plus his big scoring nights.",
                    "Big nights, early signs of one, and his three-point barrages.", "Everything, including a check-in at each break."},
            {"Only overtime.", "Game reminders and tight finishes.", "Plus comebacks.", "Everything, including the final score."},
            {"Only the truly wild nights.", "Wild nights, upsets and buzzer-beater finishes.", "Plus big comebacks.", "Every close finish in the league. Busy!"},
    };
    public static final String[][] QUIET_ALLOW = {
            {"ot", "Overtime"}, {"historic", "Historic night"}, {"buzzer", "Buzzer-beater"},
            {"close", "Close finish"}, {"milestone", "Player milestones"},
    };

    private static SharedPreferences p(Context c) {
        return c.getSharedPreferences("loyalist", Context.MODE_PRIVATE);
    }

    public static String deviceId(Context c) {
        String id = p(c).getString("device_id", null);
        if (id == null) {
            id = UUID.randomUUID().toString();
            p(c).edit().putString("device_id", id).apply();
        }
        return id;
    }

    public static String token(Context c) { return p(c).getString("token", null); }
    public static void setToken(Context c, String t) { p(c).edit().putString("token", t).apply(); }
    public static String get(Context c, String k) { return p(c).getString(k, null); }
    public static void put(Context c, String k, String v) { p(c).edit().putString(k, v).apply(); }

    public static JSONObject settings(Context c) {
        try {
            String s = p(c).getString("settings", null);
            if (s != null) return new JSONObject(s);
            JSONObject o = new JSONObject();
            o.put("v", 1);
            o.put("follows", new JSONArray());
            JSONObject league = new JSONObject();
            league.put("on", true);
            league.put("level", "casual");
            league.put("m", movesFor(LEAGUE_MOMENTS, "casual"));
            o.put("league", league);
            JSONObject quiet = new JSONObject();
            quiet.put("on", true);
            quiet.put("start", "23:00");
            quiet.put("end", "07:00");
            quiet.put("allow", new JSONArray().put("ot").put("historic"));
            o.put("quiet", quiet);
            return o;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** Saves locally and sends to the server in the background. */
    public static void save(Context c, JSONObject s) {
        p(c).edit().putString("settings", s.toString()).apply();
        sync(c);
    }

    public static void sync(Context c) {
        try {
            JSONObject body = new JSONObject();
            body.put("id", deviceId(c));
            body.put("token", token(c) == null ? JSONObject.NULL : token(c));
            body.put("tz", TimeZone.getDefault().getID());
            body.put("settings", settings(c));
            Api.post("/api/device", body, null);
        } catch (Exception ignored) {
        }
    }

    public static JSONObject movesFor(Object[][] moments, String level) {
        JSONObject m = new JSONObject();
        try {
            for (Object[] x : moments) m.put((String) x[0], (" " + x[4] + " ").contains(" " + level + " "));
        } catch (Exception ignored) {
        }
        return m;
    }

    public static Object[][] momentsFor(String type) {
        if ("player".equals(type)) return PLAYER_MOMENTS;
        if ("team".equals(type)) return TEAM_MOMENTS;
        return LEAGUE_MOMENTS;
    }

    public static int levelIndex(String level) {
        for (int i = 0; i < LEVELS.length; i++) if (LEVELS[i].equals(level)) return i;
        return 1;
    }

    /** True when the moment switches no longer match the chosen level exactly. */
    public static boolean isCustom(Object[][] moments, JSONObject f) {
        JSONObject want = movesFor(moments, f.optString("level", "fan"));
        JSONObject m = f.optJSONObject("m");
        if (m == null) return false;
        for (Object[] x : moments) if (want.optBoolean((String) x[0]) != m.optBoolean((String) x[0])) return true;
        return false;
    }

    public static double weekly(Object[][] moments, JSONObject m) {
        double t = 0;
        if (m == null) return 0;
        for (Object[] x : moments) if (m.optBoolean((String) x[0])) t += (Double) x[5];
        return t;
    }

    public static String rateText(double perWeek) {
        if (perWeek <= 0) return "no alerts";
        if (perWeek < 1) return "about " + Math.max(1, Math.round(perWeek * 4.3)) + " a month";
        return "≈ " + Math.round(perWeek) + " a week";
    }

    public static String noiseText(double perWeek) {
        if (perWeek < 1) return "Quiet";
        if (perWeek < 5) return "Balanced";
        if (perWeek < 10) return "Busy";
        return "Firehose";
    }
}
