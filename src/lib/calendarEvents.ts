import type { Calendar, CalendarEvent, Item, Recurrence } from '../types';
import {
  addDays,
  diffDays,
  dueTimestamp,
  formatFriendly,
  isValidTime,
  pad2,
  toDateStr,
} from './dates';
import { advanceOnce } from './recurrence';

/** Cadence palette values used for calendars and event colour swatches. */
export const CALENDAR_PALETTE: { name: string; value: string }[] = [
  { name: 'Coral', value: '#e2663c' },
  { name: 'Clay', value: '#bf4e29' },
  { name: 'Forest', value: '#2f6b5e' },
  { name: 'Deep forest', value: '#1e3a34' },
  { name: 'Amber', value: '#8f6414' },
];

const DEFAULT_CALENDAR_SEEDS: Omit<Calendar, 'id'>[] = [
  { name: 'Personal', color: '#e2663c', visible: true, description: 'Everyday plans and reminders' },
  { name: 'Study', color: '#2f6b5e', visible: true, description: 'Classes, revision and deadlines' },
];

/** Fresh starter calendars for new installs and old data with no calendar list. */
export function defaultCalendars(): Calendar[] {
  return DEFAULT_CALENDAR_SEEDS.map((seed, index) => ({
    ...seed,
    id: index === 0 ? 'cal_personal' : `cal_${index}`,
  }));
}

/** Uses stored calendars when present, otherwise the Cadence defaults. */
export function resolveCalendars(calendars?: Calendar[]): Calendar[] {
  return calendars && calendars.length > 0 ? calendars : defaultCalendars();
}

export function firstCalendarId(calendars?: Calendar[]): string {
  return resolveCalendars(calendars)[0].id;
}

export const MAX_OCCURRENCE_ITERATIONS = 5000;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|([+-])(\d{2}):(\d{2}))$/;

/** Strict ISO 8601 local date-time check with an explicit offset or Z. */
export function isValidIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_TIME.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return false;
  if (match[8] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return !Number.isNaN(Date.parse(value));
}

function dateParts(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.split('-').map(Number);
  return [y, m, d];
}

