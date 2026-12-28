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
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Owns the strict focus plan lifecycle: start, phase transitions, completion
 * queueing, acknowledgement, notifications and permission checks.
 *
 * A plan can only end by reaching its final end time. There is deliberately
 * no pause, cancel or stop method anywhere in the native layer. Multi-round
 * plans alternate focus blocks (blocked) with breaks (unblocked) on their own.
 */
final class FocusSessionManager {

    static final String CHANNEL_REMINDERS = "cadence_reminders";
    static final String CHANNEL_FOCUS = "cadence_focus";
    /** High-importance channel with the device alarm sound, used when the alarm is on. */
    static final String CHANNEL_ALARM = "cadence_focus_alarm";
    /** High-importance but silent channel, used when the alarm is off. */
    static final String CHANNEL_QUIET = "cadence_focus_quiet";

    private static final int NOTIFICATION_ID_DONE = 0xCA03; // 51715
    private static final int ALARM_REQUEST_CODE = 0xCA02;
    private static final long ANNOUNCE_GRACE_MS = 120_000L;
    private static final Object LOCK = new Object();

    private FocusSessionManager() {}

    /** Creates the notification channels (idempotent). */
    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;
        AudioAttributes alarmAttrs = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .build();
        AudioAttributes focusAlarmAttrs = new AudioAttributes.Builder()
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .setUsage(AudioAttributes.USAGE_ALARM)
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
        focus.setDescription("Ongoing countdown while a strict focus session or focus plan is running");
        focus.setSound(null, null);
        focus.enableVibration(false);
        focus.setShowBadge(false);
        nm.createNotificationChannel(focus);

        Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (alarmUri == null) alarmUri = Settings.System.DEFAULT_ALARM_ALERT_URI;
        if (alarmUri == null) alarmUri = Settings.System.DEFAULT_NOTIFICATION_URI;
        NotificationChannel alarm = new NotificationChannel(
            CHANNEL_ALARM,
            "Focus alarm",
            NotificationManager.IMPORTANCE_HIGH
        );
        alarm.setDescription("Plays an alarm sound when a focus block, break or plan reaches zero");
        alarm.enableVibration(true);
        alarm.setSound(alarmUri, focusAlarmAttrs);
        nm.createNotificationChannel(alarm);

