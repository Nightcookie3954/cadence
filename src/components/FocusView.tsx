import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Subject } from '../types';
import { useApp } from '../store/AppStore';
import { newId } from '../lib/ids';
import {
  addDays,
  diffDays,
  formatClock,
  formatMinutes,
  formatShort,
  startOfWeek,
  toDateStr,
  todayStr,
  weekdayInitial,
} from '../lib/dates';
import {
  clearWebFocusSession,
  loadWebFocusSession,
  saveWebFocusSession,
  type FocusSession,
} from '../lib/focusSession';
import {
  CadenceNative,
  FOCUS_RESET_EVENT,
  isNativePlatform,
  type NativeBlockingStatus,
  type NativeFocusState,
} from '../lib/cadenceNative';
import { UNPLUG_BLOCKED_PACKAGES } from '../lib/unplugBlocklist';
import { requestNativeNotificationPermission } from '../lib/nativeReminders';
import { EmptyState } from './EmptyState';
import { Icon } from './Icons';

interface JustFinished {
  subjectName: string;
  minutes: number;
}

const DURATIONS = [15, 25, 50];
const RING_R = 104;
const RING_C = 2 * Math.PI * RING_R;
const isNative = isNativePlatform();

export const SUBJECT_COLORS: { name: string; hex: string }[] = [
  { name: 'Forest', hex: '#2f6b5e' },
  { name: 'Terracotta', hex: '#b6542f' },
  { name: 'Ocean', hex: '#3f5f9e' },
  { name: 'Plum', hex: '#7c5496' },
  { name: 'Honey', hex: '#a8781c' },
  { name: 'Rose', hex: '#b9546b' },
  { name: 'Teal', hex: '#357b88' },
  { name: 'Olive', hex: '#65753a' },
];
const FALLBACK_COLOR = '#7d8a84';
const SUGGESTED_SUBJECTS = ['Maths', 'History', 'English', 'Science'];

function playChime(): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    void ctx.resume();
    const note = (freq: number, delay: number, length: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const t0 = ctx.currentTime + delay;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.16, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + length + 0.05);
    };
    note(523.25, 0, 0.4);
    note(659.25, 0.2, 0.45);
    note(783.99, 0.4, 0.7);
    window.setTimeout(() => void ctx.close(), 1600);
  } catch {
    /* sound is a nice-to-have */
  }
}

interface Props {
  onOpenSettings: () => void;
}

