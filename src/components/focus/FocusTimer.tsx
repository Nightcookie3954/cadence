import type { Subject } from '../../types';
import { formatClock } from '../../lib/dates';
import {
  MAX_BREAK_MINUTES,
  MAX_FOCUS_MINUTES,
  MAX_ROUNDS,
  MIN_BREAK_MINUTES,
  MIN_FOCUS_MINUTES,
  MIN_ROUNDS,
  PRESET_DURATIONS,
  formatEndLabel,
} from '../../lib/focusDuration';
import type { FocusPhaseInfo, FocusSession } from '../../lib/focusSession';
import type { NativeBlockingStatus } from '../../lib/cadenceNative';
import { Icon } from '../Icons';
import { FocusBlockingStatus } from './FocusBlockingStatus';

const RING_R = 104;
const RING_C = 2 * Math.PI * RING_R;

export type FocusScheduleMode = 'single' | 'intervals';

interface Props {
  subjects: Subject[];
  selectedSubject: Subject | null;
  onSelectSubject: (id: string) => void;
  mode: FocusScheduleMode;
  onSelectMode: (mode: FocusScheduleMode) => void;
  durationMin: number;
  onSelectDuration: (minutes: number) => void;
  customMode: boolean;
  customInput: string;
  customError: string | null;
  onSelectCustom: () => void;
  onChangeCustom: (value: string) => void;
  breakInput: string;
  roundsInput: string;
  breakError: string | null;
  roundsError: string | null;
  onChangeBreak: (value: string) => void;
  onChangeRounds: (value: string) => void;
  planTotalMinutes: number;
  planRounds: number;
  planSummary: string;
  session: FocusSession | null;
  phase: FocusPhaseInfo | null;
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

/** Timer card: subject picker, single/interval schedule, countdown ring and start control. */
export function FocusTimer({
  subjects,
  selectedSubject,
  onSelectSubject,
  mode,
  onSelectMode,
  durationMin,
  onSelectDuration,
  customMode,
  customInput,
  customError,
  onSelectCustom,
  onChangeCustom,
  breakInput,
  roundsInput,
  breakError,
  roundsError,
  onChangeBreak,
  onChangeRounds,
  planTotalMinutes,
  planRounds,
  planSummary,
  session,
  phase,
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
  const onBreak = phase?.phase === 'break';
  const hasPlanErrors = customError !== null || breakError !== null || roundsError !== null;
  const startLabel =
    mode === 'intervals' && planRounds > 1
      ? `Start ${planRounds} × ${durationMin}-min plan`
      : `Start ${durationMin}-minute focus`;
  const ringLabel = session
    ? onBreak
      ? `Break · after ${phase?.round ?? 1} of ${session.rounds}`
      : session.rounds > 1
        ? `Focus · round ${phase?.round ?? 1} of ${session.rounds}`
        : 'Focusing'
    : 'Ready when you are';

  return (
    <section
      className={`timer-card card${session ? ' is-active' : ''}${onBreak ? ' is-break' : ''}`}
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

          <div className="focus-step">
            <div className="focus-step-row">
              <span className="field-label">Schedule</span>
              <div className="segmented duration-seg" role="group" aria-label="Schedule type">
                <button
                  type="button"
                  className={mode === 'single' ? 'active' : ''}
                  aria-pressed={mode === 'single'}
                  onClick={() => onSelectMode('single')}
                >
                  Single
                </button>
                <button
                  type="button"
                  className={mode === 'intervals' ? 'active' : ''}
                  aria-pressed={mode === 'intervals'}
                  onClick={() => onSelectMode('intervals')}
                >
                  Intervals
                </button>
              </div>
            </div>
            {mode === 'intervals' ? (
              <div className="interval-setup">
                <div className="plan-fields">
                  <div className="plan-field">
                    <label className="field-label" htmlFor="break-minutes">
                      Break (min)
                    </label>
                    <input
                      id="break-minutes"
                      className="input"
                      type="number"
                      inputMode="numeric"
                      min={MIN_BREAK_MINUTES}
                      max={MAX_BREAK_MINUTES}
                      step={1}
                      value={breakInput}
                      aria-invalid={breakError ? true : undefined}
                      aria-describedby={breakError ? 'break-minutes-error' : undefined}
                      onChange={(e) => onChangeBreak(e.target.value)}
                    />
                    {breakError ? (
                      <p className="field-error" id="break-minutes-error" role="alert">
                        {breakError}
                      </p>
                    ) : null}
                  </div>
                  <div className="plan-field">
                    <label className="field-label" htmlFor="rounds-count">
                      Rounds
                    </label>
                    <input
                      id="rounds-count"
                      className="input"
                      type="number"
                      inputMode="numeric"
                      min={MIN_ROUNDS}
                      max={MAX_ROUNDS}
                      step={1}
                      value={roundsInput}
                      aria-invalid={roundsError ? true : undefined}
                      aria-describedby={roundsError ? 'rounds-count-error' : undefined}
                      onChange={(e) => onChangeRounds(e.target.value)}
                    />
                    {roundsError ? (
                      <p className="field-error" id="rounds-count-error" role="alert">
                        {roundsError}
                      </p>
                    ) : null}
                  </div>
                </div>
                {!hasPlanErrors && planSummary ? (
                  <p className="field-hint interval-summary">{planSummary}</p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="focus-step">
            <div className="focus-step-row">
              <span className="field-label">
                {mode === 'intervals' ? 'Focus length' : 'Length'}
              </span>
              <div className="segmented duration-seg" role="group" aria-label="Focus block length">
                {PRESET_DURATIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={!customMode && durationMin === d ? 'active' : ''}
                    aria-pressed={!customMode && durationMin === d}
                    onClick={() => onSelectDuration(d)}
                  >
                    {d} min
                  </button>
                ))}
                <button
                  type="button"
                  className={customMode ? 'active' : ''}
                  aria-pressed={customMode}
                  onClick={onSelectCustom}
                >
                  Custom
                </button>
              </div>
            </div>
            {customMode ? (
              <div className="custom-duration">
                <label className="field-label" htmlFor="custom-duration-minutes">
                  Minutes ({MIN_FOCUS_MINUTES}–{MAX_FOCUS_MINUTES})
                </label>
                <input
                  id="custom-duration-minutes"
                  className="input custom-duration-input"
                  type="number"
                  inputMode="numeric"
                  min={MIN_FOCUS_MINUTES}
                  max={MAX_FOCUS_MINUTES}
                  step={1}
                  value={customInput}
                  aria-invalid={customError ? true : undefined}
                  aria-describedby={customError ? 'custom-duration-error' : undefined}
                  onChange={(e) => onChangeCustom(e.target.value)}
                />
                {customError ? (
                  <p className="field-error" id="custom-duration-error" role="alert">
                    {customError}
                  </p>
                ) : (
                  <p className="field-hint">Strict sessions can’t be stopped early, so pick wisely.</p>
                )}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      <div className={`ring-wrap${onBreak ? ' is-break' : ''}`}>
        <svg
          className="ring"
          viewBox="0 0 240 240"
          role="img"
          aria-label={`${Math.round(progress * 100)}% of ${onBreak ? 'break' : 'focus block'} elapsed`}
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
          <span className="ring-label">{ringLabel}</span>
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
        <>
          {session.rounds > 1 ? (
            <p className="plan-running-hint">
              {session.durationMinutes} min focus + {session.breakMinutes} min break ·{' '}
              {session.rounds} rounds
            </p>
          ) : null}
          <FocusBlockingStatus
            isNative={isNative}
            blockingOn={blockingOn}
            blockStatus={blockStatus}
            onOpenSettings={onOpenSettings}
            phase={phase?.phase ?? 'focus'}
            rounds={session.rounds}
          />
        </>
      ) : (
        <div className="timer-actions">
          <button
            type="button"
            className="btn btn-focus btn-lg"
            onClick={onStart}
            disabled={starting || hasPlanErrors}
          >
            <Icon name="play" size={18} />
            {starting ? 'Starting…' : startLabel}
          </button>
          {!hasPlanErrors ? (
            <p className="timer-end-hint">{formatEndLabel(Date.now(), planTotalMinutes)}</p>
          ) : null}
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
