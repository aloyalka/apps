package com.zag.trimshot;

import android.Manifest;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.database.ContentObserver;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Log;

/** Stays running in the background and reacts whenever a picture is added to the gallery. */
public class TrimService extends Service {
    private HandlerThread thread;
    private Handler handler;
    private ContentObserver observer;
    private final Runnable scan = () -> Trimmer.scanRecent(this);

    static boolean hasPhotoAccess(Context c) {
        String perm = Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES : Manifest.permission.READ_EXTERNAL_STORAGE;
        return c.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED;
    }

    static void start(Context c) {
        if (!Prefs.enabled(c) || !hasPhotoAccess(c)) return;
        try {
            c.startForegroundService(new Intent(c, TrimService.class));
        } catch (Throwable t) {
            Log.w("TrimShot", "Couldn't start service", t);
        }
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, TrimService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        goForeground();
        thread = new HandlerThread("trimshot");
        thread.start();
        handler = new Handler(thread.getLooper());
        observer = new ContentObserver(handler) {
            @Override
            public void onChange(boolean selfChange, Uri uri) {
                // A screenshot arrives as several quick changes; wait for them to settle.
                handler.removeCallbacks(scan);
                handler.postDelayed(scan, 700);
            }
        };
        getContentResolver().registerContentObserver(MediaUtil.IMAGES, true, observer);
        handler.post(() -> History.prune(this));
    }

    private void goForeground() {
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(Notifs.ID_SERVICE, Notifs.service(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(Notifs.ID_SERVICE, Notifs.service(this));
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!Prefs.enabled(this) || !hasPhotoAccess(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (observer != null) getContentResolver().unregisterContentObserver(observer);
        if (thread != null) thread.quitSafely();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
