import { describe, expect, it } from 'vitest';
import type { Calendar, CalendarEvent } from '../types';
import { emptyData } from '../lib/storage';
import { reducer } from './AppStore';

const ISO = '2026-12-01T10:00:00.000Z';

function makeCalendar(overrides: Partial<Calendar> = {}): Calendar {
  return {
    id: 'cal_work',
    name: 'Work',
    color: '#2f6b5e',
    visible: true,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'ev1',
    title: 'Dentist',
    description: '',
    start: '2026-12-17T14:00:00.000Z',
    end: '2026-12-17T15:00:00.000Z',
    allDay: false,
    calendarId: 'cal_personal',
    color: null,
    recurrence: null,
    reminders: [{ id: 'r1', minutesBefore: 10 }],
    createdAt: ISO,
    updatedAt: ISO,
    ...overrides,
  };
}

describe('calendar reducer actions', () => {
  it('adds and updates calendars, seeding defaults when none are stored', () => {
    let state = reducer(emptyData(), { type: 'addCalendar', calendar: makeCalendar() });
    expect(state.calendars?.map((c) => c.id)).toEqual(['cal_personal', 'cal_1', 'cal_work']);

    state = reducer(state, {
      type: 'updateCalendar',
      calendar: makeCalendar({ name: 'Work & study', visible: false, color: '#e2663c' }),
    });
    expect(state.calendars?.find((c) => c.id === 'cal_work')).toMatchObject({
      name: 'Work & study',
      visible: false,
      color: '#e2663c',
    });

    const legacy = { ...emptyData(), calendars: undefined };
    const updatedLegacy = reducer(legacy, {
      type: 'updateCalendar',
      calendar: makeCalendar({ id: 'cal_personal', name: 'Life', visible: false }),
    });
    expect(updatedLegacy.calendars?.map((c) => c.id)).toEqual(['cal_personal', 'cal_1']);
    expect(updatedLegacy.calendars?.[0]).toMatchObject({ name: 'Life', visible: false });
  });

  it('deletes a calendar, cascades its events and clears only their fired reminders', () => {
    const state = {
      ...emptyData(),
      calendars: [...emptyData().calendars!, makeCalendar()],
      events: [
        makeEvent({ id: 'ev_work', calendarId: 'cal_work' }),
        makeEvent({ id: 'ev_home', calendarId: 'cal_personal' }),
      ],
      firedReminders: {
        'event|ev_work|2026-12-17T14:00:00.000Z|r1|10': 100,
        'event|ev_home|2026-12-17T14:00:00.000Z|r1|10': 200,
        'item_1|2026-12-17|60': 300,
      },
    };
    const next = reducer(state, { type: 'deleteCalendar', id: 'cal_work' });
    expect(next.calendars?.map((c) => c.id)).toEqual(['cal_personal', 'cal_1']);
    expect(next.events?.map((e) => e.id)).toEqual(['ev_home']);
    expect(Object.keys(next.firedReminders).sort()).toEqual([
      'event|ev_home|2026-12-17T14:00:00.000Z|r1|10',
      'item_1|2026-12-17|60',
    ]);
  });

  it('stores imported calendar edits as overrides and allows local removal', () => {
    const deviceCalendar = makeCalendar({
      id: 'device_cal_10',
      name: 'Family',
      color: '#ffff00',
      source: 'device',
      deviceId: '10',
    });
    const base = { ...emptyData(), calendars: [...emptyData().calendars!, deviceCalendar] };
    const updated = reducer(base, {
      type: 'updateCalendar',
      calendar: { ...deviceCalendar, name: 'My family', color: '#000000', visible: false },
    });
    expect(updated.calendars!.find((c) => c.id === 'device_cal_10')).toMatchObject({
      name: 'My family',
      color: '#000000',
      visible: false,
    });
    expect(updated.calendarOverrides?.['device_cal_10']).toMatchObject({
      name: 'My family',
      color: '#000000',
    });
    const removed = reducer(updated, { type: 'deleteCalendar', id: 'device_cal_10' });
    expect(removed.calendars!.some((c) => c.id === 'device_cal_10')).toBe(false);
    expect(removed.calendarOverrides?.['device_cal_10']?.deleted).toBe(true);
  });

  it('rejects adding local events directly to device calendars', () => {
    const deviceCalendar = makeCalendar({
      id: 'device_cal_10',
      name: 'Family',
      source: 'device',
      deviceId: '10',
    });
    const base = {
      ...emptyData(),
      calendars: [...emptyData().calendars!, deviceCalendar],
      events: [makeEvent({ id: 'local_ev', calendarId: 'cal_personal' })],
    };
    expect(
      reducer(base, {
        type: 'addEvent',
        event: makeEvent({ id: 'new', calendarId: 'device_cal_10' }),
      }),
    ).toBe(base);
  });

  it('removes device calendars and events that disappeared on re-sync', () => {
    const deviceCalendar = makeCalendar({
      id: 'device_cal_10',
      name: 'Family',
      source: 'device',
      deviceId: '10',
    });
    const base = {
      ...emptyData(),
      calendars: [...emptyData().calendars!, deviceCalendar],
      events: [
        makeEvent({ id: 'device_ev', calendarId: 'device_cal_10', source: 'device' }),
        makeEvent({ id: 'local_ev', calendarId: 'cal_personal' }),
      ],
    };
    const next = reducer(base, {
      type: 'syncDeviceCalendars',
      deviceCalendars: [],
      deviceEvents: [],
      now: '2026-12-18T12:00:00.000Z',
    });
    expect(next.calendars?.some((c) => c.id === 'device_cal_10')).toBe(false);
    expect(next.events?.map((e) => e.id)).toEqual(['local_ev']);
  });

  it('deleting a calendar without events still removes it', () => {
    const state = { ...emptyData(), events: [makeEvent()] };
    const next = reducer(state, { type: 'deleteCalendar', id: 'cal_1' });
    expect(next.calendars?.map((c) => c.id)).toEqual(['cal_personal']);
    expect(next.events).toEqual(state.events);
  });
});

