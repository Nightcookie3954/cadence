import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../store/AppStore';
import { CadenceNative } from '../../lib/cadenceNative';
import { resolveCalendars } from '../../lib/calendarEvents';
import { hiddenDeviceItemCount, triggerDeviceCalendarSync } from '../../lib/deviceCalendarSync';
import { Icon } from '../Icons';

interface Props {
  onError: (message: string) => void;
  onMessage: (message: string | null) => void;
}

export function CalendarSyncPanel({ onError, onMessage }: Props) {
  const { data, dispatch } = useApp();
  const calendars = resolveCalendars(data.calendars);
  const imported = calendars.filter((calendar) => calendar.source === 'device');
  const events = data.events ?? [];
  const hiddenCount = hiddenDeviceItemCount(data);
  const [granted, setGranted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshPermission = useCallback(async () => {
    try {
      const result = await CadenceNative.getCalendarPermission();
      setGranted(Boolean(result.granted));
    } catch {
      setGranted(false);
    }
  }, []);

  useEffect(() => {
    void refreshPermission();
    const onWake = () => {
      if (document.visibilityState === 'visible') void refreshPermission();
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [refreshPermission]);

  const allowCalendar = async () => {
    setBusy(true);
    onMessage(null);
    try {
      const result = await CadenceNative.requestCalendarPermission();
      setGranted(Boolean(result.granted));
      if (result.granted) {
        triggerDeviceCalendarSync();
        onMessage('Calendar access allowed. Syncing device calendars.');
      } else {
        onError('Calendar access was not allowed. You can allow it later in Android settings.');
      }
    } catch {
      onError('Could not request calendar access.');
    } finally {
      setBusy(false);
    }
  };

  const syncNow = () => {
    triggerDeviceCalendarSync();
    onMessage('Syncing device calendars…');
  };

  const toggleCalendar = (calendar: (typeof calendars)[number], visible: boolean) => {
    dispatch({ type: 'updateCalendar', calendar: { ...calendar, visible } });
  };

  const restoreHidden = () => {
    dispatch({ type: 'restoreHiddenDeviceItems' });
    onMessage('Hidden device calendars and events restored.');
  };

  return (
    <section className="settings-section">
      <h3 className="settings-heading">Google Calendar</h3>
      <div className="settings-card">
        <div className="settings-row">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="calendar" size={18} />
          </span>
          <div className="settings-text">
            <strong>Device calendars</strong>
            <small>
              {granted
                ? 'Synced from calendars on this phone. Edits and hidden items stay local and survive sync.'
                : 'Allow calendar access to copy events from Google Calendar on this phone.'}
            </small>
          </div>
          {granted === true ? (
            <span className="badge-ok">On</span>
          ) : granted === false ? (
            <button
              type="button"
              className="btn btn-small btn-soft"
              onClick={() => void allowCalendar()}
              disabled={busy}
            >
              Allow
            </button>
          ) : (
            <span className="badge-muted">Checking…</span>
          )}
        </div>

        {granted === true ? (
          <>
            <button
              type="button"
              className="settings-action"
              onClick={syncNow}
              disabled={busy}
            >
              <span className="settings-icon" aria-hidden="true">
                <Icon name="repeat" size={18} />
              </span>
              <span className="settings-text">
                <strong>Sync device calendars now</strong>
                <small>Refresh names, colours and events from this phone.</small>
              </span>
              <Icon name="chevron" size={16} className="settings-chevron" />
            </button>

            {hiddenCount > 0 ? (
              <button
                type="button"
                className="settings-action"
                onClick={restoreHidden}
                disabled={busy}
              >
                <span className="settings-icon" aria-hidden="true">
                  <Icon name="sparkle" size={18} />
                </span>
                <span className="settings-text">
                  <strong>Restore hidden items ({hiddenCount})</strong>
                  <small>Bring back calendars/events you removed locally from Google Calendar.</small>
                </span>
                <Icon name="chevron" size={16} className="settings-chevron" />
              </button>
            ) : null}

            {imported.length > 0 ? (
              <div className="settings-cal-list">
                {imported.map((calendar) => {
                  const count = events.filter((event) => event.calendarId === calendar.id).length;
                  return (
                    <label className="settings-cal-row" key={calendar.id}>
                      <input
                        type="checkbox"
                        checked={calendar.visible}
                        onChange={(e) => toggleCalendar(calendar, e.target.checked)}
                      />
                      <span
                        className="calendar-dot"
                        style={{ background: calendar.color }}
                        aria-hidden="true"
                      />
                      <span className="settings-cal-name">{calendar.name}</span>
                      <span className="schedule-cal-count">{count}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="field-hint settings-cal-empty">
                No device calendars imported yet. Make sure Google Calendar is synced on this phone,
                then tap Sync device calendars now.
              </p>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
