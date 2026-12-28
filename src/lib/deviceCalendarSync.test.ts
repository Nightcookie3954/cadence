import { describe, expect, it } from 'vitest';
import type { AppData, CalendarEvent } from '../types';
import type { DeviceCalendar, DeviceEvent } from './cadenceNative';
import { emptyData, sanitizeData } from './storage';
import { parseBackupText } from './backup';
import { reducer } from '../store/AppStore';
import { collectScheduleOccurrences, startOfDayMs, endOfDayMs } from './calendarEvents';
import {
  deviceCalendarId,
  deviceSeriesKey,
  hiddenDeviceItemCount,
  mergeDeviceCalendarsAndEvents,
} from './deviceCalendarSync';

const NOW = '2026-12-18T12:00:00.000Z';

function argb(hex: string): number {
  return parseInt(`ff${hex.replace('#', '')}`, 16) | 0;
}

function deviceCalendar(overrides: Partial<DeviceCalendar> = {}): DeviceCalendar {
  return {
    id: '10',
    name: 'Family',
    color: argb('#e2663c'),
    accountName: 'me@gmail.com',
    ...overrides,
  };
}

function deviceEvent(overrides: Partial<DeviceEvent> = {}): DeviceEvent {
  return {
    eventId: '500',
    calendarId: '10',
    title: 'Dentist',
    description: 'Bring card',
    location: 'Clinic',
    startMs: Date.parse('2026-12-18T14:00:00.000Z'),
    endMs: Date.parse('2026-12-18T15:00:00.000Z'),
    allDay: false,
    color: null,
    ...overrides,
  };
}

function sync(
  state: AppData,
  deviceCalendars: DeviceCalendar[],
  deviceEvents: DeviceEvent[],
  now = NOW,
): AppData {
  return reducer(state, {
    type: 'syncDeviceCalendars',
    deviceCalendars,
    deviceEvents,
    now,
  });
}

function deviceEventsOf(state: AppData): CalendarEvent[] {
  return (state.events ?? []).filter((event) => event.source === 'device');
}

function firstDeviceEvent(state: AppData): CalendarEvent {
  const event = deviceEventsOf(state)[0];
  if (!event) throw new Error('expected a device event');
  return event;
}

describe('device calendar import', () => {
  it('imports each device calendar with exact hex colour and resolves duplicates by account', () => {
    const merged = mergeDeviceCalendarsAndEvents(
      emptyData(),
      [
        deviceCalendar({ id: '1', name: 'Family', accountName: 'one@gmail.com', color: argb('#ffff00') }),
        deviceCalendar({ id: '2', name: 'Family', accountName: 'two@gmail.com', color: argb('#123456') }),
        deviceCalendar({ id: '3', name: 'Work', accountName: 'one@gmail.com', color: argb('#abcdef') }),
      ],
      [],
      NOW,
    );
    expect(merged.calendars.map((c) => c.name)).toEqual([
      'Personal',
      'Study',
      'Family · one@gmail.com',
      'Family · two@gmail.com',
      'Work',
    ]);
    const imported = merged.calendars.filter((c) => c.source === 'device');
    expect(imported.map((c) => c.color)).toEqual(['#ffff00', '#123456', '#abcdef']);
    expect(imported[2]).toMatchObject({ id: deviceCalendarId('3'), accountName: 'one@gmail.com' });
  });

  it('inherits the calendar colour when EVENT_COLOR is null and overrides when set', () => {
    const state = sync(
      emptyData(),
      [deviceCalendar({ color: argb('#ffff00') })],
      [
        deviceEvent({ eventId: 'inherit', color: null }),
        deviceEvent({ eventId: 'override', color: argb('#ff0000') }),
      ],
    );
    const inherited = deviceEventsOf(state).find((e) => e.sourceEventId === 'inherit')!;
    const overridden = deviceEventsOf(state).find((e) => e.sourceEventId === 'override')!;
    expect(inherited.color).toBeNull();
    expect(overridden.color).toBe('#ff0000');

    const occurrences = collectScheduleOccurrences(
      state.events ?? [],
      [],
      state.calendars ?? [],
      startOfDayMs('2026-12-18'),
      endOfDayMs('2026-12-18'),
    );
    expect(occurrences.find((o) => o.event?.id === inherited.id)?.color).toBe('#ffff00');
    expect(occurrences.find((o) => o.event?.id === overridden.id)?.color).toBe('#ff0000');
  });

  it('converts all-day UTC bounds into an inclusive local end date', () => {
    const state = sync(
      emptyData(),
      [deviceCalendar()],
      [
        deviceEvent({
          allDay: true,
          startMs: Date.UTC(2026, 11, 20),
          endMs: Date.UTC(2026, 11, 23),
          title: 'Trip',
        }),
      ],
    );
    const event = firstDeviceEvent(state);
    expect(event.allDay).toBe(true);
    expect(new Date(event.start).getDate()).toBe(20);
    expect(new Date(event.end).getDate()).toBe(22);
  });
});

