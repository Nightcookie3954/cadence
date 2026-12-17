import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../types';
import { allDayStartIso, localDateTimeToIso } from './calendarEvents';
import { makeItem } from './fakes';
import {
  buildReminderPlan,
  MAX_REMINDER_NOTIFICATIONS,
  REMINDER_NOTIFICATION_BASE_ID,
} from './reminderPlan';
import {
  collectDueReminders,
  eventReminderKey,
  MAX_REMINDER_OFFSET_MINUTES,
  REMINDER_GRACE_MS,
  reminderKey,
  reminderMinutesFromInput,
  type ReminderUnit,
} from './reminders';

const ISO = '2026-12-01T10:00:00.000Z';

function localMs(dateStr: string, hour: number, minute = 0): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
}

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'ev1',
    title: 'Dentist',
    description: '',
    start: localDateTimeToIso('2026-12-17', '14:00'),
    end: localDateTimeToIso('2026-12-17', '15:00'),
    allDay: false,
    calendarId: 'cal_personal',
    color: null,
    recurrence: null,
    reminders: [
      { id: 'r60', minutesBefore: 60 },
      { id: 'r10', minutesBefore: 10 },
    ],
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

describe('reminder minutes input validation', () => {
  it('accepts whole valid numbers in every unit and trims whitespace', () => {
    const ok = (amount: string, unit: ReminderUnit) => {
      const result = reminderMinutesFromInput(amount, unit);
      expect(result.ok).toBe(true);
      if (result.ok) return result.minutes;
      return -1;
    };
    expect(ok('10', 'minutes')).toBe(10);
    expect(ok('0', 'days')).toBe(0);
    expect(ok(' 2 ', 'hours')).toBe(120);
    expect(ok('365', 'days')).toBe(365 * 1440);
    expect(ok(String(MAX_REMINDER_OFFSET_MINUTES), 'minutes')).toBe(MAX_REMINDER_OFFSET_MINUTES);
  });

  it('rejects blanks, negatives, decimals, non-numbers and over-limit values', () => {
    const bad = (amount: string, unit: ReminderUnit) => {
      const result = reminderMinutesFromInput(amount, unit);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.length).toBeGreaterThan(0);
    };
    bad('', 'minutes');
    bad('   ', 'hours');
    bad('-1', 'hours');
    bad('1.5', 'hours');
    bad('1e2', 'minutes');
    bad('abc', 'minutes');
    bad('366', 'days');
    bad(String(MAX_REMINDER_OFFSET_MINUTES + 1), 'minutes');
  });
});

