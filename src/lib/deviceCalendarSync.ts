import type {
  AppData,
  Calendar,
  CalendarEvent,
  CalendarOverride,
  EventOverride,
  EventOverrideField,
} from '../types';
import type { DeviceCalendar, DeviceEvent } from './cadenceNative';
import { addDays, fromUtcMs } from './dates';
import { CALENDAR_PALETTE, allDayEndIso, allDayStartIso } from './calendarEvents';
import { androidColorToHex } from './color';

export const DEVICE_CAL_ID_PREFIX = 'device_cal_';
export const DEVICE_EVENT_ID_PREFIX = 'device_evt_';
/** Re-sync window: one year back, two years ahead. */
export const DEVICE_SYNC_PAST_DAYS = 365;
export const DEVICE_SYNC_FUTURE_DAYS = 730;
export const DEVICE_CALENDAR_SYNC_EVENT = 'cadence:sync-device-calendars';

export const EVENT_OVERRIDE_FIELDS: EventOverrideField[] = [
  'title',
  'description',
  'location',
  'color',
  'start',
  'end',
  'allDay',
];

export function triggerDeviceCalendarSync(): void {
  try {
    window.dispatchEvent(new Event(DEVICE_CALENDAR_SYNC_EVENT));
  } catch {
    /* ignore */
  }
}

export function deviceCalendarId(deviceId: string): string {
  return `${DEVICE_CAL_ID_PREFIX}${deviceId}`;
}

export function deviceEventId(calendarId: string, eventId: string, startMs: number): string {
  return `${DEVICE_EVENT_ID_PREFIX}${calendarId}_${eventId}_${startMs}`;
}

/** Stable key for one device event series: calendar ID + source Events._ID. */
export function deviceSeriesKey(calendarId: string, sourceEventId: string): string {
  return `${calendarId}|${sourceEventId}`;
}

export function eventSeriesKey(event: CalendarEvent): string {
  return deviceSeriesKey(event.calendarId, event.sourceEventId ?? event.id);
}

