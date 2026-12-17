package com.nightcookie3954.cadence;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.shadows.ShadowApplication;
import org.robolectric.shadows.ShadowNotificationManager;

/**
 * Focused JVM tests for the native strict-Focus lifecycle:
 * erase, pending-completion queue, reboot restore and acknowledgement.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class FocusLifecycleTest {

    private Application app;

    @Before
    public void setUp() {
        app = RuntimeEnvironment.getApplication();
        FocusSessionStore.clearAllSessions(app);
        FocusSessionManager.cancelCompletionAlarm(app);
        drainStartedServices();
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancelAll();
    }

    // --- helpers -----------------------------------------------------------------

    /** Puts an already-expired session directly in the active slot (simulating time passing). */
    private FocusSessionStore.Session putExpiredActive(String id) {
        long now = System.currentTimeMillis();
        FocusSessionStore.Session expired = new FocusSessionStore.Session(
            id,
            "sub_" + id,
            "Maths",
            "#2f6b5e",
            25,
            now - 26 * 60_000L,
            now - 60_000L
        );
        FocusSessionStore.writeActive(app, expired);
        return expired;
    }

    private List<String> pendingIds() {
        List<String> ids = new ArrayList<>();
        for (FocusSessionStore.Session s : FocusSessionStore.readPendingList(app)) ids.add(s.id);
        return ids;
    }

    private ShadowAlarmManager alarms() {
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        return Shadows.shadowOf(am);
    }

    private ShadowNotificationManager notifications() {
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        return Shadows.shadowOf(nm);
    }

    private ShadowApplication shadowApp() {
        return Shadows.shadowOf(app);
    }

    private void drainStartedServices() {
        while (shadowApp().getNextStartedService() != null) {
            // discard
        }
    }

    private void broadcastBootCompleted() {
        new FocusBootReceiver().onReceive(app, new Intent(Intent.ACTION_BOOT_COMPLETED));
    }

    // --- 1. erase ------------------------------------------------------------------

    @Test
    public void eraseClearsActiveAndPendingSessionsAndCancelsTimerAndAlarm() {
        // Two finished sessions waiting in the pending queue.
        putExpiredActive("old_1");
        assertTrue(FocusSessionManager.completeIfDue(app));
        putExpiredActive("old_2");
        assertTrue(FocusSessionManager.completeIfDue(app));

        // One running session (schedules the alarm and asks for the foreground service).
        FocusSessionStore.Session running = FocusSessionManager.startFocus(
            app,
            "active_1",
            "sub_active",
            "History",
            "#b6542f",
            25
        );
        assertNotNull(running);
        assertEquals(Arrays.asList("old_1", "old_2"), pendingIds());
        assertEquals(1, alarms().getScheduledAlarms().size());
        drainStartedServices(); // ignore the start request from startFocus

        // Track that the accessibility service is told to drop any visible lock overlay.
        shadowApp().clearBroadcastIntents();

        FocusSessionManager.clearFocusState(app);

        // Active + pending are gone: no session can keep blocking apps afterwards.
        assertNull(FocusSessionStore.readActive(app));
        assertTrue(FocusSessionStore.readPendingList(app).isEmpty());
        assertFalse(FocusSessionManager.completeIfDue(app)); // nothing left to complete

        // The completion alarm is cancelled and the foreground service is stopped.
        assertEquals(0, alarms().getScheduledAlarms().size());
        Intent stopped = shadowApp().getNextStoppedService();
        assertNotNull("Erase must stop FocusTimerService", stopped);
        assertEquals(FocusTimerService.class.getName(), stopped.getComponent().getClassName());

        // A package-scoped "clear focus" broadcast is sent so an on-screen lock disappears now.
        boolean sawClearBroadcast = false;
        for (Intent intent : shadowApp().getBroadcastIntents()) {
            if (
                NoTimeLeftAccessibilityService.ACTION_CLEAR_FOCUS.equals(intent.getAction()) &&
                app.getPackageName().equals(intent.getPackage())
            ) {
                sawClearBroadcast = true;
            }
        }
        assertTrue("Erase must broadcast to dismiss any visible focus lock", sawClearBroadcast);
    }

    @Test
    public void eraseOnEmptyStateIsSafe() {
        FocusSessionManager.clearFocusState(app);
        assertNull(FocusSessionStore.readActive(app));
        assertTrue(FocusSessionStore.readPendingList(app).isEmpty());
        assertEquals(0, alarms().getScheduledAlarms().size());
    }

    // --- 2. pending completion queue ------------------------------------------------

    @Test
    public void multipleCompletedSessionsAreAllPreservedAndAcknowledgedIndividually() {
        putExpiredActive("s1");
        assertTrue(FocusSessionManager.completeIfDue(app));
        putExpiredActive("s2");
        assertTrue(FocusSessionManager.completeIfDue(app));
        putExpiredActive("s3");
        assertTrue(FocusSessionManager.completeIfDue(app));

        // None overwrote an earlier session.
        assertEquals(Arrays.asList("s1", "s2", "s3"), pendingIds());
        assertNull(FocusSessionStore.readActive(app));

        // Completing again changes nothing.
        assertFalse(FocusSessionManager.completeIfDue(app));
        assertEquals(Arrays.asList("s1", "s2", "s3"), pendingIds());

        // Appending the same session id again is de-duplicated.
        FocusSessionStore.appendPending(app, FocusSessionStore.readPendingList(app).get(1));
        assertEquals(Arrays.asList("s1", "s2", "s3"), pendingIds());

        // Starting a new strict session never clears the pending queue.
        FocusSessionStore.Session next = FocusSessionManager.startFocus(
            app,
            "s4",
            "sub_s4",
            "Physics",
            "#7c5496",
            15
        );
        assertNotNull(next);
        assertEquals(Arrays.asList("s1", "s2", "s3"), pendingIds());
        assertEquals("s4", FocusSessionStore.readActive(app).id);

        // Acknowledge each session individually: others stay untouched.
        FocusSessionManager.acknowledgeCompletion(app, "s2");
        assertEquals(Arrays.asList("s1", "s3"), pendingIds());

        // Repeated acknowledgement is idempotent.
        FocusSessionManager.acknowledgeCompletion(app, "s2");
        FocusSessionManager.acknowledgeCompletion(app, "s2");
        assertEquals(Arrays.asList("s1", "s3"), pendingIds());

        FocusSessionManager.acknowledgeCompletion(app, "s1");
        assertEquals(Arrays.asList("s3"), pendingIds());
        FocusSessionManager.acknowledgeCompletion(app, "s3");
        assertTrue(pendingIds().isEmpty());

        // Unknown ids are harmless and acknowledging never touches the active session.
        FocusSessionManager.acknowledgeCompletion(app, "does_not_exist");
        FocusSessionManager.acknowledgeCompletion(app, null);
        assertTrue(pendingIds().isEmpty());
        assertEquals("s4", FocusSessionStore.readActive(app).id);
    }

    @Test
    public void queuedSessionsKeepTheirOwnDataAndOrder() {
        putExpiredActive("first");
        FocusSessionManager.completeIfDue(app);
        FocusSessionStore.Session second = new FocusSessionStore.Session(
            "second",
            "sub_second",
            "English",
            "#3f5f9e",
            50,
            System.currentTimeMillis() - 51 * 60_000L,
            System.currentTimeMillis() - 60_000L
        );
        FocusSessionStore.writeActive(app, second);
        FocusSessionManager.completeIfDue(app);

        List<FocusSessionStore.Session> pending = FocusSessionStore.readPendingList(app);
        assertEquals(2, pending.size());
        assertEquals("first", pending.get(0).id);
        assertEquals("Maths", pending.get(0).subjectName);
        assertEquals(25, pending.get(0).durationMinutes);
        assertEquals("second", pending.get(1).id);
        assertEquals("English", pending.get(1).subjectName);
        assertEquals(50, pending.get(1).durationMinutes);
        assertEquals(second.startedAt, pending.get(1).startedAt);
        assertEquals(second.endsAt, pending.get(1).endsAt);
    }

    @Test
    public void legacySinglePendingCompletionFromV020IsMigratedIntoTheQueue() {
        long now = System.currentTimeMillis();
        FocusSessionStore.Session legacy = new FocusSessionStore.Session(
            "legacy_1",
            "sub",
            "Maths",
            "#2f6b5e",
            25,
            now - 30 * 60_000L,
            now - 5 * 60_000L
        );
        app
            .getSharedPreferences("cadence_focus", Context.MODE_PRIVATE)
            .edit()
            .putString("pending_completion", legacy.toJson().toString())
            .commit();

        assertEquals(Arrays.asList("legacy_1"), pendingIds());
        // Migration is stable when read again.
        assertEquals(Arrays.asList("legacy_1"), pendingIds());
        FocusSessionManager.acknowledgeCompletion(app, "legacy_1");
        assertTrue(pendingIds().isEmpty());
    }

    // --- 3. reboot restore ------------------------------------------------------------

    @Test
    public void bootWithExpiredSessionMovesItToPendingAndPostsCompletionNotification() {
        // An earlier pending completion must survive the boot completion.
        putExpiredActive("earlier");
        assertTrue(FocusSessionManager.completeIfDue(app));
        drainStartedServices();

        FocusSessionStore.Session expired = putExpiredActive("expired_on_boot");
        broadcastBootCompleted();

        // Expired session left the active slot and joined the pending queue in order.
        assertNull(FocusSessionStore.readActive(app));
        assertEquals(Arrays.asList("earlier", "expired_on_boot"), pendingIds());

        // No foreground service start and no alarm were scheduled for an expired session.
        assertNull("Expired boot session must not restart FocusTimerService", shadowApp().getNextStartedService());
        assertEquals(0, alarms().getScheduledAlarms().size());

        // Completion notification was posted for the expired session.
        List<Notification> posted = notifications().getAllNotifications();
        assertFalse("Completion notification must be posted", posted.isEmpty());
        Notification latest = posted.get(posted.size() - 1);
        assertEquals("Focus complete", String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TITLE)));
        String text = String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TEXT));
        assertTrue(text.contains("25 min of " + expired.subjectName + " logged"));
    }

    @Test
    public void bootWithRunningSessionReschedulesAlarmAndRestartsServiceWithoutReplacingIt() {
        // Existing pending work stays exactly as it was.
        putExpiredActive("earlier");
        assertTrue(FocusSessionManager.completeIfDue(app));

        FocusSessionStore.Session running = FocusSessionManager.startFocus(
            app,
            "running_1",
            "sub_running",
            "Physics",
            "#7c5496",
            25
        );
        assertNotNull(running);

        // Simulate a clean reboot: no live service, no alarm in the AlarmManager.
        drainStartedServices();
        FocusSessionManager.cancelCompletionAlarm(app);
        assertEquals(0, alarms().getScheduledAlarms().size());

        broadcastBootCompleted();

        // The persisted session is restored untouched — not recreated or replaced.
        FocusSessionStore.Session after = FocusSessionStore.readActive(app);
        assertNotNull(after);
        assertEquals("running_1", after.id);
        assertEquals(running.subjectId, after.subjectId);
        assertEquals(running.subjectName, after.subjectName);
        assertEquals(running.color, after.color);
        assertEquals(running.durationMinutes, after.durationMinutes);
        assertEquals(running.startedAt, after.startedAt);
        assertEquals(running.endsAt, after.endsAt);
        assertEquals(Arrays.asList("earlier"), pendingIds());

        // The foreground timer service is restarted.
        Intent started = shadowApp().getNextStartedService();
        assertNotNull("Running boot session must restart FocusTimerService", started);
        assertEquals(FocusTimerService.class.getName(), started.getComponent().getClassName());
        assertEquals(FocusTimerService.ACTION_START, started.getAction());

        // The completion alarm is rescheduled for the original end time.
        assertEquals(1, alarms().getScheduledAlarms().size());
        assertEquals(running.endsAt, alarms().peekNextScheduledAlarm().triggerAtTime);
    }

    @Test
    public void bootWithNoActiveSessionDoesNothing() {
        putExpiredActive("earlier");
        assertTrue(FocusSessionManager.completeIfDue(app));
        drainStartedServices();

        broadcastBootCompleted();

        // No session was created, nothing was queued or cleared, no service/alarm was touched.
        assertNull(FocusSessionStore.readActive(app));
        assertEquals(Arrays.asList("earlier"), pendingIds());
        assertNull(shadowApp().getNextStartedService());
        assertEquals(0, alarms().getScheduledAlarms().size());
    }

    @Test
    public void bootWithQuickBootActionRestoresTheSameWay() {
        FocusSessionStore.Session running = FocusSessionManager.startFocus(
            app,
            "quickboot_1",
            "sub_q",
            "Maths",
            "#2f6b5e",
            10
        );
        assertNotNull(running);
        drainStartedServices();
        FocusSessionManager.cancelCompletionAlarm(app);

        new FocusBootReceiver().onReceive(app, new Intent("android.intent.action.QUICKBOOT_POWERON"));

        FocusSessionStore.Session after = FocusSessionStore.readActive(app);
        assertNotNull(after);
        assertEquals("quickboot_1", after.id);
        assertEquals(running.startedAt, after.startedAt);
        assertEquals(running.endsAt, after.endsAt);
        assertNotNull(shadowApp().getNextStartedService());
        assertEquals(running.endsAt, alarms().peekNextScheduledAlarm().triggerAtTime);
    }

    @Test
    public void bootReceiverIgnoresUnknownActions() {
        FocusSessionStore.Session running = FocusSessionManager.startFocus(
            app,
            "spoof_1",
            "sub_spoof",
            "Maths",
            "#2f6b5e",
            10
        );
        assertNotNull(running);
        drainStartedServices();
        FocusSessionManager.cancelCompletionAlarm(app);

        new FocusBootReceiver().onReceive(app, new Intent("com.example.UNKNOWN_ACTION"));

        assertNull(shadowApp().getNextStartedService());
        assertEquals(0, alarms().getScheduledAlarms().size());
        assertNotNull(FocusSessionStore.readActive(app));
    }
}
