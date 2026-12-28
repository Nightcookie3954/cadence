import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Calendar } from '../../types';
import { useApp } from '../../store/AppStore';
import { newId } from '../../lib/ids';
import { CALENDAR_PALETTE, resolveCalendars } from '../../lib/calendarEvents';
import { Icon } from '../Icons';

interface Props {
  onClose: () => void;
}

export function CalendarManagerModal({ onClose }: Props) {
  const { data, dispatch } = useApp();
  const calendars = resolveCalendars(data.calendars);
  const events = data.events ?? [];
  const calendarOverrides = data.calendarOverrides ?? {};
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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

  const update = (calendar: Calendar, patch: Partial<Calendar>) => {
    dispatch({ type: 'updateCalendar', calendar: { ...calendar, ...patch } });
  };

  const addCalendar = () => {
    const color = CALENDAR_PALETTE[calendars.length % CALENDAR_PALETTE.length].value;
    dispatch({
      type: 'addCalendar',
      calendar: {
        id: newId('cal'),
        name: `Calendar ${calendars.length + 1}`,
        color,
        visible: true,
      },
    });
  };

  const deleteCalendar = (calendar: Calendar) => {
    if (calendars.length <= 1) return;
    if (confirmDeleteId !== calendar.id) {
      setConfirmDeleteId(calendar.id);
      return;
    }
    dispatch({ type: 'deleteCalendar', id: calendar.id });
    setConfirmDeleteId(null);
  };

  return createPortal(
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet sheet-item" role="dialog" aria-modal="true" aria-label="Calendars">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="sheet-title">Calendars</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        <p className="field-hint calendar-manager-hint">
          Group events into calendars. Toggle visibility to hide a calendar from the schedule without
          deleting its events.
        </p>

        <div className="calendar-manager-list">
          {calendars.map((calendar) => {
            const count = events.filter((e) => e.calendarId === calendar.id).length;
            const removing = confirmDeleteId === calendar.id;
            const isDevice = calendar.source === 'device';
            const override = calendarOverrides[calendar.id];
            const changedLabels = [
              ...(override?.googleChanged?.name ? ['name'] : []),
              ...(override?.googleChanged?.color ? ['colour'] : []),
            ];
            const hasAppearanceOverride =
              isDevice && (override?.name !== undefined || override?.color !== undefined);
            return (
              <section className="calendar-manager-card" key={calendar.id}>
                <div className="calendar-manager-head">
                  <span
                    className="calendar-dot calendar-dot-large"
                    style={{ background: calendar.color }}
                    aria-hidden="true"
                  />
                  <label className="visually-hidden" htmlFor={`cal-name-${calendar.id}`}>
                    Calendar name
                  </label>
                  <input
                    id={`cal-name-${calendar.id}`}
                    className="input calendar-name-input"
                    type="text"
                    maxLength={60}
                    value={calendar.name}
                    onChange={(e) => update(calendar, { name: e.target.value })}
                    onBlur={(e) => {
                      if (!e.target.value.trim()) update(calendar, { name: 'Untitled calendar' });
                    }}
                  />
                  <label className="calendar-visible-toggle" htmlFor={`cal-visible-${calendar.id}`}>
                    <input
                      id={`cal-visible-${calendar.id}`}
                      type="checkbox"
                      checked={calendar.visible}
                      onChange={(e) => update(calendar, { visible: e.target.checked })}
                    />
                    <span>{calendar.visible ? 'Shown' : 'Hidden'}</span>
                  </label>
                </div>

                <div className="calendar-manager-swatches" role="group" aria-label={`${calendar.name} colour`}>
                  {CALENDAR_PALETTE.map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      className={`swatch swatch-small${calendar.color === swatch.value ? ' active' : ''}`}
                      style={{ background: swatch.value }}
                      onClick={() => update(calendar, { color: swatch.value })}
                      aria-label={`Use ${swatch.name} colour for ${calendar.name}`}
                      aria-pressed={calendar.color === swatch.value}
                    >
                      {calendar.color === swatch.value ? (
                        <Icon name="check" size={13} strokeWidth={2.8} />
                      ) : null}
                    </button>
                  ))}
                  <label className="swatch-custom" title="Custom colour">
                    <span className="visually-hidden">Custom colour for {calendar.name}</span>
                    <input
                      type="color"
                      value={calendar.color}
                      onChange={(e) => update(calendar, { color: e.target.value })}
                      aria-label={`Custom colour for ${calendar.name}`}
                    />
                  </label>
                </div>
                {isDevice ? (
                  <p className="field-hint calendar-synced-hint">
                    Synced from your device calendar · edits and deletes stay in Cadence
                    {changedLabels.length > 0
                      ? ` · changed in Google (${changedLabels.join(', ')})`
                      : ''}
                  </p>
                ) : null}

                <div className="calendar-manager-foot">
                  <span className="field-hint">
                    {count} event{count === 1 ? '' : 's'}
                  </span>
                  <div className="calendar-manager-foot-actions">
                    {hasAppearanceOverride ? (
                      <button
                        type="button"
                        className="btn btn-small btn-ghost"
                        onClick={() => dispatch({ type: 'resetCalendarOverride', id: calendar.id })}
                      >
                        Reset to Google version
                      </button>
                    ) : null}
                    {isDevice ? <span className="badge-muted">Synced</span> : null}
                    <button
                      type="button"
                      className={`btn btn-small btn-danger-ghost${removing ? ' armed' : ''}`}
                      onClick={() => deleteCalendar(calendar)}
                      onBlur={() => setConfirmDeleteId((id) => (id === calendar.id ? null : id))}
                      disabled={!isDevice && calendars.length <= 1}
                      title={!isDevice && calendars.length <= 1 ? 'Keep at least one calendar' : undefined}
                    >
                      <Icon name="trash" size={15} />
                      {!isDevice && calendars.length <= 1
                        ? 'Last calendar'
                        : removing
                          ? `${isDevice ? 'Remove' : 'Delete'}${count > 0 ? ` + ${count} event${count === 1 ? '' : 's'}` : ''}?`
                          : isDevice
                            ? 'Remove'
                            : 'Delete'}
                    </button>
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        <div className="sheet-actions">
          <button type="button" className="btn btn-soft" onClick={addCalendar}>
            <Icon name="plus" size={17} />
            Add calendar
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
