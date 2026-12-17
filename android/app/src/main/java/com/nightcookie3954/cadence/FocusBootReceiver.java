package com.nightcookie3954.cadence;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Restores a persisted strict Focus session after the phone reboots (or after
 * an OEM quick-boot / app update replaces the process).
 *
 * It never creates a session and never overwrites pending completions:
 * - expired session → moved to the pending queue + "Focus complete" notification
 * - still-running session → completion alarm rescheduled + foreground timer restarted
 * - no active session → does nothing
 */
public class FocusBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (
            !Intent.ACTION_BOOT_COMPLETED.equals(action) &&
            !"android.intent.action.QUICKBOOT_POWERON".equals(action) &&
            !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
        ) {
            return;
        }
        FocusSessionManager.restoreAfterBoot(context);
    }
}
