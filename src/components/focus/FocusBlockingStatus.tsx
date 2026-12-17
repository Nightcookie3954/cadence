import type { NativeBlockingStatus } from '../../lib/cadenceNative';
import { Icon } from '../Icons';

interface Props {
  isNative: boolean;
  blockingOn: boolean;
  blockStatus: NativeBlockingStatus;
  onOpenSettings: () => void;
}

/** Strict-mode banner and Android app-blocking status shown during a session. */
export function FocusBlockingStatus({ isNative, blockingOn, blockStatus, onOpenSettings }: Props) {
  return (
    <div className="strict-area">
      <div className="strict-badge">
        <Icon name="lock" size={13} strokeWidth={2.4} />
        Strict mode · can’t be paused, stopped or cancelled
      </div>
      {isNative ? (
        blockingOn ? (
          <p className="timer-hint strict-on">
            No time left mode is on — the apps Unplug blocks stay locked until the timer ends.
          </p>
        ) : (
          <div className="blocking-warning" role="alert">
            <span>
              {blockStatus.accessibilityEnabled
                ? 'Lock screen overlay is off. Allow “Display over other apps” so blocked apps stay locked.'
                : 'App blocking is off. Enable Accessibility for Cadence so blocked apps are locked during focus.'}
            </span>
            <button type="button" className="inline-link" onClick={onOpenSettings}>
              Open Settings
            </button>
          </div>
        )
      ) : (
        <p className="timer-hint strict-on">
          The countdown keeps running even if you close Cadence — it ends on its own when time is
          up.
        </p>
      )}
    </div>
  );
}
