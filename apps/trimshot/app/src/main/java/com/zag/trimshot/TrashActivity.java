package com.zag.trimshot;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.IntentSender;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Invisible screen that runs the system's trash and restore requests. With Media management allowed
 * these finish instantly; otherwise Android shows its own one-tap confirmation.
 */
public class TrashActivity extends Activity {
    static final String ACTION_TRASH_PENDING = "com.zag.trimshot.TRASH_PENDING";
    static final String ACTION_RESTORE = "com.zag.trimshot.RESTORE";
    static final String EXTRA_ID = "id";

    private static final int REQ_TRASH = 1, REQ_UNTRASH = 2, REQ_DELETE_TRIMMED = 3;

    private List<String> trashing;
    private History.Rec restoring;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null) { finish(); return; }
        String action = getIntent().getAction();
        if (ACTION_TRASH_PENDING.equals(action)) trashPending();
        else if (ACTION_RESTORE.equals(action)) restore(getIntent().getLongExtra(EXTRA_ID, -1));
        else finish();
    }

    // ------------------------------------------------------------------ trash queued originals

    private void trashPending() {
        if (Build.VERSION.SDK_INT < 30) { finish(); return; }
        ContentResolver cr = getContentResolver();
        trashing = new ArrayList<>();
        ArrayList<Uri> uris = new ArrayList<>();
        for (String s : Prefs.pending(this)) {
            Uri u = Uri.parse(s);
            if (MediaUtil.exists(cr, u)) { uris.add(u); trashing.add(s); }
            else finishedTrashing(s);
        }
        if (uris.isEmpty()) { Notifs.pending(this); finish(); return; }
        try {
            PendingIntent pi = MediaStore.createTrashRequest(cr, uris, true);
            startIntentSenderForResult(pi.getIntentSender(), REQ_TRASH, null, 0, 0, 0);
        } catch (Throwable t) {
            Toast.makeText(this, "Couldn't open the trash request", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    private void finishedTrashing(String uri) {
        Prefs.removePending(this, uri);
        History.Rec r = History.byOrig(this, uri);
        if (r != null && History.PENDING.equals(r.state)) History.setState(this, r.id, History.TRASHED);
    }

    // ------------------------------------------------------------------ restore a full screenshot

    private void restore(long id) {
        restoring = History.get(this, id);
        if (restoring == null) {
            Toast.makeText(this, "That screenshot is older than 30 days", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        Notifs.cancel(this, Notifs.notifId(restoring));
        String state = restoring.state;
        if (History.RESTORED.equals(state)) {
            Toast.makeText(this, "Already restored", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        if (History.TRASHED.equals(state) && Build.VERSION.SDK_INT >= 30) {
            Uri orig = Uri.parse(restoring.orig);
            try {
                PendingIntent pi = MediaStore.createTrashRequest(getContentResolver(), Collections.singletonList(orig), false);
                startIntentSenderForResult(pi.getIntentSender(), REQ_UNTRASH, null, 0, 0, 0);
            } catch (Throwable t) {
                // Most likely emptied from the trash already.
                Toast.makeText(this, "The original is no longer in the trash", Toast.LENGTH_LONG).show();
                finish();
            }
            return;
        }
        if (History.DELETED.equals(state)) {
            // Mark first so the watcher doesn't trim the restored copy again.
            History.setState(this, restoring.id, History.RESTORED);
            if (!Trimmer.restoreBackup(this, restoring)) {
                History.setState(this, restoring.id, History.DELETED);
                Toast.makeText(this, "Couldn't restore the original", Toast.LENGTH_LONG).show();
                finish();
                return;
            }
        }
        if (History.PENDING.equals(state)) {
            Prefs.removePending(this, restoring.orig);
            Notifs.pending(this);
        }
        // PENDING / KEPT / DELETED: the original is in the gallery now, so drop the trimmed copy.
        originalIsBack();
    }

    private void originalIsBack() {
        History.setState(this, restoring.id, History.RESTORED);
        Uri trimmed = Uri.parse(restoring.trimmed);
        boolean removed = false;
        try {
            removed = getContentResolver().delete(trimmed, null, null) > 0 || !MediaUtil.exists(getContentResolver(), trimmed);
        } catch (Throwable ignored) {}
        if (!removed && Build.VERSION.SDK_INT >= 30) {
            try {
                PendingIntent pi = MediaStore.createTrashRequest(getContentResolver(), Collections.singletonList(trimmed), true);
                startIntentSenderForResult(pi.getIntentSender(), REQ_DELETE_TRIMMED, null, 0, 0, 0);
                return;
            } catch (IntentSender.SendIntentException | RuntimeException ignored) {}
        }
        Toast.makeText(this, "Full screenshot restored", Toast.LENGTH_SHORT).show();
        finish();
    }

    @Override
    protected void onActivityResult(int req, int res, android.content.Intent data) {
        if (req == REQ_TRASH) {
            if (res == RESULT_OK) {
                for (String s : trashing) finishedTrashing(s);
                Toast.makeText(this, "Originals moved to the trash", Toast.LENGTH_SHORT).show();
            }
            Notifs.pending(this);
            finish();
        } else if (req == REQ_UNTRASH) {
            if (res == RESULT_OK) originalIsBack();
            else finish();
        } else if (req == REQ_DELETE_TRIMMED) {
            Toast.makeText(this, "Full screenshot restored", Toast.LENGTH_SHORT).show();
            finish();
        } else {
            finish();
        }
    }
}