describe('event reducer actions', () => {
  it('adds, updates and deletes events', () => {
    let state = reducer(emptyData(), { type: 'addEvent', event: makeEvent() });
    expect(state.events?.map((e) => e.id)).toEqual(['ev1']);

    state = reducer(state, {
      type: 'updateEvent',
      event: { ...state.events![0], title: 'Dentist appointment' },
    });
    expect(state.events?.[0].title).toBe('Dentist appointment');

    state = reducer(state, { type: 'deleteEvent', id: 'ev1' });
    expect(state.events).toEqual([]);
  });

  it('clears a changed event’s fired reminders but keeps unrelated keys', () => {
    const base = {
      ...emptyData(),
      events: [makeEvent({ id: 'ev1' }), makeEvent({ id: 'ev2' })],
      firedReminders: {
        'event|ev1|2026-12-17T14:00:00.000Z|r1|10': 100,
        'event|ev2|2026-12-17T14:00:00.000Z|r1|10': 200,
        'item_1|2026-12-17|60': 300,
      },
    };

    const renamed = reducer(base, {
      type: 'updateEvent',
      event: { ...base.events[0], title: 'Renamed only', updatedAt: ISO },
    });
    expect(Object.keys(renamed.firedReminders).sort()).toEqual([
      'event|ev1|2026-12-17T14:00:00.000Z|r1|10',
      'event|ev2|2026-12-17T14:00:00.000Z|r1|10',
      'item_1|2026-12-17|60',
    ]);

    const retimed = reducer(base, {
      type: 'updateEvent',
      event: { ...base.events[0], start: '2026-12-17T16:00:00.000Z', end: '2026-12-17T17:00:00.000Z' },
    });
    expect(Object.keys(retimed.firedReminders).sort()).toEqual([
      'event|ev2|2026-12-17T14:00:00.000Z|r1|10',
      'item_1|2026-12-17|60',
    ]);

    const reReminded = reducer(base, {
      type: 'updateEvent',
      event: { ...base.events[0], reminders: [{ id: 'r2', minutesBefore: 60 }] },
    });
    expect(reReminded.firedReminders['event|ev1|2026-12-17T14:00:00.000Z|r1|10']).toBeUndefined();
    expect(reReminded.firedReminders['event|ev2|2026-12-17T14:00:00.000Z|r1|10']).toBe(200);
  });

  it('clears only the deleted event’s fired reminders', () => {
    const state = {
      ...emptyData(),
      events: [makeEvent({ id: 'ev1' }), makeEvent({ id: 'ev2' })],
      firedReminders: {
        'event|ev1|occ1|r1|10': 100,
        'event|ev2|occ1|r1|10': 200,
        'ev1|2026-12-17|60': 300,
      },
    };
    const next = reducer(state, { type: 'deleteEvent', id: 'ev1' });
    expect(next.events?.map((e) => e.id)).toEqual(['ev2']);
    expect(Object.keys(next.firedReminders).sort()).toEqual([
      'ev1|2026-12-17|60',
      'event|ev2|occ1|r1|10',
    ]);
  });
});