        NotificationChannel quiet = new NotificationChannel(
            CHANNEL_QUIET,
            "Focus notices",
            NotificationManager.IMPORTANCE_HIGH
        );
        quiet.setDescription("Break, Study time and Finished notices with no alarm sound");
        quiet.setSound(null, null);
        quiet.enableVibration(false);
        nm.createNotificationChannel(quiet);
    }

    /**
     * Starts a single-round strict session. Returns null when another plan is
     * already running (a plan can never be replaced or cancelled part-way).
     */
    static FocusSessionStore.Session startFocus(
        Context context,
        String id,
        String subjectId,
        String subjectName,
        String color,
        int durationSeconds
    ) {
        return startFocus(context, id, subjectId, subjectName, color, durationSeconds, 0, 1, true);
    }

    /** Starts a multi-round plan with the alarm setting enabled (helper overload). */
    static FocusSessionStore.Session startFocus(
        Context context,
        String id,
        String subjectId,
        String subjectName,
        String color,
        int durationSeconds,
        int breakSeconds,
        int rounds
    ) {
        return startFocus(context, id, subjectId, subjectName, color, durationSeconds, breakSeconds, rounds, true);
    }

    /**
     * Starts a strict plan. A multi-round plan runs: focus, break, focus, …,
     * ending after its final focus block (no trailing break). Durations are
     * whole seconds (minimum focus 1 second). `alarmEnabled` is captured now
     * and decides whether each zero plays the alarm or stays silent. Returns
     * null when another plan is already running.
     */
    static FocusSessionStore.Session startFocus(
        Context context,
        String id,
        String subjectId,
        String subjectName,
        String color,
        int durationSeconds,
        int breakSeconds,
        int rounds,
        boolean alarmEnabled
    ) {
        synchronized (LOCK) {
            completeIfDue(context);
            FocusSessionStore.Session existing = FocusSessionStore.readActive(context);
            if (existing != null && existing.isRunning(System.currentTimeMillis())) return null;

            ensureChannels(context);
            int safeRounds = Math.max(1, Math.min(FocusSessionStore.MAX_ROUNDS, rounds));
            int safeFocus = Math.max(1, durationSeconds);
            int safeBreak = Math.max(0, breakSeconds);
            long now = System.currentTimeMillis();
            long focusMs = safeFocus * 1000L;
            long cycleMs = focusMs + safeBreak * 1000L;
            long endsAt = now + (safeRounds - 1) * cycleMs + focusMs;
            FocusSessionStore.Session session = new FocusSessionStore.Session(
                id,
                subjectId,
                subjectName,
                color,
                safeFocus,
                safeBreak,
                safeRounds,
                alarmEnabled,
                now,
                endsAt
            );
            FocusSessionStore.writeActive(context, session);
            // Schedule the first phase boundary (end of the first focus block).
            scheduleCompletionAlarm(context, session.nextTransitionAt(now));
            Intent start = new Intent(context, FocusTimerService.class).setAction(FocusTimerService.ACTION_START);
            ContextCompat.startForegroundService(context, start);
            return session;
        }
    }

    // --- completion / transition wake-up (backup for Doze) ---------------------------

    private static PendingIntent completionAlarmIntent(Context context) {
        Intent intent = new Intent(context, FocusAlarmReceiver.class).setAction(FocusAlarmReceiver.ACTION_FOCUS_ALARM);
        return PendingIntent.getBroadcast(
            context.getApplicationContext(),
            ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    /** Schedules (or replaces) the wake-up at the next focus/break boundary. */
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

    /** Cancels the completion/transition wake-up (plan finished or erased). */
    static void cancelCompletionAlarm(Context context) {
        try {
            AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarmManager != null) alarmManager.cancel(completionAlarmIntent(context));
        } catch (Exception ignored) {
            // nothing to cancel
        }
    }

    /**
     * Reboot recovery. Only ever restores the persisted active plan — it never
     * creates a new plan and never replaces or clears pending completions.
     *
     * - Plan already finished → completeIfDue queues every finished focus block,
     *   posts the completion notification and clears the active slot.
     * - Plan still running (focus or break) → due focus blocks are queued, the
     *   next transition alarm is scheduled and the foreground timer restarted.
     */
    static void restoreAfterBoot(Context context) {
        synchronized (LOCK) {
            completeIfDue(context);
            FocusSessionStore.Session active = FocusSessionStore.readActive(context);
            if (active == null) return;

            ensureChannels(context);
            long now = System.currentTimeMillis();
            scheduleCompletionAlarm(context, active.nextTransitionAt(now));
            try {
                Intent start = new Intent(context, FocusTimerService.class).setAction(FocusTimerService.ACTION_START);
                ContextCompat.startForegroundService(context, start);
            } catch (Exception ignored) {
                // Even if the OS refuses the foreground service, the alarm and
                // the accessibility service still enforce the plan.
            }
        }
    }

    /** The currently running plan, or null. Finalises an expired plan first. */
    static FocusSessionStore.Session getRunningSession(Context context) {
        completeIfDue(context);
        FocusSessionStore.Session active = FocusSessionStore.readActive(context);
        if (active != null && active.isRunning(System.currentTimeMillis())) return active;
        return null;
    }

    /**
     * Queues every focus block that has finished, then:
     * - while the plan continues (a break or a later focus round): keeps the
     *   active plan and returns false;
     * - when the final focus block is done: clears the active plan, posts the
     *   "Focus complete" notification and returns true.
     * Safe to call repeatedly from any thread / service: block ids make
     * queueing idempotent.
     */
    static boolean completeIfDue(Context context) {
        synchronized (LOCK) {
            FocusSessionStore.Session active = FocusSessionStore.readActive(context);
            if (active == null) return false;
            long now = System.currentTimeMillis();
            if (now < active.startedAt) return false;

            FocusSessionStore.appendPendingBlocks(context, active.completedFocusBlocks(now));

            if (active.isRunning(now)) return false;

            FocusSessionStore.clearActive(context);
            postCompletionNotification(context, active);
            return true;
        }
    }

    /**
     * Posts a heads-up alert when a focus block just ended (break started) or
     * a break just ended (next focus block started). Deduplicated per plan,
     * phase and round so the foreground handler and backup alarm never double
     * alert; stale transitions (app opened mid-phase) stay quiet. The first
     * focus block never alerts.
     */
    static void announcePhaseIfDue(Context context) {
        synchronized (LOCK) {
            FocusSessionStore.Session active = FocusSessionStore.readActive(context);
            if (active == null) return;
            long now = System.currentTimeMillis();
            if (!active.isRunning(now)) return;

            int phase = active.phaseAt(now);
            int round = active.currentRound(now);
            if (phase == FocusSessionStore.Session.PHASE_FOCUS && round == 1) return;

            long phaseStart = active.phaseStartedAt(now);
            if (now - phaseStart > ANNOUNCE_GRACE_MS) return;

            String key =
                active.id +
                "|" +
                (phase == FocusSessionStore.Session.PHASE_BREAK ? "break" : "focus") +
                "|" +
                round;
            if (key.equals(FocusSessionStore.readLastAnnounced(context))) return;
            FocusSessionStore.writeLastAnnounced(context, key);

            if (phase == FocusSessionStore.Session.PHASE_BREAK) {
                postBreakNotification(context, active, round);
            } else {
                postFocusResumedNotification(context, active, round);
            }
        }
    }

    /** Removes one logged focus block from the pending queue (earlier/later entries stay). */
    static void acknowledgeCompletion(Context context, String id) {
        synchronized (LOCK) {
            FocusSessionStore.removePending(context, id);
        }
    }

    /**
     * "Erase everything" on Android: stops the running strict plan, clears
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

    /**
     * Ongoing countdown notification. The remaining time is written into the
     * text and refreshed every second by FocusTimerService, so every phase
     * (focus or break) shows a fresh positive countdown instead of a system
     * chronometer that can go negative after a phase boundary.
     */
    static Notification buildOngoingNotification(Context context, FocusSessionStore.Session session) {
        long now = System.currentTimeMillis();
        boolean onBreak = session.isBreakAt(now);
        int round = session.currentRound(now);
        long phaseEndsAt = session.phaseEndsAt(now);
        String remaining = formatRemaining(phaseEndsAt - now);

        String title;
        String text;
        if (onBreak) {
            title = "Break · " + session.subjectName;
            text =
                remaining +
                " left · apps unlocked · study resumes " +
                formatClockTime(phaseEndsAt);
        } else if (session.rounds > 1) {
            title = "Focus " + round + "/" + session.rounds + " · " + session.subjectName;
            text = remaining + " left · blocked apps stay locked";
        } else {
            title = "Focus session · " + session.subjectName;
            text = remaining + " left · blocked apps stay locked";
        }

        return new NotificationCompat.Builder(context, CHANNEL_FOCUS)
            .setSmallIcon(R.drawable.ic_stat_cadence)
            .setContentTitle(title)
            .setContentText(text)
            .setShowWhen(false)
            .setUsesChronometer(false)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openAppIntent(context, 1002))
            .build();
    }

    /** Formats a positive countdown: mm:ss, or h:mm:ss from one hour up. */
    static String formatRemaining(long ms) {
        long totalSeconds = Math.max(0L, (ms + 999L) / 1000L);
        long hours = totalSeconds / 3600L;
        long minutes = (totalSeconds % 3600L) / 60L;
        long seconds = totalSeconds % 60L;
        if (hours > 0L) {
            return String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds);
        }
        return String.format(Locale.US, "%02d:%02d", minutes, seconds);
    }

    /** Human duration for notifications: "45 s", "25 min", "1 min 30 s", "1 h 5 min". */
    static String formatDuration(int totalSeconds) {
        int s = Math.max(0, totalSeconds);
        if (s == 0) return "0 s";
        if (s < 60) return s + " s";
        int h = s / 3600;
        int m = (s % 3600) / 60;
        int rem = s % 60;
        if (h > 0) {
            StringBuilder out = new StringBuilder(h + " h");
            if (m > 0) out.append(" ").append(m).append(" min");
            if (rem > 0) out.append(" ").append(rem).append(" s");
            return out.toString();
        }
        return rem > 0 ? m + " min " + rem + " s" : m + " min";
    }

    static void postCompletionNotification(Context context, FocusSessionStore.Session session) {
        String text;
        if (session.rounds > 1) {
            text =
                formatDuration(session.totalFocusSeconds()) +
                " (" +
                session.rounds +
                " × " +
                formatDuration(session.durationSeconds) +
                ") of " +
                session.subjectName +
                " logged. Nicely done.";
        } else {
            text =
                formatDuration(session.durationSeconds) +
                " of " +
                session.subjectName +
                " logged. Nicely done.";
        }
        postHeadsUp(context, session, "Finished — well done!", text);
    }

    private static void postBreakNotification(
        Context context,
        FocusSessionStore.Session session,
        int completedRound
    ) {
        long now = System.currentTimeMillis();
        String text =
            "Round " +
            completedRound +
            " of " +
            session.rounds +
            " done. Break for " +
            formatDuration(session.breakSeconds) +
            " — blocked apps are unlocked. Study resumes at " +
            formatClockTime(session.phaseEndsAt(now)) +
            ".";
        postHeadsUp(context, session, "Break time", text);
    }

    private static void postFocusResumedNotification(
        Context context,
        FocusSessionStore.Session session,
        int round
    ) {
        long now = System.currentTimeMillis();
        boolean finalRound = round >= session.rounds;
        String text =
            "Break over. Round " +
            round +
            " of " +
            session.rounds +
            " — blocked apps are locked again" +
            (finalRound
                ? " until the plan ends at "
                : " until this focus block ends at ") +
            formatClockTime(session.phaseEndsAt(now)) +
            ".";
        postHeadsUp(context, session, "Study time", text);
    }

    /** Posts Break / Study time / Finished using the alarm or silent channel from the plan. */
    private static void postHeadsUp(
        Context context,
        FocusSessionStore.Session session,
        String title,
        String text
    ) {
        try {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) return;
            ensureChannels(context);

            String channelId = session.alarmEnabled ? CHANNEL_ALARM : CHANNEL_QUIET;
            Notification notification = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_cadence)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openAppIntent(context, 1003))
                .build();
            nm.notify(NOTIFICATION_ID_DONE, notification);
        } catch (Exception ignored) {
            // Missing POST_NOTIFICATIONS on Android 13+ simply means no alert;
            // the block is still completed and logged when Cadence opens.
        }
    }

    private static PendingIntent openAppIntent(Context context, int requestCode) {
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(
            context,
            requestCode,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static String formatClockTime(long epochMs) {
        return new SimpleDateFormat("HH:mm", Locale.getDefault()).format(new Date(epochMs));
    }
}
