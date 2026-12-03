package com.zag.trimshot;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;

import java.util.List;

final class Notifs {
    private Notifs() {}

    static final String CH_SERVICE = "service", CH_TRIM = "trims", CH_PENDING = "pending";
    static final int ID_SERVICE = 1, ID_PENDING = 2;

    static int smallIcon(Context c) {
        return c.getResources().getIdentifier("ic_stat", "drawable", c.getPackageName());
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel s = new NotificationChannel(CH_SERVICE, "Watching for screenshots", NotificationManager.IMPORTANCE_MIN);
        s.setDescription("Android requires this notification while TrimShot runs in the background. You can hide it.");
        s.setShowBadge(false);
        NotificationChannel t = new NotificationChannel(CH_TRIM, "Trimmed screenshots", NotificationManager.IMPORTANCE_LOW);
        t.setDescription("Shows each trimmed screenshot with Restore full, Edit and Share buttons.");
        NotificationChannel p = new NotificationChannel(CH_PENDING, "Originals waiting for the trash", NotificationManager.IMPORTANCE_DEFAULT);
        p.setDescription("When Android needs you to OK moving original screenshots to the trash.");
        nm.createNotificationChannel(s);
        nm.createNotificationChannel(t);
        nm.createNotificationChannel(p);
    }

    static Notification service(Context c) {
        channels(c);
        Intent open = new Intent(c, MainActivity.class);
        return new Notification.Builder(c, CH_SERVICE)
                .setSmallIcon(smallIcon(c))
                .setContentTitle("TrimShot is on")
                .setContentText("New screenshots will be trimmed automatically")
                .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(true)
                .build();
    }

    private static PendingIntent activity(Context c, int code, Intent i) {
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static Intent shareIntent(Uri uri, String mime) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType(mime == null ? "image/*" : mime);
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, "Share screenshot");
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return chooser;
    }

    static int notifId(History.Rec r) {
        return 1000 + (int) (r.id % 100000);
    }

    static void trimmed(Context c, History.Rec r, Bitmap preview) {
        channels(c);
        Uri trimmed = Uri.parse(r.trimmed);
        int base = (int) (r.id % 100000) * 4;

        Intent view = new Intent(Intent.ACTION_VIEW);
        view.setDataAndType(trimmed, r.mime == null ? "image/*" : r.mime);
        view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

        Intent restore = new Intent(c, TrashActivity.class)
                .setAction(TrashActivity.ACTION_RESTORE)
                .putExtra(TrashActivity.EXTRA_ID, r.id);
        Intent edit = new Intent(c, EditorActivity.class)
                .setAction(Intent.ACTION_EDIT)
                .setDataAndType(trimmed, r.mime == null ? "image/*" : r.mime);

        String what;
        if (r.top > 0 && r.bottom > 0) what = "Top and bottom bars removed";
        else if (r.top > 0) what = "Status bar removed";
        else what = "Navigation bar removed";
        String where;
        switch (r.state) {
            case History.TRASHED: where = "Original is in the trash for 30 days."; break;
            case History.PENDING: where = "Original waiting for the trash."; break;
            case History.DELETED: where = "Original kept in TrimShot for 30 days."; break;
            default: where = "Original kept in the gallery."; break;
        }

        Notification.Builder b = new Notification.Builder(c, CH_TRIM)
                .setSmallIcon(smallIcon(c))
                .setContentTitle("Screenshot trimmed")
                .setContentText(what + ". " + where)
                .setContentIntent(activity(c, base, view))
                .setAutoCancel(true)
                .addAction(new Notification.Action.Builder(null, "Restore full", activity(c, base + 1, restore)).build())
                .addAction(new Notification.Action.Builder(null, "Edit", activity(c, base + 2, edit)).build())
                .addAction(new Notification.Action.Builder(null, "Share", activity(c, base + 3, shareIntent(trimmed, r.mime))).build());
        if (preview != null) {
            b.setLargeIcon(preview);
            b.setStyle(new Notification.BigPictureStyle().bigPicture(preview).bigLargeIcon((Bitmap) null)
                    .setSummaryText(what + ". " + where));
        }
        try {
            c.getSystemService(NotificationManager.class).notify(notifId(r), b.build());
        } catch (SecurityException ignored) {
            // Notifications not allowed; the trim still happened.
        }
    }

    static void cancel(Context c, int id) {
        c.getSystemService(NotificationManager.class).cancel(id);
    }

    /** "N originals waiting: tap to move them to the trash" (or clears it when none are left). */
    static void pending(Context c) {
        channels(c);
        List<String> list = Prefs.pending(c);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (list.isEmpty()) { nm.cancel(ID_PENDING); return; }
        Intent i = new Intent(c, TrashActivity.class).setAction(TrashActivity.ACTION_TRASH_PENDING);
        int n = list.size();
        Notification notif = new Notification.Builder(c, CH_PENDING)
                .setSmallIcon(smallIcon(c))
                .setContentTitle(n == 1 ? "1 original screenshot to trash" : n + " original screenshots to trash")
                .setContentText("Tap to move " + (n == 1 ? "it" : "them") + " to the trash in one go")
                .setContentIntent(activity(c, 7, i))
                .setAutoCancel(true)
                .setOnlyAlertOnce(true)
                .build();
        try { nm.notify(ID_PENDING, notif); } catch (SecurityException ignored) {}
    }
}
