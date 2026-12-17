import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../store/AppStore';
import {
  CadenceNative,
  type NativeBlockingStatus,
} from '../../lib/cadenceNative';
import { Icon } from '../Icons';
import { BlocklistEditor } from './BlocklistEditor';

interface Props {
  onError: (message: string) => void;
  onMessage: (message: string | null) => void;
}

export function BlockingPanel({ onError, onMessage }: Props) {
  const { data } = useApp();
  const [blockStatus, setBlockStatus] = useState<NativeBlockingStatus>({
    accessibilityEnabled: false,
    overlayAllowed: false,
  });
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean | null>(null);
  const [editingBlocklist, setEditingBlocklist] = useState(false);
  const blockedCount = data.settings.blockedPackages.length;

  const refreshNative = useCallback(async () => {
    try {
      const state = await CadenceNative.getFocusState();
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
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void refreshNative();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    void refreshNative();
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshNative]);

  const openAccessibility = async () => {
    onMessage(null);
    try {
      await CadenceNative.openAccessibilitySettings();
    } catch {
      onError('Could not open Android Accessibility settings. Open Settings → Accessibility manually.');
    }
  };

  const openOverlay = async () => {
    onMessage(null);
    try {
      await CadenceNative.openOverlaySettings();
    } catch {
      onError('Could not open the “Display over other apps” screen. Open it manually in Android settings.');
    }
  };

  const allowBackground = async () => {
    onMessage(null);
    try {
      await CadenceNative.requestIgnoreBatteryOptimizations();
    } catch {
      onError('Could not open battery settings. Open Android Settings → Apps → Cadence → Battery manually.');
    }
  };

  const openAppInfo = async () => {
    onMessage(null);
    try {
      await CadenceNative.openAppSettings();
    } catch {
      onError('Could not open App info. Open Android Settings → Apps → Cadence manually.');
    }
  };

  return (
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
        <div className="settings-row">
          <span className="settings-icon" aria-hidden="true">
            <Icon name="flag" size={18} />
          </span>
          <div className="settings-text">
            <strong>Blocked apps</strong>
            <small>
              {blockedCount === 0
                ? 'Nothing is blocked during Focus yet.'
                : `${blockedCount} ${blockedCount === 1 ? 'app' : 'apps'} stay locked during Focus.`}
            </small>
          </div>
          <button
            type="button"
            className="btn btn-small btn-soft"
            onClick={() => setEditingBlocklist(true)}
          >
            Edit
          </button>
        </div>
        <p className="settings-note">
          During a Focus session, strict mode can’t be paused, stopped or cancelled. Locked apps are
          sent home and covered by the “No time left” screen until the timer ends. Choose your own
          list in <strong>Blocked apps</strong>, or reset it to Unplug’s defaults. “Erase everything”
          also stops any running Focus session and clears its pending logs on Android.
        </p>
      </div>
      {editingBlocklist ? <BlocklistEditor onClose={() => setEditingBlocklist(false)} /> : null}
    </section>
  );
}
