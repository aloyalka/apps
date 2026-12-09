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

    public static final String ALL = "casual fan loyalist diehard", FAN_UP = "fan loyalist diehard", LOY_UP = "loyalist diehard", DIE = "diehard";

    /** Sports in the app. NBA is live; the others are previews until their data feeds are connected. */
    public static final String[][] SPORTS = {
            {"nba", "Basketball", "NBA"}, {"cricket", "Cricket", "CRI"}, {"tennis", "Tennis", "TEN"}, {"snooker", "Snooker", "SNK"},
    };
    public static boolean isLive(String sport) { return sport == null || "nba".equals(sport); }
    public static String sportName(String sport) {
        for (String[] s : SPORTS) if (s[0].equals(sport)) return s[1];
        return "Basketball";
    }
    /** Sections shown for each sport: type key, section title. */
    public static String[][] sections(String sport) {
        if (sport == null || "nba".equals(sport)) return new String[][]{{"team", "Teams"}, {"player", "Players"}};
        return new String[][]{{"player", "Players"}, {"tournament", "Tournaments"}};
    }

    /** key, badge, name, description, levels it is on in, alerts per week. */
    public static final Object[][] PLAYER_MOMENTS = {
            {"tip", "GO", "Tip-off", "When his team's game starts", FAN_UP, 3.5},
            {"heat", "20", "Heating Up", "20+ points by half-time", LOY_UP, 1.2},
            {"burn", "30", "On a Burner", "30+ points, game still on", FAN_UP, 0.8},
            {"scorch", "40", "Scorcher", "40+ points", ALL, 0.2},
            {"hist", "50", "Historic", "50+ points", ALL, 0.05},
            {"splash", "3PT", "Splash Zone", "6+ threes and still firing", LOY_UP, 0.6},
            {"checkin", "Q", "Quarter Check-ins", "His line at every break", DIE, 10.0},
    };
    public static final Object[][] TEAM_MOMENTS = {
            {"tip", "GO", "Tip-off", "When the game starts", FAN_UP, 3.5},
            {"close", "!", "Tight finish", "When it's close late (set below)", FAN_UP, 1.2},
            {"crunch", "2:00", "Crunch time", "Last 2 minutes of the 4th, any score", LOY_UP, 3.5},
            {"ot", "OT", "Overtime", "Tied at the end of the 4th", ALL, 0.2},
            {"comeback", "CB", "Comeback", "Were down 15+, now within 5", LOY_UP, 0.3},
            {"final", "F", "Final score", "The result when it ends", DIE, 3.5},
    };
    public static final Object[][] LEAGUE_MOMENTS = {
            {"ot", "OT", "Overtime", "Any game tied after the 4th · ~2 a week", ALL, 2.0},
            {"historic", "50", "Historic Night", "Someone scores 50 · ~1 a month", ALL, 0.3},
            {"upset", "UP", "Upset Alert", "A bottom-5 team leads a top-5 team late · ~1 a week", FAN_UP, 1.0},
            {"buzzer", "3s", "Buzzer-Beater Territory", "Within 3 pts, final 30 sec · ~4 a week", FAN_UP, 4.0},
            {"comeback", "CB", "Comeback", "A 20-point lead is gone · ~1 a week", LOY_UP, 1.0},
            {"clutch", "5", "Clutch Time", "Within 5 pts, final 3 min · ~2 a night", DIE, 14.0},
    };
    static final Object[][] CRICKET_PLAYER = {
            {"start", "GO", "Match starts", "When his match begins", FAN_UP, 2.0},
            {"walksin", "BAT", "Walks out to bat", "The moment he comes in", FAN_UP, 2.0},
            {"fifty", "40", "Fifty watch", "On 40+ and going", LOY_UP, 0.8},
            {"century", "85", "Century watch", "On 85+: a hundred is close", ALL, 0.2},
            {"hattrick", "HT", "Hat-trick ball", "He's on a hat-trick", ALL, 0.05},
            {"wickets", "3W", "Bowling spell", "3+ wickets and still bowling", LOY_UP, 0.4},
    };
    static final Object[][] CRICKET_TOURNAMENT = {
            {"chase", "!", "Knife-edge chase", "Runs needed ≈ balls left, wickets in hand", FAN_UP, 1.0},
            {"lastover", "6", "Final-over finish", "It comes down to the last over", ALL, 0.5},
            {"collapse", "W", "Collapse", "3 wickets in 15 balls", LOY_UP, 0.8},
            {"superover", "SO", "Super over", "Tied: super over coming", ALL, 0.05},
            {"start", "GO", "Every match starts", "Each match in this tournament", DIE, 5.0},
            {"result", "F", "Result", "Who won, when it ends", DIE, 5.0},
    };
    static final Object[][] TENNIS_PLAYER = {
            {"start", "GO", "Match starts", "When the match begins", FAN_UP, 3.0},
            {"deciding", "3", "Deciding set", "It's gone the distance", ALL, 1.0},
            {"tiebreak", "TB", "Tiebreak", "Any set goes to a tiebreak", LOY_UP, 1.5},
            {"danger", "!", "In trouble", "Down a set and a break", LOY_UP, 0.8},
            {"matchpoint", "MP", "Match point saved", "Survives match point", FAN_UP, 0.3},
            {"result", "F", "Result", "Win or loss, when it ends", DIE, 3.0},
    };
    static final Object[][] TENNIS_TOURNAMENT = {
            {"deciding", "3", "Deciding sets", "Any match into a final set", FAN_UP, 6.0},
            {"upset", "UP", "Upset alert", "A top-10 seed is in trouble", ALL, 1.0},
            {"tiebreak", "TB", "Final-set tiebreak", "The tightest finish in tennis", ALL, 0.5},
            {"matchpoint", "MP", "Match point saved", "Someone escapes match point", LOY_UP, 1.0},
            {"bigmatch", "SF", "Semis & final", "When the last three matches start", FAN_UP, 0.5},
            {"start", "GO", "Every match starts", "Busy: every match in the draw", DIE, 40.0},
    };
    static final Object[][] SNOOKER_PLAYER = {
            {"start", "GO", "Match starts", "When his match begins", FAN_UP, 2.0},
            {"deciding", "DF", "Deciding frame", "It all comes down to one frame", ALL, 0.5},
            {"maximum", "147", "147 watch", "15 reds, 15 blacks: a maximum is on", ALL, 0.05},
            {"century", "100", "Century break", "A century is on the way", LOY_UP, 1.0},
            {"comeback", "CB", "Comeback", "Fighting back from 3+ frames down", LOY_UP, 0.3},
            {"result", "F", "Result", "Win or loss, when it ends", DIE, 2.0},
    };
    static final Object[][] SNOOKER_TOURNAMENT = {
            {"deciding", "DF", "Deciding frames", "Any match to a decider", FAN_UP, 3.0},
            {"maximum", "147", "147 watch", "Anyone on for a maximum", ALL, 0.1},
            {"comeback", "CB", "Big comebacks", "Back from 3+ frames down", LOY_UP, 0.5},
            {"final", "FIN", "Final session", "When the final's last session starts", FAN_UP, 0.2},
            {"start", "GO", "Every match starts", "Busy: every match in the event", DIE, 15.0},
    };

    public static Object[][] momentsFor(String sport, String type) {
        if (sport == null || "nba".equals(sport)) {
            if ("player".equals(type)) return PLAYER_MOMENTS;
            if ("team".equals(type)) return TEAM_MOMENTS;
            return LEAGUE_MOMENTS;
        }
        boolean p = "player".equals(type);
        if ("cricket".equals(sport)) return p ? CRICKET_PLAYER : CRICKET_TOURNAMENT;
        if ("tennis".equals(sport)) return p ? TENNIS_PLAYER : TENNIS_TOURNAMENT;
        return p ? SNOOKER_PLAYER : SNOOKER_TOURNAMENT;
    }

    public static String[] blurbs(String sport, String type) {
        if (sport == null || "nba".equals(sport)) {
            if ("player".equals(type)) return LEVEL_BLURBS[0];
            if ("team".equals(type)) return LEVEL_BLURBS[1];
            return LEVEL_BLURBS[2];
        }
        return new String[]{"Only the truly big moments.", "Starts plus the big moments.", "Plus the build-up to big moments.", "Everything, including results."};
    }

    public static final String[][] LEVEL_BLURBS = {
            {"Only the nights people will talk about tomorrow.", "His games, plus his big scoring nights.",
                    "Big nights, early signs of one, and his three-point barrages.", "Everything, including a check-in at each break."},
            {"Only overtime.", "Tip-offs and tight finishes.", "Plus crunch time and comebacks.", "Everything, including the final score."},
            {"Only the truly wild nights.", "Wild nights, upsets and buzzer-beater finishes.", "Plus big comebacks.", "Every close finish in the league. Busy!"},
    };

    /** Preview catalogues for sports without a live data feed yet: {id, name, subtitle}. */
    public static String[][] previewCatalog(String sport, String type) {
        boolean p = "player".equals(type);
        if ("cricket".equals(sport)) return p ? new String[][]{
                {"c1", "Virat Kohli", "India"}, {"c2", "Rohit Sharma", "India"}, {"c3", "Shubman Gill", "India"}, {"c4", "Rishabh Pant", "India"},
                {"c5", "Jasprit Bumrah", "India"}, {"c6", "Yashasvi Jaiswal", "India"}, {"c7", "Hardik Pandya", "India"}, {"c8", "Suryakumar Yadav", "India"},
                {"c9", "Ravindra Jadeja", "India"}, {"c10", "KL Rahul", "India"}, {"c11", "Joe Root", "England"}, {"c12", "Steve Smith", "Australia"},
                {"c13", "Pat Cummins", "Australia"}, {"c14", "Travis Head", "Australia"}, {"c15", "Kane Williamson", "New Zealand"}, {"c16", "Babar Azam", "Pakistan"},
        } : new String[][]{
                {"t1", "India · all international matches", "Tests, ODIs and T20Is"}, {"t2", "India · Test series", "International"},
                {"t3", "India · ODIs", "International"}, {"t4", "India · T20Is", "International"},
                {"t5", "ICC events", "World Cup, T20 World Cup, Champions Trophy, WTC final"}, {"t6", "Indian Premier League", "IPL"},
                {"t7", "Ranji Trophy", "India · domestic first-class"}, {"t8", "Syed Mushtaq Ali Trophy", "India · domestic T20"},
                {"t9", "Vijay Hazare Trophy", "India · domestic one-day"}, {"t10", "The Ashes", "England v Australia"},
                {"t11", "Big Bash League", "Australia"},
        };
        if ("tennis".equals(sport)) return p ? new String[][]{
                {"p1", "Carlos Alcaraz", "ATP"}, {"p2", "Jannik Sinner", "ATP"}, {"p3", "Novak Djokovic", "ATP"}, {"p4", "Alexander Zverev", "ATP"},
                {"p5", "Taylor Fritz", "ATP"}, {"p6", "Jack Draper", "ATP"}, {"p7", "Aryna Sabalenka", "WTA"}, {"p8", "Iga Swiatek", "WTA"},
                {"p9", "Coco Gauff", "WTA"}, {"p10", "Elena Rybakina", "WTA"}, {"p11", "Jessica Pegula", "WTA"}, {"p12", "Mirra Andreeva", "WTA"},
        } : new String[][]{
                {"g1", "Grand Slams", "Australian Open, Roland Garros, Wimbledon, US Open"},
                {"g2", "Grand Slams + 1000s", "Adds the ATP & WTA 1000 events"},
                {"g3", "Grand Slams + 1000s + 500s", "Most of the tour's big weeks"},
                {"g4", "Australian Open", "Grand Slam · January"}, {"g5", "Roland Garros", "Grand Slam · May–June"},
                {"g6", "Wimbledon", "Grand Slam · July"}, {"g7", "US Open", "Grand Slam · August–September"},
                {"g8", "ATP & WTA Finals", "Season finales"}, {"g9", "Davis Cup & BJK Cup", "Team events"},
        };
        return p ? new String[][]{
                {"s1", "Ronnie O'Sullivan", "England"}, {"s2", "Judd Trump", "England"}, {"s3", "Kyren Wilson", "England"}, {"s4", "Mark Selby", "England"},
                {"s5", "John Higgins", "Scotland"}, {"s6", "Neil Robertson", "Australia"}, {"s7", "Mark Williams", "Wales"}, {"s8", "Zhao Xintong", "China"},
                {"s9", "Mark Allen", "Northern Ireland"}, {"s10", "Shaun Murphy", "England"}, {"s11", "Luca Brecel", "Belgium"},
        } : new String[][]{
                {"e1", "Triple Crown", "World Championship, UK Championship, The Masters"}, {"e2", "World Championship", "Crucible · April–May"},
                {"e3", "UK Championship", "York · November–December"}, {"e4", "The Masters", "London · January"},
                {"e5", "All ranking events", "Every ranking tournament on tour"}, {"e6", "Champion of Champions", "Invitational"},
                {"e7", "Tour Championship", "Season finale"},
        };
    }

    public static final String[][] QUIET_ALLOW = {
            {"ot", "Overtime"}, {"historic", "Historic night"}, {"buzzer", "Buzzer-beater"},
            {"close", "Close finish"}, {"crunch", "Crunch time"}, {"milestone", "Player milestones"},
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