describe('buildReminderPlan — calendar events', () => {
  it('schedules every reminder row for a one-off event with stable keys and ids', () => {
    const now = localMs('2026-12-17', 12);
    const event = makeEvent();
    const plan = buildReminderPlan([], now, { events: [event] });
    const startIso = new Date(localMs('2026-12-17', 14)).toISOString();
    expect(plan).toHaveLength(2);
    expect(plan.map((p) => p.key)).toEqual([
      `event|ev1|${startIso}|r60|60`,
      `event|ev1|${startIso}|r10|10`,
    ]);
    expect(plan.map((p) => p.id)).toEqual([
      REMINDER_NOTIFICATION_BASE_ID,
      REMINDER_NOTIFICATION_BASE_ID + 1,
    ]);
    expect(plan.map((p) => p.at)).toEqual([
      localMs('2026-12-17', 13),
      localMs('2026-12-17', 13, 50),
    ]);
    expect(plan.every((p) => p.itemId === 'ev1' && p.kind === 'event')).toBe(true);
    expect(plan.map((p) => p.title)).toEqual(['Dentist', 'Dentist']);
    expect(plan.map((p) => p.body)).toEqual([
      'Starts today at 14:00.',
      'Starts today at 14:00.',
    ]);
    expect(plan[0].dueDate).toBe('2026-12-17');
    expect(buildReminderPlan([], now, { events: [event] })).toEqual(plan);
  });

  it('skips past reminders, completed items and events without reminders', () => {
    const now = localMs('2026-12-17', 13, 30);
    const event = makeEvent(); // r60 at 13:00 is past; r10 at 13:50 remains
    const plan = buildReminderPlan([], now, { events: [event] });
    expect(plan.map((p) => p.key)).toEqual([
      `event|ev1|${new Date(localMs('2026-12-17', 14)).toISOString()}|r10|10`,
    ]);
    expect(buildReminderPlan([], now, { events: [makeEvent({ reminders: [] })] })).toEqual([]);
    expect(buildReminderPlan([], localMs('2026-12-17', 14, 1), { events: [event] })).toEqual([]);
  });

  it('schedules a day-before reminder for an all-day event', () => {
    const now = localMs('2026-12-17', 12);
    const event = makeEvent({
      allDay: true,
      start: allDayStartIso('2026-12-20'),
      end: allDayStartIso('2026-12-20'),
      reminders: [{ id: 'rday', minutesBefore: 1440 }],
    });
    const plan = buildReminderPlan([], now, { events: [event] });
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toBe(localMs('2026-12-19', 0));
    expect(plan[0].body).toBe('Starts tomorrow.');
  });

  it('expands recurring event occurrences within the horizon and keeps keys unique', () => {
    const now = localMs('2026-12-17', 10);
    const event = makeEvent({
      id: 'evr',
      title: 'Seminar',
      start: localDateTimeToIso('2026-12-18', '14:00'),
      end: localDateTimeToIso('2026-12-18', '15:00'),
      recurrence: { unit: 'week', interval: 1 },
      reminders: [
        { id: 'r30', minutesBefore: 30 },
        { id: 'r0', minutesBefore: 0 },
      ],
    });
    const plan = buildReminderPlan([], now, { events: [event], horizonDays: 30 });
    expect(plan).toHaveLength(10);
    expect(plan.map((p) => p.dueDate)).toEqual([
      '2026-12-18', '2026-12-18',
      '2026-12-25', '2026-12-25',
      '2027-01-01', '2027-01-01',
      '2027-01-08', '2027-01-08',
      '2027-01-15', '2027-01-15',
    ]);
    const keys = plan.map((p) => p.key);
    expect(new Set(keys).size).toBe(10);
    expect(plan[0].key).toBe(
      `event|evr|${new Date(localMs('2026-12-18', 14)).toISOString()}|r30|30`,
    );
    expect(plan[1].key).toBe(
      `event|evr|${new Date(localMs('2026-12-18', 14)).toISOString()}|r0|0`,
    );
    expect(plan[2].key).toBe(
      `event|evr|${new Date(localMs('2026-12-25', 14)).toISOString()}|r30|30`,
    );
    expect(keys.filter((k) => k.endsWith('|r0|0'))).toHaveLength(5);
    expect(plan[0].at).toBe(localMs('2026-12-18', 13, 30));
    expect(plan[1].at).toBe(localMs('2026-12-18', 14));
  });

  it('keeps legacy item keys and caps total planned notifications', () => {
    const now = localMs('2026-12-17', 10);
    const item = makeItem({
      id: 'item_1',
      dueDate: '2026-12-20',
      dueTime: '09:00',
      reminderOffsetMinutes: 60,
    });
    const event = makeEvent({
      id: 'ev1',
      start: localDateTimeToIso('2026-12-19', '14:00'),
      end: localDateTimeToIso('2026-12-19', '15:00'),
      reminders: [{ id: 'r1', minutesBefore: 10 }],
    });
    const plan = buildReminderPlan([item], now, { events: [event] });
    expect(plan.map((p) => p.key)).toEqual([
      `event|ev1|${new Date(localMs('2026-12-19', 14)).toISOString()}|r1|10`,
      'item_1|2026-12-20|60',
    ]);
    expect(plan[1].kind).toBe('deadline');
    expect(plan[1].at).toBe(localMs('2026-12-20', 8));

    const capped = buildReminderPlan([], now, {
      events: [event],
      maxNotifications: 0,
    });
    expect(capped).toEqual([]);
    expect(MAX_REMINDER_NOTIFICATIONS).toBeGreaterThan(0);
  });
});

