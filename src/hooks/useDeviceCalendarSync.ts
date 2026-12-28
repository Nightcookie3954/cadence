import { useEffect, useRef } from 'react';
import { useApp } from '../store/AppStore';
import {
  CadenceNative,
  isNativePlatform,
} from '../lib/cadenceNative';
import {
  DEVICE_CALENDAR_SYNC_EVENT,
  DEVICE_SYNC_FUTURE_DAYS,
  DEVICE_SYNC_PAST_DAYS,
} from '../lib/deviceCalendarSync';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Mirrors Android's synced device calendars (including Google Calendar) into
 * Cadence. Runs on launch, when Cadence returns to the foreground, and when a
 * permission/settings action asks for a refresh. No network: Android's
 * CalendarProvider is already synced by the Google Calendar app.
 */
export function useDeviceCalendarSync(): void {
  const { dispatch } = useApp();
  const syncingRef = useRef(false);

  useEffect(() => {
    if (!isNativePlatform()) return;

    const sync = async () => {
      if (syncingRef.current) return;
      syncingRef.current = true;
      try {
        const permission = await CadenceNative.getCalendarPermission();
        if (!permission.granted) return;
        const now = Date.now();
        const [calendarResult, eventResult] = await Promise.all([
          CadenceNative.listDeviceCalendars(),
          CadenceNative.listDeviceEvents({
            startMs: now - DEVICE_SYNC_PAST_DAYS * DAY_MS,
            endMs: now + DEVICE_SYNC_FUTURE_DAYS * DAY_MS,
          }),
        ]);
        dispatch({
          type: 'syncDeviceCalendars',
          deviceCalendars: calendarResult.calendars,
          deviceEvents: eventResult.events,
          now: new Date().toISOString(),
        });
      } catch {
        /* permission not granted or provider unavailable: try again later */
      } finally {
        syncingRef.current = false;
      }
    };

    void sync();
    const onWake = () => {
      if (document.visibilityState === 'visible') void sync();
    };
    const onRequest = () => void sync();

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener(DEVICE_CALENDAR_SYNC_EVENT, onRequest);
    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener(DEVICE_CALENDAR_SYNC_EVENT, onRequest);
    };
  }, [dispatch]);
}
