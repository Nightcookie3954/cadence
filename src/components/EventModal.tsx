import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type {
  Calendar,
  CalendarEvent,
  EventReminder,
  Recurrence,
  RecurrenceUnit,
} from '../types';
import { useApp } from '../store/AppStore';
import { newId } from '../lib/ids';
import { isDateStr, isValidTime, todayStr } from '../lib/dates';
import {
  CALENDAR_PALETTE,
  allDayEndIso,
  allDayStartIso,
  localDateTimeToIso,
  localDateOfIso,
  localTimeOfIso,
  resolveCalendars,
} from '../lib/calendarEvents';
import {
  MAX_REMINDER_OFFSET_MINUTES,
  reminderMinutesFromInput,
  splitOffset,
  type ReminderUnit,
} from '../lib/reminders';
import { eventSeriesKey, isRecurringDeviceSeries } from '../lib/deviceCalendarSync';
import { Icon } from './Icons';

export interface EventDefaults {
  start?: string;
  end?: string;
  allDay?: boolean;
  calendarId?: string;
}

interface Props {
  event: CalendarEvent | null;
  calendars: Calendar[];
  defaults?: EventDefaults;
  onClose: () => void;
}

interface ReminderRow {
  id: string;
  amount: string;
  unit: ReminderUnit;
}

const UNITS: { value: RecurrenceUnit; one: string; many: string }[] = [
  { value: 'day', one: 'day', many: 'days' },
  { value: 'week', one: 'week', many: 'weeks' },
  { value: 'month', one: 'month', many: 'months' },
  { value: 'year', one: 'year', many: 'years' },
];

