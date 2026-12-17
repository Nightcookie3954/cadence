import { describe, expect, it } from 'vitest';
import type { Item } from '../types';
import { dueTimestamp } from './dates';
import {
  collectDueReminders,
  describeReminderOffset,
  pruneFired,
  reminderAt,
  reminderKey,
  REMINDER_GRACE_MS,
  splitOffset,
} from './reminders';

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item_1',
    kind: 'deadline',
    title: 'History essay',
    notes: '',
    dueDate: '2026-12-17',
    dueTime: '14:00',
    recurrence: null,
    reminderOffsetMinutes: 60,
    reminderTime: null,
    hasPhoto: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    completedAt: null,
    ...overrides,
  };
}

const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m, 0, 0).getTime();

describe('reminderAt', () => {
  it('subtracts the offset from the due moment', () => {
    const item = makeItem({ reminderOffsetMinutes: 60 });
    expect(reminderAt(item)).toBe(dueTimestamp('2026-12-17', '14:00') - 3_600_000);
  });

  it('fires at the due moment for a zero offset', () => {
    const item = makeItem({ reminderOffsetMinutes: 0, dueTime: null });
    expect(reminderAt(item)).toBe(dueTimestamp('2026-12-17', null));
  });

  it('returns null without a reminder, or once a deadline is done', () => {
    expect(reminderAt(makeItem({ reminderOffsetMinutes: null }))).toBeNull();
    expect(reminderAt(makeItem({ completedAt: '2026-12-16T12:00:00.000Z' }))).toBeNull();
  });

  it('still reminds for recurring items (they are never completed)', () => {
    const item = makeItem({ kind: 'recurring', recurrence: { unit: 'week', interval: 1 } });
    expect(reminderAt(item)).not.toBeNull();
  });

  it('uses the user-chosen reminder time for date-only items', () => {
    const item = makeItem({ dueTime: null, reminderTime: '07:30', reminderOffsetMinutes: 30 });
    expect(reminderAt(item)).toBe(dueTimestamp('2026-12-17', '07:30') - 30 * 60_000);
    expect(new Date(reminderAt(item)!).getHours()).toBe(7);
  });

  it('prefers the due time over the reminder time when both exist', () => {
    const item = makeItem({ dueTime: '14:00', reminderTime: '07:30', reminderOffsetMinutes: 0 });
    expect(reminderAt(item)).toBe(dueTimestamp('2026-12-17', '14:00'));
  });
});

describe('reminder offset wording and custom units', () => {
  it('describes preset and custom offsets', () => {
    expect(describeReminderOffset(0)).toBe('At the due time');
    expect(describeReminderOffset(10)).toBe('10 min before');
    expect(describeReminderOffset(60)).toBe('1 hour before');
    expect(describeReminderOffset(120)).toBe('2 hours before');
    expect(describeReminderOffset(1440)).toBe('1 day before');
    expect(describeReminderOffset(2880)).toBe('2 days before');
    expect(describeReminderOffset(90)).toBe('90 min before');
  });

  it('splits custom offsets into the most natural unit for the editor', () => {
    expect(splitOffset(2880)).toEqual({ amount: 2, unit: 'days' });
    expect(splitOffset(180)).toEqual({ amount: 3, unit: 'hours' });
    expect(splitOffset(90)).toEqual({ amount: 90, unit: 'minutes' });
    expect(splitOffset(0)).toEqual({ amount: 0, unit: 'minutes' });
  });
});

describe('collectDueReminders', () => {
  const item = makeItem({ reminderOffsetMinutes: 60 }); // reminder at 13:00

  it('is quiet before the reminder moment', () => {
    expect(collectDueReminders([item], {}, at(12, 59))).toHaveLength(0);
  });

  it('fires from the reminder moment onward', () => {
    const due = collectDueReminders([item], {}, at(13, 0));
    expect(due).toHaveLength(1);
    expect(due[0].key).toBe(reminderKey(item));
    expect(due[0].item.id).toBe('item_1');
  });

  it('does not fire the same reminder twice', () => {
    const fired = { [reminderKey(item)]: at(13, 0) };
    expect(collectDueReminders([item], fired, at(13, 1))).toHaveLength(0);
  });

  it('delivers a missed reminder within the grace window, then lets it go', () => {
    const reminderMoment = at(13, 0);
    expect(collectDueReminders([item], {}, reminderMoment + REMINDER_GRACE_MS - 1)).toHaveLength(1);
    expect(collectDueReminders([item], {}, reminderMoment + REMINDER_GRACE_MS + 1)).toHaveLength(0);
  });

  it('sorts multiple due reminders by when they were scheduled', () => {
    const later = makeItem({ id: 'item_2', reminderOffsetMinutes: 0 });
    const earlier = makeItem({ id: 'item_3', reminderOffsetMinutes: 1440, dueDate: '2026-12-18' });
    const due = collectDueReminders([later, earlier], {}, at(15));
    expect(due.map((d) => d.item.id)).toEqual(['item_2', 'item_3']);
  });

  it('skips completed deadlines', () => {
    const done = makeItem({ completedAt: '2026-12-17T08:00:00.000Z' });
    expect(collectDueReminders([done], {}, at(14))).toHaveLength(0);
  });

  it('uses a new key once a recurring item rolls to its next date', () => {
    const recurring = makeItem({ kind: 'recurring', dueDate: '2026-12-17' });
    const fired = { [reminderKey(recurring)]: at(13, 0) };
    expect(collectDueReminders([recurring], fired, at(14))).toHaveLength(0);
    const rolled = { ...recurring, dueDate: '2026-12-24' };
    const nextDay = new Date(2026, 11, 24, 13, 0).getTime();
    expect(collectDueReminders([rolled], fired, nextDay)).toHaveLength(1);
  });
});

describe('pruneFired', () => {
  it('drops entries older than the retention window and keeps recent ones', () => {
    const now = at(12);
    const day = 86_400_000;
    const pruned = pruneFired({ old: now - 61 * day, recent: now - 59 * day }, now);
    expect(pruned).toEqual({ recent: now - 59 * day });
  });
});
