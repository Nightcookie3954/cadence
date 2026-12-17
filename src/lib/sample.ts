import type { AppData, CalendarEvent, Item, StudySession, Subject } from '../types';
import { addDays, todayStr } from './dates';
import { defaultBlockedPackages } from './blocklist';
import { allDayEndIso, allDayStartIso, defaultCalendars } from './calendarEvents';

/** Realistic starter data so a fresh install has something to explore. */
export function buildSampleData(now: Date = new Date()): AppData {
  const today = todayStr(now);
  const iso = now.toISOString();

  const item = (partial: Partial<Item> & Pick<Item, 'id' | 'kind' | 'title' | 'dueDate'>): Item => ({
    notes: '',
    dueTime: null,
    recurrence: null,
    reminderOffsetMinutes: null,
    reminderTime: null,
    hasPhoto: false,
    createdAt: iso,
    updatedAt: iso,
    completedAt: null,
    ...partial,
  });

  const items: Item[] = [
    item({
      id: 'sample_essay',
      kind: 'deadline',
      title: 'History essay — first draft',
      notes: 'Focus on the causes section. Bring the printed draft to class.',
      dueDate: addDays(today, 3),
      dueTime: '14:00',
      reminderOffsetMinutes: 1440,
    }),
    item({
      id: 'sample_books',
      kind: 'deadline',
      title: 'Return library books',
      dueDate: addDays(today, 1),
      dueTime: '12:00',
      reminderOffsetMinutes: 60,
    }),
    item({
      id: 'sample_invoice',
      kind: 'deadline',
      title: 'Pay the dentist invoice',
      notes: 'Invoice 1042 — due last week.',
      dueDate: addDays(today, -1),
      reminderOffsetMinutes: 0,
    }),
    item({
      id: 'sample_plants',
      kind: 'recurring',
      title: 'Water the plants',
      dueDate: today,
      dueTime: '09:00',
      recurrence: { unit: 'week', interval: 1 },
      reminderOffsetMinutes: 0,
    }),
    item({
      id: 'sample_desk',
      kind: 'recurring',
      title: 'Clear and wipe the desk',
      dueDate: addDays(today, -2),
      recurrence: { unit: 'week', interval: 2 },
    }),
    item({
      id: 'sample_alarm',
      kind: 'recurring',
      title: 'Test the smoke alarm',
      notes: 'Press the test button; replace the battery if the beep sounds weak.',
      dueDate: addDays(today, 42),
      recurrence: { unit: 'month', interval: 6 },
      reminderOffsetMinutes: 1440,
    }),
    item({
      id: 'sample_passport',
      kind: 'recurring',
      title: 'Check passport validity',
      dueDate: addDays(today, 120),
      recurrence: { unit: 'year', interval: 1 },
    }),
  ];

  const subjects: Subject[] = [
    { id: 'sub_maths', name: 'Maths', color: '#2f6b5e', createdAt: iso },
    { id: 'sub_history', name: 'History', color: '#b6542f', createdAt: iso },
    { id: 'sub_english', name: 'English', color: '#3f5f9e', createdAt: iso },
  ];

  const sessionAt = (offsetDays: number, subject: Subject, minutes: number, hour = 18): StudySession => {
    const date = addDays(today, offsetDays);
    const [y, m, d] = date.split('-').map(Number);
    const start = new Date(y, m - 1, d, hour, 0, 0, 0);
    const end = new Date(start.getTime() + minutes * 60_000);
    return {
      id: `sample_s_${offsetDays}_${subject.id}_${hour}`,
      subjectId: subject.id,
      subjectName: subject.name,
      minutes,
      startedAt: start.toISOString(),
      endedAt: end.toISOString(),
    };
  };

  const sessions: StudySession[] = [
    sessionAt(0, subjects[0], 25, 9),
    sessionAt(-1, subjects[1], 50, 17),
    sessionAt(-2, subjects[0], 25, 19),
    sessionAt(-3, subjects[2], 25, 16),
    sessionAt(-4, subjects[1], 50, 18),
    sessionAt(-6, subjects[0], 25, 11),
  ];

  const calendars = defaultCalendars();
  const atLocal = (dateStr: string, hour: number, minute = 0): string => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
  };
  const events: CalendarEvent[] = [
    {
      id: 'sample_event_study',
      title: 'Study group — chapter review',
      description: 'Bring the summary notes and two practice questions.',
      start: atLocal(today, 18, 0),
      end: atLocal(today, 19, 30),
      allDay: false,
      calendarId: calendars[1].id,
      location: 'Library room 2',
      color: null,
      recurrence: null,
      reminders: [
        { id: 'sample_rem_study_10', minutesBefore: 10 },
        { id: 'sample_rem_study_60', minutesBefore: 60 },
      ],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: 'sample_event_birthday',
      title: "Mum's birthday",
      description: 'Call in the morning and send the card.',
      start: allDayStartIso(addDays(today, 1)),
      end: allDayEndIso(addDays(today, 1)),
      allDay: true,
      calendarId: calendars[0].id,
      color: null,
      recurrence: { unit: 'year', interval: 1 },
      reminders: [{ id: 'sample_rem_birthday', minutesBefore: 1440 }],
      createdAt: iso,
      updatedAt: iso,
    },
    {
      id: 'sample_event_seminar',
      title: 'Weekly seminar',
      description: 'Rotating topics each week.',
      start: atLocal(addDays(today, 2), 16, 0),
      end: atLocal(addDays(today, 2), 17, 0),
      allDay: false,
      calendarId: calendars[1].id,
      location: 'Room 204',
      color: null,
      recurrence: { unit: 'week', interval: 1 },
      reminders: [{ id: 'sample_rem_seminar', minutesBefore: 30 }],
      createdAt: iso,
      updatedAt: iso,
    },
  ];

  return {
    version: 1,
    items,
    subjects,
    sessions,
    completions: [],
    firedReminders: {},
    settings: { notificationsEnabled: true, blockedPackages: defaultBlockedPackages() },
    achievements: {},
    calendars,
    events,
  };
}