function formatMoment(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function initialReminderRows(event: CalendarEvent | null): ReminderRow[] {
  if (!event) return [];
  return event.reminders.map((r) => {
    const split = splitOffset(r.minutesBefore);
    return { id: r.id, amount: String(split.amount), unit: split.unit };
  });
}

function initialDates(event: CalendarEvent | null, defaults: EventDefaults | undefined) {
  const today = todayStr();
  const fallbackStart = defaults?.start ?? localDateTimeToIso(today, '09:00');
  const fallbackEnd = defaults?.end ?? new Date(Date.parse(fallbackStart) + 60 * 60_000).toISOString();
  const startIso = event?.start ?? fallbackStart;
  const endIso = event?.end ?? fallbackEnd;
  const allDay = event?.allDay ?? defaults?.allDay ?? false;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const safeStartMs = Number.isNaN(startMs) ? Date.parse(localDateTimeToIso(today, '09:00')) : startMs;
  const safeEndMs = Number.isNaN(endMs) ? safeStartMs + 60 * 60_000 : endMs;

  return {
    allDay,
    startDate: localDateOfIso(new Date(safeStartMs).toISOString()),
    startTime: allDay ? '09:00' : localTimeOfIso(new Date(safeStartMs).toISOString()),
    endDate: localDateOfIso(new Date(Math.max(safeStartMs, safeEndMs)).toISOString()),
    endTime: allDay ? '10:00' : localTimeOfIso(new Date(Math.max(safeStartMs, safeEndMs)).toISOString()),
  };
}

export function EventModal({ event, calendars, defaults, onClose }: Props) {
  const { data, dispatch } = useApp();
  const editing = event !== null;
  const resolvedCalendars = resolveCalendars(calendars);
  const editableCalendars = (() => {
    const local = resolvedCalendars.filter((calendar) => calendar.source !== 'device');
    return local.length > 0 ? local : resolvedCalendars;
  })();
  const initialDatesState = useMemo(() => initialDates(event, defaults), [event, defaults]);
  const initialReminders = useMemo(() => initialReminderRows(event), [event]);

  const [title, setTitle] = useState(event?.title ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [location, setLocation] = useState(event?.location ?? '');
  const [allDay, setAllDay] = useState(initialDatesState.allDay);
  const [startDate, setStartDate] = useState(initialDatesState.startDate);
  const [startTime, setStartTime] = useState(initialDatesState.startTime);
  const [endDate, setEndDate] = useState(initialDatesState.endDate);
  const [endTime, setEndTime] = useState(initialDatesState.endTime);
  const [calendarId, setCalendarId] = useState(() => {
    const wanted = event?.calendarId ?? defaults?.calendarId ?? editableCalendars[0].id;
    return editableCalendars.some((c) => c.id === wanted) ? wanted : editableCalendars[0].id;
  });
  const [color, setColor] = useState<string | null>(event?.color ?? null);

  const [repeat, setRepeat] = useState(Boolean(event?.recurrence));
  const [repeatUnit, setRepeatUnit] = useState<RecurrenceUnit>(event?.recurrence?.unit ?? 'week');
  const [repeatInterval, setRepeatInterval] = useState(String(event?.recurrence?.interval ?? 1));

  const [reminderRows, setReminderRows] = useState<ReminderRow[]>(initialReminders);
  const [reminderErrors, setReminderErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  useEffect(() => {
    const t = window.setTimeout(() => titleRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, []);

  const eventCalendar = resolvedCalendars.find((c) => c.id === (event?.calendarId ?? calendarId));
  const isDeviceEvent =
    event !== null && (event.source === 'device' || eventCalendar?.source === 'device');
  const selectedCalendar =
    eventCalendar ?? resolvedCalendars.find((c) => c.id === calendarId) ?? editableCalendars[0] ?? resolvedCalendars[0];
  const effectiveColor = color ?? selectedCalendar?.color ?? CALENDAR_PALETTE[0].value;
  const baseEvent = event && isDeviceEvent ? data.deviceEventBase?.[event.id] : undefined;
  const seriesKey = event && isDeviceEvent ? eventSeriesKey(event) : '';
  const eventOverride = event && isDeviceEvent ? data.eventOverrides?.[seriesKey] : undefined;
  const hasOverride = Boolean(eventOverride);
  const recurringSeries = event ? isRecurringDeviceSeries(data, event) : false;
  const googleChangedFields = eventOverride?.googleChanged ?? {};
  const googleChangedLabels = Object.entries(googleChangedFields)
    .filter(([, value]) => value)
    .map(([field]) =>
      field === 'color'
        ? 'colour'
        : field === 'allDay'
          ? 'all-day'
          : field === 'start' || field === 'end'
            ? 'time'
            : field,
    );
  const googleChangedLabel = Array.from(new Set(googleChangedLabels)).join(', ');

  const startIso = allDay
    ? isDateStr(startDate)
      ? allDayStartIso(startDate)
      : ''
    : isDateStr(startDate) && isValidTime(startTime)
      ? localDateTimeToIso(startDate, startTime)
      : '';
  const endIso = allDay
    ? isDateStr(startDate) && isDateStr(endDate)
      ? allDayEndIso(endDate >= startDate ? endDate : startDate)
      : ''
    : isDateStr(endDate) && isValidTime(endTime)
      ? localDateTimeToIso(endDate, endTime)
      : '';

  const repeatNum = Number(repeatInterval);
  const repeatIntervalValid =
    /^\d+$/.test(repeatInterval.trim()) &&
    Number.isInteger(repeatNum) &&
    repeatNum >= 1 &&
    repeatNum <= 999;

  const onToggleAllDay = (next: boolean) => {
    setAllDay(next);
    setDateError(null);
    if (next) {
      // All-day events use a single-day inclusive end date by default.
      if (!endDate || endDate < startDate) setEndDate(startDate);
    }
  };

  const updateReminder = (id: string, patch: Partial<ReminderRow>) => {
    setReminderRows((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setError(null);
    setReminderErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const addReminder = () => {
    setError(null);
    setReminderRows((rows) => [
      ...rows,
      { id: newId('erem'), amount: '10', unit: 'minutes' },
    ]);
  };

  const removeReminder = (id: string) => {
    setError(null);
    setReminderRows((rows) => rows.filter((r) => r.id !== id));
    setReminderErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setTitleError('Give the event a title first.');
      titleRef.current?.focus();
      return;
    }
    setTitleError(null);

    if (!isDateStr(startDate) || !isDateStr(endDate)) {
      setDateError('Pick a valid start and end date.');
      return;
    }
    if (!allDay && (!isValidTime(startTime) || !isValidTime(endTime))) {
      setDateError('Pick a valid start and end time.');
      return;
    }
    if (allDay) {
      if (endDate < startDate) {
        setDateError('End date cannot be before the start date.');
        return;
      }
    } else if (endDate < startDate || (endDate === startDate && endTime <= startTime)) {
      setDateError('End time must be after the start time.');
      return;
    }
    setDateError(null);

    if (repeat && !repeatIntervalValid) {
      setError('Repeat interval must be a whole number from 1 to 999.');
      return;
    }

    const nextErrors: Record<string, string> = {};
    const reminders: EventReminder[] = [];
    for (const row of reminderRows) {
      const check = reminderMinutesFromInput(row.amount, row.unit);
      if (!check.ok) {
        nextErrors[row.id] = check.error;
      } else {
        reminders.push({ id: row.id, minutesBefore: check.minutes });
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setReminderErrors(nextErrors);
      setError('Fix the highlighted reminder rows before saving.');
      return;
    }
    setReminderErrors({});

    const recurrence: Recurrence | null = repeat
      ? { unit: repeatUnit, interval: Math.floor(repeatNum) }
      : null;
    const nowIso = new Date().toISOString();

    if (event && isDeviceEvent) {
      const edited: CalendarEvent = {
        ...event,
        title: trimmedTitle,
        description: description.trim(),
        start: startIso,
        end: endIso,
        allDay,
        calendarId: event.calendarId,
        color,
        recurrence: event.recurrence,
        reminders: event.reminders,
        updatedAt: nowIso,
      };
      if (location.trim()) edited.location = location.trim();
      else delete edited.location;
      dispatch({
        type: 'saveEventOverride',
        baseEventId: baseEvent?.id ?? event.id,
        edited,
      });
    } else if (event) {
      const updated: CalendarEvent = {
        ...event,
        title: trimmedTitle,
        description: description.trim(),
        start: startIso,
        end: endIso,
        allDay,
        calendarId,
        color,
        recurrence,
        reminders,
        updatedAt: nowIso,
      };
      if (location.trim()) updated.location = location.trim();
      else delete updated.location;
      dispatch({ type: 'updateEvent', event: updated });
    } else {
      const fresh: CalendarEvent = {
        id: newId('event'),
        title: trimmedTitle,
        description: description.trim(),
        start: startIso,
        end: endIso,
        allDay,
        calendarId,
        color,
        recurrence,
        reminders,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      if (location.trim()) fresh.location = location.trim();
      dispatch({ type: 'addEvent', event: fresh });
    }
    setSaving(true);
    onClose();
  };

  const onDelete = () => {
    if (!event) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    dispatch({ type: 'deleteEvent', id: event.id });
    onClose();
  };

  const onResetGoogle = () => {
    if (!seriesKey) return;
    dispatch({ type: 'resetEventOverride', key: seriesKey });
    onClose();
  };

  const heading = editing ? 'Edit event' : 'New event';

  return createPortal(
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet sheet-item" role="dialog" aria-modal="true" aria-label={heading}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="sheet-title">{heading}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate>
          {isDeviceEvent ? (
            <div className="event-synced-note">
              <p className="field-hint">
                Synced from {selectedCalendar?.name ?? 'a device calendar'}. Edits and deletes stay
                in Cadence and survive Google sync.
              </p>
              {recurringSeries ? (
                <p className="field-hint">
                  This event is part of a recurring series. Edits and deletes apply to the whole
                  series for now.
                </p>
              ) : null}
              {googleChangedLabel ? (
                <p className="google-changed-marker" role="status">
                  Changed in Google: {googleChangedLabel}. Your version is kept.
                </p>
              ) : null}
              {hasOverride ? (
                <button
                  type="button"
                  className="btn btn-soft btn-small"
                  onClick={onResetGoogle}
                >
                  Reset to Google version
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="field">
            <label className="field-label" htmlFor="event-title">
              Title
              {googleChangedFields.title ? (
                <span className="google-changed-marker inline">changed in Google</span>
              ) : null}
            </label>
            <input
              id="event-title"
              ref={titleRef}
              className="input"
              type="text"
              placeholder="e.g. Dentist appointment"
              value={title}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(null);
              }}
            />
            {titleError ? (
              <p className="field-error" role="alert">
                {titleError}
              </p>
            ) : null}
          </div>

          <div className="field">
            <div className="event-toggle-row">
              <label className="event-check" htmlFor="event-all-day">
                <input
                  id="event-all-day"
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => onToggleAllDay(e.target.checked)}
                />
                <span>All day</span>
              </label>
            </div>
            <span className="field-label">Starts</span>
            <div className={allDay ? 'event-date-row single' : 'event-date-row'}>
              <input
                className="input"
                type="date"
                aria-label="Start date"
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value || startDate;
                  setStartDate(next);
                  if (endDate < next) setEndDate(next);
                  setDateError(null);
                }}
              />
              {!allDay ? (
                <input
                  className="input"
                  type="time"
                  aria-label="Start time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setDateError(null);
                  }}
                />
              ) : null}
            </div>
            <span className="field-label event-end-label">Ends</span>
            <div className={allDay ? 'event-date-row single' : 'event-date-row'}>
              <input
                className="input"
                type="date"
                aria-label="End date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value || endDate);
                  setDateError(null);
                }}
              />
              {!allDay ? (
                <input
                  className="input"
                  type="time"
                  aria-label="End time"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    setDateError(null);
                  }}
                />
              ) : null}
            </div>
            {dateError ? (
              <p className="field-error" role="alert">
                {dateError}
              </p>
            ) : null}
          </div>

          <div className="field">
            {isDeviceEvent ? (
              <>
                <span className="field-label">Calendar</span>
                <p className="readonly-value">{selectedCalendar?.name ?? 'Device calendar'}</p>
              </>
            ) : (
              <>
                <label className="field-label" htmlFor="event-calendar">
                  Calendar
                </label>
                <select
                  id="event-calendar"
                  className="input select"
                  value={calendarId}
                  onChange={(e) => setCalendarId(e.target.value)}
                >
                  {editableCalendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </div>

          <div className="field">
            <span className="field-label">Colour</span>
            <div className="color-picker-row">
              <button
                type="button"
                className={`color-default-btn${color === null ? ' active' : ''}`}
                onClick={() => setColor(null)}
                aria-pressed={color === null}
              >
                <span
                  className="color-dot"
                  style={{ background: selectedCalendar?.color ?? CALENDAR_PALETTE[0].value }}
                />
                {selectedCalendar?.name ?? 'Calendar'}
              </button>
              {CALENDAR_PALETTE.map((swatch) => (
                <button
                  key={swatch.value}
                  type="button"
                  className={`swatch swatch-small${color === swatch.value ? ' active' : ''}`}
                  style={{ background: swatch.value }}
                  onClick={() => setColor(swatch.value)}
                  aria-label={`Use ${swatch.name} colour`}
                  aria-pressed={color === swatch.value}
                >
                  {color === swatch.value ? <Icon name="check" size={13} strokeWidth={2.8} /> : null}
                </button>
              ))}
              <label className="swatch-custom" title="Custom colour">
                <span className="visually-hidden">Custom colour</span>
                <input
                  type="color"
                  value={color ?? effectiveColor}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label="Custom event colour"
                />
              </label>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="event-location">
              Location <span className="field-optional">optional</span>
            </label>
            <input
              id="event-location"
              className="input"
              type="text"
              placeholder="Room, address or link"
              value={location}
              maxLength={200}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>

{!isDeviceEvent ? (
          <div className="field">
            <span className="field-label">Repeats</span>
            <div className="segmented segmented-wide" role="group" aria-label="Repeat event">
              <button
                type="button"
                className={!repeat ? 'active' : ''}
                onClick={() => {
                  setRepeat(false);
                  setError(null);
                }}
              >
                Does not repeat
              </button>
              <button
                type="button"
                className={repeat ? 'active' : ''}
                onClick={() => {
                  setRepeat(true);
                  setError(null);
                }}
              >
                Repeats
              </button>
            </div>
            {repeat ? (
              <div className="repeat-row event-repeat-row">
                <span className="repeat-word">Every</span>
                <input
                  className="input input-num"
                  type="number"
                  min={1}
                  max={999}
                  step={1}
                  inputMode="numeric"
                  aria-label="Repeat interval"
                  value={repeatInterval}
                  onChange={(e) => {
                    setRepeatInterval(e.target.value);
                    if (error) setError(null);
                  }}
                />
                <select
                  className="input select"
                  aria-label="Repeat unit"
                  value={repeatUnit}
                  onChange={(e) => {
                    setRepeatUnit(e.target.value as RecurrenceUnit);
                    setError(null);
                  }}
                >
                  {UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {repeatNum === 1 ? u.one : u.many}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {error && !Object.keys(reminderErrors).length ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>

) : null}

          {!isDeviceEvent ? (
          <div className="field">
            <div className="reminders-head">
              <span className="field-label">Reminders</span>
              <button type="button" className="btn btn-soft btn-small" onClick={addReminder}>
                <Icon name="plus" size={15} />
                Add reminder
              </button>
            </div>
            {reminderRows.length === 0 ? (
              <p className="field-hint">No reminders. Add one or more rows to get notified before this event.</p>
            ) : (
              <div className="event-reminder-list">
                {reminderRows.map((row, index) => {
                  const check = reminderMinutesFromInput(row.amount, row.unit);
                  const atMs =
                    check.ok && isValidTime(startTime) && startIso
                      ? (allDay ? Date.parse(allDayStartIso(startDate)) : Date.parse(startIso)) -
                        check.minutes * 60_000
                      : null;
                  const rowError = reminderErrors[row.id];
                  return (
                    <div className="event-reminder-row" key={row.id}>
                      <div className="event-reminder-fields">
                        <span className="repeat-word">Before</span>
                        <input
                          className="input input-num"
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          aria-label={`Reminder ${index + 1} amount`}
                          value={row.amount}
                          onChange={(e) => updateReminder(row.id, { amount: e.target.value })}
                        />
                        <select
                          className="input select"
                          aria-label={`Reminder ${index + 1} unit`}
                          value={row.unit}
                          onChange={(e) =>
                            updateReminder(row.id, { unit: e.target.value as ReminderUnit })
                          }
                        >
                          <option value="minutes">minute(s)</option>
                          <option value="hours">hour(s)</option>
                          <option value="days">day(s)</option>
                        </select>
                        <button
                          type="button"
                          className="icon-btn icon-btn-small icon-btn-quiet"
                          onClick={() => removeReminder(row.id)}
                          aria-label={`Remove reminder ${index + 1}`}
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </div>
                      {rowError ? (
                        <p className="field-error" role="alert">
                          {rowError}
                        </p>
                      ) : atMs !== null && !Number.isNaN(atMs) ? (
                        <p className="field-hint">
                          Fires {formatMoment(atMs)}
                          {atMs <= Date.now() ? ' — this time has already passed.' : '.'}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
            <p className="field-hint">
              Each reminder fires once. Maximum {MAX_REMINDER_OFFSET_MINUTES / 1440} days before start.
            </p>
          </div>

) : null}

                    <div className="field">
            <label className="field-label" htmlFor="event-description">
              Description <span className="field-optional">optional</span>
            </label>
            <textarea
              id="event-description"
              className="input textarea"
              rows={3}
              placeholder="Agenda, links, what to bring…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="sheet-actions sheet-actions-sticky">
            {editing ? (
              <button
                type="button"
                className={`btn btn-danger-ghost${confirmDelete ? ' armed' : ''}`}
                onClick={onDelete}
                onBlur={() => setConfirmDelete(false)}
              >
                <Icon name="trash" size={17} />
                {isDeviceEvent
                  ? confirmDelete
                    ? 'Tap again to hide'
                    : 'Hide from Cadence'
                  : confirmDelete
                    ? 'Tap again to delete'
                    : 'Delete'}
              </button>
            ) : null}
            <span className="spacer" />
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {editing ? 'Save changes' : 'Add event'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
