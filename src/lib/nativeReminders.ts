import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import type { AppData } from '../types';
import { buildReminderPlan } from './reminderPlan';

/** High-importance channel created natively by CadenceNativePlugin. */
export const REMINDER_CHANNEL_ID = 'cadence_reminders';
/** Fired after the native schedule was refreshed (for any listeners that care). */
export const RESYNC_EVENT = 'cadence:resync-reminders';

export type NativeNotificationPermission = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
export type ExactAlarmStatus = 'granted' | 'denied' | 'prompt';

export interface NativeSyncResult {
  scheduled: number;
  permission: NativeNotificationPermission;
  exact: boolean;
  error?: string;
}

export function triggerReminderResync(): void {
  try {
    window.dispatchEvent(new Event(RESYNC_EVENT));
  } catch {
    /* ignore */
  }
}

export async function getNativeNotificationPermission(): Promise<NativeNotificationPermission> {
  try {
    const status = await LocalNotifications.checkPermissions();
    return (status.display ?? 'prompt') as NativeNotificationPermission;
  } catch {
    return 'denied';
  }
}

export async function requestNativeNotificationPermission(): Promise<NativeNotificationPermission> {
  try {
    const status = await LocalNotifications.requestPermissions();
    return (status.display ?? 'denied') as NativeNotificationPermission;
  } catch {
    return 'denied';
  }
}

export async function getExactAlarmStatus(): Promise<ExactAlarmStatus> {
  try {
    const status = await LocalNotifications.checkExactNotificationSetting();
    return (status.exact_alarm ?? 'prompt') as ExactAlarmStatus;
  } catch {
    return 'prompt';
  }
}

/** Opens Android's "Alarms & reminders" screen for Cadence. Resolves when the user returns. */
export async function openExactAlarmSettings(): Promise<void> {
  try {
    await LocalNotifications.changeExactNotificationSetting();
  } catch {
    /* ignore — status is re-read afterwards */
  }
}

/** Cancels every scheduled reminder notification (does not touch the Focus timer notification). */
export async function cancelNativeReminders(): Promise<void> {
  try {
    await LocalNotifications.cancelAll();
  } catch {
    /* nothing scheduled or plugin unavailable */
  }
}

const CHUNK_SIZE = 25;

// Serialises sync runs so two quick data changes can never interleave
// cancelAll()/schedule() and leave duplicate or missing notifications.
let syncQueue: Promise<unknown> = Promise.resolve();

export function queueNativeReminderSync(
  data: AppData,
  opts: { requestPermission?: boolean } = {},
): Promise<NativeSyncResult> {
  const run = syncQueue.then(
    () => syncNativeReminders(data, opts),
    () => syncNativeReminders(data, opts),
  );
  syncQueue = run.catch(() => undefined);
  return run;
}

/**
 * Replaces the phone's scheduled reminder notifications with a fresh plan
 * built from the current data. Reminders only fire natively while the user has
 * granted notification permission and kept reminders switched on. Exact
 * alarms are used when Android allows them; otherwise inexact alarms are
 * scheduled so nothing is silently lost (Settings offers to enable exact).
 */
export async function syncNativeReminders(
  data: AppData,
  opts: { requestPermission?: boolean } = {},
): Promise<NativeSyncResult> {
  let permission = await getNativeNotificationPermission();
  if (opts.requestPermission && permission === 'prompt') {
    permission = await requestNativeNotificationPermission();
  }

  await cancelNativeReminders();

  if (!data.settings.notificationsEnabled) {
    return { scheduled: 0, permission, exact: false };
  }
  if (permission !== 'granted') {
    return { scheduled: 0, permission, exact: false };
  }

  const exact = (await getExactAlarmStatus()) === 'granted';
  const plan = buildReminderPlan(data.items, Date.now(), { events: data.events ?? [] });
  if (plan.length === 0) {
    return { scheduled: 0, permission, exact };
  }

  try {
    for (let i = 0; i < plan.length; i += CHUNK_SIZE) {
      const notifications: LocalNotificationSchema[] = plan
        .slice(i, i + CHUNK_SIZE)
        .map((p) => ({
          id: p.id,
          title: p.title,
          body: p.body,
          channelId: REMINDER_CHANNEL_ID,
          extra: { key: p.key, itemId: p.itemId, dueDate: p.dueDate, kind: p.kind },
          schedule: { at: new Date(p.at), allowWhileIdle: true },
          isExactNotification: exact,
        }));
      await LocalNotifications.schedule({ notifications });
    }
    return { scheduled: plan.length, permission, exact };
  } catch (e) {
    return {
      scheduled: 0,
      permission,
      exact,
      error: e instanceof Error ? e.message : 'Could not schedule reminders.',
    };
  }
}
