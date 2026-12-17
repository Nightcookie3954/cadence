import { useEffect, useRef, useState } from 'react';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Item } from '../types';
import { useApp } from '../store/AppStore';
import { collectDueReminders, itemReminderBody } from '../lib/reminders';
import { currentPermission, showSystemNotification } from '../lib/notifications';
import { todayStr } from '../lib/dates';
import { isNativePlatform } from '../lib/cadenceNative';
import {
  queueNativeReminderSync,
  RESYNC_EVENT,
} from '../lib/nativeReminders';

/** Shape shown in the in-app reminder toast stack. */
export interface ReminderToast {
  key: string;
  title: string;
  body: string;
}

export function reminderBody(item: Item, today: string = todayStr()): string {
  return itemReminderBody(item, today);
}

/**
 * Reminder engine.
 *
 * - In the web/PWA build, reminders are checked while Cadence is open, when
 *   it regains focus, and every 20 seconds (in-app toasts + optional system
 *   notifications).
 * - In the Android build, real local notifications are scheduled on the phone
 *   for every Deadline and Recurring reminder, so they fire in the background
 *   even when Cadence is closed. Live delivery while the app is open is
 *   mirrored into the in-app toast stack.
 */
export function useReminderEngine(): { reminders: ReminderToast[]; dismiss: (key: string) => void } {
  const { data, dispatch } = useApp();
  const [reminders, setReminders] = useState<ReminderToast[]>([]);
  const dataRef = useRef(data);
  dataRef.current = data;
  const deliveredRef = useRef<Set<string>>(new Set());
  const firstNativeSync = useRef(true);
  const native = isNativePlatform();

  // -------------------------------------------------------------------------
  // Web / PWA: in-page reminder checks
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (native) return;

    const check = () => {
      const d = dataRef.current;
      if (!d.settings.notificationsEnabled) return;
      const now = Date.now();
      const due = collectDueReminders(
        d.items,
        d.firedReminders,
        now,
        d.events ?? [],
      ).filter((r) => !deliveredRef.current.has(r.key));
      if (due.length === 0) return;

      for (const r of due) deliveredRef.current.add(r.key);
      dispatch({ type: 'markRemindersFired', keys: due.map((r) => r.key), at: now });

      const additions: ReminderToast[] = due.map((r) => ({
        key: r.key,
        title: r.event ? r.event.title || 'Event' : r.item.title.trim() || 'Reminder',
        body: r.event ? r.body : reminderBody(r.item),
      }));
      setReminders((prev) => [...prev.filter((p) => !additions.some((a) => a.key === p.key)), ...additions]);

      if (currentPermission() === 'granted') {
        for (const r of due) {
          const title = r.event ? r.event.title || 'Event' : r.item.title.trim() || 'Reminder';
          const body = r.event ? r.body : reminderBody(r.item);
          void showSystemNotification(title, body, r.key);
        }
      }
    };

    check();
    const interval = window.setInterval(check, 20_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [
    native,
    dispatch,
    data.items,
    data.events,
    data.calendars,
    data.firedReminders,
    data.settings.notificationsEnabled,
  ]);

  // -------------------------------------------------------------------------
  // Android: mirror live notifications into in-app toasts
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!native) return;
    let alive = true;
    let handle: { remove: () => Promise<void> | void } | null = null;

    void (async () => {
      try {
        const h = await LocalNotifications.addListener('localNotificationReceived', (notification) => {
          const extra = (notification.extra ?? {}) as Record<string, unknown>;
          const key =
            typeof extra.key === 'string' ? extra.key : `native|${notification.id}|${notification.title}`;
          const toast: ReminderToast = {
            key,
            title: notification.title || 'Reminder',
            body: notification.body || '',
          };
          setReminders((prev) => [...prev.filter((p) => p.key !== key), toast]);
          dispatch({ type: 'markRemindersFired', keys: [key], at: Date.now() });
        });
        if (alive) handle = h as unknown as { remove: () => void };
        else void h.remove();
      } catch {
        /* native plugin not available */
      }
    })();

    return () => {
      alive = false;
      if (handle) void handle.remove();
    };
  }, [native, dispatch]);

  // -------------------------------------------------------------------------
  // Android: keep the phone's scheduled notifications in sync with the data
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!native) return;

    const run = (requestPermission: boolean) => {
      void queueNativeReminderSync(dataRef.current, { requestPermission });
    };

    const timer = window.setTimeout(() => {
      const ask = firstNativeSync.current;
      firstNativeSync.current = false;
      run(ask);
    }, 350);

    const onVisible = () => {
      if (document.visibilityState === 'visible') run(false);
    };
    const onResync = () => run(false);

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener(RESYNC_EVENT, onResync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener(RESYNC_EVENT, onResync);
    };
    // Re-sync whenever items, events, calendars or the reminders setting change.
  }, [
    native,
    data.items,
    data.events,
    data.calendars,
    data.settings.notificationsEnabled,
  ]);

  const dismiss = (key: string) => setReminders((prev) => prev.filter((r) => r.key !== key));

  return { reminders, dismiss };
}
