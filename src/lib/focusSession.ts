import type { StudySession } from '../types';

/**
 * Strict focus plans. A started plan has no paused/finished state: it simply
 * runs from startedAt to endsAt. A plan with rounds > 1 alternates between
 * focus blocks and breaks; breaks are not blocked and the next focus block
 * starts on its own. Durations are stored in whole seconds, so plans can be as
 * short as one second. On Android the native layer owns the authoritative
 * copy; in the browser this localStorage copy is the fallback.
 */
export interface FocusSession {
  id: string;
  subjectId: string;
  subjectName: string;
  color: string;
  /** Focus block length in seconds. */
  durationSeconds: number;
  /** Break length between focus blocks in seconds. 0 = no breaks. */
  breakSeconds: number;
  /** Number of focus blocks in the plan. 1 = a single strict session. */
  rounds: number;
  /** Whether the start-time alarm setting plays a sound at each zero. */
  alarmEnabled: boolean;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Epoch milliseconds of the final focus block's end. */
  endsAt: number;
}

export type FocusPhase = 'focus' | 'break';

export interface FocusPhaseInfo {
  phase: FocusPhase;
  /** 1-based focus block number. During a break: the block that just ended. */
  round: number;
  /** Epoch milliseconds. */
  phaseStartedAt: number;
  /** Epoch milliseconds. */
  phaseEndsAt: number;
}

export const WEB_FOCUS_KEY = 'cadence:timer:v2';
const LEGACY_TIMER_KEY = 'cadence:timer:v1';
export const MAX_PLAN_ROUNDS = 99;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Epoch milliseconds when a plan with these settings finishes its last focus block. */
export function planEndsAt(
  startedAt: number,
  focusSeconds: number,
  breakSeconds: number,
  rounds: number,
): number {
  const focusMs = focusSeconds * 1000;
  const safeBreakMs = rounds > 1 ? breakSeconds * 1000 : 0;
  const cycleMs = focusMs + safeBreakMs;
  return startedAt + (rounds - 1) * cycleMs + focusMs;
}

/** Total wall-clock seconds from start to the end of the final focus block. */
export function planTotalSeconds(
  focusSeconds: number,
  breakSeconds: number,
  rounds: number,
): number {
  return rounds * focusSeconds + Math.max(0, rounds - 1) * breakSeconds;
}

export function isFocusSession(value: unknown): value is FocusSession {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const hasDuration =
    (isFiniteNumber(v.durationSeconds) && v.durationSeconds > 0) ||
    (isFiniteNumber(v.durationMinutes) && v.durationMinutes > 0);
  const hasValidBreak =
    v.breakSeconds !== undefined
      ? isFiniteNumber(v.breakSeconds) && v.breakSeconds >= 0
      : v.breakMinutes === undefined || (isFiniteNumber(v.breakMinutes) && v.breakMinutes >= 0);
  const hasValidRounds =
    v.rounds === undefined ||
    (isFiniteNumber(v.rounds) &&
      Number.isInteger(v.rounds) &&
      v.rounds >= 1 &&
      v.rounds <= MAX_PLAN_ROUNDS);
  const hasValidAlarm = v.alarmEnabled === undefined || typeof v.alarmEnabled === 'boolean';
  return (
    typeof v.id === 'string' &&
    typeof v.subjectId === 'string' &&
    typeof v.subjectName === 'string' &&
    typeof v.color === 'string' &&
    hasDuration &&
    hasValidBreak &&
    hasValidRounds &&
    hasValidAlarm &&
    isFiniteNumber(v.startedAt) &&
    isFiniteNumber(v.endsAt) &&
    v.endsAt > v.startedAt
  );
}

/**
 * Fills defaults for plans saved before interval schedules, the alarm setting
 * or second-level durations existed. Legacy durationMinutes / breakMinutes
 * are converted to seconds.
 */
export function normalizeFocusSession(session: FocusSession): FocusSession {
  const raw = session as unknown as Record<string, unknown>;
  const rounds = Math.min(MAX_PLAN_ROUNDS, Math.max(1, Math.round(session.rounds ?? 1)));
  const durationSeconds = isFiniteNumber(raw.durationSeconds)
    ? Math.max(1, Math.round(raw.durationSeconds))
    : Math.max(1, Math.round((isFiniteNumber(raw.durationMinutes) ? raw.durationMinutes : 0) * 60));
  const breakSeconds = isFiniteNumber(raw.breakSeconds)
    ? Math.max(0, Math.round(raw.breakSeconds))
    : Math.max(0, Math.round((isFiniteNumber(raw.breakMinutes) ? raw.breakMinutes : 0) * 60));
  return {
    id: session.id,
    subjectId: session.subjectId,
    subjectName: session.subjectName,
    color: session.color,
    durationSeconds,
    breakSeconds,
    rounds,
    alarmEnabled: session.alarmEnabled !== false,
    startedAt: Math.round(session.startedAt),
    endsAt: Math.round(session.endsAt),
  };
}

