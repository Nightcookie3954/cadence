import { describe, expect, it } from 'vitest';
import { buildReminderPlan, REMINDER_NOTIFICATION_BASE_ID, reminderNotificationBody } from './reminderPlan';
import { makeItem } from './fakes';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min, 0, 0).getTime();

describe('reminderNotificationBody', () => {
  it('writes copy from the delivery day’s perspective', () => {
    expect(reminderNotificationBody('2026-12-17', '14:00', at(2026, 12, 17, 14, 0))).toBe('Due today at 14:00.');
    expect(reminderNotificationBody('2026-12-17', null, at(2026, 12, 17, 9, 0))).toBe('Due today.');
    expect(reminderNotificationBody('2026-12-18', '09:00', at(2026, 12, 17, 9, 0))).toBe('Due tomorrow at 09:00.');
    // Dec 17 2026 is a Thursday; delivery on Tuesday Dec 15 is two days before.
    expect(reminderNotificationBody('2026-12-17', '14:00', at(2026, 12, 15, 14, 0))).toBe('Due Thursday at 14:00.');
    expect(reminderNotificationBody('2027-01-05', null, at(2026, 12, 20, 9, 0))).toBe('Due Tue 5 Jan 2027.');
  });
});

describe('buildReminderPlan — one-off deadlines', () => {
  it('schedules a single notification at due moment minus the chosen offset', () => {
    const now = at(2026, 12, 17, 12, 0);
    const item = makeItem({
      id: 'essay',
      title: 'History essay',
      dueDate: '2026-12-20',
      dueTime: '14:00',
      reminderOffsetMinutes: 1440,
    });
    const plan = buildReminderPlan([item], now);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      id: REMINDER_NOTIFICATION_BASE_ID,
      key: 'essay|2026-12-20|1440',
      itemId: 'essay',
      title: 'History essay',
      at: at(2026, 12, 19, 14, 0),
      dueDate: '2026-12-20',
      body: 'Due tomorrow at 14:00.',
    });
  });

  it('supports custom offsets and a user-chosen reminder time on date-only items', () => {
    const now = at(2026, 12, 17, 12, 0);
    const item = makeItem({
      id: 'custom',
      dueDate: '2026-12-25',
      dueTime: null,
      reminderOffsetMinutes: 3 * 1440,
      reminderTime: '07:30',
    });
    const plan = buildReminderPlan([item], now);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toBe(at(2026, 12, 22, 7, 30));
    // Date-only item: 07:30 is when the reminder arrives, not a due time.
    expect(plan[0].body).toBe('Due Friday.');
  });

  it('keeps date-only items with a legacy null reminder time working at 09:00', () => {
    const now = at(2026, 12, 17, 12, 0);
    const item = makeItem({ dueDate: '2026-12-18', dueTime: null, reminderOffsetMinutes: 0, reminderTime: null });
    const plan = buildReminderPlan([item], now);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toBe(at(2026, 12, 18, 9, 0));
    expect(plan[0].body).toBe('Due today.');
  });

  it('includes deadlines far beyond the recurring horizon', () => {
    const now = at(2026, 12, 17, 12, 0);
    const item = makeItem({ dueDate: '2030-01-01', dueTime: '10:00', reminderOffsetMinutes: 60 });
    const plan = buildReminderPlan([item], now);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toBe(at(2030, 1, 1, 9, 0));
  });

  it('skips items with no reminder, completed deadlines, and past reminder moments', () => {
    const now = at(2026, 12, 17, 12, 0);
    const items = [
      makeItem({ id: 'none', reminderOffsetMinutes: null }),
      makeItem({ id: 'done', dueDate: '2026-12-20', reminderOffsetMinutes: 0, completedAt: '2026-12-16T10:00:00.000Z' }),
      makeItem({ id: 'past', dueDate: '2026-12-17', dueTime: '09:00', reminderOffsetMinutes: 0 }),
      makeItem({ id: 'soon', dueDate: '2026-12-17', dueTime: '12:00', reminderOffsetMinutes: 0 }),
    ];
    const plan = buildReminderPlan(items, now);
    // "soon" is due exactly now — inside the lead window — so nothing is scheduled.
    expect(plan).toHaveLength(0);
  });
});

