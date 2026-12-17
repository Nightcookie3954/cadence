import type { Subject } from '../../types';
import { formatClock } from '../../lib/dates';
import type { FocusSession } from '../../lib/focusSession';
import type { NativeBlockingStatus } from '../../lib/cadenceNative';
import { Icon } from '../Icons';
import { FocusBlockingStatus } from './FocusBlockingStatus';

const DURATIONS = [15, 25, 50];
const RING_R = 104;
const RING_C = 2 * Math.PI * RING_R;

interface Props {
  subjects: Subject[];
  selectedSubject: Subject | null;
  onSelectSubject: (id: string) => void;
  durationMin: number;
  onSelectDuration: (minutes: number) => void;
  session: FocusSession | null;
  totalMs: number;
  remainingMs: number;
  progress: number;
  accent: string;
  starting: boolean;
  startError: string | null;
  onStart: () => void;
  onOpenNewSubject: () => void;
  onOpenManageSubjects: () => void;
  isNative: boolean;
  blockingOn: boolean;
  blockStatus: NativeBlockingStatus;
  onOpenSettings: () => void;
}

/** Timer card: subject picker, session length, countdown ring and start control. */
export function FocusTimer({
  subjects,
  selectedSubject,
  onSelectSubject,
  durationMin,
  onSelectDuration,
  session,
  totalMs,
  remainingMs,
  progress,
  accent,
  starting,
  startError,
  onStart,
  onOpenNewSubject,
  onOpenManageSubjects,
  isNative,
  blockingOn,
  blockStatus,
  onOpenSettings,
}: Props) {
  return (
    <section
      className={`timer-card card${session ? ' is-active' : ''}`}
      style={{ ['--accent' as string]: accent }}
    >
      {!session ? (
        <>
          <div className="focus-step">
            <div className="step-head">
              <span className="field-label">Subject</span>
              <button type="button" className="inline-link" onClick={onOpenManageSubjects}>
                Manage
              </button>
            </div>
            <div className="chip-row subject-chips">
              {subjects.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`chip subject-chip${selectedSubject?.id === s.id ? ' active' : ''}`}
                  style={{ ['--chip' as string]: s.color }}
                  aria-pressed={selectedSubject?.id === s.id}
                  onClick={() => onSelectSubject(s.id)}
                >
                  <span className="dot" style={{ background: s.color }} />
                  {s.name}
                </button>
              ))}
              <button type="button" className="chip chip-add" onClick={onOpenNewSubject}>
                <Icon name="plus" size={14} strokeWidth={2.2} />
                New
              </button>
            </div>
          </div>

          <div className="focus-step focus-step-row">
            <span className="field-label">Length</span>
            <div className="segmented duration-seg" role="group" aria-label="Session length">
              {DURATIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={durationMin === d ? 'active' : ''}
                  onClick={() => onSelectDuration(d)}
                >
                  {d} min
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      <div className="ring-wrap">
        <svg
          className="ring"
          viewBox="0 0 240 240"
          role="img"
          aria-label={`${Math.round(progress * 100)}% of focus session elapsed`}
        >
          <circle className="ring-track" cx="120" cy="120" r={RING_R} />
          <circle
            className={`ring-progress${session ? '' : ' idle'}`}
            cx="120"
            cy="120"
            r={RING_R}
            transform="rotate(-90 120 120)"
            strokeDasharray={RING_C}
            strokeDashoffset={session ? RING_C * (1 - progress) : 0}
            style={{ stroke: accent }}
          />
        </svg>
        <div className="ring-center">
          <span className="ring-label">{session ? 'Focusing' : 'Ready when you are'}</span>
          <span className="ring-time">{formatClock((session ? remainingMs : totalMs) / 1000)}</span>
          <span className="ring-subject">
            <span
              className="dot"
              style={{ background: session ? session.color : (selectedSubject?.color ?? accent) }}
            />
            {session ? session.subjectName : (selectedSubject?.name ?? 'Study')}
          </span>
        </div>
      </div>

      {session ? (
        <FocusBlockingStatus
          isNative={isNative}
          blockingOn={blockingOn}
          blockStatus={blockStatus}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <div className="timer-actions">
          <button
            type="button"
            className="btn btn-focus btn-lg"
            onClick={onStart}
            disabled={starting}
          >
            <Icon name="play" size={18} />
            {starting ? 'Starting…' : `Start ${durationMin}-minute focus`}
          </button>
        </div>
      )}
      {startError ? (
        <p className="field-error timer-error" role="alert">
          {startError}
        </p>
      ) : null}
    </section>
  );
}
