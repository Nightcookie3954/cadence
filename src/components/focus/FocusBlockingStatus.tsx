import type { NativeBlockingStatus } from '../../lib/cadenceNative';
import type { FocusPhase } from '../../lib/focusSession';
import { Icon } from '../Icons';

interface Props {
  isNative: boolean;
  blockingOn: boolean;
  blockStatus: NativeBlockingStatus;
  onOpenSettings: () => void;
  phase: FocusPhase;
  rounds: number;
}

/** Strict-mode banner and Android app-blocking status shown during a running plan. */
export function FocusBlockingStatus({
  isNative,
  blockingOn,
  blockStatus,
  onOpenSettings,
  phase,
  rounds,
}: Props) {
  const onBreak = phase === 'break';
  return (
    <div className={`strict-area${onBreak ? ' is-break' : ''}`}>
      <div className={`strict-badge${onBreak ? ' break-badge' : ''}`}>
        <Icon name={onBreak ? 'leaf' : 'lock'} size={13} strokeWidth={2.4} />
        {onBreak
          ? 'Break · apps are unlocked until the break ends'
          : rounds > 1
            ? 'Strict plan · can’t be paused, stopped or cancelled'
            : 'Strict mode · can’t be paused, stopped or cancelled'}
      </div>
      {isNative ? (
        onBreak && blockingOn ? (
          <p className="timer-hint break-on">
            Break time — blocked apps are unlocked. App blocking turns back on automatically when
            the break ends.
          </p>
        ) : blockingOn ? (
          <p className="timer-hint strict-on">
            No time left mode is on — the apps Unplug blocks stay locked{' '}
            {rounds > 1 ? 'until this focus block ends.' : 'until the timer ends.'}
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
      ) : onBreak ? (
        <p className="timer-hint break-on">
          Break time — the next focus block starts on its own when the break ends.
        </p>
      ) : (
        <p className="timer-hint strict-on">
          The countdown keeps running even if you close Cadence — it moves through breaks and ends
          on its own when the plan is done.
        </p>
      )}
    </div>
  );
}
