import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppData, BackupFile } from '../types';
import { useApp } from '../store/AppStore';
import { clearStoredData, emptyData, sanitizeData } from '../lib/storage';
import { buildSampleData } from '../lib/sample';
import { clearPhotos, getAllPhotos, replaceAllPhotos } from '../lib/photos';
import { todayStr } from '../lib/dates';
import {
  currentPermission,
  requestPermission,
  type PermissionState,
} from '../lib/notifications';
import {
  cancelNativeReminders,
  getExactAlarmStatus,
  getNativeNotificationPermission,
  openExactAlarmSettings,
  requestNativeNotificationPermission,
  triggerReminderResync,
  type ExactAlarmStatus,
  type NativeNotificationPermission,
} from '../lib/nativeReminders';
import {
  CadenceNative,
  isNativePlatform,
  triggerFocusReset,
  type NativeBlockingStatus,
} from '../lib/cadenceNative';
import { UNPLUG_BLOCKED_APP_NAMES, UNPLUG_BLOCKED_PACKAGES } from '../lib/unplugBlocklist';
import { Icon } from './Icons';

interface Props {
  onClose: () => void;
}

interface PendingImport {
  data: AppData;
  photos: Record<string, string>;
  exportedAt: string | null;
}

const isNative = isNativePlatform();