describe('buildReminderPlan — recurring routines', () => {
  const now = at(2026, 12, 17, 10, 0);

  it('schedules upcoming occurrences within the horizon and skips missed ones', () => {
    const item = makeItem({
      id: 'plants',
      kind: 'recurring',
      title: 'Water the plants',
      dueDate: '2026-12-17',
      dueTime: '09:00',
      recurrence: { unit: 'week', interval: 1 },
      reminderOffsetMinutes: 0,
    });
    const plan = buildReminderPlan([item], now);
    // Dec 17 09:00 already passed; the next 12 weekly occurrences fall inside 90 days.
    expect(plan).toHaveLength(12);
    expect(plan[0]).toMatchObject({
      key: 'plants|2026-12-24|0',
      dueDate: '2026-12-24',
      at: at(2026, 12, 24, 9, 0),
      body: 'Due today at 09:00.',
    });
    expect(plan[plan.length - 1].dueDate).toBe('2027-03-11');
    expect(plan.every((p) => p.at > now)).toBe(true);
  });

  it('rolls a long-overdue routine straight to future occurrences', () => {
    const item = makeItem({
      kind: 'recurring',
      dueDate: '2026-12-01',
      dueTime: null,
      recurrence: { unit: 'week', interval: 1 },
      reminderOffsetMinutes: 0,
      reminderTime: '08:00',
    });
    const plan = buildReminderPlan([item], now);
    expect(plan[0].dueDate).toBe('2026-12-22');
    expect(plan[0].at).toBe(at(2026, 12, 22, 8, 0));
    expect(plan.some((p) => p.dueDate === '2026-12-01' || p.dueDate === '2026-12-15')).toBe(false);
  });

  it('handles large “before” offsets whose occurrence sits past the horizon day', () => {
    const item = makeItem({
      kind: 'recurring',
      dueDate: '2026-12-20',
      dueTime: '09:00',
      recurrence: { unit: 'month', interval: 1 },
      reminderOffsetMinutes: 10 * 1440,
    });
    const plan = buildReminderPlan([item], now);
    // Reminders land on the 10th of each month: Jan 10, Feb 10, Mar 10 for the
    // Jan/Feb/Mar 20 occurrences; the Dec 10 reminder is already in the past.
    expect(plan.map((p) => p.dueDate)).toEqual(['2027-01-20', '2027-02-20', '2027-03-20']);
    expect(plan.map((p) => p.at)).toEqual([
      at(2027, 1, 10, 9, 0),
      at(2027, 2, 10, 9, 0),
      at(2027, 3, 10, 9, 0),
    ]);
  });

  it('respects custom repeat intervals (every 2 weeks, every 6 months)', () => {
    const biweekly = makeItem({
      id: 'desk',
      kind: 'recurring',
      title: 'Clean desk',
      dueDate: '2026-12-20',
      dueTime: null,
      recurrence: { unit: 'week', interval: 2 },
      reminderOffsetMinutes: 60,
      reminderTime: '09:00',
    });
    const plan = buildReminderPlan([biweekly], now);
    expect(plan.slice(0, 3).map((p) => p.dueDate)).toEqual(['2026-12-20', '2027-01-03', '2027-01-17']);
    expect(plan[0].at).toBe(at(2026, 12, 20, 8, 0));

    const halfYearly = makeItem({
      id: 'alarm',
      kind: 'recurring',
      dueDate: '2027-01-28',
      dueTime: null,
      recurrence: { unit: 'month', interval: 6 },
      reminderOffsetMinutes: 1440,
      reminderTime: '09:00',
    });
    const plan2 = buildReminderPlan([halfYearly], now, { horizonDays: 400 });
    // The next occurrence after Jan 2027 is July 2027; its reminder is inside a 400-day window.
    expect(plan2.some((p) => p.dueDate === '2027-07-28' && p.at === at(2027, 7, 27, 9, 0))).toBe(true);
  });
});

describe('buildReminderPlan — ordering, ids and caps', () => {
  it('sorts everything by delivery time and assigns unique sequential ids', () => {
    const now = at(2026, 12, 17, 12, 0);
    const items = [
      makeItem({ id: 'b', title: 'Later', dueDate: '2026-12-22', dueTime: '09:00', reminderOffsetMinutes: 0 }),
      makeItem({ id: 'a', title: 'Sooner', dueDate: '2026-12-18', dueTime: '09:00', reminderOffsetMinutes: 0 }),
      makeItem({
        id: 'c',
        title: 'Recurring daily',
        kind: 'recurring',
        dueDate: '2026-12-18',
        dueTime: '09:00',
        recurrence: { unit: 'day', interval: 1 },
        reminderOffsetMinutes: 0,
      }),
    ];
    const plan = buildReminderPlan(items, now, { horizonDays: 3, maxNotifications: 5 });
    expect(plan.map((p) => p.at)).toEqual([...plan.map((p) => p.at)].sort((x, y) => x - y));
    expect(plan.map((p) => p.id)).toEqual([
      REMINDER_NOTIFICATION_BASE_ID,
      REMINDER_NOTIFICATION_BASE_ID + 1,
      REMINDER_NOTIFICATION_BASE_ID + 2,
      REMINDER_NOTIFICATION_BASE_ID + 3,
      REMINDER_NOTIFICATION_BASE_ID + 4,
    ]);
    expect(plan).toHaveLength(5);
    expect(plan[0].title).toBe('Recurring daily');
    // Stable ids for identical input.
    expect(buildReminderPlan(items, now, { horizonDays: 3, maxNotifications: 5 })).toEqual(plan);
  });

  it('falls back to a weekly rhythm when recurrence data is missing and never uses an empty title', () => {
    const now = at(2026, 12, 17, 12, 0);
    const item = makeItem({
      kind: 'recurring',
      title: '   ',
      dueDate: '2026-12-20',
      dueTime: '09:00',
      recurrence: null,
      reminderOffsetMinutes: 0,
    });
    const plan = buildReminderPlan([item], now, { horizonDays: 30 });
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.every((p) => p.title === 'Reminder')).toBe(true);
    expect(plan[0].dueDate).toBe('2026-12-20');
    expect(plan[1].dueDate).toBe('2026-12-27');
  });
});