describe('collectDueReminders — calendar events', () => {
  it('delivers each reminder row once and tracks it by its own key', () => {
    const event = makeEvent();
    const startIso = new Date(localMs('2026-12-17', 14)).toISOString();
    const key60 = `event|ev1|${startIso}|r60|60`;
    const key10 = `event|ev1|${startIso}|r10|10`;

    expect(collectDueReminders([], {}, localMs('2026-12-17', 12, 59), [event])).toEqual([]);
    const first = collectDueReminders([], {}, localMs('2026-12-17', 13), [event]);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      key: key60,
      title: 'Dentist',
      body: 'Starts today at 14:00.',
      at: localMs('2026-12-17', 13),
    });
    expect(first[0].item).toMatchObject({
      id: 'ev1',
      kind: 'deadline',
      title: 'Dentist',
      dueDate: '2026-12-17',
      dueTime: '14:00',
      completedAt: null,
    });

    expect(collectDueReminders([], { [key60]: localMs('2026-12-17', 13) }, localMs('2026-12-17', 13, 30), [event])).toEqual([]);
    const second = collectDueReminders(
      [],
      { [key60]: localMs('2026-12-17', 13) },
      localMs('2026-12-17', 13, 50),
      [event],
    );
    expect(second).toHaveLength(1);
    expect(second[0].key).toBe(key10);
    expect(second[0].item.dueTime).toBe('14:00');

    expect(
      collectDueReminders(
        [],
        { [key60]: localMs('2026-12-17', 13), [key10]: localMs('2026-12-17', 13, 50) },
        localMs('2026-12-17', 14, 0),
        [event],
      ),
    ).toEqual([]);
  });

  it('delivers a missed reminder inside the grace window and drops it afterwards', () => {
    const event = makeEvent({ reminders: [{ id: 'r0', minutesBefore: 0 }] });
    const at = localMs('2026-12-17', 14);
    expect(collectDueReminders([], {}, at, [event])).toHaveLength(1);
    expect(collectDueReminders([], {}, at + REMINDER_GRACE_MS, [event])).not.toHaveLength(0);
    expect(collectDueReminders([], {}, at + REMINDER_GRACE_MS + 1, [event])).toEqual([]);
  });

  it('uses distinct keys for recurring occurrences and each reminder row', () => {
    const event = makeEvent({
      id: 'evr',
      title: 'Seminar',
      start: localDateTimeToIso('2026-12-18', '14:00'),
      end: localDateTimeToIso('2026-12-18', '15:00'),
      recurrence: { unit: 'week', interval: 1 },
      reminders: [
        { id: 'r0', minutesBefore: 0 },
        { id: 'r15', minutesBefore: 15 },
      ],
    });
    const firstWeek = collectDueReminders([], {}, localMs('2026-12-18', 14), [event]);
    expect(firstWeek).toHaveLength(2);
    const keys1 = firstWeek.map((r) => r.key);
    expect(new Set(keys1).size).toBe(2);
    expect(keys1.every((k) => k.includes(new Date(localMs('2026-12-18', 14)).toISOString()))).toBe(true);

    const fired1 = Object.fromEntries(firstWeek.map((r) => [r.key, localMs('2026-12-18', 14)]));
    expect(collectDueReminders([], fired1, localMs('2026-12-18', 14, 30), [event])).toEqual([]);

    const secondWeek = collectDueReminders([], fired1, localMs('2026-12-25', 14), [event]);
    expect(secondWeek).toHaveLength(2);
    const keys2 = secondWeek.map((r) => r.key);
    expect(keys2.every((k) => k.includes(new Date(localMs('2026-12-25', 14)).toISOString()))).toBe(true);
    expect(keys2.every((k) => !fired1[k])).toBe(true);
    expect(new Set([...keys1, ...keys2]).size).toBe(4);
  });

  it('supports all-day event reminders and keeps legacy item reminders intact', () => {
    const allDay = makeEvent({
      id: 'ev_allday',
      allDay: true,
      start: allDayStartIso('2026-12-20'),
      end: allDayStartIso('2026-12-20'),
      reminders: [{ id: 'rday', minutesBefore: 1440 }],
    });
    const dueEvents = collectDueReminders([], {}, localMs('2026-12-19', 0), [allDay]);
    expect(dueEvents).toHaveLength(1);
    expect(dueEvents[0].key).toBe(eventReminderKey('ev_allday', new Date(allDayStartIso('2026-12-20')).toISOString(), { id: 'rday', minutesBefore: 1440 }));
    expect(dueEvents[0].item.dueTime).toBeNull();
    expect(dueEvents[0].body).toBe('Starts tomorrow.');

    const item = makeItem({
      id: 'item_1',
      dueDate: '2026-12-17',
      dueTime: '14:00',
      reminderOffsetMinutes: 60,
    });
    const dueItems = collectDueReminders([item], {}, localMs('2026-12-17', 13), [makeEvent()]);
    const itemReminder = dueItems.find((r) => r.key === reminderKey(item));
    expect(itemReminder).toBeDefined();
    expect(itemReminder?.item.id).toBe('item_1');
    expect(itemReminder?.event).toBeUndefined();
  });
});