function hasOwn<T extends object>(obj: T | undefined, key: PropertyKey): boolean {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

function eventFieldValue(event: CalendarEvent, field: EventOverrideField): string | boolean | null {
  switch (field) {
    case 'title':
      return event.title;
    case 'description':
      return event.description;
    case 'location':
      return event.location ?? '';
    case 'color':
      return event.color ?? null;
    case 'start':
      return event.start;
    case 'end':
      return event.end;
    case 'allDay':
      return event.allDay;
  }
}

function baseSnapshotOf(event: CalendarEvent) {
  return {
    title: event.title,
    description: event.description,
    location: event.location ?? '',
    color: event.color ?? null,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
  };
}

/** Builds the override diff for an edited imported event. Null means "matches Google". */
export function buildEventOverride(base: CalendarEvent, edited: CalendarEvent): EventOverride | null {
  const override: EventOverride = {
    baseEventId: base.id,
    base: baseSnapshotOf(base),
  };
  let differs = false;
  for (const field of EVENT_OVERRIDE_FIELDS) {
    if (eventFieldValue(edited, field) !== eventFieldValue(base, field)) {
      differs = true;
      if (field === 'allDay') override.allDay = edited.allDay;
      else if (field === 'color') override.color = edited.color ?? null;
      else if (field === 'location') override.location = edited.location ?? '';
      else override[field] = eventFieldValue(edited, field) as string;
    }
  }
  return differs ? override : null;
}

/** Applies local event overrides to one imported base occurrence. */
export function applyEventOverride(base: CalendarEvent, override: EventOverride): CalendarEvent {
  const next: CalendarEvent = { ...base };
  for (const field of EVENT_OVERRIDE_FIELDS) {
    if (!hasOwn(override, field)) continue;
    if (field === 'title') next.title = override.title ?? base.title;
    else if (field === 'description') next.description = override.description ?? '';
    else if (field === 'location') {
      if ((override.location ?? '').trim()) next.location = override.location;
      else delete next.location;
    } else if (field === 'color') next.color = override.color ?? null;
    else if (field === 'allDay') next.allDay = Boolean(override.allDay);
  }

  const baseSnap = override.base;
  if (baseSnap) {
    const baseStartMs = Date.parse(base.start);
    const baseEndMs = Date.parse(base.end);
    if (hasOwn(override, 'start') && baseSnap.start) {
      const delta = Date.parse(override.start ?? '') - Date.parse(baseSnap.start);
      if (Number.isFinite(delta) && Number.isFinite(baseStartMs)) {
        next.start = new Date(baseStartMs + delta).toISOString();
      }
    }
    if (hasOwn(override, 'end') && baseSnap.end) {
      const delta = Date.parse(override.end ?? '') - Date.parse(baseSnap.end);
      if (Number.isFinite(delta) && Number.isFinite(baseEndMs)) {
        next.end = new Date(baseEndMs + delta).toISOString();
      }
    }
  } else {
    // Legacy/minimal override without a base snapshot: apply exact times.
    if (hasOwn(override, 'start') && override.start) next.start = override.start;
    if (hasOwn(override, 'end') && override.end) next.end = override.end;
  }
  return next;
}

/** Updates a calendar override from a UI edit while preserving unrelated flags. */
export function updateCalendarOverride(
  base: Calendar,
  currentDisplayed: Calendar,
  existing: CalendarOverride | undefined,
  edited: Calendar,
): CalendarOverride | null {
  const next: CalendarOverride = { ...(existing ?? {}) };
  if (edited.name !== currentDisplayed.name) {
    if (edited.name !== base.name) {
      next.name = edited.name;
      next.baseName = base.name;
    } else {
      delete next.name;
      delete next.baseName;
    }
    if (next.googleChanged) {
      delete next.googleChanged.name;
      if (Object.keys(next.googleChanged).length === 0) delete next.googleChanged;
    }
  }
  if (edited.color !== currentDisplayed.color) {
    if (edited.color !== base.color) {
      next.color = edited.color;
      next.baseColor = base.color;
    } else {
      delete next.color;
      delete next.baseColor;
    }
    if (next.googleChanged) {
      delete next.googleChanged.color;
      if (Object.keys(next.googleChanged).length === 0) delete next.googleChanged;
    }
  }
  const meaningful =
    next.name !== undefined ||
    next.color !== undefined ||
    next.deleted === true ||
    next.baseName !== undefined ||
    next.baseColor !== undefined ||
    Boolean(next.googleChanged);
  return meaningful ? next : null;
}

/** Resolves the displayed calendar list from local calendars + device base + overrides. */
export function materializeCalendars(
  localCalendars: Calendar[],
  baseCalendars: Record<string, Calendar>,
  calendarOverrides: Record<string, CalendarOverride>,
): Calendar[] {
  const displayed: Calendar[] = [];
  for (const base of Object.values(baseCalendars)) {
    const override = calendarOverrides[base.id];
    if (override?.deleted) continue;
    displayed.push({
      ...base,
      name: override?.name ?? base.name,
      color: override?.color ?? base.color,
    });
  }
  return [...localCalendars, ...displayed];
}

export function deletedDeviceCalendarIds(
  calendarOverrides: Record<string, CalendarOverride>,
): Set<string> {
  const ids = new Set<string>();
  for (const [id, override] of Object.entries(calendarOverrides)) {
    if (override.deleted) ids.add(id);
  }
  return ids;
}

/** Resolves displayed events from local events + device base + overrides/tombstones. */
export function materializeEvents(
  localEvents: CalendarEvent[],
  baseEvents: Record<string, CalendarEvent>,
  eventOverrides: Record<string, EventOverride>,
  eventTombstones: string[],
  deletedCalendarIds?: Set<string>,
): CalendarEvent[] {
  const tombstones = new Set(eventTombstones);
  const displayed: CalendarEvent[] = [];
  for (const base of Object.values(baseEvents)) {
    if (deletedCalendarIds?.has(base.calendarId)) continue;
    const key = eventSeriesKey(base);
    if (tombstones.has(key)) continue;
    const override = eventOverrides[key];
    displayed.push(override ? applyEventOverride(base, override) : { ...base });
  }
  return [...localEvents, ...displayed];
}

function buildCalendarBase(
  deviceCalendar: DeviceCalendar,
  index: number,
  nameCounts: Map<string, number>,
  existingDisplayed: Calendar | undefined,
  existingBase: Calendar | undefined,
): Calendar {
  const baseName = (deviceCalendar.name || 'Calendar').trim() || `Calendar ${index + 1}`;
  const accountName = (deviceCalendar.accountName || '').trim();
  const duplicateName = (nameCounts.get(baseName) ?? 0) > 1;
  const displayName = duplicateName && accountName ? `${baseName} · ${accountName}` : baseName;
  const color =
    androidColorToHex(deviceCalendar.color) ??
    CALENDAR_PALETTE[index % CALENDAR_PALETTE.length].value;
  const calendar: Calendar = {
    id: deviceCalendarId(deviceCalendar.id),
    name: displayName.slice(0, 60),
    color,
    visible: existingDisplayed?.visible ?? existingBase?.visible ?? true,
    description: 'Synced from a device calendar',
    source: 'device',
    deviceId: String(deviceCalendar.id),
  };
  if (accountName) calendar.accountName = accountName;
  return calendar;
}

function buildEventBase(
  deviceEvent: DeviceEvent,
  nowIso: string,
  existingBase: CalendarEvent | undefined,
): CalendarEvent | null {
  const calendarId = deviceCalendarId(String(deviceEvent.calendarId));
  const startMs = deviceEvent.startMs;
  const endMs = deviceEvent.endMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;

  let start: string;
  let end: string;
  let allDay = Boolean(deviceEvent.allDay);
  if (allDay) {
    // CalendarProvider stores all-day event bounds as UTC midnight (end is exclusive).
    const startDate = fromUtcMs(startMs);
    let endDate = addDays(fromUtcMs(endMs), -1);
    if (endDate < startDate) endDate = startDate;
    start = allDayStartIso(startDate);
    end = allDayEndIso(endDate);
  } else {
    start = new Date(startMs).toISOString();
    end = new Date(Math.max(startMs, endMs)).toISOString();
    allDay = false;
  }

  const event: CalendarEvent = {
    id: deviceEventId(calendarId, String(deviceEvent.eventId), startMs),
    title: (deviceEvent.title || '').trim().slice(0, 200) || 'Untitled event',
    description: deviceEvent.description ?? '',
    start,
    end,
    allDay,
    calendarId,
    color: deviceEvent.color == null ? null : androidColorToHex(deviceEvent.color),
    source: 'device',
    sourceEventId: String(deviceEvent.eventId),
    recurrence: null,
    reminders: [],
    createdAt: existingBase?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  const location = (deviceEvent.location || '').trim();
  if (location) event.location = location.slice(0, 200);
  return event;
}

export interface DeviceSyncResult {
  calendars: Calendar[];
  events: CalendarEvent[];
  deviceCalendarBase: Record<string, Calendar>;
  deviceEventBase: Record<string, CalendarEvent>;
  calendarOverrides: Record<string, CalendarOverride>;
  eventOverrides: Record<string, EventOverride>;
  eventTombstones: string[];
}

/**
 * One-way sync of Android CalendarProvider data into Cadence.
 *
 * Google/device data is written only into the base maps. Local edits, colour
 * overrides, deleted calendars and hidden event series live in separate
 * override/tombstone maps and are re-applied after every sync.
 */
export function mergeDeviceCalendarsAndEvents(
  snapshot: Pick<
    AppData,
    | 'calendars'
    | 'events'
    | 'deviceCalendarBase'
    | 'deviceEventBase'
    | 'calendarOverrides'
    | 'eventOverrides'
    | 'eventTombstones'
  >,
  deviceCalendars: DeviceCalendar[],
  deviceEvents: DeviceEvent[],
  nowIso: string,
): DeviceSyncResult {
  const currentCalendars = snapshot.calendars ?? [];
  const currentEvents = snapshot.events ?? [];
  const localCalendars = currentCalendars.filter((c) => c.source !== 'device');
  const localEvents = currentEvents.filter((e) => e.source !== 'device');
  const existingDisplayedById = new Map(currentCalendars.map((c) => [c.id, c]));
  const oldBaseCalendars = snapshot.deviceCalendarBase ?? {};

  const nameCounts = new Map<string, number>();
  for (const deviceCalendar of deviceCalendars) {
    const baseName = (deviceCalendar.name || 'Calendar').trim() || 'Calendar';
    nameCounts.set(baseName, (nameCounts.get(baseName) ?? 0) + 1);
  }

  const deviceCalendarBase: Record<string, Calendar> = {};
  for (let index = 0; index < deviceCalendars.length; index++) {
    const deviceCalendar = deviceCalendars[index];
    const base = buildCalendarBase(
      deviceCalendar,
      index,
      nameCounts,
      existingDisplayedById.get(deviceCalendarId(deviceCalendar.id)),
      oldBaseCalendars[deviceCalendarId(deviceCalendar.id)],
    );
    deviceCalendarBase[base.id] = base;
  }

  const calendarOverrides: Record<string, CalendarOverride> = {};
  for (const [id, existing] of Object.entries(snapshot.calendarOverrides ?? {})) {
    const base = deviceCalendarBase[id];
    if (!base) continue;
    const next: CalendarOverride = { ...existing };
    if (next.name !== undefined) {
      if (next.baseName !== undefined && next.baseName !== base.name) {
        next.googleChanged = { ...(next.googleChanged ?? {}), name: true };
      }
      next.baseName = base.name;
    }
    if (next.color !== undefined) {
      if (next.baseColor !== undefined && next.baseColor !== base.color) {
        next.googleChanged = { ...(next.googleChanged ?? {}), color: true };
      }
      next.baseColor = base.color;
    }
    const meaningful =
      next.name !== undefined ||
      next.color !== undefined ||
      next.deleted === true ||
      Boolean(next.googleChanged);
    if (meaningful) calendarOverrides[id] = next;
  }

  const oldBaseEvents = snapshot.deviceEventBase ?? {};
  const deviceEventBase: Record<string, CalendarEvent> = {};
  for (const deviceEvent of deviceEvents) {
    const calendarId = deviceCalendarId(String(deviceEvent.calendarId));
    if (!deviceCalendarBase[calendarId]) continue;
    const event = buildEventBase(deviceEvent, nowIso, oldBaseEvents[
      deviceEventId(calendarId, String(deviceEvent.eventId), deviceEvent.startMs)
    ]);
    if (!event) continue;
    deviceEventBase[event.id] = event;
  }

  const seriesBase = new Map<string, CalendarEvent[]>();
  for (const base of Object.values(deviceEventBase)) {
    const key = eventSeriesKey(base);
    const list = seriesBase.get(key) ?? [];
    list.push(base);
    seriesBase.set(key, list);
  }

  const eventOverrides: Record<string, EventOverride> = {};
  for (const [key, existing] of Object.entries(snapshot.eventOverrides ?? {})) {
    const series = seriesBase.get(key);
    if (!series || series.length === 0) continue; // source event gone in Google
    const compareBase =
      (existing.baseEventId ? deviceEventBase[existing.baseEventId] : undefined) ??
      series[0];
    const next: EventOverride = { ...existing };
    const nextBase = { ...(existing.base ?? {}) };
    const changed = { ...(existing.googleChanged ?? {}) };
    for (const field of EVENT_OVERRIDE_FIELDS) {
      if (!hasOwn(existing, field)) continue;
      const newValue = eventFieldValue(compareBase, field);
      const oldValue = nextBase[field];
      if (oldValue !== undefined && oldValue !== newValue) {
        changed[field] = true;
      }
      if (field === 'allDay') nextBase.allDay = Boolean(newValue);
      else if (field === 'color') nextBase.color = newValue as string | null;
      else nextBase[field] = newValue as string;
    }
    next.base = nextBase;
    next.baseEventId = compareBase.id;
    if (Object.keys(changed).length > 0) next.googleChanged = changed;
    else delete next.googleChanged;
    eventOverrides[key] = next;
  }

  const eventTombstones = Array.from(
    new Set((snapshot.eventTombstones ?? []).filter((key) => seriesBase.has(key))),
  );

  const deletedCalendars = deletedDeviceCalendarIds(calendarOverrides);
  const calendars = materializeCalendars(localCalendars, deviceCalendarBase, calendarOverrides);
  const events = materializeEvents(
    localEvents,
    deviceEventBase,
    eventOverrides,
    eventTombstones,
    deletedCalendars,
  );

  return {
    calendars,
    events,
    deviceCalendarBase,
    deviceEventBase,
    calendarOverrides,
    eventOverrides,
    eventTombstones,
  };
}

export function isRecurringDeviceSeries(data: AppData, event: CalendarEvent): boolean {
  if (event.source !== 'device') return false;
  const baseEvents = data.deviceEventBase ?? {};
  const key = eventSeriesKey(event);
  let count = 0;
  for (const base of Object.values(baseEvents)) {
    if (eventSeriesKey(base) === key) count += 1;
    if (count > 1) return true;
  }
  return false;
}

export function hiddenDeviceItemCount(data: AppData): number {
  const tombstones = data.eventTombstones?.length ?? 0;
  const deletedCalendars = deletedDeviceCalendarIds(data.calendarOverrides ?? {}).size;
  return tombstones + deletedCalendars;
}
