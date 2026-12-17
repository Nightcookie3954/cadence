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

export interface StartFocusOptions {
  id: string;
  subjectId: string;
  subjectName: string;
  color: string;
  durationMinutes: number;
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
