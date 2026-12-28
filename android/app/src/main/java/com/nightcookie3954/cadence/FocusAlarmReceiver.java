package com.nightcookie3954.cadence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * Backup wake-up for a focus/break boundary (fires even in Doze when the
 * exact-alarm permission is granted). Queues finished focus blocks; when the
 * plan continues it announces the new phase, schedules the next boundary and
 * restarts the foreground timer. When the final focus block ends it stops the
 * service and the accessibility service stops blocking because the active
 * plan disappears.
 */
public class FocusAlarmReceiver extends BroadcastReceiver {

    static final String ACTION_FOCUS_ALARM = "com.nightcookie3954.cadence.action.FOCUS_ALARM";

    @Override
    public void onReceive(Context context, Intent intent) {
        FocusSessionManager.completeIfDue(context);
        FocusSessionStore.Session active = FocusSessionStore.readActive(context);
        long now = System.currentTimeMillis();
        if (active == null || !active.isRunning(now)) {
            context.stopService(new Intent(context, FocusTimerService.class));
            return;
        }

        FocusSessionManager.announcePhaseIfDue(context);
        FocusSessionManager.scheduleCompletionAlarm(context, active.nextTransitionAt(now));
        try {
            Intent start = new Intent(context, FocusTimerService.class).setAction(FocusTimerService.ACTION_START);
            ContextCompat.startForegroundService(context, start);
        } catch (Exception ignored) {
            // The backup alarm for the next boundary and the accessibility
            // service still keep the plan moving even if the service restart fails.
        }
    }
}
