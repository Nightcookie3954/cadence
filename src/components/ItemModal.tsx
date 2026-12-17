import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Item, ItemKind, RecurrenceUnit } from '../types';
import { useApp } from '../store/AppStore';
import { newId } from '../lib/ids';
import {
  addDays,
  addMonths,
  dueTimestamp,
  formatFriendly,
  isDateStr,
  isValidTime,
  todayStr,
} from '../lib/dates';
import { compressImage } from '../lib/image';
import { deletePhoto, getPhoto, putPhoto } from '../lib/photos';
import {
  MAX_REMINDER_OFFSET_MINUTES,
  REMINDER_OFFSETS,
  splitOffset,
} from '../lib/reminders';
import { Icon } from './Icons';

interface Props {
  item: Item | null;
  defaultKind: ItemKind;
  onClose: () => void;
}

type ReminderMode = 'none' | '0' | '10' | '60' | '1440' | 'custom';
type CustomUnit = 'minutes' | 'hours' | 'days';

const CUSTOM_UNIT_MINUTES: Record<CustomUnit, number> = { minutes: 1, hours: 60, days: 1440 };
const PRESET_OFFSETS = [0, 10, 60, 1440];

function initialReminder(item: Item | null): { mode: ReminderMode; amount: string; unit: CustomUnit } {
  const offset = item?.reminderOffsetMinutes ?? null;
  if (offset == null) return { mode: 'none', amount: '1', unit: 'hours' };
  if (PRESET_OFFSETS.includes(offset)) return { mode: String(offset) as ReminderMode, amount: '1', unit: 'hours' };
  const split = splitOffset(offset);
  return { mode: 'custom', amount: String(split.amount), unit: split.unit };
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

export function ItemModal({ item, defaultKind, onClose }: Props) {
  const { dispatch } = useApp();
  const today = todayStr();
  const editing = item !== null;

  const [kind, setKind] = useState<ItemKind>(item?.kind ?? defaultKind);
  const [title, setTitle] = useState(item?.title ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [dueDate, setDueDate] = useState(item?.dueDate ?? today);
  const [dueTime, setDueTime] = useState(item?.dueTime ?? '');
  const [unit, setUnit] = useState<RecurrenceUnit>(item?.recurrence?.unit ?? 'week');
  const [interval, setInterval] = useState(String(item?.recurrence?.interval ?? 1));
  const initialRem = initialReminder(item);
  // No reminder is forced: every new item starts with "No reminder" until the user picks one.
  const [reminder, setReminder] = useState<ReminderMode>(initialRem.mode);
  const [customAmount, setCustomAmount] = useState(initialRem.amount);
  const [customUnit, setCustomUnit] = useState<CustomUnit>(initialRem.unit);
  // Time of day for reminders on date-only items. Visible and editable, never hidden.
  const [reminderTime, setReminderTime] = useState(item?.reminderTime ?? '09:00');
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (item?.hasPhoto) {
      let alive = true;
      getPhoto(item.id).then((url) => {
        if (alive) setPhoto(url);
      });
      return () => {
        alive = false;
      };
    }
  }, [item]);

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

  const intervalNum = Math.min(999, Math.max(1, Math.floor(Number(interval) || 1)));
  const timeForCalculation = isValidTime(dueTime) ? dueTime : null;

  const customFactor = CUSTOM_UNIT_MINUTES[customUnit];
  const customAmountNum = Number(customAmount);
  const customValid =
    customAmount.trim() !== '' &&
    Number.isInteger(customAmountNum) &&
    customAmountNum >= 0 &&
    customAmountNum * customFactor <= MAX_REMINDER_OFFSET_MINUTES;
  const customMinutes = customValid ? customAmountNum * customFactor : null;
  const offsetMinutes: number | null =
    reminder === 'none'
      ? null
      : reminder === 'custom'
        ? customMinutes
        : Number(reminder);

  // Date-only items use the user-chosen reminder time (never a silent fallback).
  const reminderClock =
    timeForCalculation ?? (isValidTime(reminderTime) ? reminderTime : null);
  const reminderAtMs =
    offsetMinutes != null && reminderClock != null && isDateStr(dueDate)
      ? dueTimestamp(dueDate, reminderClock) - offsetMinutes * 60_000
      : null;
  const reminderPreview = reminderAtMs == null ? null : formatMoment(reminderAtMs);
  const reminderIsPast = reminderAtMs != null && reminderAtMs <= Date.now();

  const onPickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const dataUrl = await compressImage(file);
      setPhoto(dataUrl);
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'Could not read that image.');
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Give it a name first.');
      titleRef.current?.focus();
      return;
    }
    if (!isDateStr(dueDate)) {
      setError('Pick a due date.');
      return;
    }
    if (reminder === 'custom' && !customValid) {
      setReminderError(
        customAmount.trim() === ''
          ? 'Enter how long before the due moment the reminder should arrive.'
          : `Use a whole number from 0 up to ${MAX_REMINDER_OFFSET_MINUTES / 1440} days.`,
      );
      return;
    }
    if (reminder !== 'none' && !timeForCalculation && !isValidTime(reminderTime)) {
      setReminderError('Pick a time of day for the reminder, or add a due time above.');
      return;
    }
    setSaving(true);
    const nowIso = new Date().toISOString();
    const trimmedTime = timeForCalculation;
    const offset = offsetMinutes;
    const storedReminderTime =
      reminder !== 'none' && !timeForCalculation && isValidTime(reminderTime) ? reminderTime : null;
    const recurrence = kind === 'recurring' ? { unit, interval: intervalNum } : null;

    if (item) {
      const updated: Item = {
        ...item,
        kind,
        title: trimmed,
        notes: notes.trim(),
        dueDate,
        dueTime: trimmedTime,
        recurrence,
        reminderOffsetMinutes: offset,
        reminderTime: storedReminderTime,
        hasPhoto: photo !== null,
        updatedAt: nowIso,
      };
      dispatch({ type: 'updateItem', item: updated });
      await (photo ? putPhoto(item.id, photo) : deletePhoto(item.id));
    } else {
      const id = newId('item');
      const fresh: Item = {
        id,
        kind,
        title: trimmed,
        notes: notes.trim(),
        dueDate,
        dueTime: trimmedTime,
        recurrence,
        reminderOffsetMinutes: offset,
        reminderTime: storedReminderTime,
        hasPhoto: photo !== null,
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: null,
      };
      dispatch({ type: 'addItem', item: fresh });
      if (photo) await putPhoto(id, photo);
    }
    onClose();
  };

  const onDelete = async () => {
    if (!item) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    dispatch({ type: 'deleteItem', id: item.id });
    await deletePhoto(item.id);
    onClose();
  };

  const quickDates: { label: string; value: string }[] = [
    { label: 'Today', value: today },
    { label: 'Tomorrow', value: addDays(today, 1) },
    { label: 'In a week', value: addDays(today, 7) },
    ...(kind === 'recurring' ? [{ label: 'In a month', value: addMonths(today, 1) }] : []),
  ];

  const heading = editing
    ? item.kind === 'recurring'
      ? 'Edit recurring item'
      : 'Edit deadline'
    : kind === 'recurring'
      ? 'New recurring item'
      : 'New deadline';

  return (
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
          {!editing || item.kind !== kind ? (
            <div className="field">
              <span className="field-label">Type</span>
              <div className="segmented segmented-wide" role="group" aria-label="Item type">
                <button
                  type="button"
                  className={kind === 'deadline' ? 'active' : ''}
                  onClick={() => setKind('deadline')}
                >
                  One-off
                </button>
                <button
                  type="button"
                  className={kind === 'recurring' ? 'active' : ''}
                  onClick={() => setKind('recurring')}
                >
                  Recurring
                </button>
              </div>
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="item-title">
              What is it?
            </label>
            <input
              id="item-title"
              ref={titleRef}
              className="input"
              type="text"
              placeholder={kind === 'recurring' ? 'e.g. Water the plants' : 'e.g. History essay'}
              value={title}
              maxLength={200}
              autoComplete="off"
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(null);
              }}
            />
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="item-date">
              {kind === 'recurring' ? 'First due date' : 'Due date'}
            </label>
            <div className="date-row">
              <input
                id="item-date"
                className="input"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value || today)}
              />
              <input
                className="input input-time"
                type="time"
                aria-label="Time (optional)"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
              />
            </div>
            <div className="chip-row">
              {quickDates.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  className={`chip${dueDate === q.value ? ' active' : ''}`}
                  onClick={() => setDueDate(q.value)}
                >
                  {q.label}
                </button>
              ))}
              {dueTime ? (
                <button type="button" className="chip chip-quiet" onClick={() => setDueTime('')}>
                  Clear time
                </button>
              ) : null}
            </div>
            <p className="field-hint">
              {dueTime
                ? `Due ${formatFriendly(dueDate, today).toLowerCase()} at ${dueTime}.`
                : reminder !== 'none'
                  ? 'No due time set — the reminder uses the time of day you pick below.'
                  : 'No due time set — this only affects sorting and how the due date is shown.'}
            </p>
          </div>

          {kind === 'recurring' ? (
            <div className="field">
              <span className="field-label">Repeats</span>
              <div className="repeat-row">
                <span className="repeat-word">Every</span>
                <input
                  className="input input-num"
                  type="number"
                  min={1}
                  max={999}
                  inputMode="numeric"
                  aria-label="Repeat interval"
                  value={interval}
                  onChange={(e) => setInterval(e.target.value)}
                />
                <select
                  className="input select"
                  aria-label="Repeat unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as RecurrenceUnit)}
                >
                  {UNITS.map((u) => (
                    <option key={u.value} value={u.value}>
                      {intervalNum === 1 ? u.one : u.many}
                    </option>
                  ))}
                </select>
              </div>
              <p className="field-hint">
                When you tick it off, the next date moves forward automatically.
              </p>
            </div>
          ) : null}

          <div className="field">
            <label className="field-label" htmlFor="item-reminder">
              Remind me
            </label>
            <select
              id="item-reminder"
              className="input select"
              value={reminder}
              onChange={(e) => {
                setReminder(e.target.value as ReminderMode);
                setReminderError(null);
              }}
            >
              <option value="none">No reminder</option>
              {REMINDER_OFFSETS.map((o) => (
                <option key={o.minutes} value={String(o.minutes)}>
                  {o.label}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>

            {reminder === 'custom' ? (
              <div className="repeat-row custom-reminder-row">
                <span className="repeat-word">Remind</span>
                <input
                  className="input input-num"
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  aria-label="Reminder amount"
                  value={customAmount}
                  onChange={(e) => {
                    setCustomAmount(e.target.value);
                    setReminderError(null);
                  }}
                />
                <select
                  className="input select"
                  aria-label="Reminder unit"
                  value={customUnit}
                  onChange={(e) => {
                    setCustomUnit(e.target.value as CustomUnit);
                    setReminderError(null);
                  }}
                >
                  <option value="minutes">minute(s) before</option>
                  <option value="hours">hour(s) before</option>
                  <option value="days">day(s) before</option>
                </select>
              </div>
            ) : null}

            {reminder !== 'none' && !timeForCalculation ? (
              <div className="remind-at">
                <label htmlFor="item-reminder-time">Time of day for the reminder</label>
                <input
                  id="item-reminder-time"
                  className="input input-time-small"
                  type="time"
                  value={reminderTime}
                  onChange={(e) => {
                    setReminderTime(e.target.value);
                    setReminderError(null);
                  }}
                />
              </div>
            ) : null}

            {reminderError ? (
              <p className="field-error" role="alert">
                {reminderError}
              </p>
            ) : null}
            {reminderPreview ? (
              <p className="field-hint">
                {reminderIsPast
                  ? `Reminder time: ${reminderPreview} — already passed, so it will be delivered right away.`
                  : `Reminder at: ${reminderPreview}.`}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="item-notes">
              Notes <span className="field-optional">optional</span>
            </label>
            <textarea
              id="item-notes"
              className="input textarea"
              rows={2}
              placeholder="Details, links, where you put it…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="field">
            <span className="field-label">
              Photo <span className="field-optional">optional</span>
            </span>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="visually-hidden"
              onChange={(e) => void onPickPhoto(e.target.files?.[0])}
            />
            {photo ? (
              <div className="photo-preview">
                <img src={photo} alt="Attached reference" />
                <button
                  type="button"
                  className="photo-remove"
                  onClick={() => setPhoto(null)}
                  aria-label="Remove photo"
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="photo-add"
                onClick={() => fileRef.current?.click()}
                disabled={photoBusy}
              >
                <span className="photo-add-icon">
                  <Icon name="camera" size={20} />
                </span>
                <span className="photo-add-text">
                  <strong>{photoBusy ? 'Preparing photo…' : 'Attach a photo'}</strong>
                  <small>Snap a letter or receipt. It stays on this device.</small>
                </span>
              </button>
            )}
            {photoError ? (
              <p className="field-error" role="alert">
                {photoError}
              </p>
            ) : null}
          </div>

          <div className="sheet-actions sheet-actions-sticky">
            {editing ? (
              <button
                type="button"
                className={`btn btn-danger-ghost${confirmDelete ? ' armed' : ''}`}
                onClick={() => void onDelete()}
                onBlur={() => setConfirmDelete(false)}
              >
                <Icon name="trash" size={17} />
                {confirmDelete ? 'Tap again to delete' : 'Delete'}
              </button>
            ) : null}
            <span className="spacer" />
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {editing ? 'Save changes' : kind === 'recurring' ? 'Add recurring' : 'Add deadline'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
