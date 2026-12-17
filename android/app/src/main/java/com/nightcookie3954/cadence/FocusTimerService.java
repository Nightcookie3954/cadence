package com.nightcookie3954.cadence;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.PendingIntent;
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
 * Foreground service that keeps a strict focus session alive while Cadence is
 * in the background or swiped away. It owns the ongoing countdown notification
 * and finalises the session exactly at its end time. The accessibility service
 * reads the same session store, so blocking stops the moment this completes it.
 */
public class FocusTimerService extends Service {

    static final String ACTION_START = "com.nightcookie3954.cadence.action.FOCUS_START";

    private static final String TAG = "CadenceFocusTimer";
    private static final int NOTIFICATION_ID = 0xCA01; // 51713
    private static final int ALARM_REQUEST_CODE = 0xCA02;

    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable checkRunnable = new Runnable() {
        @Override
        public void run() {
            if (!finalizeIfFinished()) {
                scheduleNext();
            }
        }
    };

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        FocusSessionStore.Session session = FocusSessionStore.readActive(this);
        if (session == null) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        long now = System.currentTimeMillis();
        if (now >= session.endsAt) {
            finalizeIfFinished();
            return START_NOT_STICKY;
        }

        try {
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                : 0;
            Notification notification = FocusSessionManager.buildOngoingNotification(this, session);
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type);
        } catch (Exception e) {
            // Blocking still works through the shared session store even if the
            // system refuses the foreground notification.
            Log.e(TAG, "startForeground failed", e);
        }

        scheduleNext();
        return START_STICKY;
    }

    private void scheduleNext() {
        handler.removeCallbacks(checkRunnable);
        FocusSessionStore.Session session = FocusSessionStore.readActive(this);
        if (session == null) {
            stopForegroundCompat();
            stopSelf();
            return;
        }
        long delay = Math.max(0L, session.endsAt - System.currentTimeMillis());
        handler.postDelayed(checkRunnable, delay);
        scheduleAlarm(session.endsAt);
    }

    /** Completes the session if due; stops the service when nothing is running. */
    private boolean finalizeIfFinished() {
        FocusSessionManager.completeIfDue(this);
        FocusSessionStore.Session active = FocusSessionStore.readActive(this);
        if (active == null) {
            handler.removeCallbacks(checkRunnable);
            cancelAlarm();
            stopForegroundCompat();
            stopSelf();
            return true;
        }
        return false;
    }

    private void scheduleAlarm(long triggerAtMillis) {
        try {
            AlarmManager alarmManager = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (alarmManager == null) return;
            PendingIntent pendingIntent = alarmIntent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            } else {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            }
        } catch (Exception e) {
            Log.e(TAG, "Could not schedule completion alarm", e);
        }
    }

    private void cancelAlarm() {
        try {
            AlarmManager alarmManager = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (alarmManager != null) alarmManager.cancel(alarmIntent());
        } catch (Exception ignored) {
            // nothing to cancel
        }
    }

    private PendingIntent alarmIntent() {
        Intent intent = new Intent(this, FocusAlarmReceiver.class).setAction(FocusAlarmReceiver.ACTION_FOCUS_ALARM);
        return PendingIntent.getBroadcast(
            this,
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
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
        handler.removeCallbacks(checkRunnable);
        cancelAlarm();
        stopForegroundCompat();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
