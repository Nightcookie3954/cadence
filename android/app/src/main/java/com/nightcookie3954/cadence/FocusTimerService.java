package com.nightcookie3954.cadence;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.ServiceCompat;

/**
 * Foreground service that keeps a strict Focus plan alive while Cadence is
 * in the background or swiped away. It owns the ongoing countdown notification
 * and advances the plan at every focus/break boundary (queueing finished focus
 * blocks, posting Break / Study time / Finished alerts and updating the
 * notification). The accessibility service reads the same plan store, so
 * blocking turns off for breaks and back on automatically when the next focus
 * block starts.
 *
 * The ongoing countdown text is refreshed every second by this service; the
 * exact phase boundary is scheduled separately (plus a backup AlarmManager
 * wake-up owned by FocusSessionManager) so the notification always switches to
 * the new phase's positive countdown at zero.
 */
public class FocusTimerService extends Service {

    static final String ACTION_START = "com.nightcookie3954.cadence.action.FOCUS_START";

    private static final String TAG = "CadenceFocusTimer";
    private static final int NOTIFICATION_ID = 0xCA01; // 51713
    private static final long TICK_MS = 1000L;

    private final Handler handler = new Handler(Looper.getMainLooper());

    /** Fires at the exact next focus/break boundary (or the plan's end). */
    private final Runnable boundaryRunnable = new Runnable() {
        @Override
        public void run() {
            if (!advance()) {
                scheduleBoundary();
                scheduleTick();
            }
        }
    };

    /** Refreshes the remaining-time text in the ongoing notification every second. */
    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            FocusSessionStore.Session active = FocusSessionStore.readActive(FocusTimerService.this);
            if (active == null) {
                stopTimer();
                return;
            }
            updateOngoingNotification(active);
            handler.postDelayed(this, TICK_MS);
        }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        FocusSessionStore.Session session = FocusSessionStore.readActive(this);
        if (session == null) {
            stopTimer();
            return START_NOT_STICKY;
        }

        long now = System.currentTimeMillis();
        if (!session.isRunning(now)) {
            FocusSessionManager.completeIfDue(this);
            session = FocusSessionStore.readActive(this);
            if (session == null) {
                stopTimer();
                return START_NOT_STICKY;
            }
        }

        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                : 0;
            Notification notification = FocusSessionManager.buildOngoingNotification(this, session);
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
        } catch (Exception e) {
            // Blocking still works through the shared plan store even if the
            // system refuses the foreground notification.
            Log.e(TAG, "startForeground failed", e);
        }

        if (!advance()) {
            scheduleBoundary();
            scheduleTick();
        }
        return START_STICKY;
    }

    /** Schedules the exact next boundary and keeps the backup alarm in sync. */
    private void scheduleBoundary() {
        handler.removeCallbacks(boundaryRunnable);
        FocusSessionStore.Session session = FocusSessionStore.readActive(this);
        if (session == null) {
            stopTimer();
            return;
        }
        long now = System.currentTimeMillis();
        long nextAt = session.nextTransitionAt(now);
        long delay = Math.max(0L, nextAt - now);
        handler.postDelayed(boundaryRunnable, delay);
        FocusSessionManager.scheduleCompletionAlarm(this, nextAt);
    }

    private void scheduleTick() {
        handler.removeCallbacks(tickRunnable);
        handler.postDelayed(tickRunnable, TICK_MS);
    }

    /**
     * Queues due focus blocks, announces a fresh transition and updates the
     * ongoing notification. Stops the service when the plan is finished.
     * Returns true when the service stopped.
     */
    private boolean advance() {
        FocusSessionManager.completeIfDue(this);
        FocusSessionStore.Session active = FocusSessionStore.readActive(this);
        if (active == null) {
            stopTimer();
            return true;
        }
        FocusSessionManager.announcePhaseIfDue(this);
        updateOngoingNotification(active);
        return false;
    }

    private void updateOngoingNotification(FocusSessionStore.Session session) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, FocusSessionManager.buildOngoingNotification(this, session));
            }
        } catch (Exception ignored) {
            // Notification update is best-effort; the alarm still advances the plan.
        }
    }

    private void stopTimer() {
        handler.removeCallbacks(boundaryRunnable);
        handler.removeCallbacks(tickRunnable);
        FocusSessionManager.cancelCompletionAlarm(this);
        stopForegroundCompat();
        stopSelf();
    }

    private void stopForegroundCompat() {
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
            // service already stopped
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(boundaryRunnable);
        handler.removeCallbacks(tickRunnable);
        // If the system destroys this service mid-plan (START_STICKY restart
        // or OEM memory pressure), keep the boundary alarm alive so the plan
        // still advances on time. Erase cancels the alarm explicitly.
        if (FocusSessionStore.readActive(this) == null) {
            FocusSessionManager.cancelCompletionAlarm(this);
        }
        stopForegroundCompat();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
