import { Capacitor, registerPlugin } from '@capacitor/core';
import type { FocusSession } from './focusSession';

export interface NativeBlockingStatus {
  /** True when Cadence's accessibility service is enabled in Android settings. */
  accessibilityEnabled: boolean;
  /** True when Cadence may draw over other apps ("Display over other apps"). */
  overlayAllowed: boolean;
}

export interface NativeFocusState extends NativeBlockingStatus {
  active: FocusSession | null;
  /**
   * Finished sessions that still need logging, oldest first. A queue (not a
   * single slot) so back-to-back completions can never replace each other.
   */
  pendingCompletions: FocusSession[];
}

export interface InstalledApp {
  packageName: string;
  label: string;
}

export interface DeviceCalendar {
  id: string;
  name: string;
  /** Android ARGB int, or null when the provider has no colour. */
  color: number | null;
  accountName: string;
}

export interface DeviceEvent {
  eventId: string;
  calendarId: string;
  title: string;
  description: string;
  location: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  /** EVENT_COLOR, or the resolved EVENT_COLOR_KEY colour, as an Android ARGB int. */
  color: number | null;
}

export interface StartFocusOptions {
  id: string;
  subjectId: string;
  subjectName: string;
  color: string;
  /** Focus block length in seconds (minimum 1 second). */
  durationSeconds: number;
  /** Break length between focus blocks in seconds. 0 = no breaks. */
  breakSeconds: number;
  /** Number of focus blocks in the plan. 1 = a single session. */
  rounds: number;
  /** Play the alarm sound at each zero (focus block end, break end, final end). */
  alarmEnabled: boolean;
}

export interface CadenceNativePlugin {
  getFocusState(): Promise<NativeFocusState>;
  startFocus(options: StartFocusOptions): Promise<NativeFocusState & { session: FocusSession }>;
  /** Removes one logged completion from the pending queue. */
  acknowledgeCompletion(options: { id: string }): Promise<void>;
  /**
   * ERASE-ONLY. The single native entry point that clears a running strict
   * session, every pending completion, the foreground service, the completion
   * alarm and any lock overlay. Must only be called from SettingsSheet.onErase
   * ("Erase everything") — never from the Focus UI or the strict-session flow.
   */
  clearFocusState(): Promise<void>;
  setBlockedPackages(options: { packages: string[] }): Promise<void>;
  /** Launchable apps on the device (Android only). */
  getInstalledApps(): Promise<{ apps: InstalledApp[] }>;
  /** Whether Cadence may read the phone's synced calendars. */
  getCalendarPermission(): Promise<{ granted: boolean }>;
  /** Ask Android for READ_CALENDAR permission. */
  requestCalendarPermission(): Promise<{ granted: boolean }>;
  /** Calendars synced onto the phone (including Google Calendar). */
  listDeviceCalendars(): Promise<{ calendars: DeviceCalendar[] }>;
  /** Expanded event instances in the inclusive epoch-ms range. */
  listDeviceEvents(options: { startMs: number; endMs: number }): Promise<{ events: DeviceEvent[] }>;
  openAccessibilitySettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  getBatteryStatus(): Promise<{ unrestricted: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<void>;
}

export const CadenceNative = registerPlugin<CadenceNativePlugin>('CadenceNative');

/** Fired after "Erase everything" cleared the native focus state. */
export const FOCUS_RESET_EVENT = 'cadence:focus-reset';

export function triggerFocusReset(): void {
  try {
    window.dispatchEvent(new Event(FOCUS_RESET_EVENT));
  } catch {
    /* ignore */
  }
}

/** True inside the Android WebView (Capacitor), false in a normal browser / PWA. */
export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}
