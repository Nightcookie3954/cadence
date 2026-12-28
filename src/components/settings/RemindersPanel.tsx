import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../store/AppStore';
import { isNativePlatform } from '../../lib/cadenceNative';
import {
  currentPermission,
  requestPermission,
  type PermissionState,
} from '../../lib/notifications';
import {
  cancelNativeReminders,
  getExactAlarmStatus,
  getNativeNotificationPermission,
  openExactAlarmSettings,
  requestNativeNotificationPermission,
  triggerReminderResync,
  type ExactAlarmStatus,
  type NativeNotificationPermission,
} from '../../lib/nativeReminders';
import { Icon } from '../Icons';

interface Props {
  onError: (message: string) => void;
  onMessage: (message: string | null) => void;
}

const isNative = isNativePlatform();

export function RemindersPanel({ onError, onMessage }: Props) {
  const { data, dispatch } = useApp();
  const [permission, setPermission] = useState<PermissionState>(() => currentPermission());
  const [nativePerm, setNativePerm] = useState<NativeNotificationPermission | null>(null);
  const [exactAlarm, setExactAlarm] = useState<ExactAlarmStatus>('prompt');
  const remindersOn = data.settings.notificationsEnabled;
  const focusAlarmOn = data.settings.focusAlarmEnabled !== false;

  const refreshNative = useCallback(async () => {
    setPermission(currentPermission());
    if (!isNative) return;
    try {
      const [perm, exact] = await Promise.all([
        getNativeNotificationPermission(),
        getExactAlarmStatus(),
      ]);
      setNativePerm(perm);
      setExactAlarm(exact);
    } catch {
      /* status refresh is best-effort */
    }
  }, []);

  useEffect(() => {
    const onFocus = () => void refreshNative();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    void refreshNative();
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshNative]);

  const toggleReminders = () => {
    const next = !remindersOn;
    dispatch({ type: 'setSettings', settings: { notificationsEnabled: next } });
    if (isNative) {
      if (!next) void cancelNativeReminders();
      else triggerReminderResync();
    }
    onMessage(next ? 'Reminders are on.' : 'Reminders are off. Nothing will nudge you.');
  };

  const toggleFocusAlarm = () => {
    const next = !focusAlarmOn;
    dispatch({ type: 'setSettings', settings: { focusAlarmEnabled: next } });
    onMessage(
      next
        ? 'Focus alarm is on. A sound plays when a focus block, break or plan reaches zero.'
        : 'Focus alarm is off. Break, Study time and Finished notices stay silent.',
    );
  };

  const askForPhoneNotifications = async () => {
    onMessage(null);
    if (isNative) {
      const result = await requestNativeNotificationPermission();
      setNativePerm(result);
      if (result === 'granted') {
        dispatch({ type: 'setSettings', settings: { notificationsEnabled: true } });
        triggerReminderResync();
        onMessage('Phone notifications allowed. Reminders now fire in the background.');
      } else if (result === 'denied') {
        onError(
          'Notifications are blocked. Allow them for Cadence in Android settings (Apps → Cadence → Notifications), then come back.',
        );
      } else {
        onError('No permission was given. You can try again whenever you like.');
      }
      return;
    }

    if (permission === 'unsupported') {
      onError('This browser does not support notifications.');
      return;
    }
    const result = await requestPermission();
    setPermission(result);
    if (result === 'granted') {
      dispatch({ type: 'setSettings', settings: { notificationsEnabled: true } });
      onMessage('Phone notifications are allowed. Cadence will now show them while open.');
    } else if (result === 'denied') {
      onError('Notifications are blocked. Allow them for this site in your browser settings, then come back.');
    } else {
      onError('No permission was given. You can try again whenever you like.');
    }
  };

  const allowExactAlarms = async () => {
    onMessage(null);
    await openExactAlarmSettings();
    await refreshNative();
    triggerReminderResync();
    onMessage('Exact reminder timing updated.');
  };

  const permissionCopy = isNative
    ? nativePerm === 'granted'
      ? 'Allowed on this device'
      : nativePerm === 'denied'
        ? 'Blocked in Android settings'
        : nativePerm === null
          ? 'Checking…'
          : 'Not allowed yet'
    : permission === 'granted'
      ? 'Allowed on this device'
      : permission === 'denied'
        ? 'Blocked in browser settings'
        : permission === 'unsupported'
          ? 'Not supported by this browser'
          : 'Not allowed yet';

  const renderPhonePermissionControl = () => {
    if (isNative) {
      if (nativePerm === 'granted') return <span className="badge-ok">On</span>;
      if (nativePerm === 'denied') return <span className="badge-muted">Blocked</span>;
      return (
        <button type="button" className="btn btn-small btn-soft" onClick={() => void askForPhoneNotifications()}>
          Allow
        </button>
      );
    }
    if (permission === 'granted') return <span className="badge-ok">On</span>;
    if (permission === 'denied' || permission === 'unsupported') return <span className="badge-muted">Off</span>;
    return (
      <button type="button" className="btn btn-small btn-soft" onClick={() => void askForPhoneNotifications()}>
        Allow
      </button>
    );
  };

  return (
    <section className="settings-section">
      <h3 className="settings-heading">Reminders</h3>
      <div className="settings-card">
        <div className="settings-row">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="bell" size={18} />
          </span>
          <div className="settings-text">
            <strong>Reminders</strong>
            <small>Nudge me when something is due.</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={remindersOn}
            aria-label="Reminders"
            className={`switch${remindersOn ? ' on' : ''}`}
            onClick={toggleReminders}
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="clock" size={18} />
          </span>
          <div className="settings-text">
            <strong>Focus alarm</strong>
            <small>
              Play a sound when a focus block, break or plan reaches zero. Used by the next focus
              session or interval plan you start.
            </small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={focusAlarmOn}
            aria-label="Focus alarm"
            className={`switch${focusAlarmOn ? ' on' : ''}`}
            onClick={toggleFocusAlarm}
          >
            <span />
          </button>
        </div>
        <div className="settings-row">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="sparkle" size={18} />
          </span>
          <div className="settings-text">
            <strong>Phone notifications</strong>
            <small>{permissionCopy}</small>
          </div>
          {renderPhonePermissionControl()}
        </div>
        {isNative ? (
          <div className="settings-row">
            <span className="settings-icon" aria-hidden="true">
              <Icon name="clock" size={18} />
            </span>
            <div className="settings-text">
              <strong>Exact reminder timing</strong>
              <small>
                {exactAlarm === 'granted'
                  ? 'Allowed — reminders fire at the exact minute you chose.'
                  : 'Not allowed yet — reminders fall back to inexact alarms and can be delayed.'}
              </small>
            </div>
            {exactAlarm === 'granted' ? (
              <span className="badge-ok">On</span>
            ) : (
              <button type="button" className="btn btn-small btn-soft" onClick={() => void allowExactAlarms()}>
                Allow
              </button>
            )}
          </div>
        ) : null}
        <p className="settings-note">
          {isNative
            ? 'Reminders are scheduled on this phone and fire in the background, even when Cadence is closed. Recurring items are scheduled 90 days ahead and topped up whenever you open Cadence.'
            : 'This web version can only remind you while Cadence is open, or within 24 hours of opening it. True background reminders and app blocking live in the Android app.'}
        </p>
      </div>
    </section>
  );
}
