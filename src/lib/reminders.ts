import type { Item } from '../types';
import { dueTimestamp } from './dates';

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

export interface DueReminder {
  key: string;
  item: Item;
  at: number;
}

/** How long after its scheduled moment a missed reminder may still be delivered. */
export const REMINDER_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Reminders whose time has come since they were last fired. Used by the web
 * build (where no native scheduler exists); the Android build schedules real
 * notifications instead via buildReminderPlan().
 */
export function collectDueReminders(
  items: Item[],
  fired: Record<string, number>,
  now: number,
): DueReminder[] {
  const due: DueReminder[] = [];
  for (const item of items) {
    const at = reminderAt(item);
    if (at == null) continue;
    const key = reminderKey(item);
    if (fired[key] != null) continue;
    if (now >= at && now <= at + REMINDER_GRACE_MS) {
      due.push({ key, item, at });
    }
  }
  return due.sort((a, b) => a.at - b.at);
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