/** Builds a normalized plan snapshot. Breaks only apply between rounds. */
export function buildFocusSession(input: {
  id: string;
  subjectId: string;
  subjectName: string;
  color: string;
  focusSeconds: number;
  breakSeconds: number;
  rounds: number;
  alarmEnabled: boolean;
  startedAt: number;
}): FocusSession {
  const rounds = Math.min(MAX_PLAN_ROUNDS, Math.max(1, Math.round(input.rounds)));
  const focusSeconds = Math.max(1, Math.round(input.focusSeconds));
  const breakSeconds = Math.max(0, Math.round(input.breakSeconds));
  const startedAt = Math.round(input.startedAt);
  return {
    id: input.id,
    subjectId: input.subjectId,
    subjectName: input.subjectName,
    color: input.color,
    durationSeconds: focusSeconds,
    breakSeconds,
    rounds,
    alarmEnabled: input.alarmEnabled,
    startedAt,
    endsAt: planEndsAt(startedAt, focusSeconds, breakSeconds, rounds),
  };
}

/** Current phase (focus or break) at `now`, or null when the plan has ended. */
export function focusPhaseAt(session: FocusSession, now: number): FocusPhaseInfo | null {
  if (now >= session.endsAt) return null;
  const focusMs = session.durationSeconds * 1000;
  const breakMs = session.breakSeconds * 1000;
  const cycleMs = focusMs + breakMs;
  const clampedNow = Math.max(now, session.startedAt);
  const offset = clampedNow - session.startedAt;
  const roundIndex = Math.floor(offset / cycleMs);
  const inCycle = offset - roundIndex * cycleMs;
  const round = Math.min(session.rounds, roundIndex + 1);
  const roundStart = session.startedAt + roundIndex * cycleMs;

  if (inCycle < focusMs) {
    return {
      phase: 'focus',
      round,
      phaseStartedAt: roundStart,
      phaseEndsAt: roundStart + focusMs,
    };
  }

  const focusEnd = roundStart + focusMs;
  return {
    phase: 'break',
    round,
    phaseStartedAt: focusEnd,
    phaseEndsAt: Math.min(session.endsAt, focusEnd + breakMs),
  };
}

/** Next moment the plan switches phase or ends; null when already finished. */
export function nextFocusTransitionAt(session: FocusSession, now: number): number | null {
  if (now >= session.endsAt) return null;
  if (now < session.startedAt) return session.startedAt;
  return focusPhaseAt(session, now)?.phaseEndsAt ?? null;
}

/** Stable id for one focus block. Single-session plans keep the plan id. */
export function focusBlockId(session: FocusSession, round: number): string {
  return session.rounds === 1 ? session.id : `${session.id}:${round}`;
}

/**
 * Focus blocks that have finished by `now`, oldest first. Each block is a
 * single-round FocusSession snapshot suitable for logging and the native
 * pending-completion queue. Breaks are never included.
 */
export function completedFocusBlocks(session: FocusSession, now: number): FocusSession[] {
  const blocks: FocusSession[] = [];
  const focusMs = session.durationSeconds * 1000;
  const breakMs = session.rounds > 1 ? session.breakSeconds * 1000 : 0;
  const cycleMs = focusMs + breakMs;

  for (let index = 0; index < session.rounds; index += 1) {
    const blockStart = session.startedAt + index * cycleMs;
    const blockEnd = blockStart + focusMs;
    if (blockEnd > now) break;
    blocks.push({
      id: focusBlockId(session, index + 1),
      subjectId: session.subjectId,
      subjectName: session.subjectName,
      color: session.color,
      durationSeconds: session.durationSeconds,
      breakSeconds: 0,
      rounds: 1,
      alarmEnabled: session.alarmEnabled,
      startedAt: blockStart,
      endsAt: blockEnd,
    });
  }

  return blocks;
}

/** Converts a finished focus block (or single session) into a study log row. */
export function toStudySession(s: FocusSession): StudySession {
  return {
    id: s.id,
    subjectId: s.subjectId,
    subjectName: s.subjectName,
    minutes: s.durationSeconds / 60,
    seconds: s.durationSeconds,
    startedAt: new Date(s.startedAt).toISOString(),
    endedAt: new Date(s.endsAt).toISOString(),
  };
}

export function loadWebFocusSession(): FocusSession | null {
  try {
    // The pre-strict timer (with pause/skip state) is intentionally dropped.
    localStorage.removeItem(LEGACY_TIMER_KEY);
    const raw = localStorage.getItem(WEB_FOCUS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isFocusSession(parsed)) {
      localStorage.removeItem(WEB_FOCUS_KEY);
      return null;
    }
    return normalizeFocusSession(parsed);
  } catch {
    return null;
  }
}

export function saveWebFocusSession(session: FocusSession): void {
  try {
    localStorage.setItem(WEB_FOCUS_KEY, JSON.stringify(session));
  } catch {
    /* persistence is best-effort in the browser build */
  }
}

export function clearWebFocusSession(): void {
  try {
    localStorage.removeItem(WEB_FOCUS_KEY);
  } catch {
    /* ignore */
  }
}
