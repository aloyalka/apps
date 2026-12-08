package com.zag.loyalist;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;

import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONObject;

/** Starts Firebase with the config the server hands out, then registers this phone for alerts. */
public class App extends Application {
    public static final String CHANNEL = "alerts";
    /** Short status for the home screen: what's happening with notifications. */
    public static volatile String pushStatus = "Connecting…";

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Game alerts", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Tip-offs, close finishes and big nights");
        nm.createNotificationChannel(ch);
        String cached = Store.get(this, "firebase");
        if (cached != null) startFirebase(this, cached);
        refreshConfig(this);
    }

    /** Fetches the Firebase config (it can change) and starts Firebase if it isn't running yet. */
    public static void refreshConfig(Context c) {
        Api.get("/api/config", (r, err) -> {
            if (r == null) {
                if (FirebaseApp.getApps(c).isEmpty()) pushStatus = "Can't reach the Loyalist server yet";
                return;
            }
            JSONObject fb = r.optJSONObject("firebase");
            if (fb == null) {
                pushStatus = "Notifications aren't set up on the server yet";
                Store.sync(c);
                return;
            }
            Store.put(c, "firebase", fb.toString());
            startFirebase(c, fb.toString());
        });
    }

    static void startFirebase(Context c, String json) {
        try {
            if (FirebaseApp.getApps(c).isEmpty()) {
                JSONObject fb = new JSONObject(json);
                FirebaseOptions o = new FirebaseOptions.Builder()
                        .setApiKey(fb.getString("apiKey"))
                        .setApplicationId(fb.getString("appId"))
                        .setProjectId(fb.getString("projectId"))
                        .setGcmSenderId(fb.getString("senderId"))
                        .build();
                FirebaseApp.initializeApp(c, o);
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (t.isSuccessful() && t.getResult() != null) {
                    Store.setToken(c, t.getResult());
                    pushStatus = "Alerts on";
                } else {
                    pushStatus = "Couldn't register for notifications";
                }
                Store.sync(c);
            });
        } catch (Exception e) {
            pushStatus = "Notification setup failed: " + e.getMessage();
        }
    }
}
