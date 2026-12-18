import { describe, expect, it } from 'vitest';
import { MAX_REMINDER_OFFSET_MINUTES } from './reminders';
import { emptyData, sanitizeData } from './storage';
import { parseBackupText } from './backup';
import { makeItem } from './fakes';

const ISO = '2026-12-01T10:00:00.000Z';

function rawEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ev1',
    title: 'Dentist',
    description: 'Bring insurance card',
    start: '2026-12-17T14:00:00.000Z',
    end: '2026-12-17T15:00:00.000Z',
    allDay: false,
    calendarId: 'cal_personal',
    color: '#e2663c',
    recurrence: null,
    reminders: [],
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

describe('calendar/event storage migration', () => {
  it('seeds empty installs with starter calendars', () => {
    const data = emptyData();
    expect(data.calendars?.map((c) => c.id)).toEqual(['cal_personal', 'cal_1']);
    expect(data.events).toEqual([]);
  });

  it('loads old data without calendars or events unchanged', () => {
    const oldItem = makeItem({ id: 'legacy_item' });
    const clean = sanitizeData({
      version: 1,
      items: [oldItem],
      subjects: [],
      sessions: [],
      completions: [],
      firedReminders: { 'legacy_item|2026-12-17|60': 123 },
      settings: { notificationsEnabled: false },
    });
    expect(clean.calendars).toEqual([]);
    expect(clean.events).toEqual([]);
    expect(clean.items).toEqual([oldItem]);
    expect(clean.firedReminders).toEqual({ 'legacy_item|2026-12-17|60': 123 });
    expect(clean.settings.notificationsEnabled).toBe(false);
  });

  it('drops old built-in sample tasks, events, sessions and subjects on load', () => {
    const clean = sanitizeData({
      version: 1,
      items: [
        makeItem({ id: 'sample_essay', title: 'History essay' }),
        makeItem({ id: 'item_kept', title: 'Mine' }),
      ],
      subjects: [
        { id: 'sample_sub', name: 'Sample', color: '#2f6b5e', createdAt: ISO },
        { id: 'sub_mine', name: 'Maths', color: '#2f6b5e', createdAt: ISO },
      ],
      sessions: [
        {
          id: 'sample_s_0',
          subjectId: 'sample_sub',
          subjectName: 'Sample',
          minutes: 25,
          startedAt: ISO,
          endedAt: ISO,
        },
        {
          id: 'sess_mine',
          subjectId: 'sub_mine',
          subjectName: 'Maths',
          minutes: 25,
          startedAt: ISO,
          endedAt: ISO,
        },
      ],
      completions: [
        {
          id: 'done_sample',
          itemId: 'sample_essay',
          kind: 'deadline',
          title: 'History essay',
          dueDate: '2026-12-17',
          completedAt: ISO,
        },
        {
          id: 'done_mine',
          itemId: 'item_kept',
          kind: 'deadline',
          title: 'Mine',
          dueDate: '2026-12-17',
          completedAt: ISO,
        },
      ],
      firedReminders: {
        'sample_essay|2026-12-17|60': 1,
        'event|sample_event_study|2026-12-17T18:00:00.000Z|10': 1,
        'item_kept|2026-12-17|60': 2,
      },
      events: [
        rawEvent({ id: 'sample_event_study', title: 'Study group' }),
        rawEvent({ id: 'ev_kept', title: 'Dentist' }),
      ],
    });
    expect(clean.items.map((i) => i.id)).toEqual(['item_kept']);
    expect(clean.subjects.map((s) => s.id)).toEqual(['sub_mine']);
    expect(clean.sessions.map((s) => s.id)).toEqual(['sess_mine']);
    expect(clean.completions.map((c) => c.id)).toEqual(['done_mine']);
    expect(clean.events?.map((e) => e.id)).toEqual(['ev_kept']);
    expect(clean.firedReminders).toEqual({ 'item_kept|2026-12-17|60': 2 });
  });

  it('loads old backup files and keeps new records from newer backups', () => {
    const oldBackup = JSON.stringify({
      app: 'cadence',
      exportedAt: ISO,
      data: {
        version: 1,
        items: [makeItem({ id: 'legacy_item' })],
        subjects: [],
        sessions: [],
        completions: [],
        firedReminders: {},
        settings: { notificationsEnabled: true },
      },
      photos: {},
    });
    const oldParsed = parseBackupText(oldBackup);
    expect(oldParsed.data.items.map((i) => i.id)).toEqual(['legacy_item']);
    expect(oldParsed.data.calendars).toEqual([]);
    expect(oldParsed.data.events).toEqual([]);

    const newBackup = JSON.stringify({
      app: 'cadence',
      exportedAt: ISO,
      data: {
        version: 1,
        items: [],
        subjects: [],
        sessions: [],
        completions: [],
        firedReminders: { 'event|ev1|x|r1|10': 5 },
        settings: { notificationsEnabled: true },
        calendars: [
          { id: 'cal_work', name: 'Work', color: '#2f6b5e', visible: false },
        ],
        events: [rawEvent({ reminders: [{ id: 'r1', minutesBefore: 10 }] })],
      },
      photos: {},
    });
    const parsed = parseBackupText(newBackup);
    expect(parsed.data.calendars).toEqual([
      { id: 'cal_work', name: 'Work', color: '#2f6b5e', visible: false },
    ]);
    expect(parsed.data.events).toHaveLength(1);
    expect(parsed.data.events?.[0]).toMatchObject({
      id: 'ev1',
      calendarId: 'cal_personal',
      reminders: [{ id: 'r1', minutesBefore: 10 }],
    });
    expect(parsed.data.firedReminders).toEqual({});
  });

  it('validates and normalizes calendars, dropping duplicate ids and bad rows', () => {
    const clean = sanitizeData({
      calendars: [
        { id: 'c1', name: '  Study  ', color: '#2F6B5E', visible: false, description: ' Notes ' },
        { id: 'c1', name: 'Duplicate', color: '#e2663c' },
        { id: 'c2', name: 'Default colour', color: 'blue' },
        { id: 'c3', name: '   ', color: '#e2663c' },
        { id: '', name: 'No id', color: '#e2663c' },
        'bad',
        { id: 'c4', name: 'Visible as string', color: '#bf4e29', visible: 'no' },
      ],
    });
    expect(clean.calendars).toEqual([
      { id: 'c1', name: 'Study', color: '#2F6B5E', visible: false, description: 'Notes' },
      { id: 'c2', name: 'Default colour', color: '#2f6b5e', visible: true },
      { id: 'c4', name: 'Visible as string', color: '#bf4e29', visible: true },
    ]);
  });

  it('validates events, reminders, colours and recurrence', () => {
    const clean = sanitizeData({
      events: [
        rawEvent({
          title: '  Dentist  ',
          location: '  Room 4  ',
          color: 'blue',
          description: 42,
          recurrence: { unit: 'fortnight', interval: 2 },
          reminders: [
            { id: 'r1', minutesBefore: 10 },
            { id: 'r2', minutesBefore: 0 },
            { id: 'r3', minutesBefore: MAX_REMINDER_OFFSET_MINUTES + 1 },
            { id: 'r4', minutesBefore: 1.5 },
            { id: 'r5', minutesBefore: -1 },
            { id: 'r1', minutesBefore: 60 },
            { minutesBefore: 5 },
            { id: 'r6', minutesBefore: 1440 },
          ],
        }),
        rawEvent({ id: 'ev2', recurrence: { unit: 'week', interval: 0 }, allDay: 1 }),
        rawEvent({
          id: 'ev3',
          start: '2026-12-17T14:00:00Z',
          end: '2026-12-17T13:00:00Z',
        }),
        rawEvent({ id: 'ev4', start: '2026-12-17T14:00:00', end: '2026-12-17T15:00:00' }),
        rawEvent({ id: 'ev5', start: '2026-02-30T10:00:00Z', end: '2026-02-30T11:00:00Z' }),
        rawEvent({ id: 'ev6', title: '   ' }),
        rawEvent({ id: 'ev7', calendarId: '   ' }),
        rawEvent({ id: 'ev1', title: 'Duplicate id' }),
        'not an object',
      ],
    });
    expect(clean.events?.map((e) => e.id)).toEqual(['ev1', 'ev2', 'ev3']);
    const [ev1, ev2, ev3] = clean.events!;
    expect(ev1).toMatchObject({
      title: 'Dentist',
      location: 'Room 4',
      color: null,
      description: '',
      recurrence: null,
      reminders: [
        { id: 'r1', minutesBefore: 10 },
        { id: 'r2', minutesBefore: 0 },
        { id: 'r6', minutesBefore: 1440 },
      ],
    });
    expect(ev2).toMatchObject({
      allDay: true,
      recurrence: { unit: 'week', interval: 1 },
    });
    expect(ev3.end).toBe(ev3.start);
  });

  it('keeps optional event fields and strict ISO validation', () => {
    const clean = sanitizeData({
      events: [
        rawEvent({
          id: 'ev_custom',
          title: '  Custom  ',
          location: '   ',
          color: '#8F6414',
          recurrence: { unit: 'month', interval: 9999 },
          start: '2026-12-17T14:00:00.123+01:00',
          end: '2026-12-17T15:00:00.123+01:00',
        }),
        rawEvent({ id: 'ev_no_tz', start: '2026-12-17T14:00:00', end: '2026-12-17T15:00:00' }),
      ],
    });
    expect(clean.events).toHaveLength(1);
    expect(clean.events?.[0]).toMatchObject({
      id: 'ev_custom',
      title: 'Custom',
      color: '#8F6414',
      recurrence: { unit: 'month', interval: 999 },
      start: '2026-12-17T14:00:00.123+01:00',
      end: '2026-12-17T15:00:00.123+01:00',
    });
    expect(clean.events?.[0].location).toBeUndefined();
  });
});