function isStandalone(): boolean {
  const mq = typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches;
  const ios = (navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(mq || ios);
}

function photoCount(photos: Record<string, unknown>): number {
  return Object.values(photos).filter((v) => typeof v === 'string' && v.startsWith('data:image/')).length;
}

export function SettingsSheet({ onClose }: Props) {
  const { data, dispatch, storageOk } = useApp();
  const [permission, setPermission] = useState<PermissionState>(() => currentPermission());
  const [nativePerm, setNativePerm] = useState<NativeNotificationPermission | null>(null);
  const [exactAlarm, setExactAlarm] = useState<ExactAlarmStatus>('prompt');
  const [blockStatus, setBlockStatus] = useState<NativeBlockingStatus>({
    accessibilityEnabled: false,
    overlayAllowed: false,
  });
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [armedErase, setArmedErase] = useState(false);
  const [armedSample, setArmedSample] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const remindersOn = data.settings.notificationsEnabled;
  const standalone = isStandalone();

  const refreshNative = useCallback(async () => {
    if (!isNative) return;
    try {
      const [perm, exact, state] = await Promise.all([
        getNativeNotificationPermission(),
        getExactAlarmStatus(),
        CadenceNative.getFocusState(),
      ]);
      setNativePerm(perm);
      setExactAlarm(exact);
      setBlockStatus({
        accessibilityEnabled: state.accessibilityEnabled,
        overlayAllowed: state.overlayAllowed,
      });
    } catch {
      /* status refresh is best-effort */
    }
    try {
      const battery = await CadenceNative.getBatteryStatus();
      setBatteryUnrestricted(Boolean(battery.unrestricted));
    } catch {
      /* keep previous battery status */
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onFocus = () => {
      setPermission(currentPermission());
      void refreshNative();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    void refreshNative();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [onClose, refreshNative]);

  const toggleReminders = () => {
    const next = !remindersOn;
    dispatch({ type: 'setSettings', settings: { notificationsEnabled: next } });
    if (isNative) {
      if (!next) void cancelNativeReminders();
      else triggerReminderResync();
    }
    setMessage(next ? 'Reminders are on.' : 'Reminders are off. Nothing will nudge you.');
    setError(null);
  };

  const askForPhoneNotifications = async () => {
    setError(null);
    if (isNative) {
      const result = await requestNativeNotificationPermission();
      setNativePerm(result);
      if (result === 'granted') {
        dispatch({ type: 'setSettings', settings: { notificationsEnabled: true } });
        triggerReminderResync();
        setMessage('Phone notifications allowed. Reminders now fire in the background.');
      } else if (result === 'denied') {
        setError(
          'Notifications are blocked. Allow them for Cadence in Android settings (Apps → Cadence → Notifications), then come back.',
        );
      } else {
        setError('No permission was given. You can try again whenever you like.');
      }
      return;
    }

    if (permission === 'unsupported') {
      setError('This browser does not support notifications.');
      return;
    }
    const result = await requestPermission();
    setPermission(result);
    if (result === 'granted') {
      dispatch({ type: 'setSettings', settings: { notificationsEnabled: true } });
      setMessage('Phone notifications are allowed. Cadence will now show them while open.');
    } else if (result === 'denied') {
      setError('Notifications are blocked. Allow them for this site in your browser settings, then come back.');
    } else {
      setError('No permission was given. You can try again whenever you like.');
    }
  };

  const allowExactAlarms = async () => {
    setError(null);
    setMessage(null);
    await openExactAlarmSettings();
    await refreshNative();
    triggerReminderResync();
    setMessage('Exact reminder timing updated.');
  };

  const openAccessibility = async () => {
    setError(null);
    try {
      await CadenceNative.openAccessibilitySettings();
    } catch {
      setError('Could not open Android Accessibility settings. Open Settings → Accessibility manually.');
    }
  };

  const openOverlay = async () => {
    setError(null);
    try {
      await CadenceNative.openOverlaySettings();
    } catch {
      setError('Could not open the “Display over other apps” screen. Open it manually in Android settings.');
    }
  };

  const allowBackground = async () => {
    setError(null);
    try {
      await CadenceNative.requestIgnoreBatteryOptimizations();
    } catch {
      setError('Could not open battery settings. Open Android Settings → Apps → Cadence → Battery manually.');
    }
  };

  const openAppInfo = async () => {
    setError(null);
    try {
      await CadenceNative.openAppSettings();
    } catch {
      setError('Could not open App info. Open Android Settings → Apps → Cadence manually.');
    }
  };

  const onExport = async () => {
    setBusy(true);
    setError(null);
    try {
      const photos = await getAllPhotos();
      const backup: BackupFile = {
        app: 'cadence',
        exportedAt: new Date().toISOString(),
        data,
        photos,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cadence-backup-${todayStr()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setMessage('Backup downloaded. Keep the file somewhere safe.');
    } catch {
      setError('Could not create the backup on this device.');
    } finally {
      setBusy(false);
    }
  };

  const onPickImport = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setMessage(null);
    setArmedErase(false);
    setArmedSample(false);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<BackupFile>;
      if (!parsed || parsed.app !== 'cadence' || !parsed.data || typeof parsed.data !== 'object') {
        throw new Error('shape');
      }
      const photos: Record<string, string> = {};
      if (parsed.photos && typeof parsed.photos === 'object') {
        for (const [id, value] of Object.entries(parsed.photos)) {
          if (typeof value === 'string' && value.startsWith('data:image/')) photos[id] = value;
        }
      }
      const clean = sanitizeData(parsed.data);
      // Trust what actually exists in the backup: drop dangling photo flags.
      clean.items = clean.items.map((it) => ({ ...it, hasPhoto: Boolean(photos[it.id]) }));
      clean.firedReminders = {};
      setPendingImport({
        data: clean,
        photos,
        exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      });
    } catch {
      setPendingImport(null);
      setError('That file does not look like a Cadence backup.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    setBusy(true);
    try {
      await replaceAllPhotos(pendingImport.photos);
      dispatch({ type: 'replaceAll', data: pendingImport.data });
      setPendingImport(null);
      setMessage('Backup restored. Everything from the file is now on this device.');
    } catch {
      setError('Could not restore that backup.');
    } finally {
      setBusy(false);
    }
  };

  const onLoadSample = async () => {
    if (!armedSample) {
      if (data.items.length === 0 && data.sessions.length === 0) {
        await loadSampleNow();
      } else {
        setArmedSample(true);
      }
      return;
    }
    await loadSampleNow();
  };

  const loadSampleNow = async () => {
    setBusy(true);
    try {
      await clearPhotos();
      dispatch({ type: 'replaceAll', data: buildSampleData() });
      setArmedSample(false);
      setPendingImport(null);
      setArmedErase(false);
      setMessage('Sample data loaded. Have a look around — erase it whenever you like.');
    } finally {
      setBusy(false);
    }
  };

  const onErase = async () => {
    if (!armedErase) {
      setArmedErase(true);
      setArmedSample(false);
      return;
    }
    setBusy(true);
    let nativeCleared = true;
    try {
      // Android first: stop the running Focus session, clear every pending
      // completion, remove the timer notification, dismiss any lock overlay and
      // cancel scheduled reminders. Without this an active session could keep
      // blocking apps even after the web data reports "everything erased".
      if (isNative) {
        try {
          await cancelNativeReminders();
          await CadenceNative.clearFocusState();
          triggerFocusReset();
        } catch {
          nativeCleared = false;
        }
      }
      await clearPhotos();
      clearStoredData();
      try {
        localStorage.removeItem('cadence:timer:v1');
        localStorage.removeItem('cadence:timer:v2');
      } catch {
        /* ignore */
      }
      dispatch({ type: 'replaceAll', data: emptyData() });
      setArmedErase(false);
      setPendingImport(null);
      if (nativeCleared) {
        setMessage('Everything erased. You are back to a clean slate.');
      } else {
        setMessage(null);
        setError(
          'Cadence data was erased, but the Android focus session could not be cleared. Force-close Cadence and try again.',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const importedDate = pendingImport?.exportedAt
    ? new Date(pendingImport.exportedAt).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;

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
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Settings">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="sheet-title">Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>

        {message ? (
          <div className="notice" role="status">
            <Icon name="check" size={16} strokeWidth={2.6} />
            <span>{message}</span>
          </div>
        ) : null}
        {error ? (
          <div className="notice notice-error" role="alert">
            <Icon name="bell" size={16} />
            <span>{error}</span>
          </div>
        ) : null}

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

        {isNative ? (
          <section className="settings-section">
            <h3 className="settings-heading">Focus blocking · Unplug mode</h3>
            <div className="settings-card">
              <div className="settings-row">
                <span className="settings-icon" aria-hidden="true">
                  <Icon name="lock" size={18} />
                </span>
                <div className="settings-text">
                  <strong>Accessibility service</strong>
                  <small>
                    {blockStatus.accessibilityEnabled
                      ? 'On — Cadence can see the open app and close blocked ones.'
                      : 'Off — required to block apps while Focus is running.'}
                  </small>
                </div>
                {blockStatus.accessibilityEnabled ? (
                  <span className="badge-ok">On</span>
                ) : (
                  <button type="button" className="btn btn-small btn-soft" onClick={() => void openAccessibility()}>
                    Enable
                  </button>
                )}
              </div>
              <div className="settings-row">
                <span className="settings-icon" aria-hidden="true">
                  <Icon name="flag" size={18} />
                </span>
                <div className="settings-text">
                  <strong>Display over other apps</strong>
                  <small>
                    {blockStatus.overlayAllowed
                      ? 'Allowed — the “No time left” lock can cover blocked apps.'
                      : 'Not allowed — the lock screen overlay needs this.'}
                  </small>
                </div>
                {blockStatus.overlayAllowed ? (
                  <span className="badge-ok">On</span>
                ) : (
                  <button type="button" className="btn btn-small btn-soft" onClick={() => void openOverlay()}>
                    Allow
                  </button>
                )}
              </div>
              <div className="settings-row">
                <span className="settings-icon" aria-hidden="true">
                  <Icon name="clock" size={18} />
                </span>
                <div className="settings-text">
                  <strong>Background reliability</strong>
                  <small>
                    {batteryUnrestricted === true
                      ? 'Unrestricted — Android lets Cadence keep the focus timer and lock running.'
                      : 'On ColorOS, OnePlus, Xiaomi and similar phones, allow unrestricted battery so Focus is not stopped in the background.'}
                  </small>
                </div>
                {batteryUnrestricted === true ? (
                  <span className="badge-ok">On</span>
                ) : (
                  <button type="button" className="btn btn-small btn-soft" onClick={() => void allowBackground()}>
                    Allow
                  </button>
                )}
              </div>
              <div className="settings-row">
                <span className="settings-icon" aria-hidden="true">
                  <Icon name="sparkle" size={18} />
                </span>
                <div className="settings-text">
                  <strong>ColorOS / OEM auto-launch</strong>
                  <small>
                    If Focus still stops in the background, open App info and allow background activity /
                    auto-launch, and lock Cadence in the recent-apps screen.
                  </small>
                </div>
                <button type="button" className="btn btn-small btn-soft" onClick={() => void openAppInfo()}>
                  App info
                </button>
              </div>
              <p className="settings-note">
                During a Focus session, strict mode can’t be paused, stopped or cancelled. These{' '}
                {UNPLUG_BLOCKED_PACKAGES.length} apps — the same apps Unplug blocks by default — are locked
                until the timer ends: {UNPLUG_BLOCKED_APP_NAMES.join(', ')}. The lock turns off
                automatically when the session finishes. “Erase everything” also stops any running Focus
                session and clears its pending logs on Android.
              </p>
            </div>
          </section>
        ) : null}

        <section className="settings-section">
          <h3 className="settings-heading">On your phone</h3>
          <div className="settings-card">
            <div className="settings-row">
              <span className="settings-icon" aria-hidden="true">
                <Icon name="download" size={18} />
              </span>
              <div className="settings-text">
                <strong>
                  {isNative
                    ? 'Installed as the Cadence Android app'
                    : standalone
                      ? 'Installed on your home screen'
                      : 'Put Cadence on your home screen'}
                </strong>
                <small>
                  {isNative
                    ? 'Runs offline. Everything stays on this device.'
                    : standalone
                      ? 'It opens like an app and works offline.'
                      : 'In Chrome: open the three-dot menu, tap “Add to Home screen” → “Install”. It then works offline.'}
                </small>
              </div>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-heading">Your data</h3>
          <div className="settings-card">
            <button type="button" className="settings-action" onClick={() => void onExport()} disabled={busy}>
              <span className="settings-icon" aria-hidden="true">
                <Icon name="download" size={18} />
              </span>
              <span className="settings-text">
                <strong>Export backup</strong>
                <small>Download one file with everything, photos included.</small>
              </span>
              <Icon name="chevron" size={16} className="settings-chevron" />
            </button>

            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              onChange={(e) => void onPickImport(e.target.files?.[0])}
            />
            <button
              type="button"
              className="settings-action"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <span className="settings-icon" aria-hidden="true">
                <Icon name="upload" size={18} />
              </span>
              <span className="settings-text">
                <strong>Import backup</strong>
                <small>Restore from a Cadence backup file.</small>
              </span>
              <Icon name="chevron" size={16} className="settings-chevron" />
            </button>

            {pendingImport ? (
              <div className="inline-confirm">
                <p>
                  <strong>
                    {importedDate ? `Backup from ${importedDate}` : 'Cadence backup'}:
                  </strong>{' '}
                  {pendingImport.data.items.length} items, {pendingImport.data.sessions.length} sessions,{' '}
                  {photoCount(pendingImport.photos)} photos. This replaces everything currently on this device.
                </p>
                <div className="inline-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={() => setPendingImport(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-small"
                    onClick={() => void confirmImport()}
                    disabled={busy}
                  >
                    Replace my data
                  </button>
                </div>
              </div>
            ) : null}

            <button
              type="button"
              className={`settings-action${armedSample ? ' armed' : ''}`}
              onClick={() => void onLoadSample()}
              disabled={busy}
            >
              <span className="settings-icon" aria-hidden="true">
                <Icon name="sparkle" size={18} />
              </span>
              <span className="settings-text">
                <strong>{armedSample ? 'Tap again to replace with samples' : 'Load sample data'}</strong>
                <small>
                  {armedSample
                    ? 'Your current items and sessions will be replaced.'
                    : 'A ready-made week to explore the app.'}
                </small>
              </span>
              <Icon name="chevron" size={16} className="settings-chevron" />
            </button>

            <button
              type="button"
              className={`settings-action settings-action-danger${armedErase ? ' armed' : ''}`}
              onClick={() => void onErase()}
              disabled={busy}
            >
              <span className="settings-icon" aria-hidden="true">
                <Icon name="trash" size={18} />
              </span>
              <span className="settings-text">
                <strong>{armedErase ? 'Tap again to erase everything' : 'Erase everything'}</strong>
                <small>
                  {armedErase
                    ? 'This cannot be undone.'
                    : 'Delete all items, subjects, sessions and photos.'}
                </small>
              </span>
              {!armedErase ? <Icon name="chevron" size={16} className="settings-chevron" /> : null}
            </button>

            {!storageOk ? (
              <p className="settings-note settings-note-warn">
                Your browser refused to save just now — storage may be full. Export a backup to be safe.
              </p>
            ) : null}
          </div>
        </section>

        <p className="about">
          <strong>Cadence 0.2.1</strong> · local-only. No account, no server, no tracking. Your items, photos
          and sessions live on this device — export a backup before switching phones or clearing app data.
          Focus blocking is adapted from Unplug (Nightcookie3954/Unplug, GPL-3.0).
        </p>
      </div>
    </div>
  );
}
