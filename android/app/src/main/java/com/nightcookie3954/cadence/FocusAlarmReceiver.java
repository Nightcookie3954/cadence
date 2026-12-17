package com.nightcookie3954.cadence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Backup wake-up for the end of a focus session (fires even in Doze when the
 * exact-alarm permission is granted). Completes the session and stops the
 * foreground timer service; the accessibility service stops blocking because
 * the active session disappears.
 */
public class FocusAlarmReceiver extends BroadcastReceiver {

    static final String ACTION_FOCUS_ALARM = "com.nightcookie3954.cadence.action.FOCUS_ALARM";

    @Override
    public void onReceive(Context context, Intent intent) {
        boolean completed = FocusSessionManager.completeIfDue(context);
        if (completed) {
            context.stopService(new Intent(context, FocusTimerService.class));
        }
    }
}
