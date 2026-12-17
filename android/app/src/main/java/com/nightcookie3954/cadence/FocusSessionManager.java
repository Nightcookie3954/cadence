package com.nightcookie3954.cadence;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Owns the strict focus session lifecycle: start, complete-when-due,
 * acknowledgement, notification channels and permission checks.
 *
 * A focus session can only end by reaching its end time. There is deliberately
 * no pause, cancel or stop method anywhere in the native layer.
 */
final class FocusSessionManager {

    static final String CHANNEL_REMINDERS = "cadence_reminders";
    static final String CHANNEL_FOCUS = "cadence_focus";
    static final String CHANNEL_DONE = "cadence_focus_done";

    private static final int NOTIFICATION_ID_DONE = 0xCA03; // 51715
    private static final int ALARM_REQUEST_CODE = 0xCA02;
    private static final Object LOCK = new Object();

    private FocusSessionManager() {}

    /** Creates the three notification channels (idempotent). */
    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;
        AudioAttributes alarmAttrs = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();

        NotificationChannel reminders = new NotificationChannel(
            CHANNEL_REMINDERS,
            "Reminders",
            NotificationManager.IMPORTANCE_HIGH
        );
        reminders.setDescription("Reminders for deadlines and recurring routines");
        reminders.enableVibration(true);
        reminders.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, alarmAttrs);
        nm.createNotificationChannel(reminders);

        NotificationChannel focus = new NotificationChannel(
            CHANNEL_FOCUS,
            "Focus session",
            NotificationManager.IMPORTANCE_LOW
        );
        focus.setDescription("Ongoing countdown while a strict focus session is running");
        focus.setSound(null, null);
        focus.enableVibration(false);
        focus.setShowBadge(false);
        nm.createNotificationChannel(focus);

        NotificationChannel done = new NotificationChannel(
            CHANNEL_DONE,
            "Focus complete",
            NotificationManager.IMPORTANCE_HIGH
        );
        done.setDescription("Notifies you when a focus session has finished");
        done.enableVibration(true);
        done.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, alarmAttrs);
        nm.createNotificationChannel(done);
    }

    /**
     * Starts a strict session. Returns null when another session is already
     * running (a session can never be replaced or cancelled part-way).
     */
    static FocusSessionStore.Session startFocus(
        Context context,
        String id,
        String subjectId,
        String subjectName,
        String color,
        int durationMinutes
    ) {
        synchronized (LOCK) {
            completeIfDue(context);
            FocusSessionStore.Session existing = FocusSessionStore.readActive(context);
            if (existing != null && existing.isRunning(System.currentTimeMillis())) return null;

            ensureChannels(context);
            long now = System.currentTimeMillis();
            FocusSessionStore.Session session = new FocusSessionStore.Session(
                id,
                subjectId,
                subjectName,
                color,
                durationMinutes,
                now,
                now + durationMinutes * 60_000L
            );
            FocusSessionStore.writeActive(context, session);
            // Schedule the backup completion alarm right away (the foreground
            // service keeps it rescheduled as well once it starts).
            scheduleCompletionAlarm(context, session.endsAt);
            Intent start = new Intent(context, FocusTimerService.class).setAction(FocusTimerService.ACTION_START);
            ContextCompat.startForegroundService(context, start);
            return session;
        }
    }

    // --- completion alarm (backup wake-up so sessions end on time even in Doze) -----------

    private static PendingIntent completionAlarmIntent(Context context) {
        Intent intent = new Intent(context, FocusAlarmReceiver.class).setAction(FocusAlarmReceiver.ACTION_FOCUS_ALARM);
        return PendingIntent.getBroadcast(
            context.getApplicationContext(),
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    /** Schedules (or replaces) the completion wake-up at the session's end time. */
    static void scheduleCompletionAlarm(Context context, long triggerAtMillis) {
        try {
            AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager == null) return;
            PendingIntent pendingIntent = completionAlarmIntent(context);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            } else {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            }
        } catch (Exception ignored) {
            // The foreground service's own Handler remains the primary timer.
        }
    }

    /** Cancels the completion wake-up (session finished or erased). */
    static void cancelCompletionAlarm(Context context) {
        try {
            AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager != null) alarmManager.cancel(completionAlarmIntent(context));
        } catch (Exception ignored) {
            // nothing to cancel
        }
    }

    /**
     * Reboot recovery. Only ever restores the persisted active session — it
     * never creates a new session and never replaces or clears pending
     * completions.
     *
     * - Session already expired → moved into the pending queue and a completion
     *   notification is posted.
     * - Session still running → the completion alarm is rescheduled and the
     *   foreground timer service is restarted.
     */
    static void restoreAfterBoot(Context context) {
        synchronized (LOCK) {
            FocusSessionStore.Session active = FocusSessionStore.readActive(context);
            if (active == null) return;

            if (System.currentTimeMillis() >= active.endsAt) {
                completeIfDue(context);
                return;
            }

            ensureChannels(context);
            scheduleCompletionAlarm(context, active.endsAt);
            try {
                Intent start = new Intent(context, FocusTimerService.class).setAction(FocusTimerService.ACTION_START);
                ContextCompat.startForegroundService(context, start);
            } catch (Exception ignored) {
                // Even if the OS refuses the foreground service, the alarm and
                // the accessibility service still enforce the session.
            }
        }
    }

    /** The currently running session, or null. Finalises an expired session first. */
    static FocusSessionStore.Session getRunningSession(Context context) {
        completeIfDue(context);
        FocusSessionStore.Session active = FocusSessionStore.readActive(context);
        if (active != null && active.isRunning(System.currentTimeMillis())) return active;
        return null;
    }

    /**
     * Moves an expired active session into the pending-completion queue (so
     * the web layer can log it without ever replacing an earlier unlogged
     * session) and posts the "Focus complete" notification. Safe to call from
     * any thread / service; returns true when it completed a session.
     */
    static boolean completeIfDue(Context context) {
        synchronized (LOCK) {
            FocusSessionStore.Session active = FocusSessionStore.readActive(context);
            if (active == null) return false;
            if (System.currentTimeMillis() < active.endsAt) return false;

            // Queue, never overwrite: back-to-back sessions can both be waiting.
            FocusSessionStore.appendPending(context, active);
            FocusSessionStore.clearActive(context);
            postCompletionNotification(context, active);
            return true;
        }
    }

    /** Removes one logged session from the pending queue (earlier/later entries stay). */
    static void acknowledgeCompletion(Context context, String id) {
        synchronized (LOCK) {
            FocusSessionStore.removePending(context, id);
        }
    }

    /**
     * "Erase everything" on Android: stops the running strict session, clears
     * every pending completion, dismisses the ongoing timer notification and
     * asks the accessibility service to take down any visible lock overlay.
     * After this returns, nothing is left that could keep blocking apps.
     */
    static void clearFocusState(Context context) {
        synchronized (LOCK) {
            FocusSessionStore.clearAllSessions(context);

            // Tell a currently visible "No time left" overlay to disappear now.
            try {
                Intent intent = new Intent(NoTimeLeftAccessibilityService.ACTION_CLEAR_FOCUS);
                intent.setPackage(context.getPackageName());
                context.sendBroadcast(intent);
            } catch (Exception ignored) {
                // service not running — nothing to dismiss
            }

            // Cancel the completion alarm explicitly as well: it may still be
            // registered even if the foreground service was killed by the OS.
            cancelCompletionAlarm(context);

            // Stops the foreground service (onDestroy removes its notification
            // and cancels its completion alarm).
            try {
                context.stopService(new Intent(context, FocusTimerService.class));
            } catch (Exception ignored) {
                // service not running
            }

            // Remove any "Focus complete" notification left on the shade.
            try {
                NotificationManager nm = context.getSystemService(NotificationManager.class);
                if (nm != null) nm.cancel(NOTIFICATION_ID_DONE);
            } catch (Exception ignored) {
                // ignore
            }
        }
    }

    /** True when Android lets Cadence ignore battery optimizations (recommended on ColorOS etc.). */
    static boolean isIgnoringBatteryOptimizations(Context context) {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    static void setBlockedPackages(Context context, org.json.JSONArray packages) {
        FocusSessionStore.setBlockedPackages(context, packages);
    }

    /** True when Cadence's accessibility service is switched on in system settings. */
    static boolean isAccessibilityServiceEnabled(Context context) {
        try {
            String enabled = Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (enabled == null || enabled.isEmpty()) return false;
            ComponentName expected = new ComponentName(
                context.getApplicationContext(),
                NoTimeLeftAccessibilityService.class
            );
            for (String entry : enabled.split(":")) {
                ComponentName cn = ComponentName.unflattenFromString(entry);
                if (expected.equals(cn)) return true;
            }
        } catch (Exception ignored) {
            // fall through
        }
        return false;
    }

    /** True when Cadence may draw over other apps ("Display over other apps"). */
    static boolean canDrawOverlays(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            return Settings.canDrawOverlays(context);
        } catch (Exception e) {
            return false;
        }
    }

    // --- notifications -----------------------------------------------------------

    static Notification buildOngoingNotification(Context context, FocusSessionStore.Session session) {
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            1002,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(context, CHANNEL_FOCUS)
            .setSmallIcon(R.drawable.ic_stat_cadence)
            .setContentTitle("Focus session · " + session.subjectName)
            .setContentText("Strict mode · blocked apps stay locked until the timer ends")
            .setWhen(session.endsAt)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setShowWhen(true)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .build();
    }

    static void postCompletionNotification(Context context, FocusSessionStore.Session session) {
        try {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) return;
            ensureChannels(context);

            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                1003,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            String text = session.durationMinutes + " min of " + session.subjectName + " logged. Nicely done.";
            Notification notification = new NotificationCompat.Builder(context, CHANNEL_DONE)
                .setSmallIcon(R.drawable.ic_stat_cadence)
                .setContentTitle("Focus complete")
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setContentIntent(contentIntent)
                .build();
            nm.notify(NOTIFICATION_ID_DONE, notification);
        } catch (Exception ignored) {
            // Missing POST_NOTIFICATIONS on Android 13+ simply means no alert;
            // the session is still completed and logged when Cadence opens.
        }
    }
}
