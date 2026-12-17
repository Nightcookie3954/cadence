import type { Item, ItemKind } from '../types';
import { advanceOnce } from './recurrence';
import { addDays, diffDays, dueTimestamp, formatFriendly, toDateStr } from './dates';

/** Reminder notifications get ids in this range so they never clash with others. */
export const REMINDER_NOTIFICATION_BASE_ID = 710_000;
/** Recurring routines are scheduled this many days ahead (topped up on every app open). */
export const REMINDER_HORIZON_DAYS = 90;
/** Safety cap on how many notifications we hand to Android at once. */
export const MAX_REMINDER_NOTIFICATIONS = 200;
const MAX_OCCURRENCES_PER_ITEM = 400;
/** Ignore reminders whose moment is essentially "now" so we don't schedule missed ones. */
const MIN_LEAD_MS = 2000;

export interface PlannedReminder {
  /** Stable numeric id for Android's alarm/notification store. */
  id: number;
  /** Same key format as reminderKey(): item|dueDate|offset. */
  key: string;
  itemId: string;
  kind: ItemKind;
  title: string;
  body: string;
  /** Epoch milliseconds when the notification should fire. */
  at: number;
  /** The occurrence's due date (YYYY-MM-DD). */
  dueDate: string;
}

export interface ReminderPlanOptions {
  horizonDays?: number;
  maxNotifications?: number;
}

/**
 * Notification copy written from the perspective of the delivery moment:
 * "Due today at 14:00.", "Due tomorrow at 09:00.", "Due Sunday at 14:00." …
 */
export function reminderNotificationBody(
  dueDate: string,
  dueTime: string | null,
  atMs: number,
): string {
  const deliveryDay = toDateStr(new Date(atMs));
  const delta = diffDays(dueDate, deliveryDay);
  const timePart = dueTime ? ` at ${dueTime}` : '';
  if (delta <= 0) return `Due today${timePart}.`;
  if (delta === 1) return `Due tomorrow${timePart}.`;
  return `Due ${formatFriendly(dueDate, deliveryDay)}${timePart}.`;
}

/**
 * Builds the full list of future local notifications for Deadlines and
 * Recurring items.
 *
 * - One-off deadlines: a single notification at dueMoment − offset (no horizon
 *   limit — a deadline two years away still gets its reminder).
 * - Recurring routines: every occurrence within the horizon whose reminder
 *   moment lies in the future. Overdue routines roll forward automatically, so
 *   a missed occurrence never produces a burst of stale notifications.
 * - Reminder timing comes only from the item: the user's offset (preset or
 *   custom) and either the due time or the user's chosen reminder time.
 */
export function buildReminderPlan(
  items: Item[],
  nowMs: number,
  opts: ReminderPlanOptions = {},
): PlannedReminder[] {
  const horizonDays = opts.horizonDays ?? REMINDER_HORIZON_DAYS;
  const maxNotifications = opts.maxNotifications ?? MAX_REMINDER_NOTIFICATIONS;
  const minAt = nowMs + MIN_LEAD_MS;
  const today = toDateStr(new Date(nowMs));
  const windowEnd = dueTimestamp(addDays(today, horizonDays + 1), '00:00');

  const raw: Omit<PlannedReminder, 'id'>[] = [];

  for (const item of items) {
    const offset = item.reminderOffsetMinutes;
    if (offset == null) continue;
    if (item.kind === 'deadline' && item.completedAt) continue;

    const clock = item.dueTime ?? item.reminderTime ?? null;
    const title = item.title.trim() || 'Reminder';

    if (item.kind === 'deadline') {
      const at = dueTimestamp(item.dueDate, clock) - offset * 60_000;
      if (at < minAt) continue;
      raw.push({
        key: `${item.id}|${item.dueDate}|${offset}`,
        itemId: item.id,
        kind: 'deadline',
        title,
        body: reminderNotificationBody(item.dueDate, item.dueTime, at),
        at,
        dueDate: item.dueDate,
      });
      continue;
    }

    const rec = item.recurrence ?? { unit: 'week' as const, interval: 1 };
    // A large "before" offset means occurrences just past the horizon can still
    // produce a reminder inside it (e.g. "30 days before").
    const latestOccurrence = addDays(today, horizonDays + Math.ceil(offset / 1440) + 2);
    let occurrence = item.dueDate;

    for (let i = 0; i < MAX_OCCURRENCES_PER_ITEM && occurrence <= latestOccurrence; i++) {
      const at = dueTimestamp(occurrence, clock) - offset * 60_000;
      if (at >= minAt && at < windowEnd) {
        raw.push({
          key: `${item.id}|${occurrence}|${offset}`,
          itemId: item.id,
          kind: 'recurring',
          title,
          body: reminderNotificationBody(occurrence, item.dueTime, at),
          at,
          dueDate: occurrence,
        });
      }
      const next = advanceOnce(occurrence, rec);
      if (next <= occurrence) break; // defensive: never loop forever on bad data
      occurrence = next;
    }
  }

  raw.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  return raw.slice(0, maxNotifications).map((r, index) => ({
    ...r,
    id: REMINDER_NOTIFICATION_BASE_ID + index,
  }));
}