export function FocusView({ onOpenSettings }: Props) {
  const { data, dispatch } = useApp();
  const today = todayStr();
  const { subjects, sessions } = data;

  const [session, setSession] = useState<FocusSession | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [durationMin, setDurationMin] = useState(25);
  const [justFinished, setJustFinished] = useState<JustFinished | null>(null);
  const [blockStatus, setBlockStatus] = useState<NativeBlockingStatus>({
    accessibilityEnabled: false,
    overlayAllowed: false,
  });
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [subjectSheet, setSubjectSheet] = useState<'new' | 'manage' | null>(null);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(SUBJECT_COLORS[0].hex);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  const finalizingRef = useRef<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const selectedSubject: Subject | null =
    subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0] ?? null;

  // --- Strict focus session management --------------------------------------
  const completeSession = useCallback(
    (s: FocusSession) => {
      // The session id doubles as the study-session id, so the reducer ignores
      // a second completion if the native side and UI ever race.
      dispatch({
        type: 'logSession',
        session: {
          id: s.id,
          subjectId: s.subjectId,
          subjectName: s.subjectName,
          minutes: s.durationMinutes,
          startedAt: new Date(s.startedAt).toISOString(),
          endedAt: new Date(s.endsAt).toISOString(),
        },
      });
      if (isNative) {
        void CadenceNative.acknowledgeCompletion({ id: s.id }).catch(() => {});
      } else {
        clearWebFocusSession();
      }
      finalizingRef.current = null;
      setSession(null);
      setNow(Date.now());
      setJustFinished({ subjectName: s.subjectName, minutes: s.durationMinutes });
      playChime();
      try {
        navigator.vibrate?.([120, 70, 160]);
      } catch {
        /* vibration is a nice-to-have */
      }
    },
    [dispatch],
  );

  const applyNativeState = useCallback(
    (state: NativeFocusState) => {
      setBlockStatus({
        accessibilityEnabled: state.accessibilityEnabled,
        overlayAllowed: state.overlayAllowed,
      });
      // Log every queued completion (oldest first); none can overwrite another.
      for (const pending of state.pendingCompletions ?? []) completeSession(pending);
      setSession(state.active);
      if (state.active) setNow(Date.now());
    },
    [completeSession],
  );

  // Restore an active session on mount (native store on Android, localStorage in the browser).
  useEffect(() => {
    let alive = true;
    if (isNative) {
      void CadenceNative.setBlockedPackages({ packages: UNPLUG_BLOCKED_PACKAGES }).catch(() => {});
      CadenceNative.getFocusState()
        .then((state) => {
          if (alive) applyNativeState(state);
        })
        .catch(() => {});
    } else {
      const saved = loadWebFocusSession();
      if (saved) {
        if (Date.now() >= saved.endsAt) {
          completeSession(saved);
        } else {
          setSession(saved);
          setNow(Date.now());
        }
      }
    }
    return () => {
      alive = false;
    };
  }, [applyNativeState, completeSession]);

  // On Android, pick up completions that happened while Cadence was backgrounded,
  // and react immediately when "Erase everything" clears the native focus state.
  useEffect(() => {
    if (!isNative) return;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      CadenceNative.getFocusState()
        .then(applyNativeState)
        .catch(() => {});
    };
    const onReset = () => {
      finalizingRef.current = null;
      setJustFinished(null);
      setStartError(null);
      CadenceNative.getFocusState()
        .then(applyNativeState)
        .catch(() => setSession(null));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener(FOCUS_RESET_EVENT, onReset);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(FOCUS_RESET_EVENT, onReset);
    };
  }, [applyNativeState]);

  // Tick the countdown while a session is running.
  useEffect(() => {
    if (!session) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [session]);

  // Finish automatically at zero. There is deliberately no pause/stop path.
  useEffect(() => {
    if (!session) return;
    if (now < session.endsAt) return;
    if (finalizingRef.current === session.id) return;
    finalizingRef.current = session.id;

    if (isNative) {
      CadenceNative.getFocusState()
        .then((state) => {
          if ((state.pendingCompletions ?? []).length > 0) {
            applyNativeState(state);
            return;
          }
          if (!state.active || state.active.id !== session.id) {
            completeSession(session);
            return;
          }
          // Native clock is a hair behind the WebView clock — retry on the next tick.
          finalizingRef.current = null;
        })
        .catch(() => {
          finalizingRef.current = null;
        });
    } else {
      completeSession(session);
    }
  }, [now, session, applyNativeState, completeSession]);

  const startTimer = async () => {
    if (starting || session || !selectedSubject) return;
    setStarting(true);
    setStartError(null);
    const id = newId('focus');
    try {
      if (isNative) {
        try {
          await requestNativeNotificationPermission();
        } catch {
          /* notifications are optional for the timer itself */
        }
        const result = await CadenceNative.startFocus({
          id,
          subjectId: selectedSubject.id,
          subjectName: selectedSubject.name,
          color: selectedSubject.color,
          durationMinutes: durationMin,
        });
        finalizingRef.current = null;
        setJustFinished(null);
        setBlockStatus({
          accessibilityEnabled: result.accessibilityEnabled,
          overlayAllowed: result.overlayAllowed,
        });
        setSession(result.session);
        setNow(Date.now());
      } else {
        const t0 = Date.now();
        const fresh: FocusSession = {
          id,
          subjectId: selectedSubject.id,
          subjectName: selectedSubject.name,
          color: selectedSubject.color,
          durationMinutes: durationMin,
          startedAt: t0,
          endsAt: t0 + durationMin * 60_000,
        };
        saveWebFocusSession(fresh);
        finalizingRef.current = null;
        setJustFinished(null);
        setSession(fresh);
        setNow(t0);
      }
    } catch {
      setStartError('Could not start the focus session. Please try again.');
      if (isNative) {
        CadenceNative.getFocusState()
          .then(applyNativeState)
          .catch(() => {});
      }
    } finally {
      setStarting(false);
    }
  };

  // --- subjects ---------------------------------------------------------------
  const quickAddSubject = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = subjects.find((s) => s.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      setSelectedSubjectId(existing.id);
      return;
    }
    const color = SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length].hex;
    const subject: Subject = {
      id: newId('sub'),
      name: trimmed,
      color,
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'addSubject', subject });
    setSelectedSubjectId(subject.id);
  };

  const openNewSubject = () => {
    setNewName('');
    setNewColor(SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length].hex);
    setSubjectError(null);
    setSubjectSheet('new');
  };

  const submitNewSubject = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setSubjectError('Give the subject a name.');
      nameInputRef.current?.focus();
      return;
    }
    if (subjects.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setSubjectError('You already have a subject with that name.');
      return;
    }
    const subject: Subject = {
      id: newId('sub'),
      name: trimmed,
      color: newColor,
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'addSubject', subject });
    setSelectedSubjectId(subject.id);
    setSubjectSheet(null);
  };

  const deleteSubject = (subject: Subject) => {
    if (armedDeleteId !== subject.id) {
      setArmedDeleteId(subject.id);
      return;
    }
    dispatch({ type: 'deleteSubject', id: subject.id });
    setArmedDeleteId(null);
    if (selectedSubjectId === subject.id) setSelectedSubjectId(null);
  };

  useEffect(() => {
    if (subjectSheet === null) {
      setArmedDeleteId(null);
      setSubjectError(null);
    }
  }, [subjectSheet]);

  useEffect(() => {
    if (subjectSheet === 'new') {
      const t = window.setTimeout(() => nameInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [subjectSheet]);

  useEffect(() => {
    if (subjectSheet === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSubjectSheet(null);
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [subjectSheet]);

  // --- stats ------------------------------------------------------------------
  const stats = useMemo(() => {
    const byDay = new Map<string, number>();
    const weekStart = startOfWeek(today);
    const bySubject = new Map<string, { id: string; name: string; color: string; minutes: number }>();
    let weekTotal = 0;
    let weekSessions = 0;

    for (const s of sessions) {
      const day = toDateStr(new Date(s.startedAt));
      byDay.set(day, (byDay.get(day) ?? 0) + s.minutes);
      if (day >= weekStart && day <= today) {
        weekTotal += s.minutes;
        weekSessions += 1;
        const subject = subjects.find((sub) => sub.id === s.subjectId);
        const entry = bySubject.get(s.subjectId) ?? {
          id: s.subjectId,
          name: subject?.name ?? s.subjectName,
          color: subject?.color ?? FALLBACK_COLOR,
          minutes: 0,
        };
        entry.minutes += s.minutes;
        bySubject.set(s.subjectId, entry);
      }
    }

    const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const chart = last7.map((day) => ({ day, minutes: byDay.get(day) ?? 0 }));
    const maxDay = Math.max(1, ...chart.map((c) => c.minutes));
    const breakdown = [...bySubject.values()].sort((a, b) => b.minutes - a.minutes);
    const maxSubject = Math.max(1, ...breakdown.map((b) => b.minutes));
    return { weekTotal, weekSessions, chart, maxDay, breakdown, maxSubject };
  }, [sessions, subjects, today]);

  const todayTotal = useMemo(
    () =>
      sessions
        .filter((s) => toDateStr(new Date(s.startedAt)) === today)
        .reduce((sum, s) => sum + s.minutes, 0),
    [sessions, today],
  );

  const recent = useMemo(
    () => [...sessions].sort((a, b) => b.endedAt.localeCompare(a.endedAt)).slice(0, 8),
    [sessions],
  );

  const sessionDateLabel = (s: { startedAt: string }) => {
    const day = toDateStr(new Date(s.startedAt));
    const delta = diffDays(day, today);
    if (delta === 0) return 'Today';
    if (delta === -1) return 'Yesterday';
    return formatShort(day, Number(today.slice(0, 4)));
  };

  // --- timer display ------------------------------------------------------------
  const totalMs = session ? session.durationMinutes * 60_000 : durationMin * 60_000;
  const elapsedMs = session ? Math.min(totalMs, Math.max(0, now - session.startedAt)) : 0;
  const remainingMs = Math.max(0, totalMs - elapsedMs);
  const progress = Math.min(1, elapsedMs / totalMs);
  const accent = session ? session.color : (selectedSubject?.color ?? '#2f6b5e');
  const blockingOn = isNative && blockStatus.accessibilityEnabled && blockStatus.overlayAllowed;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="overline">Deep work, one block at a time</p>
          <h1 className="page-title">Focus</h1>
          <p className="page-sub">Pick a subject, start a timer, watch the effort add up.</p>
        </div>
        <div className="head-actions">
          <span className="today-chip" title="Focused minutes logged today">
            <Icon name="clock" size={15} />
            {formatMinutes(todayTotal)}
          </span>
        </div>
      </header>

      {justFinished ? (
        <div className="notice notice-done" role="status">
          <span className="notice-check" aria-hidden="true">
            <Icon name="check" size={16} strokeWidth={2.8} />
          </span>
          <div className="notice-body">
            <strong>
              {justFinished.minutes} min of {justFinished.subjectName} logged
            </strong>
            <small>Session complete — nicely done.</small>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-small"
            onClick={() => setJustFinished(null)}
            aria-label="Dismiss"
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      ) : null}

      {subjects.length === 0 && !session ? (
        <EmptyState
          icon="focus"
          tone="sage"
          title="Add your first subject"
          text="Subjects colour-code your sessions and power the weekly breakdown."
          action={
            <div className="suggestion-wrap">
              <span className="suggestion-label">Quick add</span>
              <div className="chip-row chip-row-center">
                {SUGGESTED_SUBJECTS.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="chip"
                    onClick={() => quickAddSubject(name)}
                  >
                    <Icon name="plus" size={13} strokeWidth={2.4} />
                    {name}
                  </button>
                ))}
              </div>
              <button type="button" className="inline-link" onClick={openNewSubject}>
                Or create your own
              </button>
            </div>
          }
        />
      ) : (
        <section
          className={`timer-card card${session ? ' is-active' : ''}`}
          style={{ ['--accent' as string]: accent }}
        >
          {!session ? (
            <>
              <div className="focus-step">
                <div className="step-head">
                  <span className="field-label">Subject</span>
                  <button type="button" className="inline-link" onClick={() => setSubjectSheet('manage')}>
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
                      onClick={() => setSelectedSubjectId(s.id)}
                    >
                      <span className="dot" style={{ background: s.color }} />
                      {s.name}
                    </button>
                  ))}
                  <button type="button" className="chip chip-add" onClick={openNewSubject}>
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
                      onClick={() => setDurationMin(d)}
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
                  The countdown keeps running even if you close Cadence — it ends on its own when time
                  is up.
                </p>
              )}
            </div>
          ) : (
            <div className="timer-actions">
              <button
                type="button"
                className="btn btn-focus btn-lg"
                onClick={() => void startTimer()}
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
      )}

      {sessions.length > 0 ? (
        <>
          <section className="section">
            <div className="section-head">
              <h2 className="section-title">Your rhythm</h2>
              <span className="section-note">
                {formatMinutes(stats.weekTotal)} this week · {stats.weekSessions}{' '}
                {stats.weekSessions === 1 ? 'session' : 'sessions'}
              </span>
            </div>
            <div className="card stats-card">
              <div className="bars" role="img" aria-label="Focus minutes over the last 7 days">
                {stats.chart.map(({ day, minutes }) => {
                  const heightPct = minutes > 0 ? Math.max(8, Math.round((minutes / stats.maxDay) * 100)) : 0;
                  const isToday = day === today;
                  return (
                    <div className="bar-col" key={day}>
                      <span className="bar-value">{minutes > 0 ? minutes : ''}</span>
                      <div className="bar-track">
                        <div
                          className={`bar${isToday ? ' today' : ''}`}
                          style={{ height: `${heightPct}%` }}
                          title={`${formatShort(day)}: ${formatMinutes(minutes)}`}
                        />
                      </div>
                      <span className={`bar-label${isToday ? ' today' : ''}`}>
                        {isToday ? 'Today' : weekdayInitial(day)}
                      </span>
                    </div>
                  );
                })}
              </div>
              {stats.breakdown.length > 0 ? (
                <div className="breakdown">
                  {stats.breakdown.map((b) => (
                    <div className="bd-row" key={b.id}>
                      <span className="dot" style={{ background: b.color }} />
                      <span className="bd-name">{b.name}</span>
                      <div className="bd-track">
                        <div
                          className="bd-fill"
                          style={{
                            width: `${Math.max(6, (b.minutes / stats.maxSubject) * 100)}%`,
                            background: b.color,
                          }}
                        />
                      </div>
                      <span className="bd-val">{formatMinutes(b.minutes)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="stats-empty">No sessions yet this week — the week is still young.</p>
              )}
            </div>
          </section>

          <section className="section">
            <div className="section-head">
              <h2 className="section-title">Recent sessions</h2>
            </div>
            <div className="list">
              {recent.map((s) => {
                const color = subjects.find((sub) => sub.id === s.subjectId)?.color ?? FALLBACK_COLOR;
                return (
                  <article className="session-row" key={s.id}>
                    <span className="dot dot-lg" style={{ background: color }} />
                    <div className="session-main">
                      <span className="session-name">{s.subjectName}</span>
                      <span className="session-when">{sessionDateLabel(s)}</span>
                    </div>
                    <span className="session-min">{formatMinutes(s.minutes)}</span>
                    <button
                      type="button"
                      className="icon-btn icon-btn-small icon-btn-quiet"
                      aria-label={`Delete ${s.subjectName} session from ${sessionDateLabel(s)}`}
                      onClick={() => dispatch({ type: 'deleteSession', id: s.id })}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        </>
      ) : null}

      {subjectSheet !== null ? (
        <div
          className="sheet-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSubjectSheet(null);
          }}
        >
          <div
            className="sheet sheet-small"
            role="dialog"
            aria-modal="true"
            aria-label={subjectSheet === 'new' ? 'New subject' : 'Manage subjects'}
          >
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="sheet-head">
              <h2 className="sheet-title">{subjectSheet === 'new' ? 'New subject' : 'Subjects'}</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setSubjectSheet(null)}
                aria-label="Close"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            {subjectSheet === 'new' ? (
              <form onSubmit={submitNewSubject} noValidate>
                <div className="field">
                  <label className="field-label" htmlFor="subject-name">
                    Name
                  </label>
                  <input
                    id="subject-name"
                    ref={nameInputRef}
                    className="input"
                    type="text"
                    placeholder="e.g. Physics"
                    maxLength={60}
                    autoComplete="off"
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      if (subjectError) setSubjectError(null);
                    }}
                  />
                  {subjectError ? (
                    <p className="field-error" role="alert">
                      {subjectError}
                    </p>
                  ) : null}
                </div>
                <div className="field">
                  <span className="field-label">Colour</span>
                  <div className="swatches">
                    {SUBJECT_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        className={`swatch${newColor === c.hex ? ' active' : ''}`}
                        style={{ background: c.hex }}
                        aria-label={c.name}
                        aria-pressed={newColor === c.hex}
                        onClick={() => setNewColor(c.hex)}
                      >
                        {newColor === c.hex ? <Icon name="check" size={16} strokeWidth={3} /> : null}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sheet-actions">
                  <span className="spacer" />
                  <button type="button" className="btn btn-ghost" onClick={() => setSubjectSheet(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Add subject
                  </button>
                </div>
              </form>
            ) : (
              <>
                {subjects.length === 0 ? (
                  <p className="field-hint">No subjects yet.</p>
                ) : (
                  <div className="list">
                    {subjects.map((s) => {
                      const count = sessions.filter((x) => x.subjectId === s.id).length;
                      const armed = armedDeleteId === s.id;
                      return (
                        <div className="manage-row" key={s.id}>
                          <span className="dot dot-lg" style={{ background: s.color }} />
                          <div className="manage-main">
                            <span className="manage-name">{s.name}</span>
                            <span className="manage-meta">
                              {count} {count === 1 ? 'session' : 'sessions'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className={`btn btn-danger-ghost btn-small${armed ? ' armed' : ''}`}
                            onClick={() => deleteSubject(s)}
                            onBlur={() => {
                              if (armedDeleteId === s.id) setArmedDeleteId(null);
                            }}
                          >
                            <Icon name="trash" size={15} />
                            {armed ? 'Tap again' : 'Remove'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <p className="field-hint">
                  Removing a subject keeps its logged sessions and their minutes.
                </p>
                <div className="sheet-actions">
                  <button type="button" className="btn btn-soft" onClick={openNewSubject}>
                    <Icon name="plus" size={17} />
                    New subject
                  </button>
                  <span className="spacer" />
                  <button type="button" className="btn btn-primary" onClick={() => setSubjectSheet(null)}>
                    Done
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