/** Local midnight at the start of a YYYY-MM-DD date. */
export function startOfDayMs(dateStr: string): number {
  const [y, m, d] = dateParts(dateStr);
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/** Final millisecond of a local YYYY-MM-DD date. */
export function endOfDayMs(dateStr: string): number {
  const [y, m, d] = dateParts(dateStr);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

export function allDayStartIso(dateStr: string): string {
  return new Date(startOfDayMs(dateStr)).toISOString();
}

export function allDayEndIso(dateStr: string): string {
  return new Date(endOfDayMs(dateStr)).toISOString();
}

/** Converts a local date + HH:mm into an ISO timestamp with timezone. */
export function localDateTimeToIso(dateStr: string, timeStr: string): string {
  const [y, m, d] = dateParts(dateStr);
  const [hh, mm] = (isValidTime(timeStr) ? timeStr : '09:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

export function localDateOfIso(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : toDateStr(new Date(ms));
}

export function localTimeOfIso(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '09:00';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatHourLabel(hour: number): string {
  return `${pad2(hour)}:00`;
}

export function formatTimeRange(startMs: number, endMs: number, allDay: boolean): string {
  if (allDay) return 'All day';
  const start = new Date(startMs);
  const end = new Date(endMs);
  const startLabel = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
  const endLabel = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
  if (toDateStr(start) === toDateStr(end)) return `${startLabel} – ${endLabel}`;
  return `${startLabel} – ${formatFriendly(toDateStr(end), toDateStr(start))} ${endLabel}`;
}

export interface EventOccurrence {
  key: string;
  event: CalendarEvent;
  start: number;
  end: number;
  startDate: string;
  endDate: string;
  allDay: boolean;
}

function localDateTimeMs(dateStr: string, hours: number, minutes: number, seconds: number, ms: number): number {
  const [y, m, d] = dateParts(dateStr);
  return new Date(y, m - 1, d, hours, minutes, seconds, ms).getTime();
}

function occurrenceTimes(
  baseStartMs: number,
  baseEndMs: number,
  allDay: boolean,
  occurrenceStartDate: string,
): { start: number; end: number } {
  const baseStart = new Date(baseStartMs);
  const baseEnd = new Date(baseEndMs);
  const baseStartDate = toDateStr(baseStart);
  const baseEndDate = toDateStr(baseEnd);
  const shift = diffDays(occurrenceStartDate, baseStartDate);

  if (allDay) {
    const span = Math.max(0, diffDays(baseEndDate, baseStartDate));
    const endDate = addDays(occurrenceStartDate, span);
    return { start: startOfDayMs(occurrenceStartDate), end: endOfDayMs(endDate) };
  }

  const start = localDateTimeMs(
    occurrenceStartDate,
    baseStart.getHours(),
    baseStart.getMinutes(),
    baseStart.getSeconds(),
    baseStart.getMilliseconds(),
  );
  const endDate = addDays(baseEndDate, shift);
  const end = localDateTimeMs(
    endDate,
    baseEnd.getHours(),
    baseEnd.getMinutes(),
    baseEnd.getSeconds(),
    baseEnd.getMilliseconds(),
  );
  return { start, end: Math.max(start, end) };
}

function overlaps(start: number, end: number, rangeStartMs: number, rangeEndMs: number): boolean {
  return end >= rangeStartMs && start <= rangeEndMs;
}

function normalizeBase(startMs: number, endMs: number, allDay: boolean): { start: number; end: number } {
  if (!allDay) return { start: startMs, end: Math.max(startMs, endMs) };
  const startDate = toDateStr(new Date(startMs));
  const rawEndDate = toDateStr(new Date(endMs));
  const endDate = rawEndDate < startDate ? startDate : rawEndDate;
  return { start: startOfDayMs(startDate), end: endOfDayMs(endDate) };
}

/**
 * Expands calendar events (including recurring ones) into concrete occurrences
 * overlapping the inclusive range. Recurrence preserves local wall-clock time
 * and duration, so DST changes never shift an event by an hour.
 */
export function expandEventOccurrences(
  events: CalendarEvent[],
  rangeStartMs: number,
  rangeEndMs: number,
): EventOccurrence[] {
  const out: EventOccurrence[] = [];

  for (const event of events) {
    const rawStart = Date.parse(event.start);
    const rawEnd = Date.parse(event.end);
    if (Number.isNaN(rawStart) || Number.isNaN(rawEnd)) continue;
    const base = normalizeBase(rawStart, rawEnd, event.allDay);
    const baseStartDate = toDateStr(new Date(base.start));

    if (!event.recurrence) {
      if (!overlaps(base.start, base.end, rangeStartMs, rangeEndMs)) continue;
      out.push({
        key: `${event.id}|${new Date(base.start).toISOString()}`,
        event,
        start: base.start,
        end: base.end,
        startDate: toDateStr(new Date(base.start)),
        endDate: toDateStr(new Date(base.end)),
        allDay: event.allDay,
      });
      continue;
    }

    const rec: Recurrence = event.recurrence;
    let occurrenceDate = baseStartDate;
    for (let i = 0; i < MAX_OCCURRENCE_ITERATIONS; i++) {
      const times = occurrenceTimes(base.start, base.end, event.allDay, occurrenceDate);
      if (times.start > rangeEndMs) break;
      if (overlaps(times.start, times.end, rangeStartMs, rangeEndMs)) {
        out.push({
          key: `${event.id}|${new Date(times.start).toISOString()}`,
          event,
          start: times.start,
          end: times.end,
          startDate: toDateStr(new Date(times.start)),
          endDate: toDateStr(new Date(times.end)),
          allDay: event.allDay,
        });
      }
      const next = advanceOnce(occurrenceDate, rec);
      if (next <= occurrenceDate) break;
      occurrenceDate = next;
    }
  }

  return out.sort((a, b) => a.start - b.start || a.event.title.localeCompare(b.event.title));
}

export interface ItemOccurrence {
  key: string;
  item: Item;
  dateStr: string;
  start: number;
  end: number;
  allDay: boolean;
  completed: boolean;
}

/**
 * Adapts existing deadlines and recurring items onto the schedule grid without
 * changing their stored shape. Timed entries occupy one hour; date-only entries
 * sit in the all-day row.
 */
export function expandItemOccurrences(
  items: Item[],
  rangeStartMs: number,
  rangeEndMs: number,
): ItemOccurrence[] {
  const out: ItemOccurrence[] = [];
  const rangeStartDate = toDateStr(new Date(rangeStartMs));
  const rangeEndDate = toDateStr(new Date(rangeEndMs));

  for (const item of items) {
    const time = isValidTime(item.dueTime) ? item.dueTime : null;
    const completed = item.kind === 'deadline' && Boolean(item.completedAt);

    const pushOccurrence = (dateStr: string) => {
      const start = time ? dueTimestamp(dateStr, time) : startOfDayMs(dateStr);
      const end = time ? start + 60 * 60_000 : endOfDayMs(dateStr);
      out.push({
        key: `${item.id}|${dateStr}`,
        item,
        dateStr,
        start,
        end,
        allDay: !time,
        completed,
      });
    };

    if (item.kind === 'deadline' || !item.recurrence) {
      if (item.dueDate >= rangeStartDate && item.dueDate <= rangeEndDate) {
        pushOccurrence(item.dueDate);
      }
      continue;
    }

    const rec = item.recurrence;
    let occurrenceDate = item.dueDate;
    for (let i = 0; i < MAX_OCCURRENCE_ITERATIONS; i++) {
      if (occurrenceDate > rangeEndDate) break;
      if (occurrenceDate >= rangeStartDate) pushOccurrence(occurrenceDate);
      const next = advanceOnce(occurrenceDate, rec);
      if (next <= occurrenceDate) break;
      occurrenceDate = next;
    }
  }

  return out.sort((a, b) => a.start - b.start || a.item.title.localeCompare(b.item.title));
}

export interface ScheduleOccurrence {
  key: string;
  type: 'event' | 'deadline' | 'routine';
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  startDate: string;
  endDate: string;
  color: string;
  calendarId: string;
  event?: CalendarEvent;
  item?: Item;
  completed?: boolean;
}

export interface CollectOptions {
  /** Overrides calendar visibility filtering (used by Agenda filters). */
  includeHiddenCalendars?: boolean;
}

/**
 * Combined calendar feed: visible calendar events plus the legacy deadlines and
 * routines adapter. Returned items are sorted all-day first, then by start time.
 */
export function collectScheduleOccurrences(
  events: CalendarEvent[],
  items: Item[],
  calendars: Calendar[],
  rangeStartMs: number,
  rangeEndMs: number,
  options: CollectOptions = {},
): ScheduleOccurrence[] {
  const resolved = resolveCalendars(calendars);
  const calendarById = new Map(resolved.map((c) => [c.id, c]));
  const fallbackColor = resolved[0]?.color ?? CALENDAR_PALETTE[0].value;
  const visibleEvents = events.filter((event) => {
    if (options.includeHiddenCalendars) return true;
    const cal = calendarById.get(event.calendarId);
    return cal ? cal.visible : true;
  });

  const out: ScheduleOccurrence[] = [];

  for (const occ of expandEventOccurrences(visibleEvents, rangeStartMs, rangeEndMs)) {
    const cal = calendarById.get(occ.event.calendarId);
    out.push({
      key: `event:${occ.key}`,
      type: 'event',
      title: occ.event.title,
      start: occ.start,
      end: occ.end,
      allDay: occ.allDay,
      startDate: occ.startDate,
      endDate: occ.endDate,
      color: occ.event.color || cal?.color || fallbackColor,
      calendarId: occ.event.calendarId,
      event: occ.event,
    });
  }

  for (const occ of expandItemOccurrences(items, rangeStartMs, rangeEndMs)) {
    const routine = occ.item.kind === 'recurring';
    out.push({
      key: `item:${occ.key}`,
      type: routine ? 'routine' : 'deadline',
      title: occ.item.title,
      start: occ.start,
      end: occ.end,
      allDay: occ.allDay,
      startDate: occ.dateStr,
      endDate: occ.dateStr,
      color: routine ? '#2f6b5e' : '#bf4e29',
      calendarId: 'items',
      item: occ.item,
      completed: occ.completed,
    });
  }

  return out.sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) ||
      a.start - b.start ||
      a.title.localeCompare(b.title) ||
      a.key.localeCompare(b.key),
  );
}

/** Occurrences that cover a local YYYY-MM-DD day, sorted for display. */
export function occurrencesOnDate(occurrences: ScheduleOccurrence[], dateStr: string): ScheduleOccurrence[] {
  return occurrences
    .filter((occ) => occ.startDate <= dateStr && occ.endDate >= dateStr)
    .sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        a.start - b.start ||
        a.title.localeCompare(b.title) ||
        a.key.localeCompare(b.key),
    );
}

export function matchesScheduleQuery(occ: ScheduleOccurrence, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    occ.title,
    occ.event?.description ?? '',
    occ.event?.location ?? '',
    occ.item?.notes ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(q);
}

export interface OverlapSlot {
  column: number;
  columns: number;
}

/**
 * Assigns side-by-side columns to overlapping time intervals. Connected clusters
 * share the same column count so cards never sit on top of each other.
 */
export function layoutOverlaps(intervals: { start: number; end: number }[]): OverlapSlot[] {
  const count = intervals.length;
  const result: OverlapSlot[] = Array.from({ length: count }, () => ({ column: 0, columns: 1 }));
  const order = intervals
    .map((_, index) => index)
    .sort(
      (a, b) =>
        intervals[a].start - intervals[b].start ||
        intervals[b].end - intervals[a].end ||
        a - b,
    );

  let cluster: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    if (cluster.length === 0) return;
    const columnEnds: number[] = [];
    const assigned = new Map<number, number>();
    for (const index of cluster) {
      const interval = intervals[index];
      let column = columnEnds.findIndex((end) => end <= interval.start);
      if (column === -1) {
        column = columnEnds.length;
        columnEnds.push(interval.end);
      } else {
        columnEnds[column] = interval.end;
      }
      assigned.set(index, column);
    }
    const columns = columnEnds.length;
    for (const index of cluster) {
      result[index] = { column: assigned.get(index) ?? 0, columns };
    }
    cluster = [];
    clusterEnd = -Infinity;
  };

  for (const index of order) {
    const interval = intervals[index];
    if (cluster.length > 0 && interval.start >= clusterEnd) flush();
    cluster.push(index);
    clusterEnd = Math.max(clusterEnd, interval.end);
  }
  flush();

  return result;
}

/**
 * Notification copy for event reminders, from the delivery moment's point of view.
 * "Starts today at 14:00.", "Starts tomorrow at 09:00.", "Starts Thursday."
 */
export function eventReminderNotificationBody(
  startMs: number,
  allDay: boolean,
  atMs: number,
): string {
  const startDay = toDateStr(new Date(startMs));
  const deliveryDay = toDateStr(new Date(atMs));
  const delta = diffDays(startDay, deliveryDay);
  const time = allDay
    ? ''
    : ` at ${pad2(new Date(startMs).getHours())}:${pad2(new Date(startMs).getMinutes())}`;
  if (delta <= 0) return `Starts today${time}.`;
  if (delta === 1) return `Starts tomorrow${time}.`;
  return `Starts ${formatFriendly(startDay, deliveryDay)}${time}.`;
}

/** Default start/end for a new timed event on a date at a given hour. */
export function defaultEventTimes(dateStr: string, hour = 9): { start: string; end: string } {
  const safeHour = Math.min(23, Math.max(0, Math.floor(hour)));
  const start = localDateTimeToIso(dateStr, `${pad2(safeHour)}:00`);
  const end = localDateTimeToIso(dateStr, `${pad2(Math.min(23, safeHour + 1))}:00`);
  return { start, end: end > start ? end : new Date(Date.parse(start) + 60 * 60_000).toISOString() };
}

export function eventDateSpan(event: CalendarEvent): { startDate: string; endDate: string } {
  if (event.allDay) {
    const startDate = localDateOfIso(event.start);
    const rawEnd = localDateOfIso(event.end);
    return { startDate, endDate: rawEnd < startDate ? startDate : rawEnd };
  }
  return { startDate: localDateOfIso(event.start), endDate: localDateOfIso(event.end) };
}
