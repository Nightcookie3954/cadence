import { describe, expect, it } from 'vitest';
import type { Calendar, CalendarEvent } from '../types';
import {
  CALENDAR_PALETTE,
  allDayEndIso,
  allDayStartIso,
  collectScheduleOccurrences,
  defaultCalendars,
  defaultEventTimes,
  endOfDayMs,
  eventDateSpan,
  eventReminderNotificationBody,
  expandEventOccurrences,
  expandItemOccurrences,
  formatTimeRange,
  isValidIsoDateTime,
  layoutOverlaps,
  localDateOfIso,
  localDateTimeToIso,
  localTimeOfIso,
  matchesScheduleQuery,
  occurrencesOnDate,
  resolveCalendars,
  startOfDayMs,
} from './calendarEvents';
import { makeItem } from './fakes';

const ISO = '2026-12-01T10:00:00.000Z';

function localMs(dateStr: string, hour: number, minute = 0): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
}

function makeCalendar(overrides: Partial<Calendar> = {}): Calendar {
  return {
    id: 'cal_personal',
    name: 'Personal',
    color: '#e2663c',
    visible: true,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  const start = localDateTimeToIso('2026-12-17', '14:00');
  const end = localDateTimeToIso('2026-12-17', '15:30');
  return {
    id: 'ev1',
    title: 'Dentist',
    description: '',
    start,
    end,
    allDay: false,
    calendarId: 'cal_personal',
    color: null,
    recurrence: null,
    reminders: [],
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

function startDates(event: CalendarEvent, from: string, to: string): string[] {
  return expandEventOccurrences(
    [event],
    startOfDayMs(from),
    endOfDayMs(to),
  ).map((occ) => occ.startDate);
}

describe('calendar defaults and ISO validation', () => {
  it('seeds starter calendars from the Cadence palette', () => {
    const defaults = defaultCalendars();
    expect(defaults.map((c) => c.id)).toEqual(['cal_personal', 'cal_1']);
    expect(defaults.every((c) => c.visible)).toBe(true);
    expect(defaults.every((c) => CALENDAR_PALETTE.some((s) => s.value === c.color))).toBe(true);
    expect(resolveCalendars(undefined)).toEqual(defaults);
    expect(resolveCalendars([])).toEqual(defaults);
    const stored = [makeCalendar({ id: 'work', name: 'Work', visible: false })];
    expect(resolveCalendars(stored)).toBe(stored);
    expect(CALENDAR_PALETTE.every((s) => /^#[0-9a-f]{6}$/i.test(s.value))).toBe(true);
  });

  it('accepts only real ISO date-times with an explicit offset', () => {
    expect(isValidIsoDateTime('2026-12-17T14:00:00Z')).toBe(true);
    expect(isValidIsoDateTime('2026-12-17T14:00:00.123+01:00')).toBe(true);
    expect(isValidIsoDateTime('2028-02-29T09:30:00-05:00')).toBe(true);
    expect(isValidIsoDateTime('2026-12-17T14:00Z')).toBe(true);

    expect(isValidIsoDateTime('2026-02-30T10:00:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-13-01T10:00:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-12-17T25:00:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-12-17T14:60:00Z')).toBe(false);
    expect(isValidIsoDateTime('2026-12-17T14:00:00')).toBe(false);
    expect(isValidIsoDateTime('2026-12-17 14:00:00Z')).toBe(false);
    expect(isValidIsoDateTime('not a date')).toBe(false);
    expect(isValidIsoDateTime(null)).toBe(false);
  });

  it('converts between local date/time parts and ISO safely', () => {
    const iso = localDateTimeToIso('2026-12-17', '14:05');
    expect(localDateOfIso(iso)).toBe('2026-12-17');
    expect(localTimeOfIso(iso)).toBe('14:05');
    expect(localDateOfIso('nope')).toBe('');
    expect(localTimeOfIso('nope')).toBe('09:00');
    const evening = defaultEventTimes('2026-12-17', 23);
    expect(Date.parse(evening.end) - Date.parse(evening.start)).toBe(60 * 60_000);
    const morning = defaultEventTimes('2026-12-17', 9);
    expect(localTimeOfIso(morning.start)).toBe('09:00');
    expect(localTimeOfIso(morning.end)).toBe('10:00');
  });
});

describe('expandEventOccurrences', () => {
  it('returns a one-off event only when it overlaps the inclusive range', () => {
    const ev = makeEvent();
    const rangeStart = startOfDayMs('2026-12-17');
    const rangeEnd = endOfDayMs('2026-12-17');
    const occurrences = expandEventOccurrences([ev], rangeStart, rangeEnd);
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]).toMatchObject({
      key: `ev1|${new Date(localMs('2026-12-17', 14)).toISOString()}`,
      start: localMs('2026-12-17', 14),
      end: localMs('2026-12-17', 15, 30),
      startDate: '2026-12-17',
      endDate: '2026-12-17',
      allDay: false,
    });
    expect(expandEventOccurrences([ev], startOfDayMs('2026-12-18'), endOfDayMs('2026-12-18'))).toHaveLength(0);
  });

  it('keeps multi-day all-day events on every covered local day', () => {
    const ev = makeEvent({
      allDay: true,
      start: allDayStartIso('2026-12-20'),
      end: allDayEndIso('2026-12-22'),
    });
    const [occ] = expandEventOccurrences(
      [ev],
      startOfDayMs('2026-12-19'),
      endOfDayMs('2026-12-23'),
    );
    expect(occ.start).toBe(startOfDayMs('2026-12-20'));
    expect(occ.end).toBe(endOfDayMs('2026-12-22'));
    expect(occ.startDate).toBe('2026-12-20');
    expect(occ.endDate).toBe('2026-12-22');
    expect(occ.allDay).toBe(true);
    expect(eventDateSpan(ev)).toEqual({ startDate: '2026-12-20', endDate: '2026-12-22' });
    const occs = collectScheduleOccurrences(
      [ev],
      [],
      defaultCalendars(),
      startOfDayMs('2026-12-19'),
      endOfDayMs('2026-12-23'),
    );
    expect(occurrencesOnDate(occs, '2026-12-21')).toHaveLength(1);
    expect(occurrencesOnDate(occs, '2026-12-23')).toHaveLength(0);
  });

  it('expands day/week/month/year recurrences with intervals', () => {
    const base = { start: localDateTimeToIso('2026-12-17', '14:00'), end: localDateTimeToIso('2026-12-17', '15:30') };
    expect(startDates(makeEvent({ ...base, recurrence: { unit: 'day', interval: 3 } }), '2026-12-17', '2027-01-01')).toEqual([
      '2026-12-17',
      '2026-12-20',
      '2026-12-23',
      '2026-12-26',
      '2026-12-29',
      '2027-01-01',
    ]);
    expect(startDates(makeEvent({ ...base, recurrence: { unit: 'week', interval: 2 } }), '2026-12-01', '2027-02-10')).toEqual([
      '2026-12-17',
      '2026-12-31',
      '2027-01-14',
      '2027-01-28',
    ]);
    expect(startDates(makeEvent({ ...base, recurrence: { unit: 'month', interval: 1 } }), '2026-12-01', '2027-03-01')).toEqual([
      '2026-12-17',
      '2027-01-17',
      '2027-02-17',
    ]);
    expect(startDates(makeEvent({ ...base, recurrence: { unit: 'year', interval: 1 } }), '2026-12-01', '2029-01-01')).toEqual([
      '2026-12-17',
      '2027-12-17',
      '2028-12-17',
    ]);
  });

  it('keeps each recurrence on the same local wall-clock time and duration', () => {
    const ev = makeEvent({
      start: localDateTimeToIso('2026-03-22', '09:00'),
      end: localDateTimeToIso('2026-03-22', '10:00'),
      recurrence: { unit: 'week', interval: 1 },
    });
    const occurrences = expandEventOccurrences(
      [ev],
      startOfDayMs('2026-03-20'),
      endOfDayMs('2026-04-10'),
    );
    expect(occurrences.map((o) => o.startDate)).toEqual([
      '2026-03-22',
      '2026-03-29',
      '2026-04-05',
    ]);
    for (const occ of occurrences) {
      expect(new Date(occ.start).getHours()).toBe(9);
      expect(new Date(occ.end).getHours()).toBe(10);
      expect(new Date(occ.start).getMinutes()).toBe(0);
    }
    expect(new Set(occurrences.map((o) => o.key)).size).toBe(occurrences.length);
  });

  it('expands all-day recurring events using inclusive day spans', () => {
    const ev = makeEvent({
      allDay: true,
      start: allDayStartIso('2026-12-18'),
      end: allDayEndIso('2026-12-19'),
      recurrence: { unit: 'week', interval: 1 },
    });
    const occurrences = expandEventOccurrences(
      [ev],
      startOfDayMs('2026-12-17'),
      endOfDayMs('2027-01-05'),
    );
    expect(occurrences.map((o) => [o.startDate, o.endDate])).toEqual([
      ['2026-12-18', '2026-12-19'],
      ['2026-12-25', '2026-12-26'],
      ['2027-01-01', '2027-01-02'],
    ]);
    expect(occurrences.every((o) => o.allDay)).toBe(true);
  });
});

describe('legacy item adapter', () => {
  it('maps timed deadlines to one-hour slots and date-only entries to all day', () => {
    const timed = makeItem({ id: 'timed', dueDate: '2026-12-17', dueTime: '14:00' });
    const dateOnly = makeItem({ id: 'date_only', dueDate: '2026-12-17', dueTime: null });
    const done = makeItem({
      id: 'done',
      dueDate: '2026-12-17',
      dueTime: null,
      completedAt: ISO,
    });
    const occurrences = expandItemOccurrences(
      [timed, dateOnly, done],
      startOfDayMs('2026-12-17'),
      endOfDayMs('2026-12-17'),
    );
    const byId = Object.fromEntries(occurrences.map((o) => [o.item.id, o]));
    expect(byId.timed.start).toBe(localMs('2026-12-17', 14));
    expect(byId.timed.end).toBe(localMs('2026-12-17', 15));
    expect(byId.timed.allDay).toBe(false);
    expect(byId.date_only.allDay).toBe(true);
    expect(byId.date_only.start).toBe(startOfDayMs('2026-12-17'));
    expect(byId.date_only.end).toBe(endOfDayMs('2026-12-17'));
    expect(byId.done.completed).toBe(true);
    expect(byId.timed.completed).toBe(false);
    expect(expandItemOccurrences([timed], startOfDayMs('2026-12-18'), endOfDayMs('2026-12-18'))).toHaveLength(0);
  });

  it('expands recurring routines across the range without changing storage', () => {
    const routine = makeItem({
      id: 'plants',
      kind: 'recurring',
      dueDate: '2026-12-17',
      dueTime: null,
      recurrence: { unit: 'week', interval: 1 },
    });
    const occurrences = expandItemOccurrences(
      [routine],
      startOfDayMs('2026-12-17'),
      endOfDayMs('2026-12-31'),
    );
    expect(occurrences.map((o) => o.dateStr)).toEqual([
      '2026-12-17',
      '2026-12-24',
      '2026-12-31',
    ]);
    expect(occurrences.every((o) => o.allDay && !o.completed)).toBe(true);
    expect(routine.dueDate).toBe('2026-12-17');
  });
});

describe('collectScheduleOccurrences and helpers', () => {
  it('combines visible events with items, applying colours and visibility', () => {
    const calendars = [
      makeCalendar({ id: 'cal_personal', name: 'Personal', color: '#e2663c' }),
      makeCalendar({ id: 'cal_hidden', name: 'Hidden', color: '#2f6b5e', visible: false }),
    ];
    const rangeStart = startOfDayMs('2026-12-17');
    const rangeEnd = endOfDayMs('2026-12-17');
    const visible = makeEvent({ id: 'ev_visible', color: null });
    const custom = makeEvent({
      id: 'ev_custom',
      title: 'Custom colour',
      color: '#8f6414',
      start: localDateTimeToIso('2026-12-17', '16:00'),
      end: localDateTimeToIso('2026-12-17', '17:00'),
    });
    const hidden = makeEvent({
      id: 'ev_hidden',
      title: 'Hidden event',
      calendarId: 'cal_hidden',
      start: localDateTimeToIso('2026-12-17', '10:00'),
      end: localDateTimeToIso('2026-12-17', '11:00'),
    });
    const deadline = makeItem({ id: 'deadline', dueDate: '2026-12-17', dueTime: null });
    const routine = makeItem({
      id: 'routine',
      kind: 'recurring',
      dueDate: '2026-12-17',
      dueTime: '09:00',
      recurrence: { unit: 'day', interval: 1 },
    });

    const feed = collectScheduleOccurrences(
      [visible, custom, hidden],
      [deadline, routine],
      calendars,
      rangeStart,
      rangeEnd,
    );
    expect(feed.map((o) => o.event?.id ?? o.item?.id)).toEqual([
      'deadline',
      'routine',
      'ev_visible',
      'ev_custom',
    ]);
    expect(feed.map((o) => o.type)).toEqual(['deadline', 'routine', 'event', 'event']);
    const byId = Object.fromEntries(feed.map((o) => [o.event?.id ?? o.item?.id, o]));
    expect(byId.ev_visible.color).toBe('#e2663c');
    expect(byId.ev_custom.color).toBe('#8f6414');
    expect(byId.deadline.color).toBe('#bf4e29');
    expect(byId.routine.color).toBe('#2f6b5e');
    expect(byId.ev_hidden).toBeUndefined();

    const allFeed = collectScheduleOccurrences(
      [visible, custom, hidden],
      [deadline, routine],
      calendars,
      rangeStart,
      rangeEnd,
      { includeHiddenCalendars: true },
    );
    expect(allFeed.map((o) => o.event?.id ?? o.item?.id)).toEqual([
      'deadline',
      'routine',
      'ev_hidden',
      'ev_visible',
      'ev_custom',
    ]);
  });

  it('matches search text against event and item fields', () => {
    const calendar = makeCalendar();
    const rangeStart = startOfDayMs('2026-12-17');
    const rangeEnd = endOfDayMs('2026-12-17');
    const ev = makeEvent({
      title: 'Dentist',
      description: 'Bring insurance card',
      location: 'Room 204',
    });
    const item = makeItem({ title: 'History essay', notes: 'Library books' });
    const feed = collectScheduleOccurrences([ev], [item], [calendar], rangeStart, rangeEnd);
    const eventOcc = feed.find((o) => o.type === 'event')!;
    const itemOcc = feed.find((o) => o.type === 'deadline')!;
    expect(matchesScheduleQuery(eventOcc, '')).toBe(true);
    expect(matchesScheduleQuery(eventOcc, '  dentist ')).toBe(true);
    expect(matchesScheduleQuery(eventOcc, 'INSURANCE')).toBe(true);
    expect(matchesScheduleQuery(eventOcc, 'room 204')).toBe(true);
    expect(matchesScheduleQuery(eventOcc, 'missing')).toBe(false);
    expect(matchesScheduleQuery(itemOcc, 'library')).toBe(true);
    expect(matchesScheduleQuery(itemOcc, 'dentist')).toBe(false);
  });

  it('lays out overlapping intervals without collisions', () => {
    expect(layoutOverlaps([])).toEqual([]);
    expect(layoutOverlaps([{ start: 0, end: 60 }, { start: 60, end: 120 }])).toEqual([
      { column: 0, columns: 1 },
      { column: 0, columns: 1 },
    ]);
    expect(
      layoutOverlaps([
        { start: 0, end: 60 },
        { start: 30, end: 90 },
        { start: 70, end: 120 },
        { start: 200, end: 260 },
      ]),
    ).toEqual([
      { column: 0, columns: 2 },
      { column: 1, columns: 2 },
      { column: 0, columns: 2 },
      { column: 0, columns: 1 },
    ]);
  });

  it('formats time ranges and reminder copy in local time', () => {
    expect(formatTimeRange(localMs('2026-12-17', 14), localMs('2026-12-17', 15, 30), false)).toBe(
      '14:00 – 15:30',
    );
    expect(formatTimeRange(localMs('2026-12-17', 14), localMs('2026-12-17', 15, 30), true)).toBe(
      'All day',
    );
    expect(formatTimeRange(localMs('2026-12-17', 23), localMs('2026-12-18', 1), false)).toBe(
      '23:00 – Tomorrow 01:00',
    );

    const start = localMs('2026-12-17', 14);
    expect(eventReminderNotificationBody(start, false, localMs('2026-12-17', 13, 50))).toBe(
      'Starts today at 14:00.',
    );
    expect(eventReminderNotificationBody(start, false, localMs('2026-12-16', 14))).toBe(
      'Starts tomorrow at 14:00.',
    );
    expect(eventReminderNotificationBody(localMs('2026-12-20', 0), true, localMs('2026-12-19', 0))).toBe(
      'Starts tomorrow.',
    );
    expect(eventReminderNotificationBody(localMs('2026-12-20', 0), true, localMs('2026-12-17', 9))).toBe(
      'Starts Sunday.',
    );
    expect(
      eventDateSpan(
        makeEvent({
          start: localDateTimeToIso('2026-12-17', '23:00'),
          end: localDateTimeToIso('2026-12-18', '01:00'),
        }),
      ),
    ).toEqual({ startDate: '2026-12-17', endDate: '2026-12-18' });
  });
});
