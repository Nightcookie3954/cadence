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
  /** A session that finished while Cadence was in the background and still needs logging. */
  pendingCompletion: FocusSession | null;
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
  acknowledgeCompletion(options: { id: string }): Promise<void>;
  setBlockedPackages(options: { packages: string[] }): Promise<void>;
  openAccessibilitySettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
}

export const CadenceNative = registerPlugin<CadenceNativePlugin>('CadenceNative');

/** True inside the Android WebView (Capacitor), false in a normal browser / PWA. */
export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}
