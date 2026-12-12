package com.zag.loyalist;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/** Receives alerts from the Loyalist server and shows them as notifications. */
public class AlertService extends FirebaseMessagingService {

    @Override
    public void onNewToken(String token) {
        Store.setToken(this, token);
        Store.sync(this);
    }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        String title = d.get("title");
        String body = d.get("body");
        if (title == null && msg.getNotification() != null) {
            title = msg.getNotification().getTitle();
            body = msg.getNotification().getBody();
        }
        if (title == null) return;
        // Tell the server when this phone got the alert, to measure delivery time.
        String key = d.get("key");
        if (key != null && !key.isEmpty()) {
            try {
                org.json.JSONObject ack = new org.json.JSONObject();
                ack.put("id", Store.deviceId(this));
                ack.put("key", key);
                ack.put("received", System.currentTimeMillis());
                Api.post("/api/ack", ack, null);
            } catch (Exception ignored) {}
        }
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(this, App.CHANNEL)
                .setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFFD7182A)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_EVENT)
                .build();
        getSystemService(NotificationManager.class).notify((int) (System.currentTimeMillis() & 0x7fffffff), n);
    }
}
