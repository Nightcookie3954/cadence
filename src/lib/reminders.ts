import type { CalendarEvent, EventReminder, Item } from '../types';
import { diffDays, dueTimestamp, formatFriendly, pad2, toDateStr } from './dates';
import { eventReminderNotificationBody, expandEventOccurrences } from './calendarEvents';

export interface ReminderOffset {
  label: string;
  minutes: number;
}

export const REMINDER_OFFSETS: ReminderOffset[] = [
  { label: 'At the due time', minutes: 0 },
  { label: '10 minutes before', minutes: 10 },
  { label: '1 hour before', minutes: 60 },
  { label: '1 day before', minutes: 1440 },
];

export const REMINDER_LABELS: Record<number, string> = {
  0: 'At due time',
  10: '10 min before',
  60: '1 hour before',
  1440: '1 day before',
};

/** Maximum custom offset we accept from the UI: one year. */
export const MAX_REMINDER_OFFSET_MINUTES = 365 * 24 * 60;

/** Human wording for any reminder offset, preset or custom. */
export function describeReminderOffset(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m === 0) return 'At the due time';
  if (m % 1440 === 0) return `${m / 1440} day${m / 1440 === 1 ? '' : 's'} before`;
  if (m % 60 === 0) return `${m / 60} hour${m / 60 === 1 ? '' : 's'} before`;
  return `${m} min before`;
}

/** Splits an offset into the most natural custom unit for the editor. */
export function splitOffset(minutes: number): { amount: number; unit: 'minutes' | 'hours' | 'days' } {
  const m = Math.max(0, Math.round(minutes));
  if (m > 0 && m % 1440 === 0) return { amount: m / 1440, unit: 'days' };
  if (m > 0 && m % 60 === 0) return { amount: m / 60, unit: 'hours' };
  return { amount: m, unit: 'minutes' };
}

/** When a reminder should fire, or null when the item has none (or is done). */
export function reminderAt(item: Item): number | null {
  if (item.reminderOffsetMinutes == null) return null;
  if (item.kind === 'deadline' && item.completedAt) return null;
  // For date-only items the user's reminder time (or the legacy 09:00) applies.
  const clock = item.dueTime ?? item.reminderTime ?? null;
  return dueTimestamp(item.dueDate, clock) - item.reminderOffsetMinutes * 60_000;
}

export function reminderKey(item: Item): string {
  return `${item.id}|${item.dueDate}|${item.reminderOffsetMinutes ?? 'none'}`;
}

export type ReminderUnit = 'minutes' | 'hours' | 'days';

export const REMINDER_UNIT_MINUTES: Record<ReminderUnit, number> = {
  minutes: 1,
  hours: 60,
  days: 1440,
};

export function reminderMinutesFromInput(
  amountText: string,
  unit: ReminderUnit,
): { ok: true; minutes: number } | { ok: false; error: string } {
  const trimmed = amountText.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Enter a whole number for the reminder.' };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'Reminder amount must be a whole number.' };
  }
  const amount = Number(trimmed);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    return { ok: false, error: 'Reminder amount must be a whole number.' };
  }
  const minutes = amount * REMINDER_UNIT_MINUTES[unit];
  if (minutes > MAX_REMINDER_OFFSET_MINUTES) {
    return {
      ok: false,
      error: `Reminders can be at most ${MAX_REMINDER_OFFSET_MINUTES / 1440} days before.`,
    };
  }
  return { ok: true, minutes };
}

export interface DueReminder {
  key: string;
  /**
   * Legacy item shape for item reminders; for calendar events this is a
   * read-only adapter so older consumers keep working.
   */
  item: Item;
  event?: CalendarEvent;
  title: string;
  body: string;
  at: number;
}

export function eventReminderKey(
  eventId: string,
  occurrenceStartIso: string,
  reminder: EventReminder,
): string {
  return `event|${eventId}|${occurrenceStartIso}|${reminder.id}|${reminder.minutesBefore}`;
}

/** In-app reminder toast copy for legacy deadlines/routines. */
export function itemReminderBody(item: Item, today: string = toDateStr(new Date())): string {
  const delta = diffDays(item.dueDate, today);
  const time = item.dueTime ? ` at ${item.dueTime}` : '';
  if (delta < 0) {
    const ago = delta === -1 ? 'yesterday' : `${Math.abs(delta)} days ago`;
    return `Overdue — was due ${ago}${time}.`;
  }
  if (delta === 0) return `Due today${time}.`;
  return `Due ${formatFriendly(item.dueDate, today).toLowerCase()}${time}.`;
}

function eventAsItem(event: CalendarEvent, occurrenceStartMs: number): Item {
  const d = new Date(occurrenceStartMs);
  return {
    id: event.id,
    kind: 'deadline',
    title: event.title,
    notes: event.description,
    dueDate: toDateStr(d),
    dueTime: event.allDay ? null : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    recurrence: null,
    reminderOffsetMinutes: null,
    reminderTime: null,
    hasPhoto: false,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    completedAt: null,
  };
}

/** How long after its scheduled moment a missed reminder may still be delivered. */
export const REMINDER_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Reminders whose time has come since they were last fired. Used by the web
 * build (where no native scheduler exists); the Android build schedules real
 * notifications instead via buildReminderPlan().
 *
 * Pass `events` to include calendar events. Every reminder row on an event has
 * its own key, and recurring occurrences get distinct keys per occurrence.
 */
export function collectDueReminders(
  items: Item[],
  fired: Record<string, number>,
  now: number,
  events: CalendarEvent[] = [],
): DueReminder[] {
  const due: DueReminder[] = [];
  for (const item of items) {
    const at = reminderAt(item);
    if (at == null) continue;
    const key = reminderKey(item);
    if (fired[key] != null) continue;
    if (now >= at && now <= at + REMINDER_GRACE_MS) {
      due.push({
        key,
        item,
        title: item.title.trim() || 'Reminder',
        body: itemReminderBody(item, toDateStr(new Date(now))),
        at,
      });
    }
  }

  for (const event of events) {
    if (event.reminders.length === 0) continue;
    const maxOffsetMs = Math.max(...event.reminders.map((r) => r.minutesBefore)) * 60_000;
    const occurrences = expandEventOccurrences(
      [event],
      now - REMINDER_GRACE_MS,
      now + maxOffsetMs,
    );
    for (const occ of occurrences) {
      const occStartIso = new Date(occ.start).toISOString();
      for (const reminder of event.reminders) {
        const at = occ.start - reminder.minutesBefore * 60_000;
        if (now < at || now > at + REMINDER_GRACE_MS) continue;
        const key = eventReminderKey(event.id, occStartIso, reminder);
        if (fired[key] != null) continue;
        due.push({
          key,
          item: eventAsItem(event, occ.start),
          event,
          title: event.title.trim() || 'Event',
          body: eventReminderNotificationBody(occ.start, event.allDay, at),
          at,
        });
      }
    }
  }

  return due.sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

/** Keeps the fired-reminders map from growing forever. */
export function pruneFired(
  fired: Record<string, number>,
  now: number,
  maxAgeMs: number = 60 * 24 * 60 * 60 * 1000,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(fired)) {
    if (now - v < maxAgeMs) out[k] = v;
  }
  return out;
}