describe('local override layer', () => {
  it('keeps an event edit across syncs, marks Google changes, and reset restores Google', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent()]);
    const baseEvent = firstDeviceEvent(state);
    const key = deviceSeriesKey(baseEvent.calendarId, baseEvent.sourceEventId!);

    state = reducer(state, {
      type: 'saveEventOverride',
      baseEventId: baseEvent.id,
      edited: { ...baseEvent, title: 'My dentist title', location: 'My clinic' },
    });
    expect(firstDeviceEvent(state).title).toBe('My dentist title');
    expect(state.eventOverrides?.[key]).toMatchObject({ title: 'My dentist title', location: 'My clinic' });
    expect(state.deviceEventBase?.[baseEvent.id].title).toBe('Dentist');

    state = sync(state, [deviceCalendar()], [deviceEvent()]);
    expect(firstDeviceEvent(state).title).toBe('My dentist title');
    expect(state.eventOverrides?.[key]?.googleChanged).toBeUndefined();

    // Google changes title (a field also overridden) and location.
    state = sync(
      state,
      [deviceCalendar()],
      [deviceEvent({ title: 'Dentist moved', location: 'New clinic' })],
    );
    expect(firstDeviceEvent(state).title).toBe('My dentist title');
    expect(firstDeviceEvent(state).location).toBe('My clinic');
    expect(state.deviceEventBase?.[baseEvent.id].title).toBe('Dentist moved');
    expect(state.eventOverrides?.[key]?.googleChanged).toMatchObject({ title: true, location: true });

    state = reducer(state, { type: 'resetEventOverride', key });
    expect(firstDeviceEvent(state).title).toBe('Dentist moved');
    expect(firstDeviceEvent(state).location).toBe('New clinic');
    expect(state.eventOverrides?.[key]).toBeUndefined();
  });

  it('keeps a local tombstone across sync and restore brings the event back', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent()]);
    const event = firstDeviceEvent(state);
    const key = deviceSeriesKey(event.calendarId, event.sourceEventId!);

    state = reducer(state, { type: 'deleteEvent', id: event.id });
    expect(deviceEventsOf(state)).toHaveLength(0);
    expect(state.eventTombstones).toEqual([key]);
    expect(hiddenDeviceItemCount(state)).toBe(1);

    state = sync(state, [deviceCalendar()], [deviceEvent()]);
    expect(deviceEventsOf(state)).toHaveLength(0);
    expect(state.eventTombstones).toEqual([key]);

    state = reducer(state, { type: 'restoreHiddenDeviceItems' });
    expect(deviceEventsOf(state)).toHaveLength(1);
    expect(state.eventTombstones).toEqual([]);
  });

  it('removes an override when Google deletes the source event', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent()]);
    const event = firstDeviceEvent(state);
    const key = deviceSeriesKey(event.calendarId, event.sourceEventId!);
    state = reducer(state, {
      type: 'saveEventOverride',
      baseEventId: event.id,
      edited: { ...event, title: 'Mine' },
    });
    expect(state.eventOverrides?.[key]).toBeDefined();

    state = sync(state, [deviceCalendar()], []);
    expect(state.eventOverrides?.[key]).toBeUndefined();
    expect(state.deviceEventBase).toEqual({});
    expect(deviceEventsOf(state)).toHaveLength(0);
  });

  it('keeps calendar rename/recolour overrides across sync, and reset restores Google values', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent()]);
    const imported = state.calendars!.find((c) => c.source === 'device')!;
    const id = imported.id;

    state = reducer(state, {
      type: 'updateCalendar',
      calendar: { ...imported, name: 'My family', color: '#123456', visible: false },
    });
    expect(state.calendars!.find((c) => c.id === id)).toMatchObject({
      name: 'My family',
      color: '#123456',
      visible: false,
    });

    state = sync(
      state,
      [deviceCalendar({ name: 'Google family', color: argb('#abcdef') })],
      [deviceEvent()],
    );
    expect(state.calendars!.find((c) => c.id === id)).toMatchObject({
      name: 'My family',
      color: '#123456',
      visible: false,
    });
    expect(state.deviceCalendarBase?.[id]).toMatchObject({ name: 'Google family', color: '#abcdef' });
    expect(state.calendarOverrides?.[id]?.googleChanged).toEqual({ name: true, color: true });

    state = reducer(state, { type: 'resetCalendarOverride', id });
    expect(state.calendars!.find((c) => c.id === id)).toMatchObject({
      name: 'Google family',
      color: '#abcdef',
      visible: false,
    });
  });

  it('keeps a deleted device calendar hidden across sync until restored', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent()]);
    const imported = state.calendars!.find((c) => c.source === 'device')!;
    state = reducer(state, { type: 'deleteCalendar', id: imported.id });
    expect(state.calendars!.some((c) => c.id === imported.id)).toBe(false);
    expect(deviceEventsOf(state)).toHaveLength(0);
    expect(hiddenDeviceItemCount(state)).toBe(1);

    state = sync(state, [deviceCalendar()], [deviceEvent()]);
    expect(state.calendars!.some((c) => c.id === imported.id)).toBe(false);
    expect(deviceEventsOf(state)).toHaveLength(0);

    state = reducer(state, { type: 'restoreHiddenDeviceItems' });
    expect(state.calendars!.find((c) => c.id === imported.id)?.name).toBe('Family');
    expect(deviceEventsOf(state)).toHaveLength(1);
  });

  it('applies edits and deletes to the whole recurring series for now', () => {
    const firstStart = Date.parse('2026-12-18T14:00:00.000Z');
    const secondStart = firstStart + 7 * 24 * 60 * 60 * 1000;
    let state = sync(
      emptyData(),
      [deviceCalendar()],
      [
        deviceEvent({ eventId: 'series', startMs: firstStart, endMs: firstStart + 3600_000 }),
        deviceEvent({ eventId: 'series', startMs: secondStart, endMs: secondStart + 3600_000 }),
      ],
    );
    expect(deviceEventsOf(state)).toHaveLength(2);
    const first = firstDeviceEvent(state);
    state = reducer(state, {
      type: 'saveEventOverride',
      baseEventId: first.id,
      edited: { ...first, title: 'Series edited' },
    });
    expect(deviceEventsOf(state).map((e) => e.title)).toEqual(['Series edited', 'Series edited']);
    const key = deviceSeriesKey(first.calendarId, 'series');
    expect(Object.keys(state.eventOverrides ?? {})).toEqual([key]);

    state = reducer(state, { type: 'deleteEvent', id: firstDeviceEvent(state).id });
    expect(deviceEventsOf(state)).toHaveLength(0);
    expect(state.eventTombstones).toEqual([key]);
  });

  it('includes overrides and tombstones in backup export/import sanitisation', () => {
    let state = sync(emptyData(), [deviceCalendar()], [deviceEvent(), deviceEvent({ eventId: 'second' })]);
    const first = firstDeviceEvent(state);
    const second = state.events!.find((e) => e.sourceEventId === 'second')!;
    state = reducer(state, {
      type: 'saveEventOverride',
      baseEventId: first.id,
      edited: { ...first, title: 'Mine' },
    });
    state = reducer(state, { type: 'deleteEvent', id: second.id });

    const backupText = JSON.stringify({
      app: 'cadence',
      exportedAt: NOW,
      data: state,
      photos: {},
    });
    const parsed = parseBackupText(backupText);
    expect(Object.keys(parsed.data.eventOverrides ?? {})).toHaveLength(1);
    expect(parsed.data.eventTombstones).toHaveLength(1);
    expect(parsed.data.deviceEventBase?.[first.id]?.title).toBe('Dentist');

    const sanitized = sanitizeData(JSON.parse(JSON.stringify(state)));
    expect(sanitized.eventOverrides).toEqual(state.eventOverrides);
    expect(sanitized.eventTombstones).toEqual(state.eventTombstones);
  });
});
