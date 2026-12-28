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
            25 * 60,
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

    /** Writes a multi-round plan directly with a chosen start time (alarm on). */
    private FocusSessionStore.Session putIntervalActive(
        String id,
        int focusMinutes,
        int breakMinutes,
        int rounds,
        long startedAt
    ) {
        return putIntervalActive(id, focusMinutes, breakMinutes, rounds, true, startedAt);
    }

    /** Writes a multi-round plan directly with a chosen start time and alarm setting. */
    private FocusSessionStore.Session putIntervalActive(
        String id,
        int focusMinutes,
        int breakMinutes,
        int rounds,
        boolean alarmEnabled,
        long startedAt
    ) {
        return putIntervalSeconds(
            id,
            focusMinutes * 60,
            breakMinutes * 60,
            rounds,
            alarmEnabled,
            startedAt
        );
    }

    /** Writes a multi-round plan with second-level durations and a chosen start time. */
    private FocusSessionStore.Session putIntervalSeconds(
        String id,
        int focusSeconds,
        int breakSeconds,
        int rounds,
        boolean alarmEnabled,
        long startedAt
    ) {
        long focusMs = focusSeconds * 1000L;
        long cycleMs = focusMs + breakSeconds * 1000L;
        long endsAt = startedAt + (rounds - 1L) * cycleMs + focusMs;
        FocusSessionStore.Session plan = new FocusSessionStore.Session(
            id,
            "sub_" + id,
            "Maths",
            "#2f6b5e",
            focusSeconds,
            breakSeconds,
            rounds,
            alarmEnabled,
            startedAt,
            endsAt
        );
        FocusSessionStore.writeActive(app, plan);
        return plan;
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
            25 * 60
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
            15 * 60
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
            50 * 60,
            System.currentTimeMillis() - 51 * 60_000L,
            System.currentTimeMillis() - 60_000L
        );
        FocusSessionStore.writeActive(app, second);
        FocusSessionManager.completeIfDue(app);

        List<FocusSessionStore.Session> pending = FocusSessionStore.readPendingList(app);
        assertEquals(2, pending.size());
        assertEquals("first", pending.get(0).id);
        assertEquals("Maths", pending.get(0).subjectName);
        assertEquals(25 * 60, pending.get(0).durationSeconds);
        assertEquals("second", pending.get(1).id);
        assertEquals("English", pending.get(1).subjectName);
        assertEquals(50 * 60, pending.get(1).durationSeconds);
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
            25 * 60,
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
        assertEquals("Finished — well done!", String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TITLE)));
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
            25 * 60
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
        assertEquals(running.durationSeconds, after.durationSeconds);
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
            10 * 60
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
            10 * 60
        );
        assertNotNull(running);
        drainStartedServices();
        FocusSessionManager.cancelCompletionAlarm(app);

        new FocusBootReceiver().onReceive(app, new Intent("com.example.UNKNOWN_ACTION"));

        assertNull(shadowApp().getNextStartedService());
        assertEquals(0, alarms().getScheduledAlarms().size());
        assertNotNull(FocusSessionStore.readActive(app));
    }

    // --- 4. interval schedules (focus / break / focus ...) ---------------------------

    @Test
    public void intervalPlanAlternatesFocusAndBreakAndEndsAfterFinalFocus() {
        long start = 1_000_000_000L;
        FocusSessionStore.Session plan = putIntervalActive("phase_1", 45, 5, 3, start);
        long minute = 60_000L;

        assertEquals(start + 145 * minute, plan.endsAt);
        assertEquals(3, plan.rounds);
        assertEquals(5 * 60, plan.breakSeconds);
        assertEquals(135 * 60, plan.totalFocusSeconds());

        assertTrue(plan.isFocusAt(start + 10 * minute));
        assertTrue(plan.isBreakAt(start + 45 * minute));
        assertEquals(45 * minute, plan.phaseStartedAt(start + 45 * minute) - start);
        assertEquals(50 * minute, plan.phaseEndsAt(start + 45 * minute) - start);
        assertEquals(1, plan.currentRound(start + 46 * minute));
        assertTrue(plan.isFocusAt(start + 50 * minute));
        assertEquals(2, plan.currentRound(start + 50 * minute));
        assertTrue(plan.isBreakAt(start + 95 * minute));
        assertTrue(plan.isFocusAt(start + 100 * minute));
        assertEquals(3, plan.currentRound(start + 120 * minute));
        assertFalse(plan.isRunning(start + 145 * minute));
        assertEquals(start + 145 * minute, plan.endsAt);
        assertEquals(start + 45 * minute, plan.nextTransitionAt(start));
        assertEquals(start + 50 * minute, plan.nextTransitionAt(start + 46 * minute));
    }

    @Test
    public void intervalPlanQueuesFinishedBlocksDuringBreakAndKeepsRunning() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, focus 10, break 5, focus 10. 27 minutes in: break 2.
        FocusSessionStore.Session plan = putIntervalActive("interval_break", 10, 5, 3, now - 27 * 60_000L);
        assertTrue(plan.isBreakAt(now));

        assertFalse(FocusSessionManager.completeIfDue(app));
        assertNotNull(FocusSessionStore.readActive(app));
        assertEquals(Arrays.asList("interval_break:1", "interval_break:2"), pendingIds());

        List<FocusSessionStore.Session> pending = FocusSessionStore.readPendingList(app);
        assertEquals(plan.startedAt, pending.get(0).startedAt);
        assertEquals(plan.startedAt + 10 * 60_000L, pending.get(0).endsAt);
        assertEquals(plan.startedAt + 15 * 60_000L, pending.get(1).startedAt);
        assertEquals(plan.startedAt + 25 * 60_000L, pending.get(1).endsAt);
        assertEquals(1, pending.get(0).rounds);

        // Repeated reconciliation never duplicates blocks while the plan continues.
        assertFalse(FocusSessionManager.completeIfDue(app));
        assertFalse(FocusSessionManager.completeIfDue(app));
        assertEquals(Arrays.asList("interval_break:1", "interval_break:2"), pendingIds());
    }

    @Test
    public void intervalPlanCompletesAllBlocksAtTheEnd() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, 3 rounds = 40 minutes; started 41 minutes ago → finished.
        putIntervalActive("interval_done", 10, 5, 3, now - 41 * 60_000L);

        assertTrue(FocusSessionManager.completeIfDue(app));
        assertNull(FocusSessionStore.readActive(app));
        assertEquals(
            Arrays.asList("interval_done:1", "interval_done:2", "interval_done:3"),
            pendingIds()
        );

        // Completing again changes nothing.
        assertFalse(FocusSessionManager.completeIfDue(app));
        assertEquals(3, pendingIds().size());

        // One plan-level completion notification, while each block logs separately on the web side.
        List<Notification> posted = notifications().getAllNotifications();
        assertFalse(posted.isEmpty());
        Notification latest = posted.get(posted.size() - 1);
        assertEquals("Finished — well done!", String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TITLE)));
        String text = String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TEXT));
        assertTrue(text.contains("30 min (3 × 10 min) of Maths logged"));
    }

    @Test
    public void startFocusStoresIntervalPlanAndSchedulesFirstBreak() {
        FocusSessionStore.Session plan = FocusSessionManager.startFocus(
            app,
            "interval_start",
            "sub_interval",
            "Physics",
            "#7c5496",
            45 * 60,
            5 * 60,
            3
        );
        assertNotNull(plan);
        assertEquals(45 * 60, plan.durationSeconds);
        assertEquals(5 * 60, plan.breakSeconds);
        assertEquals(3, plan.rounds);
        assertEquals(145 * 60_000L, plan.endsAt - plan.startedAt);

        FocusSessionStore.Session stored = FocusSessionStore.readActive(app);
        assertNotNull(stored);
        assertEquals(5 * 60, stored.breakSeconds);
        assertEquals(3, stored.rounds);

        // The alarm wakes at the first focus-block end, not at the plan's final end.
        assertEquals(1, alarms().getScheduledAlarms().size());
        assertEquals(plan.startedAt + 45 * 60_000L, alarms().peekNextScheduledAlarm().triggerAtTime);
    }

    @Test
    public void bootDuringBreakReschedulesAlarmForBreakEndAndRestartsService() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, focus 10 = 25 min; started 12 min ago → in break 1 (ends at +15 min).
        FocusSessionStore.Session plan = putIntervalActive("interval_boot", 10, 5, 2, now - 12 * 60_000L);
        drainStartedServices();
        FocusSessionManager.cancelCompletionAlarm(app);
        assertEquals(0, alarms().getScheduledAlarms().size());

        broadcastBootCompleted();

        FocusSessionStore.Session after = FocusSessionStore.readActive(app);
        assertNotNull(after);
        assertEquals(plan.id, after.id);
        assertEquals(plan.endsAt, after.endsAt);
        assertEquals(5 * 60, after.breakSeconds);
        assertEquals(2, after.rounds);

        // The alarm is for the end of the current break, not for the plan's final end.
        assertEquals(1, alarms().getScheduledAlarms().size());
        long alarmAt = alarms().peekNextScheduledAlarm().triggerAtTime;
        long breakEndsAt = plan.startedAt + 15 * 60_000L;
        assertEquals(breakEndsAt, alarmAt);
        assertTrue("Break-end alarm must fire before the plan ends", alarmAt < plan.endsAt);

        Intent started = shadowApp().getNextStartedService();
        assertNotNull("Running interval plan must restart FocusTimerService", started);
        assertEquals(FocusTimerService.class.getName(), started.getComponent().getClassName());
    }

    @Test
    public void phaseAlertsAnnounceBreakStartAndFocusResumeOnce() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, 2 rounds. Started 10 min ago → break 1 just began.
        putIntervalActive("interval_alert", 10, 5, 2, now - 10 * 60_000L);
        FocusSessionManager.announcePhaseIfDue(app);
        FocusSessionManager.announcePhaseIfDue(app); // deduplicated

        List<Notification> posted = notifications().getAllNotifications();
        assertEquals(1, posted.size());
        assertEquals("Break time", String.valueOf(posted.get(0).extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertEquals(FocusSessionManager.CHANNEL_ALARM, posted.get(0).getChannelId());
        assertTrue(
            String.valueOf(posted.get(0).extras.getCharSequence(Notification.EXTRA_TEXT)).contains("blocked apps are unlocked")
        );

        // A second plan started 15 min ago is just entering focus round 2.
        putIntervalActive("interval_resume", 10, 5, 2, System.currentTimeMillis() - 15 * 60_000L);
        FocusSessionManager.announcePhaseIfDue(app);
        FocusSessionManager.announcePhaseIfDue(app);

        posted = notifications().getAllNotifications();
        assertFalse(posted.isEmpty());
        Notification resumed = posted.get(posted.size() - 1);
        assertEquals(
            "Study time",
            String.valueOf(resumed.extras.getCharSequence(Notification.EXTRA_TITLE))
        );
        assertEquals(FocusSessionManager.CHANNEL_ALARM, resumed.getChannelId());
        assertTrue(
            String.valueOf(resumed.extras.getCharSequence(Notification.EXTRA_TEXT)).contains("blocked apps are locked again")
        );
    }

    @Test
    public void ongoingNotificationShowsFreshPositiveCountdownForFocusAndBreak() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, 2 rounds. Started 2 min ago → focus round 1.
        FocusSessionStore.Session focusPlan = putIntervalActive("countdown_focus", 10, 5, 2, now - 2 * 60_000L);
        Notification focus = FocusSessionManager.buildOngoingNotification(app, focusPlan);
        String focusTitle = String.valueOf(focus.extras.getCharSequence(Notification.EXTRA_TITLE));
        String focusText = String.valueOf(focus.extras.getCharSequence(Notification.EXTRA_TEXT));
        assertTrue(focusTitle.contains("Focus 1/2"));
        assertTrue(focusText.matches("\\d{2}:\\d{2} left · blocked apps stay locked"));
        assertFalse(focus.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER));
        assertFalse(focusText.contains("-"));

        // Started 12 min ago → break after round 1, with a fresh break countdown.
        FocusSessionStore.Session breakPlan = putIntervalActive("countdown_break", 10, 5, 2, now - 12 * 60_000L);
        Notification onBreak = FocusSessionManager.buildOngoingNotification(app, breakPlan);
        String breakTitle = String.valueOf(onBreak.extras.getCharSequence(Notification.EXTRA_TITLE));
        String breakText = String.valueOf(onBreak.extras.getCharSequence(Notification.EXTRA_TEXT));
        assertTrue(breakTitle.startsWith("Break · "));
        assertTrue(breakText.matches("\\d{2}:\\d{2} left · apps unlocked · study resumes \\d{2}:\\d{2}"));
        assertFalse(onBreak.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER));
        assertFalse(breakText.contains("-"));
    }

    @Test
    public void formatRemainingIsAlwaysPositiveAndScalable() {
        assertEquals("05:00", FocusSessionManager.formatRemaining(5 * 60_000L));
        assertEquals("00:01", FocusSessionManager.formatRemaining(1L));
        assertEquals("1:00:00", FocusSessionManager.formatRemaining(60 * 60_000L));
        assertEquals("00:00", FocusSessionManager.formatRemaining(-5_000L));
    }

    @Test
    public void alarmDisabledUsesSilentChannelForBreakAndFinishedNotices() {
        long now = System.currentTimeMillis();
        // Focus 10, break 5, 2 rounds; started 10 min ago → just entered break 1.
        putIntervalActive("quiet_break", 10, 5, 2, false, now - 10 * 60_000L);
        FocusSessionManager.announcePhaseIfDue(app);

        List<Notification> posted = notifications().getAllNotifications();
        assertEquals(1, posted.size());
        assertEquals("Break time", String.valueOf(posted.get(0).extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertEquals(FocusSessionManager.CHANNEL_QUIET, posted.get(0).getChannelId());

        // A finished plan with the alarm off also uses the silent channel.
        putIntervalActive("quiet_done", 10, 5, 2, false, now - 31 * 60_000L);
        assertTrue(FocusSessionManager.completeIfDue(app));
        posted = notifications().getAllNotifications();
        Notification finished = posted.get(posted.size() - 1);
        assertEquals("Finished — well done!", String.valueOf(finished.extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertEquals(FocusSessionManager.CHANNEL_QUIET, finished.getChannelId());

        // While a plan with the alarm on uses the alarm channel.
        putIntervalActive("alarm_break", 10, 5, 2, true, System.currentTimeMillis() - 10 * 60_000L);
        FocusSessionManager.announcePhaseIfDue(app);
        posted = notifications().getAllNotifications();
        assertEquals(FocusSessionManager.CHANNEL_ALARM, posted.get(posted.size() - 1).getChannelId());
    }

    @Test
    public void startFocusCapturesAlarmSettingWhenPlanStarts() {
        FocusSessionStore.Session off = FocusSessionManager.startFocus(
            app,
            "alarm_off",
            "sub_off",
            "Maths",
            "#2f6b5e",
            25 * 60,
            0,
            1,
            false
        );
        assertNotNull(off);
        assertFalse(off.alarmEnabled);
        FocusSessionStore.Session stored = FocusSessionStore.readActive(app);
        assertNotNull(stored);
        assertFalse(stored.alarmEnabled);
        assertFalse(FocusSessionStore.Session.fromJson(stored.toJson().toString()).alarmEnabled);

        FocusSessionStore.clearAllSessions(app);
        FocusSessionStore.Session on = FocusSessionManager.startFocus(
            app,
            "alarm_on",
            "sub_on",
            "Maths",
            "#2f6b5e",
            25 * 60
        );
        assertNotNull(on);
        assertTrue(on.alarmEnabled);
        assertTrue(FocusSessionStore.Session.fromJson(on.toJson().toString()).alarmEnabled);
    }

    // --- 5. second-level plans (v0.6.1) ---------------------------------------------

    @Test
    public void secondLevelPlanLogsShortBlocksAndFormatsDurations() {
        long now = System.currentTimeMillis();
        // Focus 10 s, break 5 s, 2 rounds = 25 s; started 26 s ago → finished.
        putIntervalSeconds("second_done", 10, 5, 2, true, now - 26_000L);

        assertTrue(FocusSessionManager.completeIfDue(app));
        assertNull(FocusSessionStore.readActive(app));
        assertEquals(Arrays.asList("second_done:1", "second_done:2"), pendingIds());
        List<FocusSessionStore.Session> pending = FocusSessionStore.readPendingList(app);
        assertEquals(10, pending.get(0).durationSeconds);
        assertEquals(10, pending.get(1).durationSeconds);
        assertEquals(pending.get(0).startedAt + 10_000L, pending.get(0).endsAt);
        assertEquals(pending.get(1).startedAt + 10_000L, pending.get(1).endsAt);

        Notification latest = notifications().getAllNotifications().get(
            notifications().getAllNotifications().size() - 1
        );
        assertEquals("Finished — well done!", String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertTrue(
            String.valueOf(latest.extras.getCharSequence(Notification.EXTRA_TEXT))
                .contains("20 s (2 × 10 s) of Maths logged")
        );
        assertEquals("10 s", FocusSessionManager.formatDuration(10));
        assertEquals("1 min 30 s", FocusSessionManager.formatDuration(90));
        assertEquals("1 h 5 min 10 s", FocusSessionManager.formatDuration(3910));
    }

    @Test
    public void secondLevelBreakAndStudyAlertsUseSeconds() {
        long now = System.currentTimeMillis();
        // Focus 10 s, break 5 s, 2 rounds; started 10 s ago → just entered break 1.
        putIntervalSeconds("second_break", 10, 5, 2, true, now - 10_000L);
        FocusSessionManager.announcePhaseIfDue(app);

        Notification breakAlert = notifications().getAllNotifications().get(0);
        assertEquals("Break time", String.valueOf(breakAlert.extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertTrue(
            String.valueOf(breakAlert.extras.getCharSequence(Notification.EXTRA_TEXT)).contains("Break for 5 s")
        );
        Notification ongoing = FocusSessionManager.buildOngoingNotification(
            app,
            FocusSessionStore.readActive(app)
        );
        assertTrue(
            String.valueOf(ongoing.extras.getCharSequence(Notification.EXTRA_TEXT))
                .matches("00:0[0-5] left · apps unlocked · study resumes \\d{2}:\\d{2}")
        );

        // Started 15 s ago → break just ended and round 2 is starting.
        putIntervalSeconds("second_study", 10, 5, 2, true, System.currentTimeMillis() - 15_000L);
        FocusSessionManager.announcePhaseIfDue(app);
        List<Notification> posted = notifications().getAllNotifications();
        Notification studyAlert = posted.get(posted.size() - 1);
        assertEquals("Study time", String.valueOf(studyAlert.extras.getCharSequence(Notification.EXTRA_TITLE)));
        assertTrue(
            String.valueOf(studyAlert.extras.getCharSequence(Notification.EXTRA_TEXT)).contains("Round 2 of 2")
        );
    }

    @Test
    public void legacyMinutesJsonStillLoadsAsSeconds() {
        long start = System.currentTimeMillis() - 60_000L;
        long end = start + 145 * 60_000L;
        String legacyJson =
            "{\"id\":\"legacy_min\",\"subjectId\":\"sub_legacy\",\"subjectName\":\"Maths\"," +
            "\"color\":\"#2f6b5e\",\"durationMinutes\":45,\"breakMinutes\":5,\"rounds\":3," +
            "\"alarmEnabled\":false,\"startedAt\":" + start + ",\"endsAt\":" + end + "}";
        app
            .getSharedPreferences("cadence_focus", Context.MODE_PRIVATE)
            .edit()
            .putString("active_session", legacyJson)
            .commit();

        FocusSessionStore.Session migrated = FocusSessionStore.readActive(app);
        assertNotNull(migrated);
        assertEquals(45 * 60, migrated.durationSeconds);
        assertEquals(5 * 60, migrated.breakSeconds);
        assertEquals(3, migrated.rounds);
        assertFalse(migrated.alarmEnabled);
        assertEquals(end, migrated.endsAt);
    }
}
